import { openTool, railLink } from './helpers/navigation.mjs';
import { expectBottomSheet } from './helpers/sheets.mjs';
import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname === '/api/news') return route.fulfill({ json: { items: [] } });
    if (url.pathname.startsWith('/api/scryfall/'))
      return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    return url.origin === 'http://127.0.0.1:3100' ? route.continue() : route.abort();
  });
  await page.goto('/');
  await page
    .locator('.app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  await page.evaluate(() => {
    state.guild = 'dimir';
    applyTheme();
    state.decksIndex = [];
    state.collection.binders = [
      { id: 'blue', name: 'Blue binder', face: '/icon-192.png' },
      { id: 'rare', name: 'Rare binder' },
    ];
    state.collection.items = [
      {
        name: 'Loose Adept',
        qty: 1,
        eur: 2,
        set: 'tst',
        cn: '1',
        cond: 'NM',
        colors: ['U'],
        rarity: 'common',
        type_line: 'Creature',
        img: '/icon-192.png',
      },
      {
        name: 'Filed Mage',
        qty: 2,
        eur: 5,
        set: 'tst',
        cn: '2',
        cond: 'NM',
        colors: ['U'],
        rarity: 'rare',
        type_line: 'Creature',
        img: '/icon-192.png',
        binder: 'blue',
      },
      {
        name: 'Rare Sage',
        qty: 1,
        eur: 3,
        set: 'tst',
        cn: '3',
        cond: 'NM',
        colors: ['G'],
        rarity: 'rare',
        type_line: 'Creature',
        img: '/icon-192.png',
        binder: 'rare',
      },
    ];
    _bulkIdx = { cards: [], byName: new Map() };
    render();
  });
});

test('Collection headings lead their folders and Unsorted shows only unfiled cards', async ({
  page,
}, info) => {
  for (const [heading, group] of [
    ['#collectionBindersTitle', '[aria-labelledby="collectionBindersTitle"] .deck-grid'],
    ['#collectionAutomaticTitle', '[aria-labelledby="collectionAutomaticTitle"] .deck-grid'],
    ['#collectionUnsortedTitle', '.collection-page .col-grid'],
  ]) {
    const label = await page.locator(heading).boundingBox();
    const grid = await page.locator(group).boundingBox();
    expect(label.y + label.height).toBeLessThanOrEqual(grid.y);
    const toggle=page.locator(heading).getByRole('button');
    await toggle.click();
    await expect(page.locator(group)).toBeHidden();
    await toggle.click();
    await expect(page.locator(group)).toBeVisible();
  }
  await expect(page.locator('.collection-page .col-tile .l1')).toHaveText(['Loose Adept']);
  await expect(page.locator('.collection-page .col-tile')).toHaveCSS('border-top-width', '1px');
  await expect(page.locator('[data-binderopen="blue"]')).toContainText('Blue binder');
  await expect(page.locator('[data-binderopen="__all__"]')).toContainText('4 cards');
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/collection-folders-${info.project.name}.png` });
  const binder = page.locator('[data-binderopen="blue"]');
  await expect(binder.locator('.library-tile-art')).toHaveAttribute('src', '/icon-192.png');
  await expect(binder.locator('.binder-glyph-row')).toBeVisible();
  await expect(binder.locator('.deck-sharing')).toHaveAttribute('aria-label','private');
  await expect(page.locator('[data-binderopen="__all__"] .deck-sharing')).toHaveCount(0);
  await page.evaluate(() => { state.collection.binders[0].friendsVisible = true; render(); });
  await expect(binder.locator('.deck-sharing')).toHaveAttribute('aria-label','friends');
  await expect(binder).toContainText('2 cards');
  await binder.dispatchEvent('pointerdown', { pointerType: 'touch', clientX: 120, clientY: 250 });
  await expect(page.locator('#tileMenuPop')).toBeVisible();
  await binder.dispatchEvent('pointerup');
  await expect(page.locator('#tileMenuPop button')).toHaveCount(3);
  await expect(page.locator('#tileMenuPop')).toContainText('Cover art');
});

test('Unsorted shows spare copies and removing them leaves Playing copies intact', async ({
  page,
}) => {
  await page.evaluate(() => {
    const card = {
      name: 'Shared adept',
      set: 'tst',
      collector_number: '1',
      type_line: 'Creature',
      image_uris: { normal: '/icon-192.png' },
    };
    state.collection.items = [
      {
        name: card.name,
        set: 'tst',
        cn: '1',
        type_line: 'Creature',
        img: '/icon-192.png',
        qty: 4,
        cond: 'NM',
      },
      {
        name: 'Wanted proxy',
        set: 'tst',
        cn: '2',
        type_line: 'Artifact',
        img: '/icon-192.png',
        qty: 1,
        cond: 'NM',
      },
    ];
    state.decksIndex = [
      {
        id: 'playing',
        name: 'Playing deck',
        format: 'modern',
        cards: [
          { ...card, proxy: false },
          { ...card, proxy: false },
          { ...card, name: 'Wanted proxy', proxy: true },
        ],
        maybeboard: [],
      },
    ];
    render();
  });
  await expect(page.locator('.col-tile .l1')).toHaveText(['Shared adept']);
  await expect(page.locator('.col-tile .vg-qty')).toHaveText('×2');
  const tile = page.locator('.col-tile');
  await tile.dispatchEvent('pointerdown', { pointerType: 'touch', clientX: 80, clientY: 400 });
  await expect(page.locator('#colSelFab')).toHaveText('2');
  await tile.dispatchEvent('pointerup');
  await page.locator('#colSelFab').click();
  if (await page.evaluate(() => isDesk())) {
    await expect(page.locator('#fabMenu .fab-action-label')).toHaveText([
      'Select all', 'Deselect all', 'Add to deck…', 'Add to binder…', 'Add to Wants…', 'Add to trade', 'Remove from collection',
    ]);
  }
  await page
    .locator('#fabMenu')
    .getByRole('button', { name: /Remove from collection/ })
    .click();
  await expect(page.locator('#inAppConfirm')).toContainText('Remove 2 cards');
  await page.locator('#iacOk').click();
  await expect(page.locator('.col-tile')).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.items[0].qty)).toBe(2);
  expect(await page.evaluate(() => computePlaying()[0].qty)).toBe(2);
  expect(
    await page.evaluate(() =>
      getDeck('playing')
        .cards.slice(0, 2)
        .some((card) => card.proxy),
    ),
  ).toBe(false);
});

test('Trade stays available alongside folder actions', async ({
  page,
}, info) => {
  const trade = info.project.name === 'desktop' ? railLink(page, 'trade') : page.locator('#tradeBtn');
  await expect(trade).toBeVisible();
  await page.locator('[data-binderopen="__all__"]').click();
  await expect(trade).toBeVisible();
  await expect(page.locator('#binderSettingsBtn')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Collection stats', exact: true })).toBeVisible();
  await page.evaluate(() => openBinderIn('blue'));
  await expect(trade).toBeVisible();
  await expect(page.locator('#collectionStatsBtn')).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit binder settings', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Binder settings', exact: true })).toBeVisible();
  await page.locator('#brBack').click();
  await expect(page.locator('#binderRulesSheet')).toHaveCount(0);
  await page.locator('#binderFab').click();
  await expect(page.locator('#bfAddCard, #bfScanCards, #bfImport')).toHaveCount(3);
  await expect(page.locator('#bfScanCards')).toHaveText('Scan cards');
  await expect(page.locator('#bfRules')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    document.getElementById('fabMenu')?.remove();
    openBinderIn('__wants__');
  });
  await expect(trade).toBeVisible();
  await expect(page.locator('#collectionStatsBtn, #binderSettingsBtn')).toHaveCount(0);
  await trade.click();
  if (info.project.name === 'desktop') {
    await expect(page.locator('#desktopTradePanel')).toBeVisible();
    await page.locator('#desktopTradeBack').click();
  } else {
    await expect(page.locator('#brandTitle')).toHaveText('TRADE');
    await page.goBack();
  }
  await openTool(page, 'trade');
  if (info.project.name === 'desktop')
    await expect(page.locator('#desktopTradePanel .ov-title')).toHaveText('Trade');
  else await expect(page.locator('#brandTitle')).toHaveText('TRADE');
});

test('Scan cards from a binder adds selected scans and reviewed cards to that binder', async ({
  page,
}) => {
  const card = {
    id: '7286819f-6c57-4503-898c-528786ad86e9',
    oracle_id: 'ca16b32c-3f1e-4f8d-821a-064f922c45d8',
    name: 'Binder scan fixture',
    set: 'tst',
    set_name: 'Test set',
    collector_number: '1',
    type_line: 'Artifact',
    colors: [],
    image_uris: { normal: '/icon-192.png', small: '/icon-192.png' },
    prices: {},
  };
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/scryfall/cards/' + card.id, (route) => route.fulfill({ json: card }));
  await page.evaluate((card) => {
    state.scannerIgnoreSession = false;
    // One of the two unfiled copies is in a deck. A new binder stack must
    // not displace it and make the Unsorted count increase.
    // The deck refers to another edition, so Playing uses a name match.
    state.decksIndex = [{ id: 'existing', name: 'Existing', cards: [{ ...card, set: 'old', proxy: false }] }];
    state.collection.items = [
      {
        name: card.name,
        set: 'tst',
        cn: '1',
        cond: 'NM',
        qty: 2,
        binder: null,
        img: '/icon-192.png',
      },
    ];
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Test camera unavailable', 'NotAllowedError');
    };
    const createLog = scannerCreateLog;
    scannerCreateLog = (...args) => (window.binderScanLog = createLog(...args));
    window.binderScanDetection = {
      cardId: card.id,
      secondaryId: card.oracle_id,
      cardPresent: true,
      cornersValid: true,
      confidence: 1,
      score: 1,
      thumb: '/icon-192.png',
    };
    openBinderIn('blue');
  }, card);
  await page.locator('#binderFab').click();
  await page.locator('#bfScanCards').click();
  const camera = page.getByRole('dialog', { name: 'Scan card camera', exact: true });
  await expect(camera).toBeVisible();
  const compactHistory = await page.locator('#scannerHistoryButton').isVisible();
  if (compactHistory) await page.locator('#scannerHistoryButton').click();
  await page.evaluate(() => {
    binderScanLog.append({ ...binderScanDetection });
    binderScanLog.append({ ...binderScanDetection });
  });
  await expect(page.locator('.scanner-detection[data-state="ready"]')).toHaveCount(2);
  await page.locator('.scanner-detection-button').first().click({ delay: 560 });
  await page.locator('#scannerAddAll').click();
  await expect(page.locator('.scanner-detection')).toHaveCount(1);
  expect(await page.evaluate(() => collectionUnsortedItems().map((item) => item.qty))).toEqual([1]);
  await page.locator('#scannerSelectAll').click();
  await page.locator('#scannerAddAll').click();
  await expect(page.locator('.scanner-detection')).toHaveCount(0);
  expect(
    await page.evaluate(() => state.collection.items.find((item) => item.binder === 'blue').qty),
  ).toBe(2);
  expect(await page.evaluate(() => state.collection.items.find((item) => !item.binder).qty)).toBe(
    2,
  );
  await page.evaluate(() => binderScanLog.append({ ...binderScanDetection }));
  await expect(page.locator('.scanner-detection[data-state="ready"]')).toHaveCount(1);
  await page.locator('.scanner-detection-button').click();
  const review = page.getByRole('dialog', { name: 'Review scanned card', exact: true });
  await expect(review.locator('#acBinder')).toHaveValue('blue');
  await review.locator('#acAdd').click();
  await expect(review).toHaveCount(0);
  await expect(page.locator('.scanner-detection')).toHaveCount(0);
  expect(
    await page.evaluate(() => state.collection.items.find((item) => item.binder === 'blue').qty),
  ).toBe(3);
  expect(await page.evaluate(() => state.collection.items.find((item) => !item.binder).qty)).toBe(
    2,
  );
  if (compactHistory) await page.locator('#scannerCameraBack').click();
  await page.locator('#scannerCameraBack').click();
  await expect(camera).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('All cards stats keep total value and old history when search filters hide cards', async ({
  page,
}) => {
  await page.evaluate(() => {
    const day = new Date();
    const iso = (days) => new Date(day.getTime() - days * 86400000).toISOString().slice(0, 10);
    localStorage.removeItem(LS_PREFIX + 'collectionTrends');
    _collectionTrends = null;
    _phist = {
      '__col:all': [[iso(2), 10]],
      '__col:__all__': [[iso(1), 12]],
      '__print:tst:1:nonfoil': [
        [iso(1), 1],
        [iso(0), 2],
      ],
    };
    openBinderIn('__all__');
  });
  const query = page.locator('#colSearchQ');
  await query.fill('Loose');
  await query.press('Enter');
  await expect(page.locator('.collection-page .col-tile .l1')).toHaveText(['Loose Adept']);
  await page.locator('#collectionStatsBtn').click();
  await expect(page.locator('#phOverlay .brand-txt')).toHaveText('Collection Value');
  await expect(page.locator('.collection-stats-summary strong')).toHaveText(['€15.00', '4']);
  await expect(page.locator('#phChart polyline')).toHaveCount(1);
  await expect(page.locator('.ph-legend')).toContainText('Cards owned');
  await expect(page.locator('#phChart circle[data-series="count"]')).toHaveCount(1);
  expect(await page.evaluate(() => priceHistOf('__col:all').map((p) => p[1]))).toEqual([
    10, 12, 15,
  ]);
  await expect(page.locator('#phOverlay main')).toContainText('Biggest risers');
  const riser = page.locator('#phOverlay .ph-movers [data-phcard]').first().locator('span').last();
  await expect(riser).toContainText('+€');
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => {
      state.theme = theme;
      applyTheme();
    }, theme);
    const green = await riser.evaluate((el) => {
      const [r, g, b] = getComputedStyle(el).color.match(/\d+/g).map(Number);
      return g > r && g > b;
    });
    expect(green, `${theme} collection riser is green`).toBe(true);
  }
  await page.evaluate(() => closeTopOverlay());
  await expect(page.locator('#phOverlay')).toHaveCount(0);
  await expect(query).toHaveValue('Loose');
  await page.evaluate(() => {
    state.collection.items = [];
    render();
  });
  await page.locator('#collectionStatsBtn').click();
  await expect(page.locator('.collection-stats-summary strong')).toHaveText(['€0.00', '0']);
  expect(await page.evaluate(() => priceHistOf('__col:all').at(-1)[1])).toBe(0);
  expect(await page.evaluate(() => priceHistOf('__col:all').at(-1)[2])).toBe(0);
});

test('Collection value opens its loading shell before reading data and safely cancels or retries loading', async ({
  page,
}) => {
  const initial = await page.evaluate(() => {
    window.realHistoryYield = priceHistoryYield;
    window.historyContinue = null;
    window.historyReads = 0;
    const originalRead = priceHistOf;
    window.realHistoryRead = originalRead;
    priceHistOf = (...args) => {
      historyReads++;
      return originalRead(...args);
    };
    priceHistoryYield = () =>
      new Promise((resolve) => {
        historyContinue = resolve;
      });
    openCollectionStats();
    return { loading: !!document.querySelector('#phLoading .spinner'), reads: historyReads };
  });
  expect(initial).toEqual({ loading: true, reads: 0 });
  await expect(page.locator('#phOverlay .brand-txt')).toHaveText('Collection Value');
  await expect(page.locator('#phLoading')).toBeVisible();
  await expect(page.locator('#phOverlay main')).toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => {
    closeTopOverlay();
  });
  await expect(page.locator('#phOverlay')).toHaveCount(0);
  await page.evaluate(() => historyContinue());
  expect(await page.evaluate(() => historyReads)).toBe(0);
  await page.evaluate(() => {
    priceHistoryYield = realHistoryYield;
    let fail = true;
    priceHistOf = (...args) => {
      if (fail) {
        fail = false;
        throw new Error('Fixture load failure');
      }
      return realHistoryRead(...args);
    };
    openCollectionStats();
  });
  await expect(page.locator('#phOverlay [role="alert"]')).toHaveText(
    'History could not be loaded.',
  );
  await page.locator('#phRetry').click();
  await expect(page.locator('#phOverlay main')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.collection-stats-summary strong')).toHaveText(['€15.00', '4']);
  await expect(page.locator('#phLoading')).toHaveCount(0);
});

test('tapping collection stats paints loading frames without reprocessing the underlying card grid', async ({
  page,
}, info) => {
  const activate = (button) => (info.project.name === 'mobile' ? button.tap() : button.click());
  test.setTimeout(45000);
  await page.evaluate(() => {
    state.collection.items = Array.from({ length: 1000 }, (_, i) => ({
      name: 'Paint fixture ' + i,
      qty: 1,
      eur: 2,
      cond: 'NM',
      set: 'tst',
      cn: String(i),
      img: '/icon-192.png',
      type_line: 'Artifact',
      legal_cmd: 'legal',
    }));
    openBinderIn('__all__');
  });
  await expect(page.locator('.collection-page .col-tile').first()).toBeVisible();
  expect(await page.evaluate(() => collectionGridIndices().length)).toBe(1000);
  await page.evaluate(async () => {
    const nextFrames = () => new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    // Let the folder's navigation reset finish before setting the test scroll.
    await nextFrames();
    const scroller = document.querySelector('.collection-page .page-content');
    scroller.scrollTop = 500;
    await nextFrames();
    window.collectionPaintFrames = [];
    window.backgroundEnhancements = 0;
    window.suspendedTitleReads = 0;
    window.savedHeaderHeight = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--app-header-h'),
    );
    const title = document.getElementById('brandTitle');
    const width = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth').get;
    Object.defineProperty(title, 'clientWidth', {
      configurable: true,
      get() {
        if (document.getElementById('root').hasAttribute('data-render-suspended'))
          suspendedTitleReads++;
        return width.call(this);
      },
    });
    window.savedCollectionTile = document.querySelector('.collection-page .col-tile');
    window.savedCollectionScroll = scroller.scrollTop;
    document.querySelector('#colSearchQ').value = 'Keep this input';
    for (const name of ['hardenInputs', 'enhanceSelects', 'enhanceSearchFields']) {
      const original = window[name];
      window[name] = (...args) => {
        if (
          document.getElementById('phOverlay') &&
          (!args[0] || args[0] === document || args[0] === document.getElementById('root'))
        )
          backgroundEnhancements++;
        return original(...args);
      };
    }
    const snapshot = () =>
      collectionPaintFrames.push({
        loading: !!document.querySelector('#phLoading .spinner'),
        graphBusy: document.querySelector('#phOverlay main')?.getAttribute('aria-busy'),
        background: getComputedStyle(document.getElementById('root')).contentVisibility,
        headerHeight: parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--app-header-h'),
        ),
      });
    document.querySelector('#collectionStatsBtn').addEventListener(
      'click',
      () => {
        setTimeout(fitBrandTitle, 0); // A title-fit timer from the underlying collection may still be pending.
        requestAnimationFrame(() => {
          snapshot();
          requestAnimationFrame(snapshot);
        });
      },
      { capture: true, once: true },
    );
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  try {
    await activate(page.locator('#collectionStatsBtn'));
    await expect.poll(() => page.evaluate(() => collectionPaintFrames.length)).toBe(2);
    const headerHeight = await page.evaluate(() => savedHeaderHeight);
    expect(await page.evaluate(() => collectionPaintFrames)).toEqual([
      { loading: true, graphBusy: 'true', background: info.project.name==='desktop'?'visible':'hidden', headerHeight },
      { loading: true, graphBusy: 'true', background: info.project.name==='desktop'?'visible':'hidden', headerHeight },
    ]);
    await expect(page.locator('.collection-stats-summary strong')).toHaveText(['€2000.00', '1000']);
    expect(await page.evaluate(() => backgroundEnhancements)).toBe(0);
    expect(await page.evaluate(() => suspendedTitleReads)).toBe(0);
    await page.evaluate(() => closeTopOverlay());
    await expect(page.locator('#phOverlay')).toHaveCount(0);
    expect(
      await page.evaluate(() => ({
        sameTile: document.querySelector('.collection-page .col-tile') === savedCollectionTile,
        sameScroll:
          document.querySelector('.collection-page .page-content').scrollTop ===
          savedCollectionScroll,
        suspended: document.getElementById('root').hasAttribute('data-render-suspended'),
      })),
    ).toEqual({ sameTile: true, sameScroll: true, suspended: false });
    await expect(page.locator('#colSearchQ')).toHaveValue('Keep this input');
    await activate(page.locator('#collectionStatsBtn'));
    await expect(page.locator('#phOverlay')).toBeVisible();
    if(info.project.name==='desktop') await page.locator('.app > .app-navigation').getByRole('button',{name:'Decks',exact:true}).click();
    else await page.locator('#phOverlay [data-ovnav="page:decks"]').click();
    await expect(page.locator('.decks-page')).toBeVisible();
    await expect(page.locator('#root')).not.toHaveAttribute('data-render-suspended');
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await cdp.detach();
  }
});

test('Collection value charts owned copies on a separate scale and reads both series by day', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    const day = new Date();
    const iso = (days) => new Date(day.getTime() - days * 86400000).toISOString().slice(0, 10);
    localStorage.removeItem(LS_PREFIX + 'collectionTrends');
    _collectionTrends = null;
    _phist = {
      '__col:all': [
        [iso(3), 8],
        [iso(2), 10, 2],
        [iso(1), 12, 3],
      ],
    };
    openCollectionStats();
  });
  await expect(page.locator('#phChart polyline[data-series="value"]')).toHaveCount(1);
  await expect(page.locator('#phChart polyline[data-series="count"]')).toHaveCount(1);
  await expect(page.locator('#phChart circle[data-series="count"]')).toHaveCount(3);
  expect(await page.evaluate(() => priceHistOf('__col:all').at(-1).slice(1))).toEqual([15, 4]);
  const valueLine = page.locator('#phChart polyline[data-series="value"]');
  const points = await valueLine.evaluate((el) =>
    el
      .getAttribute('points')
      .split(' ')
      .map((p) => p.split(',').map(Number)),
  );
  const svg = await page.locator('#phChart svg').boundingBox();
  const selectDay = async (index) => {
    await page.locator('#phChart svg').dispatchEvent('pointerdown', {
      clientX: svg.x + (points[index][0] / 380) * svg.width,
    });
    await page.locator('#phChart svg').dispatchEvent('pointerup');
  };
  await selectDay(0);
  await expect(page.locator('#phTip')).toContainText('€8.00');
  await expect(page.locator('#phTip')).toContainText('Cards owned: not recorded');
  await expect(page.locator('#phCountDot')).toHaveAttribute('visibility', 'hidden');
  await selectDay(2);
  await expect(page.locator('#phTip')).toContainText('€12.00');
  await expect(page.locator('#phTip')).toContainText('Cards owned: 3');
  await expect(page.locator('#phCountDot')).toHaveAttribute('visibility', 'visible');
  await selectDay(3);
  await expect(page.locator('#phTip')).toContainText('€15.00');
  await expect(page.locator('#phTip')).toContainText('Cards owned: 4');
  await expect(page.locator('#phChart .ph-grid line')).toHaveCount(10);
  await expect(page.locator('#phGraph button')).toHaveCount(0);
  await expect(page.locator('#phOverlay')).not.toContainText(/Tap the chart|recorded from|Pinch to zoom|Drag to move|Change per copy/);
  const line = await valueLine.boundingBox();
  const x = line.x + line.width * 0.8, y = line.y + line.height * 0.5;
  const count = () => valueLine.evaluate((el) => el.points.length);
  if (info.project.name === 'desktop') {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -100);
    await expect.poll(count).toBe(3);
    await page.mouse.wheel(0, -100);
    await expect.poll(count).toBe(2);
    await page.mouse.move(line.x + 5, y);
    await page.mouse.down();
    await page.mouse.move(line.x + line.width, y, {steps: 6});
    await page.mouse.up();
  } else {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, ...xs) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: xs.map((x, id) => ({x, y, id: id+1})),
    });
    await touch('touchStart', x-10, x+10);
    await touch('touchMove', x-35, x+35);
    await touch('touchEnd');
    await expect.poll(count).toBe(2);
    await touch('touchStart', line.x + 5);
    await touch('touchMove', line.x + line.width);
    await touch('touchEnd');
    await cdp.detach();
  }
  await expect(page.locator('#phGraph')).toContainText('€10.00 → €12.00');
  await page.locator('.ph-plot').press('Home');
  await expect.poll(count).toBe(4);
  const overflow = await page
    .locator('#phOverlay main')
    .evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(overflow).toBe(false);
  for (const theme of ['dark', 'light']) {
    await page.evaluate((theme) => {
      state.theme = theme;
      applyTheme();
    }, theme);
    await expect(page.locator('.ph-legend')).toBeVisible();
    const strokes = await page
      .locator('#phChart polyline')
      .evaluateAll((lines) => lines.map((line) => getComputedStyle(line).stroke));
    expect(strokes[0]).not.toBe(strokes[1]);
    await mkdir('var/previews', { recursive: true });
    await page.screenshot({
      path: `var/previews/collection-value-${theme}-${info.project.name}.png`,
    });
  }
  await page.evaluate(() => {
    closeTopOverlay();
    openPriceHistory('Loose Adept');
  });
  await expect(page.locator('.ph-legend')).toHaveCount(0);
  await expect(page.locator('#phChart [data-series="count"]')).toHaveCount(0);
});

test('binder settings end with a confirmed delete action that keeps cards in Unsorted', async ({page}) => {
  await page.locator('[data-binderopen="blue"]').click();
  await page.getByRole('button', { name: 'Edit binder settings' }).click();
  const editor = page.getByRole('dialog', { name: 'Binder settings' });
  const remove = editor.getByRole('button', { name: 'Delete binder' });
  await expect(editor.locator('.binder-settings-body > :last-child')).toHaveId('brDelete');
  await remove.click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('Blue binder');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(remove).toBeFocused();
  expect(await page.evaluate(() => state.collection.items[1].binder)).toBe('blue');
  await remove.click();
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator('[data-binderopen="blue"]')).toHaveCount(0);
  await expect(page.locator('[data-binderopen="rare"]')).toBeVisible();
  expect(await page.evaluate(() => {
    const saved = loadCollection();
    return [saved.binders.map(b => b.id), ...saved.items.map(i => [i.binder || null, i.qty])];
  })).toEqual([['rare'], [null, 1], [null, 2], ['rare', 1]]);
});

test('new binder settings keep the header fixed while scrolling and save layout and auto-fill on close', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => {
    state.collection.items = [];
    render();
  });
  await page.locator('#colFab').click();
  await page.locator('#fabAddBinder').click();
  await expect(page.locator('#inAppPrompt input[type=checkbox]')).not.toBeChecked();
  await page.locator('#iapInput').fill('New archive');
  await page.locator('#iapOk').click();
  const editor = page.getByRole('dialog', { name: 'Binder settings', exact: true });
  await expect(editor).toBeVisible();
  await expect(editor.locator('#brDelete')).toHaveCount(0);
  await expect
    .poll(() => page.locator('#binderRulesSheet').evaluate((el) => getComputedStyle(el).transform))
    .toBe('none');
  const rect = await editor.boundingBox();
  if(info.project.name==='desktop'){
    expect(rect.x+rect.width).toBe(page.viewportSize().width);
    expect(rect.width).toBe(459);
  } else await expectBottomSheet(page, editor);
  expect(await page.locator('.app').evaluate((el) => el.inert)).toBe(info.project.name!=='desktop');
  const head = editor.locator('.app-titlebar');
  const close = head.locator('#brBack');
  await expect(editor.locator('#brSave')).toHaveCount(0);
  const reset = head.locator('#brNone');
  await expect(reset).toHaveAccessibleName('Skip for now');
  await expect(close).toBeInViewport();
  await expect(close).toHaveAccessibleName('Close binder settings');
  expect((await reset.boundingBox()).x).toBeLessThan((await close.boundingBox()).x);
  const fixed = await head.boundingBox();
  await expect(editor.locator('.binder-settings-card').first()).toContainText('Visibility');
  await expect(page.locator('#brFriends')).not.toBeChecked();
  await page.locator('#brFriends').check();
  await page.locator('#brGroup .br-dd-btn').click();
  await page.locator('#brGroup [data-v="color"]').click();
  await page.locator('#brSort .br-dd-btn').click();
  await page.locator('#brSort [data-v="price"]').click();
  await page.locator('[data-brk="rarity"][data-brv="rare"]').click();
  await expect(page.locator('[data-brk="rarity"][data-brv="rare"]')).toHaveClass(/active/);
  expect(await head.boundingBox()).toEqual(fixed);
  await expect(close).toBeInViewport();
  await expect(reset).toBeInViewport();
  await page.screenshot({ path: `var/previews/binder-settings-${info.project.name}.png` });
  await close.click();
  await expect(page.locator('#binderRulesSheet')).toHaveCount(0);
  expect(await page.locator('.app').evaluate((el) => el.inert)).toBe(false);
  expect(await page.evaluate(() => state.collection.binders.at(-1))).toMatchObject({
    name: 'New archive',
    friendsVisible: true,
    view: { group: 'color', sort: 'price', sortDir: 'desc' },
    rules: { rarity: ['rare'] },
  });
  await page.locator('#binderSettingsBtn').click();
  await expect(page.locator('#brSort .cs-label')).toHaveText('Price (high–low)');
  await page.locator('[data-brk="rarity"][data-brv="rare"]').click();
  await page.locator('#brFriends').uncheck();
  await page.goBack();
  await expect(page.locator('#binderRulesSheet')).toHaveCount(0);
  const changed = await page.evaluate(() => state.collection.binders.at(-1));
  expect(changed.friendsVisible).toBe(false);
  expect(changed.rules).toBeUndefined();
  expect(errors).toEqual([]);
});

test('binder headers pin below the active search controls as the cards scroll',async({page})=>{
  await page.evaluate(()=>{
    state.collection.binders[0].view={group:'type',sort:'name'};
    state.collection.items=Array.from({length:270},(_,i)=>({
      ...state.collection.items[1],name:'Card '+i,cn:String(i),type_line:['Creature','Artifact','Land'][Math.floor(i/90)],
    }));
    openBinderIn('blue');
  });
  const groups=page.locator('.collection-card-group');
  await expect(groups).toHaveCount(3);
  for(const group of [groups.first(),groups.last(),groups.first()]){
    const delta=await group.evaluate(el=>{
      const viewport=el.closest('.tab-viewport');
      viewport.scrollTop+=el.getBoundingClientRect().top+400;
      const field=viewport.querySelector('.sticky-searchbar');
      const bar=field || document.querySelector('.app-header');
      return el.querySelector('h2').getBoundingClientRect().top-bar.getBoundingClientRect().bottom-(field?12:0);
    });
    expect(delta).toBeCloseTo(0,0);
  }
  const heading=groups.first().locator('.col-group-label');
  const edge=(await heading.boundingBox()).y;
  for (const index of [0,1]) {
    await groups.nth(index).locator('.col-group-toggle').click();
    await expect(groups.nth(index).locator('.col-group')).toBeHidden();
    const next=groups.nth(index+1);
    const label=await next.locator('.col-group-label').boundingBox();
    expect(Math.abs(label.y-edge)).toBeLessThan(1);
    // A sticky heading can stay pinned while the underlying cards are scrolled away.
    const first=next.locator('.col-tile').first();
    await expect(first).toBeInViewport();
    expect((await first.boundingBox()).y).toBeGreaterThanOrEqual(label.y+label.height-1);
  }
});

test('binder groups collapse independently and expand with touch or keyboard in every mode', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const mode of ['color', 'rarity', 'finish', 'type']) {
    await page.evaluate((mode) => {
      state.collection.binders[0].view = { group: mode, sort: 'name' };
      state.collection.items.forEach((item, index) => {
        item.binder = 'blue';
        item.foil = index === 0;
        if (index === 2) item.type_line = 'Artifact';
      });
      openBinderIn('blue');
      state.colSel = new Set([0]);
      render();
    }, mode);
    const toggle = page.locator('.col-group-toggle').first();
    const count = await toggle.locator('.cg-n').textContent();
    const controlled = page.locator('#' + (await toggle.getAttribute('aria-controls')));
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(controlled).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(controlled).toBeHidden();
    await expect(page.locator('.col-group').nth(1)).toBeVisible();
    await expect(toggle.locator('.cg-n')).toHaveText(count.trim());
    expect(await page.evaluate(() => Array.from(state.colSel))).toEqual([0]);
    await expect(page.locator('#colSelFab')).toHaveText('1');
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(controlled).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(controlled).toBeHidden();
    await page.keyboard.press('Enter');
    await expect(controlled).toBeVisible();
    await expect(page.locator('.col-tile.csel')).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});

test('collection folders and binders remember independent sort orders after reload', async ({ page }) => {
  await page.evaluate(() => {
    const [loose, filed] = state.collection.items;
    state.collection.items.push(
      { ...loose, name: 'Zany Spell', eur: 0.5, cn: '4' },
      { ...filed, name: 'Alpha Mage', eur: 1, cn: '5' },
    );
    saveCollection();
  });
  const views = [
    [null, 'Name Z → A', ['Zany Spell', 'Loose Adept']],
    ['__all__', 'Price: high → low', ['Filed Mage', 'Rare Sage', 'Loose Adept', 'Alpha Mage', 'Zany Spell']],
    ['__playing__', 'Price: low → high'],
    ['__wants__', 'Mana value: high → low'],
    ['blue', 'Name Z → A', ['Filed Mage', 'Alpha Mage']],
    ['rare', 'Name A → Z', ['Rare Sage']],
  ];
  const open = async (id) => {
    await page.locator('.app-navigation').getByRole('button', { name: 'Collection', exact: true }).click();
    if (id) await page.locator(`[data-binderopen="${id}"]`).click();
  };
  const sortOption = async (name) => {
    await page.getByRole('button', { name: 'Sort collection' }).click();
    return page.locator('#tileMenuPop').getByRole('button', { name });
  };
  for (const [id, label] of views) {
    await open(id);
    await (await sortOption(label)).click();
  }
  await page.reload();
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  for (const [id, label, cards] of views) {
    await open(id);
    if (cards) await expect(page.locator('.col-grid .l1')).toHaveText(cards);
    await expect(await sortOption(label)).toContainText('✓');
    await page.locator('#colSearchQ').click();
    await expect(page.locator('#tileMenuPop')).toHaveCount(0);
  }
});

test('collapsed groups survive filtering and sorting and stay separate per binder and grouping mode', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    state.collection.binders.forEach((binder) => (binder.view = { group: 'color', sort: 'name' }));
    state.collection.items[2].colors = ['U'];
    openBinderIn('blue');
  });
  const toggle = page.locator('.col-group-toggle');
  await toggle.click();
  await expect(page.locator('[data-colgroup="U"]')).toBeHidden();
  await page.locator('#colSortBtn').click();
  await page
    .locator('#tileMenuPop')
    .getByRole('button', { name: 'Name Z → A', exact: false })
    .click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const query = page.locator('#colSearchQ');
  await query.fill('Filed');
  await query.press('Enter');
  await expect(page.locator('[data-colgroup="U"]')).toBeHidden();
  await toggle.click();
  await expect(page.locator('[data-colgroup="U"] .l1')).toHaveText(['Filed Mage']);
  await toggle.click();
  await page.evaluate(() => {
    clearCollectionFilters(false);
    openBinderIn('rare');
  });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-colgroup="U"]')).toBeVisible();
  await page.evaluate(() => openBinderIn('blue'));
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.evaluate(() => {
    state.collection.binders[0].view.group = 'rarity';
    render();
  });
  await expect(page.locator('[data-colgroup="rare"]')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => {
    state.collection.binders[0].view.group = 'color';
    render();
  });
  await expect(page.locator('[data-colgroup="U"]')).toBeHidden();
  await page.screenshot({ path: `var/previews/binder-collapsed-${info.project.name}.png` });
  await toggle.click();
  await expect(page.locator('[data-colgroup="U"]')).toBeVisible();
  await page.evaluate(() => {
    state.collection.binders[0].view.group = 'none';
    render();
  });
  await expect(page.locator('.col-group-toggle')).toHaveCount(0);
  await expect(page.locator('.collection-page .col-tile')).toHaveCount(1);
});

test('one selected card shows 1 and folder navigation clears every selection', async ({ page }) => {
  const select = async (tile) => {
    await tile.scrollIntoViewIfNeeded();
    await tile.dispatchEvent('pointerdown', { pointerType: 'touch' });
    await expect(tile).toHaveClass(/csel/);
    await tile.dispatchEvent('pointerup');
  };
  await select(page.locator('[data-ci="0"]'));
  await expect(page.locator('#colSelFab')).toHaveText('1');
  await expect(page.locator('#colFab')).toBeHidden();
  await page.locator('[data-binderopen="__all__"]').click();
  await expect(page.locator('#colSelFab, .col-tile.csel')).toHaveCount(0);
  await expect(page.locator('#binderFab')).toBeVisible();
  expect(await page.evaluate(() => state.colSel)).toBeNull();
  await select(page.locator('[data-ci="0"]'));
  await page.locator('[data-ci="2"]').click();
  await expect(page.locator('#colSelFab')).toHaveText('2');
  await page.evaluate(() => openBinderIn('blue'));
  await expect(page.locator('#colSelFab, .col-tile.csel')).toHaveCount(0);
  await page
    .locator('.app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  await select(page.locator('[data-ci="0"]'));
  await page.evaluate(() => render());
  await expect(page.locator('#colSelFab')).toHaveText('1');
  await page.locator('#colSelFab').click();
  await page
    .locator('#fabMenu')
    .getByRole('button', { name: 'Deselect all', exact: false })
    .click();
  await expect(page.locator('#colFab')).toBeVisible();
  await expect(page.locator('#colSelFab')).toHaveCount(0);
});

test('every binder grouping places its heading before its cards', async ({ page }) => {
  for (const mode of ['color', 'rarity', 'finish', 'type']) {
    await page.evaluate((mode) => {
      state.collection.binders[0].view = { group: mode, sort: 'name' };
      state.collection.items.forEach((item, index) => {
        item.binder = 'blue';
        item.foil = index === 0;
        if (index === 2) item.type_line = 'Artifact';
      });
      openBinderIn('blue');
    }, mode);
    await expect(page.locator('.col-group')).not.toHaveCount(0);
    const groups = await page.locator('.col-group').evaluateAll((grids) =>
      grids.map((grid) => {
        const heading = grid.previousElementSibling;
        return {
          heading: heading?.matches('h2.col-group-label'),
          above: heading?.getBoundingClientRect().bottom <= grid.getBoundingClientRect().top,
          copies: heading?.querySelector('.cg-n')?.textContent.trim(),
          expectedCopies:
            '· ' +
            [...grid.querySelectorAll('[data-ci]')].reduce(
              (n, tile) => n + state.collection.items[Number(tile.dataset.ci)].qty,
              0,
            ),
        };
      }),
    );
    for (const group of groups) {
      expect(group.heading, mode).toBe(true);
      expect(group.above, mode).toBe(true);
      expect(group.copies, mode).toBe(group.expectedCopies);
    }
    await expect(page.locator('.col-tile')).toHaveCount(3);
  }
});

test('binder color groups cover every exact combination, normalize color order and fit narrow screens', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => {
    state.collection.binders[0].view = { group: 'color', sort: 'name' };
    const make = (name, cc, qty = 1) => ({
      name,
      cc,
      qty,
      binder: 'blue',
      colors: ['W', 'U', 'B', 'R', 'G'],
      type_line: 'Creature',
      rarity: 'common',
      set: 'tst',
      cn: '1',
      cond: 'NM',
      eur: 1,
      img: '/icon-192.png',
    });
    state.collection.items = Array.from({ length: 32 }, (_, mask) => {
      const colors = Array.from('WUBRG').filter((_, index) => mask & (1 << index));
      return make('Combination ' + (colors.join('') || 'C'), colors.reverse());
    });
    state.collection.items.push(make('Reversed pair', ['U', 'W', 'U'], 2));
    state.collection.items.push({ ...make('Colorless land', undefined), type_line: 'Land' });
    openBinderIn('blue');
  });
  const groups = page.locator('.col-group');
  await expect(groups).toHaveCount(32);
  await expect(page.locator('.col-tile')).toHaveCount(34);
  const keys = await groups.evaluateAll((grids) => grids.map((grid) => grid.dataset.colgroup));
  expect(new Set(keys).size).toBe(32);
  expect(keys.slice(0, 5)).toEqual(['W', 'U', 'B', 'R', 'G']);
  expect(keys.at(-1)).toBe('C');
  expect(keys.slice(0, -1).map((key) => key.length)).toEqual([
    ...Array(5).fill(1),
    ...Array(10).fill(2),
    ...Array(10).fill(3),
    ...Array(5).fill(4),
    5,
  ]);
  const pair = page.locator('[data-colgroup="WU"]');
  await expect(pair.locator('.l1')).toHaveText(['Combination WU', 'Reversed pair']);
  await expect(pair.locator('xpath=preceding-sibling::*[1]')).toContainText('White / Blue');
  await expect(pair.locator('xpath=preceding-sibling::*[1]').locator('.cg-n')).toHaveText('· 3');
  await expect(page.locator('[data-colgroup="C"] .l1')).toHaveText([
    'Colorless land',
    'Combination C',
  ]);
  await expect(page.locator('[data-colgroup="UB"] .l1')).toHaveText(['Combination UB']);
  for (const key of keys) {
    const heading = page
      .locator(`[data-colgroup="${key}"]`)
      .locator('xpath=preceding-sibling::*[1]');
    await expect(heading.locator('.col-group-colors svg')).toHaveCount(
      key === 'C' ? 1 : key.length,
    );
    expect(
      (await heading.boundingBox()).y + (await heading.boundingBox()).height,
    ).toBeLessThanOrEqual((await page.locator(`[data-colgroup="${key}"]`).boundingBox()).y);
  }
  const viewport = page.locator('.tab-viewport[data-screen="collection"]');
  expect(await viewport.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page
    .locator('[data-colgroup="WUBRG"]')
    .locator('xpath=preceding-sibling::*[1]')
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: `var/previews/binder-color-groups-${info.project.name}.png` });
  expect(errors).toEqual([]);
});

test('a binder keeps headings and card rows separated while stretching at both edges', async ({ page }) => {
  await page.evaluate(() => {
    const binder = state.collection.binders[0];
    binder.view = { group: 'type', sort: 'name' };
    const template = state.collection.items[0];
    state.collection.items = [
      ...Array(6).fill('Creature'),
      ...Array(18).fill('Artifact'),
      // Fit the entire last group below the pinned controls even on phones.
      // This checks the gap to a heading still travelling with its cards.
      ...Array(2).fill('Land'),
    ].map((type, index) => ({
      ...template,
      name: 'Stretch fixture ' + String(index).padStart(2, '0'),
      type_line: type,
      cn: String(index + 1),
      binder: binder.id,
    }));
    openBinderIn(binder.id);
  });
  const viewport = page.locator('.collection-page .tab-viewport');
  // Close gaps between group headings and grids so any independent movement
  // between a heading and its first row is easy to detect.
  await page.addStyleTag({ content: '.collection-page .col-group-label { margin-block: 0; }' });
  await viewport.evaluate(() => new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  ));
  const bounds = await viewport.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  for (const direction of [-1, 1]) {
    const restingHeight = await viewport.evaluate((el, direction) => {
      el.scrollTop = direction < 0 ? 0 : el.scrollHeight;
      const { top, bottom } = el.getBoundingClientRect();
      window.binderStretchRects = [...el.querySelectorAll('.col-group-label, .col-tile')].flatMap((item) => {
        const rect = item.getBoundingClientRect();
        return rect.bottom > top && rect.top < bottom ? [{ item, rect }] : [];
      });
      return el.scrollHeight;
    }, direction);
    await page.mouse.wheel(0, 160 * direction);
    await expect.poll(() => viewport.evaluate((el) =>
      el.getAnimations({ subtree: true }).some((animation) =>
        animation.id === 'scroll-edge-stretch' && animation.currentTime > 45,
      ),
    )).toBe(true);
    const pairs = await page.evaluate(() => {
      const nodes = window.binderStretchRects;
      return nodes.flatMap(({ item, rect }) => nodes.flatMap(({ item: next, rect: lower }) => {
        if (lower.top < rect.bottom || rect.right <= lower.left || lower.right <= rect.left) return [];
        return [{
          before: lower.top - rect.bottom,
          during: next.getBoundingClientRect().top - item.getBoundingClientRect().bottom,
          headingToCard: item.matches('.col-group-label') && next.matches('.col-tile'),
        }];
      })).filter(({ before }) => before < 30);
    });
    expect(pairs.some(({ headingToCard }) => headingToCard)).toBe(true);
    expect(pairs.filter(({ before, during }) => during < before * 0.95 - 0.15), String(direction)).toEqual([]);
    expect(await viewport.evaluate((el) => el.scrollHeight)).toBe(restingHeight);
    await expect.poll(() => viewport.evaluate((el) =>
      el.getAnimations({ subtree: true }).some((animation) => animation.id === 'scroll-edge-stretch'),
    )).toBe(false);
  }
});


test('large collections only mount nearby tiles and open Import in place', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem(LS_PREFIX + 'colRepriceAt:printing-finish-v2', String(Date.now()));
    const template = state.collection.items[0];
    state.collection.items = Array.from({ length: 2800 }, (_, index) => ({
      ...template,
      name: 'Fixture card ' + String(index).padStart(4, '0'),
      cn: String(index + 1),
      legal_cmd: 'legal',
    }));
    openBinderIn('__all__');
  });
  const viewport = page.locator('.collection-page .tab-viewport');
  const tiles = viewport.locator('.col-tile');
  await expect(tiles.first()).toContainText('Fixture card 0000');
  expect(await tiles.count()).toBeLessThan(70);
  const height = await viewport.evaluate((element) => element.scrollHeight);
  expect(height).toBeGreaterThan(100000);

  await viewport.evaluate((element) => { element.scrollTop = element.scrollHeight / 2; });
  await expect.poll(async () => tiles.first().innerText()).not.toContain('Fixture card 0000');
  expect(await viewport.evaluate((element) => element.scrollHeight)).toBe(height);

  await viewport.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  const last = viewport.getByRole('button', { name: /Fixture card 2799/ });
  await expect(last).toBeInViewport();
  expect(await tiles.count()).toBeLessThan(70);
  await last.click();
  await expect(page.locator('#cardSheetOverlay')).toBeVisible();
  await expect(page.locator('#cardSheetOverlay')).toContainText('Fixture card 2799');
  await page.locator('#cardSheetOverlay').getByRole('button', { name: 'Previous card' }).click();
  await expect(page.locator('#cardSheetOverlay')).toContainText('Fixture card 2798');
  await page.keyboard.press('Escape');
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);

  const bounds = await viewport.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.wheel(0, 100);
  const activeStretch = () => viewport.evaluate((element) => element
    .getAnimations({ subtree: true })
    .some((animation) => animation.id === 'scroll-edge-stretch' && animation.currentTime > 20));
  await expect.poll(activeStretch).toBe(true);
  expect(await viewport.boundingBox()).toEqual(bounds);
  expect(await viewport.evaluate((element) => element.scrollHeight)).toBe(height);
  await expect(last).toBeInViewport();
  await expect.poll(activeStretch).toBe(false);

  const scrollTop = await viewport.evaluate((element) => element.scrollTop);
  const tile = await last.elementHandle();
  await page.locator('#binderFab').click();
  await page.locator('#bfImport').click();
  const dialog = page.getByRole('dialog', { name: 'Collection import / export' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#ciBinder')).toHaveValue('');
  await dialog.locator('#ciClose').click();
  await expect(dialog).toHaveCount(0);
  expect(await tile.evaluate((element) => element.isConnected)).toBe(true);
  expect(await viewport.evaluate((element) => element.scrollTop)).toBe(scrollTop);

  await last.dispatchEvent('pointerdown', { pointerType: 'touch', button: 0 });
  await expect(page.locator('#colSelFab')).toBeVisible();
  await last.dispatchEvent('pointerup', { pointerType: 'touch', button: 0 });
  await page.locator('#colSelFab').click();
  await page.getByRole('button', { name: 'Select all', exact: true }).click();
  await expect(page.locator('#colSelFab')).toContainText('2800');
  expect(await tiles.count()).toBeLessThan(70);

  await page.setViewportSize({ width: 800, height: 750 });
  // Wait for the grid to remeasure without manually scrolling past a lost anchor.
  await expect.poll(() => viewport.evaluate(el =>
    collectionGridView.grids.every(grid => !grid.windowed || grid.width === grid.element.clientWidth) &&
    el.scrollHeight - el.clientHeight - el.scrollTop <= 2,
  )).toBe(true);
  await expect(last).toBeInViewport();
  expect(await tiles.count()).toBeLessThan(70);
  await page.evaluate(() => {
    const binder = { id: 'large', name: 'Large binder', view: { group: 'type', sort: 'name' } };
    state.collection.binders.push(binder);
    for (const item of state.collection.items) item.binder = binder.id;
    openBinderIn(binder.id);
  });
  const heading = viewport.getByRole('button', { name: /Creature/ });
  await heading.click();
  await expect(heading).toHaveAttribute('aria-expanded', 'false');
  await page.evaluate(() => jumpToPlayingBinderCard(state.collection.items.at(-1)));
  await expect(heading).toHaveAttribute('aria-expanded', 'true');
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();

});

test('foil patterns vary by printing and stay stable across collection renders', async ({ page }) => {
  await page.evaluate(() => {
    state.colFilter.binder = '__all__';
    state.collection.items[0].foil = state.collection.items[1].foil = true;
    render();
  });
  const patterns = () => page.locator('.col-tile .foil-glare').evaluateAll((foils) =>
    foils.map((foil) => {
      const css = getComputedStyle(foil);
      return [css.backgroundImage, css.backgroundSize, css.backgroundPosition];
    }),
  );
  const first = await patterns();
  expect(first).toHaveLength(2);
  expect(first[0][0]).toContain('repeating-linear-gradient');
  expect(first[0]).not.toEqual(first[1]);
  await page.evaluate(() => render());
  expect(await patterns()).toEqual(first);
});

test('foil sheen follows the pointer on artwork and collection hides banned labels', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    state.colFilter.binder = '__all__';
    Object.assign(state.collection.items[0], { foil: true, legal_cmd: 'banned', qty: 2 });
    state.collection.items[1].legal_cmd = 'not_legal';
    render();
  });
  const tile = page.locator('.col-tile[data-ci="0"]');
  await tile.scrollIntoViewIfNeeded();
  await expect(page.locator('.col-tile .banned-mark,.foil-star')).toHaveCount(0);
  await expect(page.locator('.col-tile .illegal-mark')).toHaveCount(0);
  await expect(page.locator('.col-tile .foil-glare')).toHaveCount(1);
  const glare = tile.locator('.foil-glare');
  await expect(glare).toHaveCSS('pointer-events', 'none');
  await expect(tile.locator('.vg-qty')).toHaveText('×2');
  const img = await tile.locator('img').boundingBox();
  const bounds = await glare.boundingBox();
  for (const key of ['x', 'y', 'width', 'height'])
    expect(Math.abs(img[key] - bounds[key])).toBeLessThan(1);
  if (info.project.name === 'desktop') {
    const shine = async (x) => {
      await page.mouse.move(img.x + img.width * x, img.y + img.height * 0.4);
      await expect
        .poll(async () =>
          glare.evaluate((el) => parseFloat(el.style.getPropertyValue('--light-x'))),
        )
        .toBeCloseTo(x * 100, 0);
      return glare.evaluate((el) => getComputedStyle(el).backgroundPosition);
    };
    expect(await shine(0.25)).not.toBe(await shine(0.75));
    await page.mouse.move(1, 1);
    await expect(glare).not.toHaveAttribute('data-lit', '');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await tile.locator('img').hover();
    await expect(glare).not.toHaveAttribute('data-lit', '');
  }
  await tile.locator('img').click();
  await expect(page.locator('#cardSheetOverlay')).toBeVisible();
  const detail = page.locator('#cardSheetOverlay .cd-hero');
  await expect(detail.locator('.foil-glare')).toBeVisible();
  // Compare both layers in the same animation frame during the sheet entrance.
  const [glareRect, imageRect] = await detail.evaluate(node => ['.foil-glare','img'].map(selector =>
    node.querySelector(selector).getBoundingClientRect().toJSON()));
  expect(glareRect).toEqual(imageRect);
});

test('phone tilt moves visible foils, handles rotation and respects reduced motion', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'mobile');
  await page.addInitScript(() => {
    DeviceOrientationEvent.requestPermission = undefined;
  });
  await page.reload();
  await page.evaluate(() => {
    state.collection.items = [
      { name: 'Tilt test', img: '/icon-192.png', qty: 1, cond: 'NM', set: 'tst' },
    ];
    switchPage('collection');
    state.colFilter.binder = '__all__';
    state.collection.items[0].foil = true;
    render();
  });
  const foil = page.locator('.col-tile .foil-glare');
  await foil.scrollIntoViewIfNeeded();
  const tilt = (beta, gamma) =>
    page.evaluate(
      ([beta, gamma]) => {
        window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta, gamma }));
      },
      [beta, gamma],
    );
  const pos = () => foil.evaluate((el) => getComputedStyle(el).backgroundPosition);
  const still = await pos();
  await page.waitForTimeout(100);
  await tilt(null, null);
  await tilt(40, 0);
  await tilt(50, 14);
  await expect(foil).toHaveAttribute('data-tilted', '');
  await expect.poll(pos).not.toBe(still);
  await expect
    .poll(() => foil.evaluate((el) => parseFloat(el.style.getPropertyValue('--tilt-x'))))
    .toBeGreaterThan(65);
  await page.evaluate(() =>
    Object.defineProperty(screen.orientation, 'angle', { configurable: true, value: 90 }),
  );
  await tilt(0, 0);
  await tilt(15, 0);
  await expect
    .poll(() => foil.evaluate((el) => parseFloat(el.style.getPropertyValue('--tilt-x'))))
    .toBeGreaterThan(85);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(pos).toBe(still);
  await tilt(20, 30);
  await expect(foil).not.toHaveAttribute('data-tilted', '');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openTool(page, 'settings');
  await page.locator('#collectionSettingsRow').click();
  const toggle = page.locator('#foilTilt');
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.reload();
  await openTool(page, 'settings');
  await page.locator('#collectionSettingsRow').click();
  await expect(toggle).not.toBeChecked();
});

test('motion permission is only requested when enabling tilt in settings', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'mobile');
  await page.addInitScript(() => {
    window.motionRequests = 0;
    DeviceOrientationEvent.requestPermission = async () =>
      ++window.motionRequests === 1 ? 'denied' : 'granted';
  });
  await page.reload();
  await openTool(page, 'settings');
  await page.locator('#collectionSettingsRow').click();
  const toggle = page.locator('#foilTilt');
  await expect(toggle).not.toBeChecked();
  expect(await page.evaluate(() => window.motionRequests)).toBe(0);
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  const status = page.locator('#foilTiltStatus');
  await expect(status).toContainText('denied motion access');
  await expect(status).toContainText('Motion sensors');
  await toggle.click();
  await expect(toggle).toBeChecked();
  expect(await page.evaluate(() => window.motionRequests)).toBe(2);
  await page.evaluate(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', {beta: null, gamma: null})));
  await expect(status).toContainText('No motion readings received');
  await toggle.click();
  await toggle.click();
  await page.evaluate(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', {beta: 10, gamma: 5})));
  await expect(status).toContainText('Motion readings received.');

  await page.evaluate(() => {
    state.collection.items = [
      { name: 'Tilt test', img: '/icon-192.png', qty: 1, cond: 'NM', set: 'tst', foil: true },
    ];
    switchPage('collection');
    state.colFilter.binder = '__all__';
    render();
  });
  const foil = page.locator('.col-tile .foil-glare');
  await foil.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      page.evaluate(() => {
        window.dispatchEvent(
          new DeviceOrientationEvent('deviceorientation', { beta: 45, gamma: 10 }),
        );
        return document.querySelector('.foil-glare').hasAttribute('data-tilted');
      }),
    )
    .toBe(true);
});

test('binder search stays attached to the title while scrolling', async ({ page }) => {
  await page.evaluate(() => {
    state.colFilter.binder = 'blue';
    state.collection.items = Array.from({ length: 60 }, (_, i) => ({
      ...state.collection.items[1], name: 'Mage ' + i, cn: String(i),
    }));
    render();
  });
  const field = page.locator('#colSearchQ');
  await expect(field).toBeVisible();
  for (const offset of [0, 420]) {
    const viewport = page.locator('.collection-page .tab-viewport');
    await viewport.evaluate((el, y) => el.scrollTop = y, offset);
    await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBe(offset);
    const gap = await field.evaluate(el => {
      if (el.closest('.app-header')) return 0;
      return el.closest('.searchbar').getBoundingClientRect().top -
        document.querySelector('.app-header').getBoundingClientRect().bottom;
    });
    expect(Math.abs(gap)).toBeLessThan(1);
  }
});

test('card size slider reflows virtual rows and remembers the preference across pages', async ({page}, info) => {
  test.skip(info.project.name !== 'desktop');
  await page.evaluate(() => {
    const template = state.collection.items[0];
    state.collection.items = Array.from({length: 500}, (_, i) => ({
      ...template, name: 'Card ' + String(i).padStart(3, '0'),
    }));
    openBinderIn('__all__');
  });
  const slider = page.getByRole('slider', { name: 'Card size' });
  const viewport = page.locator('.collection-page .tab-viewport');
  const tile = viewport.locator('.col-tile').first();
  const width = (await tile.boundingBox()).width;
  await slider.press('End');
  await expect.poll(async () => (await tile.boundingBox()).width).toBeGreaterThan(width);
  await viewport.evaluate(el => el.scrollTop = el.scrollHeight);
  await expect(viewport.locator('.col-tile').last()).toContainText('Card 499');
  await slider.press('Home');
  await expect.poll(async () => (await tile.boundingBox()).width).toBeLessThan(width);
  await expect(viewport.locator('.col-tile').last()).toBeInViewport();
  for (const screen of ['search', 'browse', 'spoilers', 'decks']) {
    await page.evaluate(key => switchPage(key), screen);
    await expect(slider).toHaveValue('70');
  }
  await page.reload();
  await page.evaluate(() => switchPage('collection'));
  await expect(slider).toHaveValue('70');
});

test('Dragging from a selected binder card deselects only the selected cards crossed',async({page},info)=>{
  test.skip(info.project.name!=='desktop');
  await page.evaluate(()=>{
    state.collection.items=Array.from({length:8},(_,i)=>({...state.collection.items[0],name:'Item '+i,cn:String(i),binder:'blue'}));
    openBinderIn('__all__');
  });
  const tiles=page.locator('.col-grid .col-tile[data-ci]');
  await tiles.first().click({delay:560});
  await tiles.nth(2).click();
  await expect(page.locator('#colSelFab')).toHaveText('2');
  const start=await tiles.first().boundingBox(), end=await tiles.nth(2).boundingBox();
  await page.mouse.move(start.x+start.width/2,start.y+start.height/2);
  await page.mouse.down();
  await expect(tiles.first()).not.toHaveClass(/csel/);
  await page.mouse.move(end.x+end.width/2,end.y+end.height/2,{steps:24});
  await page.mouse.up();
  await expect(page.locator('.col-grid .csel')).toHaveCount(0);
  await expect(page.locator('#colSelFab')).toBeHidden();
});

test('Desktop Shift selects a range in a binder across unmounted rows',async({page},info)=>{
  test.skip(info.project.name!=='desktop');
  await page.evaluate(()=>{
    state.collection.items=Array.from({length:200},(_,i)=>({...state.collection.items[0],name:'Item '+String(i).padStart(3,'0'),cn:String(i),binder:'blue'}));
    openBinderIn('__all__');
  });
  const tiles=page.locator('.col-grid .col-tile[data-ci]');
  await tiles.first().click({modifiers:['Shift']});
  await page.locator('.collection-page .tab-viewport').evaluate(el=>el.scrollTop=el.scrollHeight);
  await expect(tiles.last()).toContainText('Item 199');
  await tiles.last().click({modifiers:['Shift']});
  await expect(page.locator('#colSelFab')).toHaveText('200');
});

test('desktop binder and automatic folder right-click use the deck tile menu',async({page},info)=>{
  test.skip(info.project.name!=='desktop');
  const menu=page.locator('#tileMenuPop.menu-pop');
  await page.locator('[data-binderopen="blue"]').click({button:'right'});
  await expect(menu.locator('button')).toHaveText(['Cover art…','Rename','Delete binder']);
  await expect(menu.locator('button.danger')).toHaveText('Delete binder');
  await menu.getByText('Rename').click();
  await expect(page.locator('#inAppPrompt')).toBeVisible();
  await page.locator('#inAppPrompt .dialog-close').click();
  await page.locator('[data-binderopen="__all__"]').click({button:'right'});
  await expect(menu.locator('button')).toHaveText(['Cover art…']);
});
