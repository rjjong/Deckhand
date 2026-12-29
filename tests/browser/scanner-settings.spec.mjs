import { openTool } from './helpers/navigation.mjs';
import { test, expect } from '@playwright/test';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { mkdir } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: { object: 'list', data: [], items: [], has_more: false } });
    if (url.pathname.endsWith('/collectorvision/scanner.worker.mjs')) return route.abort();
    return url.origin === 'http://127.0.0.1:3100' ? route.continue() : route.abort();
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
