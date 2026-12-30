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

test('importing a want list reviews quantities and never changes owned cards or proxies',async ({page})=>{
  await page.route('**/cards/collection', route => route.fulfill({ json: { data: [
    ...cards, {...cards[2],name:'Island',type_line:'Basic Land — Island'}
  ] } }));
  const before = await page.evaluate(() => {
    state.collection.wantLists=[{id:'picks',name:'Picks & gifts'}];
    openBinderIn('want-list:picks');
    return [state.collection.items,state.decksIndex];
  });
  await page.locator('#binderFab').click();
  await page.locator('#bfImport').click();
  const dialog=page.locator('#colImportOverlay');
  await expect(dialog).toContainText('Picks & gifts');
  await expect(dialog.locator('#ciBinder,#ciExport')).toHaveCount(0);
  await dialog.locator('#ciText').fill('2 Alpha Adept\n1x Alpha Adept\nBeta Mage\nIsland\nUnknown');
  await dialog.locator('#ciGo').click();
  await expect(dialog.locator('#ciReport')).toContainText('4 cards');
  await expect(dialog.locator('#ciReport')).toContainText('Island, Unknown');
  await expect(page.locator('.want-tile')).toHaveCount(0);
  await dialog.locator('#ciGo').click();
  await expect(page.locator('.want-tile')).toHaveCount(2);
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(()=>computeWants('want-list:picks').map(c=>c.qty))).toEqual([3,3]);
  await page.evaluate(()=>openBinderIn('__wants__'));
  await page.locator('#binderFab').click();
  await page.locator('#bfImport').click();
  await dialog.locator('#ciFile').setInputFiles({name:'cards.csv',mimeType:'text/csv',
    buffer:Buffer.from('Name,Quantity\nGamma Sage,5\nAlpha Adept,2')});
  await expect(dialog.locator('#ciText')).toHaveValue(/Gamma Sage,5/);
  await dialog.locator('#ciGo').click();
  await expect(dialog.locator('#ciGo')).toHaveText('Import cards');
  await dialog.locator('#ciGo').click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(()=>Object.fromEntries(state.collection.wantsManual.map(c=>[c.name,c.qty]))))
    .toEqual({'Alpha Adept':3,'Beta Mage':3,'Gamma Sage':5});
  expect(await page.evaluate(()=>[state.collection.items,state.decksIndex])).toEqual(before);
  await page.evaluate(()=>openBinderIn('__proxies__'));
  await page.locator('#binderFab').click();
  await expect(page.locator('#bfCardmarket')).toBeVisible();
  await expect(page.locator('#bfImport')).toHaveCount(0);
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

test('Wants and Collection add cards to their own trade sides and keep inventory until confirmation', async ({
  page,
}) => {
  await selectAllWants(page);
  await chooseWantsAction(page, 'Add to trade');
  const trading = page.locator('.trade-page');
  const incoming = trading.getByRole('region', { name: 'Other person', exact: true });
  const outgoing = trading.getByRole('region', { name: 'Me', exact: true });
  await expect(incoming.locator('.trade-row .nm')).toHaveText([
    'Alpha Adept',
    'Beta Mage',
    'Gamma Sage',
  ]);
  await expect(incoming.locator('.tr-qty span')).toHaveText(['×2', '×3', '×1']);
  await expect(outgoing.locator('.trade-row')).toHaveCount(0);
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem(LS_PREFIX + 'trade')).a[1].cn),
  ).toBe('2');
  expect(await page.evaluate(() => computeWants().length)).toBe(3);

  await page.evaluate(() => {
    switchPage('collection');
    const item = { ...state.collection.items[0], img: '/icon-192.png' };
    state.collection.items = [
      { ...item, qty: 4, foil: true, binder: 'target' },
      { ...item, qty: 2, binder: 'old' },
      { ...item, qty: 3, foil: true, binder: 'old' },
    ];
    openBinderIn('target');
  });
  const tile = page.locator('.col-tile');
  await tile.click();
  const sheet = page.locator('#cardSheetOverlay');
  const options = sheet.getByRole('button', { name: 'Card options', exact: true });
  if (await options.count()) await options.click();
  await sheet.getByRole('button', { name: 'Add to trade', exact: true }).click();
  await expect(outgoing.locator('.tr-qty span')).toHaveText('×1');

  await page.evaluate(() => {
    switchPage('collection');
    openBinderIn('target');
  });
  const box = await tile.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 40);
  await page.mouse.down();
  await expect(tile).toHaveClass(/csel/);
  await page.mouse.up();
  await page.locator('#colSelFab').click();
  await page
    .getByRole('dialog', { name: 'Selected cards', exact: true })
    .getByRole('button', { name: 'Add to trade', exact: true })
    .click();
  await expect(outgoing.locator('.tr-qty span')).toHaveText('×4');
  await expect(outgoing.locator('.trade-row')).toContainText('TST #9 · Foil');
  await expect(outgoing.locator('.trade-source')).toHaveText('Target binder · NM');
  expect(await page.evaluate(() => state.collection.items.length)).toBe(3);

  await trading.getByRole('button', { name: 'Confirm trade', exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Confirm trade', exact: true })
    .click();
  await expect.poll(() => page.evaluate(() => loadTrade().history.length)).toBe(1);
  expect(
    await page.evaluate(() =>
      state.collection.items
        .filter((item) => item.name === 'Kept owned card')
        .map((item) => [item.binder, !!item.foil, item.qty]),
    ),
  ).toEqual([
    ['old', false, 2],
    ['old', true, 3],
  ]);
  expect(
    await page.evaluate(() => state.collection.items.find((item) => item.name === 'Beta Mage').qty),
  ).toBe(3);
});

test('Wants plus and selected actions acquire copies for the chosen deck without adding duplicate slots', async ({
  page,
}) => {
  await page.evaluate(() => {
    const [card] = wantedFixtures;
    state.decksIndex.push(
      {
        id: 'alternate-deck',
        name: 'Other wanted deck',
        format: 'modern',
        cards: [{ ...card, proxy: true }],
        maybeboard: [],
      },
      {
        id: 'virtual-plan',
        name: 'Virtual plan',
        format: 'modern',
        virtual: true,
        cards: [{ ...card, proxy: true }],
        maybeboard: [],
      },
    );
    render();
  });
  await expect(page.locator('.want-have')).toHaveCount(0);
  await page.locator('[data-wn="Alpha Adept"]').click({delay:560});
  await chooseWantsAction(page, 'Add one copy…');
  const destination = page.getByRole('dialog', { name: 'Choose destination' });
  await expect(destination.locator('.binder-choice-list button').first()).toHaveAccessibleName(
    'Add to Wanted deck',
  );
  await expect(destination.getByRole('button', { name: 'Add to Virtual plan' })).toHaveCount(0);
  await destination.getByRole('button', { name: 'Add to Other wanted deck' }).click();
  await expect(destination).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => getDeck('alternate-deck').cards[0].proxy))
    .toBe(false);
  expect(await page.evaluate(() => getDeck('wanted-deck').cards.map((card) => card.proxy))).toEqual(
    [true, true],
  );
  expect(
    await page.evaluate(
      () => state.collection.items.find((item) => item.name === 'Alpha Adept').qty,
    ),
  ).toBe(1);

  if (await page.locator('.want-tile.csel').count()) await chooseWantsAction(page, 'Deselect all');
  await selectAllWants(page);
  await page.locator('#binderFab').click();
  const actions = page.getByRole('dialog', { name: 'Selected Wants actions' });
  await expect(actions.locator('.fab-action').first()).toHaveText('Add to Wanted deck');
  await expect(actions.locator('.fab-action').first()).toBeFocused();
  await actions.getByRole('button', { name: 'Add to Wanted deck', exact: true }).click();
  expect(await page.evaluate(() => getDeck('wanted-deck').cards.map((card) => card.proxy))).toEqual(
    [false, false],
  );
  expect(await page.evaluate(() => getDeck('virtual-plan').cards[0].proxy)).toBe(true);
  expect(
    await page.evaluate(
      () => state.collection.items.find((item) => item.name === 'Alpha Adept').qty,
    ),
  ).toBe(3);
  expect(
    await page.evaluate(() =>
      computePlaying()
        .find((item) => item.name === 'Alpha Adept')
        .decks.sort(),
    ),
  ).toEqual(['Other wanted deck', 'Wanted deck']);
  await expect(page.locator('[data-wn="Beta Mage"]')).toHaveClass(/csel/);
  expect(
    await page.evaluate(() => state.collection.items.some((item) => item.name === 'Beta Mage')),
  ).toBe(false);
});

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
  await expect(page.locator('#brandTitle')).toHaveText('All wants');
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
  await page.locator('#inAppConfirm .dialog-close').click();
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

test('bulk binder addition uses the displayed quantities and dismissal does not acquire cards', async ({
  page,
}) => {
  await selectAllWants(page);
  await chooseWantsAction(page, 'Add to binder…');
  const dialog = page.getByRole('dialog', { name: 'Choose binder', exact: true });
  await expect(dialog).toContainText('6 cards');
  await dialog.locator('.card-transfer-close').click();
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

test('Wants combines several deck destinations and only fills slots in the chosen deck', async ({page})=>{
  await page.evaluate(()=>{
    state.decksIndex.push({id:'other',name:'Second deck',format:'modern',
      cards:[{...wantedFixtures[1],proxy:true}],maybeboard:[]});
    render();
  });
  await selectAllWants(page);
  await page.locator('#binderFab').click();
  const actions = page.locator('#fabMenu .fab-action-label');
  await expect(actions).toHaveText(['Add to deck…','Add to binder…','Add to trade','Export to Cardmarket','Deselect all','Add to want list','Remove from Wants']);
  await actions.first().click();
  const dialog=page.locator('#wantedDeckDialog');
  await expect(dialog.locator('.dp-row')).toHaveCount(2);
  await dialog.getByText('Second deck').click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>getDeck('other').cards[0].proxy)).toBe(false);
  expect(await page.evaluate(()=>getDeck('wanted-deck').cards.every(c=>c.proxy))).toBe(true);
});

test('Wants Add all fills every listed deck once and leaves unrelated Wants intact', async ({page})=>{
  await page.evaluate(()=>{
    const [alpha,beta]=wantedFixtures;
    state.decksIndex.push(
      {id:'other',name:'Other deck',format:'modern',cards:[{...alpha,proxy:true},{...beta,proxy:true}],maybeboard:[]},
      {id:'plan',name:'Virtual',virtual:true,format:'modern',cards:[{...alpha,proxy:true}],maybeboard:[]}
    );
    render();
  });
  await selectAllWants(page);
  await chooseWantsAction(page,'Add to deck…');
  const dialog=page.locator('#wantedDeckDialog');
  await expect(dialog.locator('.dp-row')).toHaveCount(2);
  await dialog.getByRole('button',{name:'Add all',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>state.decksIndex.map(deck=>deck.cards.map(c=>c.proxy))))
    .toEqual([[false,false],[false,false],[true]]);
  expect(await page.evaluate(()=>state.collection.items.filter(c=>c.name!=='Kept owned card')
    .map(c=>[c.name,c.qty]).sort())).toEqual([['Alpha Adept',3],['Beta Mage',1]]);
  await expect(page.locator('[data-wn="Gamma Sage"]')).toHaveClass(/csel/);
});

test('Wants bells request permission on the first saved target and stay manageable per card',async({page},info)=>{
  await page.evaluate(()=>{
    window.promptCount=0;
    Object.defineProperty(window,'Notification',{value:{
      permission:'default',requestPermission:async()=>{window.promptCount++;return Notification.permission='granted'}
    },configurable:true});
  });
  const bells=page.locator('[data-wantbell]');
  await expect(bells).toHaveCount(3);
  const position=await bells.first().evaluate(b=>{
    const a=b.parentElement.getBoundingClientRect(),r=b.getBoundingClientRect();
    return [Math.round(a.right-r.right),Math.round(a.bottom-r.bottom)];
  });
  expect(position).toEqual([8,8]);
  for(const name of ['Alpha Adept','Beta Mage']){
    await page.locator('[data-wantbell="'+name+'"]').click();
    await expect(page.locator('#pwSheet')).toBeVisible();
    expect(await page.evaluate(()=>window.promptCount)).toBe(name==='Alpha Adept'?0:1);
    await page.locator('#pwMax').fill('4.5');
    await page.locator('#pwSave').click();
    await expect(page.locator('#pwSheet')).toHaveCount(0);
    await expect(page.locator('[data-wantbell="'+name+'"]')).toHaveClass(/on/);
  }
  expect(await page.evaluate(()=>[window.promptCount,wantsNoticeSettings().system])).toEqual([1,true]);
  await page.screenshot({path:'var/previews/wants-bells-'+info.project.name+'.png'});
  await page.locator('[data-wantbell="Alpha Adept"]').click();
  await page.locator('#pwOff').click();
  await expect(page.locator('.want-bell.on')).toHaveCount(1);
  expect(await page.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem(PW_KEY))))).toEqual(['Beta Mage']);

  // Dismissing an edit updates an existing alert but never creates a new one.
  for (const name of ['Beta Mage','Alpha Adept']) {
    await page.locator('[data-wantbell="'+name+'"]').click();
    await page.locator('#pwMax').fill('3.25');
    await page.goBack();
    await expect(page.locator('#pwSheet')).toHaveCount(0);
  }
  const saved = await page.evaluate(()=>JSON.parse(localStorage.getItem(PW_KEY)));
  expect(Object.keys(saved)).toEqual(['Beta Mage']);
  expect(saved['Beta Mage'].max).toBe(3.25);
  expect(await page.evaluate(()=>window.promptCount)).toBe(1);
});

test('Cardmarket exports all Wants or a selection with exact quantities and splits large lists',async({page})=>{
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}});
    window.open=url=>{window.opened=url};
    state.collection.wantsManual[0].set_name='Modern Masters';
  });
  await page.locator('#binderFab').click();
  await page.locator('#bfCardmarket').click();
  const dialog=page.locator('#cardmarketExport');
  await expect(dialog.locator('textarea')).toHaveValue('2 Alpha Adept\n3 Beta Mage\n1 Gamma Sage');
  await dialog.getByRole('checkbox').check();
  await dialog.locator('#marketOpen').click();
  expect(await page.evaluate(()=>[window.copied,window.opened])).toEqual(['2 Alpha Adept\n3 Beta Mage (Modern Masters)\n1 Gamma Sage','https://www.cardmarket.com/en/Magic/Wants']);
  await dialog.locator('.card-transfer-close').click();
  await selectAllWants(page);
  await page.locator('.want-tile').filter({hasText:'Gamma Sage'}).click();
  await chooseWantsAction(page,'Export to Cardmarket');
  await expect(dialog.locator('textarea')).toHaveValue('2 Alpha Adept\n3 Beta Mage');
  expect(await page.evaluate(()=>cardmarketWantsBatches(Array.from({length:301},(_,i)=>({name:'Card '+i,qty:2})),false).map(b=>b.length))).toEqual([150,150,1]);
});

test('Wants marks spare copies and lets a player ask a friend for a card',async({page})=>{
  await page.evaluate(()=>{
    groupAccount=()=>true;
    accountSession={user:{id:'local'}};
    groupStatus={trades:[]};
    groupCall=async(op,options)=>{
      if(op==='trade-matches')return {available:[{name:'Beta Mage',friends:[{name:'Taylor',handle:'friend'}]}]};
      if(op==='trade'){
        if(options.action==='request')window.requested=options;
        return {room:{id:'abc',revision:1,state:'pending',requested:['Beta Mage'],incoming:false}};
      }
      return {pending:0,notices:[],me:{handle:'local'}};
    };
    render();
  });
  const tile=page.locator('[data-wn="Beta Mage"]');
  await expect(tile.locator('.pg-friend')).toBeVisible();
  await expect(page.locator('.pg-friend')).toHaveCount(1);
  await tile.locator('img').click();
  const friend=page.locator('.want-trade-friends button');
  await expect(friend).toHaveText('Taylor');
  await friend.click();
  await page.locator('#iacOk').click();
  await expect.poll(()=>page.evaluate(()=>window.requested)).toEqual({action:'request',handle:'friend',want:'Beta Mage'});
  await expect(page.locator('#pgSheet')).toContainText('You requested Beta Mage');
});

test('Collection separates proxy and named wants and lets search add to a list', async ({page}) => {
  await page.evaluate(() => { state.colFilter.binder=null; render(); });
  await expect(page.locator('.collection-folder-section h2')).toHaveText(['Binders','Wants','Automatic folders','Unsorted']);
  await expect(page.locator('[data-binderopen="__proxies__"]')).toContainText('2 cards');
  await expect(page.locator('[data-binderopen="__wants__"]')).toContainText('6 cards');
  await page.locator('#colFab').click();
  await expect(page.locator('#fabAddWantList')).toHaveText('New want list');
  await expect(page.locator('#fabAddBinder + #fabAddWantList')).toHaveCount(1);
  await page.locator('#fabAddWantList').click();
  await page.locator('#iapInput').fill('Birthday gifts');
  await page.locator('#iapOk').click();
  await expect(page.locator('.wants-page')).toBeVisible();
  await expect(page.locator('.want-tile')).toHaveCount(0);
  await page.locator('#binderFab').click();
  await page.locator('#bfAddCard').click();
  await expect.poll(()=>page.evaluate(()=>state.screen)).toBe('search');
  await page.evaluate(()=>openCardInfo(wantedFixtures[1]));
  await expect(page.locator('#csPrice [data-card-price]')).toHaveCSS('text-decoration-line','underline');
  await page.locator('#ciAdd').click();
  await page.getByText('Add to Wants',{exact:true}).last().click();
  await page.locator('#wantListPicker').getByText('Birthday gifts').click();
  await expect.poll(()=>page.evaluate(()=>computeWants('want-list:'+state.collection.wantLists[0].id).length)).toBe(1);
  await page.reload();
  await expect.poll(()=>page.evaluate(()=>state.homeLoaded)).toBe(true);
  await page.evaluate(()=>switchPage('collection'));
  await page.locator('[data-binderopen^="want-list:"]').click();
  await expect(page.locator('.want-tile')).toHaveCount(1);
  await page.locator('.want-tile').first().click();
  await page.locator('#deckCardOptions').click();
  await page.locator('#ciWantRm').click();
  await expect(page.locator('.want-tile')).toHaveCount(0);
  expect(await page.evaluate(()=>computeWants().some(row=>row.name==='Beta Mage'))).toBe(true);
});

test('hold a want list to rename, change sharing and confirm removal', async ({page}) => {
  await page.evaluate(() => {
    state.colFilter.binder=null;
    state.collection.wantLists=[{name:'Birthday gifts',id:'a'},{name:'Other',id:'b'}];
    state.collection.wantsManual[0].listIds=['a'];
    state.collection.wantsManual[0].unlisted=true;
    state.collection.wantsManual[1].listIds=['a','b'];
    saveCollection();
    render();
  });
  const tile=page.locator('[data-binderopen="want-list:a"]');
  const menu=page.locator('#tileMenuPop');
  const hold=async label=>{
    await tile.click({delay:560});
    await menu.getByRole('button',{name:label,exact:true}).click();
  };
  await hold('Rename');
  await page.locator('#iapInput').fill('Holiday gifts');
  await page.locator('#iapInput').press('Escape');
  await expect(tile).toContainText('Holiday gifts');
  await hold('Rename');
  await page.locator('#iapInput').fill('   ');
  await page.locator('#inAppPrompt .dialog-close').click();
  await expect(page.locator('#inAppPrompt')).toHaveCount(0);
  await expect(tile).toContainText('Holiday gifts');
  await hold('Share type');
  await expect(menu.locator('[aria-pressed=true]')).toHaveText('Friends');
  await menu.getByText('Private').click();
  await expect(tile.getByRole('img',{name:'private'})).toBeVisible();
  await hold('Delete want list');
  await page.locator('#inAppConfirm .dialog-close').click();
  await expect(tile).toBeVisible();
  await hold('Delete want list');
  await page.locator('#iacOk').click();
  await expect(tile).toHaveCount(0);
  expect(await page.evaluate(()=>computeWants().map(c=>c.name).sort())).toEqual(['Alpha Adept','Gamma Sage']);
  await expect(page.locator('[data-binderopen="want-list:b"]')).toContainText('1 card');
});

test('Wants date order uses additions to the folder and retains the original date on repeat',async({page})=>{
  await page.evaluate(()=>{
    state.decksIndex[0].changelog=[{type:'add',name:'Alpha Adept',ts:200}];
    state.collection.wantLists=[{id:'one',name:'Picks'}];
    const [b,g]=state.collection.wantsManual;
    Object.assign(b,{addedAt:300,listIds:['one'],listAddedAt:{one:400}});
    Object.assign(g,{addedAt:100,listIds:['one'],listAddedAt:{one:500}});
    addManualWant(b,'want-list:one');
    render();
  });
  async function order(direction,expected){
    await page.locator('#colSortBtn:visible, .desktop-collection-sort:visible').first().click();
    await page.locator('#tileMenuPop').getByText('Date added: '+direction+' first').click();
    await expect.poll(()=>page.locator('.want-tile').evaluateAll(nodes=>nodes.map(el=>el.dataset.wn))).toEqual(expected);
  }
  await order('newest',['Beta Mage','Alpha Adept','Gamma Sage']);
  await order('oldest',['Gamma Sage','Alpha Adept','Beta Mage']);
  await page.evaluate(()=>openBinderIn('want-list:one'));
  await order('newest',['Gamma Sage','Beta Mage']);
});

test('Want list picker creates the first list without losing a selection on cancel',async({page},info)=>{
  await selectAllWants(page);
  await chooseWantsAction(page,'Add to want list');
  const dialog=page.locator('#wantListPicker');
  await expect(dialog.getByText('All wants')).toBeVisible();
  await dialog.getByText('New want list').click();
  await page.locator('#inAppPrompt .dialog-close').click();
  await expect(dialog).toBeVisible();
  await dialog.screenshot({path:'var/previews/want-picker-'+info.project.name+'.png',animations:'disabled'});
  await dialog.getByText('New want list').click();
  await page.locator('#iapInput').fill('Presents');
  await page.locator('#iapOk').click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(()=>{
    const list=state.collection.wantLists[0];
    return [list.name,computeWants('want-list:'+list.id).filter(c=>c.addedAt>0).length];
  })).toEqual(['Presents',3]);
});
