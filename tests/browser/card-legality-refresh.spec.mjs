import { test, expect } from '@playwright/test';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { collationTrimatrix, previewEraTrimatrix } from '../fixtures/collation-trimatrix.mjs';

test.beforeEach(async ({ page }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/assets/scanner/')) return r.abort();
    if (u.pathname.startsWith('/api/'))
      return r.fulfill({ json: { object: 'list', data: [], items: [], has_more: false } });
    return u.origin === 'http://127.0.0.1:3100' ? r.continue() : r.abort();
  });
  await page.goto('/');
  await page.waitForFunction(() => state.homeLoaded);
  await page.clock.setFixedTime(Date.parse('2026-11-23T12:00:00Z'));
});
async function seedDeck(page, format) {
  await page.evaluate(
    async ({ old, format }) => {
      _fmtLegMem = null;
      localStorage.setItem(
        LS_PREFIX + 'fmtLeg',
        JSON.stringify({ [old.name]: [Date.now() - 3600000, 'nnnnnnnnn'] }),
      );
      _bulkIdx = {
        byName: new Map([
          [old.name.toLowerCase(), { n: old.name, lg: 'not_legal', lx: 'nnnnnnnnn' }],
        ]),
        hasLx: true,
        cards: [],
        rulByOid: new Map(),
        tagByOid: new Map(),
      };
      state.cmdrBans = { t: Date.now(), names: [] };
      state.setsResolved = true;
      state.allSetsRaw = [];
      autoSets.previewMeta = {};
      const deck = {
        id: 'stale-legality',
        name: 'Released cards',
        format,
        cards: [old],
        maybeboard: [],
        ...(format === 'commander'
          ? {
              admiral: {
                ...old,
                id: 'commander',
                name: 'Test Captain',
                type_line: 'Legendary Creature — Human',
                set: 'tst',
                legalities: { commander: 'legal' },
              },
            }
          : {}),
      };
      state.decksIndex = [deck];
      state.activeDeckId = deck.id;
      state.builderTab = 'list';
      await persistDeck(deck);
      switchPage('decklist');
    },
    { old: previewEraTrimatrix(), format },
  );
}

for (const format of ['commander', 'modern']) {
  test(`${format} deck automatically repairs preview-era Collation Trimatrix legality and keeps the fix across reloads`, async ({
    page,
  }) => {
    let lookups = 0;
    await page.route('**/api/scryfall/cards/collection', (r) => {
      lookups++;
      const names = r
        .request()
        .postDataJSON()
        .identifiers.map((c) => c.name);
      expect(names).toEqual(['Collation Trimatrix']);
      return r.fulfill({ json: { object: 'list', data: [collationTrimatrix], not_found: [] } });
    });
    await seedDeck(page, format);
    const warning =
      format === 'commander' ? "Collation Trimatrix isn't legal" : 'Not legal in Modern';
    await page.getByRole('button', { name: 'Deck actions', exact: true }).click();
    await expect(page.locator('#deckIssueText')).toContainText(warning);
    await expect(page.locator('#deckIssueText')).not.toContainText(warning, { timeout: 10000 });
    await expect(page.locator('#decklistBox .vg-illegal')).toHaveCount(0);
    expect(lookups).toBe(1);
    expect(await page.evaluate((fmt) => liveLegality('Collation Trimatrix', fmt), format)).toBe(
      'legal',
    );
    await page.reload();
    await page.waitForFunction(() => state.homeLoaded);
    await page.evaluate(() => openDeck('stale-legality'));
    await page.getByRole('button', { name: 'Deck actions', exact: true }).click();
    await expect(page.locator('#deckIssueText')).not.toContainText(warning);
    await expect(page.locator('#decklistBox .vg-illegal')).toHaveCount(0);
    expect(lookups).toBe(1);
  });
}

test('card-details legality refresh bypasses stale local card data and updates the shared deck cache', async ({
  page,
}) => {
  let lookups = 0;
  await page.route('**/api/scryfall/cards/named?**', (r) => {
    lookups++;
    return r.fulfill({ json: collationTrimatrix });
  });
  const result = await page.evaluate(async (old) => {
    window.localLegalityReads = 0;
    _bulkNamedServe = async () => {
      localLegalityReads++;
      return Response.json(old);
    };
    state.cmdrBans = { t: Date.now(), names: [] };
    _fmtLegMem = null;
    localStorage.removeItem(LS_PREFIX + 'fmtLeg');
    const grid = document.createElement('div');
    grid.id = 'testLegalityGrid';
    document.body.appendChild(grid);
    await _legBlockRefresh(grid.id, old);
    return {
      localReads: localLegalityReads,
      commander: commanderVerdict(old),
      modern: fmtVerdict(old, 'modern'),
    };
  }, previewEraTrimatrix());
  expect(result).toEqual({ localReads: 0, commander: 'legal', modern: 'legal' });
  expect(lookups).toBe(1);
  await expect(
    page
      .locator('#testLegalityGrid .leg-row')
      .filter({ has: page.getByText('Commander', { exact: true }) })
      .locator('.leg-chip'),
  ).toHaveText('Legal');
});

test('legality grids immediately reuse the canonical result already fetched for a deck', async ({
  page,
}) => {
  let requests = 0;
  await page.route('**/api/scryfall/cards/named?**', (r) => {
    requests++;
    return r.fulfill({ json: collationTrimatrix });
  });
  await page.evaluate(
    ({ old, current }) => {
      rememberFormatLegality(current);
      _legLiveCache.set(old.name, old.legalities);
      const grid = document.createElement('section');
      grid.id = 'cachedGrid';
      grid.innerHTML = legalityBlockHtml(old);
      document.body.appendChild(grid);
    },
    { old: previewEraTrimatrix(), current: collationTrimatrix },
  );
  await expect(
    page
      .locator('#cachedGrid .leg-row')
      .filter({ has: page.getByText('Commander', { exact: true }) })
      .locator('.leg-chip'),
  ).toHaveText('Legal');
  expect(requests).toBe(0);
});

test('Search reveals a newly legal card automatically when its old legality refresh completes', async ({
  page,
}) => {
  await page.route('**/api/scryfall/cards/collection', (r) =>
    r.fulfill({ json: { object: 'list', data: [collationTrimatrix], not_found: [] } }),
  );
  await page.evaluate((old) => {
    _fmtLegMem = null;
    localStorage.removeItem(LS_PREFIX + 'fmtLeg');
    _bulkIdx = {
      byName: new Map([
        [old.name.toLowerCase(), { n: old.name, lg: 'not_legal', lx: 'nnnnnnnnn' }],
      ]),
      hasLx: true,
      cards: [],
      rulByOid: new Map(),
      tagByOid: new Map(),
    };
    state.cmdrBans = { t: Date.now(), names: [] };
    state.setsResolved = true;
    state.searchFormat = 'commander';
    state.searchResults = [old];
    state.searchRan = true;
    state.searching = false;
    state.searchName = old.name;
    state.searchPinnedDeckId = null;
    state.searchShowOffColor = false;
    switchPage('search');
    renderSearchResultsBox();
  }, previewEraTrimatrix());
  await expect(page.locator('#searchResultsBox .sr-tile')).toHaveCount(0);
  await expect(page.locator('#searchResultsBox .sr-tile')).toHaveCount(1, { timeout: 10000 });
  await expect(page.locator('#searchResultsBox .sr-tile')).toHaveAttribute(
    'data-name',
    encodeURIComponent('Collation Trimatrix'),
  );
});
