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
      .click(info.project.name === 'desktop' ? { button: 'right' } : {});
    await expect(page.locator('#cardSheetOverlay')).toBeVisible();
    await page.locator('#ciPrint2').click();
    await pick(page, edition, number);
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
          .getByRole('button', { name: 'Open menu', exact: true })
          .click();
      } else await page.locator('#cardSheetOverlay [data-app-menu]').click();
      await expect(page.locator('.menu-page')).toBeVisible();
      await expect(page.locator('body > .overlay')).toHaveCount(0);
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
  await page.locator('.deck-overview .vg-card[data-loc="admiral"] img').click();
  await page.locator('#csChangePrinting').click();
  await pick(page, 'Alternate Edition', 2);
  await expect.poll(() => page.evaluate(() => panelDeck.admiral.set)).toBe('alt');
  await expect(page.locator('.deck-overview .vg-card[data-loc="admiral"] img')).toHaveAttribute(
    'src',
    /printing=alternate/,
  );
  if (info.project.name === 'desktop') await page.locator('#cardPanelBack').click();
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  expect(await page.evaluate(() => state.activeDeckId)).toBe('panel-deck');
  await page.locator('.deck-overview .vg-card[data-loc="admiral"] img').click();
  await expect(page.locator('#cardSheetOverlay')).toBeVisible();
});

test('desktop left-click and right-click share the card panel in tiles, stacks and text while preserving multiselect', async ({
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
    await expect(page.locator('#cardSheetOverlay')).toBeVisible();
    await expect(page.locator('#cardSheetOverlay')).toHaveClass(/card-details-panel/);
    await page.locator('#cardPanelBack').click();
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
    expect(deck.x + deck.width).toBeLessThanOrEqual(bounds.x + 1);
    const add = await page.locator('#dockAddCards').boundingBox();
    expect(add.x + add.width).toBeLessThan(bounds.x);
    expect(await panel.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await page.locator('#decklistBox .vg-card[data-idx="1"]').locator('img, .vg-hit').click();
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
  for (const cancel of ['back', 'escape']) {
    await page.locator('#csChangePrinting').click();
    const scroll = await panel.locator('main').evaluate((el) => el.scrollTop);
    const picker = page.locator('#printOverlay');
    await expect(picker).toHaveClass(/card-printing-panel/);
    await expect(picker.locator('.ta-tile')).toHaveCount(2);
    await expect(picker.locator('.app-navigation')).toBeHidden();
    await expect
      .poll(() => picker.evaluate((el) => Math.round(el.getBoundingClientRect().right)))
      .toBe(1280);
    const bounds = await picker.boundingBox();
    expect(bounds.width).toBeCloseTo((await panel.boundingBox()).width, 0);
    expect(bounds.y).toBeCloseTo((await panel.boundingBox()).y, 0);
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
    await expect(panel.locator('.app-titlebar, .app-navigation, .cs-pop-x')).toHaveCount(0);
    await expect(page.locator('#cardZoomBox')).toHaveCount(0);
    await expect
      .poll(() => panel.evaluate((el) => Math.round(el.getBoundingClientRect().right)))
      .toBe(1280);
    const bounds = await panel.boundingBox();
    const host = await page.locator('.app > main.card-panel-source').boundingBox();
    expect(host.x + host.width).toBeLessThanOrEqual(bounds.x + 1);
    await mkdir('var/previews', { recursive: true });
    await page.screenshot({ path: `var/previews/shared-card-panel-${source}.png` });
    await page.locator(source === 'collection' ? '#ciPrint2' : '#ciPrint').click();
    await expect(page.locator('#printOverlay')).toHaveClass(/card-printing-panel/);
    if (source === 'deck-inspiration') await pick(page, 'Alternate Edition', 2);
    else await page.locator('#ppClose').click();
    await expect(page.locator('#printOverlay')).toHaveCount(0);
    await expect(panel.locator('.sheet-title')).toHaveText(base.name);
    if (source === 'deck-inspiration') {
      const add = panel.getByRole('button', { name: '+ Add to Selected deck', exact: true });
      await expect(add).toBeVisible();
      await add.click();
      await expect
        .poll(() => page.evaluate(() => panelDeck.cards.map((card) => card.name)))
        .toEqual([base.name]);
      expect(await page.evaluate(() => getDeck('other-deck').cards.length)).toBe(0);
      await expect(page.locator('.deckpick-scrim')).toHaveCount(0);
      await panel.getByRole('button', { name: '− Remove from Selected deck', exact: true }).click();
      await expect.poll(() => page.evaluate(() => panelDeck.cards.length)).toBe(0);
    }
    await page.locator('#cardPanelBack').click();
    await expect(panel).toHaveCount(0);
    await expect(page.locator('.card-panel-source')).toHaveCount(0);
    await image.click();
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
  await expect(sheet.locator('.card-details-header, .app-navigation')).toHaveCount(2);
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
  await page.locator('#decklistBox .vg-card[data-idx="0"] img').click({ button: 'right' });
  await expect(sheet).toBeVisible();
  await expect(sheet).not.toHaveClass(/cs-pop|card-details-panel/);
  expect(await sheet.boundingBox()).toMatchObject({ x: 0, y: 0, width: 820, height: 900 });
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  expect(await page.evaluate(() => state.screen)).toBe('decklist');
});

async function prepareMoveCollection(page, twin = false) {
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
    { card: base, twin },
  );
  await page.locator('.col-tile img').first().click();
  await expect(page.locator('#ciMove')).toBeVisible();
}

test('collection Move to splits and merges binder copies without losing printing, finish or inventory', async ({
  page,
}, info) => {
  await prepareMoveCollection(page, true);
  await page.locator('#ciMove').click();
  const move = page.getByRole('dialog', { name: 'Move to…', exact: true });
  await expect(move).toBeVisible();
  expect(await move.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/collection-move-${info.project.name}.png` });
  await expect(move.locator('[data-move-id="alpha"]')).toBeDisabled();
  await move.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(move).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.items.map((item) => item.qty))).toEqual([3, 2]);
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

test('collection Move to adds owned copies to the chosen deck and Playing without duplicating inventory', async ({
  page,
}) => {
  await prepareMoveCollection(page);
  await page.locator('#ciMove').click();
  const move = page.getByRole('dialog', { name: 'Move to…', exact: true });
  await move.getByLabel('Copies', { exact: true }).fill('2');
  await move.locator('[data-move-id="no-commander"]').click();
  await expect(move).toBeVisible();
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
  await expect(page.locator('#ciMove')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await expect(page.locator('.col-tile')).toHaveCount(1);
});
