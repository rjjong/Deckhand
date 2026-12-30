import { openTool } from './helpers/navigation.mjs';
import { test, expect } from '@playwright/test';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { mkdir } from 'node:fs/promises';
import { scannerFeedFixture } from '../fixtures/scanner-feed.mjs';

test.beforeEach(async ({ page, baseURL }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: { object: 'list', data: [], items: [], has_more: false } });
    if (url.pathname.endsWith('/collectorvision/scanner.worker.mjs')) return route.abort();
    return url.origin === new URL(baseURL).origin ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect(page.locator('.app > .app-navigation')).toBeVisible();
});

async function openSettings(page) {
  await openTool(page, 'settings');
  await page.locator('#scannerSettingsRow').click();
  await expect(page.locator('#scannerSettingsBody')).toBeVisible();
}

test('scanner preferences save, survive reload and keep other app preferences', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(async () => {
    state.theme = 'dark';
    state.guild = 'dimir';
    state.startupPage = 'collection';
    await persistSettings();
  });
  await openSettings(page);
  const ignore = page.locator('#scannerIgnoreSession');
  await expect(page.locator('#scannerDebounceSeconds')).toHaveCount(0);
  await expect(ignore).not.toBeChecked();
  await expect(page.locator('#scannerNameCooldown')).not.toBeChecked();
  await page.locator('#scannerNameCooldown').check();
  await ignore.check();
  for (const [id, value] of [
    ['scannerIdThreshold', '0.75'],
    ['scannerCornerThreshold', '0.08'],
    ['scannerIntervalMs', '1000'],
  ]) {
    await page.locator('#' + id).fill(value);
    await page.locator('#' + id).press('Tab');
  }
  await page.locator('#scannerShowFramerate').check();
  await page.locator('#scannerLocalMatching').check();
  await expect(page.locator('#scannerSettingsBody')).toContainText('latest recognition catalog');
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem(LS_PREFIX + 'settings:app'))),
  ).toEqual({
    theme: 'dark',
    guild: 'dimir',
    startupPage: 'collection',
    hideCollectionFolderPrices: false,
    hideUpdateNotices: false,
    lifeDiceTheme: 'obsidian',
    lifeTableDefaults: {},
    lifeTurnTimer: false,
    scannerIgnoreSession: true,
    scannerNameCooldown: true,
    scannerIdThreshold: 0.75,
    scannerCornerThreshold: 0.08,
    scannerIntervalMs: 1000,
    scannerShowFramerate: true,
    scannerLocalMatching: true,
    scannerExcludeTheList: true,
    scannerExcludePromoSets: true,
    scannerExcludedSets: [],
  });
  await page.reload();
  await expect(page.locator('#brandTitle')).toHaveText('COLLECTION');
  await openSettings(page);
  await expect(page.locator('#scannerDebounceSeconds')).toHaveCount(0);
  await expect(ignore).toBeChecked();
  await expect(page.locator('#scannerNameCooldown')).toBeChecked();
  await expect(page.locator('#scannerIdThreshold')).toHaveValue('0.75');
  await expect(page.locator('#scannerCornerThreshold')).toHaveValue('0.08');
  await expect(page.locator('#scannerIntervalMs')).toHaveValue('1000');
  await expect(page.locator('#scannerShowFramerate')).toBeChecked();
  await expect(page.locator('#scannerLocalMatching')).toBeChecked();
  await page.locator('#scannerSettingsBody').scrollIntoViewIfNeeded();
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/scanner-settings-${info.project.name}.png` });
  if (info.project.name === 'mobile') {
    await page.setViewportSize({ width: 320, height: 640 });
    expect(
      await page
        .locator('#scannerSettingsBody')
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
  }
  await ignore.uncheck();
  expect(
    await page.evaluate(() => ({
      obsoleteSaved: Object.hasOwn(
        JSON.parse(localStorage.getItem(LS_PREFIX + 'settings:app')),
        'scannerDebounceMs',
      ),
      ignore: state.scannerIgnoreSession,
    })),
  ).toEqual({ obsoleteSaved: false, ignore: false });
  expect(errors).toEqual([]);
});

test('older settings discard debounce and remaining numeric inputs are bounded', async ({
  page,
}) => {
  await page.evaluate(async () => {
    localStorage.setItem(
      LS_PREFIX + 'settings:app',
      JSON.stringify({
        theme: 'dark',
        guild: 'dimir',
        startupPage: 'home',
        scannerDebounceMs: 60000,
      }),
    );
    await loadSettings();
  });
  await openSettings(page);
  await expect(page.locator('#scannerDebounceSeconds')).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      Object.hasOwn(
        JSON.parse(localStorage.getItem(LS_PREFIX + 'settings:app')),
        'scannerDebounceMs',
      ),
    ),
  ).toBe(false);
  await expect(page.locator('#scannerIgnoreSession')).not.toBeChecked();
  await expect(page.locator('#scannerIdThreshold')).toHaveValue('0.6');
  await expect(page.locator('#scannerCornerThreshold')).toHaveValue('0.02');
  await expect(page.locator('#scannerIntervalMs')).toHaveValue('200');
  await expect(page.locator('#scannerShowFramerate')).not.toBeChecked();
  for (const [id, input, expected] of [
    ['scannerIdThreshold', '5', '1'],
    ['scannerCornerThreshold', '-1', '0'],
    ['scannerIntervalMs', '0', '100'],
    ['scannerIntervalMs', '10001', '10000'],
  ]) {
    await page.locator('#' + id).fill(input);
    await page.locator('#' + id).press('Tab');
    await expect(page.locator('#' + id)).toHaveValue(expected);
  }
});

test('session filtering preserves different printings and signals ready cards without waiting for unrelated lookups', async ({
  page,
}) => {
  await page.mouse.click(4, 4); // Vibration requires prior interaction with this page.
  const start = Date.parse('2026-11-07T12:00:00Z');
  await page.clock.setFixedTime(start);
  await page.evaluate(() => {
    const root = document.createElement('section');
    root.id = 'testScannerLog';
    root.innerHTML =
      '<span id="scannerLogCount"></span><p id="scannerLogEmpty">Empty</p><ul id="scannerDetections"></ul>';
    document.body.append(root);
    window.pendingCards = {};
    window.scanHaptics = [];
    navigator.vibrate = (pattern) => {
      scanHaptics.push(pattern);
      return true;
    };
    scannerResolveCard = (result) =>
      new Promise((resolve) => {
        pendingCards[result.cardId] = resolve;
      });
    window.testLog = scannerCreateLog(root, {
      signal: new AbortController().signal,
      settings: { scannerIgnoreSession: true },
      onAccepted: scannerScanFeedback,
      onReview() {},
    });
    testLog.append({ cardId: 'first-printing', secondaryId: 'shared-oracle' });
    testLog.append({ cardId: 'other-printing', secondaryId: 'shared-oracle' });
    testLog.append({ cardId: 'opt', secondaryId: 'opt' });
    testLog.append({ cardId: 'first-printing', secondaryId: 'shared-oracle' });
  });
  await expect.poll(() => page.evaluate(() => Object.keys(pendingCards).length)).toBe(3);
  await page.evaluate(() => {
    pendingCards['other-printing']({
      id: 'other-printing',
      name: 'Sol Ring',
      set: 'm3c',
      collector_number: '300',
      illustration_id: 'art-b',
    });
    pendingCards.opt({ name: 'Opt' });
  });
  await expect(page.locator('#testScannerLog [data-state="ready"]')).toHaveCount(2);
  expect(await page.evaluate(() => scanHaptics)).toEqual([70, 70]);
  await page.evaluate(() =>
    pendingCards['first-printing']({
      id: 'first-printing',
      name: 'Sol Ring',
      set: 'c21',
      collector_number: '121',
      illustration_id: 'art-a',
    }),
  );
  const visibleNames = page.locator(
    '#testScannerLog .scanner-detection:not([hidden]) .scanner-detection-name',
  );
  await expect(visibleNames).toHaveText(['Opt', 'Sol Ring', 'Sol Ring']);
  await expect(page.locator('#testScannerLog #scannerLogCount')).toHaveText('3 cards');
  expect(await page.evaluate(() => scanHaptics)).toEqual([70, 70, 70]);
  await page.clock.setFixedTime(start + 2500);
  await page.evaluate(() =>
    testLog.append({ cardId: 'other-printing', secondaryId: 'other-identity' }),
  );
  await expect(page.locator('#testScannerLog .scanner-detection')).toHaveCount(4);
  await page.clock.setFixedTime(start + 3000);
  await page.evaluate(() =>
    testLog.append({ cardId: 'other-printing', secondaryId: 'other-identity' }),
  );
  await expect(visibleNames).toHaveText(['Opt', 'Sol Ring', 'Sol Ring']);
  await expect(page.locator('#testScannerLog #scannerLogCount')).toHaveText('3 cards');
  expect(await page.evaluate(() => scanHaptics)).toEqual([70, 70, 70]);
});

test('name cooldown uses scan time when two printings resolve out of order',async ({page})=>{
  const start=Date.now();
  await page.clock.setFixedTime(start);
  await page.evaluate(()=>{
    const root=document.createElement('div');
    root.innerHTML='<span id="scannerLogCount"></span><p id="scannerLogEmpty"></p><ul id="scannerDetections"></ul>';
    document.body.append(root);
    window.feedback=[];
    scannerResolveCard=({cardId})=>cardId==='a'
      ? new Promise(resolve=>{window.finishFirst=()=>resolve({id:'a',name:'Opt'})})
      : {id:cardId,name:'Opt'};
    window.scans=scannerCreateLog(root,{
      signal:new AbortController().signal,settings:{scannerNameCooldown:true},
      onAccepted:card=>feedback.push(card.id),
    });
    scans.append({cardId:'a'});
  });
  await page.clock.setFixedTime(start+499);
  await page.evaluate(()=>scans.append({cardId:'b'}));
  await page.clock.setFixedTime(start+500);
  await page.evaluate(()=>scans.append({cardId:'c'}));
  await page.clock.setFixedTime(start+5000);
  await page.evaluate(()=>finishFirst());
  await expect(page.locator('#scannerLogCount')).toHaveText('2 cards');
  expect(await page.evaluate(()=>{scans.refresh();return feedback})).toEqual(['a','c']);
});

test('catalog refresh is beside the local switch, verifies a real feed and reports offline failures', async ({
  page,
}, info) => {
  const feed = scannerFeedFixture();
  const headers = {
    'access-control-allow-origin': '*',
    'cross-origin-resource-policy': 'cross-origin',
  };
  let online = true;
  let downloads = 0;
  await page.route('**/assets/scanner/**', (route) => route.continue());
  await page.route('https://hanclinto.github.io/CollectorVisionCatalog/catalog-v2/**', (route) => {
    const url = route.request().url();
    if (!online) return route.abort();
    if (url === feed.feedUrl) return route.fulfill({ json: feed.feed, headers });
    if (!feed.assets.has(url)) return route.abort();
    downloads++;
    return route.fulfill({ body: feed.assets.get(url), headers });
  });
  await openSettings(page);
  const local = page.getByRole('checkbox', { name: 'Match on this device' });
  const refresh = page.locator('#scannerCatalogRefresh');
  const hint = page.locator('#scannerCatalogHint');
  await expect(refresh).toBeHidden();
  await expect(hint).toBeHidden();
  await local.check();
  await expect(refresh).toBeVisible();
  await expect(hint).toBeVisible();
  await local.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = await local.boundingBox();
  const icon = await refresh.boundingBox();
  expect(icon.x + icon.width).toBeLessThanOrEqual(box.x);
  expect(Math.abs(icon.y + icon.height / 2 - box.y - box.height / 2)).toBeLessThan(3);
  expect((await hint.boundingBox()).y).toBeGreaterThanOrEqual(icon.y + icon.height);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({
    path: `var/previews/scanner-refresh-${info.project.name}.png`,
    scale: 'css',
  });
  await refresh.click();
  await expect(hint).toContainText('Catalog is up to date');
  expect(downloads).toBe(2);
  online = false;
  await refresh.click();
  await expect(hint).toContainText('Couldn’t update');
  await expect(refresh).toBeEnabled();
  await expect(local).toBeChecked();
  await local.uncheck();
  await expect(refresh).toBeHidden();
  await expect(hint).toBeHidden();
});

test('set picker searches all paper sets, stages changes across searches and retains custom codes', async ({
  page,
}, info) => {
  if (info.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 640 });
  const symbol =
    '<svg width="32" height="32" xmlns="http://www.w3.org/2000/svg"><path d="M16 0 32 16 16 32 0 16ZM16 9 9 16 16 23 23 16Z"/></svg>';
  await page.route('https://svgs.scryfall.io/sets/**', (route) =>
    route.fulfill({
      body: symbol,
      contentType: 'image/svg+xml',
      headers: { 'cross-origin-resource-policy': 'cross-origin' },
    }),
  );
  await page.evaluate(() => {
    state.scannerExcludedSets = ['m20', 'z00'];
    state.setsResolved = true;
    state.allSetsRaw = [
      { code: 'm20', name: 'Core Set 2020' },
      { code: 'pm20', name: 'Core Set 2020 Promos' },
      { code: 'lea', name: 'Limited Edition Alpha' },
      { code: 'uds', name: 'Urza’s Destiny' },
      { code: 'plst', name: 'The List' },
      { code: 'mid', name: 'Innistrad: Midnight Hunt' },
      { code: 'ymid', name: 'Alchemy: Innistrad', digital: true },
      ...Array.from({ length: 1100 }, (_, i) => ({ name: 'Z set ' + i, code: 'xx' + i })),
    ];
    state.setIconMap = { m20: 'https://svgs.scryfall.io/sets/custom.svg' };
  });
  await openSettings(page);
  const choose = page.getByRole('button', { name: 'Choose sets' });
  await choose.click();
  const dialog = page.getByRole('dialog', { name: 'Exclude sets' });
  const search = dialog.getByRole('searchbox');
  const apply = dialog.getByRole('button', { name: 'Apply' });
  const selected = dialog.getByRole('status');
  const row = (code) => dialog.locator(`input[value="${code}"]`);
  await expect(selected).toContainText('1106 sets');
  await expect(row('m20')).toBeChecked();
  await expect(row('ymid')).toHaveCount(0);
  await expect(dialog.locator('img.set-ico').first()).toHaveAttribute('src', /custom.svg/);
  await expect(apply).toBeDisabled();
  await row('mid').check();
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({
    path: `var/previews/scanner-sets-${info.project.name}.png`,
    scale: 'css',
  });
  await expect(selected).toContainText('3 selected');
  const top = (await search.boundingBox()).y;
  await row('xx995').scrollIntoViewIfNeeded();
  expect((await search.boundingBox()).y).toBe(top);
  await expect(apply).toBeInViewport();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(choose).toBeFocused();
  expect(await page.evaluate(() => state.scannerExcludedSets)).toEqual(['m20', 'z00']);
  await choose.click();
  await expect(row('mid')).not.toBeChecked();
  await search.fill('M20');
  await expect(selected).toContainText('2 sets');
  await row('m20').uncheck();
  await row('pm20').check();
  await search.fill('destiny');
  await row('uds').check();
  await search.fill('no such set');
  await expect(dialog.getByText('No sets found')).toBeVisible();
  await apply.click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => state.scannerExcludedSets)).toEqual(['pm20', 'uds', 'z00']);
  await expect(page.locator('#scannerExcludePromoSets')).toBeChecked();
  await page.locator('[data-remove-set="pm20"]').click();
  expect(await page.evaluate(() => state.scannerExcludedSets)).toEqual(['uds', 'z00']);
});

test('camera quick settings can retry loading the set picker and apply without closing settings', async ({
  page,
}) => {
  await page.evaluate(() => {
    state.setsResolved = true;
    state.allSetsRaw = [];
    openScannerSettingsDialog(document.activeElement);
  });
  await page.locator('#scannerQuick-scannerSetChoose').click();
  const dialog = page.getByRole('dialog', { name: 'Exclude sets' });
  await expect(dialog.getByText('Couldn’t load sets.')).toBeVisible();
  await page.route('**/api/scryfall/sets*', (route) =>
    route.fulfill({ json: { data: [{ code: 'uds', name: 'Urza’s Destiny' }] } }),
  );
  await dialog.getByRole('button', { name: 'Retry' }).click();
  await dialog.getByRole('checkbox', { name: /Destiny/ }).check();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('#scannerQuick-scannerSetSelected')).toContainText('Urza’s Destiny');
  await expect(page.locator('#scannerQuick-scannerCatalogRefresh')).toBeHidden();
});

test('set exclusions default on, support searching by name/code and persist per-set choices', async ({
  page,
}) => {
  await page.evaluate(() => {
    state.setsResolved = true;
    state.allSetsRaw = [
      { code: 'm20', name: 'Core Set 2020' },
      { code: 'pm20', name: 'Core Set 2020 Promos' },
      { code: 'plst', name: 'The List' },
    ];
  });
  await openSettings(page);
  await expect(page.locator('#scannerExcludeTheList')).toBeChecked();
  await expect(page.locator('#scannerExcludePromoSets')).toBeChecked();
  await page.locator('#scannerSetSearch').fill('Core Set 2020');
  await expect(page.locator('#scannerSetResults input')).toHaveCount(2);
  await page.locator('[data-exclude-set="m20"]').check();
  await expect(page.locator('[data-remove-set="m20"]')).toContainText('Core Set 2020');
  await page.locator('#scannerExcludeTheList').uncheck();
  await page.locator('#scannerExcludePromoSets').uncheck();
  await page.reload();
  await openSettings(page);
  await expect(page.locator('#scannerExcludeTheList')).not.toBeChecked();
  await expect(page.locator('#scannerExcludePromoSets')).not.toBeChecked();
  await expect(page.locator('[data-remove-set="m20"]')).toBeVisible();
  await page.locator('#scannerSetSearch').fill('uds');
  await page.locator('#scannerSetAdd').click();
  expect(await page.evaluate(() => state.scannerExcludedSets)).toEqual(['m20', 'uds']);
  await page.locator('[data-remove-set="m20"]').click();
  expect(await page.evaluate(() => state.scannerExcludedSets)).toEqual(['uds']);
  expect(
    await page
      .locator('#scannerSettingsBody')
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
});
