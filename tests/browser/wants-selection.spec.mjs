import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { auditContrast } from './helpers/contrast.mjs';

const cards = ['Alpha Adept', 'Beta Mage', 'Gamma Sage'].map((name, index) => ({
  id: 'wants-selection-' + index,
  name,
  set: 'tst',
  collector_number: String(index + 1),
  layout: 'normal',
  type_line: 'Creature — Wizard',
  oracle_text: 'Draw a card.',
  colors: ['U'],
  color_identity: ['U'],
  cmc: 1,
  prices: { eur: '2' },
  legalities: { modern: 'legal', commander: 'legal' },
  image_uris: { small: '/icon-192.png', normal: '/icon-192.png', large: '/icon-192.png' },
}));

test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname === '/api/news') return route.fulfill({ json: { items: [] } });
    if (url.pathname === '/api/scryfall/cards/named') {
      const card = cards.find(
        (card) => card.name === (url.searchParams.get('exact') || url.searchParams.get('fuzzy')),
      );
      if (card) return route.fulfill({ json: card });
    }
    if (url.pathname.startsWith('/api/scryfall/'))
      return route.fulfill({ json: { object: 'list', data: [], has_more: false } });
    return url.origin === 'http://127.0.0.1:3100' ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page
    .locator('.app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  await page.evaluate((cards) => {
    window.wantedFixtures = cards;
    state.guild = 'dimir';
    applyTheme();
    state.decksIndex = [
      {
        id: 'wanted-deck',
        name: 'Wanted deck',
        format: 'modern',
        cards: [
          { ...cards[0], proxy: true },
          { ...cards[0], proxy: true },
        ],
        maybeboard: [],
      },
    ];
    state.collection.items = [
      { name: 'Kept owned card', set: 'tst', cn: '9', qty: 4, cond: 'NM', binder: 'old' },
    ];
    state.collection.binders = [
      { id: 'old', name: 'Old binder' },
      { id: 'target', name: 'Target binder' },
    ];
    state.collection.wantsManual = [
      { ...cards[1], qty: 3 },
      { name: cards[2].name, qty: 1, type_line: cards[2].type_line, img: '/icon-192.png' },
    ];
    state.collection.wantsExclude = [];
    state._otagCache = Object.fromEntries(cards.map((card) => [card.name, []]));
    _bulkIdx = { cards: [], byName: new Map(), tagByOid: new Map(), rulByOid: new Map() };
    saveCollection();
    openBinderIn('__wants__');
  }, cards);
});

async function selectAllWants(page) {
  const first = page.locator('.want-tile').first();
  const box = await first.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 40);
  await page.mouse.down();
  await expect(first).toHaveClass(/csel/);
  await page.mouse.up();
  await chooseWantsAction(page, 'Select all');
}

async function chooseWantsAction(page, action) {
  await page.locator('#binderFab').click();
  await page
    .getByRole('dialog', { name: 'Selected Wants actions' })
    .getByRole('button', { name: action, exact: true })
    .click();
}

test('long-press selects Wants, taps toggle more, Select all counts copies and Back or navigation clears selection', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await expect(page.locator('#wantSelectAll, .wants-select-tools')).toHaveCount(0);
  await expect(page.locator('#binderFab')).toHaveAccessibleName('Add cards to collection');
  const first = page.locator('[data-wn="Alpha Adept"]');
  const box = await first.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 40);
  await page.mouse.down();
  await expect(first).toHaveClass(/csel/);
  await page.mouse.up();
  await expect(page.locator('#binderFab')).toHaveText('2');
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await page.locator('[data-wn="Beta Mage"]').click();
  await expect(page.locator('#binderFab')).toHaveText('5');
  await expect(page.locator('.want-have').first()).toBeHidden();
  await chooseWantsAction(page, 'Select all');
  await expect(page.locator('#binderFab')).toHaveText('6');
  await page.locator('#binderFab').click();
  await expect(page.getByRole('dialog', { name: 'Selected Wants actions' })).toBeVisible();
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/wants-selection-${info.project.name}.png` });
  await page.goBack();
  await expect(page.locator('#fabMenu')).toBeHidden();
  await expect(page.locator('#binderFab')).toHaveText('6');
  await page.goBack();
  await expect(page.locator('#binderFab')).toHaveAccessibleName('Add cards to collection');
  await expect(page.locator('#brandTitle')).toHaveText('Wants');
  await selectAllWants(page);
  await page.evaluate(() => openBinderIn('__all__'));
  expect(await page.evaluate(() => state.wantSel)).toBe(null);
  await page.evaluate(() => openBinderIn('__wants__'));
  await expect(page.locator('#binderFab')).toHaveAccessibleName('Add cards to collection');
  expect(errors).toEqual([]);
});

test('bulk removal confirms, dismisses selected Wants and survives reload without removing owned or deck copies', async ({
  page,
}) => {
  await selectAllWants(page);
  await chooseWantsAction(page, 'Remove from Wants');
  await expect(page.locator('#inAppConfirm')).toContainText(
    'deck contents and owned cards will stay unchanged',
  );
  await page.locator('#iacCancel').click();
  await expect(page.locator('.want-tile')).toHaveCount(3);
  await chooseWantsAction(page, 'Remove from Wants');
  await page.locator('#iacOk').click();
  await expect(page.locator('.want-tile')).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('wanted-deck').cards.length)).toBe(2);
  expect(await page.evaluate(() => getDeck('wanted-deck').cards.every((card) => card.proxy))).toBe(
    true,
  );
  expect(await page.evaluate(() => state.collection.items[0].qty)).toBe(4);
  await page.evaluate(async () => {
    await persistDeck(getDeck('wanted-deck'));
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => getDeck('wanted-deck')?.cards[0]._wantsDismissed))
    .toBe(true);
  expect(await page.evaluate(() => computeWants().length)).toBe(0);
  await page.evaluate(() =>
    addCardToDeckValidated(getDeck('wanted-deck'), getDeck('wanted-deck').cards[0]),
  );
  expect(await page.evaluate(() => computeWants()[0].qty)).toBe(1);
});

test('bulk binder addition uses the displayed quantities and Cancel does not acquire cards', async ({
  page,
}) => {
  await selectAllWants(page);
  await chooseWantsAction(page, 'Add to binder…');
  const dialog = page.getByRole('dialog', { name: 'Choose binder', exact: true });
  await expect(dialog).toContainText('6 cards');
  await dialog.locator('#bcCancel').click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => state.collection.items.length)).toBe(1);
  await chooseWantsAction(page, 'Add to binder…');
  await dialog.locator('[data-bc="target"]').click();
  await expect(page.locator('.want-tile')).toHaveCount(0);
  const inventory = await page.evaluate(() =>
    state.collection.items
      .filter((card) => card.binder === 'target')
      .map((card) => [card.name, card.qty])
      .sort(),
  );
  expect(inventory).toEqual([
    ['Alpha Adept', 2],
    ['Beta Mage', 3],
    ['Gamma Sage', 1],
  ]);
  expect(await page.evaluate(() => getDeck('wanted-deck').cards.length)).toBe(2);
  expect(
    await page.evaluate(() => getDeck('wanted-deck').cards.every((card) => card.proxy === false)),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => state.collection.items.find((card) => card.name === 'Kept owned card').qty,
    ),
  ).toBe(4);
});

test('failed bulk lookups remain selected and the selection menu fits small screens and every color scheme', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.route('**/api/scryfall/cards/named?exact=Gamma%20Sage', (route) =>
    route.fulfill({ status: 404, json: { object: 'error', details: 'Not found' } }),
  );
  await selectAllWants(page);
  await page.setViewportSize({ width: 320, height: 480 });
  await page.locator('#binderFab').click();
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
        ({ guild, theme }) => {
          state.guild = guild;
          state.theme = theme;
          applyTheme();
        },
        { guild, theme },
      );
      const samples = await auditContrast(page, '#fabMenu');
      expect(
        samples.filter((sample) => sample.ratio < sample.minimum),
        `${guild} ${theme}`,
      ).toEqual([]);
    }
  await expect(page.getByRole('button', { name: 'Remove from Wants' })).toBeInViewport();
  await page.getByRole('button', { name: 'Add to binder…' }).click();
  await page.locator('#binderConflict [data-bc="target"]').click();
  await expect(page.locator('.want-tile')).toHaveCount(1);
  await expect(page.locator('#binderFab')).toHaveText('1');
  await expect(page.locator('[data-wn="Gamma Sage"]')).toHaveClass(/csel/);
  await chooseWantsAction(page, 'Deselect all');
  await expect(page.locator('#binderFab')).toHaveAccessibleName('Add cards to collection');
});
