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
  await page.getByRole('button', { name: /^Sort decks(?:$|:)/ }).click();
  await page.locator('#tileMenuPop').getByRole('button', { name: label, exact: false }).click();
}

test('dismissing a deck editor saves valid edits and ignores a blank name or an unfinished duplicate', async ({page}) => {
  const editor = page.locator('#deckTileEdit');
  const open = async (mode) => {
    await page.evaluate(value => openDeckTileEdit(getDeck('alpha'), value), mode);
    await expect(editor).toBeVisible();
  };
  await open('rename');
  await editor.locator('#deckTileName').fill('Edited archive');
  await editor.locator('.card-transfer-close').click();
  await expect(editor).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('alpha').name)).toBe('Edited archive');

  await open('rename');
  await editor.locator('#deckTileName').fill('   ');
  await expect(editor.getByRole('button', {name: /^(Save|Cancel)$/})).toHaveCount(0);
  await editor.locator('.card-transfer-close').click();
  await expect(editor).toHaveCount(0);
  expect(await page.evaluate(() => getDeck('alpha').name)).toBe('Edited archive');

  await open('duplicate');
  await editor.locator('#deckTileName').fill('Do not create');
  await editor.locator('.card-transfer-close').click();
  await expect(editor).toHaveCount(0);
  expect(await page.evaluate(() => state.decksIndex.length)).toBe(4);
});

test('deck format headings stay at the title while their tiles scroll', async ({page})=>{
  await page.evaluate(()=>{
    state.decksIndex=Array.from({length:88},(_,i)=>({
      ...state.decksIndex[0],id:'tile'+i,name:'Deck '+i,format:i<44?'commander':'modern',fav:false,
    }));
    render();
  });
  const heading=page.locator('[data-deckformat="commander"] .section-label');
  const toggle=heading.getByRole('button');
  const title=await page.locator('.app-header').boundingBox();
  const edge=title.y+title.height;
  const resting=(await heading.boundingBox()).y;
  expect(resting).toBeGreaterThan(edge);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  expect((await heading.boundingBox()).y).toBeCloseTo(resting,0);
  await toggle.click();
  await heading.evaluate(el=>el.closest('.tab-viewport').scrollTop=960);
  expect((await heading.boundingBox()).y).toBeCloseTo(edge,0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  const next=page.locator('[data-deckformat="modern"]');
  // The section may start between two whole pixels on a fractional grid.
  expect(Math.abs((await next.boundingBox()).y-edge)).toBeLessThan(1);
  const label=await next.locator('.section-label').boundingBox();
  expect(label.y).toBeCloseTo(edge,0);
  const first=next.locator('.deck-tile').first();
  await expect(first).toBeInViewport();
  expect((await first.boundingBox()).y).toBeGreaterThanOrEqual(label.y+label.height);
});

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
  await expect(page.locator('[data-folder="legacy"]')).toHaveCount(0);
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

test('mobile deck library can hide format groups and restore them', async ({page},info) => {
  test.skip(info.project.name !== 'mobile');
  for (const label of ['None','Format']) {
    await page.locator('#deckLibraryGroupBtn').click();
    await page.locator('#tileMenuPop button').filter({hasText:label}).click();
    await expect(page.locator('.deck-grid').first()).toBeVisible();
    if (label === 'None') await expect(page.locator('.deck-format-group')).toHaveCount(0);
    else await expect(page.locator('.deck-format-group').first()).toBeVisible();
  }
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

test('deck price follows each printing, finish and copy after a printing change',async({page})=>{
  const totals=await page.evaluate(()=>{
    const d=getDeck('alpha');
    const card=d.cards[0];
    const before=libraryDeckPrice(d);
    const chosen={...card,id:'selected',pin:1,prices:{eur:'4.25',eur_foil:'11'}};
    d.cards=[chosen,{...chosen,_foilPick:true},card,card];
    const after=libraryDeckPrice(d);
    const summary=deckSummaryPriceHtml(d);
    d.cards[1]={...chosen,id:'regular',prices:{eur:'1.25'}};
    return [before,after,summary,libraryDeckPrice(d)];
  });
  expect(totals).toEqual([2,19.25,'€19.25',9.5]);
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

test('a deck from a legacy folder opens directly from its format and favorites', async ({page})=>{
  for (const section of ['commander', 'favorites']) {
    await page.locator(`[data-deckformat="${section}"] [data-id="zulu"]`).click();
    await expect(page.locator('#brandTitle')).toContainText('Zulu archive');
    await page.evaluate(() => switchPage('decks'));
    await expect(page.locator('.deck-tile')).toHaveCount(5);
  }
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
  await page.getByRole('button', { name: /^Sort decks(?:$|:)/ }).click();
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
  await page.getByRole('button', { name: /^Sort decks(?:$|:)/ }).click();
  await expect(
    page
      .locator('#tileMenuPop')
      .getByRole('button', { name: 'Creation date: newest first', exact: false }),
  ).toContainText('✓');
});
