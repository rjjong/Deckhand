import { dismissFilters } from './helpers/filters.mjs';
import { revealDeckCardActions } from './helpers/deck-card.mjs';
import { waitForSheet } from './helpers/sheets.mjs';
import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { auditContrast } from './helpers/contrast.mjs';

const card = {
  id: '7286819f-6c57-4503-898c-528786ad86e9',
  oracle_id: 'ca16b32c-3f1e-4f8d-821a-064f922c45d8',
  name: 'Playing Adept',
  set: 'tst',
  set_name: 'Test Set',
  collector_number: '1',
  type_line: 'Creature — Wizard',
  layout: 'normal',
  colors: ['U'],
  color_identity: ['U'],
  cmc: 1,
  oracle_text: 'Draw a card.',
  prices: { eur: '2' },
  legalities: { modern: 'legal', commander: 'legal' },
  image_uris: { small: '/icon-192.png', normal: '/icon-192.png', large: '/icon-192.png' },
};

test.beforeEach(async ({ page, baseURL }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname === '/api/news') return route.fulfill({ json: { items: [] } });
    if (
      url.pathname === '/api/scryfall/cards/' + card.id ||
      url.pathname === '/api/scryfall/cards/tst/1'
    )
      return route.fulfill({ json: card });
    if (url.pathname.startsWith('/api/scryfall/'))
      return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    return url.origin === baseURL ? route.continue() : route.abort();
  });
  await page.goto('/');
  await page
    .locator('.app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  await page.evaluate((card) => {
    window.playingCard = card;
    state.guild = 'dimir';
    applyTheme();
    state.decksIndex = ['a', 'b'].map((id) => ({
      id,
      name: 'Deck ' + id.toUpperCase(),
      format: 'modern',
      cards: [],
      maybeboard: [],
      tags: {},
    }));
    state.collection.binders = [{ id: 'owned', name: 'Owned binder' }];
    state.collection.items = [
      {
        name: card.name,
        set: 'tst',
        cn: '1',
        qty: 1,
        cond: 'NM',
        binder: 'owned',
        img: '/icon-192.png',
        colors: ['U'],
        type_line: card.type_line,
        eur: 2,
      },
    ];
    state.collection.wantsManual = [];
    state.collection.wantsExclude = [];
    state._otagCache = { [card.name]: [] };
    _bulkIdx = { cards: [], byName: new Map(), tagByOid: new Map(), rulByOid: new Map() };
    saveCollection();
    render();
  }, card);
});

const totalOwned = (page) =>
  page.evaluate(() => state.collection.items.reduce((sum, item) => sum + item.qty, 0));

test('changing a binder printing keeps a physical deck copy in its original finish', async ({ page }) => {
  const alternate = {
    ...card, id: 'alternate', set: 'alt', set_name: 'Alternate', collector_number: '7',
    finishes: ['nonfoil', 'foil'], prices: { eur: '5', eur_foil: '8' },
  };
  await page.route('**/api/scryfall/cards/search**', (route) =>
    route.fulfill({ json: { object: 'list', data: [card, alternate], has_more: false } }),
  );
  await page.evaluate(() => {
    getDeck('a').cards = [{ ...playingCard, set:'alt', set_name:'Alternate', collector_number:'7', proxy: false }];
    getDeck('b').cards = [{ ...playingCard, proxy: true }];
    saveCollection();
    openBinderIn('owned');
  });
  await page.locator('.col-tile img').click();
  const sheet = page.locator('#cardSheetOverlay');
  const count = sheet.getByRole('button', { name: 'In collection 2' });
  await count.click();
  const locations = page.getByRole('dialog', { name: 'Collection locations' });
  await expect(locations.getByRole('link')).toHaveCount(2);
  await expect(locations.getByRole('link', { name: /Owned binder/ })).toContainText('1 copy');
  await expect(locations.getByRole('link', { name: /Deck A/ })).toContainText('1 copy');
  await locations.getByRole('button', { name: 'Close collection locations' }).click();
  expect(await totalOwned(page)).toBe(1);

  await sheet.locator('#ciPrint2').click();
  const picker = page.locator('#printOverlay');
  await expect(picker.locator('.pp-location')).toHaveCount(2);
  await picker.getByRole('button', { name: 'Choose foil Alternate printing, number 7' }).click();
  await expect(picker).toHaveCount(0);
  await count.click();
  const binder = locations.locator('section.collection-printing-locations').filter({ hasText: 'Owned binder' });
  await expect(binder.locator('h3')).toHaveText('Alternate ALT · #7 Foil');
  await expect(binder.getByRole('link')).toHaveCount(1);
  expect(await page.evaluate(() => loadCollection().items.map((item) =>
    [item.binder, item.set, item.cn, !!item.foil, item.qty],
  ))).toEqual([['owned', 'alt', '7', true, 1], [null, 'alt', '7', false, 1]]);
  await locations.getByRole('link', { name: /Deck A/ }).click();
  await expect(page.locator('#brandTitleInner')).toHaveText('Deck A');
  expect(await page.evaluate(() => getDeck('a').cards[0])).toMatchObject({
    set: 'alt', collector_number: '7', proxy: false,
  });
});

test('virtual decks persist, keep originals in binders and warn before conversion', async ({ page }) => {
  await page.locator('.app-navigation').getByRole('button', { name: 'Decks', exact: true }).click();
  await page.evaluate(() => openModal('newdeck'));
  await page.locator('#newDeckFmtBtn').click();
  await page.locator('[data-ndfmt="modern"]').click();
  await page.locator('#newDeckName').fill('Virtual fixture');
  await expect(page.locator('label[for="newDeckVirtual"] .proxy-icon')).toBeVisible();
  await page.getByRole('checkbox', { name: /Virtual deck/ }).check();
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  const deckId = await page.evaluate(() => state.activeDeckId);
  await expect(page.locator('#deckFormatValue')).toContainText('Modern · Virtual');
  await page.evaluate(() => addCardToDeckValidated(getDeck(state.activeDeckId), playingCard));
  expect(await totalOwned(page)).toBe(1);
  expect(await page.evaluate(() => getDeck(state.activeDeckId).cards[0].proxy)).toBe(true);
  await page.waitForFunction((id) => getDeck(id)?._saveStatus === 'saved', deckId);
  await page.reload();
  await page.waitForFunction((id) => state.homeLoaded && !!getDeck(id), deckId);
  expect(
    await page.evaluate((id) => [getDeck(id).virtual, getDeck(id).cards[0].proxy], deckId),
  ).toEqual([true, true]);

  await page.evaluate(() => {
    const item = state.collection.items[0];
    openCollectionCardMove({ ...item }, item);
  });
  const picker = page.getByRole('dialog', { name: 'Move to…' });
  await picker.getByRole('button', { name: /Virtual fixture.*Proxies only/ }).click();
  await expect(page.locator('#iacMessage')).toContainText('physical copies will stay');
  await page.locator('#iacOk').click();
  await expect(picker).toHaveCount(0);
  expect(await page.evaluate(id=>[getDeck(id).cards.map(c=>c.proxy),state.collection.items[0].binder],deckId)).toEqual([[true,true],'owned']);
  await page.evaluate((id) => openDeck(id), deckId);
  const actions = page.getByRole('button', { name: 'Deck actions', exact: true });
  await actions.click();
  await page.getByRole('button', { name: /Convert to normal deck/ }).click();
  const conversion=page.locator('#deckConversion');
  await expect(conversion).toContainText('Owned binder');
  await conversion.locator('[data-convert]').click();
  expect(await page.evaluate(() => getDeck(state.activeDeckId).cards[0].proxy)).toBe(true);

  await page.evaluate(() => {
    const deck = getDeck(state.activeDeckId);
    setPlayingProxy(deck, deck.cards[0], false);
  });
  await expect(page.locator('#menuPop')).toBeVisible();
  await page.getByRole('button', { name: /Convert to virtual deck/ }).click();
  const warning = page.getByRole('alertdialog', { name: 'Convert to virtual deck?' });
  await expect(page.locator('#mVirtual .virtual-deck-icon')).toBeVisible();
  await expect(page.locator('#printProxies .proxy-icon')).toBeVisible();
  await expect(warning).toContainText('stay in your collection');
  await warning.locator('.dialog-close').click();
  expect(await page.evaluate(() => getDeck(state.activeDeckId).cards[0].proxy)).toBe(false);
  await expect(page.locator('#menuPop')).toBeVisible();
  await page.getByRole('button', { name: /Convert to virtual deck/ }).click();
  await warning.getByRole('button', { name: 'Convert to virtual', exact: true }).click();
  await expect(page.locator('#deckFormatValue')).toContainText('Virtual');
  expect(await page.evaluate(() => getDeck(state.activeDeckId).cards[0].proxy)).toBe(true);
  expect(await page.evaluate(() => computePlaying().length)).toBe(0);
  expect(await totalOwned(page)).toBe(1);
});

test('Commander maybeboard cards appear in Playing, keep proxy controls and retain ownership when moved or reloaded', async ({
  page,
}) => {
  await page.evaluate(() => {
    const deck = getDeck('a');
    deck.format = 'commander';
    deck.admiral = {
      ...playingCard,
      name: 'Captain',
      type_line: 'Legendary Creature — Wizard',
      proxy: false,
    };
    state.collection.items.push({ ...slimForCollection(deck.admiral), qty: 1, cond: 'NM' });
    state.decksIndex = [deck];
    saveCollection();
    switchPage('search');
    openDeckPickPopup(playingCard, 'maybe');
  });
  await page.locator('#deckPickScrim [data-deck="a"]').click();
  await expect(page.locator('#deckPickScrim')).toHaveCount(0);
  expect(await totalOwned(page)).toBe(2);
  expect(await page.evaluate(() => getDeck('a').maybeboard[0].proxy)).toBe(false);
  await page
    .locator('.app > .app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  await expect(page.locator('[data-binderopen="__playing__"]')).toContainText('2 cards');
  await page.locator('[data-binderopen="__playing__"]').click();
  await expect(page.locator('.col-tile').filter({ hasText: 'Playing Adept' })).toContainText(
    'In Deck A',
  );
  await page.evaluate(() =>
    openCardActionSheet(getDeck('a'), getDeck('a').maybeboard[0], 'maybe', 0),
  );
  const sheet = page.locator('#cardSheetOverlay');
  await expect(sheet.locator('#csProxy')).not.toBeChecked();
  await sheet.locator('#csProxy').check();
  expect(await totalOwned(page)).toBe(2);
  expect(
    await page.evaluate(() => computeWants().find((card) => card.name === playingCard.name)?.qty),
  ).toBe(1);
  expect(
    await page.evaluate(() => computePlaying().some((card) => card.name === playingCard.name)),
  ).toBe(false);
  await sheet.locator('#csProxy').uncheck();
  expect(await totalOwned(page)).toBe(2);
  expect(await page.evaluate(() => computeWants().length)).toBe(0);
  await revealDeckCardActions(page);
  await sheet.locator('#csToMain').click();
  await expect(sheet).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('a').maybeboard.length)).toBe(0);
  await page.evaluate(() => openCardActionSheet(getDeck('a'), getDeck('a').cards[0], 'main', 0));
  await revealDeckCardActions(page);
  await sheet.locator('#csToMaybe').click();
  await expect(sheet).toHaveCount(0);
  expect(await totalOwned(page)).toBe(2);
  expect(await page.evaluate(() => computePlaying().reduce((sum, row) => sum + row.qty, 0))).toBe(
    2,
  );
  await page.evaluate(async () => {
    await persistDeck(getDeck('a'));
    saveCollection();
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => getDeck('a')?.maybeboard?.[0]?.proxy)).toBe(false);
  expect(
    await page.evaluate(() => computePlaying().some((card) => card.name === 'Playing Adept')),
  ).toBe(true);
});

async function addPinnedSearchResult(page, action = 'Add to Deck A') {
  const tile = page.locator('.search-page .sr-tile');
  await expect(tile.locator('.st-body, .st-price, .add-btn, .pair-pop-btn')).toHaveCount(0);
  await tile.locator('img').click({ delay: 560 });
  await page.locator('#srSelFab').click();
  const actions = page.locator('#fabMenu .fab-action');
  await expect(actions.filter({ hasText: /maybeboard/i })).toHaveText(['Add to maybeboard']);
  await actions.filter({ hasText: action }).click();
}

test('pinned search reuses inventory, adds missing copies and sends explicit proxies to Wants', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => {
    state.searchPinnedDeckId = 'a';
    state._pinArm = true;
    switchPage('search');
    state.searchResults = [playingCard];
    state.searchRan = true;
    render();
  });
  await expect(page.locator('#pinnedDeckProxy, .pin-pill')).toHaveCount(0);
  await addPinnedSearchResult(page);
  expect(await totalOwned(page)).toBe(1);
  await addPinnedSearchResult(page);
  expect(await totalOwned(page)).toBe(2);
  await addPinnedSearchResult(page, 'Proxy to Deck A');
  expect(await totalOwned(page)).toBe(2);
  expect(await page.evaluate(() => getDeck('a').cards.map((card) => !!card.proxy))).toEqual([
    false,
    false,
    true,
  ]);
  await page
    .locator('.app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  await expect(page.locator('[data-binderopen="__playing__"]')).toContainText('2 cards');
  await expect(page.locator('[data-binderopen="__wants__"]')).toContainText('1 card');
  await page.locator('[data-binderopen="__playing__"]').click();
  await expect(page.locator('#brandTitle')).toHaveText('Playing');
  await expect(page.locator('.playing-decks')).toContainText(['Deck A', 'Deck A']);
  await expect(page.locator('.playing-decks').first()).toHaveText('In Deck A');
  expect(await page.evaluate(() => computePlaying().reduce((sum, item) => sum + item.qty, 0))).toBe(
    2,
  );
  await page.locator('#colSearchQ').fill('Missing');
  await page.locator('#colSearchQ').press('Enter');
  await expect(page.locator('[data-playing-ci]')).toHaveCount(0);
  await page.locator('#colSearchQ').fill('Playing');
  await page.locator('#colSearchQ').press('Enter');
  await expect(page.locator('[data-playing-ci]')).toHaveCount(2);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/playing-${info.project.name}.png` });
  await page.evaluate(async () => {
    await persistDeck(getDeck('a'));
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => getDeck('a')?.cards[2]?.proxy)).toBe(true);
  expect(await totalOwned(page)).toBe(2);
  expect(errors).toEqual([]);
});

test('Inspiration card add menu animates below the art and saves a single want', async ({ page }, info) => {
  await page.evaluate(() => {
    switchPage('browse');
    state.collection.wantsExclude = [playingCard.name];
    openCardInfo(playingCard);
  });
  const button = page.locator('#cardSheetOverlay .deck-card-heading #ciAdd');
  await button.click({ trial: true });
  const { art, plus } = await button.evaluate((el) => ({
    art: document.querySelector('#ciImg').getBoundingClientRect().toJSON(),
    plus: el.getBoundingClientRect().toJSON(),
  }));
  expect(plus.y).toBeGreaterThanOrEqual(art.y + art.height - 1);
  expect(plus.x).toBeGreaterThan(art.x + art.width / 2);
  expect(plus.width).toBe(plus.height);
  const menu = page.locator('#fabMenu');
  for (let i = 0; i < 2; i++) {
    await button.click();
    await expect(menu.locator('.fab-action-label')).toHaveText([
      'Add to deck…', 'Proxy to deck…', 'Add to collection…', 'Add to Wants',
    ]);
    await expect(menu.locator('.fab-action').first()).toHaveCSS('animation-name', 'fab-action-in');
    await expect(button).toHaveCSS('background-color', await menu.locator('.fab-menu-close').evaluate(
      el => getComputedStyle(el).backgroundColor,
    ));
    if (!i) await page.screenshot({
      path: 'var/previews/inspiration-add-' + info.project.name + '.png',
      animations: 'disabled',
    });
    await menu.getByText('Add to Wants').click();
    await page.locator('#wantListPicker').getByText('All wants').click();
    await expect(button).toBeVisible();
  }
  expect(await page.evaluate(() => computeWants().map((w) => [w.name, w.qty, w.cn]))).toEqual([[card.name, 1, '1']]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('admiral_app:collection')).wantsManual)).toHaveLength(1);
  expect(await totalOwned(page)).toBe(1);
});

test('search deck picker and Card Details switch proxies without duplicating or deleting reused cards', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => {
    switchPage('search');
    openCardInfo(playingCard);
  });
  const sheet = page.locator('#cardSheetOverlay');
  await sheet.locator('#ciAdd').click();
  await page.locator('#fabMenu').getByText('Add to deck…').click();
  await expect(page.locator('#deckPickScrim h4')).toHaveText('Add to deck');
  await expect(page.locator('#dpProxy')).toHaveCount(0);
  await page.locator('#deckPickScrim [data-deck="a"]').click();
  expect(await totalOwned(page)).toBe(1);
  await sheet.locator('#ciAdd').click();
  await page.locator('#fabMenu').getByText('Proxy to deck…').click();
  await expect(page.locator('#deckPickScrim h4')).toHaveText('Proxy to deck');
  await expect(page.locator('#dpProxy')).toHaveCount(0);
  await page.locator('#deckPickScrim [data-deck="b"]').click();
  expect(await totalOwned(page)).toBe(1);
  expect(await page.evaluate(() => computeWants()[0].qty)).toBe(1);
  await page.evaluate(() => closeTopOverlay());
  await expect(sheet).toHaveCount(0);
  await page.evaluate(() => {
    openDeck('b');
    openCardActionSheet(getDeck('b'), getDeck('b').cards[0], 'main', 0);
  });
  await expect(sheet.locator('#csProxy')).toBeChecked();
  await sheet.locator('#csProxy').uncheck();
  expect(await totalOwned(page)).toBe(2);
  expect(await page.evaluate(() => computeWants().length)).toBe(0);
  await sheet.locator('#csProxy').check();
  expect(await totalOwned(page)).toBe(1);
  expect(await page.evaluate(() => state.collection.items[0].binder)).toBe('owned');
  await page.evaluate(() => closeTopOverlay());
  await expect(sheet).toHaveCount(0);
  await page.evaluate(() => {
    switchPage('collection');
    openBinderIn('__wants__');
  });
  // Shift-click selects a range. Enter opens the focused card on both layouts.
  await page.locator('.want-tile').press('Enter');
  await sheet.locator('[data-collection-increase]').click();
  expect(await page.evaluate(() => getDeck('b').cards[0].proxy)).toBe(false);
  expect(await page.evaluate(() => computeWants().length)).toBe(0);
  expect(await totalOwned(page)).toBe(2);
  expect(errors).toEqual([]);
});

test('deck scanner defaults to physical copies, reuses owned cards and supports proxy batches', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Test camera unavailable', 'NotAllowedError');
    };
    const createLog = scannerCreateLog;
    scannerCreateLog = (...args) => (window.playingLog = createLog(...args));
    window.playingDetection = {
      cardId: playingCard.id,
      secondaryId: playingCard.oracle_id,
      cardPresent: true,
      cornersValid: true,
      confidence: 1,
      score: 1,
      thumb: '/icon-192.png',
    };
    switchPage('decks');
  });
  await page.locator('#deckFab').click();
  await page.locator('#fabScanDeck').click();
  await page.evaluate(() => {
    playingLog.append({ ...playingDetection });
    playingLog.append({ ...playingDetection });
  });
  await expect(page.locator('.scanner-detection[data-state="ready"]')).toHaveCount(2);
  const compactHistory = await page.locator('#scannerHistoryButton').isVisible();
  if (compactHistory) await page.locator('#scannerHistoryButton').click();
  await page.locator('#scannerSelectAll').click();
  await page.locator('#scannerAddAll').click();
  await expect(page.locator('#scannerDeckProxy')).not.toBeChecked();
  await page.locator('#scannerDeckPicker [data-scanner-deck="a"]').click();
  await expect(page.locator('#scannerDeckPicker')).toHaveCount(0);
  expect(await totalOwned(page)).toBe(2);
  expect(await page.evaluate(() => computePlaying().reduce((sum, item) => sum + item.qty, 0))).toBe(
    2,
  );
  await page.evaluate(() => playingLog.append({ ...playingDetection }));
  await expect(page.locator('.scanner-detection[data-state="ready"]')).toHaveCount(1);
  await page.locator('#scannerSelectAll').click();
  await page.locator('#scannerAddAll').click();
  await page.locator('#scannerDeckProxy').check();
  await page.locator('#scannerDeckPicker [data-scanner-deck="b"]').click();
  await expect(page.locator('#scannerDeckPicker')).toHaveCount(0);
  expect(await totalOwned(page)).toBe(2);
  expect(await page.evaluate(() => getDeck('b').cards[0].proxy)).toBe(true);
  expect(await page.evaluate(() => computeWants()[0].qty)).toBe(1);
  if (compactHistory) await page.locator('#scannerCameraBack').click();
  await page.locator('#scannerCameraBack').click();
  await expect(page.locator('#cardScannerCamera')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Wants plus lists the deck first and its large image edits the pending printing', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const alternate = {
    ...card,
    id: 'f9bf0b6b-5cb1-4fc7-93b2-2c09e60144ed',
    set: 'new',
    set_name: 'Alternate Set',
    collector_number: '42',
    image_uris: { ...card.image_uris, normal: '/badge-d.png' },
  };
  await page.route('**/api/scryfall/cards/search?**', (route) =>
    route.fulfill({ json: { object: 'list', data: [card, alternate], has_more: false } }),
  );
  await page.evaluate(() => {
    getDeck('a').cards = [playingDeckCopy(playingCard, true)];
    state.collection.items = [];
    state.collection.binders = [
      { id: 'first', name: 'First binder' },
      { id: 'second', name: 'Second binder' },
    ];
    saveCollection();
    switchPage('collection');
    openBinderIn('__wants__');
  });
  await expect(page.locator('.want-have')).toHaveCount(0);
  if (!(await page.locator('.want-tile.csel').count()))
    await page.locator('.want-tile').first().click({delay:560});
  await page.locator('#binderFab').click();
  await page.locator('#fabMenu').getByText('Add one copy…').click();
  const dialog = page.getByRole('dialog', { name: 'Choose destination', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.binder-choice-list button').first()).toHaveAttribute('data-bc-deck', '0');
  await expect(page.locator('#printOverlay')).toHaveCount(0);
  expect(
    (await dialog.locator('.binder-printing-preview img').boundingBox()).width,
  ).toBeGreaterThanOrEqual(130);
  await page.screenshot({ path: `var/previews/wants-binder-${info.project.name}.png` });
  await dialog.locator('.card-transfer-close').click();
  await expect(dialog).toHaveCount(0);
  expect(await totalOwned(page)).toBe(0);
  await expect(page.locator('.want-have')).toHaveCount(0);
  if (!(await page.locator('.want-tile.csel').count()))
    await page.locator('.want-tile').first().click({delay:560});
  await page.locator('#binderFab').click();
  await page.locator('#fabMenu').getByText('Add one copy…').click();
  await dialog.locator('.binder-printing-preview').click();
  await page.locator('#ppClose').click();
  await expect(page.locator('#printOverlay')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await dialog.locator('.binder-printing-preview').click();
  await page
    .getByRole('button', { name: 'Choose Alternate Set printing, number 42', exact: true })
    .click();
  await expect(page.locator('#printOverlay')).toHaveCount(0);
  await expect(dialog.locator('.binder-printing-preview')).toContainText('Alternate Set · #42');
  expect(await totalOwned(page)).toBe(0);
  await dialog.locator('[data-bc="second"]').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => totalOwned(page)).toBe(1);
  expect(await page.evaluate(() => state.collection.items[0])).toMatchObject({
    set: 'new',
    cn: '42',
    binder: 'second',
    qty: 1,
  });
  expect(await page.evaluate(() => getDeck('a').cards[0].proxy)).toBe(false);
  expect(await page.evaluate(() => computeWants().length)).toBe(0);
  expect(await page.evaluate(() => state.screen)).toBe('collection');
  expect(errors).toEqual([]);
});

test('Wants destination dialog works with no binders and stays readable in every color scheme', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.addStyleTag({
    content: '*, *::before, *::after { transition: none !important; animation: none !important; }',
  });
  await page.evaluate(() => {
    getDeck('a').cards = [playingDeckCopy(playingCard, true)];
    state.collection.items = [];
    state.collection.binders = [];
    saveCollection();
    openBinderIn('__wants__');
  });
  await expect(page.locator('.want-have')).toHaveCount(0);
  if (!(await page.locator('.want-tile.csel').count()))
    await page.locator('.want-tile').first().click({delay:560});
  await page.locator('#binderFab').click();
  await page.locator('#fabMenu').getByText('Add one copy…').click();
  const dialog = page.getByRole('dialog', { name: 'Choose destination', exact: true });
  await expect(dialog).toBeVisible();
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
        ({ guild, theme }) => {
          state.guild = guild;
          state.theme = theme;
          applyTheme();
        },
        { guild, theme },
      );
      const samples = await auditContrast(page, '#binderConflict .card-transfer-dialog');
      expect(
        samples.filter((sample) => sample.ratio < sample.minimum),
        `${guild} ${theme}`,
      ).toEqual([]);
    }
  await page.setViewportSize({ width: 320, height: 480 });
  await waitForSheet(dialog);
  await expect(dialog.locator('.card-transfer-actions')).toBeInViewport();
  const heading = await dialog.locator('.transfer-heading').boundingBox();
  await dialog.locator('.card-transfer-body').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  expect(await dialog.locator('.transfer-heading').boundingBox()).toEqual(heading);
  await dialog.getByRole('button', { name: 'No binder', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => totalOwned(page)).toBe(1);
  expect(await page.evaluate(() => state.collection.items[0].binder)).toBe(null);
});

test('missing deck copies are proxies, collection removals update Card Details, and new physical adds remain owned after reload', async ({
  page,
}) => {
  await page.evaluate(() => {
    getDeck('a').cards = [
      { ...playingCard, proxy: false },
      { ...playingCard, proxy: false },
    ];
    getDeck('b').cards = [{ ...playingCard, proxy: true }];
    saveCollection();
    openDeck('a');
    openCardActionSheet(getDeck('a'), getDeck('a').cards[0], 'main', 0);
  });
  await expect(page.locator('#csProxy')).not.toBeChecked();
  expect(await page.evaluate(() => getDeck('a').cards.map((card) => card.proxy))).toEqual([
    false,
    true,
  ]);
  await expect(page.locator('#cardSheetOverlay [data-collection-decrease]')).toHaveCount(0);
  await page.evaluate(() => {
    state.collection.items = [];
    saveCollection();
  });
  await expect(page.locator('#csProxy')).toBeChecked();
  expect(await totalOwned(page)).toBe(0);
  expect(await page.evaluate(() => computeWants()[0].qty)).toBe(3);
  await page.evaluate(() => closeTopOverlay());
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await page.evaluate(() => {
    openAddCardsFor(getDeck('a'));
    state.searchResults = [playingCard];
    state.searchRan = true;
    render();
  });
  await addPinnedSearchResult(page);
  expect(await totalOwned(page)).toBe(1);
  expect(await page.evaluate(() => getDeck('a').cards.map((card) => card.proxy))).toEqual([
    true,
    true,
    false,
  ]);
  await page.evaluate(async () => {
    await Promise.all(state.decksIndex.map((deck) => persistDeck(deck)));
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => getDeck('a')?.cards.map((card) => card.proxy)))
    .toEqual([true, true, false]);
  expect(await page.evaluate(() => getDeck('b').cards[0].proxy)).toBe(true);
  expect(await page.evaluate(() => computeWants()[0].qty)).toBe(3);
});

test('loading an older stored deck assigns available inventory and marks only the missing copies as proxies', async ({
  page,
}) => {
  await page.evaluate(async () => {
    const legacy = {
      id: 'legacy-owned',
      name: 'Legacy deck',
      format: 'modern',
      cards: [{ ...playingCard }, { ...playingCard }],
      maybeboard: [],
    };
    await deckDbPutMany([[LS_PREFIX + 'deck:' + legacy.id, JSON.stringify(legacy)]]);
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => getDeck('legacy-owned')?.cards.map((card) => card.proxy)))
    .toEqual([false, true]);
  expect(await totalOwned(page)).toBe(1);
  expect(await page.evaluate(() => getDeck('legacy-owned').cards[1]._playingMissing)).toBe(true);
  expect(await page.evaluate(() => computeWants()[0].qty)).toBe(1);
});

test('deck search card heading offers physical, proxy and other deck actions', async ({ page }, info) => {
  await page.evaluate(() => {
    state.searchPinnedDeckId = 'a';
    state._pinArm = true;
    switchPage('search');
    state.searchResults = [playingCard];
    state.searchRan = true;
    render();
  });
  await expect(page.locator('#brandTitle .search-deck-subtitle')).toHaveText('Adding for Deck A');
  await page.screenshot({path: 'var/previews/pinned-' + info.project.name + '.png'});
  await page.locator('.search-page .sr-tile img').click();
  const button = page.locator('#ciAdd');
  const menu = page.locator('#fabMenu');
  await button.click();
  await expect(menu.locator('.fab-action-label')).toHaveText(['Add to Deck A', 'Proxy to Deck A', 'Other decks…']);
  await page.screenshot({path: 'var/previews/pinned-menu-' + info.project.name + '.png'});
  const name = await page.locator('#deckCardName').boundingBox();
  const plus = await button.boundingBox();
  if (info.project.name === 'mobile') expect(plus.x).toBeGreaterThanOrEqual(name.x + name.width - 1);
  else expect(plus.y).toBeGreaterThan(name.y + name.height);
  expect(plus.width).toBe(plus.height);
  await expect(menu.locator('.proxy-icon')).toBeVisible();
  await menu.getByText('Add to Deck A').click();
  await expect(menu).toBeHidden();
  await button.click();
  await menu.getByText('Proxy to Deck A').click();
  expect(await page.evaluate(() => getDeck('a').cards.map((c) => c.proxy))).toEqual([false, true]);
  expect(await totalOwned(page)).toBe(1);
  await button.click();
  await menu.getByText('Other decks…').click();
  await expect(page.locator('#deckPickScrim [data-deck="a"]')).toHaveCount(0);
  await page.locator('#deckPickScrim [data-deck="b"]').click();
  await expect(page.locator('#deckPickScrim')).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('b').cards[0].proxy)).toBe(false);
  expect(await totalOwned(page)).toBe(2);
  await page.evaluate(() => closeTopOverlay());
  await page.locator('#unpinBtn').click();
  await expect(page.locator('.search-deck-subtitle')).toHaveCount(0);
});

test('Search automatically loads beyond 300 and keeps the binder selection', async ({page}) => {
  await page.evaluate(async () => {
    switchPage('search');
    document.getElementById('searchName').value = 'Sample';
    state.searchFormat = 'any';
    state.searchSort = 'name';
    state.searchSortDir = 'asc';
    bulkIndexReady = async () => ({ cards: Array.from({length: 307}, (_, i) => ({
      id: playingCard.id, n: 'Sample ' + String(i).padStart(3, '0'),
      tl: playingCard.type_line, st: 'tst', lg: 'legal', ly: 'normal',
    })) });
    newerThanBuildSets = async () => [];
    await runAdvancedSearch();
  });
  const tiles = page.locator('#searchResultsBox .sr-tile');
  await expect(tiles.first()).toBeVisible();
  await tiles.first().click({delay:560});
  await expect(page.locator('#srSelFab')).toBeVisible();
  await expect.poll(async () => {
    await page.evaluate(() => {
      const area = document.querySelector('.search-content');
      area.scrollTop = area.scrollHeight;
    });
    return tiles.count();
  }, {timeout: 15000,intervals:[80,100,150]}).toBe(307);
  await tiles.last().click();
  await expect(page.locator('#srSelFab')).toHaveText('2');
  await page.locator('#srSelFab').click();
  const actions=page.locator('#fabMenu .fab-action');
  await expect(actions.filter({hasText:'Add to deck'})).toBeVisible();
  await actions.filter({hasText:'Add to binder'}).click();
  await page.locator('#acBinder + .nsel-btn').click();
  await page.locator('#nselPop').getByRole('button',{name:'Owned binder',exact:true}).click();
  await page.locator('#acAdd').click();
  await expect.poll(()=>page.evaluate(()=>state.collection.items.filter(c=>c.binder==='owned' && c.name.startsWith('Sample')).length)).toBe(2);
});

test('Search follows live pages on demand, ignores duplicates and stale responses', async ({page}) => {
  await page.evaluate(async () => {
    switchPage('search');
    document.getElementById('searchName').value = 'Live';
    state.searchFormat = 'any';
    localSearchable = () => false;
    resolveLegalSets = async () => {};
    window.liveCalls = [];
    const fetchOther = sfFetch;
    sfFetch = async (url,...args) => {
      if (!url.includes('/cards/search') || !/Live|Fresh|second/i.test(url)) return fetchOther(url,...args);
      if (url.includes('Fresh')) return Response.json({data:[{...playingCard,name:'Fresh'}]});
      window.liveCalls.push(url);
      if (url.endsWith('second')) {
        await new Promise(resolve => {window.finishSecond=resolve});
        return Response.json({data:[{...playingCard,name:'Stale'}]});
      }
      return Response.json({
        data:Array.from({length:100},(_,i)=>({...playingCard,name:'Live '+i})).concat({...playingCard,name:'Live 1'}),
        has_more:true,next_page:'https://api.scryfall.com/cards/search?page=second'
      });
    };
    await runAdvancedSearch();
  });
  await expect(page.locator('#searchResultsBox .sr-tile').first()).toBeVisible();
  expect(await page.evaluate(()=>window.liveCalls.length)).toBe(1);
  await expect.poll(async () => page.evaluate(() => {
    const area=document.querySelector('.search-content');
    area.scrollTop=area.scrollHeight;
    return window.liveCalls.length;
  }),{timeout:8000,intervals:[100]}).toBe(2);
  expect(await page.evaluate(()=>state.searchResults.length)).toBe(100);
  await page.evaluate(async () => {
    document.getElementById('searchName').value = 'Fresh';
    await runAdvancedSearch();
    window.finishSecond();
  });
  await expect(page.locator('#searchResultsBox .sr-tile')).toHaveCount(1);
  await expect(page.locator('#searchResultsBox .sr-tile')).toHaveAttribute('data-name','Fresh');
});

test('virtual conversion uses spare printings and keeps occupied copies in Playing', async ({page})=>{
  await page.evaluate(()=>{
    const d=getDeck('a');
    d.virtual=true;
    d.cards=[{...playingCard,proxy:true},{...playingCard,name:'Different',proxy:true}];
    getDeck('b').cards=[{...playingCard,proxy:false}];
    state.collection.items.push({...state.collection.items[0],set:'alt',cn:'2',foil:true,qty:2});
    saveCollection();
    openDeck('a');
  });
  await page.locator('#dockFilterChev').click();
  await page.locator('[data-cs="df-collection"]').click();
  await page.locator('[data-csopt="df-collection"][data-val="spare"]').click();
  await dismissFilters(page);
  await expect(page.locator('#decklistBox .deck-highlight')).toHaveCount(1);
  await expect(page.locator('#decklistBox .vg-card[data-loc="main"]')).toHaveCount(2);
  await page.evaluate(()=>openCardActionSheet(getDeck('a'),getDeck('a').cards[0],'main',0));
  const proxy=page.locator('#csProxy');
  await expect(proxy).toBeChecked();
  await proxy.scrollIntoViewIfNeeded();
  await proxy.click({force:true});
  await expect(proxy).toBeChecked();
  await expect(page.getByText('This is a virtual deck. All cards must be proxies.')).toBeVisible();
  await page.evaluate(()=>closeTopOverlay());
  await page.getByRole('button',{name:'Deck actions',exact:true}).click();
  await page.locator('#mVirtual').click();
  const dialog=page.locator('#deckConversion');
  await expect(dialog.locator('.conversion-row')).toHaveCount(1);
  await expect(dialog).toContainText('ALT #2 Foil');
  await dialog.locator('[data-plus]').click();
  await expect(dialog.locator('[data-plus]')).toBeDisabled();
  await dialog.locator('[data-convert]').click();
  expect(await page.evaluate(()=>getDeck('a').cards[0])).toMatchObject({proxy:false,_foilPick:true,set:'alt',collector_number:'2'});
  expect(await page.evaluate(()=>getDeck('a').cards[1].proxy)).toBe(true);
  expect(await totalOwned(page)).toBe(3);
  expect(await page.evaluate(()=>computePlaying().map(c=>c.set).sort())).toEqual(['alt','tst']);
  expect(await page.evaluate(()=>state.collection.items.find(c=>c.set==='alt' && c.binder)?.qty)).toBe(1);
});

test('virtual highlighter includes other printings even when the only copy is in Playing', async ({page}) => {
  await page.evaluate(() => {
    const d = getDeck('a');
    d.virtual = true;
    d.cards = [{...playingCard, set:'alt', collector_number:'2', proxy:true}];
    getDeck('b').cards = [{...playingCard, proxy:false}];
    openDeck('a');
  });
  await page.locator('#dockFilterChev').click();
  await page.locator('[data-cs="df-collection"]').click();
  await page.locator('[data-csopt="df-collection"][data-val="owned"]').click();
  await dismissFilters(page);
  await expect(page.locator('#decklistBox .deck-highlight')).toHaveCount(1);
  expect(await page.evaluate(() => deckConversionChoices(getDeck('a')).length)).toBe(0);
  await page.locator('#dockSearchBtn').click();
  await expect(page.locator('#decklistBox .deck-highlight')).toHaveCount(0);
});

test('virtual highlighter distinguishes spare, owned and missing copies without hiding cards',async({page})=>{
  await page.evaluate(()=>{
    const deck=getDeck('a');
    deck.virtual=true;
    deck.cards=['Playing Adept','Spare','Missing'].map(name=>({...playingCard,name,proxy:true}));
    getDeck('b').cards=[{...playingCard,proxy:false}];
    state.collection.items.push({...state.collection.items[0],name:'Spare',set:'alt',cn:'2',foil:true});
    saveCollection();
    openDeck('a');
  });
  for (const [mode,indices] of [['spare',[1]],['owned',[0,1]],['missing',[2]],['',[]]]){
    await page.locator('#dockFilterChev').click();
    await expect(page.locator('#deckFilterBody [title*="not in Playing"]')).toBeVisible();
    await page.locator('[data-cs="df-collection"]').click();
    await page.locator('[data-csopt="df-collection"][data-val="'+mode+'"]').click();
    await dismissFilters(page);
    const tiles=page.locator('#decklistBox .vg-card[data-loc="main"]');
    await expect(tiles).toHaveCount(3);
    const labels=page.locator('#decklistBox .highlight-location');
    if(mode==='spare')await expect(labels).toHaveText(['Binder: Owned binder']);
    else if(mode==='owned'){
      await expect(labels).toHaveCount(2);
      await expect(tiles.locator('.highlight-location').filter({hasText:'Deck: Deck B'})).toHaveCount(1);
    }else await expect(labels).toHaveCount(0);
    await expect.poll(()=>tiles.evaluateAll(items=>items.filter(t=>t.classList.contains('deck-highlight')).map(t=>+t.dataset.idx).sort())).toEqual(indices);
  }
  await expect(page.locator('#dockSearchBtn')).toBeHidden();
});

test('virtual collection filter switches between hiding and marking matches in every view',async({page},info)=>{
  await page.evaluate(()=>{
    const deck=getDeck('a');
    deck.virtual=true;
    deck.cards=['Playing Adept','Missing'].map(name=>({...playingCard,name,proxy:true}));
    getDeck('b').cards=[{...playingCard,proxy:false}];
    state.collection.items.push({...state.collection.items[0],set:'alt',cn:'2',binder:null});
    saveCollection();
    openDeck('a');
  });
  const button=page.locator('#dockFilterChev');
  await button.click();
  await expect(page.locator('.df-compact > :first-child #dfHighlight')).toBeChecked();
  const control=page.locator('[data-cs="df-collection"]');
  await expect(control).toHaveCount(1);
  await control.click();
  await expect(page.locator('[data-csopt="df-collection"]')).toHaveText(['Spare cards','Owned cards','Missing cards','Disable']);
  await page.locator('[data-csopt="df-collection"][data-val="owned"]').click();
  await page.locator('#dfHighlight').uncheck();
  await dismissFilters(page);
  const tiles=page.locator('#decklistBox .vg-card[data-loc="main"]');
  for(const mode of ['grid','text','stack']){
    await page.evaluate(mode=>{setDlView(mode);refreshDecklistBox(getDeck('a'))},mode);
    await expect(tiles).toHaveCount(1);
    await expect(page.locator('#decklistBox .deck-highlight')).toHaveCount(0);
    const label=tiles.locator('.highlight-location');
    await expect(label).toBeVisible();
    await expect(label).toContainText('Deck: Deck B');
    await expect(label).toContainText('Unsorted');
    if(mode==='grid')await tiles.screenshot({path:'var/previews/virtual-location-'+info.project.name+'.png',animations:'disabled'});
  }
  await button.click();
  await expect(page.locator('#dfHighlight')).not.toBeChecked();
  await page.locator('#dfHighlight').check();
  await dismissFilters(page);
  await expect(tiles).toHaveCount(2);
  await expect(page.locator('#decklistBox .deck-highlight')).toHaveCount(1);
});
