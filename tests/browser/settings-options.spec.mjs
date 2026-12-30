import { openTool } from './helpers/navigation.mjs';
import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { auditContrast } from './helpers/contrast.mjs';

test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.addInitScript(() => {
    window.scannerStartupRequests = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.scannerStartupRequests++;
      throw new DOMException('Test permission denied', 'NotAllowedError');
    };
  });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname === '/api/news') return route.fulfill({ json: { items: [] } });
    if (url.pathname.startsWith('/api/scryfall/'))
      return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    return url.origin === 'http://127.0.0.1:3100' ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  await page.evaluate(async () => {
    state.guild = 'dimir';
    applyTheme();
    const filed = {
      name: 'Settings Adept',
      qty: 2,
      eur: 2.5,
      set: 'tst',
      cn: '1',
      cond: 'NM',
      type_line: 'Artifact',
      binder: 'settings-binder',
      img: '/icon-192.png',
    };
    state.collection.binders = [{ id: 'settings-binder', name: 'Settings binder' }];
    state.collection.items = [
      filed,
      { ...filed, name: 'Loose Relic', qty: 1, eur: 3, cn: '2', binder: null },
    ];
    state.collection.wantsManual = [
      { ...filed, name: 'Wanted Relic', qty: 2, eur: 4, binder: null },
    ];
    state.collection.wantsExclude = [];
    state.decksIndex = [
      {
        id: 'settings-deck',
        name: 'Settings deck',
        format: 'modern',
        cards: [{ ...filed }],
        maybeboard: [],
        tags: {},
      },
    ];
    await persistDeck(state.decksIndex[0]);
    saveCollection();
    state.trade = {
      a: [{ ...filed, name: 'Pending incoming', qty: 1 }],
      b: [{ ...filed, name: 'Pending outgoing', qty: 1 }],
      partnerName: 'Riley',
      history: [
        {
          id: 'settings-history',
          at: Date.now(),
          partnerName: 'Previous trader',
          a: [{ ...filed }],
          b: [],
        },
      ],
    };
    saveTrade();
    render();
  });
});

async function settings(page) {
  await openTool(page, 'settings');
  await expect(page.locator('.settings-page')).toBeVisible();
}

test('clearing trade history requires confirmation and preserves the active trade and collection after reload', async ({
  page,
}) => {
  const before = await page.evaluate(() => ({
    a: state.trade.a,
    b: state.trade.b,
    partner: state.trade.partnerName,
    collection: JSON.stringify(state.collection),
  }));
  await settings(page);
  await expect(page.locator('#clearTradeHistoryRow')).toHaveCount(0);
  const collectionSettings = page.locator('#collectionSettingsRow');
  const collection = page.getByRole('dialog', { name: 'Collection', exact: true });
  const clear = collection.locator('#clearTradeHistoryRow');
  await collectionSettings.click();
  await expect(clear).toContainText('1 completed trade saved');
  await clear.click();
  await expect(page.locator('#inAppConfirm')).toContainText(
    'current trade and collection will be kept',
  );
  await page.locator('#inAppConfirm .dialog-close').click();
  await expect(clear).toBeFocused();
  expect(await page.evaluate(() => loadTrade().history.length)).toBe(1);
  await clear.click();
  await page.locator('#iacOk').click();
  await expect(clear).toBeDisabled();
  await expect(clear).toContainText('No completed trades saved');
  await expect(collection.locator('.card-transfer-close')).toBeFocused();
  expect(
    await page.evaluate(() => ({
      a: state.trade.a,
      b: state.trade.b,
      partner: state.trade.partnerName,
      collection: JSON.stringify(state.collection),
    })),
  ).toEqual(before);
  await page.reload();
  await settings(page);
  await collectionSettings.click();
  await expect(clear).toBeDisabled();
  expect(await page.evaluate(() => loadTrade().history.length)).toBe(0);
  expect(await page.evaluate(() => loadTrade().partnerName)).toBe('Riley');
  await collection.getByRole('button', { name: 'Close collection', exact: true }).click();
  await page.evaluate(() => {
    switchPage('trade');
    openTradeHistory();
  });
  await expect(page.locator('.trade-history-empty')).toContainText('No previous trades');
});

test('clearing Life Tracker history removes events from active and saved games but preserves game state', async ({
  page,
}) => {
  await page.evaluate(() => {
    const first = {
      count: 2,
      players: [{ name: 'Alice', life: 19 }, { name: 'Bob', life: 30 }],
      history: ['Alice lost 1 life.'],
      turnNum: 4,
    };
    const second = {
      ...first,
      players: [{ name: 'Charlie', life: 16 }, { name: 'Dana', life: 13 }],
      history: ['Rolled a d20: 17'],
    };
    const now = Date.now();
    localStorage.setItem(LS_PREFIX + LIFE_SAVE_KEY, JSON.stringify([
      { id: 'history-current', t: now, d: first },
      { id: 'history-saved', t: now - 100, d: second },
    ]));
    Object.assign(state.life, first, { gameId: 'history-current' });
  });
  await settings(page);
  await expect(page.locator('#clearLifeHistoryRow')).toHaveCount(0);
  const openLifeSettings = page.locator('#lifeTrackerSettingsRow');
  const life = page.getByRole('dialog', { name: 'Life Tracker', exact: true });
  const clear = life.getByRole('button', { name: /^Clear history/ });
  await openLifeSettings.click();
  await clear.click();
  await expect(page.locator('#settingsCategoryDialog')).toHaveAttribute('inert', '');
  await page.locator('#inAppConfirm .dialog-close').click();
  await expect(clear).toBeFocused();
  expect(await page.evaluate(() => state.life.history)).toEqual(['Alice lost 1 life.']);
  await clear.click();
  await page.getByRole('button', { name: 'Clear history', exact: true }).click();
  await expect(clear).toBeDisabled();
  await expect(life.locator('.card-transfer-close')).toBeFocused();
  expect(await page.evaluate(() => state.life.history)).toEqual([]);
  expect(await page.evaluate(() => state.life.players.map((player) => player.life))).toEqual([19, 30]);
  await page.reload();
  await settings(page);
  await openLifeSettings.click();
  await expect(clear).toBeDisabled();
  expect(await page.evaluate(() => lifeSavesAll().map(({ id, d }) => ({
    id,
    history: d.history,
    lives: d.players.map((player) => player.life),
    turn: d.turnNum,
  })))).toEqual([
    { id: 'history-current', history: [], lives: [19, 30], turn: 4 },
    { id: 'history-saved', history: [], lives: [16, 13], turn: 4 },
  ]);
});

test('the collection preference hides every binder and automatic-folder total while retaining card prices and counts', async ({
  page,
}) => {
  // One binder, Proxies, All wants, All cards and Playing.
  await expect(page.locator('.folder-tile')).toHaveCount(5);
  for (const tile of await page.locator('.folder-sub').all()) await expect(tile).toContainText('€');
  const counts = (await page.locator('.folder-sub').allTextContents()).map((text) =>
    text.split('·')[0].trim(),
  );
  await settings(page);
  await page.locator('#collectionSettingsRow').click();
  await page.getByRole('checkbox', { name: 'Hide binder and folder prices' }).check();
  await page.getByRole('button', { name: 'Close collection', exact: true }).click();
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  const hidden = await page.locator('.folder-sub').allTextContents();
  expect(hidden.map((text) => text.trim())).toEqual(counts);
  expect(hidden.every((text) => !text.includes('€'))).toBe(true);
  await page.locator('[data-binderopen="settings-binder"]').click();
  await expect(page.locator('.col-tile')).toContainText('€5.00');
  await page.reload();
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  expect(await page.evaluate(() => state.hideCollectionFolderPrices)).toBe(true);
  expect(
    (await page.locator('.folder-sub').allTextContents()).every((text) => !text.includes('€')),
  ).toBe(true);
  await settings(page);
  await page.locator('#collectionSettingsRow').click();
  await page.getByRole('checkbox', { name: 'Hide binder and folder prices' }).uncheck();
  await page.getByRole('button', { name: 'Close collection', exact: true }).click();
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  for (const tile of await page.locator('.folder-sub').all()) await expect(tile).toContainText('€');
});

test('Scan cards can launch directly into the collection camera and Back returns to Collection', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await settings(page);
  await page.locator('#personalizationRow').click();
  await expect(page.locator('#startupBody input')).toHaveCount(7);
  await page.getByRole('radio', { name: 'Scan cards', exact: true }).check();
  await expect(page.locator('#personalizationRow .l2')).toContainText('Scan cards on launch');
  await page.reload();
  const scanner = page.getByRole('dialog', { name: 'Scan card camera', exact: true });
  await expect(scanner).toBeVisible();
  await expect(scanner).toHaveAttribute('data-mode', 'collection');
  await expect.poll(() => page.evaluate(() => window.scannerStartupRequests)).toBe(1);
  expect(await page.evaluate(() => state.startupPage)).toBe('scan-collection');
  expect(await page.evaluate(() => state.screen)).toBe('collection');
  await scanner.getByRole('button', { name: 'Close scanner', exact: true }).click();
  await expect(scanner).toHaveCount(0);
  await expect(page.locator('#brandTitle')).toHaveText('COLLECTION');
  await expect(page.locator('#colSearchQ')).toBeVisible();
  await openTool(page, 'settings');
  await page.locator('#personalizationRow').click();
  await expect(page.getByRole('radio', { name: 'Scan cards', exact: true })).toBeChecked();
  await page.setViewportSize({ width: 320, height: 640 });
  expect(
    await page.locator('#startupBody').evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/scanner-startup-option-${info.project.name}.png` });
  await page.reload();
  await expect(scanner).toBeVisible();
  expect(await page.evaluate(() => window.androidBack())).toBe(1);
  await expect(scanner).toHaveCount(0);
  await expect(page.locator('#inAppConfirm')).toHaveCount(0);
  await expect(page.locator('#brandTitle')).toHaveText('COLLECTION');
  expect(errors).toEqual([]);
});

test('explicit shortcuts override scanner startup without requesting camera access', async ({
  page,
}) => {
  await page.evaluate(async () => {
    state.startupPage = 'scan-collection';
    await persistSettings();
  });
  await page.goto('/?go=search');
  await expect(page.locator('#brandTitle')).toHaveText('SEARCH');
  await expect(page.locator('#cardScannerCamera')).toHaveCount(0);
  expect(await page.evaluate(() => window.scannerStartupRequests)).toBe(0);
  expect(await page.evaluate(() => state.startupPage)).toBe('scan-collection');
  await page.reload();
  await expect(page.locator('#cardScannerCamera')).toBeVisible();
});

test('Settings displays the current major changelog and keeps older history out of the view', async ({
  page,
}) => {
  await settings(page);
  await page.locator('#settingsChangelogRow').click();
  const versions = await page
    .locator('#settingsChangelogBody [data-clv]')
    .evaluateAll((buttons) => buttons.map((button) => button.dataset.clv));
  const all = await page.evaluate(() => ({
    current: APP_VERSION,
    versions: changelogAll().map((entry) => entry.v),
  }));
  expect(versions).toEqual(
    all.versions.filter((version) => version.split('.')[0] === all.current.split('.')[0]),
  );
  expect(versions.length).toBeLessThan(all.versions.length);
  await expect(page.locator('#settingsCategoryDialog')).toHaveCount(0);
  const rows = page.locator('#settingsChangelogBody [data-clv]');
  await expect(rows.nth(1)).toHaveAttribute('aria-expanded','false');
  await rows.nth(1).click();
  await expect(rows.nth(1)).toHaveAttribute('aria-expanded','true');
  await expect(
    page.locator('#settingsChangelogBody .cl-entry').first().locator('.cl-notes'),
  ).toBeVisible();
  await page.getByRole('button',{name:'Back to settings'}).click();
  await expect(page.locator('#settingsReleases')).toHaveCount(0);
  await expect(page.locator('#settingsChangelogRow')).toBeVisible();
});

test('new settings controls remain readable across themes on small screens', async ({ page }) => {
  await settings(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addStyleTag({
    content: '*, *::before, *::after { transition: none !important; animation: none !important; }',
  });
  for (const theme of ['dark', 'light'])
    for (const guild of [
      'azorius',
      'dimir',
      'rakdos',
      'gruul',
      'selesnya',
      'orzhov',
      'izzet',
      'golgari',
      'boros',
      'simic',
    ]) {
      await page.evaluate(
        ({ theme, guild }) => {
          state.theme = theme;
          state.guild = guild;
          applyTheme();
        },
        { theme, guild },
      );
      await page.locator('#collectionSettingsRow').click();
      await page.locator('#collectionSettingsBody').scrollIntoViewIfNeeded();
      const display = await auditContrast(page, '#collectionSettingsBody');
      expect(
        display.filter((sample) => sample.ratio < sample.minimum),
        `${theme} ${guild} collection`,
      ).toEqual([]);
      await page.locator('#clearTradeHistoryRow').scrollIntoViewIfNeeded();
      const clear = await auditContrast(page, '#clearTradeHistoryRow');
      expect(
        clear.filter((sample) => sample.ratio < sample.minimum),
        `${theme} ${guild} trade`,
      ).toEqual([]);
      await page.getByRole('button', { name: 'Close collection', exact: true }).click();
      await page.locator('#personalizationRow').click();
      const schemes = page.locator('#guildBody');
      const selected = schemes.locator('[aria-pressed="true"]');
      await selected.scrollIntoViewIfNeeded();
      await expect(selected).toHaveCSS('background-image', 'none');
      await expect(schemes.locator('[aria-pressed="false"]').first()).toHaveCSS(
        'background-image',
        'none',
      );
      const schemeContrast = await auditContrast(page, '#guildBody');
      expect(
        schemeContrast.filter((sample) => sample.ratio < sample.minimum),
        `${theme} ${guild} color schemes`,
      ).toEqual([]);
      await page.getByRole('button', { name: 'Close personalization', exact: true }).click();
    }
});

test('spoiler alerts opt in silently and skip displayed cards, alternate art and repeats', async ({page}, info) => {
  let calls = 0;
  let cards = [{id:'old',name:'Existing preview'}];
  await page.route('**/api/spoilers', route => {
    calls++;
    return route.fulfill({ json: { cards } });
  });
  await page.evaluate(() => {
    window.notices = [];
    window.requests = 0;
    Object.defineProperty(window, 'Notification', { configurable:true, value:{
      permission:'default', requestPermission:async () => {
        window.requests++;
        return Notification.permission='granted';
      }
    }});
    Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{
      getRegistration: async () => ({showNotification:(title,options) => notices.push({title,...options})})
    }});
  });
  await settings(page);
  await page.locator('#notificationsRow').click();
  const toggle = page.locator('#spoilerNotifyEnabled');
  await expect(toggle).not.toBeChecked();
  await page.evaluate(() => checkSpoilerNotices());
  expect(calls).toBe(0);
  expect(await page.evaluate(() => window.requests)).toBe(0);
  await toggle.check();
  await expect.poll(() => page.evaluate(() => spoilerNoticeSettings()?.checked)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.requests)).toBe(1);
  await mkdir('var/previews', {recursive:true});
  await page.screenshot({path:'var/previews/spoiler-settings-'+info.project.name+'.png'});
  const check = () => page.evaluate(() => {
    const current = spoilerNoticeSettings();
    current.day = null;
    localStorage.setItem(SPOILER_NOTICE_KEY, JSON.stringify(current));
    return checkSpoilerNotices(new Date("2026-03-29T11:00:00Z"));
  });
  await page.evaluate(() => {
    reportSpoilersSeen([{id:'first',oracle_id:'seen'}]);
    return checkSpoilerNotices(new Date("2026-03-29T10:59:00Z"));
  });
  expect(calls).toBe(1);
  expect(await page.evaluate(() => notices)).toEqual([]);
  cards = [{id:'art',oracle_id:'seen',name:'Viewed'}, {id:'tok',layout:'token',name:'Token'},
    {id:'new',name:'New card',oracle_id:'unique'},{id:'alt',name:'New card',oracle_id:'unique'}];
  await check();
  cards.push({id:'old',name:'Existing preview'});
  await check();
  expect(await page.evaluate(() => notices)).toMatchObject([
    {title:'Deckhand · Spoilers',tag:'deckhand-spoilers',body:'1 new spoiler — New card'}
  ]);
  await page.locator('#settingsCategoryDialog .card-transfer-close').click();
  await page.locator('#notificationsRow').click();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.evaluate(() => checkSpoilerNotices());
  expect(calls).toBe(3);
  expect(await page.evaluate(() => spoilerNoticeSettings())).toBeNull();
});

test('spoiler alerts fall back in app and disregard checks completed after opt-out', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(window,'Notification',{value:{permission:'denied'},configurable:true});
  });
  await page.route('**/api/spoilers',route => route.fulfill({json:{cards:[]}}));
  await settings(page);
  await page.locator('#notificationsRow').click();
  const toggle = page.locator('#spoilerNotifyEnabled');
  await toggle.check();
  await expect(page.locator('#spoilerNotifyStatus')).toContainText('in Deckhand');
  await expect.poll(() => page.evaluate(() => spoilerNoticeSettings()?.checked)).toBeGreaterThan(0);
  const notices = await page.evaluate(async () => {
    const messages = [];
    toast = (text) => messages.push(text);
    window.testCheck = (cards) => {
      const current = spoilerNoticeSettings();
      current.day = null;
      localStorage.setItem(SPOILER_NOTICE_KEY, JSON.stringify(current));
      window.fetch = async () => ({ok:true,json:async () => ({cards})});
      return checkSpoilerNotices(new Date("2026-03-29T11:00:00Z"));
    };
    await testCheck([{id:'a',name:'One'},{id:'b',name:'Two'}]);
    const pending = testCheck([{id:'c',name:'Three'}]);
    document.querySelector('#spoilerNotifyEnabled').click();
    await pending;
    return messages;
  });
  expect(notices).toEqual(['2 new spoilers — One, Two']);
  await expect(toggle).not.toBeChecked();
});

test('update notifications can be muted without hiding version history', async ({page}) => {
  await settings(page);
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(page.locator('#settingsCategoryDialog h3')).toHaveCount(0);
  const notices = page.getByLabel('App updates');
  await expect(notices).toBeChecked();
  await notices.uncheck();
  await page.reload();
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page.evaluate(() => {
    localStorage.setItem(LS_PREFIX + 'seenVersion', '2.4.40');
    maybeShowChangelog();
    showPwaUpdate();
  });
  await expect(page.locator('#pwaUpdate, #changelogScrim')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem(LS_PREFIX + 'seenVersion') === APP_VERSION)).toBe(true);
  await settings(page);
  await page.locator('#settingsChangelogRow').click();
  await expect(page.locator('#settingsChangelogBody')).toBeVisible();
});

test('push registers the silent baseline, updates viewed cards and removes the last subscription', async ({page}) => {
  const posts = [];
  await page.route('**/api/notifications',async route=>{
    if(route.request().method()==='POST') posts.push(route.request().postDataJSON());
    return route.continue();
  });
  await page.route('**/api/spoilers',route=>route.fulfill({json:{cards:[{id:'one',name:'First'}]}}));
  await page.evaluate(()=>{
    let sub;
    Object.defineProperty(window,'Notification',{value:{permission:'granted'},configurable:true});
    Object.defineProperty(window,'PushManager',{value:class {}, configurable:true});
    const reg={active:true,pushManager:{
      getSubscription:async()=>sub,
      subscribe:async options=>{
        if(!options.userVisibleOnly || options.applicationServerKey.length!==65) throw Error('Invalid key');
        const base64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
        const endpoint='https://fcm.googleapis.com/fcm/send/'+crypto.randomUUID();
        const keys={auth:base64url(crypto.getRandomValues(new Uint8Array(16))),p256dh:base64url(options.applicationServerKey)};
        return sub={options,toJSON:()=>({endpoint,keys}),unsubscribe:async()=>{sub=null;}};
      },
    }};
    Object.defineProperty(navigator,'serviceWorker',{value:{getRegistration:async()=>reg},configurable:true});
  });
  await settings(page);
  await page.locator('#notificationsRow').click();
  await page.locator('#spoilerNotifyEnabled').check();
  await expect.poll(()=>page.evaluate(()=>dailyPush.spoilers)).toBe(true);
  expect(posts.at(-1).spoilers.known).toEqual(['one']);
  await page.evaluate(()=>reportSpoilersSeen([{id:'two'}]));
  await expect.poll(()=>posts.at(-1).spoilers.known).toEqual(['one','two']);
  await page.locator('#spoilerNotifyEnabled').uncheck();
  await expect.poll(()=>posts.at(-1).remove).toBe(true);
  await expect.poll(()=>page.evaluate(()=>dailyPush.spoilers)).toBe(false);
});
