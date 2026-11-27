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
        qty: 1,
        mv: 5,
        eur: 0,
        colors: ['U'],
        img: '/icon-192.png',
        binder: 'sort-binder',
      },
      {
        name: 'Alpha Adept',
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
  const sort = page.getByRole('button', { name: 'Sort collection', exact: true });
  const search = page.locator('#colSearchQ');
  await expect(sort).toBeVisible();
  await expect(names(page)).toHaveText(['Alpha Adept', 'Beta Mage', 'Gamma Sage']);
  const bounds = await sort.boundingBox(),
    filter = await page.locator('#colChev').boundingBox();
  expect(bounds.y).toBeCloseTo(filter.y, 0);
  expect(bounds.height).toBeCloseTo(filter.height, 0);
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
  await page.locator('#brSave').click();
  await expect(page.locator('#binderRulesSheet')).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.binders[0].view.sortDir)).toBe('desc');
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/collection-sort-${info.project.name}.png` });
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
  const minus = sheet.getByRole('button', { name: 'Remove one from collection', exact: true });
  const plus = sheet.getByRole('button', { name: 'Add one to collection', exact: true });
  for (const button of [plus, minus]) {
    const bounds = await button.boundingBox();
    const icon = await button.locator('svg').boundingBox();
    expect(icon.y + icon.height / 2).toBeCloseTo(bounds.y + bounds.height / 2, 0);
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

test('discovery actions are grouped and the themed tag popup saves and removes tags outside a deck', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => openCardInfo(controlCards[0]));
  const sheet = page.locator('#cardSheetOverlay');
  const group = sheet.getByRole('group', { name: 'Discover cards', exact: true });
  if (info.project.name === 'desktop') {
    await expect(group.getByRole('button')).toHaveCount(2);
    await expect(group.getByRole('button', { name: 'Inspiration', exact: true })).toBeVisible();
  } else await expect(sheet.locator('#ciReco')).toHaveCount(0);
  await expect(group.getByRole('button', { name: 'Recommendations', exact: true })).toHaveCount(0);
  await expect(sheet.locator('[data-cmbbtn]')).toHaveCount(0);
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
  await expect
    .poll(async () => {
      const rect = await popup.boundingBox();
      return rect.y + rect.height;
    })
    .toBeLessThanOrEqual(464);
  const bounds = await popup.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(16);
  expect(bounds.y).toBeGreaterThanOrEqual(16);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(464);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/card-tags-${info.project.name}.png` });
  await popup.getByRole('button', { name: 'Done', exact: true }).click();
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
  if (info.project.name === 'mobile') await expect(sheet.locator('#csReco')).toHaveCount(0);
  else await expect(sheet.locator('#csReco')).toHaveText('Inspiration');
  await sheet.locator('#csTags').click();
  await popup.locator('#tagInput').fill('Deck tag');
  await popup.locator('#tagAddBtn').click();
  await expect(popup.locator('.tag-chips')).toContainText('Deck tag');
  await page.goBack();
  await expect(popup).toHaveCount(0);
  if (info.project.name === 'mobile') await expect(sheet.locator('#csTags')).toHaveText('Deck tag');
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
  const collection = summary.getByRole('region', { name: 'Collection breakdown' });
  await expect(collection.locator('dt')).toHaveText(['In other decks', 'Not in decks']);
  await expect(collection.locator('[data-collection-count]')).toHaveText('4');
  await expect(collection.locator('[data-owned-location="otherDecks"]')).toHaveText('1');
  await expect(collection.locator('[data-owned-location="notInDecks"]')).toHaveText('2');
  for (const row of await collection.locator('dl > div').all()) {
    const label = await row.locator('dt').boundingBox();
    const count = await row.locator('dd').boundingBox();
    expect(count.x - (label.x + label.width)).toBeCloseTo(6, 0);
  }
  await expect(collection.getByRole('checkbox', { name: 'Make as proxy' })).toBeVisible();
  await expect(summary.locator('.deck-card-prices button')).toHaveCount(2);
  await expect(sheet.getByRole('button', { name: 'Card rules', exact: true })).toHaveCount(0);
  const rules = sheet.getByRole('region', { name: 'Card rules' });
  expect((await summary.boundingBox()).y + (await summary.boundingBox()).height).toBeCloseTo((await rules.boundingBox()).y, 0);
  await expect(sheet.locator('#deckCardClose')).toHaveCount(0);
  await options.tap();
  const actions = sheet.getByRole('group', { name: 'Card actions' });
  await expect(actions.getByRole('button', { name: 'Change printing' })).toBeInViewport();
  await expect(actions.getByRole('checkbox', { name: 'Make as proxy' })).toHaveCount(0);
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
  await overlay.getByRole('button', { name: 'Close card details' }).tap();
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
  const close = overlay.getByRole('button', { name: 'Close card details' });
  const next = overlay.getByRole('button', { name: 'Next card', exact: true });
  await page.locator('#searchResultsBox img[alt="Beta Mage"]').tap();
  await expect(overlay).toHaveClass(/deck-card-overlay/);
  await expect(overlay.getByRole('group', { name: 'In collection' })).toBeVisible();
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
  const close = overlay.getByRole('button', { name: 'Close card details' });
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

test('desktop card swipes move only content while both bars and in-bounds arrows remain fixed', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop panel layout');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => openCardInfo(controlCards[1], { pool: controlCards, poolIdx: 1 }));
  const sheet = page.locator('#cardSheetOverlay');
  if (info.project.name === 'desktop')
    await expect
      .poll(() => sheet.evaluate((el) => Math.round(el.getBoundingClientRect().right)))
      .toBe(1280);
  const header = sheet.locator(
      info.project.name === 'desktop' ? '.card-details-panel-heading' : '.card-details-header',
    ),
    nav =
      info.project.name === 'desktop'
        ? page.locator('.app > .app-navigation')
        : sheet.locator('.app-navigation');
  const fixed = { header: await header.boundingBox(), nav: await nav.boundingBox() };
  if (info.project.name === 'desktop') {
    const title = await header.locator('.sheet-title').boundingBox();
    for (const id of ['#csPrice', '#csSaltRow']) {
      const metric = await header.locator(id).boundingBox();
      expect(metric.x).toBeGreaterThan(title.x + title.width);
      expect(metric.y).toBeGreaterThanOrEqual(fixed.header.y);
      expect(metric.y + metric.height).toBeLessThanOrEqual(fixed.header.y + fixed.header.height);
    }
  }

  for (const arrow of [
    sheet.getByRole('button', { name: 'Previous card', exact: true }),
    sheet.getByRole('button', { name: 'Next card', exact: true }),
  ]) {
    const rect = await arrow.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(page.viewportSize().width);
    expect(
      await arrow.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }),
    ).toBe(true);
  }
  await page.evaluate(() => {
    const image = document.querySelector('#ciImg');
    window.swipeTarget = image;
    window.swipeTouch = (type, x) => {
      const point = new Touch({ identifier: 1, target: image, clientX: x, clientY: 220 });
      image.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches: type === 'touchend' ? [] : [point],
          changedTouches: [point],
        }),
      );
    };
    swipeTouch('touchstart', 250);
    swipeTouch('touchmove', 125);
  });
  await expect(sheet.locator('.sheet-title')).toHaveText(cards[2].name);
  expect(await header.boundingBox()).toEqual(fixed.header);
  expect(await nav.boundingBox()).toEqual(fixed.nav);
  expect(
    await page.locator('.swipe-clip .app-navigation, .swipe-clip .card-details-header').count(),
  ).toBe(0);
  expect(
    await sheet.locator('main.card-detail').evaluate((el) => getComputedStyle(el).transform),
  ).not.toBe('none');
  await page.screenshot({ path: `var/previews/card-swipe-${info.project.name}.png` });
  await page.evaluate(() => swipeTouch('touchend', 125));
  await page.waitForTimeout(450);
  await expect(page.locator('.swipe-clip')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Previous card', exact: true }).click();
  await expect(sheet.locator('.sheet-title')).toHaveText(cards[1].name);
  await page.waitForTimeout(450);
  expect(await header.boundingBox()).toEqual(fixed.header);
  expect(await nav.boundingBox()).toEqual(fixed.nav);
  expect(errors).toEqual([]);
});
