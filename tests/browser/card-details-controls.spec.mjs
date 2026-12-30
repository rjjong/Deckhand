import { gzipSync, gunzipSync } from 'node:zlib';
import { expectBottomSheet } from './helpers/sheets.mjs';
import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

const cards = ['Alpha Adept', 'Beta Mage', 'Gamma Sage'].map((name, index) => ({
  id: 'details-control-' + index,
  name,
  set: 'tst',
  set_name: 'Test set',
  collector_number: String(index + 1),
  type_line: 'Creature — Wizard',
  colors: ['U'],
  color_identity: ['U'],
  cmc: index + 1,
  layout: 'normal',
  oracle_text: 'Draw a card.',
  _salt: 0.1,
  prices: { eur: String(index + 1) },
  legalities: { commander: 'legal', modern: 'legal' },
  image_uris: { small: '/icon-192.png', normal: '/icon-192.png', large: '/icon-192.png' },
}));

test.beforeEach(async ({ page, baseURL }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname === '/api/news') return route.fulfill({ json: { items: [] } });
    if (/\/api\/scryfall\/cards\/tst\/\d+$/.test(url.pathname))
      return route.fulfill({ json: cards[Number(url.pathname.split('/').at(-1)) - 1] });
    if (url.pathname === '/api/scryfall/cards/named') {
      const card = cards.find((entry) => entry.name === url.searchParams.get('exact'));
      if (card) return route.fulfill({ json: card });
    }
    if (url.pathname.startsWith('/api/scryfall/'))
      return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    return url.origin === baseURL ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page.evaluate((cards) => {
    state.guild = 'dimir';
    applyTheme();
    window.controlCards = cards;
    state._otagCache = Object.fromEntries(cards.map((card) => [card.name, []]));
    _bulkIdx = { cards: [], byName: new Map(), tagByOid: new Map(), rulByOid: new Map() };
    state.collection.items = [];
    switchPage('search');
  }, cards);
  await page.locator('#searchName').click();
});

const names = (page) => page.locator('.collection-page .col-tile .l1');

test('Collection search sorts both directions with the Search-style control and respects binder groups', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    state.collection.binders = [
      { id: 'sort-binder', name: 'Sort binder', view: { group: 'color', sort: 'mv' } },
    ];
    state.collection.items = [
      { name: 'Gamma Sage', qty: 1, mv: null, eur: null, colors: ['U'], img: '/icon-192.png' },
      {
        name: 'Beta Mage',
        addedAt: 1600000000000,
        qty: 1,
        mv: 5,
        eur: 0,
        colors: ['U'],
        img: '/icon-192.png',
        binder: 'sort-binder',
      },
      {
        name: 'Alpha Adept',
        addedAt: 1700000000000,
        qty: 1,
        mv: 1,
        eur: 3,
        colors: ['U'],
        img: '/icon-192.png',
        binder: 'sort-binder',
      },
    ];
    switchPage('collection');
    state.colFilter.binder = '__all__';
    render();
  });
  const sort = page.locator('#colSortBtn');
  const search = page.locator('#colSearchQ');
  await expect(sort).toBeVisible();
  await expect(names(page)).toHaveText(['Alpha Adept', 'Beta Mage', 'Gamma Sage']);
  const bounds = await sort.boundingBox(),
    filter = await page.locator('#colChev').boundingBox();
  if (info.project.name === 'mobile') {
    expect(bounds.y).toBeCloseTo(filter.y, 0);
    expect(bounds.height).toBeCloseTo(filter.height, 0);
  }
  await sort.click();
  await page.locator('#tileMenuPop').getByText('Date added: oldest first').click();
  await expect(names(page)).toHaveText(['Beta Mage','Alpha Adept','Gamma Sage']);
  await expect(page.locator('.col-tile-info').last()).toContainText('Date unknown');
  await sort.click();
  await page.locator('#tileMenuPop').getByText('Date added: newest first').click();
  await expect(names(page)).toHaveText(['Alpha Adept','Beta Mage','Gamma Sage']);
  await sort.click();
  await expect(page.locator('#tileMenuPop')).toBeVisible();
  expect((await page.locator('#tileMenuPop').boundingBox()).y).toBeGreaterThanOrEqual(
    bounds.y + bounds.height,
  );
  await page
    .locator('#tileMenuPop')
    .getByRole('button', { name: 'Name Z → A', exact: false })
    .click();
  await expect(names(page)).toHaveText(['Gamma Sage', 'Beta Mage', 'Alpha Adept']);
  await sort.click();
  await page
    .locator('#tileMenuPop')
    .getByRole('button', { name: 'Price: low → high', exact: false })
    .click();
  await expect(names(page)).toHaveText(['Beta Mage', 'Alpha Adept', 'Gamma Sage']);
  await search.fill('Mage');
  await search.press('Enter');
  await expect(names(page)).toHaveText(['Beta Mage']);
  expect(await page.evaluate(() => state.searchSort)).toBe('name');
  await page.evaluate(() => {
    state.colFilter.q = '';
    state.colFilter.binder = 'sort-binder';
    render();
  });
  await expect(names(page)).toHaveText(['Alpha Adept', 'Beta Mage']);
  await sort.click();
  await page
    .locator('#tileMenuPop')
    .getByRole('button', { name: 'Mana value: high → low', exact: false })
    .click();
  await expect(names(page)).toHaveText(['Beta Mage', 'Alpha Adept']);
  expect(await page.locator('.col-group').count()).toBe(1);
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem(LS_PREFIX + 'collection')).binders[0].view.sortDir,
    ),
  ).toBe('desc');
  await page.evaluate(() => openBinderRules(state.collection.binders[0]));
  await expect(page.locator('#brSort .cs-label')).toHaveText('Mana value (high–low)');
  await page.locator('#brBack').click();
  await expect(page.locator('#binderRulesSheet')).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.binders[0].view.sortDir)).toBe('desc');
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/collection-sort-${info.project.name}.png` });
});

test('opening a card upgrades its saved Collection thumbnail in place', async ({ page }) => {
  const small = 'https://cards.scryfall.io/small/front/a/b/fixture.jpg';
  const normal = 'https://cards.scryfall.io/normal/front/a/b/fixture.jpg';
  const card = { ...cards[0], image_uris: { small, normal } };
  await page.route('https://cards.scryfall.io/**/fixture.jpg', (route) =>
    route.fulfill({ path: 'icon-192.png', contentType: 'image/png' }),
  );
  let answer;
  await page.route('**/api/scryfall/cards/tst/1', (route) => {
    answer = () => route.fulfill({ json: card });
  });
  await page.evaluate(({ card, small }) => {
    localStorage.setItem(LS_PREFIX + 'colRepriceAt:printing-finish-v2', String(Date.now()));
    state.collection.items = [{ ...slimForCollection(card), img: small, qty: 1, cond: 'NM' }];
    saveCollection();
    switchPage('collection');
    window.thumbnailTestTile = document.querySelector('.collection-page [data-ci="0"]');
  }, { card, small });
  const tile = page.locator('.collection-page [data-ci="0"]');
  await expect(tile.locator('img')).toHaveAttribute('src', small);
  await tile.click();
  await expect(page.locator('#ciImg')).toHaveAttribute('src', small);
  await expect.poll(() => typeof answer).toBe('function');
  await answer();
  await expect(page.locator('#ciImg')).toHaveAttribute('src', normal);
  await expect(page.locator('.collection-card-heading')).toContainText('TST · #1 · NM');
  await expect(tile.locator('img')).toHaveAttribute('src', normal);
  expect(await page.evaluate(() => window.thumbnailTestTile.isConnected)).toBe(true);
  expect(await page.evaluate(() => loadCollection().items[0].img)).toBe(normal);
  await page.goBack();
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await page.reload();
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page.locator('.app-navigation').getByRole('button', { name: 'Collection', exact: true }).click();
  await expect(tile.locator('img')).toHaveAttribute('src', normal);
});

test('collection quantities reach zero without closing details, restore the printing and keep card navigation valid', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => {
    state.collection.items = [
      {
        name: controlCards[0].name,
        set: 'tst',
        cn: '1',
        qty: 2,
        cond: 'EX',
        foil: true,
        binder: 'saved-binder',
        img: '/icon-192.png',
      },
      { name: controlCards[0].name, set: 'old', cn: '9', qty: 1, cond: 'NM', img: '/icon-192.png' },
      { name: controlCards[1].name, set: 'tst', cn: '2', qty: 1, cond: 'NM', img: '/icon-192.png' },
    ];
    openCardInfo({ ...controlCards[0], _foilPick: true }, { colIdx: 0, colPool: [0, 1, 2] });
  });
  const sheet = page.locator('#cardSheetOverlay');
  const amount = sheet.locator('[data-collection-count]');
  const desktop = await page.evaluate(() => cardPanelEnabled());
  await expect(sheet.locator('.deck-card-heading [data-collection-count]')).toHaveCount(desktop ? 1 : 0);
  if (desktop) {
    await expect(sheet.locator('.deck-card-heading .card-collection-quantity > button')).toHaveCount(4);
    await sheet.locator('.deck-card-summary').screenshot({path:'var/previews/collection-summary-desktop.png',animations:'disabled'});
    expect(await sheet.locator('.deck-card-heading').evaluate(row => row.scrollWidth <= row.clientWidth)).toBe(true);
  }
  const minus = sheet.getByRole('button', { name: 'Remove one from collection', exact: true });
  const plus = sheet.getByRole('button', { name: 'Add one to collection', exact: true });
  for (const button of [plus, minus]) {
    await expect.poll(() => button.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const icon = element.querySelector('svg').getBoundingClientRect();
      return icon.y + icon.height / 2 - (bounds.y + bounds.height / 2);
    })).toBeCloseTo(0, 0);
  }
  await expect(amount).toHaveText('3');
  await expect(sheet.locator('#ciAddOne, #ciRemOne, [data-cmbbtn]')).toHaveCount(0);
  for (const count of ['2', '1', '0']) {
    await minus.click();
    await expect(amount).toHaveText(count);
  }
  await expect(sheet).toBeVisible();
  await expect(minus).toBeDisabled();
  await expect(sheet.locator('#ciMove')).toBeDisabled();
  await sheet.getByRole('button', { name: 'In collection 0' }).click();
  const locations = page.getByRole('dialog', { name: 'Collection locations' });
  await expect(locations).toContainText('No copies in your collection.');
  await locations.getByRole('button', { name: 'Close collection locations' }).click();
  await expect(locations).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.items.map((item) => item.name))).toEqual([
    cards[1].name,
  ]);
  await plus.click();
  await expect(amount).toHaveText('1');
  await expect(sheet.locator('#ciMove')).toBeEnabled();
  expect(await page.evaluate(() => state.collection.items[0])).toMatchObject({
    cond: 'EX',
    foil: true,
    binder: 'saved-binder',
    cn: '1',
    qty: 1,
  });
  await sheet.getByRole('button', { name: 'Next card', exact: true }).click();
  await expect(sheet.locator('.sheet-title')).toHaveText(cards[1].name);
  await expect(amount).toHaveText('1');
  expect(errors).toEqual([]);
});

test('In collection lists alternate printings and navigates to the owned binder or deck copy', async ({
  page,
}) => {
  await page.evaluate(() => {
    const card = controlCards[0];
    const foil = {
      ...card,
      set: 'old',
      set_name: 'Older set',
      collector_number: '7',
      _foilPick: true,
    };
    const item = slimForCollection(card);
    state.collection.binders = [{ id: 'locations-binder', name: 'Printings binder' }];
    state.collection.items = [
      { ...item, qty: 2, binder: 'locations-binder' },
      { ...item, qty: 1, binder: 'locations-binder', cond: 'EX' },
      { ...slimForCollection(foil), qty: 2, foil: true },
    ];
    state.decksIndex = [
      { id: 'locations-main', name: 'Main list', format: 'modern', cards: [{ ...card, proxy: false }] },
      {
        id: 'locations-side',
        name: 'Foil sideboard',
        format: 'modern',
        cards: [],
        sideboard: [{ ...foil, proxy: false }],
      },
      { id: 'locations-proxy', name: 'Proxy list', format: 'modern', cards: [{ ...card, proxy: true }] },
    ];
    state.collapsed.Sideboard = true;
    openCardInfo(card);
  });
  const sheet = page.locator('#cardSheetOverlay');
  const count = sheet.getByRole('button', { name: 'In collection 5' });
  await expect(count.locator('span')).toHaveCSS('text-decoration-line', 'underline');
  await count.click();
  const popup = page.getByRole('dialog', { name: 'Collection locations' });
  await expect(popup.locator('.transfer-heading h2')).toHaveText('Alpha Adept');
  await expect(popup.locator('.transfer-heading p')).toHaveText('5 copies · 4 locations');
  const foil = popup.locator('.collection-printing-locations').filter({ hasText: 'Older set' });
  const normal = popup.locator('.collection-printing-locations').filter({ hasText: 'Test set' });
  await expect(foil.locator('h3')).toHaveText('Older set OLD · #7 Foil 2 copies');
  await expect(foil.locator('.collection-printing-thumb img')).toBeVisible();
  await expect(foil.getByRole('link', { name: /Foil sideboard/ })).toContainText('1 copy');
  await expect(foil.getByRole('link', { name: /Unsorted/ })).toContainText('1 copy');
  await expect(normal.locator('h3')).toHaveText('Test set TST · #1 Nonfoil 3 copies');
  await expect(normal.getByRole('link', { name: /Main list/ })).toContainText('1 copy');
  await expect(normal.getByRole('link', { name: /Printings binder/ })).toContainText('2 copies');
  await expect(popup).not.toContainText('Proxy list');
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(count).toBeFocused();
  await count.click();
  await normal.getByRole('link', { name: /Printings binder/ }).click();
  await expect(popup).toHaveCount(0);
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('#brandTitle')).toHaveText('Printings binder');
  const tile = page.locator('.col-tile[data-playing-location-target]');
  await expect(tile).toBeInViewport();
  await tile.locator('img').click();
  await count.click();
  await foil.getByRole('link', { name: /Foil sideboard/ }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('#brandTitleInner')).toHaveText('Foil sideboard');
  await expect(page.locator('#deckSideboardHeading')).not.toHaveClass(/collapsed/);
  await expect(page.locator('#deckSideboardGroup [data-loc="side"][data-idx="0"]')).toBeInViewport();
});

test('discovery actions use the card menu and the themed tag popup saves and removes tags', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => openCardInfo(controlCards[0]));
  const sheet = page.locator('#cardSheetOverlay');
  const options = sheet.getByRole('button', { name: 'Card options', exact: true });
  await options.click();
  const group = sheet.getByRole('group', { name: 'Card actions', exact: true });
  await expect(group.getByRole('button', { name: 'Similar cards', exact: true })).toBeVisible();
  await expect(group.getByRole('button', { name: 'Inspiration', exact: true })).toBeVisible();
  await expect(group.locator('#ciPrint')).toHaveCount(0);
  // Measure both controls in the same frame while the card sheet slides in.
  const [printing, count] = await sheet.evaluate(el =>
    ['#ciPrint', '.card-collection-link'].map(id => el.querySelector(id).getBoundingClientRect().toJSON()),
  );
  expect(printing.x).toBeGreaterThan(count.x + count.width);
  expect(printing.y + printing.height/2).toBeCloseTo(count.y + count.height/2, 0);
  await page.keyboard.press('Escape');
  await expect(group).toBeHidden();
  await expect(sheet.locator('[data-cmbbtn]')).toHaveCount(0);
  await expect(sheet.locator('.deck-card-meta .deck-card-prices + #ciTags')).toHaveCount(1);
  await sheet.locator('#ciTags').click();
  const popup = page.getByRole('dialog', { name: 'Tags', exact: true });
  await expect(popup).toBeVisible();
  expect(await sheet.evaluate((el) => el.inert)).toBe(true);
  await popup.locator('#tagInput').fill('Favorite');
  await popup.locator('#tagAddBtn').click();
  await expect(popup.locator('.tag-chips')).toContainText('Favorite');
  await popup.locator('[data-rmtag="Favorite"]').click();
  await expect(popup.locator('.tag-chips')).toContainText('No tags yet');
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 480 });
  await expectBottomSheet(page, popup);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/card-tags-${info.project.name}.png` });
  await popup.getByRole('button', { name: 'Close tags', exact: true }).click();
  await expect(popup).toHaveCount(0);
  await page.setViewportSize(originalViewport);
  expect(await sheet.evaluate((el) => el.inert)).toBe(false);
  await page.evaluate(() => {
    const deck = {
      id: 'tag-deck',
      name: 'Tag deck',
      format: 'modern',
      cards: [controlCards[0]],
      maybeboard: [],
      tags: {},
    };
    state.decksIndex = [deck];
    state.activeDeckId = deck.id;
    closeTopOverlay();
  });
  await expect(sheet).toHaveCount(0);
  await page.evaluate(() => openCardActionSheet(state.decksIndex[0], controlCards[0], 'main', 0));
  await expect(sheet.locator('[data-cmbbtn]')).toHaveCount(0);
  await expect(sheet.locator('#csReco')).toHaveText('Inspiration');
  await sheet.locator('#csTags').click();
  await popup.locator('#tagInput').fill('Deck tag');
  await popup.locator('#tagAddBtn').click();
  await expect(popup.locator('.tag-chips')).toContainText('Deck tag');
  await page.goBack();
  await expect(popup).toHaveCount(0);
  await expect(sheet.locator('#csTags')).toHaveText('1');
  expect(errors).toEqual([]);
});

test('mobile deck card overlay previews neighbors and distinguishes all three swipe gestures', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'mobile', 'Tap and swipe with a touch viewport');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => {
    const beta = controlCards[1];
    const deck = { id: 'card-overlay-fixture', name: 'Card overlay', format: 'modern', cards: [
      { ...controlCards[0], id: 'ahead-front', name: 'Aardvark', cmc: 0 },
      ...controlCards,
      { ...controlCards[2], id: 'ahead-back', name: 'Delta Adept', cmc: 4 },
    ], maybeboard: [] };
    const otherDeck = { id: 'other-fixture', format: 'modern', cards: [{ ...beta }], maybeboard: [] };
    state.decksIndex = [deck, otherDeck];
    const copy = slimForCollection(beta);
    state.collection.items = [{ ...copy, qty: 3, binder: 'spares' }, { ...copy, qty: 1 }];
    state.activeDeckId = deck.id;
    state.sortMode = 'type-cmc-name';
    setDlView('grid');
    switchPage('decklist');
  });
  await page.locator('#decklistBox img[alt="Beta Mage"]').tap();
  const sheet = page.getByRole('dialog', { name: 'Beta Mage' });
  const overlay = page.locator('#cardSheetOverlay');
  const art = overlay.locator('#dcImg');
  const main = overlay.locator('.deck-card-content');
  const nav = overlay.getByRole('navigation', { name: 'Main navigation' });
  const options = sheet.getByRole('button', { name: 'Card options' });
  const summary = sheet.getByRole('region', { name: 'Card overview' });
  await expect(sheet).toBeVisible();
  await expect(summary).toBeInViewport({ ratio: 1 });
  const navBounds = await nav.boundingBox();
  const artBounds = await art.boundingBox();
  const previous = await sheet.getByRole('button', { name: 'Previous card' }).boundingBox();
  const next = await sheet.getByRole('button', { name: 'Next card' }).boundingBox();
  expect(artBounds.width).toBeGreaterThan(page.viewportSize().width * 0.82);
  expect(previous.x).toBeLessThan(0);
  expect(previous.x + previous.width).toBeGreaterThan(10);
  expect(next.x).toBeLessThan(page.viewportSize().width - 10);
  expect(next.x + next.width).toBeGreaterThan(page.viewportSize().width);
  expect(artBounds.y + artBounds.height).toBeLessThan((await summary.boundingBox()).y);
  await expect(summary.getByRole('group', { name: 'In deck' })).toContainText('1');
  const collection = summary.getByRole('region', { name: 'Collection', exact: true });
  await expect(collection.getByRole('button', { name: 'In collection 4' })).toBeVisible();
  await expect(collection.locator('dl')).toHaveCount(0);
  await expect(collection.getByRole('checkbox', { name: 'Proxy' })).toBeVisible();
  await expect(summary.locator('.deck-card-prices button')).toHaveCount(2);
  await expect(sheet.getByRole('button', { name: 'Card rules', exact: true })).toHaveCount(0);
  const rules = sheet.getByRole('region', { name: 'Card rules' });
  expect((await summary.boundingBox()).y + (await summary.boundingBox()).height).toBeCloseTo((await rules.boundingBox()).y, 0);
  await expect(sheet.locator('#deckCardClose')).toHaveCount(0);
  await options.tap();
  const actions = sheet.getByRole('group', { name: 'Card actions' });
  await expect(summary.locator('.playing-proxy-option + #csChangePrinting')).toBeInViewport();
  await expect(summary.locator('.deck-card-prices + #csTags')).toBeVisible();
  await expect(actions.getByRole('checkbox', { name: 'Proxy' })).toHaveCount(0);
  await expect(actions.getByRole('button', { name: 'Move to sideboard' })).toBeVisible();
  await expect(actions.getByRole('button', { name: 'Similar cards' })).toBeVisible();
  await actions.getByRole('button', { name: 'Share', exact: true }).tap();
  const share = page.locator('#tileMenuPop');
  await expect(share.getByRole('button')).toHaveText(['Share image', 'Share link']);
  await page.keyboard.press('Escape');
  await expect(share).toHaveCount(0);
  await expect(actions).toBeHidden();

  const cdp = await context.newCDPSession(page);
  const drag = async (dx, dy, inspect) => {
    const rect = await art.boundingBox();
    const x = Math.round(rect.x + rect.width / 2);
    const y = Math.round(rect.y + rect.height / 2);
    const dispatch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await dispatch('touchStart', [{ x, y }]);
    for (let step = 1; step <= 8; step++)
      await dispatch('touchMove', [{ x: x + (step * dx) / 8, y: y + (step * dy) / 8 }]);
    if (inspect) await inspect();
    await dispatch('touchEnd', []);
  };
  const title = overlay.locator('.sheet-title');
  const observeLookahead = (direction) => overlay.evaluate((el, side) => {
    const peek = el.querySelector(`.deck-card-peek-beyond.${side}`);
    const stage = el.querySelector('.deck-card-stage').getBoundingClientRect();
    window.visibleLookahead = new Promise((resolve) => {
      let maxVisible = 0;
      const measure = () => {
        if (!peek.isConnected) return resolve(maxVisible);
        const { left, right } = peek.getBoundingClientRect();
        maxVisible = Math.max(maxVisible, Math.min(right, stage.right) - Math.max(left, stage.left));
        requestAnimationFrame(measure);
      };
      requestAnimationFrame(measure);
    });
  }, direction);
  await observeLookahead('next');
  await drag(-115, 0, async () => {
    await expect(overlay.locator('.deck-card-track')).not.toHaveCSS('transform', 'none');
    expect((await art.boundingBox()).width).toBeLessThan(artBounds.width);
    const incoming = sheet.getByRole('button', { name: 'Next card' });
    expect((await incoming.boundingBox()).width).toBeGreaterThan(next.width);
    expect(await nav.boundingBox()).toEqual(navBounds);
  });
  await expect(title).toHaveText('Gamma Sage');
  expect(await page.evaluate(() => window.visibleLookahead)).toBeGreaterThan(15);
  await expect(overlay.getByRole('button', { name: 'Next card' })).toHaveCount(1);
  await drag(115, 0);
  await expect(title).toHaveText('Beta Mage');
  await observeLookahead('previous');
  await drag(115, 0);
  await expect(title).toHaveText('Alpha Adept');
  expect(await page.evaluate(() => window.visibleLookahead)).toBeGreaterThan(15);
  await drag(-115, 0);
  await expect(title).toHaveText('Beta Mage');

  await expect(overlay.getByText('Oracle Text', { exact: true })).not.toBeInViewport();
  await drag(0, -260);
  await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBeGreaterThan(120);
  await expect(overlay.getByText('Oracle Text', { exact: true })).toBeInViewport();
  expect((await art.boundingBox()).y).toBeLessThan(artBounds.y - 100);
  expect(await nav.boundingBox()).toEqual(navBounds);
  // Wait out the native fling before sending another touch at the top.
  await main.evaluate(async (el) => {
    let prior = el.scrollTop;
    let still = 0;
    while (still < 8) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      still = el.scrollTop === prior ? still + 1 : 0;
      prior = el.scrollTop;
    }
    el.scrollTop = 0;
  });
  await expect(main).toHaveClass(/deck-card-at-top/);
  await drag(0, 32);
  await expect.poll(async () => (await art.boundingBox()).y).toBeCloseTo(artBounds.y, 0);
  await drag(0, 110, async () => {
    expect((await art.boundingBox()).y).toBeGreaterThan(artBounds.y + 70);
    expect(await nav.boundingBox()).toEqual(navBounds);
  });
  await expect(overlay).toHaveCount(0);
  await expect(page.locator('.deck-workspace')).toBeVisible();
  await page.locator('#decklistBox img[alt="Beta Mage"]').tap();
  await overlay.locator('.deck-card-backdrop-target').tap();
  await expect(overlay).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Search and Spoilers open the same compact card details and browse their own results', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Mobile card overlay');
  await page.evaluate(() => {
    state.searchRan = true;
    state.searchResults = controlCards;
    render();
  });
  const overlay = page.locator('#cardSheetOverlay');
  const close = overlay.locator('.deck-card-backdrop-target');
  const next = overlay.getByRole('button', { name: 'Next card', exact: true });
  await page.locator('#searchResultsBox img[alt="Beta Mage"]').tap();
  await expect(overlay).toHaveClass(/deck-card-overlay/);
  await expect(overlay.getByRole('button', { name: /^In collection/ })).toBeVisible();
  await expect(overlay.locator('#ciAdd')).toBeVisible();
  await next.tap();
  await expect(overlay.locator('.sheet-title')).toHaveText('Gamma Sage');
  await close.tap();
  await expect(overlay).toHaveCount(0);

  await page.evaluate(() => {
    const futureSet = { code: 'tst', name: 'Upcoming fixture', released_at: '2099-01-01', set_type: 'expansion' };
    state.allSetsRaw = [futureSet];
    state._spoilerCache = { tst: { cards: controlCards, t: Date.now() } };
    switchPage('spoilers');
    state.spoilerSetFilter = 'tst';
    renderSpoilerBody({ tst: controlCards }, new Set());
  });
  await page.locator('#spBody .sc-tile[data-spn="Beta Mage"]').tap();
  await expect(overlay).toHaveClass(/deck-card-overlay/);
  await expect(overlay.locator('#ciAdd')).toBeVisible();
  await expect(overlay.locator('.deck-card-prices button')).toHaveCount(2);
  await expect(overlay.getByRole('button', { name: 'Previous card', exact: true })).toBeVisible();
  await close.tap();
  await expect(overlay).toHaveCount(0);
  await expect(page.locator('#spMainPage')).toBeVisible();
});

test('Wants and Trade use compact card details with their own actions', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Mobile card overlay');
  await page.evaluate(() => {
    state.collection.wantsManual = controlCards.map((card) => ({ name: card.name, qty: 1 }));
    state._wantsSrc = new Map(controlCards.map((card) => [card.name, card]));
    switchPage('collection');
    openBinderIn('__wants__');
  });
  const overlay = page.locator('#cardSheetOverlay');
  const close = overlay.locator('.deck-card-backdrop-target');
  const next = overlay.getByRole('button', { name: 'Next card', exact: true });
  await page.locator('.want-tile[data-wn="Beta Mage"] img').tap();
  await expect(overlay.locator('.sheet-title')).toHaveText('Beta Mage');
  await overlay.getByRole('button', { name: 'Card options' }).tap();
  await expect(overlay.getByRole('button', { name: 'Remove from Wants' })).toBeVisible();
  await page.keyboard.press('Escape');
  await next.tap();
  await expect(overlay.locator('.sheet-title')).toHaveText('Gamma Sage');
  await close.tap();
  await expect(overlay).toHaveCount(0);

  await page.evaluate(() => {
    loadTrade().a = controlCards.map((card) => ({ ...slimForCollection(card), qty: 1 }));
    saveTrade();
    switchPage('trade');
  });
  await page.locator('[data-tprev="a:1"]').tap();
  await expect(overlay.locator('.sheet-title')).toHaveText('Beta Mage');
  await expect(overlay.locator('[data-collection-increase], #ciPrint, #ciAdd')).toHaveCount(0);
  await next.tap();
  await expect(overlay.locator('.sheet-title')).toHaveText('Gamma Sage');
  await expect(overlay.locator('.trade-print-review')).toContainText('#3');
  await close.tap();
  await expect(overlay).toHaveCount(0);
  await expect(page.locator('#tradeConfirm')).toBeVisible();
});

test('card carousel hands off its artwork without a jump when the summary height changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 750 });
  const entry = await page.evaluate(async () => {
    const deck = {
      id: 'handoff-deck', name: 'Carousel handoff', format: 'modern', maybeboard: [],
      cards: [
        { ...controlCards[0], name: 'Archive Keeper of the Long and Forgotten Tides' },
        { ...controlCards[1], name: 'Island', type_line: 'Basic Land — Island' },
      ],
    };
    state.decksIndex = [deck];
    state.activeDeckId = deck.id;
    state.sortMode = 'type-cmc-name';
    switchPage('decklist');
    openCardActionSheet(deck, deck.cards[0], 'main', 0);
    const overlay = document.getElementById('cardSheetOverlay');
    const main = overlay.querySelector('.deck-card-content');
    const [entrance] = main.getAnimations();
    const [start, end] = entrance.effect.getKeyframes();
    const distance = main.clientHeight;
    await entrance.finished;
    const hero = overlay.querySelector('.cd-hero');
    const before = hero.getBoundingClientRect().toJSON();
    window.cardHandoff = new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (hero.isConnected) return;
        observer.disconnect();
        const nextHero = overlay.querySelector('.cd-hero');
        const after = nextHero.getBoundingClientRect().toJSON();
        const motion = nextHero.parentElement.getAnimations();
        Promise.allSettled(motion.map((animation) => animation.finished)).then(() => {
          resolve({ before, after, settled: nextHero.getBoundingClientRect().toJSON() });
        });
      });
      observer.observe(overlay, { childList: true });
    });
    return { start: start.transform, end: end.transform, distance };
  });
  expect(entry.start).toBe(`translateY(${entry.distance}px)`);
  expect(entry.end).toBe('translateY(0px)');
  const overlay = page.locator('#cardSheetOverlay');
  await overlay.getByRole('button', { name: 'Next card', exact: true }).click();
  await expect(overlay.locator('.sheet-title')).toHaveText('Island');
  const { before, after, settled } = await page.evaluate(() => window.cardHandoff);
  expect(after.top).toBeCloseTo(before.top, 0);
  expect(after.width).toBeCloseTo(before.width, 0);
  expect(Math.abs(settled.bottom - before.bottom)).toBeGreaterThan(20);
});

test('narrow desktop card overlay fits its summary and smoothly changes card focus', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Mouse-driven desktop overlay');
  await page.setViewportSize({ width: 820, height: 660 });
  await page.evaluate(() => {
    const deck = { id: 'narrow-deck', name: 'Narrow desktop', format: 'modern', cards: controlCards, maybeboard: [] };
    state.decksIndex = [deck];
    state.activeDeckId = deck.id;
    state.sortMode = 'type-cmc-name';
    switchPage('decklist');
    openCardActionSheet(deck, deck.cards[1], 'main', 1);
  });
  const overlay = page.locator('#cardSheetOverlay');
  const art = overlay.locator('#dcImg');
  const summary = overlay.getByRole('region', { name: 'Card overview' });
  const nav = overlay.getByRole('navigation', { name: 'Main navigation' });
  const stage = overlay.locator('.deck-card-stage');
  await expect(overlay).toHaveClass(/deck-card-overlay/);
  await overlay.locator('main').evaluate((main) =>
    Promise.allSettled(main.getAnimations().map((animation) => animation.finished)),
  );
  for (const size of [{ width: 820, height: 660 }, { width: 940, height: 710 }]) {
    await page.setViewportSize(size);
    const bounds = await summary.boundingBox();
    expect(bounds.y + bounds.height).toBeLessThanOrEqual((await nav.boundingBox()).y + 1);
    expect((await stage.boundingBox()).width).toBe(size.width);
    await expect(summary.locator('#csPrice')).toBeInViewport({ ratio: 1 });
    await expect(summary.locator('#csSaltRow')).toBeInViewport({ ratio: 1 });
    await expect(summary.locator('#csProxy')).toBeInViewport({ ratio: 1 });
    const center = await art.boundingBox();
    expect(center.x + center.width / 2).toBeCloseTo(size.width / 2, 0);
  }

  const motion = await overlay.evaluate((root) => {
    const track = root.querySelector('.deck-card-track');
    const current = track.querySelector('[data-card-position="0"]');
    const incoming = track.querySelector('[data-card-step="next"]');
    const width = (node) => node.getBoundingClientRect().width;
    const before = { current: width(current), incoming: width(incoming) };
    incoming.click();
    const animations = track.getAnimations({ subtree: true });
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration / 2;
    }
    const midway = { current: width(current), incoming: width(incoming) };
    for (const animation of animations) animation.play();
    return { before, midway };
  });
  expect(motion.midway.current).toBeLessThan(motion.before.current);
  expect(motion.midway.incoming).toBeGreaterThan(motion.before.incoming);
  expect(motion.midway.incoming).toBeLessThan(motion.before.current);
  await expect(overlay.locator('.sheet-title')).toHaveText('Gamma Sage');
  await page.keyboard.press('ArrowLeft');
  await expect(overlay.locator('.sheet-title')).toHaveText('Beta Mage');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(overlay).toHaveClass(/card-details-panel/);
});

test('desktop card carousel previews neighbors and supports mouse, trackpad and keyboard navigation', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop panel layout');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => openCardInfo(controlCards[1], { pool: controlCards, poolIdx: 1 }));
  const sheet = page.getByRole('complementary', { name: 'Card details', exact: true });
  const image = sheet.locator('#ciImg');
  const summary = sheet.getByRole('region', { name: 'Card overview' });
  const header = sheet.locator('.card-details-panel-heading');
  const nav = page.locator('.app > .app-navigation');
  const previous = sheet.getByRole('button', { name: 'Previous card', exact: true });
  const next = sheet.getByRole('button', { name: 'Next card', exact: true });
  await expect.poll(() => sheet.evaluate((el) => Math.round(el.getBoundingClientRect().right))).toBe(1280);
  const fixed = { header: await header.boundingBox(), nav: await nav.boundingBox() };
  const art = await image.boundingBox();
  expect((await summary.boundingBox()).y).toBeGreaterThanOrEqual(art.y + art.height);
  await expect(summary.locator('#csPrice, #csSaltRow, #ciTags')).toHaveCount(3);
  await expect(sheet.locator('.deck-card-peek')).toHaveCount(2);
  for (const arrow of [previous, next]) {
    const rect = await arrow.boundingBox();
    const bounds = await sheet.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(bounds.x);
    expect(rect.x + rect.width).toBeLessThanOrEqual(bounds.x + bounds.width);
    expect(await arrow.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
  }

  const x = art.x + art.width / 2, y = art.y + art.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 106, y, { steps: 6 });
  await expect(sheet.locator('.deck-card-track')).not.toHaveCSS('transform', 'none');
  await expect(header.locator('h1')).toHaveText(cards[1].name);
  await page.mouse.up();
  await expect(header.locator('h1')).toHaveText(cards[2].name);
  await expect(next).toHaveCount(0);

  await page.mouse.wheel(-120, 0);
  await expect(header.locator('h1')).toHaveText(cards[1].name);
  await page.keyboard.press('ArrowLeft');
  await expect(header.locator('h1')).toHaveText(cards[0].name);
  await expect(previous).toHaveCount(0);
  await next.click();
  await expect(header.locator('h1')).toHaveText(cards[1].name);
  await expect(sheet.locator('main.card-detail')).toHaveCSS('transform', 'none');
  await page.screenshot({ path: 'var/previews/desktop-card-carousel.png' });

  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 650);
  await expect.poll(() => sheet.locator('main').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  expect(await header.boundingBox()).toEqual(fixed.header);
  expect(await nav.boundingBox()).toEqual(fixed.nav);
  await sheet.getByRole('button', { name: 'Back to page', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('official tags stay locked across decks while custom tags can be reused', async ({page},info) => {
  await page.evaluate(() => {
    const card = controlCards[0];
    card.oracle_id = 'fixture-id';
    _bulkIdx.tagByOid.set(card.oracle_id, ['card-draw','ramp','land-ramp','mana-fixing']);
    state.globalTags = { 'Beta Mage':['Tested', 'Keep', 'Trade'] };
    const deck = {id:'custom', name:'Testing', format:'modern', cards:[card],
      tagHide:{[card.name]:['Ramp']}, scryTags:false, maybeboard:[], sideboard:[]};
    state.decksIndex = [deck];
    openCardActionSheet(deck, card, 'main', 0);
  });
  await expect(page.locator('#csTags')).toHaveText('4');
  const bounds = await page.locator('#csTags').evaluate(button => {
    const parent = button.closest('#cardSheetOverlay').getBoundingClientRect();
    return button.getBoundingClientRect().right <= parent.right + 1;
  });
  expect(bounds).toBe(true);
  await page.locator('#csTags').click();
  const popup = page.locator('#cardTagsDialog');
  await expect(popup.locator('.oracle-chips')).toContainText('ramp');
  await expect(popup.locator('.oracle-chips button')).toHaveCount(0);
  await popup.locator('#tagInput').fill('Ramp');
  await popup.locator('#tagInput').press('Enter');
  await expect(popup.locator('[data-rmtag="Ramp"]')).toBeVisible();
  expect(await page.evaluate(() => {
    const d = getDeck('custom');
    return [d.cards[0],{...d.cards[0],name:'Only official'}].map(
      card => _deckFilterPredicate(d,{tag:'ramp',userTagsOnly:true})(card),
    );
  })).toEqual([true,false]);
  await popup.locator('#tagInput').fill('ramp');
  await popup.locator('#tagInput').press('Enter');
  await expect(popup.locator('.tag-feedback')).toContainText('already');
  await popup.locator('[data-rmtag="Ramp"]').click();
  await expect(popup.locator('.oracle-chips')).toContainText('ramp');
  await popup.locator('#tagInput').fill('tes');
  await popup.locator('[data-picktag="Tested"]').click();
  await expect(popup.locator('.tag-chips')).toContainText('Tested');
  await page.screenshot({path:'var/previews/tags-new-'+info.project.name+'.png'});
  await popup.locator('[data-rmtag="Tested"]').click();
  await expect(popup.locator('.oracle-chips')).toContainText('ramp');
  await expect(popup.locator('.tag-chips')).not.toContainText('Tested');
  await popup.locator('.tag-manage summary').click();
  const remove = popup.locator('[data-deletetag="Tested"]');
  await remove.click();
  await page.locator('#inAppConfirm .dialog-close').click();
  await expect(remove).toBeVisible();
  await remove.click();
  await page.locator('#iacOk').click();
  await expect(remove).toHaveCount(0);
  expect(await page.evaluate(() => loadGlobalTags()['Beta Mage'])).toEqual(['Keep','Trade']);
  await expect(popup.locator('.oracle-chips')).toContainText('ramp');
  await popup.locator('#cardTagsDone').click();
  await expect(page.locator('#csTags')).toHaveText('4');
});

test('synced Oracle tags update the open editor and survive offline index reload', async ({page}) => {
  const oid = '6ad8011d-3471-4369-9d68-b264cc027487';
  const data = process.env.TEST_ORACLE_TAGS
    ? await readFile(process.env.TEST_ORACLE_TAGS)
    : gzipSync(JSON.stringify({o:oid, g:['ramp','mana-rock']})+'\n');
  const count = gunzipSync(data).toString().trim().split('\n').length;
  await page.route('**/bulk-meta.json', route => route.fulfill({ json:{
    built:'fixture', tags:{built:'new', cards:count},
  }}));
  await page.route('**/tags-slim.jsonl.gz*',route => route.fulfill({body:data,contentType:'application/gzip'}));
  await page.evaluate(async oid => {
    await bulkKvSet('meta', {built:'fixture',cardChunks:1,rulChunks:1,parts:{oracle:'fixture',rulings:'fixture'}});
    await bulkKvSet('cards:0',[{n:'Sol Ring',o:oid}]);
    _bulkIdx = null;
    _bulkLoadP = null;
    openCardInfo({...controlCards[0],name:'Sol Ring',oracle_id:oid});
  },oid);
  await page.locator('#ciTags').click();
  await page.locator('#tagInput').fill('Still typing');
  await page.evaluate(async () => {await bulkSyncCheck(true); await bulkIndexReady();});
  await expect(page.locator('.oracle-chips')).toContainText('mana-rock');
  await expect(page.locator('#tagInput')).toHaveValue('Still typing');
  expect(await page.evaluate(async () => {
    _bulkIdx = null;
    _bulkLoadP = null;
    const ix = await bulkIndexReady();
    return [ix.tagByOid.size, getCardTags(null, 'Sol Ring').includes('ramp')];
  })).toEqual([count, true]);
});

test('Collection locations counts one repeated binder and keeps the heading pinned on narrow screens', async ({ page }) => {
  await page.route('**/missing-printing.jpg', (route) => route.fulfill({ status: 404, body: '' }));
  const name = 'The Monument to the Defenders of the Forgotten Citadel';
  const binder = 'CollectorShowcaseAlternateArtAndPromotionalPrintings';
  await page.evaluate(({ name, binder }) => {
    const card = { ...controlCards[0], name };
    state.collection.binders = [{ id: 'showcase', name: binder }];
    state.collection.items = Array.from({ length: 6 }, (_, index) => ({
      ...slimForCollection(card),
      set: 'set' + index,
      set_name: 'Edition ' + (index + 1) + ' — Special Illustrated Anniversary Collection',
      cn: String(index + 1),
      qty: 1,
      binder: 'showcase',
      img: index === 1 ? '' : index === 2 ? '/missing-printing.jpg' : '/icon-192.png',
    }));
    openCardInfo(card);
  }, { name, binder });
  await page.locator('#cardSheetOverlay').getByRole('button', { name: 'In collection 6' }).click();
  const popup = page.locator('#cardCollectionLocations [role="dialog"]');
  await page.setViewportSize({ width: 320, height: 480 });
  await expectBottomSheet(page, popup);
  const heading = popup.locator('.transfer-heading');
  await expect(heading.locator('h2')).toHaveText(name);
  await expect(heading.locator('p')).toHaveText('6 copies · 1 location');
  const body = popup.locator('.card-transfer-body');
  const sections = body.locator(':scope > .collection-printing-locations');
  await expect(sections).toHaveCount(6);
  await expect(sections.locator('a .collection-location-name')).toContainText(Array(6).fill(binder));
  await expect(sections.locator('a .collection-location-count')).toHaveText(Array(6).fill(/1/));
  const art = sections.first().locator('.collection-printing-thumb img');
  await expect.poll(() => art.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  for (const index of [1, 2]) {
    const thumb = sections.nth(index).locator('.collection-printing-thumb');
    await thumb.scrollIntoViewIfNeeded();
    await expect(thumb.locator('img')).toHaveCount(0);
    await expect(thumb.locator('svg')).toBeVisible();
  }
  const pinned = await heading.boundingBox();
  const beforeScroll = await body.evaluate((element) => element.scrollTop);
  await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(beforeScroll);
  await expect(sections.last().getByRole('link')).toBeInViewport();
  expect(await heading.boundingBox()).toEqual(pinned);
  const rows = popup.locator('.transfer-heading, .card-transfer-body, .collection-printing-locations, a');
  expect(await rows.evaluateAll((elements) => elements.every((element) => {
    const bounds = element.getBoundingClientRect();
    return element.scrollWidth <= element.clientWidth + 1 && bounds.left >= -1 && bounds.right <= innerWidth + 1;
  }))).toBe(true);
});
