import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { markCurrentReleaseSeen } from './helpers/version.mjs';

const cards = [
  ['Deck Leader', 'Legendary Creature', 'legal'],
  ['Partner Leader', 'Legendary Creature', 'legal'],
  ['Copper Myr', 'Artifact Creature', 'legal'],
  ['Test Spell', 'Instant', 'not_legal'],
  ['Test Companion', 'Creature', 'legal'],
  ['Sideboard Spell', 'Sorcery', 'legal'],
  ['Front Spell // Back Spell', 'Instant', 'legal'],
].map(([name, type_line, commander], index) => ({
  id: 'shared-' + index,
  name,
  type_line,
  cmc: index,
  legalities: { commander },
  image_uris:
    index === 2
      ? { normal: '/missing-shared-art.png', large: '/icon-192.png', art_crop: '/icon-192.png?cover=myr' }
      : { normal: '/icon-192.png' },
}));
cards[6].card_faces = [
  { name: 'Front Spell', type_line: 'Instant', image_uris: cards[6].image_uris },
  { name: 'Back Spell', type_line: 'Instant', image_uris: cards[6].image_uris },
];
delete cards[6].image_uris;

test.beforeEach(async ({ page, baseURL }) => {
  await markCurrentReleaseSeen(page);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/assets/scanner/')) return route.abort();
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({ json: { object: 'list', data: [], items: [], has_more: false } });
    return url.origin === baseURL ? route.continue() : route.abort();
  });
});

async function chooseSharedView(view, name) {
  const button = view.locator('.app-titlebar .deck-view-segments').getByRole('button',{name,exact:true});
  if (await button.isVisible()) {
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed','true');
    return;
  }
  await view.locator('.deck-view-picker summary').click();
  await view.getByRole('menuitemradio', { name: new RegExp('^' + name) }).click();
}

async function sharedAction(page, text) {
  await page.getByRole('button', { name: 'Shared deck actions', exact: true }).click();
  return page
    .getByRole('dialog', { name: 'Shared deck actions' })
    .getByRole('button', { name: text, exact: true });
}

test('shared deck headings pin below the title and tabs without exposing edit controls',async({page},info)=>{
  await page.goto('/');
  await page.waitForFunction(()=>state.homeLoaded);
  await page.evaluate(()=>{
    setDlView('grid');
    const cards=Array.from({length:60},(_,i)=>'Sample '+i);
    const maybe=cards.map(name=>'Maybe '+name);
    for(const name of [...cards,...maybe])state.priceCache[name]={v:1,t:Date.now()};
    openSharedDeck({n:'Shared',f:'modern',c:cards,m:maybe,s:[]});
  });
  const view=page.locator('#sharedDeck');
  await expect(view.locator('[data-deck-step]')).toHaveCount(0);
  const heading=view.locator('.shared-deck-group .cat-head').first();
  await expect(heading).toBeVisible();
  await expect(heading.locator('.n')).toBeVisible();
  await expect(heading.locator('.cat-price')).toBeVisible({visible:info.project.name==='mobile'});
  const gap = await heading.evaluate(el=>{
    const root=el.closest('#sharedDeck');
    root.querySelector('main').scrollTop+=el.getBoundingClientRect().top+900;
    const bottom=Math.max(...['.app-titlebar','.builder-tabs'].map(sel=>root.querySelector(sel)?.getBoundingClientRect().bottom || 0));
    return el.getBoundingClientRect().top-bottom;
  });
  expect(gap).toBeCloseTo(0,0);
  const edge=(await heading.boundingBox()).y;
  await heading.click();
  await expect(view.locator('.shared-deck-group .cat-body').first()).toBeHidden();
  const next=view.locator('.shared-deck-group').nth(1);
  await expect.poll(async()=> (await next.locator('.cat-head').boundingBox()).y).toBeCloseTo(edge,0);
  const first=next.locator('.vg-card').first();
  await expect(first).toBeInViewport();
  const label=await next.locator('.cat-head').boundingBox();
  expect((await first.boundingBox()).y).toBeGreaterThanOrEqual(label.y+label.height);
});

test('a shared link downloads the default decklist before loading and shows aligned card art', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.waitForFunction(() => state.homeLoaded);
  const link = await page.evaluate(
    (cards) =>
      buildShareUrl(
        deckSharePayload({
          name: 'Shared fixture',
          format: 'commander',
          admiral: cards[0],
          partner: cards[1],
          cards: [cards[2], cards[2], cards[3], cards[6]],
          maybeboard: [cards[4], cards[5]],
          companion: cards[4].name,
          description: 'A shared snapshot',
          changelog: [{type:'add',name:cards[2].name,ts:Date.now(),reason:'Private note',card:cards[2]}],
          coverArt: {name: cards[2].name},
          bracket: 5,
        }),
        'Riley',
      ),
    cards,
  );
  let allowLookup;
  const lookupReady = new Promise((resolve) => {
    allowLookup = resolve;
  });
  await page.route('**/missing-shared-art.png', (route) => route.fulfill({ status: 404 }));
  await page.route('**/api/scryfall/cards/named?exact=Test%20Spell', (route) =>
    route.fulfill({ json: cards[3] }),
  );
  await page.route('**/api/scryfall/cards/collection', async (route) => {
    await lookupReady;
    const names = route
      .request()
      .postDataJSON()
      .identifiers.map((item) => item.name);
    await route.fulfill({
      json: {
        data: cards.filter(
          (card) => card !== cards[3] && names.includes(card.card_faces?.[0]?.name || card.name),
        ),
      },
    });
  });
  await page.goto(link);
  const view = page.locator('#sharedDeck');
  await expect(view.locator('.app-titlebar .deck-title-subtitle')).toHaveText('Commander · Riley · 6 / 100');
  await expect(view).not.toContainText('Read-only deck');
  await expect(view.locator('.deck-overview, .dl-desc-text')).toHaveCount(0);
  await expect(view.locator('.deck-banner')).toBeVisible();
  await expect(view).toContainText('Loading card images');
  await expect(view.locator('#sharedCommandZone')).toBeHidden();
  await expect(view.locator('.shared-deck-card, .shared-deck-placeholder')).toHaveCount(0);
  const save = await sharedAction(page, 'Save a copy');
  await expect(save).toBeEnabled();
  const downloadEvent = page.waitForEvent('download');
  await save.click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('Shared fixture.txt');
  expect(await readFile(await download.path(), 'utf8')).toBe(
    [
      'Deck Leader',
      'Partner Leader',
      '2 Copper Myr',
      'Test Spell',
      'Front Spell // Back Spell',
      '',
      'Maybeboard',
      '1 Sideboard Spell',
      '',
      'Companion',
      '1 Test Companion',
    ].join('\n'),
  );
  expect(await page.evaluate(() => state.decksIndex.length)).toBe(0);
  allowLookup();
  await expect(view.locator('.bracket-details:visible')).toHaveText('Bracket 5');
  await expect(view.locator('.ov-title .deck-title-colors svg').first()).toBeVisible();
  await expect(view.locator('.deck-banner .pips-mini, .deck-banner .deck-title-count')).toHaveCount(0);
  await expect(view.locator('#deckBracket')).toHaveCount(0);
  await expect(view.locator('#sharedCommandZone .leader-row')).toBeVisible();
  await expect(
    view.getByRole('group', { name: 'Companion' }).getByRole('button', { name: 'Test Companion' }),
  ).toBeVisible();
  await expect(view.locator('#sharedDeckGroups .cat-head')).toHaveText([
    'Creatures2▾',
    'Instants2▾',
    'Maybeboard1▾',
  ]);
  await expect(view.locator('#sharedDeckActions')).toBeEnabled();
  await expect(view.locator('#sharedDeckGroups').getByRole('button', { name: cards[6].name })).toBeVisible();
  await expect(view.locator('#dockAddCards, #pairAddBtn, #descAddBtn')).toHaveCount(0);
  await expect(view.locator('#sharedDeckGroups .cat-group')).toHaveCount(3);
  await chooseSharedView(view, 'Tiles');
  const original = page.viewportSize();
  for (const width of [320, original.width]) {
    await page.setViewportSize({ width, height: original.height });
    await expect(view.locator('main .deck-search-field')).toBeVisible();
    const title = await view.locator('.app-titlebar').boundingBox();
    const searchBar = await view.locator('.deck-search-field').boundingBox();
    const decklist = await view.locator('main').boundingBox();
    if (width >= 1000) {
      await expect(view.locator('.app-titlebar .deck-view-segments')).toBeVisible();
      await expect(view.locator('.deck-view-picker, .app-titlebar input[type=search]')).toHaveCount(0);
      await expect(view.locator('.deck-banner h1')).toHaveText('Shared fixture');
      await expect(view.locator('.deck-banner-description')).toHaveText('A shared snapshot');
      await expect(view.locator('.deck-banner :is(textarea, input, button:not(.bracket-details, .deck-banner-warning))')).toHaveCount(0);
      await expect(view.getByRole('button',{name:'View format violations'})).toBeVisible();
      await expect(view.locator('.deck-banner-image')).toHaveAttribute('src', '/icon-192.png?cover=myr');
      await expect(view.locator('.deck-banner-image')).toBeVisible();
      const banner = await view.locator('.deck-banner').boundingBox();
      expect(banner.width).toBeCloseTo(decklist.width,0);
      expect(banner.y).toBeCloseTo(title.y,0);
      expect(searchBar.y).toBeGreaterThanOrEqual(banner.y + banner.height);
      const listToggle = view.getByRole('button',{name:'Deck List',exact:true});
      const toggleBox = await listToggle.boundingBox();
      expect(searchBar.y + searchBar.height/2).toBeCloseTo(toggleBox.y + toggleBox.height/2,0);
      await page.screenshot({path:'var/previews/shared-banner.png'});
      await listToggle.click();
      await expect(view.locator('#sharedLayout')).toBeHidden();
      await expect(view.locator('#sharedStats')).toBeVisible();
      await listToggle.click();
      await expect(view.locator('#sharedLayout')).toBeVisible();
      await view.locator('main').evaluate(el => el.scrollTop = 500);
      await expect.poll(async()=> (await view.locator('.deck-search-field').boundingBox()).y).toBeLessThan(0);
      expect(searchBar.x).toBeGreaterThan(width / 2);
      await page.keyboard.press('Control+f');
      await expect(view.locator('input[type=search]')).toBeFocused();
    } else {
      await expect(view.getByRole('tab')).toHaveCount(2);
      for(const name of ['Decklist','Stats'])
        await expect(view.getByRole('tab',{name}).locator('svg')).toBeVisible();
      const banner = await view.locator('#sharedDeckCards .deck-banner').boundingBox();
      expect(banner.y).toBeCloseTo(title.y,0);
      expect(banner.width).toBeCloseTo(width,0);
      expect(searchBar.y).toBeGreaterThan(banner.y + banner.height);
      await expect(view.locator('.app-titlebar')).toHaveCSS('border-bottom-width', '1px');
      await page.evaluate(width => {
        state.guild = 'golgari';
        state.theme = width === 320 ? 'light' : 'dark';
        applyTheme();
      }, width);
      const controls = await view.locator('.deck-controls').boundingBox();
      const tabs = await view.locator('.builder-tabs').boundingBox();
      expect(controls.y + controls.height).toBeCloseTo(tabs.y + tabs.height, 0);
      const backdrop = await view.locator('.deck-controls').evaluate(el => {
        const glass = getComputedStyle(el, '::before');
        const alpha = node => {
          const ctx = document.createElement('canvas').getContext('2d');
          ctx.fillStyle = node.backgroundColor;
          ctx.fillRect(0, 0, 1, 1);
          return ctx.getImageData(0, 0, 1, 1).data[3] / 255;
        };
        return {top: parseFloat(glass.top), glass: alpha(glass),
          field: alpha(getComputedStyle(document.querySelector('#sharedDeck .deck-search-field')))};
      });
      expect(backdrop.top).toBeCloseTo(-title.height, 0);
      expect(backdrop.glass).toBeGreaterThanOrEqual(0.59);
      expect(backdrop.field).toBeGreaterThan(0.7);
      await view.locator('main').evaluate(el => el.scrollTop = 500);
      await expect.poll(async()=> (await view.locator('.deck-search-field').boundingBox()).y).toBeLessThan(0);
      await page.screenshot({path: 'var/previews/shared-scroll-' + width + '.png'});
      await view.locator('main').evaluate(el => el.scrollTop = 0);
      await expect(view.locator('.deck-controls')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    }
    const stats = view.locator('#sharedStats');
    if (width < 1000) {
      await view.getByRole('tab',{name:'Decklist'}).press('ArrowRight');
      await expect(view.getByRole('tab',{name:'Stats'})).toHaveAttribute('aria-selected', 'true');
      await expect(view.locator('.deck-search-field')).toBeHidden();
    } else {
      await expect(view.getByRole('tab')).toHaveCount(0);
      await expect(stats.locator('.recent-change:visible')).toContainText(cards[2].name);
      await expect(stats.locator('.stats-history')).not.toContainText('Private note');
      await expect(stats.locator('[data-undo], [data-history-reason]')).toHaveCount(0);
      const toggle = stats.getByRole('button', { name: 'Stats', exact: true });
      await toggle.click();
      await expect(stats.locator('.deck-stats-layout')).toBeHidden();
      await toggle.click();
      expect((await stats.boundingBox()).y).toBeGreaterThan((await view.locator('#sharedDeckGroups').boundingBox()).y);
    }
    await expect(stats.locator('.deck-stats-layout')).toBeVisible();
    await stats.locator('[data-curve-mode="Type"]').click();
    await expect(stats.locator('[data-curve-view="Type"]')).toBeVisible();
    await page.screenshot({path:'var/previews/shared-stats-'+width+'.png'});
    await stats.locator('[data-cmc="2"]:visible').click();
    await expect(view.locator('#sharedDeckGroups [data-shared-card]')).toHaveCount(1);
    await view.locator('#sharedClearFilter').click();
    await expect(view.locator('#sharedDeckGroups [data-shared-card]')).toHaveCount(4);
    expect(decklist.y).toBeCloseTo(title.y, 0);
    await expect
      .poll(async () => (await view.locator('#sharedLayout').boundingBox()).y)
      .toBeGreaterThanOrEqual(searchBar.y + searchBar.height);
    if (width < 1000) expect(searchBar.width).toBeGreaterThan(width - 24);
    expect(await view.locator('main').evaluate((main) => main.scrollWidth - main.clientWidth)).toBe(
      0,
    );
    const metrics = await view.locator('.shared-deck-grid [data-shared-card]').first().evaluate(card => {
      const normal = document.createElement('div');
      normal.className = 'vg-card';
      card.after(normal);
      const border = getComputedStyle(normal).border;
      normal.remove();
      const tile = card.getBoundingClientRect();
      const img = card.querySelector('img').getBoundingClientRect();
      return {
        matchingBorder: getComputedStyle(card).border === border && parseFloat(border) > 0,
        fillsTile: img.left <= tile.left && img.top <= tile.top &&
          img.right >= tile.right && img.bottom >= tile.bottom,
      };
    });
    expect(metrics).toEqual({ matchingBorder: true, fillsTile: true });
  }
  if (original.width >= 1000) {
    await view.locator('#sharedOrder').click();
    await page.locator('#tileMenuPop button').filter({ hasText: 'Name A' }).click();
    await view.locator('#sharedGroup').click();
    await page.locator('#tileMenuPop button').filter({ hasText: 'No grouping' }).click();
  } else {
    await view.getByRole('button', { name: 'Sort shared deck' }).click();
    await page.locator('#tileMenuPop').getByRole('button', { name: 'Name only' }).click();
  }
  await expect(view.locator('#sharedDeckGroups .cat-head .t')).toHaveText([
    'All Cards',
    'Maybeboard',
  ]);
  await expect(
    view.locator('#sharedDeckGroups .shared-deck-group').first().locator('img').first(),
  ).toHaveAttribute('alt', 'Copper Myr');
  if (original.width >= 1000) {
    await view.locator('#sharedGroup').click();
    await page.locator('#tileMenuPop button').filter({ hasText: 'Type' }).click();
  } else {
    await view.getByRole('button', { name: 'Sort shared deck' }).click();
    await page
      .locator('#tileMenuPop')
      .getByRole('button', { name: 'Type → Mana Value → Name' })
      .click();
  }
  const proxy = await sharedAction(page, 'Proxy deck');
  const proxyEvent = page.waitForEvent('download');
  await proxy.click();
  const pdf = await proxyEvent;
  expect(pdf.suggestedFilename()).toBe('Shared fixture - proxies.pdf');
  expect((await readFile(await pdf.path())).subarray(0, 5).toString()).toBe('%PDF-');
  const search = view.getByRole('searchbox', { name: 'Search shared deck' });
  await chooseSharedView(view, 'Stacks');
  const instants = view.locator('.shared-deck-group').filter({ hasText: 'Instants' });
  await expect(instants.locator('.vg-stack.stack-ready > .vg-card')).toHaveCount(2);
  if (info.project.name === 'desktop') {
    await expect(instants.locator('.stack-base')).toHaveCount(1);
    expect(
      await instants
        .locator('.vg-card')
        .first()
        .evaluate((card) => card.clientHeight),
    ).toBeLessThan(50);
  }
  await instants.locator('[data-shared-card]').last().click();
  await expect(page.locator('#cardSheetOverlay #ciImg')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await chooseSharedView(view, 'List');
  await search.fill('Copper');
  const row = view.locator('.vg-text').getByRole('button', { name: /Copper Myr/ });
  await expect(row).toBeVisible();
  const desktop = info.project.name === 'desktop';
  const hover = page.locator('#hoverPrevBox');
  if (desktop) {
    await row.hover();
    await expect(hover).toBeVisible();
    await expect(hover.locator('img')).toHaveAttribute('src', '/icon-192.png');
  }
  await row.click();
  await expect(hover).toBeHidden();
  const preview = desktop
    ? page.getByRole('complementary', { name: 'Card details', exact: true })
    : page.getByRole('dialog', { name: 'Copper Myr', exact: true });
  await expect(preview).toBeVisible();
  await expect(preview.locator('#ciImg')).toHaveAttribute('src', /\/icon-192\.png$/);
  await expect(preview.locator('[data-collection-increase], #ciAdd, #ciPrint')).toHaveCount(0);
  if (desktop) {
    await expect.poll(() => preview.evaluate(el => el.getBoundingClientRect().right))
      .toBeCloseTo(original.width, 0);
    await preview.locator('#cardPanelBack').click();
  } else {
    await expect(preview.getByRole('button', { name: 'Close card details' })).toHaveCount(0);
    await preview.locator('.deck-card-backdrop-target').click();
  }
  await expect(preview).toHaveCount(0);
  await expect(view).toBeVisible();
  await chooseSharedView(view, 'Tiles');
  await search.fill('Copper');
  const tile = view.locator('#sharedDeckGroups').getByRole('button', { name: /Copper Myr/ });
  await expect(tile).toContainText('×2');
  await tile.scrollIntoViewIfNeeded();
  await expect(tile.locator('img')).toHaveAttribute('src', '/icon-192.png');
  await expect
    .poll(() => tile.locator('img').evaluate((img) => img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(view.locator('#sharedDeckGroups').getByRole('button', { name: 'Test Spell' })).toHaveCount(0);
  await tile.click();
  await expect(preview).toBeVisible();
  await page.goBack();
  await expect(preview).toHaveCount(0);
  await expect(view).toBeVisible();
  await page.reload();
  await expect(view.locator('#sharedDeckActions')).toBeEnabled();
  await expect(view.getByRole('status')).toBeEmpty();
  await page.screenshot({ path: `var/shared-deck-${info.project.name}.png` });
  if (desktop) {
    const rail = page.locator('.app > .app-navigation');
    const bounds = await rail.boundingBox();
    expect((await view.boundingBox()).x).toBeCloseTo(bounds.x + bounds.width, 0);
    await expect(view.locator('.ov-nav')).toBeHidden();
    await expect(page.locator('#homeBtn')).toBeVisible();
    const zone = await view.locator('#sharedCommandZone').boundingBox();
    expect((await view.locator('#sharedDeckGroups').boundingBox()).x).toBeGreaterThan(
      zone.x + zone.width,
    );
    await rail.getByRole('button', { name: 'Decks', exact: true }).click();
    await expect(view).toHaveCount(0);
    expect(new URL(page.url()).searchParams.has('deck')).toBe(false);
  }
  expect(await page.evaluate(() => state.decksIndex.length)).toBe(0);
  expect(errors).toEqual([]);
});

test('legacy share links keep all card names visible when a batch fails and allow retry', async ({
  page,
}) => {
  const payload = { n: 'Old link', f: 'modern', c: [cards[3].name], m: [cards[5].name] };
  const token = 'r' + Buffer.from(JSON.stringify(payload)).toString('base64url');
  let available = false;
  await page.route('**/api/scryfall/cards/collection', (route) =>
    available
      ? route.fulfill({ json: { data: [cards[3], cards[5]] } })
      : route.fulfill({ status: 503, json: { error: 'Offline' } }),
  );
  await page.goto('/#deck=' + token);
  const view = page.locator('#sharedDeck');
  await expect(view.getByRole('status')).toContainText('Couldn’t load details for 2 cards');
  await expect(view.locator('#sharedDeckGroups')).toContainText('Sideboard Spell');
  const downloadEvent = page.waitForEvent('download');
  await (await sharedAction(page, 'Save a copy')).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('Old link.txt');
  expect(await readFile(await download.path(), 'utf8')).toBe(
    '1 Test Spell\n\nSideboard\n1 Sideboard Spell',
  );
  available = true;
  await view.getByRole('button', { name: 'Retry' }).click();
  await expect(view.locator('#sharedDeckGroups').getByRole('button', { name: 'Test Spell' })).toBeVisible();
  await expect(view.getByRole('status')).toBeEmpty();
  await expect(view.locator('#sharedDeckActions')).toBeEnabled();
  await view.getByRole('button', { name: 'Close shared deck' }).click();
  await expect(view).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has('deck')).toBe(false);
});

test('shared decks copy the full list and show destination choices only for selected cards', async ({page}) => {
  await page.route('**/api/scryfall/cards/collection', route => route.fulfill({ json: { data: cards } }));
  const payload = { n: 'Sample deck', f: 'commander', a: cards[0].name, c: [cards[2].name, cards[2].name, cards[3].name], m: [] };
  await page.goto('/?deck=r' + Buffer.from(JSON.stringify(payload)).toString('base64url'));
  const view = page.locator('#sharedDeck');
  const fab = view.locator('#sharedSelection');
  await expect(view.locator('#sharedCommandZone')).toBeVisible();
  await expect(fab).toBeHidden();
  const header = await view.locator('.app-titlebar').boundingBox();
  const dots = await view.locator('#sharedDeckActions').boundingBox();
  await expect(view.locator('#sharedDeckActions')).toHaveCSS('border-top-width','1px');
  expect(header.x + header.width - dots.x - dots.width).toBeLessThan(24);
  expect(Math.abs(header.y + header.height/2 - dots.y - dots.height/2)).toBeLessThan(3);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copiedDeck = text; } } });
    state.collection.wantLists = [{id:'test',name:'Cube picks'}];
  });
  const search = view.getByRole('searchbox');
  await search.fill('Myr');
  const copy = await sharedAction(page,'Copy deck list');
  const icons = await page.locator('#tileMenuPop button svg').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().width));
  expect(icons.length).toBeGreaterThanOrEqual(3);
  expect(icons.every(width=>width>=14 && width<=24)).toBe(true);
  await copy.click();
  expect(await page.evaluate(() => window.copiedDeck)).toBe('Deck Leader\n2 Copper Myr\nTest Spell');
  await search.clear();
  await chooseSharedView(view, 'Tiles');
  await view.locator('#sharedDeckGroups [data-shared-card]').first().click({delay:570});
  await expect(fab).toHaveText('1');
  await view.locator('#sharedCommandZone [data-shared-card]').first().click();
  await expect(fab).toHaveText('2');
  await fab.click();
  const choices = page.getByRole('dialog',{name:'Selected card actions'});
  await choices.getByText('Add to binder',{exact:false}).click();
  await page.locator('#addCollOverlay .card-transfer-close').click();
  await fab.click();
  await choices.getByText('Add to deck',{exact:false}).click();
  await page.locator('#deckPickPopup .dialog-close').click();
  await fab.click();
  await choices.getByText('Add to want list').click();
  await page.locator('#wantListPicker').getByText('Cube picks').click();
  await expect(fab).toBeHidden();
  expect(await page.evaluate(() => state.collection.wantsManual.filter(row => row.listIds?.includes('test')).length)).toBe(2);
  expect(await page.evaluate(() => state.decksIndex.length)).toBe(0);
});

test('shared deck collection import defaults to proxies and reuses owned copies when unchecked', async ({
  page,
}) => {
  const basic = {
    name: 'Island',
    type_line: 'Basic Land — Island',
    set: 'tst',
    collector_number: '7',
    image_uris: cards[0].image_uris,
  };
  const leader = { ...cards[0], set: 'tst', collector_number: '1' };
  const main = { ...cards[2], set: 'tst', collector_number: '2' };
  const companion = { ...cards[4], set: 'tst', collector_number: '3' };
  const all = [basic, leader, main, companion];
  await page.route('**/api/scryfall/cards/collection', (route) =>
    route.fulfill({ json: { data: all } }),
  );
  await page.goto('/');
  await page.waitForFunction(() => state.homeLoaded);
  await page.evaluate((main) => {
    state.collection.items = [{ ...slimForCollection(main), qty: 1, cond: 'NM', binder: null }];
    saveCollection();
  }, main);
  const payload = {
    n: 'Shared collection',
    f: 'commander',
    a: leader.name,
    c: [main.name, main.name, basic.name],
    cp: companion.name,
    m: [companion.name],
  };
  await page.goto('/?deck=r' + Buffer.from(JSON.stringify(payload)).toString('base64url'));
  await expect(page.locator('#sharedDeck .shared-deck-status')).toBeEmpty();
  const chooseAdd = () => sharedAction(page, 'Import deck');
  const dialog = page.getByRole('dialog', { name: 'Add to collection', exact: true });
  const proxy = dialog.getByRole('checkbox', { name: 'Use proxies' });
  const add = dialog.getByRole('button', { name: 'Add to collection', exact: true });
  await (await chooseAdd()).click();
  await expect(proxy).toBeChecked();
  const puzzle = dialog.locator('#sharedCollectionProxy + svg.proxy-icon');
  await expect(puzzle).toBeVisible();
  await expect(puzzle).not.toHaveCSS('fill', 'none');
  await expect(proxy).toHaveCSS('opacity', '0');
  await dialog.locator('.card-transfer-close').click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => state.decksIndex.length)).toBe(0);
  await (await chooseAdd()).click();
  await expect(proxy).toBeChecked();
  await page.evaluate(() => {
    const save = persistDeck;
    persistDeck = () => {
      persistDeck = save;
      return Promise.resolve(false);
    };
  });
  await add.click();
  await expect(dialog.locator('#sharedCollectionStatus')).toHaveText(
    'Could not save the deck. Try again.',
  );
  expect(await page.evaluate(() => state.decksIndex.length)).toBe(0);
  await add.click();
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate(() => ({
      cards: playingDeckCards(state.decksIndex[0]).map((card) => [card.name, card.proxy]),
      quantities: state.collection.items.map((card) => [card.name, card.qty]),
      wants: computeWants()
        .filter((card) => card.name === 'Copper Myr')
        .map((card) => card.qty),
    })),
  ).toEqual({
    cards: [
      ['Deck Leader', true],
      ['Copper Myr', true],
      ['Copper Myr', true],
      ['Island', false],
      ['Test Companion', true],
    ],
    quantities: [['Copper Myr', 1]],
    wants: [2],
  });
  await (await chooseAdd()).click();
  await expect(proxy).toBeChecked();
  await proxy.uncheck();
  await add.click();
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate(() => ({
      decks: state.decksIndex.length,
      physical: playingDeckCards(state.decksIndex[0]).every((card) => card.proxy === false),
      cards: computePlaying()
        .map((card) => [card.name, card.qty])
        .sort(),
      inventory: state.collection.items.map((card) => [card.name, card.qty]).sort(),
      companion: state.decksIndex[0].companion,
    })),
  ).toEqual({
    decks: 2,
    physical: true,
    cards: [
      ['Copper Myr', 2],
      ['Deck Leader', 1],
      ['Test Companion', 1],
    ],
    inventory: [
      ['Copper Myr', 2],
      ['Deck Leader', 1],
      ['Test Companion', 1],
    ],
    companion: 'Test Companion',
  });
  await page.reload();
  await page.waitForFunction(() => state.homeLoaded);
  expect(
    await page.evaluate(
      () => state.decksIndex.filter((deck) => deck.name === 'Shared collection').length,
    ),
  ).toBe(2);
  await expect(page.locator('#sharedDeck')).toBeVisible();
});

test('shared name lookups accept legal MTGO printings and still flag digital-only cards', async ({page}) => {
  const leader={...cards[0],name:'The Master of Keys',color_identity:['W','U','B']};
  const swamp={...cards[2],name:'Swamp',type_line:'Basic Land — Swamp',color_identity:['B']};
  const dance={...cards[3],name:'Dance of the Dead',type_line:'Enchantment — Aura',digital:true,
    games:['mtgo'],set:'me2',set_type:'masters',color_identity:['B'],legalities:{commander:'legal'}};
  const digital={...dance,name:'Digital Test',set_type:'alchemy',legalities:{commander:'not_legal'}};
  await page.route('**/api/scryfall/cards/collection', route=>{
    const names=route.request().postDataJSON().identifiers.map(x=>x.name);
    return route.fulfill({json:{data:[leader,swamp,dance,digital].filter(card=>names.includes(card.name))}});
  });
  const open=async card=>{
    const payload={n:'Shared test',f:'commander',a:leader.name,c:[card.name,...Array(98).fill(swamp.name)],m:[]};
    await page.goto('/?deck=r'+Buffer.from(JSON.stringify(payload)).toString('base64url'));
    await expect(page.locator('#sharedDeckGroups [data-shared-card]').first()).toBeVisible();
  };
  await open(dance);
  const warning=page.locator('#sharedDeck .deck-banner-warning');
  await expect(warning).toHaveCount(0);
  await open(digital);
  await warning.click();
  const dialog=page.getByRole('dialog',{name:'Format violations'});
  await expect(dialog).toContainText('Digital Test');
  await dialog.getByRole('button',{name:'Close format violations'}).click();
  await expect(dialog).toBeHidden();
});

test('public decks support signed-in comments and explain format violations independently of house rules', async ({page},info) => {
  const posts=[];
  await page.route('**/api/playgroup', route=>{
    const {op,deck,message}=route.request().postDataJSON();
    if(op==='comment')posts.push({deck,message});
    return route.fulfill({json:{comments:posts.map((p,i)=>({...p,name:'Visitor',id:i+1,posted:Date.now(),mine:true})),likes:2,notices:[]}});
  });
  const island={...cards[2],name:'Island',type_line:'Basic Land — Island',color_identity:['U']};
  const hybrid={...cards[3],name:'Hybrid Test',color_identity:['U','R'],mana_cost:'{U/R}',legalities:{commander:'legal'}};
  const leader={...cards[0],color_identity:['U']};
  await page.route('**/api/scryfall/cards/collection', route=>route.fulfill({json:{data:[leader,island,hybrid]}}));
  await page.goto('/');
  await page.waitForFunction(()=>typeof openSharedDeck==='function');
  const report=await page.evaluate(([leader,island,hybrid])=>{
    const deck={name:'Example',format:'commander',admiral:leader,cards:Array(99).fill(island),
      maybeboard:[],sideboard:[],houseRules:{allowCommanderHybridColors:true}};
    const legal=sharedDeckLegality(deck);
    deck.cards[0]=hybrid;
    accountSession={user:{id:ACCOUNT_OWNER,verified:true},csrf:'mock'};
    openSharedDeck({n:'Example',f:'commander',a:leader.name,c:deck.cards.map(c=>c.name),m:[],houseRules:deck.houseRules},
      null,null,{id:'published',likes:2});
    return legal;
  },[leader,island,hybrid]);
  expect(report).toBeNull();
  const view=page.locator('#sharedDeck');
  const warning=view.locator('.deck-banner-warning');
  const dialog=page.getByRole('dialog',{name:'Format violations'});
  await expect(view.locator('.deck-banner')).not.toContainText('matching hybrid mana');
  await warning.click();
  await expect(dialog).toContainText('matching hybrid mana');
  await expect(dialog).toContainText('Hybrid Test');
  await dialog.locator('.card-transfer-close').click();
  await expect(dialog).toBeHidden();
  await expect(warning).toBeFocused();
  if(info.project.name==='mobile')await view.locator('[aria-controls=sharedComments]').click();
  const panel=view.locator('#sharedComments');
  await panel.getByPlaceholder('Add a comment…').fill('Cool deck');
  await panel.getByRole('button',{name:'Post comment'}).click();
  await expect(panel.locator('article')).toContainText('Cool deck');
  expect(posts).toEqual([{deck:'public:published',message:'Cool deck'}]);
});

test('Play test on a shared deck keeps commanders and companion separate without importing', async ({
  page,
}, info) => {
  await page.route('**/api/scryfall/cards/collection', (route) =>
    route.fulfill({ json: { data: cards } }),
  );
  const payload = {
    n: 'Partners',
    f: 'commander',
    a: cards[0].name,
    a2: cards[1].name,
    c: Array(9).fill(cards[2].name),
    m: [cards[4].name, cards[5].name],
    cp: cards[4].name,
  };
  await page.goto('/?deck=r' + Buffer.from(JSON.stringify(payload)).toString('base64url'));
  await expect(page.locator('#sharedCommandZone')).toBeVisible();
  const before = await page.evaluate(() => state.decksIndex.map((d) => d.id));
  await (await sharedAction(page, 'Play test')).click();
  const game = page.locator('#ptOverlay');
  const button = (name) => game.getByRole('button', { name, exact: true });
  await expect(game.getByText('Your first mulligan is free.')).toBeVisible();
  await button('Mulligan').click();
  await button('Keep 7').click();
  await expect(game.locator('.pt-stepper strong').first()).toHaveText('40');
  await expect(game.locator('[data-ptpile=lib]')).toHaveText(/Library2/);
  const commanders = game.locator('[data-ptpile=cz]');
  const pinned = game.locator('.pt-grip .pt-command [data-zone=cz]');
  await expect(pinned).toHaveCount(2);
  await expect(game.locator('.pt-hand .pt-card')).toHaveCount(7);
  const position = await pinned.first().boundingBox();
  await game.locator('.pt-hand').evaluate((hand) => hand.scrollLeft = hand.scrollWidth);
  expect(await pinned.first().boundingBox()).toEqual(position);
  await page.screenshot({path: 'var/previews/playtest-' + info.project.name + '-partners.png', scale:'css'});
  await expect(commanders).toHaveText(/Command zone2/);
  await commanders.click();
  await game.locator('.pt-pile-grid [data-zone=cz]').first().click();
  await button('Cast commander').click();
  await expect(commanders).toHaveText(/Command zone1/);
  await expect(pinned).toHaveCount(1);
  const permanent = game.locator('.pt-field .pt-card');
  if (info.project.name === 'desktop') await permanent.click();
  else await permanent.click({ delay: 500 });
  await button('Increase counters').click();
  await expect(game.locator('.pt-field .pt-badge')).toHaveText('+1');
  await game.locator('.pt-commands [data-pt=cz]').click();
  await expect(pinned).toHaveCount(2);
  await expect(game.locator('.pt-command .pt-badge')).toHaveText('+2 tax');
  await commanders.click();
  await expect(game.locator('.pt-pile-grid .pt-badge')).toHaveText('+2 tax');
  await button('Close dialog').click();
  for (const remaining of [1, 0]) {
    if (info.project.name === 'desktop') await pinned.first().dragTo(game.locator('.pt-field'));
    else await pinned.first().click({ delay: 500 });
    await expect(pinned).toHaveCount(remaining);
  }
  await expect(game.locator('.pt-command')).toHaveCount(0);
  await expect(game.locator('.pt-zones [data-ptdrop=cz]')).toBeVisible();
  await expect(game.locator('.pt-field .pt-card')).toHaveCount(2);
  await expect(game.locator('.pt-hand .pt-card')).toHaveCount(7);
  await game.locator('[data-ptpile=companion]').click();
  await game.locator('.pt-pile-grid .pt-card').click();
  await button('Hand').click();
  await expect(game.locator('.pt-hand .pt-card')).toHaveCount(8);
  await expect(game.locator('.pt-hand')).toContainText('Test Companion');
  await button('Restart play test').click();
  await button('Restart').click();
  await expect(game.locator('.pt-deal .pt-card')).toHaveCount(7);
  await button('Back from play test').click();
  await expect(game).toHaveCount(0);
  await expect(page.locator('#sharedDeckActions')).toBeFocused();
  expect(await page.evaluate(() => state.decksIndex.map((d) => d.id))).toEqual(before);
});
