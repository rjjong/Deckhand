import { dismissFilters } from './helpers/filters.mjs';
import { markCurrentReleaseSeen } from './helpers/version.mjs';
import { expectBottomSheet } from './helpers/sheets.mjs';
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

test('deck headings fill the category frame in tiles, list and stack view',async({page})=>{
  for(const mode of ['grid','text','stack']){
    await page.evaluate(mode=>{setDlView(mode);refreshDecklistBox(workspaceDeck);},mode);
    const headings=page.locator('#decklistBox .cat-group > .cat-head:visible');
    await expect(headings.first()).toBeVisible();
    expect(await headings.evaluateAll(nodes=>nodes.every(el=>{
      const box=el.parentElement.getBoundingClientRect(), header=el.getBoundingClientRect();
      const border=el.parentElement.clientLeft;
      return Math.abs(header.left-box.left-border)<1 && Math.abs(box.right-header.right-border)<1;
    }))).toBe(true);
  }
});

test('category headings pin below the title and tabs, then yield to the next category', async ({page},info)=>{
  await page.evaluate(()=>{
    setDlView('grid');
    workspaceDeck.cards=Array.from({length:96},(_,i)=>({
      ...workspaceDeck.cards[i%2],id:'card-'+i,name:'Sample '+i,
    }));
    refreshDecklistBox(workspaceDeck);
  });
  const viewport=page.locator('main.deck-workspace .tab-viewport');
  const categories=viewport.locator('#decklistBox .cat-group');
  const edge=await page.evaluate(()=>(document.querySelector('.builder-tabs')||document.querySelector('.app-header')).getBoundingClientRect().bottom);
  for(const index of [0,1,0]){
    const group=categories.nth(index);
    await group.evaluate(el=>{
      el.closest('.tab-viewport').scrollTop+=el.getBoundingClientRect().top+400;
    });
    const heading=group.locator('.cat-head');
    await expect.poll(async()=> (await heading.boundingBox()).y).toBeCloseTo(edge,0);
    await expect(heading).toHaveCSS('backdrop-filter',/blur\(18px\)/);
    await expect(heading).toHaveCSS('background-color',/[,/] 0\.6\)$/);
    if(info.project.name==='desktop'){
      const title=heading.locator('.t');
      await expect(title).toHaveCSS('font-family',/Cinzel/);
      await expect(title).toHaveCSS('font-size','13px');
      await expect(title).toHaveCSS('font-weight','700');
      await expect(title).toHaveCSS('text-transform','uppercase');
      expect(await page.evaluate(async()=> (await document.fonts.load('700 13px Cinzel')).length)).toBeGreaterThan(0);
    }
    expect(await heading.evaluate(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x+width/2,y+height/2));
    })).toBe(true);
    if(index)expect((await categories.first().locator('.cat-head').boundingBox()).y).toBeLessThan(0);
  }
  await categories.first().locator('.cat-head').click();
  await expect(categories.first().locator('.cat-body')).toBeHidden();
  const next=categories.nth(1);
  await expect.poll(async()=> (await next.locator('.cat-head').boundingBox()).y).toBeCloseTo(edge,0);
  // The next sticky label can look right even when we have skipped rows of cards.
  const first=next.locator('.vg-card').first();
  await expect(first).toBeInViewport();
  const label=await next.locator('.cat-head').boundingBox();
  expect((await first.boundingBox()).y).toBeGreaterThanOrEqual(label.y+label.height);
});

test('collapsing a pinned stack stays in its column and keeps the final heading visible',async({page},info)=>{
  test.skip(info.project.name!=='desktop','Packed columns only apply on desktop');
  await page.evaluate(()=>{
    setDlView('stack');
    workspaceDeck.maybeboard=[];
    workspaceDeck.cards=['Creature','Sorcery','Instant','Artifact','Enchantment','Land'].flatMap(type=>
      Array.from({length:24},(_,i)=>({...workspaceDeck.cards[0],id:type+i,name:type+i,type_line:type})));
    refreshDecklistBox(workspaceDeck);
  });
  const column=page.locator('#decklistBox .deck-stack-column:has(.cat-group + .cat-group)').first();
  const groups=column.locator('.cat-group');
  const order=await groups.locator('.cat-head').evaluateAll(nodes=>nodes.map(el=>el.dataset.cat));
  const heading=groups.first().locator('.cat-head');
  await heading.evaluate(el=>el.closest('.tab-viewport').scrollTop+=el.getBoundingClientRect().top+600);
  const edge=(await heading.boundingBox()).y;
  await heading.click();
  expect(await groups.locator('.cat-head').evaluateAll(nodes=>nodes.map(el=>el.dataset.cat))).toEqual(order);
  const next=groups.nth(1);
  expect(Math.abs((await next.locator('.cat-head').boundingBox()).y-edge)).toBeLessThan(1);
  await expect(next.locator('.vg-card').first()).toBeInViewport();
  const last=groups.last().locator('.cat-head');
  await last.evaluate(el=>el.closest('.tab-viewport').scrollTop+=el.getBoundingClientRect().top+600);
  await last.click();
  await expect(last).toHaveClass(/collapsed/);
  await expect(last).toBeInViewport();
});

test('desktop deck undo and redo follow each edit, including linked copies, without undoing unrelated inventory',async({page},info)=>{
  const undo=page.locator('#deckMeterRow [data-deck-step=undo]');
  const redo=page.locator('#deckMeterRow [data-deck-step=redo]');
  if(info.project.name==='mobile'){
    await expect(undo).toHaveCount(0);
    await expect(redo).toHaveCount(0);
    return;
  }
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  await expect(page.locator('.deck-history-controls + .card-size-slider')).toBeVisible();
  const summary=()=>page.evaluate(()=>({
    size:workspaceDeck.cards.length, maybe:workspaceDeck.maybeboard.length,
    inventory:state.collection.items.map(c=>c.name),wants:state.collection.wantsManual.map(c=>c.name),
    log:workspaceDeck.changelog?.map(e=>e.type)||[],
  }));
  await page.evaluate(()=>{
    const newCard={...workspaceDeck.cards[0],name:'New card',id:'new-card',proxy:false};
    state.collection.wantsManual.push({name:newCard.name,qty:1});
    addCardToDeckValidated(workspaceDeck,newCard,()=>refreshDecklistBox(workspaceDeck));
    state.collection.items.push({name:'Other change',qty:1});
    saveCollection();
  });
  const added=await summary();
  expect(added).toEqual({size:31,maybe:0,inventory:['New card','Other change'],wants:[],log:['add']});
  await expect(undo).toBeEnabled();
  await expect.poll(()=>page.evaluate(()=>workspaceDeck._saveStatus)).toBe('saved');
  await page.keyboard.press('Control+z');
  expect(await summary()).toEqual({size:30,maybe:0,inventory:['Other change'],wants:['New card'],log:[]});
  await expect(undo).toBeDisabled();
  await page.keyboard.press('Control+y');
  expect(await summary()).toEqual(added);
  const tile=page.locator('#decklistBox .vg-card[data-loc="main"][data-idx="0"] img');
  await tile.click({button:'right'});
  await page.locator('#tileMenuPop').getByText('Move to maybeboard').click();
  const moved=await summary();
  expect(moved).toMatchObject({size:30,maybe:1});
  await undo.click();
  expect(await summary()).toEqual(added);
  await redo.click();
  expect(await summary()).toEqual(moved);
  await undo.click();
  await page.locator('#deckQuickSearch').focus();
  await page.keyboard.type('creature');
  await page.keyboard.press('Control+z');
  expect(await summary()).toEqual(added);
  await tile.click({button:'right'});
  await page.locator('#tileMenuPop').getByText('Remove from deck').click();
  await expect(redo).toBeDisabled();
  await page.keyboard.press('Control+z');
  expect(await summary()).toEqual(added);
  await page.evaluate(()=>{
    state.decksIndex=[{...workspaceDeck,name:'Synced version',cards:[]}];
    render();
  });
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
});

test('desktop deck undo restores a binder copy and protects newer stock changes',async({page},info)=>{
  test.skip(info.project.name!=='desktop');
  await page.evaluate(()=>{
    const card={...workspaceDeck.cards[0],proxy:true};
    delete card._playingMissing;
    state.collection.binders=[{id:'spares',name:'Spares'}];
    state.collection.items=[{...slimForCollection(card),qty:2,binder:'spares',cond:'NM'}];
    window.workspaceDeck={...workspaceDeck,cards:[card]};
    state.decksIndex=[workspaceDeck];
    render();
  });
  const status=()=>page.evaluate(()=>({
    proxy:workspaceDeck.cards[0].proxy,
    stacks:state.collection.items.map(item=>[item.binder,item.qty]),
  }));
  const before=await status();
  await page.locator('#decklistBox .vg-card[data-loc="main"] img').click({button:'right'});
  await page.locator('#tileMenuPop').getByText('Replace proxy').click();
  await page.locator('#proxyReplacement [data-copy]').first().click();
  await expect(page.locator('#proxyReplacement')).toHaveCount(0);
  const moved=await status();
  expect(moved).toEqual({proxy:false,stacks:[['spares',1],[null,1]]});
  await page.keyboard.press('Control+z');
  expect(await status()).toEqual(before);
  await page.keyboard.press('Control+y');
  expect(await status()).toEqual(moved);
  await page.evaluate(()=>{state.collection.items[0].qty++;saveCollection()});
  await page.keyboard.press('Control+z');
  expect(await status()).toEqual({proxy:false,stacks:[['spares',2],[null,1]]});
  await expect(page.locator('[data-deck-step=undo]')).toBeDisabled();
});

test('desktop deck history refreshes the open card and reverses a whole selection in one step',async({page},info)=>{
  test.skip(info.project.name!=='desktop');
  await page.locator('#decklistBox .vg-card[data-loc="main"][data-idx="0"] img').click();
  await page.locator('#csAddOne').click();
  await expect(page.locator('#deckCardCountValue')).toHaveText('31 / 60');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#deckCardCountValue')).toHaveText('30 / 60');
  await page.keyboard.press('Control+y');
  await expect(page.locator('#deckCardCountValue')).toHaveText('31 / 60');
  await page.locator('#csRemove').click();
  await expect(page.locator('#deckCardCountValue')).toHaveText('30 / 60');
  await page.keyboard.press('Escape');
  await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
  await page.locator('.cat-head[data-cat="Creatures"]').click({delay:550});
  await page.locator('#dockAddCards').click();
  await page.getByRole('button',{name:'Move to Maybeboard',exact:true}).click();
  await expect(page.locator('#deckCardCountValue')).toHaveText('22 / 60');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#deckCardCountValue')).toHaveText('30 / 60');
  await page.keyboard.press('Control+y');
  await expect(page.locator('#deckCardCountValue')).toHaveText('22 / 60');
});

async function openDeckSection(page, name) {
  if (await page.locator('.builder-tabs').count()) {
    await page.getByRole('tab', { name, exact: true }).click();
  } else if (name === 'Inspiration') {
    await page.locator('.deck-banner-tools #mInspiration').click();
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
  else await expect(page.locator('.bracket-details')).toHaveCount(1);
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
    ensurePlayingOwnership(workspaceDeck, workspaceDeck.cards);
    render();
  });
  await expect(page.locator('#dockFilterChev svg')).toHaveCSS('width', '24px');
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  async function choose(key, value) {
    await page.locator(`[data-cs="df-${key}"]`).click();
    await page.locator(`[data-csopt="df-${key}"][data-val="${value}"]`).click();
  }
  if (await page.locator('#dfHighlight').count()) await page.locator('#dfHighlight').uncheck();
  await expect(page.locator('[data-cs="df-copyType"]')).toHaveCount(0);
  await choose('finish', 'proxy');
  await choose('collection', 'missing');
  expect(await page.evaluate(() => {
    const cards = [{proxy:true, _foilPick:true}, {_foilPick:true}, {_foilPick:false}];
    return ['proxy', 'foil', 'nonfoil'].map(finish => cards.map(deckCopyFilter({}, {finish})));
  })).toEqual([[true,false,false], [false,true,false], [false,false,true]]);
  await dismissFilters(page);
  expect(await visibleMainCardNames(page)).toEqual(['Blue insight']);
  const field = page.locator('.deck-quick-add');
  await expect(field.locator('#dockSearchBtn + #deckQuickScan + .quick-search-options')).toBeVisible();
  await expect(field.locator('summary svg')).toHaveCSS('transform', 'matrix(0, 1, -1, 0, 0, 0)');
  await field.screenshot({path:'var/previews/quick-filtered-'+page.viewportSize().width+'.png'});
  await page.getByRole('button', { name: 'Clear deck filters' }).click();
  expect(await visibleMainCardNames(page)).toHaveLength(11);
});

test('statistics compares costs and sources, swaps stacks and ranks subtypes with token previews', async ({
  page,
}, info) => {
  await seedStatisticsDeck(page);
  await page.route('**/cards/collection', (route) =>
    route.fulfill({
      json: {
        data: [
          {
            name: 'Blue device',
            all_parts: [
              {
                component: 'token',
                name: 'Treasure',
                id: 'treasure',
                image_uris: { normal: '/icon-192.png' },
              },
            ],
          },
        ],
      },
    }),
  );
  await page.evaluate(() => {
    const cards = workspaceDeck.cards;
    cards[6] = { ...cards[6], oracle_text: 'Create a Treasure token.' };
    cards[7].all_parts = [
      {
        component: 'token',
        name: 'Treasure',
        id: 'treasure-other-printing',
        image_uris: { normal: '/icon-192.png' },
      },
    ];
    cards[8].type_line = 'Artifact Creature — Construct Wizard';
    cards[9].type_line = 'Creature — Giant Wizard';
    for (const type of ['Human', 'Vampire', 'Elf', 'Zombie']) {
      cards.push({
        ...cards[8],
        name: type,
        id: type,
        type_line: 'Creature — ' + type,
        mana_cost: '{G}',
        cmc: 1,
        colors: ['G'],
      });
    }
    cards.push({
      ...cards[8],
      name: 'Tale',
      id: 'tale',
      type_line: 'Enchantment — Saga',
      mana_cost: '{R}',
      cmc: 1,
      colors: ['R'],
    });
    render();
  });
  await openDeckSection(page, 'Stats');
  const stats = page.locator('.deck-stats-layout');
  await expect(stats.locator('.stats-disc')).toHaveCount(3);
  await expect(stats.locator('[data-msym="GEN"] strong')).toHaveText('16');
  await expect(stats.locator('[data-mprod="U"] strong')).toHaveText('4');
  const panels = await stats
    .locator('.stats-mana')
    .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect()));
  expect(panels[0].y).toBe(panels[1].y);
  expect(panels[0].right).toBeLessThan(panels[1].left);
  const stack = stats.locator('[data-cmc="2"]:visible i');
  await expect(stack).toHaveCount(3);
  await stats.locator('[data-curve-mode="Type"]').click();
  await expect(stack).toHaveCount(2);
  await expect(stats.locator('.stats-key:visible')).toContainText('Artifact');
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: 'var/previews/stats-curve-' + info.project.name + '.png' });
  const top = stats.locator('.stats-subtype:visible');
  await expect(top).toHaveCount(5);
  await expect(top.first()).toHaveText(/Wizard\s*2/);
  await stats.locator('.stats-subtypes .nsel-btn').click();
  await page.locator('#nselPop').getByText('Enchantment', { exact: true }).click();
  await expect(top).toHaveCount(1);
  await expect(top.first()).toContainText('Saga');
  const token = stats.locator('#statsTokens tbody tr');
  await expect(token).toHaveCount(1);
  await expect(token).toContainText('Blue device, Mana prism');
  await token.getByRole('button', { name: 'Preview Treasure' }).click();
  const treasure = page.locator('#cardSheetOverlay #ciImg');
  await expect(treasure).toHaveAttribute('alt', 'Treasure');
  await treasure.click();
  await expect.poll(() => page.evaluate(() => state.preview?.src)).toBe('/icon-192.png');
});

test('statistics merges named tokens, abbreviates sources and excludes token doublers', async ({page})=>{
  await page.evaluate(()=>{
    workspaceDeck.cards=workspaceDeck.cards.slice(0,5).map((card,i)=>({
      ...card,all_parts:[{component:'token',id:'variant'+i,name:'Clue',image_uris:{normal:'/icon-192.png'}}],
      oracle_text:'Create a Clue token.',
    }));
    workspaceDeck.cards.push({...workspaceDeck.cards[0], name:'Anointed Procession',
      oracle_text:'If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.'});
    workspaceDeck.cards.push({...workspaceDeck.cards[0], name:'Chatterfang',
      all_parts:[{component:'token', name:'Squirrel'}],
      oracle_text:'If one or more tokens would be created, those tokens plus that many Squirrel tokens are created instead.'});
    render();
  });
  await openDeckSection(page,'Stats');
  const tokens=page.locator('#statsTokens tbody tr');
  await expect(tokens).toHaveCount(2);
  await expect(tokens.last()).toContainText('Chatterfang');
  const rows=tokens.first();
  await expect(rows.locator('summary')).toContainText('+4 more');
  await rows.locator('summary').click();
  await expect(rows).toContainText('Archive 04');
  await expect(rows).not.toContainText('Anointed Procession');
});

test('statistics mana-curve bars open the deck list with editable advanced filters', async ({
  page,
}) => {
  await seedStatisticsDeck(page);
  await openDeckSection(page, 'Stats');
  await expect(page.locator('#deckCombosPanel, #curveDetail, #msDetail')).toHaveCount(0);
  await page.locator('[data-cmc="6"]:visible').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.deck-list-tools')).toBeInViewport();
  await expect(page.locator('#deckQuickSearch')).toHaveValue('');
  expect(await visibleMainCardNames(page)).toEqual(['Deep sea giant', 'Diamond sentinel']);
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  await expect(page.locator('#dfMvVal')).toHaveValue('6');
  await expect(page.locator('[data-cs="dfMvOp"]')).toContainText('≥');
  await expect(page.locator('#dfCurveOnly')).toHaveCount(0);
  await page.locator('#dfMvVal').fill('2');
  const mvRow = page.locator('.adv-row:has(#dfMvVal)');
  const height = await mvRow.evaluate(el => el.offsetHeight);
  await page.locator('[data-cs="dfMvOp"]').click();
  await expect(mvRow.locator('.cselect-panel')).toHaveCSS('position', 'absolute');
  expect(await mvRow.evaluate(el => el.offsetHeight)).toBe(height);
  await page.locator('[data-csopt="dfMvOp"][data-val="="]').click();
  await dismissFilters(page);
  expect(await visibleMainCardNames(page)).toEqual([
    'Blue device',
    'Blue insight',
    'Hybrid insight',
    'Mana prism',
  ]);
  await openDeckSection(page, 'Stats');
  await page.locator('[data-cmc="0"]:visible').click();
  expect(await visibleMainCardNames(page)).toEqual(['Free relic', 'Silent maze']);
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  await expect(page.locator('#dfMvVal')).toHaveValue('0');
  await expect(page.locator('[data-cs="dfMvOp"]')).toContainText('=');
  await page.locator('#dfMvVal').clear();
  await page.locator('#dfMvVal').fill('0');
  await dismissFilters(page);
  expect(await visibleMainCardNames(page)).toEqual([
    'Free relic',
    'Island',
    'Searching shore',
    'Silent maze',
    'Wastes',
  ]);
  await page.getByRole('button', { name: 'Clear deck filters' }).click();
  await expect(page.locator('#decklistBox .vg-card[data-loc="main"]')).toHaveCount(11);
});

test('statistics color symbols and production bars apply the matching advanced color filters', async ({
  page,
}) => {
  await seedStatisticsDeck(page);
  const selections = [
    ['msym', 'U', 'Mana symbols', 'Blue', ['Blue insight', 'Deep sea giant', 'Hybrid insight']],
    ['msym', 'GEN', 'Mana symbols', 'Generic', ['Blue device', 'Blue insight', 'Deep sea giant', 'Diamond sentinel', 'Free relic', 'Mana prism']],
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
    await dismissFilters(page);
    expect(await visibleMainCardNames(page)).toEqual(names);
  }
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  await page.locator('[data-cs="dfColorMode"]').click();
  await page.locator('[data-csopt="dfColorMode"][data-val="identity"]').click();
  await page.getByRole('checkbox', { name: 'Colorless', exact: true }).focus();
  await page.keyboard.press('Space');
  await page.getByRole('checkbox', { name: 'Blue', exact: true }).focus();
  await page.keyboard.press('Space');
  await dismissFilters(page);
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
        state.collapsed.Maybeboard = false;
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
      const shareIcon = await page.locator('#csShare .ib svg').boundingBox();
      const commanderIcon = await makeCommander.locator('.ib svg').boundingBox();
      expect(commanderIcon.x).toBeCloseTo(shareIcon.x, 0);
      expect(commanderIcon.width).toBeCloseTo(shareIcon.width, 0);
    }
    await makeCommander.click();
    await expect(page.locator('#cardSheetOverlay')).toHaveCount(0);
    await expect(
      page.locator('.deck-overview-leaders img[alt="Captain of the Tides"]'),
    ).toBeVisible();
    await expect(page.locator('.deck-overview-leaders img')).toHaveCount(mode === 'stack' ? 2 : 1);
    await expect(page.locator('#deckQuickSearch')).toHaveValue('');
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
  await page.evaluate(() => openDeckLog(workspaceDeck));
  await page.locator('#logGameBtn').click();
  const dialog = page.getByRole('dialog', { name: 'Log a game', exact: true });
  await expect(dialog.getByRole('button', { name: 'Close game log' })).toBeFocused();
  await expect(dialog.locator('[data-lseg="pod"]')).toHaveCount(0);
  await expect(dialog.locator('#lgOpp, #lgOppChips')).toHaveCount(0);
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
  await expect(dialog.getByRole('button', { name: 'Log game', exact: true })).toBeInViewport();
  await dialog.getByRole('button', { name: 'Log game', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#logGameBtn')).toBeFocused();
  expect(await page.evaluate(() => workspaceDeck.playLog[0])).toMatchObject({
    res: 'L',
    by: 'Alternate win condition',
    pod: 2,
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
  await page.evaluate(() => openDeckLog(workspaceDeck));
  await page.locator('#logGameBtn').click();
  const dialog = page.getByRole('dialog', { name: 'Log a game', exact: true });
  await expectBottomSheet(page, dialog);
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
  await expect(dialog.getByRole('button', { name: 'Log game', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#logGameBtn')).toBeFocused();
  expect(await page.evaluate(() => workspaceDeck.playLog || [])).toEqual([]);
  expect(await page.evaluate(() => state._localCsClose)).toBeNull();
});

test('deck overview and card controls fit phones while the header stays pinned', async ({
  page,
}, info) => {
  await expect(page.locator('#brandTitleInner')).toHaveText('Archive of the Tides');
  await expect(page.locator('.b-tab.active, .deck-view-segments [aria-pressed=true]')).not.toHaveCSS(
    '-webkit-text-fill-color',
    'rgba(0, 0, 0, 0)',
  );
  await expect(
    page.locator('.app-header #capNoteBtn, .app-header #renameDeckBtn'),
  ).toHaveCount(0);
  await expect(page.locator('#deckCardCountValue')).toHaveText('30 / 60');
  await expect(page.locator('#deckSideboardHeading .n')).toHaveText('1');
  await expect(page.locator('#deckPriceValue')).toHaveText('€60.00');
  const creatures = page.locator('#decklistBox .cat-head[data-cat="Creatures"]');
  await expect(creatures.locator('.n')).toBeVisible();
  if (info.project.name === 'desktop') {
    await expect(page.locator('#decklistBox .cat-price:visible')).toHaveCount(0);
  } else {
    await expect(creatures.locator('.cat-price')).toBeVisible();
    await expect(creatures.locator('.cat-price')).toContainText('€');
  }
  await expect(page.locator('.deck-list-tools #capDeckCount, .deck-banner .pips-mini')).toHaveCount(0);
  await expect(page.locator('.deck-header-subtitle #capDeckCount')).toHaveCount(1);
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
    expect(header.height).toBe(size.width < 1000 ? 49 : 64);
    expect(before.y).toBeCloseTo(size.width < 1000 ? 49 : 0, 0);
    expect(viewport.y).toBeCloseTo(0, 0);
    await body.evaluate(el => el.scrollTop=0);
    expect((await page.locator('.deck-banner').boundingBox()).y).toBeCloseTo(0,0);
    expect(viewport.y + viewport.height).toBeCloseTo(nav.width < size.width ? size.height : nav.y, 0);
    expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.locator('.deck-list-tools').scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: 'Sort deck cards' })).toBeInViewport();
    expect(
      await page.locator(size.width < 1000 ? '.deck-list-tools' : '.deck-banner-tools')
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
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
  await expect(page.locator('#dockSearchInput')).toHaveCount(0);
  const input = page.locator('#deckQuickSearch');
  await input.fill('Archive 12');
  await expect(page.locator('#decklistBox .vg-card[data-loc="main"]')).toHaveCount(30);
  await input.clear();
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
      const option=page.getByRole('menuitemradio', { name, exact: true });
      await expect(option.locator('svg')).toHaveCount(1);
      await expect(option).toHaveText('');
      await option.click();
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
    await expect(viewPicker.getByRole('menuitemradio', { name: 'Stacks', exact: true })).toBeFocused();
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
  await expect(page.locator('#deckSideboardHeading .n')).toHaveText('2');
  expect(await page.evaluate(() => workspaceDeck.sideboard.at(-1).name)).toBe('Archive 12');

  await tile('main', 0).click({ delay: 550 });
  await tile('main', 1).click();
  await expect(fab).toHaveAccessibleName('2 selected cards');
  await fab.click();
  await selection.getByRole('button', { name: 'Remove cards' }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Remove cards' });
  await expect(confirmation).toContainText('Remove 2 cards from the deck?');
  await confirmation.locator('.dialog-close').click();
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
  await expect(add.getByRole('button', { name: 'Add companion' })).toHaveCount(0);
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
    'Deselect all', 'Add to Wants', 'Make proxies', 'Move to Maybeboard', 'Remove cards',
  ]);
  await selection.getByRole('button', { name: 'Remove cards' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Remove cards' });
  await expect(confirm).toContainText('Remove 2 cards');
  await confirm.locator('.dialog-close').click();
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

test('deck card details reflect the selected finish even when both finishes are available', async ({page}) => {
  await page.evaluate(() => {
    const [regular, foil] = workspaceDeck.cards;
    Object.assign(regular, { foil: true, nonfoil: true, pin: true, _foilPick: false });
    Object.assign(foil, { proxy:false, foil: true, nonfoil: true, pin: true, _foilPick: true });
    ensurePlayingOwnership(workspaceDeck, [foil]);
    openCardActionSheet(workspaceDeck, foil, 'main', 1);
  });
  const hero = page.locator('#cardSheetOverlay .cd-hero');
  await expect(hero.locator('.foil-glare')).toBeVisible();
  await page.locator('#csProxy').check();
  await expect(hero.locator('.foil-glare')).toHaveCount(0);
  expect(await page.evaluate(() => workspaceDeck.cards[1]._foilPick)).toBe(false);
  await page.evaluate(() => openCardActionSheet(workspaceDeck, workspaceDeck.cards[0], 'main', 0));
  await expect(hero.locator('img')).toHaveAttribute('alt', 'Archive 00');
  await expect(hero.locator('.foil-glare')).toHaveCount(0);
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
  await expect(sheet.locator('[data-deck-count]')).toHaveText('0');
  await page.evaluate(()=>closeTopOverlay());
  await expect(sheet).toHaveCount(0);
  await expect(zone.getByRole('img', { name: 'Navigator' })).toHaveCount(0);
  await expect(zone.getByRole('img', { name: 'Captain' })).toBeVisible();
  await expectDeckSummary(page, 'Commander', 31);
  await zone.getByRole('img', { name: 'Captain' }).click();
  await sheet.getByRole('button', { name: 'Remove one from deck' }).click();
  await expect(sheet.locator('[data-deck-count]')).toHaveText('0');
  await page.evaluate(()=>closeTopOverlay());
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
  const menu = page.getByRole('region', { name: 'Deck actions', exact: true });
  await expect(menu.locator('.deck-menu-group > h2')).toHaveText([
    'Deck building',
    'Share & export',
    'Deck settings',
  ]);
  await expect(menu.getByRole('button', { name: /Rename deck/ })).toBeVisible();
  await expect(menu.locator('#deckBulkEdit, [data-deck-type]')).toHaveCount(0);
  await expect(menu.getByRole('button', { name: /Jump to section/ })).toHaveCount(0);
  await expect(menu.locator('.deck-menu-heading #renameDeckBtn')).toHaveCount(1);
  if (info.project.name === 'desktop') {
    await expect(menu.locator('.deck-menu-intro')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await menu.locator('#renameDeckBtn').click();
    const editor = page.locator('#inAppPrompt .app-dialog');
    await expect(editor).toHaveCSS('backdrop-filter', /blur/);
    await page.screenshot({path:'var/previews/rename-desktop.png', animations:'disabled'});
    await page.locator('#inAppPrompt .dialog-close').click();
    await expect(page.locator('#inAppPrompt')).toHaveCount(0);
    await expect(menu).toBeVisible();
  }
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
  await page.locator('#inAppPrompt .dialog-close').click();
  await expect(page.locator('#brandTitleInner')).toHaveText('Tides, Reimagined');
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const key = LS_PREFIX + 'deck:workspace-deck';
        const all = await deckDbAll();
        return JSON.parse(all?.[key] || localStorage.getItem(key) || '{}').name;
      }),
    )
    .toBe('Tides, Reimagined');
  await expect(menu.locator('h1')).toHaveText('Tides, Reimagined');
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
  await expect(page.locator('#brandTitleInner')).toHaveText('SEARCH');
  await expect(page.locator('.search-deck-subtitle')).toHaveText('Adding for Archive of the Tides');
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
  await expect(page.locator('#deckFloatingActions')).toBeHidden();
  await expect(page.locator('#dockAddCards')).toBeHidden();
  const covered = await page
    .locator(
      '.app > .app-header, .app > .app-navigation, .deck-controls, #deckQuickSearch, #dockAddCards',
    )
    .evaluateAll((controls) =>
      controls.map((control) => {
        const box = control.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return {
          control: control.id || control.className,
          covered: !!hit?.closest('.filter-backdrop'),
        };
      }),
    );
  expect(
    covered.every((control) => control.covered),
    JSON.stringify(covered),
  ).toBe(true);
  await page.locator('#deckFilterReset').focus();
  await page.locator('#deckQuickSearch').evaluate((input) => input.focus());
  await expect(page.locator('#deckFilterReset')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => !!document.activeElement.closest('.deck-editor-screen'))).toBe(
    true,
  );
}

test('deck filters cover pinned controls and closing restores the editor', async ({ page }) => {
  expect(await page.locator('#dockFilterChev').evaluate(button =>
    button.querySelector('svg').isEqualNode(new DOMParser().parseFromString(ICONS.filter, 'text/html').querySelector('svg')),
  )).toBe(true);
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  await expectDeckEditorToCoverControls(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Deck filters', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filter deck cards' })).toBeFocused();
  await expect(page.locator('#dockFilterChev svg')).toHaveCount(1);
  await expect(page.locator('#deckQuickSearch')).toBeVisible();
  await openDeckSection(page, 'Stats');
  await expect(page.locator('.deck-stats-layout')).toBeVisible();
  await page.getByRole('button', { name: 'Add cards to this deck', exact: true }).click();
  await page.locator('#deckAddSearch').click();
  await expect(page.locator('#brandTitleInner')).toHaveText('SEARCH');
});

test('deck filters use a bottom sheet and card type links return to the card list', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 320, height: 480 });
  await page.getByRole('button', { name: 'Filter deck cards' }).click();
  const filters = page.getByRole('dialog', { name: 'Deck filters', exact: true });
  await expect(filters).toBeVisible();
  await expectBottomSheet(page, filters);
  await expectDeckEditorToCoverControls(page);
  const title = await filters.locator('.app-titlebar').boundingBox();
  await filters.locator('#dfType').fill('Test');
  await filters.locator('#deckFilterReset').click();
  await expect(filters.locator('#dfType')).toHaveValue('');
  await filters.locator('#dfType').fill('Instant');
  await filters.locator('.deck-editor-body').evaluate((el) => (el.scrollTop = el.scrollHeight));
  expect(await filters.locator('.app-titlebar').boundingBox()).toEqual(title);
  await expect(filters.locator('#dfGo')).toHaveCount(0);
  await expect(filters.getByRole('button', { name: /Back|Close|Apply/ })).toHaveCount(0);
  expect(await swipeDeck(page, { dx: 0, dy: 175, selector: '#deckFilterTitle' })).toBe(true);
  await expect(filters).toHaveCount(0);
  await expect(page.locator('#decklistBox .vg-card[data-loc="main"]')).toHaveCount(8);
  await page.getByRole('button', { name: 'Clear deck filters' }).click();
  await expect(page.locator('.deck-controls')).toBeVisible();
  await expect(page.locator('#deckQuickSearch')).toBeVisible();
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
  await expect(page.locator('.bracket-details')).toBeVisible();
  await expectDeckSummary(page, 'Commander', 31);
  await expect(page.locator('#deckCommandZone').getByRole('heading', { name: 'Commander' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Deck color identity' }).locator('svg')).toHaveCount(1);
  await expect(page.locator('#deckCommandAdd')).toHaveCount(0);
  await page.locator('#dockAddCards').click();
  const add = page.getByRole('dialog', { name: 'Add options' });
  await expect(add.getByRole('button', { name: 'Add companion' })).toHaveCount(0);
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
      const category=page.locator('#decklistBox .cat-head .t').first();
      const lightPage=await page.evaluate(()=>document.documentElement.matches('[data-theme=light], [data-main=W]'));
      await expect(category).toHaveCSS('color',lightPage ? 'rgb(17, 17, 17)' : 'rgb(255, 255, 255)');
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
      await dismissFilters(page);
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
  const search = page.locator('#deckMeterRow');
  const banner = await page.locator('.mobile-overview').boundingBox();
  expect((await search.boundingBox()).y - (banner.y + banner.height)).toBeCloseTo(8, 0);
  await expect(tabs.getByRole('tab')).toHaveText(['', '', '']);
  for (const name of ['Decklist','Stats','Inspiration'])
    await expect(tabs.getByRole('tab',{name}).locator('svg')).toBeVisible();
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

test('decklist spacing joins translucent tabs, banner and search above the commanders', async ({ page }) => {
  test.skip(await page.evaluate(() => cardPanelEnabled()), 'Mobile tab and dropdown layout');
  await page.evaluate(() => {
    workspaceDeck.format = 'commander';
    workspaceDeck.admiral = { ...workspaceDeck.cards[0], name: 'Archive Captain', type_line: 'Legendary Creature' };
    render();
  });
  const sections = page.locator('.builder-tabs, #deckMeterRow, #builderBody > .deck-list-tools, #deckCommandZone');
  await expect(sections).toHaveCount(4);
  const rects = await sections.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
  for (let i = 2; i < rects.length; i++) expect(rects[i].top - rects[i - 1].bottom).toBeCloseTo(8, 0);
  const controls = page.locator('.deck-controls');
  await expect(controls).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await controls.evaluate(el=>getComputedStyle(el,'::before').backdropFilter)).toContain('blur');
  await expect(page.locator('.bracket-details')).toContainText('Bracket');
  const body = page.locator('.deck-workspace > .page-content');
  const header = page.locator('.app-header');
  await expect(header).toHaveCSS('border-bottom-width', '1px');
  const tabsBefore = await controls.boundingBox();
  expect(tabsBefore.y).toBeCloseTo((await header.boundingBox()).height, 1);
  const search = page.locator('#deckQuickSearch');
  const start = await search.boundingBox();
  await body.evaluate(el => el.scrollTop = 40);
  expect((await search.boundingBox()).y).toBeCloseTo(start.y - 40, 0);
  await body.evaluate(el => el.scrollTop = 430);
  await expect(search).not.toBeInViewport();
  expect(await controls.boundingBox()).toEqual(tabsBefore);
  await expect(controls).toBeInViewport();
  expect((await controls.boundingBox()).y).toBeCloseTo(49, 0);
  await page.screenshot({path:'var/mobile-bracket-scroll.png'});
  await body.evaluate(el => el.scrollTop = 0);
  await page.locator('.bracket-details').click();
  await expect(page.locator('.bracket-dialog')).toContainText('Game Changers');
  await page.locator('#deckBracket').selectOption('5');
  await expect(page.locator('.bracket-details')).toHaveText('Bracket 5');
  await page.locator('.bracket-dialog .dialog-close').click();
  await expect(page.locator('.bracket-dialog')).toHaveCount(0);
  await page.evaluate(()=>render());
  await page.locator('.bracket-details').click();
  await expect(page.locator('#deckBracket')).toHaveValue('5');
  await page.locator('#deckBracket').selectOption('');
  await expect(page.locator('.bracket-details')).toContainText('Bracket');
  expect(await page.evaluate(()=>workspaceDeck.bracket)).toBeUndefined();
});

test('Deck notes remain editable from settings without a description dialog', async ({ page }, info) => {
  await page.locator('#menuBtn').click();
  await expect(page.locator('#deckDescription')).toHaveCount(0);
  await page.locator('#mDeckSettings').click();
  if (info.project.name === 'mobile')
    await page.locator('[data-note="description"]').fill('An artifact deck.');
  await page.locator('[data-note="primer"]').fill('# Strategy');
  await page.locator('#deckSettingsClose').click();
  expect(await page.evaluate(() => workspaceDeck.primer)).toBe('# Strategy');
  if (info.project.name === 'mobile')
    expect(await page.evaluate(() => workspaceDeck.description)).toBe('An artifact deck.');
});

test('deck swipes move one category without wrapping or capturing vertical scrolling and controls', async ({ page }) => {
  test.skip(await page.evaluate(() => cardPanelEnabled()), 'Mobile tab and dropdown layout');
  const active = page.locator('.builder-tabs [aria-selected="true"]');
  for (const [dx, name] of [[140, 'Decklist'], [-140, 'Stats'], [-140, 'Inspiration'],
    [-140, 'Inspiration'], [140, 'Stats'], [140, 'Decklist'], [140, 'Decklist']]) {
    expect(await swipeDeck(page, { dx })).toBe(true);
    await expect(active).toHaveAccessibleName(name);
  }
  expect(await swipeDeck(page, { dx: 5, dy: 120 })).toBe(false);
  await expect(active).toHaveAccessibleName('Decklist');
  expect(await swipeDeck(page, { dx: -140, selector: '#deckQuickSearch' })).toBe(false);
  await expect(active).toHaveAccessibleName('Decklist');
  await page.evaluate(() => {
    const strip = document.createElement('div');
    strip.id = 'deckTestHorizontal';
    strip.style.cssText = 'width:100px;overflow-x:auto;';
    strip.innerHTML = '<div style="width:400px;height:40px">Scrollable chart</div>';
    document.getElementById('builderBody').appendChild(strip);
  });
  expect(await swipeDeck(page, { dx: -140, selector: '#deckTestHorizontal' })).toBe(false);
  await expect(active).toHaveAccessibleName('Decklist');
  await page.getByRole('button', { name: 'Filter deck cards', exact: true }).click();
  expect(await swipeDeck(page, { dx: -140, selector: '.deck-editor-body' })).toBe(false);
  // The dialog makes background tabs inert until it closes.
  await expect(active).toHaveAttribute('aria-label','Decklist');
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

test('sort sits after advanced filters while the view selector floats next to Add', async ({ page }) => {
  test.skip(await page.evaluate(() => cardPanelEnabled()), 'Mobile tab and dropdown layout');
  const filter = await page.locator('#dockFilterChev').boundingBox();
  const sort = await page.locator('#deckMeterRow #deckSortBtn').boundingBox();
  expect(sort.x).toBeGreaterThanOrEqual(filter.x + filter.width);
  expect(sort.y).toBeCloseTo(filter.y, 1);
  for (const width of [page.viewportSize().width, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('.deck-list-tools [aria-label="Estimated deck value"]')).toBeVisible();
    await expect(page.locator('.deck-view-picker')).toBeVisible();
    const picker = page.locator('#deckViewDock summary');
    const view = await picker.boundingBox();
    const add = await page.locator('#dockAddCards').boundingBox();
    expect(view.x + view.width).toBeLessThan(add.x);
    expect(view.height).toBeLessThan(add.height);
    expect(view.y + view.height / 2).toBeCloseTo(add.y + add.height / 2, 1);
    await page.evaluate(() => pageScroller().scrollTop = 300);
    expect(await picker.boundingBox()).toEqual(view);
    await page.evaluate(() => pageScroller().scrollTop = 0);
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
  expect((await inactive.first().boundingBox()).height).toBeCloseTo(Math.min(66, Math.max(40, full.width * .22)),0);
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

test('desktop edge stretch stays off for deck list and stats and works for search', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop scroll feedback');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluate(() => {
    setDlView('grid');
    render();
  });
  const check = async (viewport, stretch = false) => {
    const bounds = await viewport.boundingBox();
    await viewport.hover({ position: { x: 12, y: 100 } });
    await page.mouse.wheel(0, 500);
    await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await page.mouse.wheel(0, -5000);
    await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBe(0);
    const progress = () => viewport.evaluate((el) => el.getAnimations({ subtree: true })
      .filter((animation) => animation.id === 'scroll-edge-stretch')
      .map((animation) => animation.currentTime));
    if (stretch) await expect.poll(async () => Math.max(0, ...await progress())).toBeGreaterThan(20);
    else expect(await progress()).toEqual([]);
    expect(await viewport.boundingBox()).toEqual(bounds);
    await expect.poll(progress).toEqual([]);
  };
  const deck = page.locator('.deck-workspace > .tab-viewport');
  await check(deck);
  await openDeckSection(page, 'Stats');
  const toggle = page.locator('#desktopDeckStats .deck-stats-toggle');
  const layout = page.locator('#desktopDeckStats .deck-stats-layout');
  await toggle.click();
  await expect(layout).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(layout).toBeVisible();
  expect(await page.evaluate(() => histWhen(new Date(2026, 3, 5, 9, 7).getTime()))).toBe('05/04/2026');
  await check(deck);
  await page.evaluate(() => {
    state.searchRan = true;
    state.searchResults = [...workspaceDeck.cards];
    switchPage('search');
  });
  await check(page.locator('.search-page > .tab-viewport'), true);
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
  expect(peek).toBeCloseTo(Math.min(66, Math.max(40, (await stack.boundingBox()).width * .22)),0);
  expect((await stack.locator('.vg-card').first().boundingBox()).height).toBeCloseTo(peek,0);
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

test('a deck category frame stretches with its heading and cards on mobile and stays still on desktop', async ({ page },info) => {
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
  if(info.project.name==='desktop'){
    // Desktop deck workspaces intentionally disable edge stretching.
    await viewport.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    expect(await viewport.evaluate(el=>el.getAnimations({subtree:true})
      .some(a=>a.id==='scroll-edge-stretch'))).toBe(false);
    expect(await creatures.boundingBox()).toEqual(frame);
    return;
  }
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
  await expect(dots).toBeHidden();
  await expect(action).toHaveAccessibleDescription('Deck needs attention');
  const actionBox = await action.boundingBox();
  const warningBox = await warning.boundingBox();
  expect(warningBox.x + warningBox.width / 2).toBeCloseTo(actionBox.x + actionBox.width / 2, 0);
  expect(warningBox.y + warningBox.height / 2).toBeCloseTo(actionBox.y + actionBox.height / 2, 0);
  await expect(page.getByRole('region', { name: 'Deck summary', exact: true }).locator('[role="status"]')).toHaveCount(0);
  await action.click();
  const menu = page.getByRole('region', { name: 'Deck actions', exact: true });
  const text = menu.locator('#deckIssueText');
  await expect(text).toContainText('30 to add');
  await expect(warning).not.toHaveClass(/land-advice/);
  const name = await menu.getByRole('heading', { name: 'Archive of the Tides' }).boundingBox();
  expect((await text.boundingBox()).y).toBeGreaterThan(name.y + name.height);
  await page.evaluate(() => {
    const base = workspaceDeck.cards[0];
    workspaceDeck.cards = Array.from({ length: 60 }, (_, i) => ({ ...base, id: 'legal-' + i, name: 'Legal ' + i, type_line: 'Creature' }));
    workspaceDeck.maybeboard = [];
    refreshCapDeckCount(workspaceDeck);
  });
  await expect(text).toContainText('Add 21 lands');
  await expect(warning).toHaveClass(/land-advice/);
  await expect(dots).toBeHidden();
  await expect(warning).toBeVisible();
  await expect(page.locator('#deckLands #landAdviceIcon')).toHaveAttribute('title', /Add 21 lands/);
  await expect(warning).toHaveCSS('color', 'rgb(255, 206, 66)');
  const setLands = count => page.evaluate(count => {
    workspaceDeck.cards = Array.from({length:60}, (_,i) => ({
      ...workspaceDeck.cards[59], name: i<count ? 'Island' : 'Legal '+i,
      type_line:i<count ? 'Basic Land — Island' : 'Creature'
    }));
    refreshCapDeckCount(workspaceDeck);
  },count);
  await setLands(17);
  await expect(text).toContainText('Add 4 lands');
  await setLands(25);
  await expect(text).toContainText('Remove 4 lands');
  await setLands(24);
  await expect(page.locator('#landAdviceIcon')).toBeHidden();
  await expect(text).toBeHidden();
  await menu.getByRole('button', { name: 'Back to deck', exact: true }).click();
  await expect(warning).toBeHidden();
  await expect(dots).toBeVisible();
  const circles = dots.locator('circle');
  const first = await circles.first().boundingBox();
  const last = await circles.last().boundingBox();
  expect(first.x).toBeCloseTo(last.x, 0);
  expect(last.y).toBeGreaterThan(first.y);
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

test('Deck shortcuts in desktop navigation use the open deck and leave general Tools available', async ({page},info) => {
  const nav = page.locator('.app > nav.app-navigation');
  const group = nav.locator('.rail-deck');
  if (info.project.name !== 'desktop') {
    await expect(group).toHaveCount(0);
    return;
  }
  await expect(nav.locator('.rail-deck + .rail-tools [data-rail-page="lands"]')).toBeVisible();
  await expect(group.locator('.tab-label')).toHaveText(['Land Calculator','Inspiration']);
  await group.getByRole('button',{name:'Land Calculator for this deck'}).click();
  await expect(page.locator('#lands-panel')).toHaveAttribute('data-panel-side','left');
  await expect(page.locator('#lands-panel')).toContainText('Archive of the Tides');
  await page.locator('#landClose').click();
  await group.getByRole('button',{name:'Inspiration for this deck'}).click();
  await expect(page.locator('.deck-inspiration')).toBeVisible();
  await expect(group.locator('.active')).toHaveText('Inspiration');
  await page.locator('#desktopBackToDeck').click();
  await expect(group.locator('.active')).toHaveCount(0);
  await page.evaluate(() => {
    workspaceDeck.format = 'commander';
    refreshDecklistBox(workspaceDeck);
  });
  const similar = group.getByRole('button',{name:'Similar Decks'});
  await expect(similar).toHaveCount(0);
  await page.evaluate(() => {
    workspaceDeck.admiral = {...workspaceDeck.cards[0],name:'Archive Captain',type_line:'Legendary Creature — Wizard'};
    refreshDecklistBox(workspaceDeck);
  });
  await expect(similar).toBeVisible();
  const desktopSize = page.viewportSize();
  for (const height of [680,768,900,1100]) {
    await page.setViewportSize({width:1280,height});
    await nav.screenshot({path:'var/previews/deck-rail-'+height+'.png'});
    await expect(similar).toHaveCSS('height','44px');
    await expect(nav).toHaveCSS('padding-top','16px');
    await nav.locator('.rail-preferences').scrollIntoViewIfNeeded();
    await expect(nav.locator('.rail-preferences')).toBeInViewport({ratio:0.99});
    await nav.evaluate(el=>el.scrollTop=0);
  }
  await page.setViewportSize(desktopSize);
  const queries = [];
  await page.route('**/api/inspiration?*',route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('tab') === 'decks') queries.push(params.get('leader'));
    return route.fulfill({ json:{decks:[{tags:['Wizards'],urlhash:'test-deck'}]} });
  });
  await similar.click();
  const reco = page.locator('#recoOverlay');
  await expect(reco.getByRole('tab',{name:'Decks'})).toHaveAttribute('aria-selected','true');
  await expect(reco.locator('.detail-decks')).toContainText('Wizards');
  expect(queries).toEqual(['archive-captain']);
  await expect(group).toBeHidden();
  await reco.getByRole('button',{name:'Back to deck'}).click();
  await expect(similar).toBeVisible();
  await page.evaluate(() => {
    workspaceDeck.partner = {...workspaceDeck.admiral,name:'Archive Partner'};
    edhrecFetchJson = async () => ({container:{json_dict:{cardlists:[]}}});
  });
  await similar.click();
  await expect(reco.locator('.detail-decks')).toContainText('Wizards');
  expect(queries.at(-1)).toBe('archive-captain-archive-partner');
  await reco.getByRole('button',{name:'Back to deck'}).click();
  await page.evaluate(() => {
    workspaceDeck.admiral = null;
    workspaceDeck.partner = null;
    refreshDecklistBox(workspaceDeck);
  });
  await expect(similar).toHaveCount(0);
  await nav.locator('[data-page="decks"]').click();
  await expect(group).toHaveCount(0);
});

test('deck Inspiration is a tab, Deck Log is hidden, and replacing an existing deck is absent', async ({ page }) => {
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
  await expect(page.locator('#menuBtn')).toBeHidden();
  await openDeckSection(page,'Decklist');
  await page.locator('#menuBtn').click();
  await expect(page.locator('#menuPop #dockInspire,#menuPop #mImport')).toHaveCount(0);
  await expect(page.locator('#menuPop :is(#deckLog, #mVersions, #mInspiration)')).toHaveCount(0);
  await expect(page.locator('.deck-list-tools')).toBeVisible();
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
  if (info.project.name === 'desktop') {
    await expect(page.locator('#inspSortBtn + #inspGroupBtn')).toBeVisible();
    await expect(page.locator('.app-header #desktopBackToDeck')).toBeVisible();
  }
  await expect(page.locator('#inspQuery')).toHaveCount(0);
  await page.locator('#bsChev').click();
  await expect(page.locator('#advancedSearchBody .deck-reco-filters')).toBeVisible();
  await page.locator('#inspColor [data-cs]').click();
  await page.locator('#inspColor [data-val="U"]').click();
  await expect(page.locator('#inspColor .cselect-panel')).toHaveCount(0);
  await page.locator('#inspTheme [data-cs]').click();
  await page.locator('#inspTheme [data-val=draw]').click();
  await dismissFilters(page);
  await expect(page.locator('#advancedSearchScreen')).toHaveCount(0);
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

test('collapsing pinned Inspiration recommendations shows the next section from its first card',async({page})=>{
  await page.evaluate(()=>{
    const base=workspaceDeck.cards[0];
    workspaceDeck.format='commander';
    workspaceDeck.admiral={...base,name:'Example leader',type_line:'Legendary Creature — Wizard'};
    const pool=Array.from({length:80},(_,i)=>({...base,name:'Suggestion '+i,id:'pick-'+i}));
    const sections=['Creatures','Instants'].map((header,i)=>({
      header,names:pool.slice(i*40,i*40+40).map(card=>card.name),
    }));
    state._inspEdh={[inspLeaderKey(workspaceDeck)]:{pool,sections,themes:[]}};
    render();
  });
  await openDeckSection(page,'Inspiration');
  const groups=page.locator('#inspireResults .deck-inspiration-category');
  await expect(groups).toHaveCount(2);
  const heading=groups.first().locator('summary');
  await heading.evaluate(el=>el.closest('.tab-viewport').scrollTop+=el.getBoundingClientRect().top+320);
  const edge=(await heading.boundingBox()).y;
  await heading.click();
  await expect(groups.first().locator('.inspiration-category-body')).toBeHidden();
  const next=await groups.last().locator('summary').boundingBox();
  expect(Math.abs(next.y-edge)).toBeLessThan(1);
  const tile=groups.last().locator('.sr-tile').first();
  await expect(tile).toBeInViewport();
  expect((await tile.boundingBox()).y).toBeGreaterThanOrEqual(next.y+next.height-1);
});

test('deck Inspiration keeps EDHREC sections, ranks and shared selections', async ({page},info) => {
  await page.evaluate(()=>{
    const base=workspaceDeck.cards[0];
    workspaceDeck.format='commander';
    workspaceDeck.admiral={...base,name:'Example leader',type_line:'Legendary Creature — Wizard'};
    const pool=Array.from({length:34},(_,i)=>({...base,name:'Suggestion '+i,id:'pick-'+i}));
    const sections=[
      {header:'New Cards',names:[pool[2].name,base.name,pool[0].name]},
      {header:'Top Cards',names:[pool[2].name]},
      {header:'High Synergy Cards',names:[pool[1].name,pool[2].name,pool[2].name]},
      {header:'Creatures',names:pool.map(c=>c.name)},
      {header:'Instants',names:[base.name]},
    ];
    state._inspEdh={[inspLeaderKey(workspaceDeck)]:{pool:[...pool,base],sections,themes:[]}};
    render();
  });
  await openDeckSection(page,'Inspiration');
  const sections=page.locator('#inspireResults .deck-inspiration-category');
  await expect(sections.locator('h2')).toHaveText(['New Cards','Popular','High Synergy Cards','Creatures']);
  await expect(sections.locator('.inspiration-category-count')).toHaveText(['2','1','2','34']);
  const first=sections.first().locator('.sr-tile').first();
  await expect(first).toHaveAttribute('aria-label','Suggestion 2');
  await first.press('Space');
  await expect(page.locator('#dockAddCards')).toHaveAttribute('aria-label',/^1 selected/);
  await expect(sections.locator('[aria-pressed=true]')).toHaveCount(4);
  await first.press('Space');
  await sections.first().locator('summary').click();
  await expect(first).toBeHidden();
  await page.evaluate(()=>state._inspRepaint());
  await expect(sections.first().locator('.inspiration-category-body')).toBeHidden();
  const edge=await page.evaluate(()=>(document.querySelector('.builder-tabs')||document.querySelector('.app-header')).getBoundingClientRect().bottom);
  await expect.poll(()=>sections.last().evaluate(el=>{
    el.closest('.tab-viewport').scrollTop+=el.getBoundingClientRect().top+175;
    return el.querySelector('summary').getBoundingClientRect().top;
  })).toBeCloseTo(edge,0);
  if(info.project.name==='desktop'){
    await page.locator('#inspGroupBtn').click();
    await page.locator('#tileMenuPop button').filter({hasText:'None'}).click();
    await expect(sections).toHaveCount(0);
    await expect(page.locator('#inspireResults [aria-label="Suggestion 2"]')).toHaveCount(1);
  }
});

test('deck Inspiration filters a single list and keeps scroll position on a late repaint', async ({ page }) => {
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
  const tiles = page.locator('#inspireResults .sr-tile');
  await expect(tiles).toHaveCount(13);
  await expect(page.locator('#inspJump, #goDecklistBtn, #inspireResults .add-btn, #inspireResults .edh-more')).toHaveCount(0);
  await expect(page.locator('#dockAddCards')).toBeHidden();
  await page.locator('#bsChev').click();
  await page.locator('#inspTheme [data-cs]').click();
  await expect(page.locator('#inspTheme .cs-typeahead input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#inspTheme .cs-typeahead')).toHaveCount(0);
  await page.locator('#inspGroup [data-cs]').click();
  await page.locator('#inspGroup [data-val="Utility Lands"]').click();
  await expect(tiles).toHaveCount(1);
  await page.locator('#inspGroup [data-cs]').click();
  await page.locator('#inspGroup [data-val=""]').click();
  await dismissFilters(page);
  await expect(page.locator('#advancedSearchScreen')).toHaveCount(0);
  await expect(tiles).toHaveCount(13);
  // Let the filter close finish restoring the viewport before simulating a new scroll.
  await page.waitForFunction(() => pageScroller().dataset.restoreScroll == null);
  const before = await page.evaluate(()=> {
    const sc=pageScroller();
    sc.scrollTop=275;
    return sc.scrollTop;
  });
  await page.evaluate(()=> {
    inspThemesArrived(inspLeaderKey(workspaceDeck));
    state._inspRepaint();
  });
  expect(await page.evaluate(()=>pageScroller().scrollTop)).toBe(before);
  await page.evaluate(()=> {
    workspaceDeck.cards.push({name:'New pick 0 // Other face',proxy:true});
    state._inspRepaint();
  });
  await expect(tiles).toHaveCount(12);
});

test('deck Inspiration orders cards and adds selections to each enabled board', async ({page},info) => {
  await page.evaluate(() => {
    workspaceDeck.format = 'commander';
    workspaceDeck.admiral = {...workspaceDeck.cards[0],name:'Captain',type_line:'Legendary Creature — Wizard'};
    workspaceDeck.houseRules = { enableCommanderSideboards: true };
    const pool = ['Zulu', 'Alpha', 'Delta', 'Beta', 'Echo'].map((name,i) => ({
      ...workspaceDeck.cards[i], name, id: name, colors:i===2?[]:['U']
    }));
    state._inspEdh = {[inspLeaderKey(workspaceDeck)]: {pool, sections:[], themes:[]}};
    render();
  });
  await openDeckSection(page,'Inspiration');
  const tiles = page.locator('#inspireResults .sr-tile');
  await expect(tiles).toHaveCount(5);
  if(info.project.name==='desktop'){
    const controls = page.locator('#recommendationTools');
    await expect(controls.locator('input[type=range]')).toBeVisible();
    await controls.locator('#inspSortBtn').click();
    await page.locator('#tileMenuPop button').filter({hasText:'Name · Ascending'}).click();
    await expect(tiles.first()).toHaveAttribute('aria-label','Alpha');
    for(const group of ['Type','Color']){
      await controls.locator('#inspGroupBtn').click();
      await page.locator('#tileMenuPop button').filter({hasText:group}).click();
      await expect(page.locator('#inspireResults h2').first()).toBeVisible();
    }
  }
  const fab=page.locator('#dockAddCards');
  for(const [label, board, remaining] of [['deck','cards',3],['maybeboard','maybeboard',2],['sideboard','sideboard',1]]){
    const first = tiles.first();
    const chosen = await first.getAttribute('aria-label');
    await first.hover();
    await page.mouse.down();
    await expect(first).toHaveAttribute('aria-pressed','true');
    await page.mouse.up();
    if(board==='cards') await tiles.nth(1).click();
    await expect(fab).toBeVisible();
    await fab.click();
    await page.locator('#fabMenu button').filter({hasText:'Add to '+label}).click();
    await expect(tiles).toHaveCount(remaining);
    expect(await page.evaluate(([board, chosen])=>workspaceDeck[board].some(c=>c.name===chosen),[board,chosen])).toBe(true);
    await expect(fab).toBeHidden();
  }
  await page.evaluate(()=>workspaceDeck.houseRules.enableCommanderSideboards=false);
  await tiles.first().press('Space');
  await fab.click();
  await expect(page.locator('#fabMenu')).not.toContainText('Add to sideboard');
  await page.locator('#fabMenu button').filter({hasText:'Deselect all'}).click();
  await expect(fab).toBeHidden();
});

test('Deck Actions stays open across dialogs and restores the current deck', async ({ page }, info) => {
  await page.locator('#menuBtn').click();
  const menu = page.locator('#menuPop');
  await expect(menu.locator('#mVersions, #deckLog, #htNew')).toHaveCount(0);
  for (const [action, close] of [
    ['renameDeckBtn', '#inAppPrompt .dialog-close'],
    ['mExport', '#deckExportClose'],
    ['mShare', '#deckShareClose'],
    ['mDeckSettings', '#deckSettingsClose'],
    ['mFormat', '#formatPicker .dialog-close'],
    ['mVirtual', '#inAppConfirm .dialog-close'],
    ['mDelete', '.modal-sheet .dialog-close'],
    ['deckLands', info.project.name === 'desktop' ? '#landClose' : '#landDeckBack'],
  ]) {
    await menu.locator('#' + action).click();
    const button = page.locator(close);
    await expect(button).toBeVisible();
    if (close !== '#landDeckBack') await expect(menu).toBeAttached();
    if (action === 'mExport') {
      // Sample both controls in the same frame while the sheet slides into view.
      const [copy, download] = await page.evaluate(() => ['copyExport', 'downloadExport'].map(id =>
        document.getElementById(id).getBoundingClientRect().toJSON()));
      expect(copy.y).toBeCloseTo(download.y, 0);
      expect(copy.x + copy.width).toBeLessThan(download.x);
    }
    await button.click({timeout: 3000});
    await expect(button).toHaveCount(0);
    await expect(menu).toBeVisible();
    await expect.poll(() => page.evaluate(() => state.overlayStack.at(-1)?.id)).toBe('deckMenu');
  }
  await menu.locator('#deckActionsClose').click();
  await expect(menu).toHaveCount(0);
  await expect(page.locator('#decklistBox')).toBeVisible();
});

test('desktop deck banner changes artwork, description and adds cards in place', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Desktop overview');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.evaluate(() => {
    state.theme = 'dark';
    applyTheme();
    workspaceDeck.cards[2].image_uris.art_crop = '/og-image.png';
    workspaceDeck.cards[1].image_uris.art_crop = '/icon-512.png';
    workspaceDeck.cards[0].image_uris.art_crop = '/icon-192.png';
    render();
  });
  const image = page.locator('#deckBannerImage');
  await expect(image).toHaveAttribute('src', '/og-image.png');
  const original = page.viewportSize();
  for (const width of [2220, original.width]) {
    await page.setViewportSize({ width, height: original.height });
    const rail = await page.locator('.app-navigation').boundingBox();
    const banner = await page.locator('.deck-banner').boundingBox();
    expect(banner.x).toBeCloseTo(rail.x + rail.width, 0);
    expect(banner.x + banner.width).toBeCloseTo(width, 0);
    expect(banner.y).toBeCloseTo(0, 0);
    await expect(image).toHaveCSS('filter', /blur/);
    const title = await page.locator('.deck-banner h1').boundingBox();
    expect(title.y).toBeGreaterThan(rail.y);
  }
  await expect(page.locator('.deck-banner h1')).toHaveText('Archive of the Tides');
  await expect(page.locator('#deckBannerDescription')).toHaveAttribute('placeholder', 'Change description');
  await page.screenshot({path:'var/previews/deck-banner.png', animations:'disabled'});
  await page.locator('#deckBannerWarning').click();
  await expect(page.locator('#deckIssueText')).toBeVisible();
  await page.locator('#deckActionsClose').click();
  await expect(page.locator('#menuPop')).toHaveCount(0);
  await page.locator('#deckBannerDescription').click();
  await page.locator('#deckBannerDescription').fill('Draw cards and take control.');
  await expect(page.locator('#deckDescriptionOverlay')).toHaveCount(0);
  await page.locator('#deckFormatValue').click();
  await expect(page.locator('#formatPicker')).toBeVisible();
  await page.locator('#formatPicker .dialog-close').click();
  await expect(page.locator('#deckBannerDescription')).toHaveValue('Draw cards and take control.');
  expect(await page.evaluate(() => workspaceDeck.description)).toBe('Draw cards and take control.');
  await page.locator('#deckBannerChange').click();
  await page.locator('[data-cover-index="1"]').click();
  await expect(image).toHaveAttribute('src', '/icon-512.png');
  await page.locator('#deckBannerChange').click();
  await page.locator('#tileCoverAutomatic').click();
  await expect(image).toHaveAttribute('src','/og-image.png');
  await page.evaluate(() => {
    const card = {n:'Arcane Adept', tl:'Creature', id:'abcd', ci:'U', c:'U', mv:2, lg:'legal'};
    _bulkIdx = {cards:[card], byName:new Map([['arcane adept',card]]), tagByOid:new Map(), rulByOid:new Map()};
  });
  const input = page.locator('#deckQuickSearch');
  await input.fill('arca');
  await page.locator('#nameSuggest .ns-opt').first().click({timeout: 4000});
  await expect(input).toHaveValue('');
  await expect(page.locator('#deckCardCountValue')).toHaveText('31 / 60');
  expect(await page.evaluate(() => workspaceDeck.cards.at(-1).name)).toBe('Arcane Adept');
  await page.evaluate(() => {
    window.openScannerCamera = ({mode, deckId}) => { window.scanTarget = {mode, deckId}; };
  });
  await page.locator('#deckQuickScan').click();
  expect(await page.evaluate(() => window.scanTarget)).toEqual({mode:'deck', deckId:'workspace-deck'});
  await page.evaluate(() => {
    state.guild = 'azorius';
    state.theme = 'light';
    applyTheme();
    workspaceDeck.format = 'commander';
    workspaceDeck.admiral = workspaceDeck.cards.shift();
    render();
  });
  await expect(image).toHaveAttribute('src', '/icon-192.png');
  await expect(page.locator('.deck-banner .bracket-details')).toBeVisible();
  await page.screenshot({path:'var/previews/deck-banner-light.png', animations:'disabled'});
  expect(errors).toEqual([]);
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
  const menu=page.getByRole('region',{name:'Deck actions',exact:true});
  await expect(menu.locator('#deckBulkEdit, [data-deck-type]')).toHaveCount(0);
  if(info.project.name==='desktop'){
    const theme=await menu.locator('#mShare .hub-icon').evaluate(el=>{
      const sample=document.createElement('span');
      sample.style.color='var(--scheme-icon)';
      el.appendChild(sample);
      const result=[getComputedStyle(el).color,getComputedStyle(sample).color];
      sample.remove();
      return result;
    });
    expect(theme[0]).toBe(theme[1]);
    await expect(menu.locator('#mPlaytest .hub-icon')).toHaveCSS('color',theme[1]);
  }
  const groups=await menu.locator('.deck-menu-group:has(> h2)').evaluateAll(groups=>groups.map(group=>({
    title:group.querySelector('h2').textContent,buttons:[...group.querySelectorAll('.hub-card')].map(button=>button.id),
  })));
  expect(groups).toEqual([
    {title:'Deck building',buttons:['mPlaytest','deckLands']},
    {title:'Share & export',buttons:['mExport','mShare']},
    {title:'Deck settings',buttons:['mDeckArtwork','mDeckSettings','mFormat','mVirtual']},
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
    // The full-bleed banner deliberately extends into the page gutters.
    const tools = page.locator('.deck-list-tools');
    const toolbar = tools.locator('.deck-banner-tools');
    expect(await (await toolbar.isVisible() ? toolbar : tools).evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  });
}

async function showFullHistory(history) {
  const full = history.getByRole('button',{name:'Full history'});
  if (await full.isVisible()) {
    await expect(history.locator('.history-preview')).toBeVisible();
    await full.click();
    await expect(history.locator('.history-preview')).toBeHidden();
  }
}

test('Deck history shows one row per local day, hides round trips and undoes only the selected printing', async ({page},info) => {
  await page.evaluate(() => {
    const d = workspaceDeck;
    d.createdAt = new Date(2025, 1, 3, 10, 30).getTime();
    const [regular, temp, old] = d.cards;
    d.cards.splice(2, 1);
    const foil = {...regular, _foilPick:true, proxy:false};
    // Ownership is computed from cards already on the board, as in the add-card flow.
    d.cards.push(foil);
    ensurePlayingOwnership(d, [foil]);
    const record = (type, card, extra = {}) => logDeckChange(d, {type, card, name:card.name, ...extra});
    record('add', old);
    d.changelog[0].ts = new Date(2025, 1, 4, 23, 55).getTime();
    record('remove', old);
    d.changelog[0].ts = new Date(2025, 1, 5, 0, 5).getTime();
    record('add', temp);
    record('toMaybe', temp);
    record('moveBoard', temp, {from:'maybe',to:'side'});
    record('removeSide', temp);
    record('addMaybe', temp);
    record('removeMaybe', temp);
    record('addSide', temp);
    record('removeSide', temp);
    record('add', foil);
    record('add', regular);
    record('remove', regular);
    // Simulate reopening the deck from storage where history has separate card objects.
    d.changelog = structuredClone(d.changelog);
    refreshDesktopDeckStats(d);
  });
  await openDeckSection(page, 'Stats');
  const history = page.locator('.stats-history');
  await showFullHistory(history);
  const days = history.locator('.hist-day');
  await expect(days).toHaveCount(4);
  await expect(history.locator('summary span').allTextContents()).resolves.toEqual([
    await page.evaluate(() => histWhen(Date.now())), '05/02/2025', '04/02/2025', '03/02/2025',
  ]);
  await days.last().locator('summary').click();
  await expect(days.last().locator('.ht-n')).toHaveText('Deck created · Archive of the Tides · Modern');
  await expect(days.last().locator('.ht-s')).toHaveText('10:30');
  await expect(days.last().locator('.undo-btn')).toHaveCount(0);
  await days.first().locator('summary').click();
  await expect(days.first().locator('tr')).toHaveCount(1);
  await expect(days.first().locator('tr')).toContainText('Archive 00');
  await expect(history).not.toContainText('Archive 01');
  await history.scrollIntoViewIfNeeded();
  await page.screenshot({path:'var/previews/daily-history-'+info.project.name+'.png'});
  await days.first().getByRole('button',{name:'Undo'}).click();
  await expect(days).toHaveCount(3);
  await expect(days.last().locator('tr')).toBeVisible();
  expect(await page.evaluate(() => workspaceDeck.cards.filter(c => c.name === 'Archive 00').map(c=>!!c._foilPick))).toEqual([false]);
  await days.first().locator('summary').click();
  await expect(days.first().locator('.ht-n')).toContainText('Removed');
  await days.first().locator('summary').click();
  await expect(days.first().locator('tr')).toBeHidden();
  await days.first().locator('summary').click();
  await days.first().getByRole('button',{name:'Undo'}).click();
  await expect(days).toHaveCount(4);
  await expect(days.nth(1).locator('.ht-s')).toHaveText('00:05 · Undone');
  await expect(days.nth(1).locator('.undo-btn')).toHaveCount(0);
  expect(await page.evaluate(() => workspaceDeck.cards.filter(c => c.name === 'Archive 02').length)).toBe(1);
});

test('Deck history distinguishes a starting commander from one chosen later', async ({page}) => {
  const labels = await page.evaluate(() => {
    const card = {...workspaceDeck.cards[0], proxy:false};
    const options = {open:false, persist:false};
    const started = createNewDeck('Started', 'commander', card, null, options);
    const later = createNewDeck('No leader yet', 'commander', null, null, options);
    later.admiral = card;
    logDeckChange(later, {type:'admiral', card, name:card.name});
    later.name = 'Renamed';
    return [started,later].map(deck => {
      const restored = JSON.parse(JSON.stringify(slimDeckForSave(deck)));
      const creation = deckHistoryDays(restored).flatMap(day => day.changes).find(e => e.type === 'created');
      return histLabel(creation).html;
    });
  });
  expect(labels).toEqual(['Deck created with Archive 00', 'Deck created · No leader yet · Commander']);
});

test('Deck history keeps the original commander and lets players edit and clear reasons', async ({page}) => {
  await page.evaluate(() => {
    const d = workspaceDeck;
    const commander = d.cards[0];
    d.createdAt = Date.now();
    d.format = 'commander';
    d.admiral = commander;
    d.creation = deckCreationSnapshot(d);
    d.admiral = d.cards[1];
    logDeckChange(d, {type:'admiral', name:d.admiral.name, card:d.admiral, prev:commander});
    refreshDesktopDeckStats(d);
  });
  await openDeckSection(page, 'Stats');
  const history = page.locator('.stats-history');
  await showFullHistory(history);
  await history.locator('summary').click();
  const creation = history.locator('.hist-row').last();
  await expect(creation.locator('.ht-n')).toHaveText('Deck created with Archive 00');
  await expect(creation.locator('img')).toHaveAttribute('src','/icon-192.png');
  const change = history.locator('.hist-row').first();
  const reason = 'More draw <b>and</b> ramp';
  await change.locator('.ht-n').click();
  const dialog = page.getByRole('dialog',{name:'Reason for change'});
  await dialog.getByRole('textbox').fill(reason);
  await dialog.locator('.dialog-close').click();
  await expect(change.locator('.hist-reason')).toHaveText(reason);
  expect(await page.evaluate(() => slimDeckForSave(workspaceDeck).changelog[0].reason)).toBe(reason);
  await change.locator('.ht-n').click();
  await expect(dialog.getByRole('textbox')).toHaveValue(reason);
  await dialog.getByRole('textbox').fill('');
  await dialog.locator('.dialog-close').click();
  await expect(change.locator('.hist-reason')).toBeEmpty();
  expect(await page.evaluate(() => workspaceDeck.changelog[0].reason)).toBeUndefined();
});

test('Undo restores board transfers and hides only changes reversed on the same day', async ({page}) => {
  const result = await page.evaluate(() => {
    const d = workspaceDeck;
    const c = d.cards[0];
    const restore = (to) => {
      const index = d.cards.indexOf(c);
      if (!moveDeckCardBetweenBoards(d, c, 'main', index, to)) throw Error('Move failed');
      const id = d.changelog[0].id;
      if (!undoDeckChange(d, id)) throw Error('Undo failed');
      return [d.cards.includes(c), deckBoard(d, to).includes(c), deckHistoryDays(d).length];
    };
    return [restore('side'), restore('maybe')];
  });
  expect(result).toEqual([[true,false,0],[true,false,0]]);
});

test('Deck history groups repeated additions and removals, edits all reasons and undoes the row', async ({page},info) => {
  await page.evaluate(() => {
    const d = workspaceDeck;
    const base = {...d.cards[3], proxy:false};
    for (let i=0; i<4; i++) {
      const plains = {...base, name:'Plains', type_line:'Basic Land — Plains'};
      d.cards.push(plains);
      logDeckChange(d, {type:'add', card:plains, name:plains.name});
      d.changelog[0].ts = new Date().setHours(8, 15, i);
      const island = {...base, name:'Island'};
      logDeckChange(d, {type:'remove', card:island, name:island.name, slot:'main'});
      d.changelog[0].ts = new Date().setHours(8, 20+i);
    }
    d.changelog = structuredClone(d.changelog);
    refreshDesktopDeckStats(d);
  });
  await openDeckSection(page, 'Stats');
  const history = page.locator('.stats-history');
  await showFullHistory(history);
  await history.locator('summary').click();
  await expect(history.locator('.ht-n')).toHaveText(['Removed x4 Island','Added x4 Plains']);
  await expect(history.locator('.ht-s')).toHaveText(['08:20–08:23','08:15']);
  await history.getByRole('button',{name:'Added x4 Plains'}).click();
  const dialog = page.getByRole('dialog',{name:'Reason for change'});
  await dialog.getByRole('textbox').fill('More white sources');
  await dialog.locator('.dialog-close').click();
  expect(await page.evaluate(() => workspaceDeck.changelog.filter(e=>e.reason === 'More white sources').length)).toBe(4);
  await expect(page.locator('#inAppPrompt')).toHaveCount(0);
  await history.screenshot({path:'var/previews/grouped-history-'+info.project.name+'.png'});
  await history.locator('tr').first().getByRole('button',{name:'Undo'}).click();
  await expect(history.locator('.ht-n')).toHaveText('Added x4 Plains');
  await expect(history.locator('.hist-reason')).toHaveText('More white sources');
  expect(await page.evaluate(() => workspaceDeck.cards.filter(c=>c.name === 'Island').length)).toBe(4);
  await history.getByRole('button',{name:'Undo'}).click();
  await expect(history.locator('.hist-day')).toHaveCount(0);
  expect(await page.evaluate(() => workspaceDeck.cards.filter(c=>c.name === 'Plains').length)).toBe(0);
});

test('Deck history leaves all copies unchanged when a grouped Undo cannot finish', async ({page}) => {
  const result = await page.evaluate(() => {
    const d = workspaceDeck;
    const c = d.cards[3];
    for (let i=0; i<2; i++) logDeckChange(d, {type:'add', card:{...c}, name:c.name});
    const ids = d.changelog.map(change=>change.id);
    const ok = undoDeckChange(d, ids);
    return [ok, d.cards.includes(c), d.changelog.length, d.changelog.some(e=>e.undone)];
  });
  expect(result).toEqual([false,true,2,false]);
});

test('Daily history hides only matching companion round trips in current and older decks', async ({page}) => {
  const cases = await page.evaluate(() => {
    const card = {...workspaceDeck.cards[0], name:'Test companion', keywords:['Companion'], proxy:true};
    const results = [];
    for (const format of ['modern','commander']) {
      const board = format === 'modern' ? 'side' : 'maybe';
      const deck = {id:'roundtrip-'+format,format, cards:[], maybeboard:[], sideboard:[], companion:card.name};
      deckBoard(deck,board).push(card);
      if (!moveDeckCardBetweenBoards(deck, card, board, 0, 'main')) throw Error('Move failed');
      setDeckCompanion(deck,card);
      results.push(deckHistoryDays(deck).length);
      const [set,move] = deck.changelog;
      move.wasCompanion = false;
      results.push(deckHistoryDays(deck)[0].changes.length);
      delete move.wasCompanion;
      delete set.from;
      results.push(deckHistoryDays(deck).length);
      move.ts -= 86400000;
      results.push(deckHistoryDays(deck).length);
    }
    return results;
  });
  expect(cases).toEqual([0,2,0,2,0,2,0,2]);
});

test('Daily history preserves copy counts, different boards and different finishes', async ({page}) => {
  const cases = await page.evaluate(() => {
    const card = {...workspaceDeck.cards[0], proxy:false, _foilPick:false};
    const change = (type, props={}) => ({type, name:card.name, card:{...card,...props}});
    const types = (...list) => dailyDeckChanges(list.reverse()).map(e=>e.type);
    return [
      types(change('add'),change('add'),change('remove')),
      types(change('remove'),change('add')),
      types(change('add'),change('removeMaybe')),
      types(change('add'),change('remove',{_foilPick:true})),
      types(change('add'),change('remove',{proxy:true})),
      types(change('add'),change('remove',{set:'alt'})),
      types(change('toMain'),change('toMaybe')),
      types(change('add'),change('toMaybe'),change('toMain')),
    ];
  });
  expect(cases).toEqual([['add'],[],['removeMaybe','add'],['remove','add'],['remove','add'],['remove','add'],[],['add']]);
});

test('Recent Changes previews card images and desktop Stats panels sit side by side', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    for (let i=0; i<20; i++) logDeckChange(workspaceDeck, {type:'bulk',name:'Change ' + i});
    const removed = { ...workspaceDeck.cards[0], name: 'Removed archive card' };
    logDeckChange(workspaceDeck, { type: 'remove', name: removed.name, card: removed });
    logDeckChange(workspaceDeck, { type: 'bulk', name: 'Edited deck notes' });
    refreshDesktopDeckStats(workspaceDeck);
  });
  const tools = page.getByRole('region', { name: 'Deck summary', exact: true });
  await expect(page.getByRole('region', { name: 'Deck overview', exact: true })).toHaveCount(0);
  await expect(tools).toBeVisible();
  await expect(tools.locator('.deck-cards-breakdown')).toHaveCount(0);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/deck-summary-columns-${info.project.name}.png` });
  await openDeckSection(page, 'Stats');
  const recent = page.getByRole('region', { name: 'Deck history', exact: true });
  if (info.project.name === 'desktop') {
    await expect(recent.locator('.recent-change:visible')).toHaveCount(4);
  }
  await showFullHistory(recent);
  const day = recent.locator('.hist-day summary');
  await expect(day).toHaveCount(1);
  await expect(day).toContainText(/^\d{2}\/\d{2}\/\d{4}\s*22 changes/);
  await expect(recent.locator('.hist-row').first()).toBeHidden();
  await day.click();
  await expect(recent.locator('.undo-btn')).toHaveText(['Undo']);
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
  }
  expect(history.y).toBeGreaterThan(curve.y + curve.height);
  const thumb = recent.getByRole('button', { name: 'Preview Removed archive card', exact: true });
  await expect(thumb.locator('img')).toHaveJSProperty('naturalWidth', 192);
  await expect(recent.locator('.hist-row')).toHaveCount(22);
  expect(await recent.locator('.stats-scroll').evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
  await expect(recent.locator('.hist-row .hist-thumbnail')).toHaveCount(1);
  await page.screenshot({ path: `var/previews/deck-stats-columns-${info.project.name}.png` });
  await thumb.click();
  await expect(page.locator('#cardSheetOverlay')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#cardSheetOverlay')).toBeHidden();
  await expect(recent.locator('#histMoreBtn')).toHaveCount(0);
  await recent.locator('.hist-row').last().scrollIntoViewIfNeeded();
  await expect(recent.locator('.hist-row').last()).toContainText('Change 0');
  const cast = page.locator('.cast-sum .stats-scroll');
  await expect(page.locator('#castPick, .cast-tip')).toHaveCount(0);
  await expect(cast.locator('.cast-row')).toHaveCount(23);
  expect(await cast.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
  await cast.locator('.cast-row').last().scrollIntoViewIfNeeded();
  expect(await cast.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  await cast.locator('.cast-row').last().click();
  await expect(page.locator('#cardSheetOverlay')).toBeVisible();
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

test('card size slider resizes tiles and stacks without moving focus to search', async ({page}, info) => {
  const size = page.getByRole('slider', { name: 'Card size' });
  if (info.project.name !== 'desktop') return expect(size).toHaveCount(0);
  for (const width of [1000, 1301, 1500]) {
    await page.setViewportSize({width, height: 860});
    await expect(size).toBeVisible();
    await expect(page.locator('#menuBtn')).toBeInViewport({ratio: 0.99});
    await expect(page.locator('#brandTitle')).toBeInViewport();
  }
  for (const mode of ['grid', 'stack']) {
    await page.evaluate(mode => {
      setDlView(mode);
      refreshDecklistBox(workspaceDeck);
    }, mode);
    const card = page.locator('#decklistBox .vg-card').first();
    await size.press('Home');
    await expect.poll(async () => (await card.boundingBox()).width).toBeLessThan(180);
    await size.press('End');
    await expect.poll(async () => (await card.boundingBox()).width).toBeGreaterThan(275);
    await expect(size).toBeFocused();
  }
  await page.keyboard.press('Control+f');
  await expect(page.locator('#deckQuickSearch')).toBeFocused();
});

test('land calculator splits costs and accounts for land sources in editable decks', async ({page},info) => {
  const limits = await page.evaluate(() => {
    const pips = { ...emptyLandCounts(), W: 3, U: 1 };
    const plan = landAllocation(pips, 24, Array(10).fill(['U']));
    const full = landAllocation(pips, 24, Array(25).fill(['U']));
    return [plan.W, plan.U, full.W, full.U, ...SEARCH_FORMATS.map(([id]) => landBaseline(id))];
  });
  expect(limits).toEqual([13, 1, 1, 1, 40, 40, 40, 40, 24, 24, 24, 24, 24, 24]);
  await page.evaluate(() => { state.globalTags = { Captain: ['Landfall'] }; });
  const plan = await page.evaluate(() => deckLandPlan({
    format: 'commander',
    admiral: { name: 'Captain', cmc: 4, mana_cost: '{2}{R}{U}', color_identity: ['R','U'],
      oracle_text: 'Landfall — Whenever a land enters, draw a card.' },
    cards: [
      {name: 'Hybrid', mana_cost: '{3}{R/U}', cmc: 4},
      {name: 'Island', type_line: 'Basic Land — Island'},
      {name: 'Snow-Covered Island', type_line: 'Basic Snow Land — Island'},
      {name: 'Dual', type_line: 'Land', produced_mana: ['R','U']},
      {name: 'Red', type_line: 'Land', produced_mana: ['R']},
    ],
    sideboard: [{name:'Extra',mana_cost:'{G}'}],
  }));
  expect(plan.target).toBe(42);
  expect(plan.pips).toMatchObject({R:1.5,U:1.5,G:0});
  expect(plan.suggested).toMatchObject({R:19,U:21});
  expect(plan.basics.U).toBe(2);
  await page.locator('#menuBtn').click();
  await page.locator('#menuPop #deckLands').click();
  const dialog = page.locator('#lands-panel[data-deck-id], #landPage');
  await expect(dialog).toContainText('21 lands');
  await expect(dialog).toContainText('Island');
  await expect(dialog.locator('table')).toBeInViewport();
  if (info.project.name === 'desktop') {
    for (const selector of ['table', '.land-default'])
      await expect(dialog.locator(selector)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
  await dialog.evaluate(el => Promise.all(el.getAnimations({subtree:true}).map(a => a.finished)));
  await page.screenshot({path:'var/previews/land-plan-'+info.project.name+'.png'});
  if(await page.locator('#landPage').count()){
    await page.locator('#landDeckBack').click();
    await expect(page.locator('#decklistBox')).toBeVisible();
  } else await dialog.locator('[data-tool-back]').click();
  await expect(dialog).toHaveCount(0);
  if (info.project.name === 'desktop') await page.locator('[data-rail-page="lands"]').click();
  else {
    await page.evaluate(() => switchPage('menu'));
    await page.locator('#landRow').click();
  }
  const desktop = info.project.name === 'desktop';
  const manual = desktop ? page.locator('#lands-panel') : dialog;
  if (desktop) {
    await expect(manual).toHaveClass(/desktop-tool-panel/);
    await expect(manual).toHaveAttribute('data-panel-side', 'left');
    await expect(page.locator('[data-rail-page="lands"]')).toHaveAttribute('aria-expanded', 'true');
    await expect(dialog).toHaveCount(0);
  }
  await expect(manual.locator('#landFormat')).toHaveValue('limited');
  await manual.locator('[data-pip="W"]').fill('2');
  await manual.locator('[data-pip="U"]').fill('1');
  await expect(manual.locator('tbody strong')).toHaveText(['11','6']);
  await manual.evaluate(el => Promise.all(el.getAnimations({subtree:true}).map(a => a.finished)));
  await page.screenshot({path:'var/previews/land-calc-'+info.project.name+'.png'});
  await manual.locator('#landFormat').selectOption('commander');
  await expect(manual.locator('tbody strong')).toHaveText(['27','13']);
  await manual.locator('#landFormat').selectOption('modern');
  await expect(manual.locator('tbody strong')).toHaveText(['16','8']);
  if (desktop) {
    await manual.locator('[data-tool-back]').click();
    await expect(manual).toHaveCount(0);
    await expect(page.locator('#menuBtn')).toBeVisible();
  }
});

test('desktop lists pack short categories and contain scaled leaders', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  await page.setViewportSize({width:1400,height:940});
  await page.evaluate(() => {
    const d = workspaceDeck;
    d.format = 'commander';
    d.admiral = d.cards[0];
    d.partner = d.cards[1];
    d.cards = d.cards.slice(2);
    for (let i=0;i<d.cards.length;i++)
      d.cards[i].type_line = ['Planeswalker','Instant','Sorcery','Enchantment','Artifact'][i] || 'Creature';
    setDlView('text');
    render();
  });
  const columns = page.locator('#decklistBox .deck-stack-column');
  await expect.poll(() => columns.count()).toBeGreaterThan(1);
  await expect(page.locator('.deck-stack-column > .cat-group + .cat-group').first()).toBeVisible();
  for (const key of ['Home','End']) {
    await page.locator('.card-size-slider input').press(key);
    const zone = await page.locator('#deckCommandZone').boundingBox();
    const [leader,partner] = await page.locator('#deckCommandZone .vg-card').evaluateAll(nodes =>
      nodes.map(n => n.getBoundingClientRect().toJSON()));
    expect(leader.right).toBeLessThan(zone.x+zone.width);
    expect(partner.top).toBeGreaterThan(leader.bottom);
    expect(partner.bottom).toBeLessThan(zone.y+zone.height);
  }
  await page.screenshot({path:'var/previews/land-leaders.png'});
});

test('land calculator credits visible Ramp tags per nonland copy', async ({ page }) => {
  const results = await page.evaluate(() => {
    const d = workspaceDeck;
    const spell = (name) => ({ name, type_line: 'Artifact', cmc: 2, mana_cost: '{1}{U}' });
    state.globalTags = { Signet: ['Ramp'], Hidden: ['ramp'], Island: ['Ramp'], Other: ['Ramp'] };
    state._otagCache = { Rock: ['ramp'], Signet: ['ramp'] };
    d.tagHide = { Hidden: ['Ramp'] };
    d.cards = [spell('Signet'), spell('Signet'), spell('Rock'), spell('Hidden'),
      {name: 'Island', type_line: 'Basic Land — Island'}];
    d.sideboard = [spell('Other')];
    d.maybeboard = [spell('Other')];
    const plan = deckLandPlan(d);
    const even = deckLandPlan({ ...d, cards: [...d.cards, spell('Rock')] });
    const legacy = deckLandPlan({ ...d, scryTags: false });
    return [plan.rampCount, plan.target, plan.suggested.U, even.target, legacy.rampCount];
  });
  expect(results).toEqual([3, 21, 21, 20, 3]);
  await page.locator('#menuBtn').click();
  await page.locator('#menuPop #deckLands').click();
  const dialog = page.locator('#lands-panel[data-deck-id], #landPage');
  await expect(dialog.locator('.land-total')).toContainText('21 lands');
  await expect(dialog.locator('.land-equation')).toHaveText('24 − 0.75 − 3 = 20.25 (rounded up)');
  await dialog.locator('summary').filter({hasText:'Ramp reduction'}).click();
  await expect(dialog.locator('.land-ramp p').first()).toContainText('3 × 0.25 = −0.75 lands');
  await expect(dialog.locator('.land-ramp li')).toHaveText(['1× Rock', '2× Signet']);
  await expect(dialog).not.toContainText('Snow-covered basics');
});

test('land calculator uses curve boundaries and only one commander strategy bonus', async ({page}) => {
  const values = await page.evaluate(() => {
    const deck = {format:'commander', cards:[], admiral:{name:'Captain'},partner:{name:'Mate'}};
    const targets = [2.5,2.51,3,3.01,3.49,3.5,4,4.01,4.5,5,5.1].map(cmc =>
      deckLandPlan({...deck,cards:[{name:'Spell',cmc}]}).target);
    state._otagCache = {Mate:['landfall-other']};
    const partner = deckLandPlan(deck).target;
    state.globalTags = {Captain:['Lands matter']};
    return [...targets, partner, deckLandPlan(deck).target,
      deckLandPlan({...deck, landSettings:{strategy:false}}).target];
  });
  expect(values).toEqual([37,38,38,39,39,40,40,41,41,42,43,42,42,40]);
});

test('land calculator remembers per-deck adjustments', async ({page}) => {
  await page.evaluate(() => {
    state.globalTags = {Rock:['Ramp']};
    workspaceDeck.cards = Array.from({length:4},()=>({name:'Rock',cmc:2,mana_cost:'{2}'}));
  });
  await page.locator('#menuBtn').click();
  await page.locator('#menuPop #deckLands').click();
  const dialog = page.locator('#lands-panel[data-deck-id], #landPage');
  await dialog.locator('summary').filter({hasText:'Ramp reduction'}).click();
  await dialog.locator('summary').filter({hasText:'Mana curve'}).click();
  const total = dialog.locator('.land-total');
  await expect(total).toContainText('20 lands');
  await dialog.locator('[name=curve]').uncheck();
  await expect(total).toContainText('23 lands');
  const factor = dialog.locator('[name=factor]');
  await factor.fill('0.75');
  await expect(total).toContainText('21 lands');
  await dialog.locator('[name=ramp]').uncheck();
  await expect(factor).toBeDisabled();
  await expect(total).toContainText('24 lands');
  if(await page.locator('#landPage').count()){
    await page.locator('#landDeckBack').click();
    await expect(page.locator('#decklistBox')).toBeVisible();
  } else await dialog.locator('[data-tool-back]').click();
  await expect(dialog).toHaveCount(0);
  if (!(await page.locator('#menuPop #deckLands').isVisible())) await page.locator('#menuBtn').click();
  await page.locator('#menuPop #deckLands').click();
  await expect(total).toContainText('24 lands');
  await expect(factor).toHaveValue('0.75');
});

test('User Tags groups deck cards by visible custom labels only', async ({page},info) => {
  await page.evaluate(() => {
    const [first, second, third] = workspaceDeck.cards;
    state.globalTags = { [second.name]: ['Combo', 'Keep'], [third.name]: ['Hidden'] };
    workspaceDeck.tagHide = { [third.name]: ['Hidden'] };
    state._otagCache = { [first.name]: ['ramp'], [second.name]: ['card-draw'] };
  });
  await page.locator(info.project.name === 'desktop' ? '#deckGroupBtn' : '#deckSortBtn').click();
  await page.locator('#tileMenuPop button').filter({ hasText: 'User Tags' }).click();
  await expect(page.locator('#decklistBox [data-cat^="tag:"] .t')).toHaveText(['Combo','Keep','Untagged']);
  await expect(page.locator('[data-cat="tag:Untagged"] .n')).toHaveText('29');
  expect(await page.evaluate(() => displayOrderIdxs(workspaceDeck, 'main').slice(0,2))).toEqual([1,1]);
});

test('land calculator detects only commander land strategies and respects overrides', async ({page},info) => {
  const values = await page.evaluate(() => {
    const admiral = {name:'Borborygmos Enraged'};
    state._otagCache = {[admiral.name]:['discard-outlet-land']};
    const deck = {format:'commander',cards:[],admiral};
    const tagged = deckLandPlan(deck);
    state._otagCache = {};
    admiral.oracle_text = 'Discard a land card: Borborygmos Enraged deals 3 damage to any target.';
    const text = deckLandPlan(deck);
    const off = deckLandPlan({...deck, landSettings:{strategy:false,offset:6}});
    deck.admiral = {name:'Captain'};
    deck.cards = [1,2,3,4].map(n => ({name:'Payoff '+n,oracle_text:'Landfall — Whenever a land enters under your control, draw a card.'}));
    const matches = deckLandPlan(deck);
    deck.maybeboard = [deck.cards.pop()];
    return [tagged.theme,text.theme,off.theme,matches.theme,deckLandPlan(deck).theme];
  });
  expect(values).toEqual([2,2,0,0,0]);
  await page.locator('#menuBtn').click();
  await page.locator('#menuPop #deckLands').click();
  const dialog = page.locator('#lands-panel[data-deck-id], #landPage');
  await expect(dialog.locator('#landResults + .land-settings')).toBeVisible();
  await expect(dialog.locator('.land-settings > .land-default:first-child')).toContainText('Modern default');
  await expect(dialog.locator('.land-default strong')).toHaveText('24 lands');
  await expect(dialog.locator('.land-settings > .land-final:last-child .land-total')).toBeVisible();
  await expect(dialog).not.toContainText('The split uses');
  const strategy = dialog.locator('summary').filter({hasText:'Land strategy'});
  await expect(dialog.locator('.land-setting')).toHaveCount(4);
  await strategy.click();
  const toggle = dialog.locator('[name=strategy]');
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await dialog.locator('[name=offset]').fill('6');
  await expect(dialog.locator('.land-total')).toContainText('27 lands');
  await expect(dialog.locator('.land-equation')).toHaveText('24 − 3 + 6 = 27');
  await page.screenshot({path:'var/previews/land-strategy-'+info.project.name+'.png'});
  if(await page.locator('#landPage').count()){
    await page.locator('#landDeckBack').click();
    await expect(page.locator('#decklistBox')).toBeVisible();
  } else await dialog.locator('[data-tool-back]').click();
  await expect(dialog).toHaveCount(0);
  if (!(await page.locator('#menuPop #deckLands').isVisible())) await page.locator('#menuBtn').click();
  await page.locator('#menuPop #deckLands').click();
  await expect(strategy).toContainText('+6 lands');
  await strategy.click();
  await toggle.uncheck();
  await expect(dialog.locator('.land-total')).toContainText('21 lands');
  await expect(dialog.locator('[name=offset]')).toBeDisabled();
  await expect(dialog).not.toContainText('Automatic');
  await toggle.check();
  await expect(dialog.locator('[name=offset]')).toHaveValue('6');
  await expect(dialog.locator('.land-total')).toContainText('27 lands');
});

test('land calculator defaults to commander detection until the strategy switch is changed',async({page})=>{
  await page.evaluate(()=>{
    Object.assign(workspaceDeck,{format:'commander',cards:[],admiral:{name:'Captain'},landSettings:{curve:false}});
    state._otagCache={};
    openLandCalculator(workspaceDeck);
  });
  const dialog=page.locator('#lands-panel[data-deck-id], #landPage');
  const section=dialog.locator('summary').filter({hasText:'Land strategy'});
  await section.click();
  const toggle=dialog.getByRole('switch',{name:'Enable land strategy'});
  await expect(toggle).not.toBeChecked();
  await page.evaluate(()=>{
    state._otagCache={Captain:['landfall']};
    window.dispatchEvent(new Event('oracle-tags-ready'));
  });
  await expect(toggle).toBeChecked();
  await expect(dialog.locator('.land-total')).toContainText('42 lands');
  await toggle.uncheck();
  await page.evaluate(()=>window.dispatchEvent(new Event('oracle-tags-ready')));
  await expect(toggle).not.toBeChecked();
  await expect(dialog.locator('.land-total')).toContainText('40 lands');
  await expect(dialog.locator('[name=offset]')).toBeDisabled();
  await expect(dialog.locator('.land-auto')).toHaveCount(0);
});

test('land calculator counts only playable spell/land MDFCs for half a land', async ({page}) => {
  await page.evaluate(() => {
    const spell = {name:'Spell // Land',layout:'modal_dfc',type_line:'Instant // Land',mana_cost:'{U}'};
    workspaceDeck.cards = [
      {name:'Island',type_line:'Basic Land — Island'},
      {name:'Pathway',layout:'modal_dfc',type_line:'Land // Land'},
      spell, spell, {...spell, name:'Third', cmc:1, card_faces:[{type_line:'Creature'}, {type_line:'Land'}]},
      {...spell, name:'Transform',layout:'transform'},
      {...spell, name:'Other',type_line:'Creature // Sorcery'}
    ];
    workspaceDeck.sideboard = [spell];
    workspaceDeck.landSettings = {curve:false};
    state.globalTags = {Third:['Ramp']};
  });
  await page.locator('#menuBtn').click();
  await page.locator('#menuPop #deckLands').click();
  const dialog = page.locator('#lands-panel[data-deck-id], #landPage');
  await expect(dialog.locator('.land-current')).toContainText('Current lands · 2');
  await expect(dialog.locator('.land-current')).toContainText('3.5 effective');
  await expect(dialog.locator('.land-equation')).toHaveText('24 − 1.5 = 22.5 (rounded up)');
  await expect(dialog.locator('.land-current')).toContainText('Add 21');
  await dialog.locator('summary').filter({hasText:'MDFC lands'}).click();
  await dialog.locator('[name=mdfc]').uncheck();
  await expect(dialog.locator('.land-current')).not.toContainText('effective');
  await expect(dialog.locator('.land-equation')).toHaveText('24 − 0.25 = 23.75 (rounded up)');
  await expect(dialog.locator('.land-current')).toContainText('Add 22');
});

test('land calculator and Lands header exclude transforming backs and agree on playable MDFCs', async ({page}) => {
  const counts = await page.evaluate(() => {
    const d = workspaceDeck;
    const spell = {...d.cards[0], type_line:'Creature // Land',layout:'transform'};
    d.cards = [d.cards[3],spell];
    const count = () => {
      const root = document.createElement('div');
      root.innerHTML = categorizedListHtml(d);
      return [root.querySelector('[data-cat="Lands"] .n').textContent,deckLandPlan(d).mdfcs.length];
    };
    const before = count();
    d.cards.push({...spell,layout:'modal_dfc',type_line:'Creature',card_faces:[{type_line:'Creature'},{type_line:'Land'}]});
    return [before,count()];
  });
  expect(counts).toEqual([['1',0],['1 (2 incl. 1 mdfc)',1]]);
});

test('land calculator suspends ramp for detected and manual land strategies', async ({page}) => {
  const result = await page.evaluate(() => {
    const d = workspaceDeck;
    state.globalTags = {Captain:['Landfall'], Rock:['Ramp']};
    d.cards = [{name:'Rock',cmc:2},{name:'Rock',cmc:2}];
    d.landSettings = {factor:0.75,curve:false};
    const plan = deckLandPlan({...d,format:'commander',admiral:{name:'Captain'}});
    return [plan.strategyEnabled,plan.credit,plan.target];
  });
  expect(result).toEqual([true,0,42]);
  await page.locator('#menuBtn').click();
  await page.locator('#menuPop #deckLands').click();
  const dialog = page.locator('#lands-panel[data-deck-id], #landPage');
  await dialog.locator('summary').filter({hasText:'Ramp reduction'}).click();
  await dialog.locator('summary').filter({hasText:'Land strategy'}).click();
  const strategy = dialog.locator('[name=strategy]');
  const ramp = dialog.locator('[name=ramp]');
  await strategy.check();
  await expect(ramp).toBeDisabled();
  await expect(ramp).not.toBeChecked();
  await expect(dialog.locator('[name=factor]')).toBeDisabled();
  await expect(dialog.locator('.land-total')).toContainText('26 lands');
  await strategy.uncheck();
  await expect(ramp).toBeChecked();
  await expect(dialog.locator('[name=factor]')).toHaveValue('0.75');
  await expect(dialog.locator('.land-total')).toContainText('23 lands');
  await ramp.uncheck();
  await strategy.check();
  await strategy.uncheck();
  await expect(ramp).not.toBeChecked();
});

test('land calculator credits only ramp with known mana value up to three', async ({page}) => {
  const values = await page.evaluate(() => {
    const d = workspaceDeck;
    d.cards = [0,1,2,3,4,8,undefined].map((cmc,i) => ({name:'Ramp '+i,cmc}));
    state.globalTags = Object.fromEntries(d.cards.map(card=>[card.name,['Ramp']]));
    const plan = deckLandPlan(d);
    const custom = deckLandPlan({...d,landSettings:{factor:0.5}});
    return [[...plan.ramp.keys()],plan.factor,plan.credit,custom.credit];
  });
  expect(values).toEqual([['Ramp 0','Ramp 1','Ramp 2','Ramp 3'],0.25,1,2]);
});

test('land calculator shows colored changes and reserves searchable basics in a full mana base', async ({page}) => {
  await page.evaluate(() => {
    workspaceDeck.landSettings = {curve:false};
    workspaceDeck.cards = [
      {name:'Spell',mana_cost:'{U}{W}',type_line:'Instant'},
      ...Array.from({length:24},(_,i)=>({name:'Dual '+i,type_line:'Land',produced_mana:['U','W']})),
      {name:'Island',type_line:'Basic Land — Island'},
      {name:'Island',type_line:'Basic Land — Island'}
    ];
  });
  await page.locator('#menuBtn').click();
  await page.locator('#menuPop #deckLands').click();
  const dialog = page.locator('#lands-panel[data-deck-id], #landPage');
  await expect(dialog.locator('tbody strong')).toHaveText(['1','1']);
  await expect(dialog.locator('td.land-add')).toHaveText('+1');
  await expect(dialog.locator('td.land-cut')).toHaveText('-1');
  await expect(dialog).toContainText('Replace 2 nonbasic lands');
  await expect(dialog).toContainText('22 nonbasic · 2 basic');
  for (const [selector,positive] of [['td.land-add',true],['td.land-cut',false]]) {
    const [r,g] = await dialog.locator(selector).evaluate(el=>getComputedStyle(el).color.match(/\d+/g).map(Number));
    expect(g>r).toBe(positive);
  }
});

test('land calculator discounts spells, detects cost ignoring, and checks distribution separately',async ({page},info)=>{
  const plan=await page.evaluate(()=>{
    state._otagCache={'Free Captain':['cost-ignorer'],'Giant':['discount-self']};
    const deck={format:'commander',admiral:{name:'Free Captain',cmc:2,mana_cost:'{U}',color_identity:['U','R']},
      cards:[{name:'Giant',cmc:8,mana_cost:'{7}{R}'}],landSettings:{curve:false}};
    const first = deckLandPlan(deck);
    const advice = n => {
      deck.cards.length=1;
      for(let i=0;i<38;i++)deck.cards.push({name:i<19+n?'Island':'Mountain',type_line:'Basic Land'});
      return deckLandAdvice(deck)?.text || '';
    };
    return [first.average,first.offset,first.target,advice(3),advice(4)];
  });
  expect(plan.slice(0,4)).toEqual([3,-2,38,'']);
  expect(plan[4]).toContain('color balance');
  await page.evaluate(()=>openLandCalculator());
  if(info.project.name==='mobile'){
    await expect(page.locator('.app-header')).toContainText('Land Calculator');
    await expect(page.locator('.app-navigation')).toBeVisible();
    await expect(page.locator('#landPage')).toBeVisible();
  }
});

test('Inspiration keeps existing copies and never mutates the shared recommendation',async ({page})=>{
  const result=await page.evaluate(()=>{
    const d=workspaceDeck;
    d.format='commander';
    d.virtual=true;
    d.admiral={...d.cards[0],name:'Commander',proxy:true};
    const pick={...d.cards[0],name:'New pick',proxy:false};
    const taken={...pick,name:'Existing'};
    d.cards=[{...taken,proxy:true}];
    state.reco={pool:[taken,pick],selected:new Set([taken.name,pick.name])};
    addRecoPicksToDeck(d);
    return {copies:d.cards.map(c=>[c.name,c.proxy]),original:pick.proxy,shared:d.cards.includes(pick)};
  });
  expect(result).toEqual({copies:[['Existing',true],['New pick',true]],original:false,shared:false});
});

test('Deck tiles wait for local ramp tags and show real warnings without opening a deck',async({page})=>{
  const initial=await page.evaluate(()=>{
    const base=workspaceDeck.cards[0];
    const spells=Array.from({length:43},(_,i)=>({...base, name:'Spell '+i, oracle_id:'id-'+i,cmc:2}));
    const lands=Array.from({length:17},()=>({...base,name:'Island',type_line:'Basic Land — Island',mana_cost:''}));
    workspaceDeck.cards=spells.concat(lands);
    state.decksIndex=[workspaceDeck,{...workspaceDeck,id:'short-deck',name:'Incomplete',cards:spells}];
    _bulkIdx=null;
    _bulkLoadP=null;
    deckWarningIndexChecked=false;
    const tags=spells.slice(0,12).map(c=>({o:c.oracle_id,g:['ramp']}));
    bulkKvGet=async key=>{
      if(key==='meta') return {cardChunks:1,tagChunks:1};
      if(key==='cards:0') return spells.map(c=>({n:c.name,o:c.oracle_id}));
      if(key==='tag:0') return new Promise(resolve=>{window.finishTags=()=>resolve(tags);});
    };
    const premature=deckLandAdvice(workspaceDeck)?.text;
    switchPage('decks');
    return premature;
  });
  expect(initial).toContain('Add 4 lands');
  const valid=page.locator('[data-id="workspace-deck"] .library-deck-warning').first();
  await expect(valid).toHaveCount(1);
  await page.waitForFunction(()=>!!window.finishTags);
  await expect(valid).toBeHidden();
  await page.evaluate(()=>window.finishTags());
  await expect(page.locator('[data-id="short-deck"] .library-deck-warning').first()).toHaveAttribute('title',/17 to add/);
  await expect(valid).toBeHidden();
  expect(await page.evaluate(()=>deckLandAdvice(workspaceDeck))).toBeNull();
});

test('Search selection floats above navigation and can add to the pinned maybeboard',async({page},info)=>{
  await page.evaluate(()=>{
    openAddCardsFor(workspaceDeck);
    state.searchRan=true;
    state.searchResults=workspaceDeck.cards.slice(0,6).map((card,i)=>({...card,name:'Choice '+i}));
    renderSearchResultsBox();
  });
  // The desktop filter panel overlays the rightmost tiles until dismissed.
  if(info.project.name==='desktop'){
    await dismissFilters(page);
    await expect(page.locator('#advancedSearchScreen')).toHaveCount(0);
  }
  const tiles=page.locator('#searchResultsBox [data-range-tile]');
  await expect(tiles).toHaveCount(6);
  const a=await tiles.first().boundingBox(), b=await tiles.nth(1).boundingBox();
  expect(b.x-a.x-a.width).toBeCloseTo(6,0);
  const desktop=info.project.name==='desktop';
  if(desktop){
    const end=await tiles.nth(3).boundingBox();
    await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
    await page.mouse.down();
    await expect(tiles.first()).toHaveClass(/selected/);
    await page.mouse.move(end.x+end.width/2,end.y+end.height/2,{steps:30});
    await page.mouse.up();
    await expect(page.locator('#searchResultsBox .selected')).toHaveCount(4);
    await page.mouse.down();
    await expect(tiles.nth(3)).not.toHaveClass(/selected/);
    const secondX=b.x+b.width/2, y=b.y+b.height/2;
    await page.mouse.move(secondX,y,{steps:20});
    await page.mouse.move(end.x+end.width/2,y,{steps:20});
    await page.mouse.up();
    await expect(page.locator('#searchResultsBox .selected')).toHaveCount(1);
    await tiles.nth(3).click({modifiers:['Shift']});
  }else{
    await tiles.first().click({delay:560});
  }
  await expect(page.locator('#searchResultsBox .selected')).toHaveCount(desktop?4:1);
  await expect(tiles.first().locator('img').first()).toHaveCSS('filter','brightness(0.72)');
  const fab=page.locator('#srSelFab');
  await expect(fab).toHaveText(desktop?'4':'1');
  await expect(fab).toBeInViewport();
  const bounds=await fab.boundingBox();
  expect(bounds.y).toBeGreaterThan(page.viewportSize().height-165);
  expect(bounds.x).toBeGreaterThan(page.viewportSize().width/2);
  await fab.click();
  await page.locator('#fabMenu .fab-action').filter({hasText:'Add to maybeboard'}).click();
  await expect(fab).toBeHidden();
  expect(await page.evaluate(()=>workspaceDeck.maybeboard.map(c=>c.name))).toEqual(desktop?['Choice 0','Choice 1','Choice 2','Choice 3']:['Choice 0']);
});

test('Commander bracket checks current limits, saved flags, land denial and extra turns', async ({page}) => {
  const values = await page.evaluate(async () => {
    await loadDeckCombos();
    const level = (...names) => estimatedCommanderBracket({
      cards: names.map(name => typeof name === 'string' ? {name,game_changer:false} : name),
      maybeboard: [{name:'Blood Moon'}], sideboard: [{name:'Armageddon'}],
    });
    const fast = ['Mox Amber','Mox Opal','Gemstone Caverns','Ancient Tomb'];
    const normal = ['Entomb','Mana Drain','Sylvan Primordial','Griselbrand','Displacer Kitten','Tainted Pact','Demonic Consultation'];
    state._otagCache = {'Tagged lock':['mass-land-denial']};
    return [
      level('Sol Ring', ...['Consecrated Sphinx','Coalition Victory','Panoptic Mirror','Biorhythm'].map(name=>({name,game_changer:true}))),
      ...[1,3,4,6,7].map(n=>level(...normal.slice(0,n))),
      ...[1,3,4].map(n=>level(...fast.slice(0,n))),
      level(...normal.slice(0,3),...fast.slice(0,3)),
      level('Time Warp'), level('Time Warp','Temporal Manipulation'), level('Time Stretch'),
      level('Time Warp',{name:'Ral Zarek',oracle_text:'−7: Flip five coins. Take an extra turn after this one for each coin that came up heads.'}),
      level('Time Warp',{name:'Another effect',oracle_text:'Target player takes an extra turn after this one.'}),
      level('Time Warp',{name:'Gift',oracle_text:'Target opponent takes an extra turn after this one.'}),
      level('Winter Orb'),level('Tagged lock'),level({name:'Wipe',oracle_text:'Destroy all lands.'}),
      level({name:'Stone Rain',oracle_text:'Destroy target land.'}),
      level('Exquisite Blood','Sanguine Bond'),
      estimatedCommanderBracket({admiral:{name:'Mate'},partner:{name:'Blood Moon'},cards:[]}),
    ];
  });
  expect(values).toEqual([2, 3,3,4,4,5, 4,4,5, 4, 2,4,4,2,4,2, 5,5,5,2,4,5]);
});

test('Commander bracket explains the cards counted and ignores the maybeboard',async({page})=>{
  await page.evaluate(()=>{
    workspaceDeck.format='commander';
    workspaceDeck.admiral={...workspaceDeck.cards.shift(),game_changer:true};
    workspaceDeck.cards[0].game_changer=true;
    workspaceDeck.maybeboard=[{...workspaceDeck.cards[2],game_changer:true}];
    render();
  });
  const button = page.locator('.deck-banner .bracket-details');
  await expect(button).toHaveText('Bracket 3');
  await expect(page.locator('#deckCommandZone .bracket-details')).toHaveCount(0);
  await button.click();
  await expect(page.locator('.bracket-dialog li')).toHaveText(['Archive 00','Archive 01']);
  await expect(page.locator('.bracket-dialog tr[aria-current] td')).toHaveText(['3 · Clash','1–3','0']);
  const colors = new Set();
  for (let level = 1; level <= 5; level++) {
    await page.locator('#deckBracket').selectOption(String(level));
    await expect(button).toHaveAttribute('data-bracket', String(level));
    colors.add(await button.evaluate(el => getComputedStyle(el).color));
  }
  expect(colors.size).toBe(5);
  await page.locator('#deckBracket').selectOption('');
  await expect(button).toHaveAttribute('data-bracket', '3');
  await page.screenshot({animations:'disabled',scale:'css',path:'var/previews/bracket-'+page.viewportSize().width+'.png'});
  await page.locator('.bracket-dialog .dialog-close').click();
  await openDeckSection(page,'Inspiration');
  await expect(page.locator('#menuBtn')).toBeHidden();
  await expect(page.locator('#bsChev')).toBeVisible();
});

test('Commander bracket keeps the estimate and deck setting visible above long card lists', async ({ page }, info) => {
  await page.evaluate(() => {
    workspaceDeck.format = 'commander';
    workspaceDeck.admiral = workspaceDeck.cards.shift();
    workspaceDeck.cards[0].name = 'Mana Vault';
    for (const card of workspaceDeck.cards.slice(0, 6)) card.game_changer = true;
    workspaceDeck.cards[2].name = 'An unusually long name for a legendary creature in a small dialog';
    workspaceDeck.bracket = 2;
    render();
  });
  const trigger = page.locator('.deck-banner .bracket-details');
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: /Estimated bracket 4/ });
  await expectBottomSheet(page, sheet);
  const heading = sheet.locator('.transfer-heading');
  const body = sheet.getByRole('region', { name: 'Bracket details' });
  const select = sheet.getByRole('combobox', { name: 'Deck bracket' });
  await expect(select).toHaveValue('2');
  await expect(heading).toContainText('High-Power');
  await expect(sheet.locator('li').first()).toContainText('Fast mana');
  await page.screenshot({ path: 'var/previews/bracket-cards-' + info.project.name + '.png', scale: 'css' });
  await page.setViewportSize({ width: 320, height: 440 });
  await expectBottomSheet(page, sheet);
  const top = await heading.boundingBox(), bottom = await select.boundingBox();
  await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  expect(await body.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await heading.boundingBox()).toEqual(top);
  expect(await select.boundingBox()).toEqual(bottom);
  await expect(select).toBeInViewport();
  await page.screenshot({ path: 'var/previews/bracket-small-' + info.project.name + '.png', scale: 'css' });
  await select.selectOption('');
  await expect(trigger).toHaveText('Bracket 4');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.evaluate(() => {
    state.guild = 'azorius';
    applyTheme();
    wireBracketDetails(document.querySelector('.deck-banner'), { ...workspaceDeck, bracket: 3 }, true);
  });
  await trigger.click();
  await expectBottomSheet(page, sheet);
  await expect(body).toContainText('The deck owner selected Bracket 3.');
  await expect(select).toHaveCount(0);
  await page.screenshot({ path: 'var/previews/bracket-light-' + info.project.name + '.png', scale: 'css' });
  await sheet.getByRole('button', { name: 'Close bracket details' }).click();
  await expect(sheet).toHaveCount(0);
});

test('Desktop Shift extends a held deck selection in display order',async({page},info)=>{
  test.skip(info.project.name!=='desktop');
  const tiles=page.locator('#decklistBox .vg-card[data-range-tile]');
  await tiles.first().click({delay:560});
  await tiles.nth(3).click({modifiers:['Shift']});
  await expect(page.locator('#decklistBox .dl-msel')).toHaveCount(4);
  await expect(page.locator('#dockAddCards')).toHaveText('4');
});

test('quick add controls and menu fit with active filters on small phones', async ({page},info) => {
  test.skip(info.project.name !== 'mobile');
  await page.setViewportSize({width:320,height:680});
  await page.evaluate(() => {
    state.dlFilterOn = true;
    syncDeckFilterControls(workspaceDeck);
  });
  const input = page.locator('#deckQuickSearch');
  expect((await input.boundingBox()).width).toBeGreaterThan(80);
  const field = page.locator('.deck-quick-add');
  await expect(field.locator('#dockSearchBtn')).toBeVisible();
  await field.locator('summary').click();
  const menu = page.locator('.quick-search-menu');
  await expect(menu).toBeVisible();
  await expect(menu.locator('#quickProxy')).toHaveCount(0);
  const box = await menu.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await page.screenshot({path:'var/previews/quick-search-narrow.png',scale:'css'});
});

test('desktop quick add keeps explicit proxies on every board and leaves binder stock available', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  await page.evaluate(() => {
    const cards = ['Arcane Adept','Arcane Bell','Arcane Stone'].map((n,i)=>({
      n, id:'quick-'+i, tl:'Creature', ci:'U', c:'U', mv:2, lg:'legal', st:'tst', cn:String(i+1)
    }));
    _bulkIdx = {cards, byName:new Map(cards.map(c => [c.n.toLowerCase(),c])), tagByOid:new Map(), rulByOid:new Map()};
    state.collection.binders = [{id:'blue',name:'Blue'}];
    state.collection.items = [{name:'Arcane Adept',qty:1,set:'tst',cn:'1',binder:'blue'}];
    render();
  });
  const menu = page.locator('.quick-search-options summary');
  const proxy = page.getByRole('checkbox',{name:'Add as proxy',exact:true});
  const input = page.locator('#deckQuickSearch');
  const add = async name => {
    await input.fill(name);
    await input.press('Enter');
    await expect(input).toHaveValue('');
  };
  await menu.click();
  await expect(proxy).not.toBeChecked();
  await proxy.check();
  await page.locator('#quickOwned').check();
  await input.fill('arca');
  await page.locator('#nameSuggest .ns-opt').first().click();
  await expect(input).toHaveValue('');
  await page.evaluate(() => render());
  await menu.click();
  await expect(proxy).toBeChecked();
  await page.locator('#quickOwned').uncheck();
  await page.locator('[name="quickBoard"][value="maybe"]').check();
  await add('Arcane Bell');
  await menu.click();
  await page.locator('[name="quickBoard"][value="side"]').check();
  await add('Arcane Stone');
  expect(await page.evaluate(() => {
    reconcilePlayingOwnership();
    return ['main','maybe','side'].map(loc=>{
      const card=deckBoard(workspaceDeck,loc).at(-1);
      return [card.name,card.proxy,!!card._playingMissing];
    });
  })).toEqual([['Arcane Adept',true,false],['Arcane Bell',true,false],['Arcane Stone',true,false]]);
  expect(await page.evaluate(() => state.collection.items.map(it=>[it.name,it.qty,it.binder,playingStackDecks(it).size])))
    .toEqual([['Arcane Adept',1,'blue',0]]);
  await menu.click();
  await proxy.uncheck();
  await page.locator('[name="quickBoard"][value="main"]').check();
  await add('Arcane Adept');
  expect(await page.evaluate(() => workspaceDeck.cards.at(-1).proxy)).toBe(false);
  expect(await page.evaluate(() => playingStackDecks(state.collection.items[0]).size)).toBe(1);
  await page.evaluate(() => {setDeckVirtual(workspaceDeck,true);render();});
  await menu.click();
  await expect(proxy).toBeChecked();
  await expect(proxy).toBeDisabled();
  await add('Arcane Stone');
  expect(await page.evaluate(() => workspaceDeck.cards.at(-1).proxy)).toBe(true);
});

test('quick add offers board choices, legality and collection filters, and advanced search', async ({page},info) => {
  await page.evaluate(() => {
    workspaceDeck.sideboard = [];
    workspaceDeck.maybeboard = [];
    const cards = ['Arcane Adept','Arcane Bell','Arcane Stone'].map((n,i)=>({
      n, id:'quick-'+i, tl:'Creature', ci:'U', c:'U', mv:2, lg:'legal'
    }));
    _bulkIdx = {cards, byName:new Map(cards.map(c => [c.n.toLowerCase(),c])), tagByOid:new Map(), rulByOid:new Map()};
    const verdict = fmtVerdict;
    fmtVerdict = (card, format) => card.name === 'Arcane Bell' ? 'banned' : verdict(card, format);
    state.collection.items = [{ name: 'Arcane Adept', qty: 1, set:'tst', cn:'1' }];
    render();
  });
  await expect(page.locator('#deckSideboardHeading,#deckMaybeboardHeading')).toHaveCount(0);
  const input = page.locator('#deckQuickSearch');
  const menu = page.locator('.quick-search-options summary');
  const suggested = page.locator('#nameSuggest .ns-opt');
  await page.screenshot({path:'var/previews/quick-search-'+info.project.name+'.png',scale:'css'});
  await input.fill('arca');
  await expect(suggested).toHaveText(['Arcane Adept','Arcane Stone']);
  await menu.click();
  // The quick-add choices and the first category heading overlap.
  await expect.poll(()=>page.locator('.quick-search-menu').evaluate(menu=>{
    const m=menu.getBoundingClientRect();
    for(const heading of document.querySelectorAll('#decklistBox .cat-head')){
      const h=heading.getBoundingClientRect();
      const left=Math.max(m.left,h.left), right=Math.min(m.right,h.right);
      const top=Math.max(m.top,h.top), bottom=Math.min(m.bottom,h.bottom);
      if(left<right && top<bottom)
        return menu.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2));
    }
    return false;
  })).toBe(true);
  await page.locator('#quickLegal').uncheck();
  await input.click();
  await expect(suggested).toHaveCount(3);
  await menu.click();
  await page.locator('#quickOwned').check();
  await page.locator('[name="quickBoard"][value="maybe"]').check();
  await page.screenshot({path:'var/previews/quick-options-'+info.project.name+'.png',scale:'css'});
  await input.click();
  await expect(suggested).toHaveText(['Arcane Adept']);
  await suggested.first().click();
  await expect(page.locator('#deckMaybeboardHeading .n')).toHaveText('1');
  await menu.click();
  await page.locator('[name="quickBoard"][value="side"]').check();
  await input.fill('Arcane Stone');
  await input.press('Enter');
  await expect(page.locator('#deckSideboardHeading')).toHaveCount(0);
  await menu.click();
  await page.locator('#quickOwned').uncheck();
  await input.fill('Arcane Stone');
  await input.press('Enter');
  await expect(page.locator('#deckSideboardHeading .n')).toHaveText('1');
  await menu.click();
  await page.locator('#quickAdvanced').click();
  await expect(page.locator('.search-deck-subtitle')).toHaveText('Adding for Archive of the Tides');
});

test('hand tester starts with seven cards and deck tabs and collapse preserve the editor', async ({page},info) => {
  if (info.project.name === 'desktop') {
    const tiles = page.locator('.deck-view-segments [data-dlview="grid"]');
    await tiles.hover();
    await expect(tiles).toHaveCSS('border-radius','0px');
    await expect(page.locator('#mDeck')).toHaveCount(0);
    await page.locator('#mInspiration').click();
    await expect(page.locator('#mInspiration')).toHaveCount(0);
    await page.locator('#desktopBackToDeck').click();
    await expect(page.locator('#desktopBackToDeck')).toHaveCount(0);
    await page.locator('#deckListToggle').click();
    await expect(page.locator('#decklistBox')).toBeHidden();
    await expect(page.locator('#desktopDeckStats h2').first()).toBeInViewport();
  } else await openDeckSection(page, 'Stats');
  const hand = page.locator('#htHand img');
  await expect(hand).toHaveCount(7);
  const names = await hand.evaluateAll(images=>images.map(img=>img.alt));
  expect(new Set(names).size).toBe(7);
  expect(names).not.toContain('Sideboard adept');
  await page.locator('#htDraw').click();
  await expect(hand).toHaveCount(8);
  await page.locator('#htMull').click();
  await expect(hand).toHaveCount(6);
  await page.locator('#htNew').click();
  await expect(hand).toHaveCount(7);
  await page.locator('.hand-tester').screenshot({path:'var/previews/hand-'+info.project.name+'.png',scale:'css'});
  if (info.project.name === 'desktop') {
    await page.locator('#deckListToggle').click();
    await expect(page.locator('#decklistBox')).toBeVisible();
  }
  expect(await page.evaluate(()=>statsManaProduction([
    { mana_cost:'{U}{B/R}', type_line:'Instant' },
    { produced_mana:['G','W','B','R','U','C'] },
    { produced_mana:['U','W'] }
  ]))).toEqual({U:2,B:1,R:1,W:1,C:1});
});

test('desktop highlighter marks matches without removing other cards', async ({page},info) => {
  test.skip(info.project.name !== 'desktop');
  await seedStatisticsDeck(page);
  await page.locator('#dockFilterChev').click();
  await expect(page.locator('#dfHighlight')).toBeChecked();
  await page.locator('#dfName').fill('blue');
  await dismissFilters(page);
  await expect(page.locator('#dockFilterChev')).toHaveAttribute('data-matches', '2');
  for (const view of ['stack','grid','text']) {
    await page.locator(`[data-dlview="${view}"]`).click();
    await expect(page.locator('#decklistBox .vg-card[data-loc="main"]')).toHaveCount(11);
    await expect(page.locator('#decklistBox .vg-card[data-loc="side"]')).toHaveCount(1);
    const matches = page.locator('#decklistBox .deck-highlight');
    await expect(matches).toHaveCount(2);
    await page.evaluate(() => { state.theme = 'dark'; state.guild = 'rakdos'; applyTheme(); });
    await expect(page.locator('#dockFilterChev > svg')).toHaveCSS('stroke', 'rgb(255, 255, 255)');
    expect(await matches.first().evaluate(el => getComputedStyle(el, '::after').boxShadow))
      .toContain('rgb(255, 225, 90)');
  }
  await page.locator('#dockSearchBtn').click();
  await expect(page.locator('.deck-highlight')).toHaveCount(0);
});

test('mobile deck banner edits the deck without losing the view picker',async({page},info)=>{
  test.skip(info.project.name!=='mobile');
  await page.evaluate(()=>{
    workspaceDeck.cards[2].image_uris.art_crop='/og-image.png';
    workspaceDeck.cards[1].image_uris.art_crop='/icon-512.png';
    render();
  });
  const image=page.locator('#deckBannerImage');
  await expect(image).toHaveAttribute('src','/og-image.png');
  await page.locator('#deckBannerDescription').fill('Draw cards and take control.');
  await expect(page.locator('#deckBannerName')).toHaveCount(0);
  await expect(page.locator('.deck-header-title #deckTitleColors')).toBeVisible();
  const banner=await page.locator('.mobile-overview .deck-banner').boundingBox();
  expect(banner.x).toBeCloseTo(0,0);
  expect(banner.y).toBeCloseTo(0,0);
  expect(banner.width).toBe(page.viewportSize().width);
  await expect(page.locator('#deckBannerDescription')).toHaveValue('Draw cards and take control.');
  await page.locator('#deckFormatValue').click();
  await page.locator('#formatPicker .dialog-close').click();
  await expect(page.locator('#deckBannerChange')).toHaveCount(0);
  await page.locator('#menuBtn').click();
  await page.locator('#mDeckArtwork').click();
  await page.locator('[data-cover-index="1"]').click();
  if (await page.locator('#deckActionsClose').isVisible()) await page.locator('#deckActionsClose').click();
  await expect(image).toHaveAttribute('src','/icon-512.png');
  await page.screenshot({path:'var/mobile-banner.png',animations:'disabled'});
  await page.locator('.deck-view-picker summary').click();
  await page.locator('[data-dlview="text"]').click();
  await expect(page.locator('.deck-view-picker summary')).toHaveAccessibleName('Card display: List');
});

test('Playgroup opens friend decks and lets both sides comment', async ({page},info)=>{
  const mobile=info.project.name==='mobile';
  const posts=[];
  await page.route('**/api/playgroup',route=>{
    const {op,handle,message,replyTo,comment,threaded}=route.request().postDataJSON();
    if(op==='edit-comment')Object.assign(posts.find(p=>p.id===comment),{message,edited:Date.now()});
    if(op==='delete-comment')posts.splice(posts.findIndex(p=>p.id===comment),1);
    if(op==='comment')posts.unshift({handle,message,replyTo,id:posts.length+1});
    return route.fulfill({json:{
      me:{handle:'mage-aaaaaaaaaaaa'},pending:0,notices:[],incoming:[],outgoing:[],
      friends:[{name:'Alex',handle:'mage-bbbbbbbbbbbb',decks:[{id:'deck:test',name:'Blue deck',format:'modern'}]}],
      comments:(threaded==='1' ? posts.flatMap(p=>p.replyTo?[]:[p,...posts.filter(r=>r.replyTo===p.id)]) : posts)
        .map(p=>({...p,branches:p.replyTo?[false]:[],hasReplies:posts.some(r=>r.replyTo===p.id),name:'Tester',mine:true,canDelete:true,posted:Date.now()-60000,replyName:'Tester',replyMessage:posts.find(parent=>parent.id===p.replyTo)?.message})),
      payload:{n:'Blue deck',f:'modern',by:'Alex',c:['Island'],m:[],s:[],journal:[{type:'add',name:'Island',ts:Date.now()}]}
    }});
  });
  await page.evaluate(()=>{
    accountSession={user:{id:ACCOUNT_OWNER,verified:true},csrf:'mock'};
    workspaceDeck.shareType='friends';
    render();
  });
  if(mobile)await page.locator('#deckTab-comments').click();
  const post=async(parent,message)=>{
    await parent.scrollIntoViewIfNeeded();
    const field=parent.getByPlaceholder('Add a comment…');
    expect((await field.boundingBox()).width).toBeGreaterThan(155);
    const send=parent.getByRole('button',{name:'Post comment'});
    const height=(await send.boundingBox()).height;
    expect((await field.boundingBox()).height).toBe(height);
    await field.fill('Testing long comments '.repeat(15));
    expect((await field.boundingBox()).height).toBeGreaterThan(height);
    await field.fill(message);
    if (!mobile) {
      const header = parent.getByRole('button',{name:'Comments',exact:true});
      await header.click();
      await expect(field).toBeHidden();
      await header.click();
      await expect(field).toHaveValue(message);
      expect(await parent.evaluate(el=>el.offsetWidth)).toBeGreaterThan(860);
    }
    await send.click();
    await expect(parent.locator('article p').filter({hasText:message}).first()).toBeVisible();
    expect((await field.boundingBox()).height).toBe(height);
  };
  await post(page.locator('#builderBody .pg-comments'),'First post');
  await page.evaluate(()=>openPlaygroup(true));
  const toggle=page.locator('#pgSheet .pg-toggle');
  {
    await expect(page.locator('#pgSheet [role=dialog]')).toHaveCount(0);
    await expect(page.locator('#pgSheet .app-titlebar')).toContainText('Shared With Me');
    const title = page.locator('#pgSheet .app-titlebar h1');
    expect((await title.boundingBox()).height).toBeLessThan(32);
    if (!mobile) {
      const tile = page.locator('#pgSheet .library-tile').first();
      await expect(tile).toHaveCSS('aspect-ratio','1.42 / 1');
      await expect(tile.locator('.tile-format-label')).toBeHidden();
      await expect(tile.locator('.deck-sharing')).toBeVisible();
    }
    await page.screenshot({path:`var/previews/shared-with-me-${info.project.name}.png`});
  }
  await expect(toggle).toContainText('Alex');
  await expect(toggle).not.toContainText('mage-');
  await toggle.click();
  await expect(page.locator('#pgSheet .library-tile')).toBeHidden();
  await toggle.click();
  await page.getByRole('button',{name:'Blue deck · modern'}).click();
  if(mobile)await page.locator('#sharedDeck [aria-controls=sharedStats]').click();
  const recent=page.locator('#sharedStats .stats-history');
  if (!mobile) await expect(recent.locator('.recent-change:visible').first()).toContainText('Island');
  await showFullHistory(recent);
  await recent.locator('summary').first().click();
  await expect(recent.locator('.hist-row').first()).toContainText('Island');
  await expect(recent.locator('[data-undo], [data-history-reason]')).toHaveCount(0);
  if(mobile)await page.locator('#sharedDeck [aria-controls=sharedComments]').click();
  await expect(page.locator('#sharedDeckActions')).toBeVisible();
  await expect(page.locator('#sharedSelection')).toBeHidden();
  await post(page.locator('#sharedComments'),'Friend reply');
  expect(posts[0].handle).toBe('mage-bbbbbbbbbbbb');
  const first=page.locator('#sharedComments article').first();
  let latest=first;
  const directReply=first.getByRole('button',{name:'Reply'});
  await expect(directReply).toBeVisible();
  const replyBox=await directReply.boundingBox();
  const textBox=await first.locator('p').boundingBox();
  expect(replyBox.y).toBeGreaterThanOrEqual(textBox.y + textBox.height - 1);
  expect(Math.abs(replyBox.x + replyBox.width - textBox.x - textBox.width)).toBeLessThan(1);
  await directReply.click();
  await expect(page.locator('#sharedComments .pg-reply')).toContainText('Friend reply');
  await page.locator('#sharedComments [aria-label="Cancel reply"]').click();
  await expect(latest.locator('.pg-avatar')).toHaveText('T');
  await expect(latest.locator('.pg-byline')).toContainText('@Tester');
  const menu=async()=>{
    if(!mobile)return latest.click({button:'right'});
    await latest.scrollIntoViewIfNeeded();
    const box=await latest.boundingBox();
    const touch=await page.context().newCDPSession(page);
    const point={x:box.x+box.width/2,y:box.y+box.height/2};
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    const pop = page.locator('#tileMenuPop');
    await expect(pop).toBeVisible();
    const pos = await pop.evaluate(el => [parseFloat(el.style.left), parseFloat(el.style.top), el.offsetHeight]);
    expect(Math.abs(pos[0] - point.x)).toBeLessThan(30);
    expect(Math.min(Math.abs(pos[1]-point.y), Math.abs(pos[1]+pos[2]-point.y))).toBeLessThan(10);
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await touch.detach();
  };
  await menu();
  await page.locator('#tileMenuPop').getByRole('button',{name:'Reply'}).click();
  await post(page.locator('#sharedComments'),'Quoted reply');
  expect(posts[0].replyTo).toBe(2);
  await expect(first.locator('p')).toHaveText('Friend reply');
  latest=page.locator('#sharedComments article').nth(1);
  await expect(latest.locator('p')).toHaveText('Quoted reply');
  const box=await first.locator('.pg-avatar').boundingBox();
  const child=await latest.locator('.pg-avatar').boundingBox();
  expect(child.x).toBeGreaterThan(box.x+15);
  expect(child.y).toBeGreaterThan(box.y);
  await menu();
  await page.locator('#tileMenuPop').getByText('Edit comment').click();
  await expect(page.locator('#iapInput')).toHaveValue('Quoted reply');
  await page.locator('#iapInput').fill('Edited reply');
  await page.locator('#inAppPrompt .dialog-close').click();
  await expect(latest.locator('p')).toHaveText('Edited reply');
  await expect(latest.locator('time')).toContainText('edited');
  await expect(latest.locator('.pg-guide.elbow')).toBeVisible();
  await mkdir('var/previews',{recursive:true});
  await page.screenshot({path:`var/previews/deck-comments-${info.project.name}.png`});
  await menu();
  await page.locator('#tileMenuPop').getByText('Delete comment').click();
  await page.locator('#iacOk').click();
  await expect(page.locator('#sharedComments article')).toHaveCount(2);
  await expect(first.locator('p')).toHaveText('Friend reply');
  if(!mobile){
    await first.hover();
    await expect(first).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  }
  await page.locator('#sharedDeckBack').click();
  await expect(page.locator('#sharedDeck')).toHaveCount(0);
  await toggle.click();
  await expect(page.locator('#pgSheet .library-tile')).toBeHidden();
  await page.locator('#pgClose').click();
  await expect(page.locator('#pgSheet')).toHaveCount(0);
});

test('deck cards default to ascending mana value within their group',async({page})=>{
  expect(await page.evaluate(()=>sortDeckIndices([0,1,2],[
    {name:'A',cmc:4},{name:'B',cmc:2},{name:'C',cmc:3}
  ],state.sortMode))).toEqual([1,2,0]);
});

test('card price sorting uses unit prices and puts unknown cards last',async({page})=>{
  await page.evaluate(()=>{
    workspaceDeck.cards=workspaceDeck.cards.slice(0,3).map((card,i)=>({...card,type_line:'Artifact',prices:{eur:['8.29','1.25',null][i]}}));
    delete state.priceCache[workspaceDeck.cards[2].name];
    render();
  });
  for(const [label,expected] of [['Ascending',[1,0,2]],['Descending',[0,1,2]]]){
    await page.locator('#deckSortBtn').click();
    await page.locator('#tileMenuPop').getByText('Price · '+label).click();
    await expect.poll(()=>page.locator('#decklistBox .vg-card[data-loc=main][data-idx]').evaluateAll(nodes=>nodes.map(el=>Number(el.dataset.idx)))).toEqual(expected);
  }
});

test('deck comments suggest card mentions, link complete names and open details', async ({page},info)=>{
  const mobile=info.project.name==='mobile';
  const posts=[];
  await page.route('**/api/playgroup',route=>{
    const {op,message}=route.request().postDataJSON();
    if(op==='comment')posts.unshift({message,id:1,name:'Test',posted:Date.now(),mine:true});
    return route.fulfill({json:{comments:posts,pending:0,notices:[],incoming:[],outgoing:[],friends:[]}});
  });
  await page.evaluate(()=>{
    accountSession={user:{id:ACCOUNT_OWNER,verified:true},csrf:'mock'};
    workspaceDeck.shareType='friends';
    const cards=['Sol Ring','Shock','Shock Troops'].map((n,i)=>({n,id:'sample-'+i,tl:'Artifact',mc:'{1}'}));
    _bulkIdx={cards,byName:new Map(cards.map(c=>[c.n.toLowerCase(),c])),rulByOid:new Map()};
    _scanNames=null;
    render();
  });
  if(mobile)await page.locator('#deckTab-comments').click();
  const panel=page.locator('#builderBody .pg-comments');
  await panel.scrollIntoViewIfNeeded();
  const input=panel.getByLabel('Comment',{exact:true});
  await expect(input).toBeEditable();
  await input.fill('Try @sol ri after @Shock Troops, @unknown or me@shock.');
  await input.evaluate(el=>{el.setSelectionRange(11,11);el.dispatchEvent(new Event('input'))});
  await expect(page.locator('#nameSuggest')).toBeInViewport();
  await page.locator('#nameSuggest .ns-opt').filter({hasText:'Sol Ring'}).click();
  await expect(input).toHaveValue('Try @Sol Ring after @Shock Troops, @unknown or me@shock.');
  await panel.getByRole('button',{name:'Post comment'}).click();
  const tags=panel.locator('article p .pg-card');
  await expect(tags).toHaveText(['@Sol Ring','@Shock Troops']);
  await expect(tags.first()).toHaveCSS('text-decoration-line','underline');
  if(!mobile){
    await tags.first().hover();
    await expect(page.locator('#hoverPrevBox img')).toHaveAttribute('src',/sample-0/);
  }
  await tags.first().click();
  await expect(page.locator('#cardSheetOverlay')).toBeVisible();
  await expect(page.locator('#cardSheetOverlay')).toContainText('Sol Ring');
});

test('comment alert opens the exact shared or owned discussion and likes toggle',async ({page},info)=>{
  let liked=false, deckLiked=false;
  await page.route('**/api/playgroup',route=>{
    const {op,like,token}=route.request().postDataJSON();
    if(op==='open-alert')return route.fulfill({json:{target:{deck:'deck:'+ (token==='own'?'own':'other'),
      handle:token==='own'?'':'mage-bbbbbbbbbbbb',comment:22,posted:1022}}});
    if(op==='like-deck')deckLiked=like==='yes';
    if(op==='react')liked=like==='yes';
    return route.fulfill({json:{
      me:{handle:'mage-aaaaaaaaaaaa'},pending:0,notices:[],likes:Number(deckLiked),liked:deckLiked,
      comments:Array.from({length:40},(_,id)=>({name:'Tester',id,posted:1000+id,message:'Comment '+id,
        likes:Number(liked && id===22),liked:liked && id===22})),
      payload:{n:'Other deck',f:'modern',by:'Alex',c:['Island'],m:[],s:[]}
    }});
  });
  await page.evaluate(()=>{
    accountSession={user:{id:ACCOUNT_OWNER,verified:true},csrf:'mock'};
    workspaceDeck.shareType='friends';
    state.decksIndex.push({...workspaceDeck,id:'own'});
    return openCommentAlert('friend');
  });
  const found=page.locator('#sharedComments .pg-highlight');
  await expect(found).toContainText('Comment 22');
  await expect(found).toBeInViewport();
  const avatar = await found.locator(".pg-avatar").boundingBox();
  const frame = await found.boundingBox();
  expect(avatar.x-frame.x).toBeGreaterThanOrEqual(10);
  expect(avatar.y-frame.y).toBeGreaterThanOrEqual(10);
  await found.getByRole('button',{name:'Like comment · 0'}).click();
  await expect(page.getByRole('button',{name:'Unlike comment · 1'})).toHaveCount(1);
  if(info.project.name==='mobile')await page.locator('#sharedDeck [aria-controls=sharedList]').click();
  const deck=page.locator('#sharedDeck .deck-description-row .deck-like');
  await expect(deck).toBeVisible();
  const row=await page.locator('#sharedDeck .deck-description-row').boundingBox();
  const like=await deck.boundingBox();
  expect(like.x+like.width).toBeCloseTo(row.x+row.width,0);
  expect(like.y+like.height/2).toBeCloseTo(row.y+row.height/2,0);
  await deck.click();
  await expect(deck).toHaveAttribute('aria-pressed','true');
  await deck.click();
  await expect(deck).toHaveAttribute('aria-pressed','false');
  await page.locator('#sharedDeckBack').click();
  await page.evaluate(()=>openCommentAlert('own'));
  const own=page.locator('#builderBody .pg-highlight');
  await expect(own).toContainText('Comment 22');
  await expect(own).toBeInViewport();
});

test('comment alert URL opens the thread on a fresh page after the account loads',async ({page},info)=>{
  const token='c'.repeat(24), id='b'.repeat(36);
  await page.evaluate(id=>{
    localStorage.setItem('deckhand_user:'+id+':seenVersion',APP_VERSION);
    localStorage.setItem('deckhand:activeAccount',id);
  },id);
  await page.route('**/api/account',route=>route.fulfill({json:{ok:true,user:{id,verified:true,email:'test@example.test'},csrf:'mock'}}));
  await page.route('**/api/sync',route=>route.fulfill({json:{rev:1,records:{}}}));
  await page.route('**/api/playgroup',route=>{
    const data=route.request().postDataJSON();
    if(data.op==='open-alert' && data.token!==token)return route.fulfill({status:404});
    return route.fulfill({json:{
      me:{handle:'mage-aaaaaaaaaaaa'},pending:0,notices:[],
      target:{handle:'mage-bbbbbbbbbbbb',deck:'deck:other',comment:12,posted:1012},
      comments:Array.from({length:24},(_,id)=>({name:'Tester',id,posted:1000+id,message:'Comment '+id})),
      payload:{n:'Other deck',f:'modern',by:'Alex',c:['Island'],m:[],s:[]}
    }});
  });
  await page.goto('/?go=playgroup&commentEvent='+token);
  const post=page.locator('#sharedComments .pg-highlight');
  await expect(post).toContainText('Comment 12');
  await expect(post).toBeInViewport();
  await expect(page.locator('#pgSheet')).toHaveCount(0);
  await page.screenshot({path:'var/previews/alert-'+info.project.name+'.png',animations:'disabled',scale:'css'});
});

test('deck combo rows show three cards before scrolling horizontally',async({page})=>{
  await page.evaluate(()=>{
    const cards=workspaceDeck.cards.slice(0,4).map(c=>c.name);
    showDeckCombos([{cards,id:'1-2-3-4',result:'Four cards'}],document.querySelector('#brandTitle'),workspaceDeck);
  });
  const row=page.locator('.combo-cards');
  await expect(row.locator('img')).toHaveCount(4);
  const widths=await row.evaluate(el=>{
    const width=el.clientWidth;
    const third=el.children[2].getBoundingClientRect().right-el.getBoundingClientRect().left;
    el.scrollLeft=el.scrollWidth;
    return {third,width,offset:el.scrollLeft,pageOverflow:el.closest('.combo-dialog').scrollWidth-el.closest('.combo-dialog').clientWidth};
  });
  expect(Math.abs(widths.third-widths.width)).toBeLessThan(2);
  expect(widths.offset).toBeGreaterThan(20);
  expect(widths.pageOverflow).toBeLessThan(2);
});

test('deck combo count reflects the main deck and preserves a manual bracket',async({page,context},info)=>{
  await page.evaluate(()=>{
    const d=workspaceDeck;
    d.format='commander';
    d.cards[0].name='Exquisite Blood';
    d.maybeboard=[{...d.cards[1],name:'Sanguine Bond'}];
    d.sideboard=d.maybeboard.slice();
    render();
    return loadDeckCombos();
  });
  const button=page.locator('.deck-banner .deck-combos');
  await expect(button).toHaveCount(0);
  await page.evaluate(()=>{workspaceDeck.cards.push(workspaceDeck.maybeboard.pop());render()});
  await expect(button).toHaveText('1 combo');
  const bracket=page.locator('.deck-banner .bracket-details');
  await expect(bracket).toHaveText('Bracket 4');
  const banner = page.locator('.deck-banner');
  await expect(banner.locator('[aria-label="Estimated deck value"]')).not.toContainText('Cost');
  const layout = await banner.evaluate((root) => {
    const items = ['#deckWinRate','.deck-combos','.bracket-details','[aria-label="Estimated deck value"]']
      .map(sel=>root.querySelector(sel).getBoundingClientRect());
    return items.every((item,i)=> !i || (items[i-1].right<=item.left && Math.abs(item.top+item.height/2-items[0].top-items[0].height/2)<2));
  });
  expect(layout).toBe(true);
  if(info.project.name==='desktop'){
    const buttonStyle = el => ({height:el.getBoundingClientRect().height, font:getComputedStyle(el).font});
    const style = await bracket.evaluate(buttonStyle);
    expect(await banner.locator('#deckWinRate').evaluate(buttonStyle)).toEqual(style);
    expect(await banner.locator('#deckWinRate strong').evaluate(el=>getComputedStyle(el).font)).toBe(style.font);
    const artwork=await banner.locator('#deckBannerChange').boundingBox();
    const price=await banner.locator('[aria-label="Estimated deck value"]').boundingBox();
    expect(price.x+price.width).toBeLessThanOrEqual(artwork.x);
  }
  if(info.project.name==='mobile'){
    await page.setViewportSize({width:320,height:720});
    await expect(banner.locator('.deck-banner-facts')).toHaveCSS('overflow-x','auto');
    const strip=banner.locator('.deck-banner-facts');
    const session=await context.newCDPSession(page);
    const bounds=await strip.boundingBox();
    const picker=page.locator('#deckViewDock .deck-view-picker');
    const before=await picker.boundingBox();
    expect(before.y).toBeGreaterThan(bounds.y+bounds.height);
    const y=bounds.y+bounds.height/2;
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:bounds.x+bounds.width-8,y}]});
    for (const x of [195,165,120,80,40])
      await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y}]});
    await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await expect.poll(()=>strip.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);
    expect(await picker.boundingBox()).toEqual(before);
    await strip.evaluate(el=>el.scrollLeft=el.scrollWidth);
    const price=await strip.locator('[aria-label="Estimated deck value"]').boundingBox();
    expect(price.x+price.width).toBeLessThanOrEqual(bounds.x+bounds.width+1);
    await page.screenshot({path:'var/previews/deck-view-pinned.png'});
    await expect(page.getByRole('tab',{name:'Decklist'})).toHaveAttribute('aria-selected','true');
    await picker.locator('summary').click();
    await picker.locator('[data-dlview="text"]').click();
    await expect(picker.locator('summary')).toHaveAccessibleName('Card display: List');
    await strip.evaluate(el=>el.scrollLeft=0);
  }
  await button.click();
  await expect(page.locator('.combo-dialog')).toContainText('Exquisite Blood + Sanguine Bond');
  await expect(page.locator('.combo-dialog')).toContainText('Infinite lifegain');
  await expect(page.locator('.combo-cards img')).toHaveCount(2);
  await expect(page.locator('.combo-dialog')).not.toContainText('Matches from');
  expect((await button.boundingBox()).x).toBeLessThan((await bracket.boundingBox()).x);
  await page.locator('.combo-dialog .dialog-close').click();
  await expect(page.locator('.combo-dialog')).toHaveCount(0);
  await bracket.click();
  await expect(page.locator('.bracket-dialog')).toContainText('Two-card combos');
  await page.locator('#deckBracket').selectOption('3');
  await page.locator('.bracket-dialog .dialog-close').click();
  await expect(bracket).toHaveText('Bracket 3');
  await page.evaluate(()=>{workspaceDeck.cards.pop();render()});
  await expect(button).toHaveCount(0);
});

test('search hides Un-sets and illegal cards and swaps back to top for selection',async({page})=>{
  await page.evaluate(()=>{
    switchPage('search');
    state.searchRan=true;
    state.searchResults=[...workspaceDeck.cards,
      {...workspaceDeck.cards[0],name:'Un-set test',set:'unf'},
      {...workspaceDeck.cards[1],name:'Illegal test',legalities:{commander:'not_legal'}}];
    renderSearchResultsBox();
  });
  expect(await page.evaluate(()=>searchVisiblePool(null).length)).toBe(30);
  const grid=page.locator('.search-content');
  await grid.evaluate(el=>el.scrollTop=800);
  const top=page.locator('#srBackToTop');
  await expect(top).toBeVisible();
  await page.evaluate(()=>{state.searchSel=new Map([['test',workspaceDeck.cards[0]]]);updateSearchSelFab()});
  await expect(top).toBeHidden();
  await page.evaluate(()=>searchSelClear());
  await top.click();
  await expect.poll(()=>grid.evaluate(el=>el.scrollTop)).toBe(0);
  await page.evaluate(()=>openAdvancedSearch());
  await expect(page.locator('#advOffColor')).toBeChecked();
  await page.locator('#advOffColor').evaluate(el=>el.click());
  expect(await page.evaluate(()=>searchVisiblePool(null).length)).toBe(32);
});

test('Play test keeps a London hand, plays turns and leaves the saved deck alone', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const desktop = info.project.name === 'desktop';
  const readDeck = () => page.evaluate(() => JSON.stringify(workspaceDeck));
  await page.locator('#menuBtn').click();
  await page.waitForFunction(() => workspaceDeck._saveStatus !== 'saving');
  const original = await readDeck();
  await page.locator('#mPlaytest').click();
  const game = page.locator('#ptOverlay');
  const button = (name) => game.getByRole('button', { name, exact: true });
  const hand = game.locator('.pt-hand .pt-card');
  const field = game.locator('.pt-field .pt-card');
  const opening = game.locator('.pt-deal .pt-card');
  const shot = async (label) =>
    page.screenshot({
      path: 'var/previews/playtest-' + info.project.name + '-' + label + '.png',
      animations: 'disabled',
      scale: 'css',
    });
  await expect(opening).toHaveCount(7);
  if (await page.evaluate(() => document.fullscreenEnabled)) {
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  }
  expect(await game.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize() });
  await shot('opening');
  await button('Mulligan').click();
  await expect(button('Keep 6')).toBeDisabled();
  await opening.first().click();
  await expect(opening.first()).toHaveClass(/marked/);
  const bottomId = await opening.first().getAttribute('data-ptid');
  await button('Keep 6').click();
  await expect(hand).toHaveCount(6);
  await expect(game.locator('[data-ptpile=lib]')).toHaveText(/Library24/);
  if (desktop) {
    await expect(game.locator('.pt-inspector')).toBeVisible();
    await hand.first().dragTo(game.locator('.pt-field'));
    await expect(field).toHaveCount(1);
    await page.keyboard.press('d');
    await expect(hand).toHaveCount(6);
    await page.keyboard.press('Control+z');
  } else {
    await expect(game.locator('.pt-inspector')).toHaveCount(0);
    await hand.first().click();
    await button('Play to battlefield').click();
  }
  await expect(hand).toHaveCount(5);
  await hand.last().click();
  await shot('options');
  await button('Play to battlefield').click();
  await expect(field).toHaveCount(2);
  if (desktop) await field.first().dblclick();
  else await field.first().click();
  await expect(game.locator('.pt-field .tapped')).toHaveCount(1);
  await shot('table');
  await button('Decrease life').click();
  await expect(game.locator('.pt-stats .pt-stepper strong')).toHaveText('19');
  await button('Next turn').click();
  await expect(game.locator('.pt-stats')).toContainText('Turn 2');
  await expect(hand).toHaveCount(5);
  await expect(game.locator('.pt-field .tapped')).toHaveCount(0);
  await button('Undo').click();
  await expect(game.locator('.pt-field .tapped')).toHaveCount(1);
  await button('Create token').click();
  await game.getByLabel('Token name').fill('1/1 Soldier');
  await game.locator('form button[type=submit]').click();
  await expect(field).toHaveCount(3);
  await game.locator('[data-ptpile=lib]').click();
  await button('Search library').click();
  await expect(game.locator('.pt-pile-grid .pt-card').last()).toHaveAttribute(
    'data-ptid',
    bottomId,
  );
  await button('Mill one').click();
  await expect(game.locator('[data-ptpile=gy]')).toHaveText(/Graveyard1/);
  await button('Back from play test').click();
  await button('Keep playing').click();
  await expect(field).toHaveCount(3);
  await page.keyboard.press('Escape');
  await button('End test').click();
  await expect(game).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect(page.locator('#mPlaytest')).toBeFocused();
  expect(await readDeck()).toBe(original);
  expect(errors).toEqual([]);
});

test('Play test preserves a short deck through resizing, scry, zoom and an empty library', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    state.guild = 'azorius';
    state.theme = 'light';
    applyTheme();
    workspaceDeck.format = 'duel';
    workspaceDeck.cards = Array(8).fill(workspaceDeck.cards[0]);
    render();
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.locator('#menuBtn').click();
  await page.locator('#mPlaytest').click();
  const game = page.locator('#ptOverlay');
  const button = (name) => game.getByRole('button', { name, exact: true });
  await button('Mulligan').click();
  await game.locator('.pt-deal .pt-card').first().click();
  await button('Keep 6').click();
  const ids = () =>
    game.locator('.pt-hand .pt-card').evaluateAll((cards) => cards.map((c) => c.dataset.ptid));
  const before = await ids();
  expect(new Set(before).size).toBe(6);
  await expect(game.locator('.pt-stats .pt-stepper strong')).toHaveText('20');
  await game.locator('.pt-hand .pt-card').first().click();
  await game.locator('.pt-detail .pt-zoom').click();
  await page.getByRole('button', { name: 'Close card preview' }).click();
  // Window managers only allow resizing after leaving fullscreen.
  await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
  await page.setViewportSize({ width: 1024, height: 690 });
  await expect(game.locator('.pt-inspector')).toBeVisible();
  if (await game.locator('.pt-sheet').count()) await button('Close dialog').click();
  await expect(game.locator('.pt-inspector .pt-rules')).toContainText('Archive 00');
  await button('Scry 3').click();
  const top = game.locator('.pt-pile-grid .pt-card').first();
  const topId = await top.getAttribute('data-ptid');
  await top.click();
  await game.getByRole('button', {name:'Close dialog', exact:true}).click();
  for (const [width, height] of [
    [320, 610],
    [844, 390],
    [1100, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(game.locator('.pt-inspector')).toHaveCount(width >= 1000 ? 1 : 0);
    await expect(button('Next turn')).toBeInViewport();
    await expect(game.locator('.pt-field')).toBeInViewport();
    expect(await game.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await ids()).toEqual(before);
    await page.screenshot({
      path: 'var/previews/playtest-' + info.project.name + '-' + width + '.png',
      scale: 'css',
      animations: 'disabled',
    });
  }
  await button('Draw').click();
  expect((await ids())[0]).not.toBe(topId);
  await button('Draw').click();
  expect((await ids())[0]).toBe(topId);
  await expect(button('Draw')).toBeDisabled();
  await button('Next turn').click();
  await expect(game.locator('.pt-stats')).toContainText('Turn 2');
  await expect(game.locator('.pt-hand .pt-card')).toHaveCount(8);
  expect(errors).toEqual([]);
});

test('Play test can undo a simulated attack and preserve the original library order', async ({
  page,
}, info) => {
  await page.locator('#menuBtn').click();
  await page.locator('#mPlaytest').click();
  const game = page.locator('#ptOverlay');
  const button = (name) => game.getByRole('button', { name, exact: true });
  await button('Keep 7').click();
  if (info.project.name === 'mobile') await button('More').click();
  await game.getByLabel('Simulate opponents').check();
  if (info.project.name === 'mobile') await button('Close dialog').click();
  await game.locator('[data-ptpile=lib]').click();
  const top = await game.locator('.pt-pile-grid .pt-card').getAttribute('data-ptid');
  await button('Close dialog').click();
  // Force one attack while the table is empty.
  await button('Next turn').evaluate((next) => {
    const random = Math.random;
    try {
      Math.random = () => 0;
      next.click();
    } finally {
      Math.random = random;
    }
  });
  await expect(game.getByRole('heading', { name: 'Between your turns' })).toBeVisible();
  await button('OK').click();
  await expect(game.locator('.pt-stats .pt-stepper strong')).toHaveText('19');
  await button('Undo').click();
  await expect(game.locator('.pt-stats .pt-stepper strong')).toHaveText('20');
  await button('Draw').click();
  await expect(game.locator('.pt-hand .pt-card').first()).toHaveAttribute('data-ptid', top);
});
