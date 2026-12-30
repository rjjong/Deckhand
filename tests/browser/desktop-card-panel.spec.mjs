import { revealDeckCardActions } from './helpers/deck-card.mjs';
import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

const base = {
  id: 'printing-base',
  name: 'Archive Sentinel',
  set: 'tst',
  set_name: 'Original Edition',
  collector_number: '1',
  released_at: '2020-01-01',
  type_line: 'Artifact Creature — Golem',
  layout: 'normal',
  color_identity: [],
  colors: [],
  mana_cost: '{2}',
  cmc: 2,
  oracle_text: 'Vigilance',
  finishes: ['nonfoil', 'foil'],
  prices: { eur: '2', eur_foil: '5' },
  legalities: { modern: 'legal', commander: 'legal' },
  image_uris: { normal: '/test-card.svg', large: '/test-card.svg', small: '/test-card.svg' },
};
const alternate = {
  ...base,
  id: 'printing-alternate',
  set: 'alt',
  set_name: 'Alternate Edition',
  collector_number: '2',
  released_at: '2024-01-01',
  prices: { eur: '3', eur_foil: '6' },
  image_uris: {
    normal: '/test-card.svg?printing=alternate',
    large: '/test-card.svg?printing=alternate',
    small: '/test-card.svg?printing=alternate',
  },
};
const other = { ...base, id: 'second-card', name: 'Tidal Assistant', collector_number: '3' };

test.beforeEach(async ({ page, baseURL }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/test-card.svg')
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="250" height="350"><rect width="250" height="350" rx="12" fill="#315773"/><text x="20" y="45" fill="white">Archive Sentinel</text></svg>',
      });
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname === '/api/scryfall/cards/search')
      return route.fulfill({
        json: {
          data: url.searchParams.get('q')?.includes('Archive Sentinel') ? [base, alternate] : [],
          has_more: false,
        },
      });
    if (url.pathname === '/api/scryfall/cards/collection')
      return route.fulfill({ json: { data: [base, alternate, other] } });
    const card = [base, alternate, other].find(
      (c) =>
        url.pathname === `/api/scryfall/cards/${c.set}/${c.collector_number}` ||
        url.pathname === '/api/scryfall/cards/' + c.id,
    );
    if (card) return route.fulfill({ json: card });
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: { items: [], data: [], has_more: false } });
    return url.origin === new URL(baseURL).origin ? route.continue() : route.abort();
  });
  await page.goto('/');
  await page.waitForFunction(() => state.homeLoaded);
  await page.evaluate(
    async ({ base, other }) => {
      window.panelDeck = {
        id: 'panel-deck',
        name: 'Selected deck',
        format: 'modern',
        cards: [
          { ...base, proxy: false },
          { ...other, proxy: false },
        ],
        maybeboard: [],
      };
      state.decksIndex = [panelDeck];
      state.collection.items = [base, other].map((c) => ({
        ...slimForCollection(c),
        qty: 1,
        cond: 'NM',
      }));
      state.collection.binders = [];
      state.guild = 'dimir';
      applyTheme();
      _bulkIdx = { cards: [], byName: new Map(), tagByOid: new Map(), rulByOid: new Map() };
      state._otagCache = { [base.name]: [], [other.name]: [] };
      saveCollection();
      await persistDeck(panelDeck);
      switchPage('decks');
    },
    { base, other },
  );
});

async function enterDeck(page) {
  await page.locator('.deck-tile[data-id="panel-deck"]').click();
  await expect(page.locator('.deck-workspace')).toBeVisible();
}

async function pick(page, edition, number) {
  await expect(page.locator('#printOverlay .ta-tile')).toHaveCount(2);
  await page
    .getByRole('button', { name: `Choose ${edition} printing, number ${number}`, exact: true })
    .click();
  await expect(page.locator('#printOverlay')).toHaveCount(0);
}

test('collection printing changes keep the card tracked and all navigation usable', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  for (const [set, edition, number] of [
    ['alt', 'Alternate Edition', 2],
    ['tst', 'Original Edition', 1],
  ]) {
    const allCards = page.locator('[data-binderopen="__all__"]');
    if (await allCards.isVisible()) await allCards.click();
    await page
      .locator('[data-ci="0"] img')
      .click();
    await expect(page.locator('#cardSheetOverlay')).toBeVisible();
    await page.locator('#ciPrint2').click();
    // Simulate a sync refresh while the picker is open.
    if (set === 'alt') await page.evaluate(() => { state.collection = loadCollection(); });
    await pick(page, edition, number);
    await expect(page.locator('[data-ci="0"] img')).toHaveAttribute('src',
      set === 'alt' ? alternate.image_uris.normal : base.image_uris.normal);
    await expect.poll(() => page.evaluate(() => state.collection.items[0].set)).toBe(set);
    await expect(page.locator('#cardSheetOverlay')).toBeVisible();
    expect(await page.evaluate(() => state.overlayStack.map((entry) => entry.id))).toEqual([
      'cardInfo',
    ]);
    if (set === 'alt') {
      if (info.project.name === 'desktop') {
        await page.locator('#cardPanelBack').click();
        await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
        await page
          .locator('.app > .app-titlebar')
          .getByRole('button', { name: 'Deckhand home', exact: true })
          .click();
      } else {
        await page.locator('.deck-card-backdrop-target').click();
        await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
        await page
          .locator('.app > .app-titlebar')
          .getByRole('button', { name: 'Open menu' })
          .click();
      }
      if (info.project.name === 'desktop')
        expect(await page.evaluate(() => state.screen)).toBe('home');
      else await expect(page.locator('.menu-page')).toBeVisible();
      await expect(page.locator('#cardSheetOverlay, #printOverlay')).toHaveCount(0);
      await page
        .locator('.app > .app-navigation')
        .getByRole('button', { name: 'Collection', exact: true })
        .click();
    } else {
      await page.goBack();
      await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
      expect(await page.evaluate(() => state.screen)).toBe('collection');
    }
  }
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Search', exact: true })
    .click();
  await expect(page.locator('.search-page')).toBeVisible();
  await expect(page.locator('body > .overlay')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('deck printing selection stays in the selected deck and updates its card', async ({
  page,
}, info) => {
  await enterDeck(page);
  await page.evaluate(() => {
    setDlView('grid');
    refreshDecklistBox(panelDeck);
  });
  await page.locator('#decklistBox .vg-card[data-idx="0"] img').click();
  await expect(page.locator('#cardSheetOverlay')).toBeVisible();
  await page.locator('#csChangePrinting').click();
  await pick(page, 'Alternate Edition', 2);
  await expect.poll(() => page.evaluate(() => panelDeck.cards[0].set)).toBe('alt');
  await expect(page.locator('#deckPriceValue')).toHaveText('€5.00');
  expect(await page.evaluate(()=>libraryDeckPrice(panelDeck))).toBe(5);
  await expect(page.locator('.deck-workspace')).toBeVisible();
  expect(await page.evaluate(() => ({ screen: state.screen, deck: state.activeDeckId }))).toEqual({
    screen: 'decklist',
    deck: 'panel-deck',
  });
  if (info.project.name === 'desktop') {
    await expect(page.locator('.card-details-panel')).toBeVisible();
    await page.locator('#cardPanelBack').click();
  }
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  expect(await page.evaluate(() => state.screen)).toBe('decklist');
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  await expect(page.locator('.collection-page')).toBeVisible();
});

test('changing a commander printing refreshes its artwork without leaving the selected deck', async ({
  page,
}, info) => {
  await enterDeck(page);
  await page.evaluate(() => {
    panelDeck.format = 'commander';
    panelDeck.admiral = { ...panelDeck.cards[0] };
    render();
  });
  await page.locator('#deckCommandZone .vg-card[data-loc="admiral"] img').click();
  await page.locator('#csChangePrinting').click();
  await pick(page, 'Alternate Edition', 2);
  await expect.poll(() => page.evaluate(() => panelDeck.admiral.set)).toBe('alt');
  await expect(page.locator('#deckCommandZone .vg-card[data-loc="admiral"] img')).toHaveAttribute(
    'src',
    /printing=alternate/,
  );
  if (info.project.name === 'desktop') await page.locator('#cardPanelBack').click();
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  expect(await page.evaluate(() => state.activeDeckId)).toBe('panel-deck');
  await page.locator('#deckCommandZone .vg-card[data-loc="admiral"] img').click();
  await expect(page.locator('#cardSheetOverlay')).toBeVisible();
});

test('desktop left-click opens details and right-click shows quick actions in tiles, stacks and text while preserving multiselect', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop interaction');
  await enterDeck(page);
  for (const view of ['grid', 'stack', 'text']) {
    await page.evaluate((view) => {
      setDlView(view);
      refreshDecklistBox(panelDeck);
    }, view);
    const first = page.locator('#decklistBox .vg-card[data-idx="0"]').locator('img, .vg-hit');
    await first.click({ button: 'right' });
    await expect(page.locator('#tileMenuPop button')).toHaveText(['Make proxy','Change printing','Move to maybeboard','Remove from deck']);
    await page.keyboard.press('Escape');
    await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
    await first.click();
    const panel = page.getByRole('complementary', { name: 'Deck card details' });
    await expect(panel).toBeVisible();
    await expect(panel).not.toHaveClass(/cs-pop/);
    await expect(panel.locator('.app-titlebar, [data-app-menu], #deckCardPanelClose')).toHaveCount(
      0,
    );
    await expect(panel.getByRole('button', { name: 'Back to deck', exact: true })).toBeVisible();
    await expect(panel.locator('.sheet-title')).toHaveText(base.name);
    await expect(page.locator('#cardZoomBox')).toHaveCount(0);
    await expect(panel.locator('.app-navigation')).toHaveCount(0);
    await expect
      .poll(async () => {
        const box = await panel.boundingBox();
        return Math.round(box.x + box.width);
      })
      .toBe(1280);
    const bounds = await panel.boundingBox();
    const deck = await page.locator('.deck-workspace').boundingBox();
    expect(bounds.x + bounds.width).toBeCloseTo(1280, 0);
    expect(deck.x + deck.width).toBeCloseTo(1280, 0);
    const add = await page.locator('#dockAddCards').boundingBox();
    expect(add.x + add.width).toBeLessThan(bounds.x);
    expect(await panel.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    // The panel now overlays the right edge of wide rows.
    await page
      .locator('#decklistBox .vg-card[data-idx="1"]')
      .locator('img, .vg-hit')
      .click({ position: { x: 12, y: 12 } });
    await expect(panel.locator('.sheet-title')).toHaveText(other.name);
    expect(await page.evaluate(() => state.overlayStack.map((entry) => entry.id))).toEqual([
      'cardSheet',
    ]);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    expect(await page.evaluate(() => state.activeDeckId)).toBe('panel-deck');
  }
  await mkdir('var/previews', { recursive: true });
  await page.locator('#decklistBox .vg-card[data-idx="0"] .vg-hit').click();
  await expect
    .poll(() =>
      page
        .locator('.card-details-panel')
        .evaluate((el) => Math.round(el.getBoundingClientRect().right)),
    )
    .toBe(1280);
  await page.screenshot({ path: 'var/previews/desktop-card-details-panel.png' });
  await page.locator('#cardPanelBack').click();
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await page.locator('#decklistBox .vg-card[data-idx="0"] .vg-hit').click({ modifiers: ['Shift'] });
  await expect.poll(() => page.evaluate(() => state._dlSel?.size || 0)).toBe(1);
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
});

test('desktop printing stays inside the panel and Back or Escape returns to the unchanged card', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop panel');
  await enterDeck(page);
  await page.locator('#decklistBox .vg-card[data-idx="0"] img').click();
  const panel = page.locator('.card-details-panel');
  await expect(panel.locator('#csRulings .spinner')).toHaveCount(0);
  await panel.locator('main').dispatchEvent('wheel');
  await panel.locator('main').evaluate((el) => {
    el.scrollTop = 180;
  });
  const backBounds = (button) =>
    button.evaluate((el) => {
      const bounds = el.getBoundingClientRect();
      const panel = el.closest('.overlay').getBoundingClientRect();
      return [bounds.x - panel.x, bounds.y - panel.y, bounds.width, bounds.height];
    });
  const cardBack = await backBounds(panel.locator('#cardPanelBack'));
  for (const cancel of ['back', 'escape']) {
    await page.locator('#csChangePrinting').click();
    const scroll = await panel.locator('main').evaluate((el) => el.scrollTop);
    const picker = page.locator('#printOverlay');
    await expect(picker).toHaveClass(/card-printing-panel/);
    await expectClearPanelHeader(picker);
    await expect(picker.locator('.ta-tile')).toHaveCount(2);
    await expect(picker.locator('.app-navigation')).toBeHidden();
    await expect
      .poll(() => picker.evaluate((el) => Math.round(el.getBoundingClientRect().right)))
      .toBe(1280);
    const bounds = await picker.boundingBox();
    expect(bounds.width).toBeCloseTo((await panel.boundingBox()).width, 0);
    expect(bounds.y).toBeCloseTo((await panel.boundingBox()).y, 0);
    expect(await backBounds(picker.locator('#ppClose'))).toEqual(cardBack);
    await page.screenshot({ path: `var/previews/desktop-panel-printing-${cancel}.png` });
    if (cancel === 'back')
      await picker.getByRole('button', { name: 'Back to card details', exact: true }).click();
    else await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(panel.locator('.sheet-title')).toHaveText(base.name);
    expect(await panel.locator('main').evaluate((el) => el.scrollTop)).toBe(scroll);
    expect(await page.evaluate(() => panelDeck.cards[0].set)).toBe('tst');
    expect(await page.evaluate(() => state.overlayStack.map((entry) => entry.id))).toEqual([
      'cardSheet',
    ]);
  }
  await panel.locator('main').evaluate((el) => {
    el.scrollTop = 0;
  });
  for (const element of ['#dcImg', '.detail-sec']) {
    const centered = await panel.locator(element).evaluateAll((els) =>
      els.map((el) => {
        const box = el.getBoundingClientRect();
        const pane = el.closest('.card-details-panel').getBoundingClientRect();
        return Math.abs(box.x + box.width / 2 - pane.x - pane.width / 2);
      }),
    );
    expect(centered.every((offset) => offset < 2)).toBe(true);
  }
  await page.screenshot({ path: 'var/previews/desktop-panel-centered.png' });
  await page.locator('#csChangePrinting').click();
  await expect(page.locator('#printOverlay .ta-tile')).toHaveCount(2);
  await page.locator('#decklistBox .vg-card[data-idx="1"] img').click();
  await expect(page.locator('#printOverlay')).toHaveCount(0);
  await expect(panel.locator('.sheet-title')).toHaveText(other.name);
  expect(await page.evaluate(() => state.overlayStack.map((entry) => entry.id))).toEqual([
    'cardSheet',
  ]);
  expect(await page.evaluate(() => panelDeck.cards[0].set)).toBe('tst');
  await page.locator('#cardPanelBack').click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.deck-workspace')).toBeVisible();
});

for (const source of ['search', 'collection', 'spoilers', 'deck-inspiration']) {
  test(`desktop ${source} opens the shared panel and keeps its page usable`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'Shared desktop panel');
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.evaluate(
      ({ source, base, other }) => {
        if (source === 'deck-inspiration') {
          panelDeck.format = 'commander';
          panelDeck.cards = [];
          state.decksIndex.push({
            id: 'other-deck',
            name: 'Other deck',
            format: 'modern',
            cards: [],
            maybeboard: [],
          });
          panelDeck.admiral = {
            ...base,
            name: 'Archive Commander',
            type_line: 'Legendary Creature — Golem',
          };
          state.activeDeckId = panelDeck.id;
          const key = inspLeaderKey(panelDeck);
          state._inspEdh = {
            [key]: { pool: [base, other], sections: [], themes: [], stats: null },
          };
          state.inspireSel = { kindred: '', theme: '' };
          state._inspireSelFor = panelDeck.id;
          state.builderTab = 'inspiration';
          switchPage('decklist');
        } else if (source === 'spoilers') {
          state.allSetsRaw = [
            {
              code: 'tst',
              name: 'Test set',
              set_type: 'expansion',
              digital: false,
              released_at: '2099-01-01',
            },
          ];
          autoSets.previewMeta = {};
          autoSets.previewSeen = {};
          state._spoilerAutoFresh = Date.now();
          state._spSetsLoading = false;
          state._spoilerCache = { tst: { t: Date.now(), cards: [base, other] } };
          switchPage('spoilers');
        } else if (source === 'collection') {
          switchPage('collection');
          state.colFilter.binder = '__all__';
          render();
        } else {
          switchPage('search');
          state.searchResults = [base, other];
          state.searchRan = true;
          render();
        }
      },
      { source, base, other },
    );
    const image = page.locator('.app > main img[alt="Archive Sentinel"]').first();
    await image.click();
    const panel = page.getByRole('complementary', { name: 'Card details', exact: true });
    await expect(panel).toBeVisible();
    await expect(panel.locator('.sheet-title')).toHaveText(base.name);
    await expect(
      panel.locator('.app-titlebar [data-app-menu], .app-navigation, .cs-pop-x'),
    ).toHaveCount(0);
    await expect(page.locator('#cardZoomBox')).toHaveCount(0);
    await expect
      .poll(() => panel.evaluate((el) => Math.round(el.getBoundingClientRect().right)))
      .toBe(1280);
    const bounds = await panel.boundingBox();
    const host = await page.locator('.app > main.card-panel-source').boundingBox();
    expect(host.x + host.width).toBeCloseTo(page.viewportSize().width, 0);
    await mkdir('var/previews', { recursive: true });
    await page.screenshot({ path: `var/previews/shared-card-panel-${source}.png` });
    await page.locator(source === 'collection' ? '#ciPrint2' : '#ciPrint').click();
    await expect(page.locator('#printOverlay')).toHaveClass(/card-printing-panel/);
    if (source === 'deck-inspiration') await pick(page, 'Alternate Edition', 2);
    else await page.locator('#ppClose').click();
    await expect(page.locator('#printOverlay')).toHaveCount(0);
    await expect(panel.locator('.sheet-title')).toHaveText(base.name);
    if (source === 'deck-inspiration') {
      await panel.locator('#ciAdd').click();
      const add = page.locator('#fabMenu').getByRole('button', { name: 'Add to Selected deck', exact: true });
      await expect(add).toBeVisible();
      await add.click();
      await expect
        .poll(() => page.evaluate(() => panelDeck.cards.map((card) => card.name)))
        .toEqual([base.name]);
      expect(await page.evaluate(() => getDeck('other-deck').cards.length)).toBe(0);
      await expect(page.locator('.deckpick-scrim')).toHaveCount(0);
      await panel.locator('#ciAdd').click();
      await expect(page.locator('#fabMenu').getByRole('button',{name:'Already in deck'})).toBeDisabled();
      await page.locator('#fabMenu .fab-menu-close').click();
      expect(await page.evaluate(()=>panelDeck.cards[0].proxy)).toBeFalsy();
      await expect(image).toHaveCount(0);
    }
    await page.locator('#cardPanelBack').click();
    await expect(panel).toHaveCount(0);
    if (source === 'search') {
      // Desktop Search starts with filters open behind the card panel.
      await expect(page.locator('#advancedSearchScreen')).toBeVisible();
      await page.locator('#advancedSearchClose').click();
    }
    await expect(page.locator('.card-panel-source')).toHaveCount(0);
    if(source==='deck-inspiration')await page.locator('#inspireResults .sr-tile img').first().click();
    else await image.click();
    await expect(panel).toBeVisible();
    await page
      .locator('.app > .app-navigation')
      .getByRole('button', { name: 'Decks', exact: true })
      .click();
    await expect(page.locator('body > .overlay')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('switching between discovery details and deck editing keeps one panel and one Back step', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop panel reuse');
  await enterDeck(page);
  await page.evaluate((card) => openCardInfo(card), other);
  await expect(page.locator('#ciImg')).toBeVisible();
  await page.locator('#decklistBox .vg-card[data-idx="0"] img').click();
  await expect(page.locator('#dcImg')).toBeVisible();
  expect(await page.evaluate(() => state.overlayStack.map((entry) => entry.id))).toEqual([
    'cardSheet',
  ]);
  await page.evaluate((card) => openCardInfo(card), other);
  await expect(page.locator('#ciImg')).toBeVisible();
  expect(await page.evaluate(() => state.overlayStack.length)).toBe(1);
  await page.locator('#cardPanelBack').click();
  await expect(page.locator('body > .overlay')).toHaveCount(0);
  expect(await page.evaluate(() => state.overlayStack.length)).toBe(0);
  expect(await page.evaluate(() => state.screen)).toBe('decklist');
});

test('narrow desktop right-click uses full-screen details and resizing restores the side panel', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop resizing and mouse');
  await page.setViewportSize({ width: 820, height: 900 });
  await page.evaluate(
    ({ base, other }) => {
      switchPage('search');
      state.searchResults = [base, other];
      state.searchRan = true;
      render();
    },
    { base, other },
  );
  await page.locator('#searchResultsBox img').first().click({ button: 'right' });
  const sheet = page.locator('#cardSheetOverlay');
  await expect(sheet).toBeVisible();
  await expect(sheet).not.toHaveClass(/cs-pop|card-details-panel/);
  await expect(sheet.locator('.deck-card-overview, .app-navigation')).toHaveCount(2);
  const full = await sheet.boundingBox();
  expect(full).toMatchObject({ x: 0, y: 0, width: 820, height: 900 });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(sheet).toHaveClass(/card-details-panel/);
  await page.setViewportSize({ width: 820, height: 900 });
  await expect(sheet).not.toHaveClass(/cs-pop|card-details-panel/);
  expect(await sheet.boundingBox()).toMatchObject({ x: 0, y: 0, width: 820, height: 900 });
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await page.evaluate(() => {
    state.activeDeckId = panelDeck.id;
    switchPage('decklist');
  });
  await page.locator('#decklistBox .vg-card[data-idx="0"] img').click();
  await expect(sheet).toBeVisible();
  await expect(sheet).not.toHaveClass(/cs-pop|card-details-panel/);
  expect(await sheet.boundingBox()).toMatchObject({ x: 0, y: 0, width: 820, height: 900 });
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  expect(await page.evaluate(() => state.screen)).toBe('decklist');
});

async function prepareMoveCollection(page, twin = false, card = base) {
  await page.evaluate(
    ({ card, twin }) => {
      state.decksIndex = [
        { id: 'move-deck', name: 'Destination deck', format: 'modern', cards: [], maybeboard: [] },
        { id: 'other-deck', name: 'Other deck', format: 'modern', cards: [], maybeboard: [] },
        {
          id: 'no-commander',
          name: 'Commander missing',
          format: 'commander',
          cards: [],
          maybeboard: [],
        },
      ];
      state.collection.binders = [
        { id: 'alpha', name: 'Alpha binder' },
        { id: 'beta', name: 'Beta binder' },
      ];
      const item = {
        ...slimForCollection({ ...card, _foilPick: true }),
        foil: true,
        cond: 'LP',
        qty: 3,
        binder: 'alpha',
      };
      state.collection.items = [item];
      if (twin) state.collection.items.push({ ...item, qty: 2, binder: 'beta' });
      saveCollection();
      switchPage('collection');
      state.colFilter.binder = 'alpha';
      render();
    },
    { card, twin },
  );
  await page.locator('.col-tile img').first().click();
  await expect(page.locator('#ciMove')).toBeAttached();
}

test('collection Move to splits and merges binder copies without losing printing, finish or inventory', async ({
  page,
}, info) => {
  await prepareMoveCollection(page, true);
  await revealDeckCardActions(page);
  await expect(page.locator('#deckCardMenu #ciMove')).toBeVisible();
  await expect(page.locator('.card-collection-quantity #ciPrint2')).toBeVisible();

  await page.locator('#ciMove').click();
  const move = page.getByRole('dialog', { name: 'Move to…', exact: true });
  await expect(move).toBeVisible();
  await expect(move).toHaveClass(/deckpick collection-move-picker/);
  await expect(move.locator('.deckpick-list .dp-row')).toHaveCount(6);
  await expect(move.locator('.hub-card, .card-transfer-body')).toHaveCount(0);
  const menu = await move.boundingBox(),
    viewport = page.viewportSize();
  expect(menu.x).toBeGreaterThanOrEqual(0);
  expect(menu.x + menu.width).toBeLessThanOrEqual(viewport.width);
  expect(menu.y).toBeGreaterThanOrEqual(0);
  expect(menu.y + menu.height).toBeLessThanOrEqual(viewport.height + 1);
  expect(await move.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/collection-move-${info.project.name}.png` });
  const originalSize = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 480 });
  await expect(move.getByRole('button', { name: 'Cancel', exact: true })).toBeInViewport();
  expect(
    await move.locator('.deckpick-list').evaluate((el) => el.scrollHeight > el.clientHeight),
  ).toBe(true);
  await page.setViewportSize(originalSize);
  await expect(move.locator('[data-move-id="alpha"]')).toBeDisabled();
  await expect(move.locator('.collection-move-source')).toHaveText('From Alpha binder · Binder');
  await move.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(move).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.items.map((item) => item.qty))).toEqual([3, 2]);
  await revealDeckCardActions(page);
  await page.locator('#ciMove').click();
  await move.getByLabel('Copies', { exact: true }).fill('2');
  await move.locator('[data-move-type="binder"][data-move-id="beta"]').click();
  await expect(move).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        state.collection.items.map((item) => ({ qty: item.qty, binder: item.binder })),
      ),
    )
    .toEqual([
      { qty: 1, binder: 'alpha' },
      { qty: 4, binder: 'beta' },
    ]);
  expect(
    await page.evaluate(() => document.getElementById('cardSheetOverlay')._collectionItem.binder),
  ).toBe('beta');
  await revealDeckCardActions(page);
  await page.locator('#ciMove').click();
  await move.getByLabel('Copies', { exact: true }).fill('4');
  await move.locator('[data-move-type="binder"][data-move-id=""]').click();
  await expect(move).toHaveCount(0);
  expect(
    await page.evaluate(() => state.collection.items.reduce((sum, item) => sum + item.qty, 0)),
  ).toBe(5);
  expect(
    await page.evaluate(() =>
      state.collection.items.every(
        (item) => item.foil && item.cond === 'LP' && item.set === 'tst' && item.cn === '1',
      ),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() => document.getElementById('cardSheetOverlay')._collectionItem.binder),
  ).toBe(null);
  await page.keyboard.press('Escape');
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await expect(page.locator('.col-tile')).toHaveCount(1);
  await page.locator('.col-tile img').click();
  await revealDeckCardActions(page);
  await page.locator('#ciMove').click();
  await move.locator('[data-move-type="binder"][data-move-id="beta"]').click();
  await expect(move).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => state.collection.items.filter((item) => item.binder === 'alpha').length),
    )
    .toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await expect(page.locator('.col-tile')).toHaveCount(0);
  expect(await page.evaluate(() => state.overlayStack.length)).toBe(0);
});

test('collection Move to files existing binder copies in the chosen deck without duplicating inventory', async ({
  page,
}) => {
  const redCard = {
    ...base,
    name: 'Archive Sentinel of the Unbroken Guild of Twelve Forgotten Kingdoms',
    color_identity: ['R'],
    legalities: { ...base.legalities, standard: 'not_legal' },
  };
  await page.route('**/api/scryfall/cards/tst/1', (route) => route.fulfill({ json: redCard }));
  await prepareMoveCollection(page, false, redCard);
  await page.evaluate(
    ({ card }) => {
      getDeck('other-deck').sideboard = Array.from({ length: 3 }, () => ({
        ...card,
        proxy: true,
      }));
      state.decksIndex.push(
        { id: 'standard-dest', name: 'Standard deck', format: 'standard', cards: [] },
        {
          id: 'blue-dest',
          name: 'Blue commander deck',
          format: 'commander',
          cards: [],
          admiral: { ...card, name: 'Blue commander', color_identity: ['U'], proxy: true },
        },
      );
    },
    { card: redCard },
  );
  await revealDeckCardActions(page);
  await page.locator('#ciMove').click();
  const move = page.getByRole('dialog', { name: 'Move to…', exact: true });
  const limited = move.locator('[data-move-id="other-deck"]');
  await expect(limited).toBeEnabled();
  await move.getByLabel('Copies', { exact: true }).fill('2');
  await expect(limited).toBeEnabled();
  await expect(limited).toContainText('4-copy limit');
  const standard = move.locator('[data-move-id="standard-dest"]');
  await expect(standard).toBeEnabled();
  await expect(standard).toContainText('not legal in standard');
  expect(
    await standard.locator('[data-move-note]').evaluate((note) => {
      const row = note.closest('.dp-row').getBoundingClientRect();
      const text = note.getBoundingClientRect();
      return {
        wraps: text.height > parseFloat(getComputedStyle(note).lineHeight) + 1,
        fits: row.top <= text.top && text.bottom < row.bottom,
      };
    }),
  ).toEqual({ wraps: true, fits: true });
  await expect(move.locator('[data-move-id="blue-dest"]')).toBeEnabled();
  await expect(move.locator('[data-move-id="blue-dest"]')).toContainText('off-color');
  await expect(move.locator('[data-move-id="no-commander"]')).toBeEnabled();
  await expect(move.locator('[data-move-id="no-commander"]')).toContainText('no commander');
  await standard.click();
  const confirm = page.getByRole('alertdialog', { name: 'Move card?', exact: true });
  await expect(confirm).toContainText('not legal in standard');
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await page.evaluate(() => getDeck('standard-dest').cards.length)).toBe(0);
  expect(await page.evaluate(() => getDeck('no-commander').cards.length)).toBe(0);
  await move.locator('[data-move-id="move-deck"]').click();
  await expect(move).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => getDeck('move-deck').cards.length)).toBe(2);
  expect(await page.evaluate(() => getDeck('other-deck').cards.length)).toBe(0);
  expect(
    await page.evaluate(() =>
      getDeck('move-deck').cards.every(
        (card) =>
          !card.proxy && card.set === 'tst' && card.collector_number === '1' && card._foilPick,
      ),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() => state.collection.items.reduce((sum, item) => sum + item.qty, 0)),
  ).toBe(3);
  expect(await page.evaluate(() => computePlaying().reduce((sum, row) => sum + row.qty, 0))).toBe(
    2,
  );
  await expect(page.locator('#ciMove')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await expect(page.locator('.col-tile')).toHaveCount(1);
  expect(
    await page.evaluate(() => state.collection.items.map(({ binder, qty }) => [binder, qty])),
  ).toEqual([
    ['alpha', 1],
    [null, 2],
  ]);
  await page.locator('.col-tile img').click();
  await revealDeckCardActions(page);
  await page.locator('#ciMove').click();
  await standard.click();
  await expect(confirm).toContainText('not legal in standard');
  await confirm.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(move).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('standard-dest').cards.length)).toBe(1);
  expect(
    await page.evaluate(() => state.collection.items.reduce((sum, item) => sum + item.qty, 0)),
  ).toBe(3);
});

async function expectClearPanelHeader(panel) {
  const header = panel
    .locator('.app-titlebar, .card-details-panel-heading, .transfer-heading')
    .first();
  await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(header).toHaveCSS('background-image', 'none');
  await expect(header).toHaveCSS('backdrop-filter', 'none');
  expect(await header.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('none');
}

async function expectDesktopTool(page, locator, info, side = 'right') {
  await expect(locator).toBeVisible();
  if (info.project.name === 'desktop') {
    await expect(locator).toHaveClass(/desktop-tool-panel/);
    await expectClearPanelHeader(locator);
    const rail = await page.locator('.app > .app-navigation').boundingBox();
    await expect
      .poll(async () => {
        const rect = await locator.boundingBox();
        return Math.round(side === 'left' ? rect.x : rect.x + rect.width);
      })
      .toBe(side === 'left' ? rail.width : page.viewportSize().width);
    const box = await locator.boundingBox();
    expect(box.width).toBeCloseTo(460, 0);
    expect(box.y).toBeCloseTo(64, 0);
    expect(box.y + box.height).toBeCloseTo(page.viewportSize().height, 0);
    expect(await locator.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const back = locator
      .locator(
        '#advancedSearchClose, #deckActionsClose, #phBack, #desktopTradeBack, #brBack, .dl-panel-x',
      )
      .first();
    const arrow = await back.locator('svg').boundingBox();
    expect(arrow.x).toBeGreaterThanOrEqual(box.x);
    expect(arrow.x + arrow.width).toBeLessThan(box.x + 75);
    await expect(back).toBeInViewport();
    const apply = locator.locator('#advGo');
    if (await apply.isVisible()) {
      const button = await apply.boundingBox();
      expect(button.y + button.height).toBeLessThanOrEqual(box.y + box.height);
    }
  } else {
    await expect(locator).not.toHaveClass(/desktop-tool-panel/);
    expect((await locator.boundingBox()).width).toBeCloseTo(390, 0);
  }
  await mkdir('var/previews', { recursive: true });
  const id = await locator.getAttribute('id');
  await page.screenshot({ path: `var/previews/desktop-tool-${id}-${info.project.name}.png` });
}

test('desktop workspace panels dock to either edge and preserve the open deck', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop panels');
  await enterDeck(page);
  await page.locator('#deckQuickSearch').fill(base.name);
  const deck = page.locator('.app > main');
  const menu = page.locator('#menu-panel');
  const settings = page.locator('#settings-panel');
  const judge = page.locator('#crOverlay');
  const docked = async (panel, side) => {
    await expect(panel).toHaveClass(/desktop-tool-panel/);
    await expectClearPanelHeader(panel);
    await expect(deck).toHaveAttribute('data-card-panel-side', side);
    const box = await panel.boundingBox();
    const source = await deck.boundingBox();
    expect(box.y).toBeCloseTo(64, 0);
    expect(box.y + box.height).toBeCloseTo(page.viewportSize().height, 0);
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (side === 'left') {
      const rail = await page.locator('.app > .app-navigation').boundingBox();
      expect(box.x).toBe(rail.width);
      expect(source.x).toBeCloseTo(rail.width, 0);
    } else {
      expect(box.x + box.width).toBeCloseTo(page.viewportSize().width, 0);
      expect(source.x + source.width).toBeCloseTo(page.viewportSize().width, 0);
    }
  };
  const railLink = (key) => page.locator(`.app > .app-navigation [data-rail-page="${key}"]`);
  await railLink('settings').click();
  await docked(settings, 'left');
  await expect(menu).toBeHidden();
  await settings.locator('#personalizationRow').click();
  const category = page.locator('#settingsCategoryDialog');
  await expect(category).toBeVisible();
  await expect(settings).toHaveAttribute('inert', '');
  await category.getByRole('button', { name: 'Done' }).click();
  await expect(settings.locator('#personalizationRow')).toBeFocused();
  await settings.getByRole('button', { name: 'Close settings' }).click();
  await expect(settings).toHaveCount(0);
  await expect(railLink('settings')).toBeFocused();

  const rules = page.locator('#formatrules-panel');
  await railLink('formatrules').click();
  await docked(rules, 'left');
  await expect(menu).toBeHidden();
  await rules.locator('[data-fmtfull="commander"]').click();
  await expect(rules.locator('[data-fmtruletxt="commander"]')).toBeVisible();
  await page.goBack();
  await expect(rules.locator('[data-fmtfullbox="commander"]')).toBeHidden();
  await rules.getByRole('button', { name: 'Close format rules' }).click();
  await expect(railLink('formatrules')).toBeFocused();

  const bans = page.locator('#banlists-panel');
  await railLink('banlists').click();
  await docked(bans, 'left');
  await expect(bans.locator('[data-banbox="commander"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bans).toHaveCount(0);
  await expect(menu).toHaveCount(0);

  await page.evaluate(() => {
    state._cr = [{ n: '704.5f', t: 'A creature with toughness 0 or less dies.' }];
  });
  await railLink('judge').click();
  await docked(judge, 'left');
  await expect(judge.locator('#crQ')).toBeInViewport();
  await expect(judge.locator('#crJudge')).toBeInViewport();
  await expect(judge.locator('#crOpenRules')).toBeHidden();
  await expect(judge.locator('.ov-title')).toHaveText('Ask AI judge');
  await page.setViewportSize({ width: 800, height: 700 });
  await expect(judge.locator('#crOpenRules')).toBeVisible();
  await expect(judge).not.toHaveClass(/desktop-tool-panel/);
  expect((await judge.boundingBox()).width).toBe(800);
  await page.setViewportSize({ width: 1280, height: 900 });
  await docked(judge, 'left');
  await judge.locator('#crBack').click();
  await expect(judge).toHaveCount(0);
  await expect(menu).toHaveCount(0);
  await expect(deck).not.toHaveClass(/card-panel-source/);
  await expect(page.locator('#deckQuickSearch')).toHaveValue(base.name);
  expect(await page.evaluate(() => state.activeDeckId)).toBe('panel-deck');

  await page.setViewportSize({ width: 800, height: 700 });
  await page.locator('#homeBtn').click();
  await expect(page.locator('.app .menu-page')).toBeVisible();
  await page.locator('#menuSettings').click();
  await expect(page.locator('.app .settings-page')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await docked(settings, 'left');
  await expect(page.locator('.app .settings-page')).toHaveCount(0);
  await settings.getByRole('button', { name: 'Close settings' }).click();
  await expect(menu).toHaveCount(0);
  await page.locator('#homeBtn').click();
  expect(await page.evaluate(() => state.screen)).toBe('home');
  await expect(page.locator('.menu-page')).toHaveCount(0);
});

async function expectTransparentFilterGroups(panel) {
  const groups = panel.locator('.adv-panel, .adv-row, .df-compact, #colAdvPanel, .color-check-row');
  expect(await groups.count()).toBeGreaterThan(0);
  const painted = await groups.evaluateAll((elements) =>
    elements.filter((element) => {
      const css = getComputedStyle(element);
      return css.backgroundColor !== 'rgba(0, 0, 0, 0)' || css.backgroundImage !== 'none' ||
        css.boxShadow !== 'none';
    }).map((element) => element.className || element.id),
  );
  expect(painted).toEqual([]);
  const fields = panel.locator('.cselect-btn, .col-filter-input, .mana-check, .adv-row input[type=text]');
  for (const field of await fields.all())
    await expect(field).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
}

test('Search opens desktop filters with a stable random card and dropdowns keep the page mounted', async ({page}, info) => {
  const desktop = info.project.name === 'desktop';
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.evaluate(card => {
    state.cotd = {card};
    switchPage('search');
  }, base);
  const filters = page.locator('#advancedSearchScreen');
  const card = page.locator('#cotdImg');
  await expect(card).toBeVisible();
  if (desktop) {
    await expect(filters).toHaveClass(/desktop-tool-panel/);
    await expect(page.locator('#searchName')).toBeFocused();
    const original = page.viewportSize();
    for (const width of [1000, original.width]) {
      await page.setViewportSize({width, height: original.height});
      if (!(await filters.count())) await page.locator('#qChev').click();
      await expect(filters).toBeVisible();
      const bounds = await card.boundingBox();
      const pageBox = await page.locator('main.search-page').boundingBox();
      expect(Math.abs(bounds.x + bounds.width/2 - pageBox.x - pageBox.width/2)).toBeLessThan(10);
      await filters.locator('#advancedSearchClose').click();
      await expect(filters).toHaveCount(0);
      expect(await card.boundingBox()).toEqual(bounds);
    }
    await card.evaluate(el => window.randomImage = el);
  } else await expect(filters).toHaveCount(0);
  await page.locator('#qChev').click();
  await expect(filters).toBeVisible();
  if (desktop) {
    await expect(card).toBeVisible();
    expect(await card.evaluate(el => el === window.randomImage)).toBe(true);
    await card.click({trial: true});
  }
  await filters.evaluate(el => window.originalFilters = el);
  await filters.locator('#oracleText').fill('vigilance');
  const format = filters.locator('[data-cs="fmtSel"]');
  await format.click();
  await filters.locator('[data-csopt="fmtSel"][data-val="commander"]').click();
  await expect(format).toContainText('Commander');
  await expect(filters.locator('#advOffColor')).toHaveCount(1);
  await expect(filters.locator('#oracleText')).toHaveValue('vigilance');
  expect(await filters.evaluate(el => window.originalFilters === el)).toBe(true);
  if (desktop) {
    expect(await card.evaluate(el => el === window.randomImage)).toBe(true);
    await page.locator('#searchName').fill('Archive Sentinel');
    await page.locator('#searchName').press('Enter');
    await expect(filters).toHaveCount(0);
    await expect(card).toBeHidden();
    expect(await page.evaluate(() => state.overlayStack.map(item => item.id))).toEqual([]);
  }
  expect(errors).toEqual([]);
});

for (const screen of ['search', 'collection', 'spoilers', 'browse']) {
  test(`${screen} advanced filters use a desktop side panel and retain narrow-screen behavior`, async ({
    page,
  }, info) => {
    await page.evaluate((screen) => {
      // Keep geometry measurements independent of the background set refresh.
      if (screen === 'spoilers') state._spoilerAutoFresh = Date.now();
      switchPage(screen);
      openAdvancedSearch(screen);
    }, screen);
    const trigger = page.locator('#bsChev,#qChev,#colChev,#spAdvToggle');
    await expect(trigger).toHaveCSS('width', '44px');
    await expect(trigger.locator('svg')).toHaveCSS('width', '24px');
    const filters = page.locator('#advancedSearchScreen');
    await expectDesktopTool(page, filters, info);
    if (screen !== 'browse') {
      const symbols = filters.locator('.rarity-row .rpill svg');
      await expect(symbols).toHaveCount(4);
      await expect(symbols.first()).toHaveCSS('width',info.project.name === 'desktop' ? '24px' : '19px');
      await expect(symbols.first()).toHaveCSS('height','38px');
      await page.evaluate(()=>{state.theme='dark';applyTheme()});
      for (const symbol of await symbols.all()) await expect(symbol).toHaveCSS('stroke','rgb(255, 255, 255)');
      const fills = await symbols.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).fill));
      expect(new Set(fills).size).toBe(4);
      await symbols.nth(2).click();
      await symbols.nth(3).click();
      const rare = filters.getByRole('checkbox', {name:'Rare', exact:true});
      const mythic = filters.getByRole('checkbox', {name:'Mythic', exact:true});
      await expect(rare).toBeChecked();
      await expect(mythic).toBeChecked();
      if (screen === 'search')
        expect(await page.evaluate(() => buildAdvancedClause())).toContain('(r:rare OR r:mythic)');
      await symbols.nth(2).click();
      await expect(rare).not.toBeChecked();
      await expect(mythic).toBeChecked();
      await symbols.nth(3).click();
    }
    if (info.project.name === 'desktop' && screen !== 'browse') {
      await page.screenshot({path: `var/previews/filters-${screen}.png`, animations: 'disabled'});
      await expectTransparentFilterGroups(filters);
    }
    if (info.project.name === 'desktop')
      await expect(page.locator('.app > .app-navigation')).not.toHaveAttribute('inert', '');
    await page.locator('#advancedSearchClose').click();
    await expect(filters).toHaveCount(0);
    expect(await page.evaluate(() => state.screen)).toBe(screen);
  });
}

test('deck filters and Deck Actions share desktop side-panel bounds', async ({ page }, info) => {
  await enterDeck(page);
  await page
    .locator(
      info.project.name === 'desktop'
        ? '.app > .app-navigation [data-rail-page="settings"]'
        : '#homeBtn',
    )
    .click();
  const menuContent = page.locator(
    info.project.name === 'desktop' ? '#settings-panel main' : '.app .menu-page .page-content',
  );
  await expect(menuContent).toBeVisible();
  const sideMargins = (element) => {
    const style = getComputedStyle(element);
    return [style.paddingLeft, style.paddingRight];
  };
  const menuMargins = await menuContent.evaluate(sideMargins);
  const panelGlass = (panel) => {
    const style = getComputedStyle(panel);
    return { background: style.backgroundColor, blur: style.backdropFilter };
  };
  let settingsGlass;
  if (info.project.name === 'desktop') {
    settingsGlass = await page.locator('#settings-panel').evaluate(panelGlass);
    await page.locator('#settings-panel [data-tool-back]').click();
    await expect(menuContent).toHaveCount(0);
  } else {
    await page
      .locator('.app-navigation')
      .getByRole('button', { name: 'Decks', exact: true })
      .click();
    await expect(menuContent).toHaveCount(0);
    await enterDeck(page);
  }
  await page.locator('#dockFilterChev').click();
  await expectDesktopTool(page, page.locator('#dlPanelBox'), info);
  if (info.project.name === 'desktop') {
    expect(await page.locator('#dlPanelBox').evaluate(panelGlass)).toEqual(settingsGlass);
    await expect(page.locator('#dlPanelBox .df-compact')).toHaveCSS('border-top-width', '0px');
    await expectTransparentFilterGroups(page.locator('#dlPanelBox'));
  }
  await page.locator('.dl-panel-x').click();
  await expect(page.locator('#dlPanelBox')).not.toHaveClass(/dl-cover/);
  await page.locator('#menuBtn').click();
  await expectDesktopTool(page, page.locator('#menuPop'), info);
  if (info.project.name === 'desktop')
    expect(await page.locator('#menuPop').evaluate(panelGlass)).toEqual(settingsGlass);
  const actions = page.locator('#menuPop .deck-actions-body > main');
  expect(await actions.evaluate(sideMargins)).toEqual(menuMargins);
  await page.locator('#mDeckSettings').click();
  const dialog = page.locator('#deckSettingsOverlay .deck-dialog');
  await expect(dialog).toBeVisible();
  if (info.project.name === 'desktop') {
    const box = await dialog.boundingBox();
    expect(box.x + box.width / 2).toBeCloseTo(page.viewportSize().width / 2, 0);
    expect(box.y + box.height / 2).toBeCloseTo(page.viewportSize().height / 2, 0);
  }
  await page.locator('#deckSettingsClose').click();
  await page.locator('#deckActionsClose').click();
  await expect(page.locator('#menuPop')).toHaveCount(0);
  expect(await page.evaluate(() => state.activeDeckId)).toBe('panel-deck');
});

test('Binder Settings and Collection Value use desktop side panels over the collection', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    state.collection.binders = [{ id: 'panel-binder', name: 'Panel binder' }];
    switchPage('collection');
    state.colFilter.binder = 'panel-binder';
    render();
  });
  await page.locator('#binderSettingsBtn').click();
  await expectDesktopTool(page, page.locator('#binderRulesSheet'), info);
  await page.locator('#brBack').click();
  await expect(page.locator('#binderRulesSheet')).toHaveCount(0);
  await page.evaluate(() => {
    state.colFilter.binder = '__all__';
    render();
  });
  await page.locator('#collectionStatsBtn').click();
  await expectDesktopTool(page, page.locator('#phOverlay'), info, 'right');
  if (info.project.name === 'desktop')
    await expect(page.locator('#root')).toHaveCSS('content-visibility', 'visible');
  await page.locator('#phBack').click();
  await expect(page.locator('#phOverlay')).toHaveCount(0);
  await page.evaluate(() =>
    openPriceHistory('Collection Value', '__col_filtered:demo', {
      recordItems: () => [],
      owned: true,
    }),
  );
  await expectDesktopTool(page, page.locator('#phOverlay'), info, 'right');
  await page.locator('#phBack').click();
  await expect(page.locator('#phOverlay')).toHaveCount(0);
  await expect(page.locator('#root')).not.toHaveAttribute('data-render-suspended');
});

test('Trade opens over its source page on desktop and quantities update inside it', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    state.trade = {
      a: [
        {
          name: 'Archive Sentinel',
          set: 'tst',
          cn: '1',
          img: '/test-card.svg',
          eur: 2,
          pt: Date.now(),
          qty: 1,
        },
      ],
      b: [],
      history: [],
    };
    switchPage('collection');
  });
  const desktop = info.project.name === 'desktop';
  await page
    .locator(desktop ? '.app > .app-navigation [data-rail-page="trade"]' : '#tradeBtn')
    .click();
  const trade = desktop
    ? page.locator('#desktopTradePanel')
    : page.locator('.app > main.trade-page');
  if (desktop) {
    await expectDesktopTool(page, trade, info, 'left');
    expect(await page.evaluate(() => state.screen)).toBe('collection');
  } else expect(await page.evaluate(() => state.screen)).toBe('trade');
  await trade.locator('[data-tq="a:0:1"]').click();
  expect(await page.evaluate(() => state.trade.a[0].qty)).toBe(2);
  await trade
    .locator('#tradeHistory')
    .count()
    .then(async (count) => {
      if (count) {
        await trade.locator('#tradeHistory').click();
        await expect(page.locator('#tradeHistoryOverlay')).toBeVisible();
        await page.locator('#tradeHistoryBack').click();
        await expect(page.locator('#tradeHistoryOverlay')).toHaveCount(0);
      }
    });
  if (desktop) {
    await trade.locator('#desktopTradeBack').click();
    await expect(trade).toHaveCount(0);
    expect(await page.evaluate(() => state.screen)).toBe('collection');
    await page.setViewportSize({ width: 820, height: 900 });
    await page.locator('#tradeBtn').click();
    await expect(page.locator('.app > main.trade-page')).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(trade).toHaveClass(/desktop-tool-panel/);
    expect(await page.evaluate(() => state.trade.a[0].qty)).toBe(2);
    await trade.locator('#desktopTradeBack').click();
    await expect(trade).toHaveCount(0);
  }
});

test('desktop deck toolbar keeps the title inert and Stats follows the cards', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  await enterDeck(page);
  await page.locator('#brandTitle').click();
  await expect(page.locator('.deck-workspace')).toBeVisible();
  await expect(page.locator('.builder-tabs, #deckTitleSubtitle, .deck-view-picker')).toHaveCount(0);
  await expect(page.locator('#deckFormatValue')).toHaveText('Modern');
  await expect(page.locator('.app-header :is(#mDeck, #mInspiration, #dockFilterChev)')).toHaveCount(0);
  await expect(page.locator('#mInspiration')).toHaveCSS('font-weight', '400');
  await expect(page.locator('#mInspiration')).toHaveCSS('text-transform', 'none');
  for (const width of [1000, 1200, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    let edge = 0;
    for (const selector of [
      '#brandTitleInner',
      '#deckSortBtn',
      '#deckGroupBtn',
      '.deck-view-segments',
      '#menuBtn',
    ]) {
      await expect(page.locator(selector)).toBeVisible();
      const box = await page.locator(selector).boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(edge);
      edge = box.x + box.width;
      expect(edge).toBeLessThanOrEqual(width);
    }
    const row = await page.locator('#deckListToggle').boundingBox();
    edge = row.x + row.width;
    for (const selector of ['#mInspiration', '.deck-quick-add', '#dockFilterChev']) {
      const box = await page.locator(selector).boundingBox();
      expect(box.x).toBeGreaterThan(edge);
      expect(Math.abs(box.y + box.height / 2 - row.y - row.height / 2)).toBeLessThan(2);
      edge = box.x + box.width;
      expect(edge).toBeLessThanOrEqual(width);
    }
  }
  const cards = await page.locator('#decklistBox').boundingBox();
  const stats = await page.locator('#desktopDeckStats').boundingBox();
  expect(stats.y).toBeGreaterThanOrEqual(cards.y + cards.height);
  await page.locator('#deckGroupBtn').click();
  await page.locator('#tileMenuPop button').filter({ hasText: 'None' }).click();
  await page.locator('#deckSortBtn').click();
  await page.locator('#tileMenuPop button').filter({ hasText: 'Name · Descending' }).click();
  await expect(page.locator('#decklistBox .vg-card').first()).toHaveAttribute('data-idx', '1');
  expect(await page.evaluate(() => displayOrderIdxs(panelDeck, 'main'))).toEqual([1, 0]);
});

test('desktop filters and tool menus stack correctly with card details and resize to full-screen', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop panels');
  const hitInside = async (selector) =>
    expect
      .poll(() =>
        page.locator(selector).evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(220, r.height / 2)),
          );
        }),
      )
      .toBe(true);
  await enterDeck(page);
  await page.locator('#decklistBox .vg-card[data-idx="0"] img').click();
  await page.locator('#menuBtn').click();
  await expect(page.locator('#menuPop')).toHaveClass(/desktop-tool-panel/);
  await hitInside('#menuPop');
  await page.locator('#deckActionsClose').click();
  await expect(page.locator('#menuPop')).toHaveCount(0);
  // Card details cover the right edge of the quick-add row.
  await page.keyboard.press('Escape');
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await page.locator('#dockFilterChev').click();
  await expect(page.locator('#dlPanelBox')).toHaveClass(/desktop-tool-panel/);
  await page.locator('#decklistBox .vg-card[data-idx="0"] img').click();
  await expect(page.locator('#cardSheetOverlay')).toHaveClass(/card-details-panel/);
  await hitInside('#cardSheetOverlay');
  await page.keyboard.press('Escape');
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  if (!(await page.locator('#dlPanelBox').isVisible())) await page.locator('#dockFilterChev').click();
  await hitInside('#dlPanelBox');
  await page.locator('.dl-panel-x').click();
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Search', exact: true })
    .click();
  await page.evaluate(
    ({ base, other }) => {
      state.searchResults = [base, other];
      state.searchRan = true;
      render();
    },
    { base, other },
  );
  await page.locator('#searchResultsBox img').first().click();
  await page.locator('#qChev').click();
  await expect(page.locator('#advancedSearchScreen')).toHaveClass(/desktop-tool-panel/);
  await hitInside('#advancedSearchScreen');
  await expect(page.locator('[id^="cardSheetOverlay"]')).toHaveCount(0);
  const field = page.locator('#advancedSearchScreen input[type="text"]').first();
  await field.fill('artifact');
  await page.locator('#searchResultsBox img').last().click();
  await hitInside('#cardSheetOverlay');
  await page.locator('#qChev').click();
  await expect(field).toHaveValue('artifact');
  await expect
    .poll(() => page.evaluate(() => state.overlayStack.map((e) => e.id)))
    .toEqual(['advancedSearch']);
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await hitInside('#advancedSearchScreen');
  await page.setViewportSize({ width: 820, height: 900 });
  await expect(page.locator('#advancedSearchScreen')).not.toHaveClass(/desktop-tool-panel/);
  expect((await page.locator('#advancedSearchScreen').boundingBox()).width).toBe(820);
  await page.locator('#advancedSearchClose').click();
  await expect(page.locator('#advancedSearchScreen')).toHaveCount(0);
  await expect(page.locator('body > .overlay')).toHaveCount(0);
});

for (const width of [null, 820, 1920]) {
  test(`Trade title and summary, and Add card search stay centered${width ? ` at ${width}px` : ''}`, async ({
    page,
  }, info) => {
    test.skip(width && info.project.name !== 'desktop', 'Desktop window sizes');
    if (width) await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => switchPage('trade'));
    const trade = page.locator(
      (await page.locator('#desktopTradePanel').count()) ? '#desktopTradePanel' : '.app',
    );
    const title = trade.locator('.app-titlebar .brand-txt').first();
    const toolbar = trade.locator('.trade-toolbar');
    const header = trade.locator('.app-titlebar').first();
    const centered = async (child, parent) => {
      const a = await child.boundingBox(),
        b = await parent.boundingBox();
      return { offset: a.x + a.width / 2 - b.x - b.width / 2, child: a, parent: b };
    };
    await page.screenshot({
      path: `var/previews/trade-alignment-${info.project.name}-${width || 'default'}.png`,
    });
    await trade.locator('[data-tradeadd="a"]').click();
    const add = page.locator('#tradeAddOverlay');
    await expect(add.locator('#taName')).toBeVisible();
    await page.screenshot({
      path: `var/previews/trade-add-alignment-${info.project.name}-${width || 'default'}.png`,
    });
    expect(Math.abs((await centered(title, header)).offset)).toBeLessThan(2);
    expect(Math.abs((await centered(toolbar, trade.locator('main'))).offset)).toBeLessThan(2);
    if (info.project.name === 'desktop' && page.viewportSize().width >= 1000) {
      await expect(add.locator('.app-titlebar #taName')).toBeVisible();
      await page.keyboard.press('Control+f');
      await expect(add.locator('#taName')).toBeFocused();
    } else
      expect(
        Math.abs((await centered(add.locator('.searchbar'), add.locator('main'))).offset),
      ).toBeLessThan(2);
  });
}

test('Playing card details name each deck using owned copies, including leaders and maybeboard', async ({
  page,
}) => {
  await page.evaluate((card) => {
    const copy = { ...card, _foilPick: true, proxy: false };
    state.collection.items = [
      { ...slimForCollection(copy), foil: true, qty: 3, cond: 'NM', binder: null },
    ];
    state.decksIndex = [
      { id: 'physical', name: 'Main deck', format: 'modern', cards: [copy], maybeboard: [] },
      { id: 'maybe', name: 'Maybe <deck>', format: 'modern', cards: [], maybeboard: [{ ...copy }] },
      {
        id: 'leader',
        name: 'Commander deck',
        format: 'commander',
        admiral: { ...copy, type_line: 'Legendary Artifact Creature — Golem' },
        cards: [],
        maybeboard: [],
      },
      {
        id: 'proxy',
        name: 'Proxy deck',
        format: 'modern',
        cards: [{ ...copy, proxy: true }],
        maybeboard: [],
      },
    ];
    state.collapsed.Sideboard = true;
    switchPage('collection');
    openBinderIn('__playing__');
  }, base);
  await page.locator('[data-playing-ci] img').click();
  await revealDeckCardActions(page);
  await page.locator('#ciMove').click();
  await page
    .getByRole('dialog', { name: 'Move to…', exact: true })
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await page.locator('#cardSheetOverlay').getByRole('button', { name: 'In collection 3' }).click();
  const locations = page.getByRole('dialog', { name: 'Collection locations' });
  await expect(locations.getByRole('link')).toHaveCount(3);
  for (const deck of ['Main deck', 'Maybe <deck>', 'Commander deck'])
    await expect(locations.getByRole('link', { name: new RegExp(deck) })).toBeVisible();
  await expect(locations).not.toContainText('Proxy deck');
  await locations.getByRole('link', { name: /Maybe <deck>/ }).click();
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await expect(page.locator('#brandTitle')).toHaveText('Maybe <deck>');
  await expect(page.locator('#deckSideboardHeading')).not.toHaveClass(/collapsed/);
  await expect(page.locator('#deckSideboardGroup [data-loc="side"]')).toBeInViewport();
  await expect(
    page.locator('#deckSideboardGroup [data-playing-location-target]:focus-within'),
  ).toBeVisible();
  await page.evaluate(() => {
    switchPage('collection');
    openBinderIn('__all__');
  });
  await page.locator('.col-tile img').first().click();
  await expect(
    page.locator('#cardSheetOverlay').getByRole('button', { name: 'In collection 3' }),
  ).toBeVisible();
});

test('Playing moves select the source deck, ask before removing copies and maintain inventory', async ({
  page,
}) => {
  await prepareMoveCollection(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await page.evaluate((card) => {
    const copy = { ...card, _foilPick: true, proxy: false };
    getDeck('move-deck').cards = [{ ...copy }, { ...copy }];
    getDeck('other-deck').maybeboard = [{ ...copy }];
    state.decksIndex.unshift({
      id: 'incoming',
      name: 'Receiving deck',
      format: 'modern',
      cards: [],
      maybeboard: [],
    });
    openBinderIn('__playing__');
  }, base);
  await page.locator('[data-playing-ci] img').click();
  await revealDeckCardActions(page);
  await page.locator('#ciMove').click();
  const move = page.getByRole('dialog', { name: 'Move to…', exact: true });
  const from = move.getByLabel('From', { exact: true });
  await expect(from.locator('option')).toHaveText([
    'Destination deck · Deck · 2',
    'Other deck · Deck · 1',
  ]);
  await expect(move.locator('[data-move-id="move-deck"]')).toBeDisabled();
  await from.selectOption({ label: 'Other deck · Deck · 1' });
  await expect(move.locator('[data-move-id="other-deck"]')).toBeDisabled();
  await expect(move.locator('[data-move-id="move-deck"]')).toBeEnabled();
  await expect(move.getByLabel('Copies')).toHaveAttribute('max', '1');
  await move.locator('[data-move-id="incoming"]').click();
  const confirm = page.getByRole('alertdialog', { name: 'Move card?', exact: true });
  await expect(confirm).toContainText(
    'Moving to Receiving deck will remove 1 copy of Archive Sentinel from Other deck.',
  );
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await page.evaluate(() => getDeck('other-deck').maybeboard.length)).toBe(1);
  await move.locator('[data-move-id="no-commander"]').click();
  await expect(confirm).toContainText('will remove 1 copy');
  await expect(confirm).toContainText('This deck has no commander.');
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await page.evaluate(() => getDeck('other-deck').maybeboard.length)).toBe(1);
  await move.locator('[data-move-id="incoming"]').click();
  await confirm.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(move).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('other-deck').maybeboard.length)).toBe(0);
  expect(await page.evaluate(() => getDeck('move-deck').cards.length)).toBe(2);
  expect(await page.evaluate(() => getDeck('incoming').cards[0])).toEqual(
    expect.objectContaining({ set: 'tst', collector_number: '1', _foilPick: true, proxy: false }),
  );
  expect(
    await page.evaluate(() => state.collection.items.reduce((sum, item) => sum + item.qty, 0)),
  ).toBe(3);
  const collectionCount = page
    .locator('#cardSheetOverlay')
    .getByRole('button', { name: 'In collection 3' });
  const locations = page.getByRole('dialog', { name: 'Collection locations' });
  await collectionCount.click();
  await expect(locations.getByRole('link', { name: /Receiving deck/ })).toBeVisible();
  await locations.getByRole('button', { name: 'Close collection locations' }).click();
  await expect(locations).toHaveCount(0);
  await revealDeckCardActions(page);
  await page.locator('#ciMove').click();
  await expect(move.locator('.collection-move-source')).toHaveText('From Receiving deck · Deck');
  await move.locator('[data-move-id="beta"]').click();
  await expect(confirm).toContainText('from Receiving deck');
  await confirm.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(move).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('incoming').cards.length)).toBe(0);
  expect(
    await page.evaluate(() => state.collection.items.reduce((sum, item) => sum + item.qty, 0)),
  ).toBe(3);
  await collectionCount.click();
  await locations.getByRole('link', { name: /Beta binder/ }).click();
  await expect(page.locator('#brandTitle')).toHaveText('Beta binder');
  await expect(page.locator('.col-tile')).toBeFocused();
  await expect(page.locator('.col-tile')).toBeInViewport();
});

test('desktop card panel keeps actions accessible while reading rules', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop panel');
  await enterDeck(page);
  await page.evaluate(() => {
    setDlView('grid');
    refreshDecklistBox(panelDeck);
  });
  await page.locator('#decklistBox .vg-card[data-idx="0"] img').click();
  const panel = page.locator('.card-details-panel');
  const title = panel.locator('.card-details-panel-heading #deckCardName');
  for (const height of [720, 1100]) {
    await page.setViewportSize({ width: 1366, height });
    await expect(title).toHaveText(base.name);
    await expect(panel.locator('.card-details-panel-heading')).toContainText('Original Edition · #1');
    const main = panel.locator('main');
    await main.evaluate((el) => (el.scrollTop = 0));
    await expect(panel.locator('#sheetOracle')).toBeInViewport();
    await expect(panel.locator('.cd-hero')).toBeInViewport({ ratio: 0.99 });
    await page.screenshot({ path: 'var/previews/card-desktop-' + height + '.png' });
    await main.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(title).toBeInViewport();
    await panel.locator('#deckCardOptions').click();
    await expect(panel.locator('#deckCardMenu')).toBeInViewport({ ratio: 0.99 });
    await panel.locator('#deckCardOptions').click();
  }
});

test('page order controls group decks, collection and search beside the field', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  const choose = async (id, label) => {
    await page.locator(id).click();
    await page.locator('#tileMenuPop button').filter({ hasText: label }).first().click();
  };
  await page.setViewportSize({ width: 1000, height: 800 });
  for (const screen of ['decks', 'collection', 'search']) {
    await page.evaluate((screen) => switchPage(screen), screen);
    const header = page.locator('.app-header');
    await expect(header.locator('.page-order button')).toHaveCount(2);
    const boxes = await header
      .locator('#brandTitleInner, .page-order button, .page-searchbar')
      .evaluateAll((nodes) =>
        nodes.map((el) => {
          const r = el.getBoundingClientRect();
          return [r.left, r.right, r.height];
        }),
      );
    expect(boxes).toHaveLength(4);
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i][0]).toBeGreaterThanOrEqual(boxes[i - 1][1] - 1);
      expect(boxes[i][1]).toBeLessThanOrEqual(1000);
    }
    await page.keyboard.press('Control+f');
    await expect(header.locator('.page-searchbar input')).toBeFocused();
    if (screen === 'decks') {
      await choose('#pageGroupBtn', 'No grouping');
      await expect(page.locator('.deck-format-group')).toHaveCount(0);
      await expect(page.locator('.deck-format-grid .deck-tile')).toBeVisible();
    } else if (screen === 'collection') {
      await choose('#pageGroupBtn', 'Type');
      await choose('#colSortBtn', 'Price: high');
      await expect(page.locator('#pageGroupBtn')).toContainText('Type');
      await expect(page.locator('#colSortBtn')).toContainText('Price · Desc');
    } else {
      await page.evaluate((card) => {
        state.searchRan = true;
        state.searching = false;
        state.searchResults = [card, { ...card, id: 'second', name: 'Land', type_line: 'Land' }];
        renderSearchResultsBox();
      }, base);
      await choose('#pageGroupBtn', 'Type');
      await expect(page.locator('.search-group-heading')).toHaveCount(2);
      await choose('#srSortBtn', 'Price: high');
      await expect(page.locator('#srSortBtn')).toContainText('Price · Desc');
      await expect(page.locator('#searchResultsBox .sr-tile')).toHaveCount(2);
    }
  }
});

test('deck library groups by colors and estimated or chosen Commander brackets', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop');
  await page.evaluate((card) => {
    const leader = { ...card, color_identity: ['U'] };
    const partner = { ...card, name: 'Partner', color_identity: ['B'] };
    const commander = {
      id: 'test-cmd',
      name: 'Partners',
      format: 'commander',
      admiral: leader,
      partner,
      cards: [{ ...card, game_changer: true }],
      maybeboard: [],
    };
    state.decksIndex.push(commander, { ...commander, id: 'other-cmd', name: 'Chosen', bracket: 5 });
    render();
  }, base);
  const group = async (label) => {
    await page.locator('#pageGroupBtn').click();
    await page.locator('#tileMenuPop button').filter({ hasText: label }).click();
  };
  await group('Color');
  await expect(page.locator('#deckFormat-color-UB .deck-tile')).toHaveCount(2);
  await group('Bracket');
  await expect(page.locator('[data-id="test-cmd"] .library-tile-format')).toContainText('Commander · Bracket 3');
  await expect(page.locator('[data-id="other-cmd"] .library-tile-format')).toContainText('Commander · Bracket 5');
  await expect(page.locator('#deckFormat-bracket-3')).toContainText('Partners');
  await expect(page.locator('#deckFormat-bracket-5')).toContainText('Chosen');
  await expect(page.locator('#deckFormat-modern')).toContainText('Selected deck');
  await page.evaluate(() => openDeckTileEdit(getDeck('test-cmd')));
  await page.locator('#deckTileBracket').selectOption('1');
  await page.locator('#deckTileEdit button[type=submit]').click();
  await expect(page.locator('#deckFormat-bracket-1')).toContainText('Partners');
  await page.locator('#deckFormat-bracket-1 .deck-tile').click();
  await expect(page.locator('#deckTitleColors svg')).toHaveCount(2);
});

test('deck format and count sit below long titles with colors beside the name', async ({ page }, info) => {
  await page.evaluate(() => {
    const d = getDeck('panel-deck');
    d.name = 'A very long deck name with multiple words and colors';
    d.cards[0].color_identity = ['G', 'W', 'R', 'U', 'B'];
    render();
  });
  await enterDeck(page);
  await expect(page.locator('#deckTitleColors svg')).toHaveCount(5);
  for (const width of info.project.name === 'desktop' ? [1000, 1200, 1920] : [320, 390]) {
    await page.setViewportSize({ width, height: 820 });
    await page.waitForTimeout(150);
    const title = await page.locator('#brandTitleInner').boundingBox();
    const colors = await page.locator('#deckTitleColors').boundingBox();
    const menu = await page.locator('#menuBtn').boundingBox();
    expect(title.width).toBeGreaterThan(35);
    const format=await page.locator('#brandTitle #deckFormatValue').boundingBox();
    expect(format.y).toBeGreaterThanOrEqual(title.y+title.height-1);
    const count=await page.locator('#brandTitle #deckCardCountValue').boundingBox();
    expect(colors.x).toBeGreaterThanOrEqual(title.x+title.width-1);
    expect(Math.abs(colors.y+colors.height/2-title.y-title.height/2)).toBeLessThanOrEqual(1);
    expect(Math.abs(count.y+count.height/2-format.y-format.height/2)).toBeLessThanOrEqual(1);
    expect(count.x).toBeGreaterThan(format.x+format.width);
    expect(colors.x+colors.width).toBeLessThanOrEqual(menu.x);
    await expect(page.locator('.deck-banner #deckTitleColors, .deck-banner #deckCardCountValue')).toHaveCount(0);
  }
});

test('independent left and right panels overlay a fixed deck and leave Add reachable', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop panels');
  await enterDeck(page);
  const deck = page.locator('.app > main');
  const before = await deck.boundingBox();
  const openLeft = (key) => page.locator('[data-rail-page="' + key + '"]').click();
  const left = page.locator('#settings-panel');
  const card = page.locator('#cardSheetOverlay');
  const fab = page.locator('#dockAddCards');
  await page.locator('#decklistBox .vg-card[data-idx="0"] img').click();
  await expect(card).toBeVisible();
  await openLeft('settings');
  await expect(left).toBeVisible();
  await expect(card).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/dual-panels/);
  expect(await deck.boundingBox()).toEqual(before);
  for (const panel of [left, card]) {
    await expectClearPanelHeader(panel);
    expect(await panel.evaluate((el) => getComputedStyle(el).backdropFilter)).toContain('blur');
  }
  for (const width of [1280, 1000, 1200, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await fab.click({ trial: true, timeout: 2500 });
    const add = await fab.boundingBox(),
      l = await left.boundingBox(),
      r = await card.boundingBox();
    const glassBottom = await page.locator('.app > .app-header').evaluate((header) => {
      const glass = getComputedStyle(header, '::before');
      return header.getBoundingClientRect().top + parseFloat(glass.top) + parseFloat(glass.height);
    });
    expect(l.y).toBeCloseTo(glassBottom, 1);
    expect(r.y).toBeCloseTo(glassBottom, 1);
    expect(add.x).toBeGreaterThan(l.x + l.width);
    expect(add.x + add.width).toBeLessThan(r.x);
  }
  await page.screenshot({ path: 'var/previews/dual-panels.png' });
  await fab.click();
  await page.locator('#fabMenu .fab-menu-close').click();
  await expect(card).toBeVisible();
  await expect(left).toBeVisible();
  await card.locator('#cardPanelBack').click();
  await expect(card).toHaveCount(0);
  await expect(left).toBeVisible();
  await page.locator('#dockFilterChev').click();
  await expect(page.locator('#dlPanelBox')).toHaveClass(/desktop-tool-panel/);
  await expect(left).toBeVisible();
  await openLeft('formatrules');
  await expect(left).toHaveCount(0);
  await expect(page.locator('#formatrules-panel')).toBeVisible();
  await page.locator('.dl-panel-x').click();
  await page.locator('#menuBtn').click();
  await expect(page.locator('#menuPop')).toBeVisible();
  await page.locator('#formatrules-panel [data-tool-back]').click();
  await expect(page.locator('#formatrules-panel')).toHaveCount(0);
  await expect(page.locator('#menuPop')).toBeVisible();
  await page.locator('#deckActionsClose').click();
  await expect(page.locator('#menuPop')).toHaveCount(0);
  expect(await page.evaluate(() => state.overlayStack.map((entry) => entry.id))).toEqual([]);
});

test('Oracle symbols render on each face, preserving lines and unknown tokens', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    const sample = document.createElement('section');
    sample.id = 'oracleExample';
    sample.style.cssText =
      'position:fixed;inset:0 auto auto 0;width:320px;padding:12px;background:var(--ink);z-index:9999';
    sample.innerHTML = oracleBlockHtml({
      card_faces: [
        { name: 'Day', mana_cost: '{2}{W/U}{G/P}', oracle_text: '{T}: Add {W}.\n{Q}: Add {C}{C}.' },
        { name: 'Night', oracle_text: 'Pay {E}{E}. {UNKNOWN} <img>' },
      ],
    });
    document.body.append(sample);
  });
  const sample = page.locator('#oracleExample');
  await expect(sample.locator('.oracle-cost svg')).toHaveCount(3);
  await expect(sample.locator('.oracle-text svg')).toHaveCount(7);
  await expect(sample.getByRole('img', { name: 'tap this permanent', exact: true })).toBeVisible();
  await expect(sample.getByRole('img', { name: 'one white mana', exact: true })).toBeVisible();
  await expect(sample.locator('.oracle-text').last()).toContainText('{UNKNOWN} <img>');
  await expect(sample.locator('img')).toHaveCount(0);
  await expect
    .poll(() =>
      sample.locator('use').evaluateAll((nodes) => nodes.every((el) => el.getBBox().width > 0)),
    )
    .toBe(true);
  await sample.screenshot({ path: 'var/previews/oracle-' + info.project.name + '.png' });
});

test('desktop side panels keep Land Calculator totals and Inspiration controls opaque',async ({page},info)=>{
  test.skip(info.project.name!=='desktop','Desktop panels');
  const opaque=async (locator)=>{
    await expect(locator).toBeVisible();
    const alpha=await locator.evaluate(el=>{
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.fillStyle=getComputedStyle(el).backgroundColor;
      ctx.fillRect(0,0,1,1);
      return ctx.getImageData(0,0,1,1).data[3];
    });
    expect(alpha).toBe(255);
  };
  await page.evaluate(()=>openWorkspacePanel('lands'));
  await opaque(page.locator('#lands-panel .land-total'));
  await opaque(page.locator('#lands-panel input').first());
  await page.locator('#lands-panel [data-tool-back]').click();
  await page.locator('.app-navigation').getByRole('button',{name:'Inspiration',exact:true}).click();
  await page.locator('#bsChev').click();
  for (const selector of ['.bs-row','.if-win.active','.cselect-btn'])
    await opaque(page.locator('#advancedSearchBody '+selector).first());
});

test('collection printing change merges matching stacks without losing other binders', async ({page}) => {
  const result = await page.evaluate((printing) => {
    const source = state.collection.items[0];
    const target = { ...slimForCollection(printing), qty: 3, cond: 'NM' };
    state.collection.items.push(target, { ...target, binder: 'other', qty: 5 });
    changeCollectionPrinting(source, printing);
    return loadCollection().items.filter(item => item.name === source.name)
      .map(item => [item.set, item.cn, item.qty, item.binder || null, item.img]);
  }, alternate);
  expect(result).toEqual([
    ['alt', '2', 4, null, alternate.image_uris.normal],
    ['alt', '2', 5, 'other', alternate.image_uris.normal],
  ]);
});

test('desktop trend price docks over details, then returns to the clicked card', async ({page},info) => {
  test.skip(info.project.name!=='desktop');
  await enterDeck(page);
  await page.locator('#decklistBox .vg-card[data-idx="0"] img').click();
  await page.evaluate(() => {
    loadPriceHistory()[cardPriceHistoryKey(panelDeck.cards[0])] = [3,2,1].map(n => [
      new Date(Date.now() - n * 86400000).toISOString().slice(0,10), 1.8 + n/10
    ]);
  });
  await page.locator('#csPrice').click();
  const panel=page.locator('#phOverlay');
  await expect(panel.locator('#phChart [data-series="value"]')).toBeVisible();
  await expectDesktopTool(page,panel,info);
  await panel.locator('#phChart svg').hover();
  await expect(panel.locator('#phTip')).toBeVisible();
  await expect(panel.locator('.app-navigation')).toBeHidden();
  await expect(page.locator('.deck-workspace')).toBeVisible();
  await expect(panel.locator('main')).toHaveAttribute('aria-busy','false');
  await panel.locator('#phBack').click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('#cardSheetOverlay .sheet-title')).toHaveText(base.name);
});

async function quick(page,selector,action) {
  await page.locator(selector).first().click({button:'right'});
  await page.locator('#tileMenuPop').getByRole('button',{name:action,exact:true}).click();
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
}

test('desktop deck shortcuts choose spare copies, acquire missing ones and release physical cards', async ({page},info) => {
  test.skip(info.project.name!=='desktop');
  await page.evaluate(() => {
    panelDeck.cards.forEach(c => c.proxy=true);
    state.collection.items.length=1;
    state.collection.binders=[{id:'one',name:'Test binder'}];
    state.collection.items[0].binder='one';
    saveCollection();
  });
  await enterDeck(page);
  const tile='#decklistBox [data-loc="main"][data-idx="0"] img';
  await quick(page,tile,'Change tags');
  await expect(page.locator('#cardTagsDialog header p')).toHaveText(base.name);
  await page.locator('#tagInput').fill('Opening hand');
  await page.locator('#tagAddBtn').click();
  await page.locator('#cardTagsDone').click();
  await expect(page.locator('#cardTagsDialog')).toHaveCount(0);
  expect(await page.evaluate(()=>customCardTags(panelDeck,panelDeck.cards[0].name))).toContain('Opening hand');
  await quick(page,tile,'Replace proxy');
  await page.locator('#proxyReplacement [data-copy]').filter({hasText:'Test binder'}).click();
  await expect(page.locator('#proxyReplacement')).toHaveCount(0);
  expect(await page.evaluate(()=>[panelDeck.cards[0].proxy,computePlaying().length,state.collection.items[0].qty])).toEqual([false,1,1]);
  await quick(page,tile,'Make proxy');
  await quick(page,'#decklistBox [data-loc="main"][data-idx="1"] img','Replace proxy');
  expect(await page.evaluate(()=>[panelDeck.cards[1].proxy,computePlaying().length,state.collection.items.length])).toEqual([false,1,2]);
  await quick(page,tile,'Change printing');
  await expect(page.locator('#printOverlay')).toHaveClass(/card-printing-panel/);
  await pick(page,'Alternate Edition',2);
  expect(await page.evaluate(()=>panelDeck.cards[0].set)).toBe('alt');
  await quick(page,tile,'Move to maybeboard');
  expect(await page.evaluate(()=>panelDeck.maybeboard[0].name)).toBe(base.name);
  await quick(page,tile,'Remove from deck');
  expect(await page.evaluate(()=>[panelDeck.cards.length,computePlaying().length,state.collection.items.length])).toEqual([0,0,2]);
});

test('desktop collection shortcuts scope destinations and change only the requested printing',async({page},info)=>{
  test.skip(info.project.name!=='desktop');
  await prepareMoveCollection(page);
  await page.locator('#cardPanelBack').click();
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  const tile='.collection-page .col-tile[data-ci]';
  await quick(page,tile,'Change printing');
  await pick(page,'Alternate Edition',2);
  expect(await page.evaluate(()=>state.collection.items[0].set)).toBe('alt');
  await quick(page,tile,'Move to binder');
  const dialog=page.locator('#collectionCardMove');
  await expect(dialog.locator('[data-move-type=deck]')).toHaveCount(0);
  await dialog.locator('[data-move-id=beta]').click();
  await expect(dialog).toHaveCount(0);
  await quick(page,tile,'Add to deck');
  await expect(dialog.locator('[data-move-type=binder]')).toHaveCount(0);
  await dialog.locator('[data-move-id=move-deck]').click();
  if (await page.locator('#iacOk').isVisible()) await page.locator('#iacOk').click();
  await expect(dialog).toHaveCount(0);
  await quick(page,tile,'Remove from collection');
  await page.locator('#iacOk').click();
  expect(await page.evaluate(()=>[computePlaying().length,state.collection.items.reduce((a,b)=>a+b.qty,0)])).toEqual([1,2]);
});

test('desktop Wants shortcuts preserve chosen printing and replace a proxy without adding a second slot',async({page},info)=>{
  test.skip(info.project.name!=='desktop');
  await page.evaluate(()=>{
    state.collection.items=[];
    panelDeck.cards.forEach(c=>c.proxy=true);
    saveCollection();
    switchPage('collection');
    state.colFilter.binder='__wants__';
    render();
  });
  const tile='.want-tile[data-wn="Archive Sentinel"]';
  await quick(page,tile,'Change printing');
  await pick(page,'Alternate Edition',2);
  await expect(page.locator(tile+' img')).toHaveAttribute('src',alternate.image_uris.normal);
  await quick(page,tile,'Add to deck');
  await page.locator('#deckPickScrim [data-deck=panel-deck]').click();
  await expect(page.locator(tile)).toHaveCount(0);
  expect(await page.evaluate(()=>[panelDeck.cards.length,panelDeck.cards[0].set,panelDeck.cards[0].proxy])).toEqual([2,'alt',false]);
  await quick(page,'.want-tile','Remove from Wants');
  await expect(page.locator('.want-tile')).toHaveCount(0);
  expect(await page.evaluate(()=>panelDeck.cards.length)).toBe(2);
  await page.evaluate(c=>{
    addManualWant({...slimForCollection(c),extraCopy:true});
    saveCollection();
    render();
  },base);
  await quick(page,tile,'Add to collection');
  await page.locator('#binderConflict [data-bc=""]').click();
  await expect(page.locator(tile)).toHaveCount(0);
  expect(await page.evaluate(()=>state.collection.items.reduce((a,b)=>a+b.qty,0))).toBe(2);
});
