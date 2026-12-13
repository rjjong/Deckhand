import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { revealDeckCardActions } from './helpers/deck-card.mjs';
import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { auditContrast } from './helpers/contrast.mjs';

test.beforeEach(async ({ page, baseURL }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/news') return route.fulfill({ json: { items: [] } });
    if (url.pathname.startsWith('/api/scryfall/'))
      return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    return url.origin === baseURL ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Decks', exact: true })
    .click();
  await page.evaluate(() => {
    state.guild = 'dimir';
    applyTheme();
    const cards = Array.from({ length: 30 }, (_, i) => ({
      id: 'workspace-' + i,
      name: `Archive ${String(i).padStart(2, '0')}`,
      layout: 'normal',
      type_line: ['Creature — Wizard', 'Instant', 'Artifact', 'Basic Land — Island'][i % 4],
      cmc: i % 4,
      colors: ['U'],
      color_identity: ['U'],
      mana_cost: '{U}',
      oracle_text: 'Draw a card.',
      set: 'tst',
      collector_number: String(i),
      legalities: { modern: 'legal', commander: 'legal' },
      image_uris: { normal: '/icon-192.png', small: '/icon-192.png' },
    }));
    cards.forEach((c, i) => {
      state.priceCache[c.name] = { v: 1 + (i % 3), t: Date.now() };
    });
    window.workspaceDeck = {
      id: 'workspace-deck',
      name: 'Archive of the Tides',
      format: 'modern',
      cards,
      maybeboard: [{ ...cards[0], name: 'Sideboard adept' }],
    };
    state.decksIndex = [workspaceDeck];
    state.activeDeckId = workspaceDeck.id;
    state.builderTab = 'list';
    state.sortMode = 'type-cmc-name';
    switchPage('decklist');
  });
});

async function openDeckSection(page, name) {
  if (await page.locator('.builder-tabs').count()) {
    await page.getByRole('tab', { name, exact: true }).click();
  } else if (name === 'Inspiration') {
    await page.locator('#menuBtn').click();
    await page.locator('#mInspiration').click();
    await expect(page.locator('.deck-inspiration')).toBeVisible();
  } else if (name === 'Stats') {
    await page.locator('#desktopDeckStats').scrollIntoViewIfNeeded();
  } else if (await page.locator('#desktopBackToDeck').count()) {
    await page.locator('#desktopBackToDeck').click();
  } else {
    await page.locator('.deck-list-tools').scrollIntoViewIfNeeded();
  }
}

async function expectDeckSummary(page, format, count) {
  await expect(page.locator('#deckTitleSubtitle')).toHaveCount(0);
  if (await page.locator('#deckFormatValue').count())
    await expect(page.locator('#deckFormatValue')).toHaveText(format);
  else await expect(page.locator('#deckBracket')).toHaveCount(1);
  await expect(page.locator('#deckCardCountValue')).toHaveText(new RegExp('^' + count + ' /'));
}

async function seedStatisticsDeck(page) {
  await page.evaluate(() => {
    const base = workspaceDeck.cards[0];
    const cards = [
      { name: 'Free relic', type_line: 'Artifact', cmc: 0, mana_cost: '{0}' },
      { name: 'Silent maze', type_line: 'Land', cmc: 0 },
      {
        name: 'Island',
        type_line: 'Basic Land — Island',
        cmc: 0,
        produced_mana: ['U'],
        color_identity: ['U'],
      },
      { name: 'Wastes', type_line: 'Basic Land', cmc: 0, produced_mana: ['C'] },
      {
        name: 'Blue insight',
        type_line: 'Instant',
        cmc: 2,
        mana_cost: '{1}{U}',
        colors: ['U'],
        color_identity: ['U'],
      },
      {
        name: 'Hybrid insight',
        type_line: 'Instant',
        cmc: 2,
        mana_cost: '{W/U}',
        colors: ['W', 'U'],
        color_identity: ['W', 'U'],
      },
      {
        name: 'Blue device',
        type_line: 'Artifact',
        cmc: 2,
        mana_cost: '{2}',
        color_identity: ['U'],
        oracle_text: '{U}: Draw a card.',
      },
      {
        name: 'Mana prism',
        type_line: 'Artifact',
        cmc: 2,
        mana_cost: '{2}',
        produced_mana: ['U'],
        color_identity: ['U'],
      },
      { name: 'Diamond sentinel', type_line: 'Creature', cmc: 6, mana_cost: '{5}{C}' },
      {
        name: 'Deep sea giant',
        type_line: 'Creature',
        cmc: 8,
        mana_cost: '{6}{U}{U}',
        colors: ['U'],
        color_identity: ['U'],
      },
      {
        name: 'Searching shore',
        type_line: 'Land',
        cmc: 0,
        oracle_text:
          'Search your library for a basic land card, put it onto the battlefield, then shuffle.',
      },
    ];
    workspaceDeck.cards = cards.map((card, i) => ({
      ...base,
      id: 'statistics-' + i,
      colors: [],
      color_identity: [],
      mana_cost: '',
      oracle_text: '',
      ...card,
    }));
    workspaceDeck.maybeboard = [];
    workspaceDeck.cards.forEach((card) => (state.priceCache[card.name] = { v: 1, t: Date.now() }));
    setDlView('grid');
    render();
  });
}

async function visibleMainCardNames(page) {
  return page
    .locator('#decklistBox .vg-card[data-loc="main"]')
    .evaluateAll((cards) =>
      cards.map((card) => workspaceDeck.cards[Number(card.dataset.idx)].name).sort(),
    );
}

test('deck filters combine proxies, collection ownership and finish', async ({ page }) => {
  await seedStatisticsDeck(page);
  await page.evaluate(() => {
    for (const card of workspaceDeck.cards) {
      card.proxy = ['Blue insight', 'Blue device'].includes(card.name);
      card._foilPick = card.name === 'Blue insight';
    }
    const owned = workspaceDeck.cards.find((card) => card.name === 'Blue device');
    state.collection.items = [{ ...slimForCollection(owned), qty: 1 }];
    render();
  });
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  async function choose(key, value) {
    await page.locator(`[data-cs="df-${key}"]`).click();
    await page.locator(`[data-csopt="df-${key}"][data-val="${value}"]`).click();
  }
  await choose('copyType', 'proxy');
  await choose('collection', 'missing');
  await choose('finish', 'foil');
  await page.locator('#dfGo').click();
  expect(await visibleMainCardNames(page)).toEqual(['Blue insight']);
  await page.getByRole('button', { name: 'Clear deck search' }).click();
  expect(await visibleMainCardNames(page)).toHaveLength(11);
});

test('statistics mana-curve bars open the deck list with editable advanced filters', async ({
  page,
}) => {
  await seedStatisticsDeck(page);
  await page.locator('#dockSearchInput').fill('An unrelated previous search');
  await openDeckSection(page, 'Stats');
  await expect(page.locator('#deckCombosPanel, #curveDetail, #msDetail')).toHaveCount(0);
  await page.locator('[data-cmc="6"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.deck-list-tools')).toBeInViewport();
  await expect(page.locator('#dockSearchInput')).toHaveValue('');
  expect(await visibleMainCardNames(page)).toEqual(['Deep sea giant', 'Diamond sentinel']);
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  await expect(page.locator('#dfMvVal')).toHaveValue('6');
  await expect(page.locator('[data-cs="dfMvOp"]')).toContainText('≥');
  await expect(page.locator('#dfCurveOnly')).toBeChecked();
  await page.locator('#dfMvVal').fill('2');
  await page.locator('[data-cs="dfMvOp"]').click();
  await page.locator('[data-csopt="dfMvOp"][data-val="="]').click();
  await page.locator('#dfGo').click();
  expect(await visibleMainCardNames(page)).toEqual([
    'Blue device',
    'Blue insight',
    'Hybrid insight',
    'Mana prism',
  ]);
  await openDeckSection(page, 'Stats');
  await page.locator('[data-cmc="0"]').click();
  expect(await visibleMainCardNames(page)).toEqual(['Free relic', 'Silent maze']);
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  await expect(page.locator('#dfMvVal')).toHaveValue('0');
  await expect(page.locator('[data-cs="dfMvOp"]')).toContainText('=');
  await page.locator('#dfCurveOnly').uncheck();
  await page.locator('#dfGo').click();
  expect(await visibleMainCardNames(page)).toEqual([
    'Free relic',
    'Island',
    'Searching shore',
    'Silent maze',
    'Wastes',
  ]);
  await page.getByRole('button', { name: 'Clear deck search' }).click();
  await expect(page.locator('#decklistBox .vg-card[data-loc="main"]')).toHaveCount(11);
});

test('statistics color symbols and production bars apply the matching advanced color filters', async ({
  page,
}) => {
  await seedStatisticsDeck(page);
  const selections = [
    ['msym', 'U', 'Mana symbols', 'Blue', ['Blue insight', 'Deep sea giant', 'Hybrid insight']],
    ['msym', 'GEN', 'Mana symbols', 'Generic', ['Blue device', 'Free relic', 'Mana prism']],
    ['msym', 'C', 'Mana symbols', 'Colorless', ['Diamond sentinel']],
    ['mprod', 'U', 'Mana production', 'Blue', ['Island', 'Mana prism', 'Searching shore']],
    ['mprod', 'GEN', 'Mana production', 'Colorless', ['Wastes']],
  ];
  for (const [attribute, color, mode, label, names] of selections) {
    await openDeckSection(page, 'Stats');
    await page.locator(`[data-${attribute}="${color}"]`).click();
    await expect(page.locator('.deck-list-tools')).toBeInViewport();
    expect(await visibleMainCardNames(page)).toEqual(names);
    await page.getByRole('button', { name: 'Filter deck cards' }).click();
    await expect(page.locator('[data-cs="dfColorMode"]')).toContainText(mode);
    await expect(page.getByRole('checkbox', { name: label, exact: true })).toBeChecked();
    await page.locator('#dfGo').click();
    expect(await visibleMainCardNames(page)).toEqual(names);
  }
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  await page.locator('[data-cs="dfColorMode"]').click();
  await page.locator('[data-csopt="dfColorMode"][data-val="identity"]').click();
  await page.getByRole('checkbox', { name: 'Colorless', exact: true }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('checkbox', { name: 'Blue', exact: true }).focus();
  await page.keyboard.press('Space');
  await page.locator('#dfGo').click();
  expect(await visibleMainCardNames(page)).toEqual([
    'Blue device',
    'Blue insight',
    'Deep sea giant',
    'Hybrid insight',
    'Island',
    'Mana prism',
  ]);
});

test('promoting a filtered card refreshes the commander and partner across deck views', async ({
  page,
}, info) => {
  for (const mode of ['grid', 'stack', 'text']) {
    const from = mode === 'text' ? 'maybe' : 'main';
    await page.evaluate(
      ({ mode, from }) => {
        const base = workspaceDeck.cards[0];
        const target = {
          ...base,
          id: 'new-captain',
          name: 'Captain of the Tides',
          type_line: 'Legendary Creature — Wizard',
          oracle_text: mode === 'text' ? 'Draw a card.' : 'Partner',
        };
        const previous = {
          ...base,
          id: 'previous-captain',
          name: 'Previous captain',
          type_line: 'Legendary Creature — Wizard',
          oracle_text: 'Partner',
        };
        const partner = {
          ...base,
          id: 'existing-partner',
          name: 'Existing partner',
          type_line: 'Legendary Creature — Wizard',
          oracle_text: 'Partner',
        };
        const other = { ...base, id: 'untouched-card', name: 'Unchanged scholar' };
        workspaceDeck.format = 'commander';
        workspaceDeck.admiral = mode === 'grid' ? null : previous;
        workspaceDeck.partner = mode === 'grid' ? null : partner;
        workspaceDeck.cards = from === 'main' ? [other, target] : [other];
        workspaceDeck.maybeboard = from === 'maybe' ? [other, target] : [];
        state.builderTab = 'list';
        state.dlSearchQ = 'Captain of';
        state.dlSearchOpen = true;
        state.dlFilterOn = false;
        state.dlFilter = { ci: [] };
        setDlView(mode);
        render();
      },
      { mode, from },
    );
    const card = page.locator(`#decklistBox .vg-card[data-loc="${from}"][data-idx="1"]`);
    await card.locator(mode === 'text' ? '.vg-hit' : 'img').click();
    const options = page.locator('#deckCardOptions');
    const makeCommander = page.locator('#csMakeCommander');
    if (await options.count()) {
      await expect(makeCommander).toBeHidden();
      await revealDeckCardActions(page);
      await expect(makeCommander.locator('..')).toHaveAttribute('id', 'deckCardMenu');
      const printingIcon = await page.locator('#csChangePrinting .ib svg').boundingBox();
      const commanderIcon = await makeCommander.locator('.ib svg').boundingBox();
      expect(commanderIcon.x).toBeCloseTo(printingIcon.x, 0);
      expect(commanderIcon.width).toBeCloseTo(printingIcon.width, 0);
    }
    await makeCommander.click();
    await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
    await expect(
      page.locator('.deck-overview-leaders img[alt="Captain of the Tides"]'),
    ).toBeVisible();
    await expect(page.locator('.deck-overview-leaders img')).toHaveCount(mode === 'stack' ? 2 : 1);
    await expect(page.locator('#dockSearchInput')).toHaveValue('Captain of');
    expect(
      await page.evaluate(() => ({
        commander: workspaceDeck.admiral.name,
        partner: workspaceDeck.partner?.name || null,
        main: workspaceDeck.cards.map((card) => card.name),
        maybe: workspaceDeck.maybeboard.map((card) => card.name),
      })),
    ).toEqual({
      commander: 'Captain of the Tides',
      partner: mode === 'stack' ? 'Existing partner' : null,
      main:
        mode === 'grid'
          ? ['Unchanged scholar']
          : mode === 'stack'
            ? ['Unchanged scholar', 'Previous captain']
            : ['Unchanged scholar', 'Previous captain', 'Existing partner'],
      maybe: mode === 'text' ? ['Unchanged scholar'] : [],
    });
    await page.locator('.deck-overview-leaders img[alt="Captain of the Tides"]').click();
    await expect(page.locator('#csSwitchCommander')).toHaveCount(0);
    await expect(page.locator('#csRemove')).toBeEnabled();
    await expect(page.locator('#csMakeCommander')).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  }
});

test('the themed game log retains form choices through dropdown changes and saves the result', async ({
  page,
}) => {
  await page.locator('#menuBtn').click();
  await page.locator('#deckLog').click();
  await page.locator('#logGameBtn').click();
  const dialog = page.getByRole('dialog', { name: 'Log a game', exact: true });
  await expect(dialog.getByRole('button', { name: 'Close game log' })).toBeFocused();
  await expect(dialog.locator('[data-lseg="pod"]')).toHaveCount(0);
  await dialog.getByLabel('Opponent', { exact: true }).fill('Tempo');
  await dialog.getByLabel('Turns', { exact: true }).fill('8');
  await dialog.getByLabel('Dead turns', { exact: true }).fill('1');
  await dialog.getByLabel('Notes', { exact: true }).fill('Keep more interaction.');
  await dialog
    .locator('[data-lseg="res"]')
    .getByRole('button', { name: 'Lost', exact: true })
    .click();
  await dialog
    .locator('[data-lseg="play"]')
    .getByRole('button', { name: 'On the draw', exact: true })
    .click();
  await dialog.locator('[data-lseg="mull"] [data-v="1"]').click();
  await dialog
    .locator('[data-lseg="mana"]')
    .getByRole('button', { name: 'Flooded', exact: true })
    .click();
  await dialog.locator('[data-cs="lgBy"]').click();
  await expect(dialog.locator('[data-csopt="lgBy"][data-val="Commander damage"]')).toHaveCount(0);
  await dialog.locator('[data-csopt="lgBy"][data-val="Other"]').click();
  await dialog.getByLabel('Details', { exact: true }).fill('Alternate win condition');
  for (const [id, name] of [
    ['lgMvp', 'Archive 01'],
    ['lgWeak', 'Archive 00'],
  ]) {
    await dialog.locator(`[data-cs="${id}"]`).click();
    await dialog.locator('.cselect-search input').fill(name);
    await dialog.locator(`[data-csopt="${id}"][data-val="${name}"]`).click();
    await expect(dialog.locator(`[data-cs="${id}"]`)).toContainText(name);
  }
  await expect(dialog.getByLabel('Turns', { exact: true })).toHaveValue('8');
  await expect(dialog.getByLabel('Notes', { exact: true })).toHaveValue('Keep more interaction.');
  await expect(dialog.getByRole('button', { name: 'Save game', exact: true })).toBeInViewport();
  await dialog.getByRole('button', { name: 'Save game', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#logGameBtn')).toBeFocused();
  expect(await page.evaluate(() => workspaceDeck.playLog[0])).toMatchObject({
    res: 'L',
    by: 'Alternate win condition',
    pod: 2,
    opp: 'Tempo',
    play: 'draw',
    turns: 8,
    mull: 1,
    mana: 'flood',
    dead: 1,
    mvp: 'Archive 01',
    weak: 'Archive 00',
    note: 'Keep more interaction.',
  });
  await expect(page.locator('.glog-list')).toContainText('Keep more interaction.');
});

test('the game log fits a small phone, keeps its actions visible and cancels without saving', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.evaluate(() => {
    workspaceDeck.format = 'commander';
    render();
  });
  await page.locator('#menuBtn').click();
  await page.locator('#deckLog').click();
  await page.locator('#logGameBtn').click();
  const dialog = page.getByRole('dialog', { name: 'Log a game', exact: true });
  const frame = await dialog.boundingBox();
  expect(frame.x).toBeGreaterThanOrEqual(16);
  expect(frame.y).toBeGreaterThanOrEqual(16);
  expect(frame.x + frame.width).toBeLessThanOrEqual(304);
  expect(frame.y + frame.height).toBeLessThanOrEqual(464);
  await expect(dialog.locator('#lgOpp')).toHaveCount(0);
  await dialog.locator('[data-lseg="pod"] [data-v="5"]').click();
  await expect(dialog.locator('[data-lseg="pod"] [data-v="5"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dialog.locator('[data-cs="lgBy"]').click();
  await expect(dialog.locator('[data-csopt="lgBy"][data-val="Commander damage"]')).toBeVisible();
  await page.goBack();
  await expect(dialog.locator('.cselect-panel')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  const header = await dialog.locator('.transfer-heading').boundingBox();
  const footer = await dialog.locator('.game-log-actions').boundingBox();
  const body = dialog.locator('.glog-form');
  expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await body.evaluate((el) => (el.scrollTop = el.scrollHeight));
  expect(await body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await dialog.locator('.transfer-heading').boundingBox()).toEqual(header);
  expect(await dialog.locator('.game-log-actions').boundingBox()).toEqual(footer);
  await dialog.getByLabel('Notes', { exact: true }).fill('Discard this note.');
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/game-log-small-${info.project.name}.png` });
  await dialog.getByRole('button', { name: 'Close game log' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Save game', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#logGameBtn')).toBeFocused();
  expect(await page.evaluate(() => workspaceDeck.playLog || [])).toEqual([]);
  expect(await page.evaluate(() => state._localCsClose)).toBeNull();
});

test('deck overview and card controls fit phones while the header and search stay pinned', async ({
  page,
}, info) => {
  await expect(page.locator('#brandTitle')).toHaveText('Archive of the Tides');
  await expect(page.locator('.b-tab.active, .deck-view-segments [aria-pressed=true]')).not.toHaveCSS(
    '-webkit-text-fill-color',
    'rgba(0, 0, 0, 0)',
  );
  await expect(
    page.locator('.app-header #capDeckCount, .app-header #capNoteBtn, .app-header #renameDeckBtn'),
  ).toHaveCount(0);
  await expect(page.locator('#deckCardCountValue')).toHaveText('30 / 60');
  await expect(page.locator('#deckCountHint')).toHaveText('1 in sideboard');
  await expect(page.locator('#deckPriceValue')).toHaveText('€60.00');
  await expect(page.locator('.deck-list-tools #capDeckCount')).toHaveCount(1);
  await expect(page.locator('.deck-list-tools [aria-label="Estimated deck value"]')).toHaveCount(1);
  await expectDeckSummary(page, 'Modern', 30);
  await expect(page.locator('.deck-overview, #deckCommandZone:visible')).toHaveCount(0);
  await expect(page.locator('.deck-overview #deckReview')).toHaveCount(0);
  await expect(page.locator('.deck-list-tools #deckIssueText')).toHaveCount(0);
  await expect(page.locator('.deck-overview #dlBracket')).toHaveCount(0);
  await expect(
    page.locator('.deck-overview #bridgeLogGame, .deck-game-summary, .dl-winrate'),
  ).toHaveCount(0);
  const original = page.viewportSize();
  for (const size of [original, { width: 320, height: 480 }]) {
    await page.setViewportSize(size);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const header = await page.locator('.app-header').boundingBox();
    await expect(page.locator('#deckTitleSubtitle')).toHaveCount(0);
    if (size.width < 1000) await expect(page.locator('#deckCardsHeading')).toHaveCount(0);
    const controls = page.locator(size.width < 1000 ? '.deck-controls' : '.app-header');
    const before = await controls.boundingBox();
    const body = page.locator('.deck-workspace > .page-content');
    const viewport = await body.boundingBox();
    const nav = await page.locator('.app > .app-navigation').boundingBox();
    expect(header.height).toBe(64);
    expect(before.y).toBeCloseTo(size.width < 1000 ? 64 : 0, 0);
    expect(viewport.y).toBeCloseTo(0, 0);
    expect(await body.evaluate(el => parseFloat(getComputedStyle(el).paddingTop))).toBeGreaterThanOrEqual(before.y + before.height - 1);
    expect(viewport.y + viewport.height).toBeCloseTo(nav.width < size.width ? size.height : nav.y, 0);
    expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.locator('.deck-list-tools').scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: 'Sort deck cards' })).toBeInViewport();
    expect(
      await page.locator('.deck-list-tools').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await body.evaluate((el) => (el.scrollTop = el.scrollHeight));
    expect(await page.locator('.app-header').boundingBox()).toEqual(header);
    expect(await controls.boundingBox()).toEqual(before);
    const add = page.getByRole('button', { name: 'Add cards to this deck', exact: true });
    const bounds = await add.boundingBox();
    expect(bounds.height).toBe(54);
    expect(bounds.y + bounds.height).toBeCloseTo(nav.width < size.width ? size.height - 22 : nav.y - 12, 0);
  }
  await page.setViewportSize(original);
  await page.locator('.deck-workspace > .page-content').evaluate((el) => (el.scrollTop = 0));
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/deck-workspace-${info.project.name}.png` });
  await page.locator('#capDeckCount').click();
  await expect(page.locator('#capDeckCount')).not.toHaveAttribute('aria-expanded', /./);
  await expect(page.locator('#legalityBox, #legalityWrap')).toHaveCount(0);
});

test('deck search, display modes, sorting and selection retain card indexes and update counts', async ({
  page,
}, info) => {
  const input = page.getByRole('searchbox', { name: 'Search this deck' });
  await input.fill('Archive 12');
  await expect(input).toBeFocused();
  await expect(page.locator('#decklistBox .vg-card[data-loc="main"]')).toHaveCount(1);
  await expect(page.locator('#decklistBox .vg-card[data-loc="main"]')).toHaveAttribute(
    'data-idx',
    '12',
  );
  await expect(page.locator('#deckCardCountValue')).toHaveText('30 / 60');
  await page.getByRole('button', { name: 'Clear deck search', exact: true }).click();
  await expect(input).toHaveValue('');
  for (const [name, mode] of [
    ['List', 'text'],
    ['Stacks', 'stack'],
    ['Tiles', 'grid'],
  ]) {
    if (info.project.name === 'desktop') {
      const button = page.locator(`[data-dlview="${mode}"]`);
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
    } else {
      await page.locator('.deck-view-picker summary').click();
      await page.getByRole('menuitemradio', { name, exact: true }).click();
      await expect(page.locator(`[data-dlview="${mode}"]`)).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('.deck-view-picker')).not.toHaveAttribute('open', '');
    }
    expect(await page.evaluate(() => dlView())).toBe(mode);
    if (mode === 'text') {
      await expect(page.locator('#decklistBox .vg-row').first()).toBeVisible();
      await mkdir('var/previews', { recursive: true });
      await page.screenshot({ path: `var/previews/deck-list-rows-${info.project.name}.png` });
    }
    if (mode === 'stack')
      await expect(page.locator('#decklistBox .vg-stack').first()).toBeVisible();
  }
  if (info.project.name === 'desktop') {
    await page.locator('#deckGroupBtn').click();
    await page.locator('#tileMenuPop button').filter({ hasText: 'None' }).click();
    await expect(page.locator('[data-cat="AllCards"]')).toBeVisible();
  } else {
    const viewPicker = page.locator('.deck-view-picker');
    await viewPicker.locator('summary').focus();
    await page.keyboard.press('ArrowDown');
    await expect(viewPicker.getByRole('menuitemradio', { name: 'Tiles', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(viewPicker.getByRole('menuitemradio', { name: 'List', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(viewPicker).not.toHaveAttribute('open', '');
    await expect(viewPicker.locator('summary')).toBeFocused();
    await page.getByRole('button', { name: 'Sort deck cards' }).click();
    await expect(page.locator('#tileMenuPop')).toBeVisible();
    await expect(page.locator('#modalRoot, #scryTagsSw')).toHaveCount(0);
    await page.locator('#tileMenuPop').getByRole('button', { name: 'Name only', exact: false }).click();
    expect(await page.evaluate(() => state.sortMode)).toBe('name');
  }
  const fab = page.locator('#dockAddCards');
  const selection = page.getByRole('dialog', { name: 'Selected deck card actions' });
  const tile = (loc, index) =>
    page.locator(`#decklistBox .vg-card[data-loc="${loc}"][data-idx="${index}"] img`);
  await tile('main', 12).click({ delay: 550 });
  await expect(fab).toHaveAccessibleName('1 selected card');
  await expect(fab).toHaveText('1');
  await expect(input).toBeVisible();
  await fab.click();
  await expect(selection).toBeVisible();
  await expect(selection.getByRole('button', { name: 'Search cards' })).toHaveCount(0);
  await selection.getByRole('button', { name: 'Move to Sideboard', exact: true }).click();
  await expect(page.locator('#deckCardCountValue')).toHaveText('29 / 60');
  await expectDeckSummary(page, 'Modern', 29);
  await expect(page.locator('#deckCountHint')).toHaveText('2 in sideboard');
  expect(await page.evaluate(() => workspaceDeck.sideboard.at(-1).name)).toBe('Archive 12');

  await tile('main', 0).click({ delay: 550 });
  await tile('main', 1).click();
  await expect(fab).toHaveAccessibleName('2 selected cards');
  await fab.click();
  await selection.getByRole('button', { name: 'Remove cards' }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Remove cards' });
  await expect(confirmation).toContainText('Remove 2 cards from the deck?');
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await expect(fab).toHaveText('2');
  await fab.click();
  await selection.getByRole('button', { name: 'Deselect all' }).click();
  await expect(fab).toHaveAccessibleName('Add cards to this deck');
  await expect(page.locator('#decklistBox .dl-msel')).toHaveCount(0);
  await expect(input).toBeVisible();
});

test('holding a category selects grouped copies and can make them all proxies', async ({ page }) => {
  await page.evaluate(() => {
    const first = workspaceDeck.cards[0];
    const duplicate = playingDeckCopy(first, false);
    first.proxy = false;
    workspaceDeck.cards.push(duplicate);
    ensurePlayingOwnership(workspaceDeck, [first, duplicate]);
    render();
  });
  const heading = page.locator('.cat-head[data-cat="Creatures"]');
  const cards = heading.locator('..').locator('.vg-card');
  await heading.click({ delay: 550 });
  const fab = page.locator('#dockAddCards');
  await expect(fab).toHaveAccessibleName('9 selected cards');
  await expect(cards.first()).toHaveClass(/dl-msel/);
  await expect(heading).not.toHaveClass(/collapsed/);
  await fab.click();
  const menu = page.getByRole('dialog', { name: 'Selected deck card actions' });
  await menu.getByRole('button', { name: 'Make proxies', exact: true }).click();
  await expect(fab).toHaveAccessibleName('Add cards to this deck');
  expect(await page.evaluate(() => {
    const copies = workspaceDeck.cards.filter(card => card.name === 'Archive 00');
    const quantity = state.collection.items.filter(item => item.name === 'Archive 00').reduce((sum, item) => sum + item.qty, 0);
    return { proxy: copies.map(card => card.proxy), quantity };
  })).toEqual({ proxy: [true, true], quantity: 2 });
});

test('commander selections use the requested action order and remove only selected cards', async ({ page }) => {
  await page.evaluate(() => {
    workspaceDeck.format = 'commander';
    workspaceDeck.admiral = { ...workspaceDeck.cards[0], name: 'Captain', oracle_text: '', type_line: 'Legendary Creature' };
    render();
  });
  const fab = page.locator('#dockAddCards');
  const add = page.getByRole('dialog', { name: 'Add options' });
  await fab.click();
  await expect(add.getByRole('button', { name: 'Add companion' })).toBeVisible();
  await expect(add.getByRole('button', { name: 'Add partner commander' })).toHaveCount(0);
  await add.getByRole('button', { name: 'Close add menu' }).click();
  await page.evaluate(() => {
    const captain = workspaceDeck.admiral;
    captain.keywords = ['Partner'];
    captain.proxy = false;
    workspaceDeck.partner = { ...captain, name: 'Partner of Captain' };
    ensurePlayingOwnership(workspaceDeck, deckLeaders(workspaceDeck));
    refreshDecklistBox(workspaceDeck);
  });
  const captain = page.locator('#deckCommandZone .vg-card[data-loc="admiral"]');
  const partner = page.locator('#deckCommandZone .vg-card[data-loc="partner"]');
  await captain.locator('img').click({ delay: 550 });
  await partner.locator('img').click();
  await expect(fab).toHaveAccessibleName('2 selected cards');
  await expect(captain).toHaveClass(/dl-msel/);
  await expect(partner).toHaveClass(/dl-msel/);
  await fab.click();
  const selection = page.getByRole('dialog', { name: 'Selected deck card actions' });
  await expect(selection.locator('.fab-action')).toHaveText([
    'Deselect all', 'Make proxies', 'Move to Maybeboard', 'Remove cards',
  ]);
  await selection.getByRole('button', { name: 'Remove cards' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Remove cards' });
  await expect(confirm).toContainText('Remove 2 cards');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await partner.locator('img').click();
  await expect(fab).toHaveAccessibleName('1 selected card');
  await fab.click();
  await selection.getByRole('button', { name: 'Remove cards' }).click();
  await expect(confirm).toContainText('The partner will leave the command zone');
  await confirm.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(captain).toHaveCount(0);
  await expect(partner).toHaveCount(0);
  expect(await page.evaluate(() => ({
    remaining: workspaceDeck.cards.filter(card => ['Captain', 'Partner of Captain'].includes(card.name)).map(card => card.name),
    owned: state.collection.items.some(item => item.name === 'Captain'),
  }))).toEqual({ remaining: ['Partner of Captain'], owned: true });
});

test('the In deck counter removes commanders and partners without removing owned copies', async ({ page }) => {
  await page.evaluate(() => {
    const base = workspaceDeck.cards[0];
    workspaceDeck.format = 'commander';
    workspaceDeck.admiral = {
      ...base, name: 'Captain', type_line: 'Legendary Creature', keywords: ['Partner'], proxy: false,
    };
    workspaceDeck.partner = { ...workspaceDeck.admiral, name: 'Navigator' };
    ensurePlayingOwnership(workspaceDeck, deckLeaders(workspaceDeck));
    render();
  });
  const zone = page.locator('#deckCommandZone');
  const sheet = page.locator('#cardSheetOverlay');
  await zone.getByRole('img', { name: 'Navigator' }).click();
  await expect(sheet.getByText(/Switch second|Step down/)).toHaveCount(0);
  await expect(sheet.locator('[data-deck-count]')).toHaveText('1');
  await expect(sheet.getByRole('button', { name: 'Add one to deck' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'Remove one from deck' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(zone.getByRole('img', { name: 'Navigator' })).toHaveCount(0);
  await expect(zone.getByRole('img', { name: 'Captain' })).toBeVisible();
  await expectDeckSummary(page, 'Commander', 31);
  await zone.getByRole('img', { name: 'Captain' }).click();
  await sheet.getByRole('button', { name: 'Remove one from deck' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(zone.locator('img')).toHaveCount(0);
  await expectDeckSummary(page, 'Commander', 30);
  expect(await page.evaluate(() => ({
    main: workspaceDeck.cards.length,
    leaders: deckLeaders(workspaceDeck).length,
    owned: state.collection.items.filter(({ name }) => ['Captain', 'Navigator'].includes(name)).length,
  }))).toEqual({ main: 30, leaders: 0, owned: 2 });
});

test('deck actions group tools, rename persists, and Back closes the full-screen menu', async ({
  page,
}, info) => {
  const actions = page.getByRole('button', { name: 'Deck actions', exact: true });
  await actions.click();
  const menu = page.getByRole('dialog', { name: 'Deck actions', exact: true });
  await expect(menu.locator('.deck-menu-group > h2')).toHaveText([
    ...(info.project.name === 'desktop' ? ['Deck building'] : []),
    'History & notes',
    'Share & export',
    'Deck settings',
  ]);
  await expect(menu.getByRole('button', { name: /Rename deck/ })).toBeVisible();
  await expect(menu.locator('#deckBulkEdit, [data-deck-type]')).toHaveCount(0);
  await expect(menu.getByRole('button', { name: /Jump to section/ })).toHaveCount(0);
  await expect(menu.locator('.deck-menu-heading #renameDeckBtn')).toHaveCount(1);
  await page.setViewportSize({ width: 320, height: 480 });
  const deckTitle = await menu.locator('.deck-menu-heading h1').boundingBox();
  const rename = await menu.locator('#renameDeckBtn').boundingBox();
  expect(rename.x).toBeGreaterThanOrEqual(deckTitle.x + deckTitle.width);
  const header = await menu.locator('.app-titlebar').boundingBox();
  const nav = await menu.locator('.app-navigation').boundingBox();
  const body = menu.locator('.deck-actions-body');
  const bounds = await body.boundingBox();
  expect(bounds.y).toBeCloseTo(header.y, 0);
  expect(bounds.y + bounds.height).toBeCloseTo(nav.y, 0);
  expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await body.evaluate((el) => (el.scrollTop = el.scrollHeight));
  expect(await menu.locator('.app-titlebar').boundingBox()).toEqual(header);
  await expect(menu.locator('#mDelete')).toBeInViewport();
  await page.goBack();
  await expect(menu).toHaveCount(0);
  await expect(actions).toHaveAttribute('aria-expanded', 'false');
  await actions.click();
  await menu.locator('#renameDeckBtn').click();
  await page.locator('#iapInput').fill('Tides, Reimagined');
  await page.locator('#iapOk').click();
  await expect(page.locator('#brandTitle')).toHaveText('Tides, Reimagined');
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const key = LS_PREFIX + 'deck:workspace-deck';
        const all = await deckDbAll();
        return JSON.parse(all?.[key] || localStorage.getItem(key) || '{}').name;
      }),
    )
    .toBe('Tides, Reimagined');
  await actions.click();
  await menu.locator('.deck-actions-body').evaluate((el) => (el.scrollTop = 0));
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/deck-actions-${info.project.name}.png` });
  await menu.getByRole('button', { name: 'Back to deck', exact: true }).click();
  await expect(menu).toHaveCount(0);
});

test('deck value refreshes in place and Add cards pins Search to the active deck', async ({
  page,
}) => {
  const header = await page.locator('.app-header').boundingBox();
  await page.evaluate(() => {
    state.priceCache[workspaceDeck.cards[0].name].v = 9;
    refreshCapPrice();
  });
  await expect(page.locator('#deckPriceValue')).toHaveText('€68.00');
  expect(await page.locator('.app-header').boundingBox()).toEqual(header);
  const value = page.locator('.deck-list-tools [aria-label="Estimated deck value"]');
  await value.click();
  await expect(page).toHaveURL(/#decklist$/);
  await expect(page.locator('#deckPriceOverlay, #budgetOverlay, .deck-list-tools #capNoteBtn')).toHaveCount(0);
  expect(await value.evaluate((el) => el.tagName === 'SPAN' && el.tabIndex === -1)).toBe(true);
  await page.getByRole('button', { name: 'Add cards to this deck', exact: true }).click();
  await page.locator('#deckAddSearch').click();
  await expect(page.locator('#brandTitle')).toHaveText('SEARCH');
  expect(await page.evaluate(() => state.searchPinnedDeckId)).toBe('workspace-deck');
});

async function expectDeckEditorToCoverControls(page) {
  if(await page.evaluate(()=>cardPanelEnabled() && state.dlPanel==='dsearch')){
    await expect(page.locator('#dlPanelBox')).toHaveClass(/desktop-tool-panel/);
    await expect(page.locator('.app-header #deckMeterRow')).toBeVisible();
    await expect(page.locator('#dockAddCards')).toBeVisible();
    await expect(page.locator('.app > .app-navigation')).not.toHaveAttribute('inert','');
    return;
  }
  await expect(page.locator('.deck-controls')).toBeHidden();
  await expect(page.locator('#dockAddCards')).toBeHidden();
  const covered = await page
    .locator(
      '.app > .app-header, .app > .app-navigation, .deck-controls, #dockSearchInput, #dockAddCards',
    )
    .evaluateAll((controls) =>
      controls.map((control) => {
        const box = control.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return {
          control: control.id || control.className,
          covered: !!hit?.closest('.deck-editor-screen'),
        };
      }),
    );
  expect(
    covered.every((control) => control.covered),
    JSON.stringify(covered),
  ).toBe(true);
  await page.locator('.deck-editor-screen .dl-panel-x').focus();
  await page.locator('#dockSearchInput').evaluate((input) => input.focus());
  await expect(page.locator('.deck-editor-screen .dl-panel-x')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => !!document.activeElement.closest('.deck-editor-screen'))).toBe(
    true,
  );
}

test('deck filters cover pinned controls and closing restores the editor', async ({ page }) => {
  await page.locator('#dockSearchInput').fill('Archive');
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  await expectDeckEditorToCoverControls(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Deck filters', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filter deck cards' })).toBeFocused();
  await expect(page.locator('#dockFilterChev svg')).toHaveCount(1);
  await expect(page.locator('#dockSearchInput')).toHaveValue('Archive');
  await openDeckSection(page, 'Stats');
  await expect(page.locator('.deck-stats-layout')).toBeVisible();
  await page.getByRole('button', { name: 'Add cards to this deck', exact: true }).click();
  await page.locator('#deckAddSearch').click();
  await expect(page.locator('#brandTitle')).toHaveText('SEARCH');
});

test('deck filters use a full-screen tool and card type links return to the card list', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 320, height: 480 });
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  const filters = page.getByRole('dialog', { name: 'Deck filters', exact: true });
  await expect(filters).toBeVisible();
  expect(await filters.boundingBox()).toEqual({ x: 0, y: 0, width: 320, height: 480 });
  await expectDeckEditorToCoverControls(page);
  const title = await filters.locator('.app-titlebar').boundingBox();
  await filters.locator('#dfType').fill('Instant');
  await filters.locator('.deck-editor-body').evaluate((el) => (el.scrollTop = el.scrollHeight));
  expect(await filters.locator('.app-titlebar').boundingBox()).toEqual(title);
  await expect(filters.locator('#dfGo')).toBeInViewport();
  await filters.locator('#dfGo').click();
  await expect(filters).toHaveCount(0);
  await expect(page.locator('#decklistBox .vg-card[data-loc="main"]')).toHaveCount(8);
  await page.getByRole('button', { name: 'Clear deck search' }).click();
  await expect(page.locator('.deck-controls')).toBeVisible();
  await expect(page.locator('#dockSearchInput')).toBeVisible();
  await expect(page.locator('#dockAddCards')).toBeVisible();
  expect(await page.evaluate(() => workspaceDeck.cards.length)).toBe(30);
  await openDeckSection(page, 'Stats');
  await page.locator('.deck-card-types [data-deck-type="Artifacts"]').click();
  await expect(page.locator('.cat-head[data-cat="Artifacts"]')).toBeInViewport();
  await page.evaluate(() => {
    workspaceDeck.format = 'commander';
    workspaceDeck.admiral = {
      ...workspaceDeck.cards[0],
      name: 'Archivist of the Tides',
      type_line: 'Legendary Creature — Wizard',
      keywords: ['Partner'],
    };
    state.priceCache[workspaceDeck.admiral.name] = { v: 5, t: Date.now() };
    render();
  });
  await expect(page.locator('#deckCardCountValue')).toHaveText('31 / 100');
  await expect(page.locator('#deckCountHint')).toHaveText('Including commander');
  await expectDeckSummary(page, 'Commander', 31);
  await expect(page.locator('#deckCommandZone').getByRole('heading', { name: 'Commander' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Deck color identity' }).locator('svg')).toHaveCount(1);
  await expect(page.locator('#deckCommandAdd')).toHaveCount(0);
  await page.locator('#dockAddCards').click();
  const add = page.getByRole('dialog', { name: 'Add options' });
  await expect(add.getByRole('button', { name: 'Add companion' })).toBeVisible();
  await expect(add.getByRole('button', { name: 'Add partner commander' })).toBeVisible();
  await add.getByRole('button', { name: 'Close add menu' }).click();
  await expect(page.locator('#deckActionsWarning')).toBeVisible();
  await page.evaluate(() => {
    workspaceDeck.admiral.oracle_text = 'Partner';
    workspaceDeck.partner = {
      ...workspaceDeck.admiral,
      id: 'workspace-partner',
      name: 'Partner of the Tides',
    };
    render();
  });
  await expect(page.locator('.deck-overview-leaders .vg-card')).toHaveCount(2);
  await expect(page.locator('#deckCardCountValue')).toHaveText('32 / 100');
  const command = await page.locator('#deckCommandZone').boundingBox();
  const list = await page.locator('#decklistBox').boundingBox();
  expect(command.y + command.height).toBeLessThan(list.y);
  await expectDeckSummary(page, 'Commander', 32);
  await page.locator('.deck-workspace > .page-content').evaluate((el) => (el.scrollTop = 0));
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/deck-commander-${info.project.name}.png` });
  expect(errors).toEqual([]);
});

test('Deck Log buttons stay readable in every color scheme', async ({ page }, info) => {
  test.setTimeout(120000);
  await page.addStyleTag({
    content: '*, *::before, *::after { animation: none !important; transition: none !important; }',
  });
  const guilds = await page.evaluate(() => GUILDS.map((guild) => guild.k));
  const summary = [];
  for (const theme of ['dark', 'light'])
    for (const guild of guilds) {
      await page.evaluate(
        ({ guild, theme }) => {
          state.guild = guild;
          state.theme = theme;
          dismissAllOverlays();
          state.builderTab = 'list';
          state._glogOpen = true;
          state._muOpen = 'log-palette-matchup';
          workspaceDeck.description = 'Deck log readability fixture.';
          workspaceDeck.primer = 'Draw cards and test opening hands.';
          workspaceDeck.playLog = [{ t: Date.now(), res: 'W', opp: 'Test opponent', turns: 8 }];
          workspaceDeck.matchups = [
            {
              id: 'log-palette-matchup',
              opp: 'Test opponent',
              theirs: 'Apply pressure.',
              ours: 'Draw cards.',
              in: [],
              out: [],
            },
          ];
          applyTheme();
          render();
          openDeckLog(workspaceDeck);
        },
        { guild, theme },
      );
      await page.locator('#htNew').click();
      await expect(page.locator('#htMull')).toBeEnabled();
      await expect(page.locator('#htDraw')).toBeEnabled();
      const buttons = page.locator('#deckLogBody button');
      const samples = [];
      for (let index = 0; index < (await buttons.count()); index++) {
        const button = buttons.nth(index);
        if (!(await button.isVisible())) continue;
        await button.scrollIntoViewIfNeeded();
        const ink = await auditContrast(page, '#deckLogBody button >> nth=' + index);
        expect(ink.length, await button.textContent()).toBeGreaterThan(0);
        samples.push(...ink);
      }
      samples.push(...(await auditContrast(page, '#deckLogClose')));
      for (const sample of samples)
        expect(sample.ratio, `${guild} ${theme} ${JSON.stringify(sample)}`).toBeGreaterThanOrEqual(
          sample.minimum,
        );
      summary.push({
        guild,
        theme,
        samples: samples.length,
        minimum: Math.min(...samples.map((sample) => sample.ratio)),
      });
    }
  await info.attach('Deck Log contrast by color scheme', {
    body: JSON.stringify(summary, null, 2),
    contentType: 'application/json',
  });
});

test('deck overview, controls, cards and action menus stay readable in all color schemes', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.addStyleTag({
    content: '*, *::before, *::after { animation: none !important; transition: none !important; }',
  });
  const guilds = [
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
  ];
  for (const theme of ['dark', 'light'])
    for (const guild of guilds) {
      await page.evaluate(
        ({ guild, theme }) => {
          state.guild = guild;
          state.theme = theme;
          applyTheme();
          render();
        },
        { guild, theme },
      );
      const desktop = await page.evaluate(() => cardPanelEnabled());
      for (const selector of [desktop ? '#deckMeterRow' : '.deck-controls', '.deck-list-tools']) {
        const samples = await auditContrast(page, selector);
        expect(samples.length).toBeGreaterThan(0);
        for (const sample of samples)
          expect(
            sample.ratio,
            `${guild} ${theme} ${JSON.stringify(sample)}`,
          ).toBeGreaterThanOrEqual(sample.minimum);
      }
      if (desktop) await page.locator('[data-dlview="text"]').click();
      else {
        await page.locator('.deck-view-picker summary').click();
        const menu = await auditContrast(page, '.deck-view-menu');
        for (const sample of menu)
          expect(sample.ratio, `${guild} ${theme} view menu`).toBeGreaterThanOrEqual(sample.minimum);
        await page.getByRole('menuitemradio', { name: 'List', exact: true }).click();
      }
      await page.locator('#decklistBox .cat-group').first().scrollIntoViewIfNeeded();
      for (const selector of ['.deck-list-tools', '#decklistBox']) {
        const samples = await auditContrast(page, selector);
        for (const sample of samples)
          expect(
            sample.ratio,
            `${guild} ${theme} ${JSON.stringify(sample)}`,
          ).toBeGreaterThanOrEqual(sample.minimum);
      }
      await page.getByRole('button', { name: 'Deck actions', exact: true }).click();
      // Measure the desktop panel after layout has moved it into place.
      if (await page.evaluate(() => cardPanelEnabled()))
        await expect(page.locator('#menuPop')).toHaveClass(/desktop-tool-panel/);
      const samples = await auditContrast(page, '#menuPop');
      expect(samples.length).toBeGreaterThan(0);
      for (const sample of samples)
        expect(sample.ratio, `${guild} ${theme} ${JSON.stringify(sample)}`).toBeGreaterThanOrEqual(
          sample.minimum,
        );
      await page.locator('#deckActionsClose').click();
      await page.locator('.deck-workspace > .page-content').evaluate((el) => (el.scrollTop = 0));
      await page.getByRole('button', { name: 'Filter deck cards' }).click();
      if (await page.evaluate(() => cardPanelEnabled()))
        await expect(page.locator('#dlPanelBox')).toHaveClass(/desktop-tool-panel/);
      const fields = await auditContrast(page, '.deck-editor-screen');
      expect(fields.length).toBeGreaterThan(0);
      for (const sample of fields)
        expect(sample.ratio, `${guild} ${theme} ${JSON.stringify(sample)}`).toBeGreaterThanOrEqual(
          sample.minimum,
        );
      await page.getByRole('button', { name: 'Back to deck', exact: true }).click();
    }
});

async function swipeDeck(page, { dx, dy = 0, selector = '#builderBody' }) {
  return page.evaluate(({ dx, dy, selector }) => {
    const target = document.querySelector(selector);
    const bounds = target.getBoundingClientRect();
    const x = Math.max(bounds.left + 20, Math.min(bounds.right - 20, bounds.left + bounds.width / 2));
    const y = Math.max(bounds.top + 20, Math.min(bounds.bottom - 20, bounds.top + 40));
    const point = (mx, my) => new Touch({ identifier: 7, target, clientX: x + mx, clientY: y + my });
    target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true,
      touches: [point(0, 0)], changedTouches: [point(0, 0)] }));
    const move = new TouchEvent('touchmove', { bubbles: true, cancelable: true,
      touches: [point(dx, dy)], changedTouches: [point(dx, dy)] });
    target.dispatchEvent(move);
    target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true,
      touches: [], changedTouches: [point(dx, dy)] }));
    return move.defaultPrevented;
  }, { dx, dy, selector });
}

test('deck category tabs meet the header, span the screen and support bounded keyboard navigation', async ({ page }) => {
  test.skip(await page.evaluate(() => cardPanelEnabled()), 'Mobile tab and dropdown layout');
  const tabs = page.getByRole('tablist', { name: 'Deck pages' });
  const header = await page.locator('.app-header').boundingBox();
  const bar = await tabs.boundingBox();
  expect(bar.y).toBeCloseTo(header.y + header.height, 1);
  const workspace = await page.locator('.app > main').boundingBox();
  expect(bar.x).toBeCloseTo(workspace.x, 1);
  expect(bar.width).toBeCloseTo(workspace.width, 1);
  const search = page.locator('.deck-search-field');
  expect((await search.boundingBox()).y - (bar.y + bar.height)).toBeCloseTo(0, 0);
  await expect(tabs.getByRole('tab')).toHaveText(['Decklist', 'Stats', 'Inspiration']);
  const list = tabs.getByRole('tab', { name: 'Decklist', exact: true });
  await list.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(list).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'Stats', exact: true })).toBeFocused();
  await expect(search).toBeHidden();
  expect((await page.locator('.deck-controls').boundingBox()).height).toBeCloseTo(bar.height, 0);
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'Inspiration', exact: true })).toBeFocused();
  await expect(search).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'Inspiration', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'deckTab-inspiration');
  await page.keyboard.press('Home');
  await expect(list).toBeFocused();
  await expect(search).toBeVisible();
  await expect(page.locator('#deckActionsWarning')).toBeVisible();
  await expect(page.locator('#legalityBox, #legalityWrap')).toHaveCount(0);
});

test('decklist spacing joins translucent tabs and search above the Commander summary', async ({ page }) => {
  test.skip(await page.evaluate(() => cardPanelEnabled()), 'Mobile tab and dropdown layout');
  await page.evaluate(() => {
    workspaceDeck.format = 'commander';
    workspaceDeck.admiral = { ...workspaceDeck.cards[0], name: 'Archive Captain', type_line: 'Legendary Creature' };
    render();
  });
  const sections = page.locator('.builder-tabs, .deck-search-field, #builderBody > .deck-list-tools, #deckCommandZone');
  await expect(sections).toHaveCount(4);
  const rects = await sections.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
  for (let i = 1; i < rects.length; i++) expect(rects[i].top - rects[i - 1].bottom).toBeCloseTo(i === 1 ? 0 : 8, 0);
  const controls = page.locator('.deck-controls');
  await expect(controls).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await controls.evaluate(el=>getComputedStyle(el,'::before').backdropFilter)).toContain('blur');
  await expect(page.locator('#deckBracketLabel')).toContainText('Est. bracket');
  const body = page.locator('.deck-workspace > .page-content');
  await body.evaluate(el => el.scrollTop = 320);
  await expect(controls).toBeInViewport();
  expect((await controls.boundingBox()).y).toBeCloseTo(64, 0);
  await page.screenshot({path:'var/mobile-bracket-scroll.png'});
  await body.evaluate(el => el.scrollTop = 0);
  await page.locator('#deckBracket').selectOption('5');
  await expect(page.locator('#deckBracketLabel')).toHaveText('Bracket 5');
  await page.evaluate(()=>render());
  await expect(page.locator('#deckBracket')).toHaveValue('5');
  await page.locator('#deckBracket').selectOption('');
  await expect(page.locator('#deckBracketLabel')).toContainText('Est. bracket');
  expect(await page.evaluate(()=>workspaceDeck.bracket)).toBeUndefined();
});

test('Deck Log and description are separate dialogs over Deck Actions', async ({ page }) => {
  await page.locator('#menuBtn').click();
  const fadeIn = await page.locator('#deckLog').evaluate((button) => {
    button.click();
    const [animation] = document.getElementById('deckLogOverlay').getAnimations();
    return animation.effect.getKeyframes().map((frame) => frame.opacity);
  });
  expect(fadeIn).toEqual(['0', '1']);
  const log = page.getByRole('dialog', { name: 'Deck Log', exact: true });
  await expect(log.locator('#logGameBtn')).toBeVisible();
  await expect(log.locator('#ptOpen, #deckDescText, #primerText')).toHaveCount(0);
  expect(await page.locator('#menuPop').evaluate((menu) => menu.inert)).toBe(true);
  const box = await log.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(16);
  expect(box.y).toBeGreaterThanOrEqual(16);
  const fadeOut = await log.getByRole('button', { name: 'Close Deck Log' }).evaluate((button) => {
    const root = button.closest('#deckLogOverlay');
    return new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (!root.classList.contains('dialog-leaving')) return;
        observer.disconnect();
        const animation = root.getAnimations().find((motion) => !motion.animationName);
        resolve({ opacity: animation.effect.getKeyframes().at(-1).opacity, inert: root.inert });
      });
      observer.observe(root, { attributes: true, attributeFilter: ['class'] });
      button.click();
    });
  });
  expect(fadeOut).toEqual({ opacity: '0', inert: true });
  await expect(page.locator('#deckLogOverlay')).toHaveCount(0);
  await expect(log).toHaveCount(0);
  await expect(page.locator('#deckLog')).toBeFocused();

  await page.locator('#deckDescription').click();
  const description = page.getByRole('dialog', { name: 'Deck description', exact: true });
  await expect(description.locator('#logGameBtn')).toHaveCount(0);
  await description.getByLabel('Description', { exact: true }).fill('An artifact deck.');
  await description.getByLabel('Primer', { exact: true }).fill('# Strategy\nDraw **more** cards.');
  await description.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(description.locator('#dpView strong')).toHaveText('more');
  await description.getByRole('button', { name: 'Edit', exact: true }).click();
  await description.getByLabel('Description', { exact: true }).fill('Discard this change');
  await description.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(description).toHaveCount(0);
  await expect(page.locator('#deckDescription')).toBeFocused();
  expect(await page.evaluate(() => [workspaceDeck.description, workspaceDeck.primer])).toEqual([
    'An artifact deck.', '# Strategy\nDraw **more** cards.',
  ]);
});

test('deck swipes move one category without wrapping or capturing vertical scrolling and controls', async ({ page }) => {
  test.skip(await page.evaluate(() => cardPanelEnabled()), 'Mobile tab and dropdown layout');
  const active = page.locator('.builder-tabs [aria-selected="true"]');
  for (const [dx, name] of [[140, 'Decklist'], [-140, 'Stats'], [-140, 'Inspiration'],
    [-140, 'Inspiration'], [140, 'Stats'], [140, 'Decklist'], [140, 'Decklist']]) {
    expect(await swipeDeck(page, { dx })).toBe(true);
    await expect(active).toHaveText(name);
  }
  expect(await swipeDeck(page, { dx: 5, dy: 120 })).toBe(false);
  await expect(active).toHaveText('Decklist');
  expect(await swipeDeck(page, { dx: -140, selector: '#dockSearchInput' })).toBe(false);
  await expect(active).toHaveText('Decklist');
  await page.evaluate(() => {
    const strip = document.createElement('div');
    strip.id = 'deckTestHorizontal';
    strip.style.cssText = 'width:100px;overflow-x:auto;';
    strip.innerHTML = '<div style="width:400px;height:40px">Scrollable chart</div>';
    document.getElementById('builderBody').appendChild(strip);
  });
  expect(await swipeDeck(page, { dx: -140, selector: '#deckTestHorizontal' })).toBe(false);
  await expect(active).toHaveText('Decklist');
  await page.getByRole('button', { name: 'Filter deck cards', exact: true }).click();
  expect(await swipeDeck(page, { dx: -140, selector: '.deck-editor-body' })).toBe(false);
  await expect(active).toHaveText('Decklist');
});

test('a native mobile touch swipe changes only the deck category', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'mobile', 'Native touch is exercised in the mobile project');
  const session = await context.newCDPSession(page);
  const category = await page.locator('.cat-head[data-cat="Creatures"]').boundingBox();
  const y = category.y + category.height / 2;
  const header = await page.locator('.app-header').boundingBox();
  const nav = await page.locator('.app > .app-navigation').boundingBox();
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 340, y }] });
  for (const x of [320, 280, 230, 180, 120, 60])
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByRole('tab', { name: 'Stats', exact: true })).toHaveAttribute('aria-selected', 'true');
  expect(await page.locator('.app-header').boundingBox()).toEqual(header);
  expect(await page.locator('.app > .app-navigation').boundingBox()).toEqual(nav);
});

test('sort sits after advanced filters while the view selector stays beside the price', async ({ page }) => {
  test.skip(await page.evaluate(() => cardPanelEnabled()), 'Mobile tab and dropdown layout');
  const filter = await page.locator('#dockFilterChev').boundingBox();
  const sort = await page.locator('.deck-search-field #deckSortBtn').boundingBox();
  expect(sort.x).toBeGreaterThanOrEqual(filter.x + filter.width);
  expect(sort.y).toBeCloseTo(filter.y, 1);
  for (const width of [page.viewportSize().width, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('.deck-list-tools [aria-label="Estimated deck value"]')).toBeVisible();
    await expect(page.locator('.deck-view-picker')).toBeVisible();
    const price = await page.locator('.deck-list-tools [aria-label="Estimated deck value"]').boundingBox();
    const view = await page.locator('.deck-view-picker').boundingBox();
    expect(view.x).toBeGreaterThanOrEqual(price.x + price.width);
    expect(view.y + view.height / 2).toBeCloseTo(price.y + price.height / 2, 1);
    expect(await page.locator('.deck-list-tools').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await page.locator('#deckSortBtn').click();
  await expect(page.locator('#tileMenuPop')).toBeVisible();
  await expect(page.locator('#scryTagsSw, .sort-scry, #modalRoot')).toHaveCount(0);
  await page.locator('#tileMenuPop').getByRole('button', { name: 'Type → Name', exact: false }).click();
  expect(await page.evaluate(() => state.sortMode)).toBe('type-name');
});

async function scrollStackToCard(page, index) {
  await page.evaluate(index => {
    const stack = document.querySelector('#decklistBox .vg-stack');
    const viewport = pageScroller();
    const bounds = viewport.getBoundingClientRect();
    const style = getComputedStyle(stack);
    const peek = parseFloat(style.getPropertyValue('--stack-peek'));
    const height = parseFloat(style.getPropertyValue('--stack-card-height'));
    const offset = Math.max(0, (bounds.height - height) * 0.82);
    const top = stack.getBoundingClientRect().top - bounds.top + viewport.scrollTop;
    const start = Math.max(0, top - offset);
    const end = Math.max(start, top + (stack.children.length - 1) * peek - offset);
    viewport.scrollTop = start + (end - start) * index / Math.max(1, stack.children.length - 1);
  }, index);
  await expect(page.locator('#decklistBox .vg-stack').first().locator('.stack-active'))
    .toHaveAttribute('data-idx', String(index));
  await page.locator('#decklistBox .vg-stack').first().evaluate(stack => Promise.allSettled(
    stack.getAnimations({ subtree: true }).map(animation => animation.finished),
  ));
}

test('scrolling stacks reveals one full card without height jumps or badges leaking across cards', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Mouse devices reveal stacks on hover');
  await page.evaluate(() => {
    const base = workspaceDeck.cards[0];
    workspaceDeck.cards = Array.from({ length: 22 }, (_, i) => ({ ...base,
      id: 'stack-' + i, name: `Stack ${String(i).padStart(2, '0')}`, type_line: 'Creature — Wizard',
      proxy: i % 2 === 0, layout: 'transform', card_faces: [
        { name: 'Front', type_line: 'Creature', image_uris: { normal: '/icon-192.png' } },
        { name: 'Back', type_line: 'Creature', image_uris: { normal: '/icon-512.png' } },
      ],
    }));
    workspaceDeck.cards.push({ ...workspaceDeck.cards[21] });
    state.collection.items = workspaceDeck.cards.filter((_, i) => i % 2).map(c => ({name:c.name,qty:1,set:'tst',cn:'1'}));
    state._ownedSet = null;
    workspaceDeck.maybeboard = [];
    state.sortMode = 'name';
    state.collapsed = {};
    setDlView('stack');
    refreshDecklistBox(workspaceDeck);
  });
  const stack = page.locator('#decklistBox .vg-stack').first();
  await expect(stack.locator('.stack-active')).toHaveCount(1);
  await expect(stack.locator('.vg-qty')).toHaveText('×2');
  await expect(stack.locator('.vg-qty')).toBeVisible();
  const height = (await stack.boundingBox()).height;
  await scrollStackToCard(page, 8);
  expect((await stack.boundingBox()).height).toBeCloseTo(height, 0);
  const active = stack.locator('.stack-active');
  const full = await active.boundingBox();
  expect(full.height).toBeCloseTo(full.width * 88 / 63, 0);
  await expect(active).toHaveCSS('isolation', 'isolate');
  await expect(active.locator('.cb-proxy')).toBeVisible();
  await expect(active.locator('.dfc-flip')).toBeVisible();
  const inactive = stack.locator('.vg-card:not(.stack-active)');
  for (const badge of await inactive.locator('.card-badges, .dfc-flip-box').all())
    await expect(badge).toBeHidden();
  await scrollStackToCard(page, 9);
  await expect(active.locator('.card-badges')).toHaveCount(0);
  await active.locator('.dfc-flip').click();
  await expect(active.locator('.dfc-flip')).toHaveClass(/flipped/);
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await scrollStackToCard(page, 16);
  expect((await stack.boundingBox()).height).toBeCloseTo(height, 0);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/deck-stacks-reviewed-${info.project.name}.png` });
  await scrollStackToCard(page, 0);
});

test('the last three stacked cards remain fully reachable near the lower focus point', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'The scroll focus point applies to touch devices');
  await page.evaluate(() => {
    const base = workspaceDeck.cards[0];
    workspaceDeck.cards = Array.from({length:24}, (_,i) => ({...base,id:'tail-'+i,name:'Tail '+String(i).padStart(2,'0'),type_line:'Creature',proxy:true}));
    workspaceDeck.cards.forEach(card => { state.priceCache[card.name] = {v:1,t:Date.now()}; });
    workspaceDeck.maybeboard = [];
    state.sortMode = 'name';
    setDlView('stack');
    refreshDecklistBox(workspaceDeck);
  });
  const original = page.viewportSize();
  for (const height of [original.height, 1200]) {
    await page.setViewportSize({...original,height});
    // Responsive layout and the page's initial scroll restoration settle first.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    for (const index of [21,22,23]) {
      await scrollStackToCard(page,index);
      const body = await page.locator('.deck-workspace > .page-content').boundingBox();
      const card = await page.locator('.vg-stack .stack-active').first().boundingBox();
      expect(card.y).toBeGreaterThanOrEqual(body.y-1);
      expect(card.y+card.height).toBeLessThanOrEqual(body.y+body.height+1);
      expect(card.y+card.height).toBeGreaterThan(body.y+body.height*0.8);
    }
    await page.locator('.deck-workspace > .page-content').evaluate(el=>el.scrollTop=el.scrollHeight);
    await expect(page.locator('.vg-stack .stack-active').first()).toHaveAttribute('data-idx','23');
  }
});

test('desktop edge stretch moves content while keeping the deck list, stats and search viewports fixed', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop scroll feedback');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => {
    setDlView('grid');
    render();
  });
  const check = async (viewport) => {
    const bounds = await viewport.boundingBox();
    await viewport.hover({ position: { x: 12, y: 100 } });
    await page.mouse.wheel(0, 500);
    await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await page.mouse.wheel(0, -5000);
    await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBe(0);
    const progress = () => viewport.evaluate((el) => el.getAnimations({ subtree: true })
      .filter((animation) => animation.id === 'scroll-edge-stretch')
      .map((animation) => animation.currentTime));
    await expect.poll(async () => Math.max(0, ...await progress())).toBeGreaterThan(20);
    expect(await viewport.boundingBox()).toEqual(bounds);
    await expect.poll(progress).toEqual([]);
  };
  const deck = page.locator('.deck-workspace > .tab-viewport');
  await check(deck);
  await openDeckSection(page, 'Stats');
  await check(deck);
  await page.evaluate(() => {
    state.searchRan = true;
    state.searchResults = [...workspaceDeck.cards];
    switchPage('search');
  });
  await check(page.locator('.search-page > .tab-viewport'));
  expect(errors).toEqual([]);
});

test('desktop stacks reveal only the hovered card and never follow scrolling', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Mouse hover is exercised on desktop');
  await page.mouse.move(2, 2);
  await page.evaluate(() => {
    const base = workspaceDeck.cards[0];
    workspaceDeck.cards = Array.from({ length: 24 }, (_, i) => ({ ...base,
      id: 'hover-' + i, name: `Hover ${String(i).padStart(2, '0')}`, type_line: 'Creature',
      proxy: true, layout: 'transform', card_faces: [
        { name: 'Front', type_line: 'Creature', image_uris: { normal: '/icon-192.png' } },
        { name: 'Back', type_line: 'Creature', image_uris: { normal: '/icon-512.png' } },
      ],
    }));
    workspaceDeck.maybeboard = [];
    state.sortMode = 'name';
    state.collapsed = {};
    setDlView('stack');
    refreshDecklistBox(workspaceDeck);
  });
  const stack = page.locator('#decklistBox .vg-stack').first();
  await expect(stack).toHaveClass(/stack-hover/);
  await expect(stack.locator('.stack-active')).toHaveCount(0);
  const totalHeight = (await stack.boundingBox()).height;
  const peek = await stack.evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--stack-peek')));
  const scroll = async () => {
    await page.evaluate(() => {
      const viewport = pageScroller();
      viewport.scrollTop = Math.min(viewport.scrollHeight - viewport.clientHeight, viewport.scrollTop + 100);
    });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  await scroll();
  await expect(stack.locator('.stack-active')).toHaveCount(0);
  for (const index of [5, 6, 16, 23]) {
    const card = stack.locator('.vg-card').nth(index);
    await card.hover({ position: { x: 30, y: 12 } });
    await expect(stack.locator('.stack-active')).toHaveAttribute('data-idx', String(index));
    await stack.evaluate(el => Promise.allSettled(el.getAnimations({ subtree: true }).map(a => a.finished)));
    const bounds = await card.boundingBox();
    expect(bounds.height).toBeCloseTo(bounds.width * 88 / 63, 0);
    expect((await stack.boundingBox()).height).toBeCloseTo(totalHeight + (index === 23 ? 0 : bounds.height - peek), 0);
    const base = await stack.locator('.stack-base').boundingBox();
    expect(base.height).toBeCloseTo(base.width * 88 / 63, 0);
    await expect(card.locator('.cb-proxy')).toBeVisible();
    await expect(card.locator('.dfc-flip')).toBeVisible();
    for (const badge of await stack.locator('.vg-card:not(.stack-active):not(.stack-base) .card-badges').all())
      await expect(badge).toBeHidden();
    await page.mouse.move(2, 2);
    await expect(stack.locator('.stack-active')).toHaveCount(0);
    await scroll();
    await expect(stack.locator('.stack-active')).toHaveCount(0);
  }
  expect(await page.evaluate(() => pageScroller().style.getPropertyValue('--deck-stack-tail'))).toBe('');
  await mkdir('var/previews', { recursive: true });
  await stack.locator('.vg-card').nth(16).hover({ position: { x: 30, y: 12 } });
  await stack.evaluate(el => Promise.allSettled(el.getAnimations({ subtree: true }).map(a => a.finished)));
  await page.screenshot({ path: 'var/previews/deck-desktop-hover.png' });
  await page.mouse.move(2, 2);
  await page.evaluate(() => { setDlView('grid'); refreshDecklistBox(workspaceDeck); });
  await expect(page.locator('#decklistBox .vg-stack')).toHaveCount(0);
  await page.evaluate(() => { setDlView('stack'); refreshDecklistBox(workspaceDeck); });
  await expect(stack.locator('.stack-active')).toHaveCount(0);
  await scroll();
  await expect(stack.locator('.stack-active')).toHaveCount(0);
  await stack.locator('.vg-card').nth(5).hover({ position: { x: 30, y: 12 } });
  await expect(stack.locator('.stack-active')).toHaveAttribute('data-idx', '5');
});

test('a deck category frame stretches with its heading and cards', async ({ page }) => {
  await page.evaluate(() => {
    const base = workspaceDeck.cards[0];
    workspaceDeck.format = 'commander';
    workspaceDeck.admiral = {
      ...base,
      name: 'Archive Commander',
      type_line: 'Legendary Creature — Wizard',
    };
    workspaceDeck.cards = Array.from({ length: 36 }, (_, index) => ({
      ...base,
      id: 'creature-' + index,
      name: 'Creature ' + String(index).padStart(2, '0'),
      type_line: 'Creature — Wizard',
    }));
    workspaceDeck.maybeboard = [];
    setDlView('grid');
    render();
  });
  const viewport = page.locator('.deck-workspace .tab-viewport');
  const commander = viewport.locator('#deckCommandZone');
  const creatures = viewport.locator('#decklistBox .cat-group').filter({ hasText: 'Creatures' });
  await expect(commander).toBeInViewport();
  const bounds = await viewport.boundingBox();
  const frame = await creatures.boundingBox();
  expect(frame.height).toBeGreaterThan(bounds.height);
  expect(frame.y).toBeLessThan(bounds.y + bounds.height);
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.wheel(0, -140);
  await expect.poll(() => creatures.evaluate((group) => {
    const motion = group.getAnimations().find((animation) => animation.id === 'scroll-edge-stretch');
    return motion?.currentTime || 0;
  })).toBeGreaterThan(25);
  const stretched = await creatures.boundingBox();
  expect(stretched.y).toBeGreaterThan(frame.y);
  expect(stretched.height).toBeLessThan(frame.height);
  expect(await creatures.evaluate((group) =>
    [...group.querySelectorAll('.cat-head, .vg-card')].some((child) =>
      child.getAnimations().some((animation) => animation.id === 'scroll-edge-stretch'),
    ),
  )).toBe(false);
  expect(await viewport.boundingBox()).toEqual(bounds);
  await expect.poll(() => creatures.boundingBox()).toEqual(frame);
});

test('collection and search cards share a thin border in the deck card border color', async ({ page }) => {
  const card = await page.evaluate(() => slimForCollection(workspaceDeck.cards[0]));
  for (const guild of ['dimir', 'azorius']) {
    await page.evaluate((guild) => {
      state.guild = guild;
      applyTheme();
      setDlView('grid');
      switchPage('decklist');
    }, guild);
    const deckTile = page.locator('#decklistBox .vg-card:not(.vg-illegal)').first();
    const deckBorder = await deckTile.evaluate((tile) => getComputedStyle(tile).borderTopColor);
    await page.evaluate((item) => {
      state.collection.items = [{ ...item, qty: 1 }];
      switchPage('collection');
      openBinderIn('__all__');
    }, card);
    const collectionTile = page.locator('.collection-page .col-tile');
    await expect(collectionTile).toHaveCSS('border-top-width', '1px');
    await expect(collectionTile).toHaveCSS('border-top-color', deckBorder);
    await expect(collectionTile).toHaveCSS('background-clip', 'padding-box');
    await page.evaluate(() => {
      switchPage('search');
      state.searchResults = [workspaceDeck.cards[0]];
      state.searchRan = true;
      render();
    });
    const searchTile = page.locator('#searchResultsBox .sr-tile');
    await expect(searchTile).toHaveCSS('border-top', `1px solid ${deckBorder}`);
    await expect(searchTile).toHaveCSS('background-clip', 'padding-box');
  }
});


test('desktop stack categories start beneath their headings and always reveal their bottom card', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop category columns');
  await page.setViewportSize({ width: 1800, height: 1000 });
  await page.mouse.move(2, 2);
  await page.evaluate(() => {
    const base = workspaceDeck.cards[0];
    workspaceDeck.cards = ['Creature', 'Planeswalker', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Land'].flatMap((type, group) =>
      Array.from({ length: [18, 3, 2, 3, 20, 1, 24][group] }, (_, i) => ({ ...base,
        id: `category-${group}-${i}`, name: `${type} ${String(i).padStart(2, '0')}`, type_line: type, proxy: true,
      })),
    );
    for (const card of workspaceDeck.cards) state.priceCache[card.name] = { v: 1, t: Date.now() };
    workspaceDeck.sideboard = [];
    workspaceDeck.maybeboard = [];
    state.sortMode = 'type-name';
    state.collapsed = {};
    setDlView('stack');
    refreshDecklistBox(workspaceDeck);
  });
  const groups = page.locator('#decklistBox .cat-group:has(.vg-stack)');
  await expect(groups).toHaveCount(7);
  for (const group of await groups.all()) {
    const header = await group.locator('.cat-head').boundingBox();
    const stack = group.locator('.vg-stack');
    const first = await stack.locator('.vg-card').first().boundingBox();
    const last = await stack.locator('.vg-card').last().boundingBox();
    expect(first.y - header.y - header.height).toBeCloseTo(12, 0);
    expect(last.height).toBeCloseTo(last.width * 88 / 63, 0);
    await expect(stack.locator('.stack-base .cb-proxy')).toBeVisible();
    await expect(stack.locator('.stack-active')).toHaveCount(0);
  }
  const columns = page.locator('#decklistBox > .deck-stack-column');
  expect(await columns.count()).toBeLessThan(7);
  expect(await columns.evaluateAll(cols => cols.some(col => col.children.length > 1))).toBe(true);
  for (const column of await columns.all()) {
    const items = await column.locator('.cat-group').all();
    for(let i=1; i<items.length; i++){
      const before=await items[i-1].boundingBox(), next=await items[i].boundingBox();
      expect(next.y).toBeGreaterThanOrEqual(before.y+before.height+15);
    }
  }
  const membership = await groups.evaluateAll(nodes => nodes.map(node => ({category:node.querySelector('.cat-head').dataset.cat,column:[...node.parentElement.parentElement.children].indexOf(node.parentElement)})));
  const creatureStack = groups.filter({has:page.locator('.cat-head[data-cat="Creatures"]')}).locator('.vg-stack');
  await creatureStack.locator('.vg-card').nth(2).hover({ position: { x: 30, y: 12 } });
  await creatureStack.evaluate(el => Promise.allSettled(el.getAnimations({ subtree: true }).map(a => a.finished)));
  const last = await creatureStack.locator('.vg-card').last().boundingBox();
  expect(last.height).toBeCloseTo(last.width * 88 / 63, 0);
  expect(await groups.evaluateAll(nodes => nodes.map(node => ({category:node.querySelector('.cat-head').dataset.cat,column:[...node.parentElement.parentElement.children].indexOf(node.parentElement)})))).toEqual(membership);
  await page.mouse.move(2, 2);
  await creatureStack.evaluate(el => Promise.allSettled(el.getAnimations({ subtree: true }).map(a => a.finished)));
  await groups.first().locator('.cat-head').scrollIntoViewIfNeeded();
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: 'var/previews/desktop-stack-categories.png' });
});

test('Deck Actions shows issues under the name and swaps its title bar icon', async ({ page }) => {
  const action = page.getByRole('button', { name: 'Deck actions', exact: true });
  const warning = action.locator('#deckActionsWarning');
  const dots = action.locator('#deckActionsDots');
  await expect(warning).toBeVisible();
  const desktop = await page.evaluate(() => cardPanelEnabled());
  if (desktop) await expect(dots).toBeVisible();
  else await expect(dots).toBeHidden();
  await expect(action).toHaveAccessibleDescription('Deck needs attention');
  const actionBox = await action.boundingBox();
  const warningBox = await warning.boundingBox();
  if (desktop) {
    expect(warningBox.x).toBeGreaterThan(actionBox.x);
    expect(warningBox.x).toBeLessThan(actionBox.x + actionBox.width);
  } else {
    expect(warningBox.x + warningBox.width / 2).toBeCloseTo(actionBox.x + actionBox.width / 2, 0);
    expect(warningBox.y + warningBox.height / 2).toBeCloseTo(actionBox.y + actionBox.height / 2, 0);
  }
  await expect(page.getByRole('region', { name: 'Deck summary', exact: true }).locator('[role="status"]')).toHaveCount(0);
  await action.click();
  const menu = page.getByRole('dialog', { name: 'Deck actions', exact: true });
  const text = menu.locator('#deckIssueText');
  await expect(text).toContainText('30 to add');
  const name = await menu.getByRole('heading', { name: 'Archive of the Tides' }).boundingBox();
  expect((await text.boundingBox()).y).toBeGreaterThan(name.y + name.height);
  await page.evaluate(() => {
    const base = workspaceDeck.cards[0];
    workspaceDeck.cards = Array.from({ length: 60 }, (_, i) => ({ ...base, id: 'legal-' + i, name: 'Legal ' + i, type_line: 'Creature' }));
    workspaceDeck.maybeboard = [];
    refreshCapDeckCount(workspaceDeck);
  });
  await expect(text).toBeHidden();
  await menu.getByRole('button', { name: 'Back to deck', exact: true }).click();
  await expect(warning).toBeHidden();
  await expect(dots).toBeVisible();
  await expect(action).not.toHaveAttribute('aria-describedby');
});

test('desktop List view previews the hovered card and still opens its details', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'Mouse hover is a desktop interaction');
  await page.evaluate(() => {
    workspaceDeck.cards[4].image_uris.normal = '/icon-512.png';
    setDlView('text');
    refreshDecklistBox(workspaceDeck);
  });
  const preview = page.locator('#hoverPrevBox');
  const first = page.locator('#decklistBox .vg-hit').filter({ hasText: 'Archive 00' });
  const next = page.locator('#decklistBox .vg-hit').filter({ hasText: 'Archive 04' });
  await first.hover();
  await expect(preview).toBeVisible();
  await expect(preview.locator('img')).toHaveAttribute('src', '/icon-192.png');
  await next.hover();
  await expect(preview.locator('img')).toHaveAttribute('src', '/icon-512.png');
  await next.click();
  await expect(preview).toBeHidden();
  await expect(page.getByRole('complementary', { name: 'Deck card details' })).toBeVisible();
});

test('deck Inspiration is a tab, Deck Log remains in the menu, and replacing an existing deck is absent', async ({ page }) => {
  await page.evaluate(()=>{
    _metaData={from:'2026-11-01',to:'2026-11-07',formats:{modern:{decks:10,archetypes:[{
      name:'Archive control',key:'Archive 00',colors:'U',share:12,style:'control',n:10,
      main:[[4,'Archive 00'],[4,'New inspiration card']],side:[],
    }]}}};
  });
  await openDeckSection(page, 'Inspiration');
  await expect(page.locator('.deck-inspiration')).toBeVisible();
  await expect(page.locator('#inspireResults .meta-tile')).toContainText('Archive control');
  await expect(page.locator('#inspireResults .mt-extra')).toHaveText('1/2 cards in common');
  expect(await page.evaluate(()=>state.screen)).toBe('decklist');
  await page.locator('#menuBtn').click();
  await expect(page.locator('#menuPop #dockInspire,#menuPop #mImport')).toHaveCount(0);
  await page.locator('#deckLog').click();
  await expect(page.getByRole('dialog',{name:'Deck Log',exact:true})).toBeVisible();
  await expect(page.locator('#logGameBtn')).toBeVisible();
  await page.locator('#deckLogClose').click();
  await expect(page.locator('#deckLogOverlay')).toHaveCount(0);
  await expect(page.locator('.deck-inspiration')).toBeVisible();
  await page.evaluate(()=>switchPage('decks'));
  await page.locator('#deckFab').click();
  await expect(page.locator('#fabImportDeck')).toBeVisible();
});

test('Commander Inspiration keeps recommendations and theme changes inside the deck tab', async ({ page }, info) => {
  await page.evaluate(()=>{
    const base=workspaceDeck.cards[0];
    workspaceDeck.format='commander';
    workspaceDeck.admiral={...base,id:'inspiration-leader',name:'Inspiration Captain',type_line:'Legendary Creature — Wizard'};
    const key=inspLeaderKey(workspaceDeck);
    const card={...base,id:'inspiration-new',name:'Fresh recommendation',type_line:'Creature — Wizard',legalities:{commander:'legal'}};
    const themed={...card,id:'inspiration-theme',name:'Theme recommendation'};
    state._inspEdh={[key]:{pool:[card],sections:[],themes:[{slug:'draw',label:'Card Draw'}],stats:null}};
    state._inspEdhTheme={[key+'/draw']:{pool:[themed],sections:[],stats:null}};
    state.inspireSel={kindred:'',theme:''};
    state._inspireSelFor=workspaceDeck.id;
    render();
  });
  await openDeckSection(page, 'Inspiration');
  await expect(page.locator('#inspireResults img[alt="Fresh recommendation"]')).toBeVisible();
  await expect(page.locator('.deck-inspiration .browse-selects')).toBeVisible();
  await page.evaluate(()=>_csHandlers.inspTheme('draw'));
  await expect(page.locator('#inspireResults img[alt="Theme recommendation"]')).toBeVisible();
  await mkdir('var/previews', {recursive:true});
  await page.screenshot({path:`var/previews/deck-inspiration-tab-${info.project.name}.png`});
  expect(await page.evaluate(()=>state.screen)).toBe('decklist');
  await openDeckSection(page, 'Decklist');
  await expect(page.locator('.deck-list-tools')).toBeVisible();
  await expect(page.locator('#inspireResults')).toHaveCount(0);
});

test('swipe navigation slides only deck content and respects reduced motion', async ({ page }) => {
  test.skip(await page.evaluate(() => cardPanelEnabled()), 'Mobile tab and dropdown layout');
  const header=await page.locator('.app-header').boundingBox();
  const nav=await page.locator('.app > .app-navigation').boundingBox();
  await swipeDeck(page,{dx:-140});
  const frames=await page.locator('#builderBody').evaluate(body=>{
    const animation=body.getAnimations()[0];
    return animation?.effect.getKeyframes().map(frame=>frame.transform);
  });
  expect(frames).toHaveLength(2);
  expect(frames[0]).toMatch(/translateX\([1-9]/);
  expect(await page.locator('.app-header').boundingBox()).toEqual(header);
  expect(await page.locator('.app > .app-navigation').boundingBox()).toEqual(nav);
  await page.locator('#builderBody').evaluate(body=>Promise.allSettled(body.getAnimations().map(animation=>animation.finished)));
  await swipeDeck(page,{dx:140});
  expect(await page.locator('#builderBody').evaluate(body=>body.getAnimations()[0]?.effect.getKeyframes()[0].transform)).toMatch(/translateX\(-/);
  await page.emulateMedia({reducedMotion:'reduce'});
  await swipeDeck(page,{dx:-140});
  expect(await page.locator('#builderBody').evaluate(body=>body.getAnimations().length)).toBe(0);
});

test('deck Inspiration categories collapse independently, survive refreshes and tab changes, and have no land-base button', async ({ page }) => {
  await page.evaluate(() => {
    const base = workspaceDeck.cards[0];
    workspaceDeck.format = 'commander';
    workspaceDeck.admiral = {...base, name: 'Collapse Captain', type_line: 'Legendary Creature — Wizard'};
    const key = inspLeaderKey(workspaceDeck);
    const pool = Array.from({length: 12}, (_, i) => ({...base, id: 'collapse-' + i, name: 'New pick ' + i}));
    const land = {...base, id: 'collapse-land', name: 'New land', type_line: 'Land'};
    state._inspEdh = {[key]: {pool: [...pool, land], sections: [], themes: [], stats: null}};
    pool.concat(land).forEach(card => state.priceCache[card.name] = {v: 1, t: Date.now()});
    state.inspireSel = {kindred: '', theme: ''};
    state._inspireSelFor = workspaceDeck.id;
    render();
  });
  await openDeckSection(page, 'Inspiration');
  const categories = page.locator('.deck-inspiration-category');
  await expect(categories).toHaveCount(2);
  await expect(page.locator('#inspLandBase, #cutToggle')).toHaveCount(0);
  const creatures = categories.filter({has: page.locator('summary', {hasText: 'Creatures'})});
  const lands = categories.filter({has: page.locator('summary', {hasText: 'Lands'})});
  await expect(creatures.locator('.sr-grid img')).toHaveCount(10);
  await creatures.locator('summary').click();
  await expect(creatures).not.toHaveAttribute('open', '');
  await expect(creatures.locator('.sr-grid')).toBeHidden();
  await expect(lands.locator('.sr-grid')).toBeVisible();
  await page.evaluate(() => state._inspRepaint());
  await expect(creatures.locator('.sr-grid')).toBeHidden();
  await openDeckSection(page, 'Decklist');
  await openDeckSection(page, 'Inspiration');
  await expect(creatures.locator('.sr-grid')).toBeHidden();
  await creatures.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(creatures.locator('.sr-grid')).toBeVisible();
  await creatures.getByRole('button', {name: 'More', exact: true}).click();
  await expect(creatures.locator('.sr-grid img')).toHaveCount(12);
  await lands.locator('summary').click();
  await expect(lands.locator('.sr-grid')).toBeHidden();
  await page.locator('#inspJump').click();
  await page.locator('#tileMenuPop').getByRole('button', {name: 'Utility Lands', exact: true}).click();
  await expect(lands.locator('.sr-grid')).toBeVisible();
  await expect(lands.locator('summary')).toBeInViewport();
  // The fallback recommendations also retain expandable groups.
  await page.evaluate(() => {
    state.inspireCache[inspireCacheKey(workspaceDeck)] = state._inspEdh[inspLeaderKey(workspaceDeck)].pool;
    renderInspireFromCache(inspireCacheKey(workspaceDeck), workspaceDeck, true);
  });
  await expect(categories).toHaveCount(2);
  await categories.first().locator('summary').click();
  await expect(categories.first().locator('.sr-grid')).toBeHidden();
});

test('Versions uses a themed scrollable dialog and restores saved decks as copies', async ({ page }, info) => {
  await page.evaluate(async () => {
    for (let i = 0; i < 12; i++) {
      const snapshot = {...workspaceDeck, cards: workspaceDeck.cards.slice(0, i + 1)};
      const t = Date.now() - (12 - i) * 60000;
      await dvPut({id: snapshot.id, name: snapshot.name, start: t, t, why: 'edit', n: snapshot.cards.length, j: JSON.stringify(snapshot)});
    }
  });
  await page.getByRole('button', {name: 'Deck actions', exact: true}).click();
  await page.locator('#mVersions').click();
  const dialog = page.getByRole('dialog', {name: 'Deck versions', exact: true});
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.dv-row')).toHaveCount(12);
  await expect(dialog.locator('.dv-row').first()).toContainText('12 cards');
  await expect(dialog.locator('.dv-row').last()).toContainText('1 card');
  await expect(page.locator('#dvSheet')).toHaveCSS('opacity', '1');
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => {state.theme = theme; applyTheme();}, theme);
    const samples = await auditContrast(page, '#dvSheet .card-transfer-dialog');
    expect(samples.filter(s => s.ratio < s.minimum), theme).toEqual([]);
  }
  await page.setViewportSize({width: 320, height: 480});
  await expect.poll(async () => {
    const rect = await dialog.boundingBox();
    return rect.y + rect.height;
  }).toBeLessThanOrEqual(465);
  const heading = await dialog.locator('.transfer-heading').boundingBox();
  const footer = await dialog.locator('.card-transfer-actions').boundingBox();
  await dialog.locator('.card-transfer-body').evaluate(el => el.scrollTop = el.scrollHeight);
  expect(await dialog.locator('.transfer-heading').boundingBox()).toEqual(heading);
  expect(await dialog.locator('.card-transfer-actions').boundingBox()).toEqual(footer);
  await mkdir('var/previews', {recursive: true});
  await page.screenshot({path: `var/previews/deck-versions-${info.project.name}.png`});
  await dialog.locator('.dv-row').last().getByRole('button', {name: 'As copy', exact: true}).click();
  await page.locator('#iacOk').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => state.decksIndex.length)).toBe(2);
  expect(await page.evaluate(() => state.decksIndex[0].cards.length)).toBe(1);
});

test('Stats owns the card-type counts and opens matching cards independently of deck sorting', async ({page},info)=>{
  await page.evaluate(()=>{
    workspaceDeck.format='commander';
    workspaceDeck.admiral={...workspaceDeck.cards[0],id:'type-count-leader',name:'Type count captain',type_line:'Legendary Artifact Creature — Human'};
    state.priceCache[workspaceDeck.admiral.name]={v:1,t:Date.now()};
    state.sortMode='name';
    render();
  });
  await page.getByRole('button',{name:'Deck actions',exact:true}).click();
  const menu=page.getByRole('dialog',{name:'Deck actions',exact:true});
  await expect(menu.locator('#deckBulkEdit, [data-deck-type]')).toHaveCount(0);
  const groups=await menu.locator('.deck-menu-group:has(> h2)').evaluateAll(groups=>groups.map(group=>({
    title:group.querySelector('h2').textContent,buttons:[...group.querySelectorAll('.hub-card')].map(button=>button.id),
  })));
  expect(groups).toEqual([
    ...(info.project.name === 'desktop' ? [{title:'Deck building',buttons:['mInspiration']}] : []),
    {title:'History & notes',buttons:['deckLog','deckDescription','mVersions']},
    {title:'Share & export',buttons:['mShare','mExport']},
    {title:'Deck settings',buttons:['mDeckSettings','mFormat','mVirtual']},
  ]);
  await menu.getByRole('button',{name:'Back to deck',exact:true}).click();
  await expect(menu).toHaveCount(0);
  await openDeckSection(page, 'Stats');
  const types=page.getByRole('region',{name:'Card types',exact:true});
  await expect(types.locator('[data-deck-type="Creatures"] strong')).toHaveText('9');
  await expect(types.locator('[data-deck-type="Artifacts"] strong')).toHaveText('8');
  await expect(types.locator('[data-deck-type="Instants"] strong')).toHaveText('8');
  await mkdir('var/previews',{recursive:true});
  await types.scrollIntoViewIfNeeded();
  await page.screenshot({path:`var/previews/deck-stats-card-types-${info.project.name}.png`});
  await types.locator('[data-deck-type="Artifacts"]').click();
  await expect(page.locator('.deck-list-tools')).toBeInViewport();
  expect(await page.evaluate(()=>state.dlFilter.type)).toBe('Artifact');
  expect((await visibleMainCardNames(page)).length).toBe(7);
  await page.getByRole('button',{name:'Filter deck cards',exact:true}).click();
  await expect(page.locator('#dfType')).toHaveValue('Artifact');
});

for (const [format,label] of [['commander','Maybeboard'],['modern','Sideboard']]) {
  test(`${label} has no Cards toolbar shortcut and remains accessible as a deck category`, async ({page}) => {
    await page.evaluate((format) => {
      workspaceDeck.format=format;
      if (format === 'commander') workspaceDeck.maybeboard = workspaceDeck.sideboard.splice(0);
      state.collapsed.Maybeboard=true;
      state.collapsed.Sideboard=true;
      render();
    },format);
    await expect(page.locator('#deckMaybeboardBtn')).toHaveCount(0);
    const heading=page.locator(`#deck${label}Heading`);
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toHaveClass(/collapsed/);
    await heading.click();
    await expect(heading).not.toHaveClass(/collapsed/);
    const group=page.locator(`#deck${label}Group`);
    await expect(group).toContainText(label);
    await group.locator(`[data-loc="${format === 'commander' ? 'maybe' : 'side'}"]`).click();
    await expect(page.locator('#cardSheetOverlay')).toBeVisible();
    await expect(page.locator('#cardSheetOverlay')).toContainText('Sideboard adept');
  });
  test(`${label} has no empty shortcut in Cards or deck actions`, async ({page}) => {
    await page.evaluate((format) => {
      workspaceDeck.format=format;
      workspaceDeck.maybeboard=[];
      render();
    },format);
    await expect(page.locator('#deckMaybeboardBtn')).toHaveCount(0);
    await openDeckSection(page, 'Stats');
    await page.locator('#menuBtn').click();
    await expect(page.locator('#mMaybeboard, #mAddFolder, #mDuplicate')).toHaveCount(0);
    await page.getByRole('button',{name:'Back to deck',exact:true}).click();
    await expect(page.locator('#menuPop')).toHaveCount(0);
    await openDeckSection(page, 'Decklist');
    expect(await page.locator('.deck-list-tools').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  });
}

test('Recent Changes previews card images and desktop Stats panels sit side by side', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    const removed = { ...workspaceDeck.cards[0], name: 'Removed archive card' };
    logDeckChange(workspaceDeck, { type: 'remove', name: removed.name, card: removed });
    logDeckChange(workspaceDeck, { type: 'bulk', name: 'Edited deck notes' });
  });
  const tools = page.getByRole('region', { name: 'Deck summary', exact: true });
  await expect(page.getByRole('region', { name: 'Deck overview', exact: true })).toHaveCount(0);
  await expect(tools).toBeVisible();
  const breakdown = tools.locator('.deck-cards-breakdown');
  if (info.project.name === 'desktop') {
    await expect(breakdown).toBeVisible();
    await expect(breakdown.locator('dt')).toHaveText(['Main deck', 'Sideboard', 'Maybeboard', 'Proxies']);
    await expect(breakdown.locator('dd').nth(1)).toHaveText('1');
    await page.evaluate(() => {
      workspaceDeck.sideboard.push({ ...workspaceDeck.sideboard[0] });
      refreshDecklistBox(workspaceDeck);
    });
    await expect(breakdown.locator('dd').nth(1)).toHaveText('2');
  } else {
    await expect(breakdown).toBeHidden();
  }
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/deck-summary-columns-${info.project.name}.png` });
  await openDeckSection(page, 'Stats');
  const recent = page.getByRole('region', { name: 'Recent Changes', exact: true });
  const history = await recent.boundingBox(),
    curve = await page.locator('.panel-card:has(.curve-panel)').boundingBox();
  if (info.project.name === 'desktop') {
    const columns = await page
      .locator('.deck-stats-layout > .panel-card')
      .evaluateAll((panels) =>
        Array.from(new Set(panels.map((panel) => Math.round(panel.getBoundingClientRect().x)))),
      );
    expect(columns).toHaveLength(2);
    expect(columns[1]).toBeGreaterThan(history.x + history.width);
    expect(
      await page.locator('.deck-stats-layout').evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  } else expect(curve.y).toBeGreaterThan(history.y + history.height);
  const thumb = recent.getByRole('button', { name: 'Preview Removed archive card', exact: true });
  await expect(thumb.locator('img')).toHaveJSProperty('naturalWidth', 192);
  await expect(recent.locator('.hist-row')).toHaveCount(2);
  await expect(recent.locator('.hist-thumbnail')).toHaveCount(1);
  await page.screenshot({ path: `var/previews/deck-stats-columns-${info.project.name}.png` });
  await thumb.click();
  await expect.poll(() => page.evaluate(() => state.preview?.src)).toBe('/icon-192.png');
  await page.goBack();
  await expect.poll(() => page.evaluate(() => state.preview)).toBe(null);
  await expect(
    recent.getByRole('button', { name: 'View full history →', exact: true }),
  ).toBeVisible();
  await page.locator('#castPick').fill('Archive 04');
  await page.locator('#castPop').getByRole('button', { name: 'Archive 04', exact: true }).click();
  await expect(page.locator('#castResult')).toContainText('Archive 04');
  await recent.getByRole('button', { name: 'View full history →', exact: true }).click();
  const historyThumb = page
    .locator('#historyOverlay')
    .getByRole('button', { name: 'Preview Removed archive card', exact: true });
  await expect(historyThumb.locator('img')).toHaveJSProperty('naturalWidth', 192);
  await historyThumb.click();
  await expect.poll(() => page.evaluate(() => state.preview?.src)).toBe('/icon-192.png');
});

test('desktop deck stacks stay compact when there are only a few cards or categories', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop stack size');
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.mouse.move(2, 2);
  await page.evaluate(() => {
    workspaceDeck.cards = workspaceDeck.cards.slice(0, 3);
    workspaceDeck.sideboard = [];
    workspaceDeck.maybeboard = [];
    setDlView('stack');
    refreshDecklistBox(workspaceDeck);
  });
  const stacks = page.locator('#decklistBox .vg-stack');
  await expect(stacks).toHaveCount(3);
  for (const width of [1920, 3840, 1100]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(stacks.first()).toHaveClass(/stack-ready/);
    for (const card of await stacks.locator('.stack-base').all()) {
      const bounds = await card.boundingBox();
      expect(bounds.width).toBeGreaterThan(150);
      expect(bounds.width).toBeLessThanOrEqual(240);
      expect(bounds.height).toBeCloseTo((bounds.width * 88) / 63, 0);
    }
  }
  await page.evaluate(() => {
    workspaceDeck.cards.length = 1;
    refreshDecklistBox(workspaceDeck);
  });
  await expect(stacks).toHaveCount(1);
  expect((await stacks.locator('.stack-base').boundingBox()).width).toBeLessThanOrEqual(240);
});
