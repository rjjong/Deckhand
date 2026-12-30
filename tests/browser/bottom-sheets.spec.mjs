import { test, expect } from '@playwright/test';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { waitForSheet } from './helpers/sheets.mjs';

test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: { object: 'list', data: [], items: [], has_more: false } });
    return url.origin === 'http://127.0.0.1:3100' ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
});

async function settledBounds(sheet) {
  await waitForSheet(sheet);
  return sheet.boundingBox();
}

async function prompt(page, saveOnDismiss = true) {
  await page.evaluate(save => {
    window.answers = [];
    openInAppPrompt('Deck name', 'Name', 'Original', value => window.answers.push(value), { saveOnDismiss: save });
  }, saveOnDismiss);
  return page.locator('#inAppPrompt [role="dialog"]');
}

// Use the browser's real input pipeline so scrolling, pointer cancellation and
// touch-generated clicks are exercised on the phone as well as mouse dragging.
async function pull(page, bounds, distance, whileHeld) {
  const x = Math.round(bounds.x + bounds.width / 2);
  const y = Math.round(bounds.y + 16);
  if (test.info().project.name === 'mobile') {
    const session = await page.context().newCDPSession(page);
    const touch = (type, dy) => session.send('Input.dispatchTouchEvent', {
      type, touchPoints: dy == null ? [] : [{ x, y: y + dy }],
    });
    await touch('touchStart', 0);
    for (let i = 1; i <= 10; i++) await touch('touchMove', Math.round(distance * i / 10));
    if (whileHeld) await whileHeld();
    await touch('touchEnd');
    await session.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + distance, { steps: 10 });
    if (whileHeld) await whileHeld();
    await page.mouse.up();
  }
}

test('a sheet rests against the bottom with a dark blurred strip above it', async ({ page }, info) => {
  const sheet = await prompt(page);
  const box = await settledBounds(sheet);
  const { width, height } = page.viewportSize();
  expect(box.y).toBeGreaterThan(height / 2);
  await expect(sheet.locator('#iapOk, #iapCancel, .dialog-actions')).toHaveCount(0);
  expect(box.y + box.height).toBeCloseTo(height, 0);
  expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
  if (info.project.name === 'mobile') {
    expect(box.width).toBeGreaterThan(width * 0.9);
  } else {
    expect(box.width).toBeLessThan(width * 0.8);
  }
  const scrim = page.locator('#inAppPrompt');
  await expect(scrim).toHaveCSS('backdrop-filter', /blur\([1-9]/);
  await expect(scrim).toHaveCSS('background-color', /rgba\(0, 0, 0, 0\.[1-9]/);
  await page.locator('#iapInput').fill('From backdrop');
  await page.mouse.click(width / 2, box.y / 2);
  await expect(scrim).toHaveCount(0);
  expect(await page.evaluate(() => window.answers)).toEqual(['From backdrop']);
});

test('the sheet tracks a downward gesture and saves the edit exactly once when released', async ({ page }) => {
  const sheet = await prompt(page);
  await page.locator('#iapInput').fill('Edited');
  const box = await settledBounds(sheet);
  await pull(page, box, Math.min(150, box.height - 30), async () => {
    await expect.poll(async () => (await sheet.boundingBox())?.y).toBeGreaterThan(box.y + 20);
    expect(await page.evaluate(() => window.answers)).toEqual([]);
  });
  await expect(sheet).toHaveCount(0);
  expect(await page.evaluate(() => window.answers)).toEqual(['Edited']);
});

test('a short pull keeps the edited value and a swipe cannot confirm deletion', async ({ page }) => {
  const editor = await prompt(page);
  await page.locator('#iapInput').fill('Still editing');
  const before = await settledBounds(editor);
  await pull(page, before, 35);
  await expect.poll(async () => (await editor.boundingBox())?.y).toBeCloseTo(before.y, 0);
  await expect(page.locator('#iapInput')).toHaveValue('Still editing');
  expect(await page.evaluate(() => window.answers)).toEqual([]);
  await editor.locator('.dialog-close').click();
  await expect(editor).toHaveCount(0);
  await page.evaluate(() => openInAppConfirm('Delete this deck?', value => window.answers.push(value),
    { danger: true, ok: 'Delete' }));
  const confirmation = page.locator('#inAppConfirm [role="alertdialog"]');
  await pull(page, await settledBounds(confirmation), 200);
  await expect(confirmation).toHaveCount(0);
  expect(await page.evaluate(() => window.answers)).toEqual(['Still editing', false]);
});

test('Closing an edit saves while a downward swipe cannot create a new item', async ({ page }) => {
  const editor = await prompt(page);
  await page.locator('#iapInput').fill('Edited text');
  await editor.locator('.dialog-close').click();
  await expect(editor).toHaveCount(0);
  expect(await page.evaluate(() => window.answers)).toEqual(['Edited text']);
  const create = await prompt(page, false);
  await page.locator('#iapInput').fill('Do not create');
  await pull(page, await settledBounds(create), 220);
  await expect(create).toHaveCount(0);
  expect(await page.evaluate(() => window.answers)).toEqual([null]);
});

test('a scrolled settings form stays open during a downward pull and dismisses from its top', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize().width, height: 520 });
  await page.evaluate(() => openScannerSettingsDialog());
  const sheet = page.locator('#scannerSettingsDialog [role="dialog"]');
  await settledBounds(sheet);
  const body = sheet.locator('.card-transfer-body');
  await page.locator('#scannerQuick-scannerNameCooldown').check();
  await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await body.evaluate(el => el.scrollTop)).toBeGreaterThan(120);
  await pull(page, await body.boundingBox(), 140);
  await expect(sheet).toBeVisible();
  await body.evaluate(el => { el.scrollTop = 0; });
  await pull(page, await settledBounds(sheet), 180);
  await expect(sheet).toHaveCount(0);
  expect(await page.evaluate(() => state.scannerNameCooldown)).toBe(true);
});

test('a changing visual viewport keeps a focused field above the keyboard', async ({page}) => {
  await page.evaluate(() => {
    const dialog = document.createElement('div');
    dialog.className = 'deckpick-scrim card-transfer-backdrop';
    dialog.id = 'settingsCategoryDialog';
    dialog.innerHTML = cardTransferDialogHtml('Form', '',
      '<div style="min-height:1200px">Long form</div><input id="lastField" value="End">');
    brSheetOpen(dialog, 'keyboard-test');
    wireCardTransferDialog(dialog);
  });
  const sheet = page.locator('#settingsCategoryDialog [role=dialog]');
  await waitForSheet(sheet);
  const input = page.locator('#lastField');
  await input.focus();
  const top = 36, height = 328;
  await page.evaluate(({top, height}) => {
    Object.defineProperties(visualViewport, {
      height: {value:height, configurable:true},
      offsetTop: {value:top, configurable:true},
    });
    visualViewport.dispatchEvent(new Event('resize'));
  }, {top, height});
  await expect.poll(async () => Math.round(await sheet.evaluate(el => el.getBoundingClientRect().bottom))).toBe(top + height);
  await expect(input).toBeFocused();
  await expect(async () => {
    const field = await input.boundingBox();
    const header = await sheet.locator('header').boundingBox();
    expect(field.y).toBeGreaterThanOrEqual(header.y + header.height);
    expect(field.y + field.height).toBeLessThanOrEqual(top + height);
  }).toPass({timeout:3000});
});
