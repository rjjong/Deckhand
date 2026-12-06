import { test, expect } from '@playwright/test';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: { items: [], data: [], object: 'list', has_more: false } });
    return url.origin === 'http://127.0.0.1:3100' ? route.continue() : route.abort();
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page.evaluate(async () => {
    state.theme = 'dark';
    state.guild = 'dimir';
    applyTheme();
    state.priceCache = {};
    const make = (id, name, format, updatedAt, price) => {
      const card = {
        id: id + '-card',
        name: name + ' card',
        type_line: 'Artifact',
        image_uris: { normal: '/icon-192.png' },
        legalities: { commander: 'legal', modern: 'legal' },
      };
      state.priceCache[card.name] = { v: price, t: Date.now() };
      return {
        id,
        name,
        format,
        createdAt: 500 - updatedAt,
        updatedAt,
        cards: [card],
        maybeboard: [],
      };
    };
    state.decksIndex = [
      make('alpha', 'Alpha archive', 'commander', 100, 2),
      { ...make('zulu', 'Zulu archive', 'commander', 300, 8), fav: true, folderId: 'legacy' },
      { ...make('beta', 'Beta modern', 'modern', 200, 5), collected: true },
      make('modern', 'Alpha modern', 'modern', 400, 0),
    ];
    state.folders = [
      { id: 'legacy', name: 'Projects', parentId: fmtFolderId('commander'), format: 'commander' },
    ];
    for (const deck of state.decksIndex) await persistDeck(deck);
    for (const deck of state.decksIndex) clearTimeout(saveTimers[deck.id]);
    saveFolders();
    localStorage.setItem(LS_PREFIX + 'decksView', 'list');
    switchPage('decks');
  });
});

async function ids(page, format) {
  return page
    .locator(`[data-deckformat="${format}"] .deck-tile`)
    .evaluateAll((tiles) => tiles.map((tile) => tile.dataset.id));
}

async function sort(page, label) {
  await page.getByRole('button', { name: 'Sort decks', exact: true }).click();
  await page.locator('#tileMenuPop').getByRole('button', { name: label, exact: false }).click();
}

test('overview groups decks by format, includes favorite links and always uses tiles', async ({
  page,
}) => {
  await expect(page.locator('.deck-tile')).toHaveCount(5);
  await expect(page.locator('[data-deckformat]')).toHaveCount(3);
  await expect(
    page.locator(
      '[data-fmtfolder], [data-folder^="__fmt__:"], #folderViewToggle, .deck-grid.as-list',
    ),
  ).toHaveCount(0);
  await expect(page.locator('[data-folder="legacy"]')).toContainText('Projects');
  expect(await ids(page, 'commander')).toEqual(['zulu', 'alpha']);
  expect(await ids(page, 'modern')).toEqual(['modern', 'beta']);
  const toggle = page.locator('[data-deckformat="commander"] [data-deckgroup]');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#deckFormat-commander')).toBeHidden();
  await expect(page.locator('#deckFormat-modern')).toBeVisible();
  await toggle.click();
  await page.locator('#deckFilter').fill('Zulu');
  await expect(page.locator('.deck-tile')).toHaveCount(2);
  await expect(page.locator('[data-deckformat]')).toHaveCount(2);
  await expect(page.locator('[data-id="zulu"]')).toHaveCount(2);
});

test('deck sorting orders each format, updates with cached prices and survives reload', async ({
  page,
}) => {
  await sort(page, 'Name A → Z');
  expect(await ids(page, 'commander')).toEqual(['alpha', 'zulu']);
  await sort(page, 'Modification date: oldest first');
  expect(await ids(page, 'modern')).toEqual(['beta', 'modern']);
  await sort(page, 'Price: low → high');
  expect(await ids(page, 'commander')).toEqual(['alpha', 'zulu']);
  expect(await ids(page, 'modern')).toEqual(['modern', 'beta']);
  await sort(page, 'Price: high → low');
  expect(await ids(page, 'commander')).toEqual(['zulu', 'alpha']);
  expect(await ids(page, 'modern')).toEqual(['beta', 'modern']);
  await page.evaluate(() => {
    state.priceCache['Alpha archive card'] = { v: 20, t: Date.now() };
    paintDeckPrice(getDeck('alpha'));
  });
  await expect.poll(() => ids(page, 'commander')).toEqual(['alpha', 'zulu']);
  await sort(page, 'Name Z → A');
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem(LS_PREFIX + 'deckSort'))),
  ).toEqual({ sort: 'name', sortDir: 'desc' });
  expect(await page.evaluate(() => SYNC_SOURCES.includes('deckSort'))).toBe(true);
  await page.reload();
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page.evaluate(() => switchPage('decks'));
  expect(await ids(page, 'commander')).toEqual(['zulu', 'alpha']);
  await expect(page.locator('.deck-grid.as-list, #folderViewToggle')).toHaveCount(0);
});

test('a saved total survives expired prices and stays visible through all background batches', async ({
  page,
}) => {
  await page.evaluate(async () => {
    const deck = getDeck('alpha');
    const card = { ...deck.cards[0], id: 'expired-price-card', name: 'Expired price card' };
    deck.cards.push(card);
    state.priceCache[card.name] = { v: 3, t: Date.now() };
    await persistDeck(deck);
    paintDeckPrice(deck);
    state.priceCache[card.name].t -= SWR_SERVE + 1000;
    state.priceCache[deck.cards[0].name].t -= PRICE_TTL + 1000;
    localStorage.setItem(LS_PREFIX + 'prices', JSON.stringify(state.priceCache));
  });
  const price = page.locator('[data-deckprice="alpha"]');
  await expect(price).toHaveText('€5.00');
  let releaseExpired;
  let releaseStale;
  const expiredReady = new Promise((resolve) => {
    releaseExpired = resolve;
  });
  const staleReady = new Promise((resolve) => {
    releaseStale = resolve;
  });
  const priceQuery = (request, name) => {
    const url = new URL(request.url());
    return (
      url.pathname === '/api/scryfall/cards/search' &&
      url.searchParams.get('unique') === 'prints' &&
      url.searchParams.get('q')?.includes('!"' + name + '"')
    );
  };
  await page.route('**/api/scryfall/cards/search?**', async (route) => {
    const expired = priceQuery(route.request(), 'Expired price card');
    if (!expired && !priceQuery(route.request(), 'Alpha archive card')) return route.fallback();
    await (expired ? expiredReady : staleReady);
    await route.fulfill({
      json: {
        object: 'list',
        has_more: false,
        data: [
          {
            name: expired ? 'Expired price card' : 'Alpha archive card',
            prices: { eur: expired ? '9' : '12' },
          },
        ],
      },
    });
  });

  await page.reload();
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  const expiredRequest = page.waitForRequest((request) =>
    priceQuery(request, 'Expired price card'),
  );
  await page.evaluate(() => switchPage('decks'));
  await expect(price).toHaveText('€5.00');
  await expiredRequest;
  const staleRequest = page.waitForRequest((request) => priceQuery(request, 'Alpha archive card'));
  releaseExpired();
  await staleRequest;
  await page.evaluate(() => render());
  await expect(price).toHaveText('€5.00');
  await expect(price.locator('.price-ring')).toHaveCount(0);
  releaseStale();
  await expect(price).toHaveText('€21.00');

  await page.evaluate(() => {
    localStorage.removeItem(LS_PREFIX + 'prices');
    localStorage.setItem(SF_COOLDOWN_KEY, String(Date.now() + 60_000));
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page.evaluate(() => switchPage('decks'));
  await expect(price).toHaveText('€21.00');
});

test('custom folders from legacy format folders remain accessible without virtual folder choices', async ({
  page,
}) => {
  await page.locator('[data-folder="legacy"]').click();
  await expect(page.locator('.deck-tile')).toHaveCount(1);
  await expect(page.locator('[data-id="zulu"]')).toBeVisible();
  await page.evaluate(() => switchPage('decks'));
  await page.evaluate(() => openFolderPicker(getDeck('beta')));
  await expect(page.locator('#folderPicker')).toBeVisible();
  await expect(page.locator('[data-fpinto^="__fmt__:"]')).toHaveCount(0);
  await expect(page.locator('[data-fpinto="legacy"]')).toBeVisible();
  await page.locator('#fpCancel').click();
  await expect(page.locator('#folderPicker')).toHaveCount(0);
  await expect(page.locator('.deck-tile')).toHaveCount(5);
});

test('deck overview offers exactly eight deck orders, keeps dates distinct and restores creation sorting', async ({
  page,
}) => {
  const options = [
    ['Name A → Z', ['alpha', 'zulu'], ['modern', 'beta']],
    ['Name Z → A', ['zulu', 'alpha'], ['beta', 'modern']],
    ['Price: low → high', ['alpha', 'zulu'], ['modern', 'beta']],
    ['Price: high → low', ['zulu', 'alpha'], ['beta', 'modern']],
    ['Creation date: oldest first', ['zulu', 'alpha'], ['modern', 'beta']],
    ['Creation date: newest first', ['alpha', 'zulu'], ['beta', 'modern']],
    ['Modification date: oldest first', ['alpha', 'zulu'], ['beta', 'modern']],
    ['Modification date: newest first', ['zulu', 'alpha'], ['modern', 'beta']],
  ];
  await page.getByRole('button', { name: 'Sort decks', exact: true }).click();
  expect(
    await page
      .locator('#tileMenuPop button')
      .evaluateAll((buttons) => buttons.map((b) => b.textContent.replace('✓', '').trim())),
  ).toEqual(options.map(([label]) => label));
  await expect(
    page
      .locator('#tileMenuPop')
      .getByRole('button', { name: 'Modification date: newest first', exact: false }),
  ).toContainText('✓');
  await page.keyboard.press('Escape');
  for (const [label, commander, modern] of options) {
    await sort(page, label);
    expect(await ids(page, 'commander')).toEqual(commander);
    expect(await ids(page, 'modern')).toEqual(modern);
  }
  await sort(page, 'Creation date: newest first');
  await page.reload();
  await expect.poll(() => page.evaluate(() => state.homeLoaded)).toBe(true);
  await page.evaluate(() => switchPage('decks'));
  expect(await ids(page, 'commander')).toEqual(['alpha', 'zulu']);
  expect(await page.evaluate(() => deckSortChoice())).toEqual({ sort: 'created', sortDir: 'desc' });
  await page.getByRole('button', { name: 'Sort decks', exact: true }).click();
  await expect(
    page
      .locator('#tileMenuPop')
      .getByRole('button', { name: 'Creation date: newest first', exact: false }),
  ).toContainText('✓');
});
