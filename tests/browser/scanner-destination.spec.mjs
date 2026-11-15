import { test, expect } from '@playwright/test';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { mkdir } from 'node:fs/promises';
test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/assets/scanner/')) return r.abort();
    if (u.pathname.startsWith('/api/'))
      return r.fulfill({ json: { items: [], data: [], has_more: false } });
    return u.origin === 'http://127.0.0.1:3100' ? r.continue() : r.abort();
  });
  await page.goto('/');
  await page.waitForFunction(() => state.homeLoaded);
  await page.evaluate(() => {
    state.collection.items = [];
    state.collection.binders = [{ id: 'blue', name: 'Blue binder' }];
    state.decksIndex = [
      { id: 'deck', name: 'Test deck', format: 'modern', cards: [], maybeboard: [] },
    ];
    window.card = {
      id: 'destination-card',
      name: 'Destination Mage',
      type_line: 'Creature',
      set: 'tst',
      collector_number: '1',
      colors: ['U'],
      prices: { eur: '1' },
    };
    window.addScan = scannerCreateDestinationRouter();
    window.commits = 0;
    window.abortScans = new AbortController();
    window.submitScan = (details) => {
      let valid = true;
      addScan(
        {
          cards: [card],
          isValid: () => valid,
          commit: () => {
            valid = false;
            commits++;
          },
        },
        { signal: abortScans.signal, collectionDetails: details },
      );
    };
    switchPage('collection');
  });
});
test('destination choice is cancellable, creates a binder, remembers only this session, and falls back when deleted', async ({
  page,
}, info) => {
  await page.evaluate(() => submitScan());
  const picker = page.locator('#scannerDestinationPicker');
  const remember = picker.locator('#scannerRememberDestination');
  await expect(picker).toBeVisible();
  const box = await remember.boundingBox();
  expect(box.width).toBe(18);
  expect(box.height).toBe(18);
  await picker.locator('#scannerDestinationCancel').click();
  await expect(picker).toHaveCount(0);
  expect(await page.evaluate(() => commits)).toBe(0);
  await page.evaluate(() => {
    state.collection.binders = [];
    submitScan();
  });
  await remember.check();
  await picker.locator('#scannerNewBinder').click();
  await page.locator('#iapInput').fill('Fresh binder');
  await page.locator('#iapOk').click();
  await expect(picker).toHaveCount(0);
  expect(
    await page.evaluate(() => ({
      n: state.collection.binders[0].name,
      b: state.collection.items[0].binder,
    })),
  ).toMatchObject({ n: 'Fresh binder' });
  expect(
    await page.evaluate(() => state.collection.items[0].binder === state.collection.binders[0].id),
  ).toBe(true);
  await page.evaluate(() => submitScan());
  await expect(picker).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.items[0].qty)).toBe(2);
  await page.evaluate(() => {
    state.collection.binders = [];
    submitScan();
  });
  await expect(picker).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/scanner-destination-${info.project.name}.png` });
  await expect(picker.locator('#scannerDestinationCancel')).toBeInViewport();
  await picker.locator('[data-scan-destination="binder"][data-destination-id=""]').click();
  await expect(picker).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.items.find((i) => !i.binder).qty)).toBe(1);
  await page.evaluate(() => {
    addScan = scannerCreateDestinationRouter();
    submitScan();
  });
  await expect(picker).toBeVisible();
  await page.goBack();
  await expect(picker).toHaveCount(0);
});
test('remembered deck destinations reuse owned cards, add missing copies and put them in Playing', async ({
  page,
}) => {
  await page.evaluate(() => {
    state.collection.items = [{ name: card.name, qty: 1, set: 'tst', cn: '1', cond: 'NM' }];
    submitScan();
  });
  const picker = page.locator('#scannerDestinationPicker');
  await picker.locator('#scannerRememberDestination').check();
  await picker.locator('[data-scan-destination="deck"]').click();
  await expect(picker).toHaveCount(0);
  expect(
    await page.evaluate(() => ({
      owned: state.collection.items.reduce((n, i) => n + i.qty, 0),
      playing: computePlaying().reduce((n, i) => n + i.qty, 0),
      proxy: state.decksIndex[0].cards[0].proxy,
    })),
  ).toEqual({ owned: 1, playing: 1, proxy: false });
  await page.evaluate(() => submitScan());
  expect(
    await page.evaluate(() => ({
      owned: state.collection.items.reduce((n, i) => n + i.qty, 0),
      playing: computePlaying().reduce((n, i) => n + i.qty, 0),
      cards: state.decksIndex[0].cards.length,
    })),
  ).toEqual({ owned: 2, playing: 2, cards: 2 });
  await expect(picker).toHaveCount(0);
});
test('binder scanning stays direct and reviewed finish and condition are preserved', async ({
  page,
}) => {
  await page.evaluate(() => {
    addScan = scannerCreateDestinationRouter({ binder: 'blue' });
    submitScan({ foil: true, cond: 'EX' });
  });
  await expect(page.locator('#scannerDestinationPicker')).toHaveCount(0);
  expect(
    await page.evaluate(() => ({
      binder: state.collection.items[0].binder,
      foil: state.collection.items[0].foil,
      cond: state.collection.items[0].cond,
    })),
  ).toEqual({ binder: 'blue', foil: true, cond: 'EX' });
});

test('individual review asks for a destination and keeps the chosen amount, condition and foil', async ({
  page,
}) => {
  await page.evaluate(() => {
    let valid = true;
    openScannerReview({ thumb: '/icon-192.png' }, card, null, {
      mode: 'collection',
      prepareAdd: () => ({
        cards: [card],
        isValid: () => valid,
        commit: () => {
          valid = false;
          commits++;
        },
      }),
      onAdd: (batch, options) => addScan(batch, { ...options, signal: abortScans.signal }),
    });
  });
  const review = page.getByRole('dialog', { name: 'Review scanned card', exact: true });
  await review.locator('#acCond + .nsel-btn').click();
  await page.locator('#nselPop').getByRole('button', { name: 'Excellent', exact: true }).click();
  await review.locator('#acFoil').check();
  await review.locator('#acQty').fill('2');
  await review.locator('#acAdd').click();
  const picker = page.locator('#scannerDestinationPicker');
  await expect(picker).toBeVisible();
  expect(await page.evaluate(() => state.collection.items.length)).toBe(0);
  await picker.locator('[data-destination-id="blue"]').click();
  await expect(picker).toHaveCount(0);
  await expect(review).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      state.collection.items.map(({ qty, cond, foil, binder }) => ({ qty, cond, foil, binder })),
    ),
  ).toEqual([{ qty: 2, cond: 'EX', foil: true, binder: 'blue' }]);
  expect(await page.evaluate(() => commits)).toBe(1);
});
