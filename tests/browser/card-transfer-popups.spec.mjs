import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { auditContrast } from './helpers/contrast.mjs';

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
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page.locator('.app-navigation').getByRole('button', { name: 'Decks', exact: true }).click();
  await page.evaluate(() => {
    state.guild = 'dimir';
    applyTheme();
    const cards = ['Archive Adept', 'Tidal Mage'].map((name, index) => ({
      id: 'transfer-card-' + index,
      name,
      layout: 'normal',
      type_line: 'Creature — Wizard',
      colors: ['U'],
      color_identity: ['U'],
      cmc: 1,
      set: 'tst',
      collector_number: String(index + 1),
      legalities: { modern: 'legal', commander: 'legal' },
      prices: { eur: '2' },
      image_uris: { small: '/icon-192.png', normal: '/icon-192.png', large: '/icon-192.png' },
    }));
    window.transferDeck = {
      id: 'transfers',
      name: 'Archive of the Tides',
      format: 'modern',
      cards,
      maybeboard: [],
    };
    state.decksIndex = [transferDeck];
    state.activeDeckId = transferDeck.id;
    state.builderTab = 'list';
    state.collection.items = [];
    state.collection.binders = [{ id: 'binder', name: 'Trade binder' }];
    state._otagCache = Object.fromEntries(cards.map((card) => [card.name, []]));
    _bulkIdx = { cards: [], byName: new Map(), tagByOid: new Map(), rulByOid: new Map() };
    cards.forEach((card) => {
      state.priceCache[card.name] = { v: 2, t: Date.now() };
    });
    switchPage('decklist');
  });
});

async function openDeckCard(page) {
  await page.evaluate(() => openCardActionSheet(transferDeck, transferDeck.cards[0], 'main', 0));
  await expect(page.locator('#cardSheetOverlay [data-deck-count]')).toBeVisible();
}

async function expectFits(page, dialog) {
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox(),
    viewport = page.viewportSize();
  expect(bounds.x).toBeGreaterThanOrEqual(15);
  expect(bounds.y).toBeGreaterThanOrEqual(15);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width - 15);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height - 15);
  await expect(dialog).toHaveCSS('border-radius', '22px');
  const heading = await dialog.locator('.transfer-heading').boundingBox();
  await dialog.locator('.card-transfer-body').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  expect(await dialog.locator('.transfer-heading').boundingBox()).toEqual(heading);
  await expect(dialog.locator('.card-transfer-actions')).toBeInViewport();
  await expect(dialog.locator('.card-transfer-close')).toBeInViewport();
}

test('deck quantities sit above collection quantities and edit directly without removing unrelated cards', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDeckCard(page);
  const sheet = page.locator('#cardSheetOverlay');
  const deck = sheet.locator('.deck-card-count');
  const collection = sheet.getByRole('region', { name: 'Collection', exact: true });
  const count = deck.locator('[data-deck-count]');
  await expect(count).toHaveText('1');
  const a = await deck.boundingBox(),
    b = await collection.boundingBox();
  expect(a.y + a.height).toBeLessThanOrEqual(b.y);
  const proxy = collection.getByRole('checkbox', { name: 'Proxy' });
  await expect(proxy).toBeVisible();
  const total = await collection.locator('[data-collection-count]').boundingBox();
  const toggle = await proxy.boundingBox();
  expect(toggle.x).toBeGreaterThan(total.x + total.width);
  expect(Math.abs(toggle.y + toggle.height / 2 - (total.y + total.height / 2))).toBeLessThan(1);
  await expect(collection.getByRole('button', { name: /^In collection/ })).toBeVisible();
  await expect(
    sheet.locator('[data-collection-increase], [data-collection-decrease], #csCollSheet'),
  ).toHaveCount(0);
  for (const n of ['2', '3', '4']) {
    await sheet.locator('#csAddOne').click();
    await expect(count).toHaveText(n);
  }
  await expect(sheet.locator('#csAddOne')).toBeDisabled();
  await expect(page.locator('#csAddSheet')).toHaveCount(0);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/deck-card-quantities-${info.project.name}.png` });
  for (const n of ['3', '2', '1', '0']) {
    await sheet.locator('#csRemove').click();
    await expect(count).toHaveText(n);
  }
  await expect(sheet.locator('#csRemove')).toBeDisabled();
  await expect(sheet).toBeVisible();
  expect(await page.evaluate(() => transferDeck.cards.map((card) => card.name))).toEqual([
    'Tidal Mage',
  ]);
  await expect(sheet.locator('#csChangePrinting, #csToMaybe, #csProxy')).toHaveCount(0);
  await sheet.locator('#csAddOne').click();
  await expect(count).toHaveText('1');
  await expect(sheet.locator('#csChangePrinting')).toBeEnabled();
  expect(await page.evaluate(() => transferDeck.cards.map((card) => card.name))).toEqual([
    'Tidal Mage',
    'Archive Adept',
  ]);
  await sheet.locator('#csProxy').check();
  await expect(count).toHaveText('1');
  expect(await page.evaluate(() => transferDeck.cards[1].proxy)).toBe(true);
  await sheet.locator('#csRemove').click();
  expect(await page.evaluate(() => transferDeck.cards.map((card) => card.name))).toEqual([
    'Tidal Mage',
  ]);
  expect(errors).toEqual([]);
});

test('deck quantity limits include the sideboard, and sideboard edits affect the correct pool', async ({
  page,
}) => {
  await page.evaluate(() => {
    const card = transferDeck.cards[0];
    transferDeck.cards.push({ ...card }, { ...card });
    transferDeck.sideboard = [{ ...card }];
    openCardActionSheet(transferDeck, transferDeck.sideboard[0], 'side', 0);
  });
  const sheet = page.locator('#cardSheetOverlay');
  await expect(sheet.getByRole('group', { name: 'In sideboard', exact: true })).toBeVisible();
  await expect(sheet.locator('[data-deck-count]')).toHaveText('1');
  await expect(sheet.locator('#csAddOne')).toBeDisabled();
  await sheet.locator('#csRemove').click();
  await expect(sheet.locator('[data-deck-count]')).toHaveText('0');
  await expect(sheet.locator('#csAddOne')).toBeEnabled();
  await sheet.locator('#csAddOne').click();
  expect(
    await page.evaluate(() => [
      copiesIn(transferDeck.cards, 'Archive Adept'),
      transferDeck.sideboard.length,
    ]),
  ).toEqual([3, 1]);
});

test('foil-only printing is preselected and locked when adding a search result', async ({page})=>{
  await openDeckCard(page);
  await page.evaluate(()=>openAddToCollection({...transferDeck.cards[0],finishes:['foil'],prints_search_uri:null}));
  await expect(page.locator('#acFoil')).toBeChecked();
  await expect(page.locator('#acFoil')).toBeDisabled();
  await page.locator('#acAdd').click();
  await expect.poll(()=>page.evaluate(()=>state.collection.items[0]?.foil)).toBe(true);
});

test('collection popup retains chosen quantity, finish, condition and binder and fits a small screen', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openDeckCard(page);
  await page.evaluate(() => openAddToCollection(transferDeck.cards[0]));
  await page.locator('#acQplus').click();
  const dialog = page.getByRole('dialog', { name: 'Add to collection', exact: true });
  await expect(dialog.locator('#acQty')).toHaveValue('2');
  await expectFits(page, dialog);
  await page.screenshot({ path: `var/previews/card-transfer-collection-${info.project.name}.png` });
  await page.setViewportSize({ width: 320, height: 480 });
  await expectFits(page, dialog);
  await dialog.locator('#acQplus').click();
  await expect(dialog.locator('#acQty')).toHaveValue('3');
  await dialog.locator('#acCond + .nsel-btn').click();
  await page.locator('#nselPop').getByRole('button', { name: 'Good', exact: true }).click();
  await dialog.locator('#acFoil').check();
  await dialog.locator('#acBinder + .nsel-btn').click();
  await page.locator('#nselPop').getByRole('button', { name: 'Trade binder', exact: true }).click();
  await dialog.locator('#acAdd').click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.items)).toEqual([
    expect.objectContaining({
      name: 'Archive Adept',
      qty: 3,
      foil: true,
      cond: 'GD',
      binder: 'binder',
    }),
  ]);
  expect(await page.evaluate(() => transferDeck.cards.length)).toBe(2);
  expect(errors).toEqual([]);
});

test('Deck card actions and selections add to the same named want list without duplicate copies', async ({page}) => {
  await page.evaluate(() => { state.collection.wantLists = [{id:'test',name:'Picks'}]; });
  await openDeckCard(page);
  await page.locator('#deckCardOptions').click();
  await page.locator('#cardAddWant').click();
  await page.locator('#wantListPicker').getByText('Picks').click();
  await expect.poll(()=>page.evaluate(()=>computeWants('want-list:test').length)).toBe(1);
  await page.evaluate(() => closeTopOverlay());
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await page.evaluate(() => {state._dlSel=new Set(['main:0','main:1']);render()});
  await page.locator('#dockAddCards').click();
  await page.getByRole('dialog',{name:'Selected deck card actions'}).getByText('Add to Wants').click();
  await page.locator('#wantListPicker').getByText('Picks').click();
  await expect.poll(()=>page.evaluate(()=>computeWants('want-list:test').map(row=>row.qty))).toEqual([1,1]);
  expect(await page.evaluate(()=>transferDeck.cards.length)).toBe(2);
});

test('selected deck cards offer move, remove and cancel without Add to collection', async ({
  page,
}) => {
  await page.evaluate(() => {
    state._dlSel = new Set(['main:0', 'main:1']);
    render();
  });
  const fab = page.locator('#dockAddCards');
  await expect(fab).toHaveAccessibleName('2 selected cards');
  await fab.click();
  const selection = page.getByRole('dialog', { name: 'Selected deck card actions' });
  await expect(
    selection.getByRole('button', { name: 'Move to Sideboard', exact: true }),
  ).toBeVisible();
  await expect(selection.getByRole('button', { name: 'Remove cards', exact: true })).toBeVisible();
  await expect(selection.getByRole('button', { name: 'Add to collection' })).toHaveCount(0);
  await selection.getByRole('button', { name: 'Deselect all', exact: true }).click();
  await expect(selection).toHaveCount(0);
  await expect(page.locator('#deckQuickSearch')).toBeVisible();
  expect(await page.evaluate(() => transferDeck.cards.length)).toBe(2);
  expect(await page.evaluate(() => state.collection.items.length)).toBe(0);
});

test('deck quantities and collection popup stay readable in every guild and light or dark mode', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.addStyleTag({
    content: '*, *::before, *::after { transition: none !important; animation: none !important; }',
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
        },
        { guild, theme },
      );
      for (const target of ['deck', 'collection']) {
        if (target === 'deck') {
          await openDeckCard(page);
          await page.locator('.deck-card-summary').scrollIntoViewIfNeeded();
        } else await page.evaluate(() => openAddToCollection(transferDeck.cards[0]));
        let surface = '.card-transfer-dialog';
        if (target === 'deck') surface = '.deck-card-summary';
        const samples = await auditContrast(page, surface);
        expect(samples.length).toBeGreaterThan(2);
        expect(
          samples.filter((sample) => sample.ratio < sample.minimum),
          `${guild} ${theme} ${target}`,
        ).toEqual([]);
        if (target === 'collection') {
          await page.locator('.card-transfer-close').click();
          await expect(page.locator('.card-transfer-dialog')).toHaveCount(0);
        }
        if (target === 'deck') {
          await page.evaluate(() => closeTopOverlay());
          await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
        }
      }
    }
});

test('proxy toggles preserve the card-details scroll position and update ownership in place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.evaluate(() => {
    transferDeck.cards.forEach((card) => {
      card.proxy = false;
    });
    ensurePlayingOwnership(transferDeck, transferDeck.cards);
  });
  await openDeckCard(page);
  const sheet = page.locator('#cardSheetOverlay'),
    content = sheet.locator('main.card-detail'),
    proxy = sheet.locator('#csProxy');
  await expect(proxy).not.toBeChecked();
  await expect(sheet.locator('[data-collection-count]')).toHaveText('1');
  await page.evaluate(() => document.fonts.ready);
  await sheet.locator('#dcImg').evaluate((img) => img.decode());
  await content.evaluate((el) => { el.scrollTop = 100; });
  await proxy.scrollIntoViewIfNeeded();
  const before = await content.evaluate((el) => el.scrollTop);
  expect(before).toBeGreaterThan(50);
  await proxy.check();
  await expect(proxy).toBeChecked();
  await expect(proxy).toBeFocused();
  await expect(sheet.locator('[data-collection-count]')).toHaveText('0');
  expect(
    await page.evaluate(() => computeWants().some((card) => card.name === 'Archive Adept')),
  ).toBe(true);
  expect(await content.evaluate((el) => el.scrollTop)).toBeCloseTo(before, 0);
  await proxy.uncheck();
  await expect(proxy).not.toBeChecked();
  await expect(proxy).toBeFocused();
  await expect(sheet.locator('[data-collection-count]')).toHaveText('1');
  expect(await content.evaluate((el) => el.scrollTop)).toBeCloseTo(before, 0);
  expect(
    await page.evaluate(() => computeWants().some((card) => card.name === 'Archive Adept')),
  ).toBe(false);
});
