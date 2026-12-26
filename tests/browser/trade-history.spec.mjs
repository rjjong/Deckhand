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
  await page
    .locator('.app-navigation')
    .getByRole('button', { name: 'Collection', exact: true })
    .click();
  await page.evaluate(() => {
    state.guild = 'dimir';
    applyTheme();
    const outgoing = {
      name: 'Outgoing Adept',
      set: 'tst',
      cn: '1',
      type_line: 'Creature — Wizard',
      eur: 5,
      qty: 1,
      pt: Date.now(),
      img: '/icon-192.png',
    };
    const incoming = { ...outgoing, name: 'Incoming Mage', cn: '2', eur: 3.5, qty: 2 };
    state.collection.items = [{ ...outgoing, cond: 'NM', binder: null }];
    state.collection.binders = [];
    state.trade = { a: [incoming], b: [outgoing] };
    saveCollection();
    saveTrade();
    switchPage('trade');
  });
});

async function renamePartner(page, name) {
  await page.locator('#tradePartnerName').click();
  await page.locator('#iapInput').fill(name);
  await page.locator('#iapOk').click();
  await expect(page.locator('#tradePartnerName')).toHaveText(name);
}

test('Clear sits beside Confirm, History is in the header, and the other person label edits the partner name', async ({
  page,
}, info) => {
  const toolbar = page.locator('.trade-toolbar');
  await expect(toolbar.locator('#tradeClear')).toBeVisible();
  await expect(page.locator('.app-header #tradeClear')).toHaveCount(0);
  await expect(
    page.locator('.app-header #tradeHistory, #desktopTradePanel #tradeHistory'),
  ).toBeVisible();
  await expect(page.locator('#tradePartnerName')).toHaveText('Other person');
  await renamePartner(page, 'Riley');
  await expect(page.locator('.trade-verdict')).toHaveText('Pay €2.00');
  await page.reload();
  await page.evaluate(() => switchPage('trade'));
  await expect(page.locator('#tradePartnerName')).toHaveText('Riley');
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.locator('#tradeClear')).toBeInViewport();
  await expect(page.locator('#tradeConfirm')).toBeInViewport();
  expect(await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/trade-actions-${info.project.name}.png` });
  await page.locator('#tradeClear').click();
  await page.locator('#iacOk').click();
  await expect(page.locator('.trade-row')).toHaveCount(0);
  await page.locator('#tradeHistory').click();
  await expect(page.locator('.trade-history-empty')).toContainText('No previous trades');
});

test('confirm saves a read-only trade with agreed prices, and history survives draft clearing and reload', async ({
  page,
}, info) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await renamePartner(page, 'Riley');
  await page.locator('#tradeConfirm').click();
  await page.locator('#iacOk').click();
  if (info.project.name === 'desktop')
    await expect(page.locator('#desktopTradePanel')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => state.screen)).toBe('collection');
  expect(
    await page.evaluate(() => state.collection.items.map((card) => [card.name, card.qty])),
  ).toEqual([['Incoming Mage', 2]]);
  await page.evaluate(() => switchPage('trade'));
  await page.locator('#tradeHistory').click();
  const history = page.locator('#tradeHistoryOverlay');
  await expect(history).toHaveAttribute('role', 'dialog');
  const close = history.getByRole('button', { name: 'Close trade history' });
  await expect(close.locator('svg path')).toHaveAttribute('d', 'm6 6 12 12M18 6 6 18');
  if (info.project.name === 'desktop') {
    const title = await history.locator('.ov-title').boundingBox();
    expect((await close.boundingBox()).x).toBeGreaterThanOrEqual(title.x + title.width);
  }
  await expect(history.locator('.trade-history-entry')).toHaveCount(1);
  await history.locator('summary').click();
  await expect(history.locator('.trade-history-details')).toContainText('Received €7.00');
  await expect(history.locator('.trade-history-details')).toContainText('Given €5.00');
  await expect(history.locator('.trade-history-details')).toContainText('Incoming Mage');
  await expect(history.locator('.trade-history-details')).toContainText('Outgoing Adept');
  await expect(history.locator('.trade-history-entry time')).toHaveAttribute('datetime', /Z$/);
  await expect(history.locator('[data-tq], [data-tdel], [data-tradeadd]')).toHaveCount(0);
  const header = await history.locator('.app-titlebar').boundingBox(),
    nav = await history.locator('.app-navigation').boundingBox();
  await history.locator('.trade-history-body').evaluate((el) => {
    const filler = document.createElement('div');
    filler.style.cssText = 'height:1400px;flex:none';
    el.append(filler);
    el.scrollTop = 400;
  });
  expect(await history.locator('.app-titlebar').boundingBox()).toEqual(header);
  expect(await history.locator('.app-navigation').boundingBox()).toEqual(nav);
  await history.locator('.trade-history-body').evaluate((el) => {
    el.scrollTop = 0;
  });
  await mkdir('var/previews', { recursive: true });
  await page.screenshot({ path: `var/previews/trade-history-${info.project.name}.png` });
  await page.locator('#tradeHistoryBack').click();
  await expect(history).toHaveCount(0);
  await expect(page.locator('#tradeHistory')).toBeFocused();
  await page.evaluate(() => {
    state.trade.a = [{ ...state.trade.history[0].a[0], eur: 999 }];
    saveTrade();
    render();
  });
  await page.locator('#tradeClear').click();
  await page.locator('#iacOk').click();
  expect(await page.evaluate(() => state.trade.history.length)).toBe(1);
  await page.reload();
  await page.evaluate(() => switchPage('trade'));
  await page.locator('#tradeHistory').click();
  await page.locator('.trade-history-entry summary').click();
  await expect(page.locator('.trade-history-entry')).toContainText('Riley');
  await expect(page.locator('.trade-history-details')).toContainText('Received €7.00');
  expect(errors).toEqual([]);
});

test('the trader pencil renames directly and holding a trade selects it for removal', async ({
  page,
}, info) => {
  await page.evaluate(() => {
    const trade = loadTrade();
    trade.partnerName = 'Draft trader';
    trade.history = [
      { ...captureTradeHistory({ ...trade, partnerName: 'Riley "Ace"' }), id: 'first' },
      {
        ...captureTradeHistory({ ...trade, partnerName: 'Morgan' }),
        id: 'second',
        at: Date.now() - 1000,
      },
      {
        ...captureTradeHistory({ ...trade, partnerName: 'Casey' }),
        id: 'third',
        at: Date.now() - 2000,
      },
    ];
    saveTrade();
  });
  await page.locator('#tradeHistory').click();
  const overlay = page.locator('#tradeHistoryOverlay');
  await expect(overlay).toHaveCSS('animation-name',info.project.name==='desktop'?'trade-dialog-enter':'trade-history-enter');
  const row = overlay.locator('[data-trade-id="first"]');
  const summary = row.locator('summary');
  const remove = overlay.locator('#tradeHistoryRemove');
  const pencil = row.getByRole('button', { name: 'Rename trader', exact: true });
  await expect(remove).toBeHidden();
  await pencil.click();
  await expect(page.locator('#iapInput')).toHaveValue('Riley "Ace"');
  await page.locator('#iapInput').fill('Riley Chen');
  await page.locator('#iapOk').click();
  await expect(summary).toContainText('Riley Chen');
  await expect(row).not.toHaveAttribute('open', '');
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem(LS_PREFIX + 'trade')).history[0].partnerName,
    ),
  ).toBe('Riley Chen');

  await summary.click();
  await expect(row.locator('.trade-history-details')).toContainText('Received €7.00');
  const [headerColor, detailColor] = await row.evaluate((entry) => {
    const canvas = new OffscreenCanvas(1, 1);
    const ctx = canvas.getContext('2d');
    return [entry, entry.querySelector('.trade-history-details')].map((surface) => {
      ctx.fillStyle = getComputedStyle(surface).backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].reduce((a, b) => a + b);
    });
  });
  expect(detailColor).toBeLessThan(headerColor);
  await summary.click();

  await summary.focus();
  await page.keyboard.press('Shift+Space');
  await expect(remove).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(remove).toBeHidden();

  const touch = info.project.name === 'mobile' ? await page.context().newCDPSession(page) : null;
  const bounds = await summary.boundingBox();
  const x = bounds.x + 30;
  const y = bounds.y + bounds.height / 2;
  if (touch) {
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y }],
    });
    await expect(remove).toBeVisible();
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(remove).toBeVisible();
    await page.mouse.up();
  }
  await expect(row).not.toHaveAttribute('open', '');
  await expect(row).toHaveClass(/selected/);
  await expect(page.locator('#tileMenuPop')).toHaveCount(0);
  await expect(remove).toHaveAccessibleName('Remove 1 selected trade');
  const removeBounds = await remove.boundingBox();
  const navBounds = info.project.name === 'desktop' ? {y:await overlay.locator('.overlay-inner').evaluate(el=>el.getBoundingClientRect().bottom)} : await overlay.locator('.app-navigation').boundingBox();
  expect(removeBounds.y + removeBounds.height).toBeLessThan(navBounds.y);
  await overlay.locator('[data-trade-id="third"] summary').click();
  await expect(remove).toHaveAccessibleName('Remove 2 selected trades');
  await remove.click();
  await expect(page.locator('#iacMessage')).toContainText('Delete 2 saved trades?');
  await page.locator('#iacCancel').click();
  await expect(row).toBeVisible();
  await expect(remove).toHaveAccessibleName('Remove 2 selected trades');
  await remove.click();
  await page.locator('#iacOk').click();
  await expect(row).toHaveCount(0);
  await expect(overlay.locator('[data-trade-id="third"]')).toHaveCount(0);
  await expect(overlay.locator('[data-trade-id="second"]')).toContainText('Morgan');
  await expect(remove).toBeHidden();

  await page.reload();
  await page.evaluate(() => switchPage('trade'));
  await expect(page.locator('#tradePartnerName')).toHaveText('Draft trader');
  await expect(page.locator('.trade-row')).toHaveCount(2);
  await page.locator('#tradeHistory').click();
  await expect(overlay.locator('.trade-history-entry')).toHaveCount(1);
  await expect(overlay.locator('.trade-history-entry')).toContainText('Morgan');
  await overlay.locator('summary').focus();
  await page.keyboard.press('Shift+Space');
  await remove.click();
  await page.locator('#iacOk').click();
  await expect(overlay.locator('.trade-history-empty')).toContainText('No previous trades');
  await expect(overlay.locator('#tradeHistoryBack')).toBeFocused();
  await touch?.detach();
});

test('history and the compact trade toolbar remain readable in every color scheme', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.addStyleTag({
    content: '*, *::before, *::after { transition: none !important; animation: none !important; }',
  });
  await page.evaluate(() => {
    state.trade.partnerName = 'A trader with a long name '.repeat(4).slice(0, 99);
    state.trade.history = [captureTradeHistory(state.trade)];
    saveTrade();
    render();
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await expect
    .poll(() => page.locator('.trade-toolbar').evaluate((el) => el.scrollWidth <= el.clientWidth))
    .toBe(true);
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
        ({ theme, guild }) => {
          state.theme = theme;
          state.guild = guild;
          applyTheme();
        },
        { theme, guild },
      );
      const toolbar = await auditContrast(page, '.trade-toolbar');
      expect(
        toolbar.filter((sample) => sample.ratio < sample.minimum),
        `${guild} ${theme} toolbar`,
      ).toEqual([]);
      await page.locator('#tradeHistory').click();
      await page.locator('.trade-history-entry summary').click();
      const history = await auditContrast(page, '.trade-history-body');
      expect(
        history.filter((sample) => sample.ratio < sample.minimum),
        `${guild} ${theme} history`,
      ).toEqual([]);
      await page.locator('#tradeHistoryBack').click();
      await expect(page.locator('#tradeHistoryOverlay')).toHaveCount(0);
    }
});

test('Change printing preserves quantity and reserves only available collection copies',async({page})=>{
  await page.route('**/api/trade-prices',route=>route.fulfill({json:{quotes:[{eur:7.25,date:'2026-12-22'}]}}));
  await page.evaluate(()=>{
    const row=state.trade.b[0];
    row.source={binder:null,condition:'NM'};
    row.qty=2;
    state.collection.items[0].qty=2;
    state.collection.items.push({...state.collection.items[0],cn:'3',foil:true},
      {...state.collection.items[0],cn:'4',qty:1});
    renderTradeView();
  });
  await page.locator('[data-tprev="b:0"]').click();
  await expect(page.locator('.trade-print-review')).toContainText('Nonfoil');
  await page.locator('#ciOfferPrint').click();
  await expect(page.locator('#tileMenuPop button')).toHaveCount(1);
  await page.locator('#tileMenuPop button').click();
  await expect.poll(()=>page.evaluate(()=>state.trade.b[0].eur)).toBe(7.25);
  expect(await page.evaluate(()=>[state.trade.b[0].cn,state.trade.b[0].qty,state.trade.b[0].foil,state.collection.items[1].qty])).toEqual(['3',2,true,2]);
  await page.locator('[data-tprint="a:0"]').click();
  await expect(page.locator('#printOverlay')).toBeVisible();
});

test('Playgroup invitation opens a shared trade from the partner prompt and preserves the personal draft', async ({page},info)=>{
  const requests=[];
  await page.route('**/api/playgroup',route=>{
    const body=route.request().postDataJSON();
    if(body.action==='request')requests.push(body.handle);
    const printing='7286819f-6c57-4503-898c-528786ad86ea';
    return route.fulfill({json:{
      me:{handle:'mage-a'},pending:0,notices:[],incoming:[],outgoing:[],trades:[],
      friends:[{name:'Alex',handle:'mage-b',decks:[]}],
      wantLists:[{id:'list',name:'Cube picks'}],
      wants:[{name:'Lotus Petal',qty:2,printing,available:true,listIds:['list']},{name:'Scrying Glass',qty:1,printing,available:false}],
      room:{id:'pair',revision:1,state:'pending',incoming:false,give:[],receive:[]}
    }});
  });
  await page.evaluate(()=>{
    accountSession={user:{id:ACCOUNT_OWNER,verified:true},csrf:'mock'};
    openPlaygroup();
  });
  await page.locator('#pgSheet .pg-toggle').click();
  await page.locator('#pgActions').click();
  if(info.project.name==='mobile'){
    await expect(page.locator('.pg-subtitle')).toHaveText('Alex');
    await expect(page.locator('.pg-actions > strong')).toBeHidden();
    await expect(page.getByText('Only visible to you')).toBeVisible();
    await expect(page.locator('.pg-actions .pg-remove')).toHaveCSS('border-radius','24px');
    await page.screenshot({path:'var/previews/profile-actions-mobile.png',scale:'css'});
  }
  await page.locator('#pgSheet').getByText('View wants',{exact:true}).click();
  const grid=page.locator('.pg-want-grid');
  await expect(grid.locator('.want-tile')).toHaveCount(2);
  await expect(grid.locator('.pg-spare')).toBeVisible();
  const tiles = await grid.locator('.want-tile').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect()));
  expect(tiles[0].top).toBe(tiles[1].top);
  expect(tiles[1].left).toBeGreaterThan(tiles[0].left);
  await expect(grid.locator('.want-tile').first()).toContainText('Lotus Petal');
  await expect(grid.locator('[data-wn]')).toHaveCount(0);
  const search = page.getByPlaceholder('Search Wants…');
  const filter = page.getByRole('combobox',{name:'Want list'});
  await expect(page.locator('.pg-want-search')).toHaveCSS('margin-top','12px');
  if(info.project.name==='mobile'){
    await expect(page.locator('.pg-subtitle')).toHaveText('Alex');
    await expect(page.locator('.pg-wants > strong')).toBeHidden();
    await expect(page.locator('.pg-search-symbol')).toBeVisible();
    expect((await filter.boundingBox()).y).toBeGreaterThan((await search.boundingBox()).y+40);
    await page.screenshot({path:'var/previews/profile-wants-mobile.png',scale:'css'});
  }
  await filter.selectOption('list');
  await expect(grid.locator('.want-tile:visible')).toHaveCount(1);
  await search.fill('glass');
  await expect(grid.locator('.want-tile:visible')).toHaveCount(0);
  await filter.selectOption('');
  await expect(grid.locator('.want-tile:visible')).toHaveCount(1);
  await expect(grid.locator('.pg-spare')).toBeHidden();
  if(info.project.name==='mobile'){
    await page.locator('.pg-search-clear').click();
    await expect(grid.locator('.want-tile:visible')).toHaveCount(2);
  }
  if(await page.locator('#pgClose').isVisible())await page.locator('#pgClose').click();
  else {
    await page.locator('.pg-profile-back').click();
    await page.getByRole('button',{name:'Back to Playgroup'}).click();
    await page.locator('.pg-person').waitFor();
    await page.locator('.pg-profile-back').click();
  }
  await page.locator('#tradePartnerName').click();
  await page.getByText('Invite a friend',{exact:true}).click();
  await page.getByText('Alex · Invite').click();
  await expect(page.locator('#pgSheet')).toContainText('Waiting for your friend to accept');
  expect(requests).toEqual(['mage-b']);
  await page.locator('#pgClose').click();
  await expect(page.locator('#tradePartnerName')).toHaveText('Other person');
  expect(await page.evaluate(()=>state.trade.b.length)).toBe(1);
});

test('Playgroup friend banner, activity, shared decks and hold shortcuts',async({page},info)=>{
  let seen=Date.now();
  const actions=[];
  const id='0000419b-0bba-4488-8f7a-6194544ce91e';
  const commander='7286819f-6c57-4503-898c-528786ad86ea';
  await page.route('https://cards.scryfall.io/**',route=>route.fulfill({path:'icon-512.png'}));
  await page.route('**/api/playgroup',route=>{
    const {op,action}=route.request().postDataJSON();
    actions.push(action||op);
    return route.fulfill({json:{
      me:{handle:'mage-a'},pending:0,notices:[],incoming:[],outgoing:[],trades:[],wants:[],
      binders:[{id:'binder:1',name:'Blue'},{id:'binder:2',name:'Gold'}],
      binderCards:[{name:'Sol Ring',printing:id,qty:2,listIds:['binder:1']},
        {name:'Arcane Signet',printing:commander,qty:1,listIds:['binder:2']}],
      presence:{'mage-b':seen},
      friends:[{name:'Alex',handle:'mage-b',joined:new Date(2025,0,9,12).getTime(),seen,decks:[
        {id:'deck:1',name:'Steel Lantern',format:'modern',edited:4,coverId:id},
        {id:'deck:2',name:'The Harbor',format:'commander',bracket:3,edited:3,coverId:id,commanderId:commander},
      ]}],
      room:{id:'pair',revision:1,state:'pending',incoming:false,give:[],receive:[]}
    }});
  });
  await page.evaluate(()=>{
    accountSession={user:{id:ACCOUNT_OWNER,verified:true},csrf:'mock'};
    openPlaygroup();
  });
  await page.evaluate(id=>state.decksIndex=[{cards:[{id,name:'My artwork',image_uris:{art_crop:'https://cards.scryfall.io/'+id+'.jpg'}}]}],id);
  await page.locator('.pg-self').filter({hasText:'My Profile'}).click();
  await page.locator('#pgActions').click();
  await expect(page.locator('.pg-actions')).not.toContainText(/Request trade|Remove friend/);
  await page.getByText('Change banner art',{exact:true}).click();
  await page.locator('#tileCoverPicker .cover-opt').first().click();
  await expect(page.locator('.pg-banner > img')).toHaveAttribute('src',new RegExp(id));
  await page.locator('#pgActions').click();
  await page.getByText('Change banner art',{exact:true}).click();
  await page.locator('#tileCoverAutomatic').click();
  await expect(page.locator('.pg-profile')).toBeVisible();
  expect(actions).toContain('profile-art');
  await page.locator('#pgActions').click();
  await page.getByText('Change avatar',{exact:true}).click();
  await page.locator('#tileCoverPicker .cover-opt').first().click();
  await expect(page.locator('.pg-profile')).toBeVisible();
  expect(actions).toContain('profile-avatar');
  await page.locator('#pgActions').click();
  await page.getByText('View binders',{exact:true}).click();
  await expect(page.locator('.pg-wants .binder-tile')).toHaveCount(3);
  await page.locator('.pg-wants .binder-tile').filter({hasText:'Blue'}).click();
  await expect(page.locator('.pg-want-grid button:visible')).toHaveText(/Sol Ring/);
  await expect(page.locator('.pg-want-grid [data-wantbell], .pg-want-grid [data-wn]')).toHaveCount(0);
  await page.getByRole('button',{name:/Back to binders/}).click();
  await page.getByRole('button',{name:/Back to profile/}).click();
  await page.getByRole('button',{name:'Back to Playgroup'}).click();
  const row=page.locator('.pg-person');
  await row.click();
  const profile=page.locator('.pg-profile');
  await expect(profile.locator('.pg-banner > img')).toHaveAttribute('src',new RegExp(commander));
  await expect(profile.locator('dd').first()).toHaveText('09 January 2025');
  await expect(profile.locator('dd').last()).toHaveText('Steel Lantern');
  await expect(profile.locator('.pg-presence.online')).toBeVisible();
  await expect(profile.locator('.pg-seen')).toHaveText('just now');
  const heading=await page.locator('#pgSheet .transfer-heading').boundingBox();
  const banner=await profile.locator('.pg-banner').boundingBox();
  expect(Math.abs(banner.y-heading.y)).toBeLessThan(2);
  expect(Math.abs(banner.width-heading.width)).toBeLessThan(2);
  await expect(profile.locator('.deck-tile')).toHaveCount(2);
  await expect(profile.locator('.tile-bracket')).toHaveText('B3');
  await expect(profile.locator('.deck-grid')).toBeVisible();
  const bounds = await profile.evaluate(el=>[...el.children].map(c=>c.getBoundingClientRect()));
  expect(bounds[1].top).toBeGreaterThanOrEqual(bounds[0].bottom);
  await expect(profile.getByRole('button',{name:'Remove friend'})).toHaveCount(0);
  expect(await profile.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  await mkdir('var/previews',{recursive:true});
  await page.locator('#pgSheet .transfer-dialog').screenshot({path:'var/previews/friend-'+info.project.name+'.png',animations:'disabled'});
  seen=Date.now()-4*86400000;
  await page.evaluate(()=>refreshPlaygroup());
  await expect(profile.locator('.pg-presence')).toHaveAttribute('aria-label','Offline');
  await expect(profile.locator('.pg-seen')).toHaveText('4 days ago');
  await profile.locator('.pg-toggle').click();
  await expect(profile.locator('.deck-grid')).toBeHidden();
  await page.getByRole('button',{name:'Back to Playgroup'}).click();
  async function choose(label){
    await row.scrollIntoViewIfNeeded();
    if(info.project.name==='desktop')await row.click({button:'right'});
    else {
      const touch=await page.context().newCDPSession(page);
      const b=await row.boundingBox();
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:b.x+b.width/2,y:b.y+b.height/2}]});
      await expect(page.locator('#tileMenuPop')).toBeVisible();
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await touch.detach();
    }
    await page.locator('#tileMenuPop').getByText(label).click();
  }
  await choose('Add nickname');
  await page.locator('#iapInput').fill('Nickname');
  await page.locator('#iapOk').click();
  await expect.poll(()=>actions.includes('friend-nickname')).toBeTruthy();
  await expect(page.locator('#inAppPrompt')).toHaveCount(0);
  await choose('View Wants');
  await expect(page.locator('.pg-wants > strong')).toHaveText('Wants');
  await expect(page.locator('.pg-wants > strong + small')).toHaveText('Alex');
  await expect(page.locator('.pg-wants')).toContainText('No cards wanted');
  await page.getByRole('button',{name:/Back to Playgroup/}).click();
  await choose('Remove friend');
  await page.locator('#iacCancel').click();
  expect(actions).not.toContain('remove');
  await choose('Request trade');
  await expect(page.locator('#pgSheet')).toContainText('Waiting for your friend to accept');
  expect(actions.filter(a=>a==='request')).toHaveLength(1);
});

test('Trade history opens read-only details and returns to the expanded trade',async({page})=>{
  await page.evaluate(()=>{
    state.trade.history=[captureTradeHistory(state.trade)];
    saveTrade();
  });
  await page.locator('#tradeHistory').click();
  await page.locator('.trade-history-entry summary').click();
  await page.locator('.trade-history-row').first().click();
  await expect(page.locator('#ciImg')).toBeVisible();
  await expect(page.locator('#ciImg')).toHaveAttribute('alt','Incoming Mage');
  await expect(page.locator('#ciAdd,#ciPrint,#ciMove,#ciTrade')).toHaveCount(0);
  await expect.poll(()=>page.locator('#ciImg').evaluate(el=>{
    const r=el.getBoundingClientRect();
    return !!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('#cardSheetOverlay');
  })).toBe(true);
  await page.evaluate(()=>closeTopOverlay());
  await expect(page.locator('.trade-history-row').first()).toBeVisible();
});

test('missing quotes preserve saved prices and an unpriced trade has no balance verdict',async({page})=>{
  await page.route('**/api/trade-prices',route=>route.fulfill({json:{quotes:[{eur:null},{eur:null}]}}));
  await page.evaluate(async()=>{
    state.trade.a[0].pt=state.trade.b[0].pt=0;
    state.trade.b[0].eur=null;
    await refreshTradePrices();
  });
  expect(await page.evaluate(()=>state.trade.a[0].eur)).toBe(3.5);
  await expect(page.locator('.trade-verdict')).toHaveText('Price missing');
});

test('six independent trade tabs keep offers across reload with confirmation below the cards',async({page})=>{
  await renamePartner(page,'Alex');
  for(const name of ['Bea','Chris','Drew','Emma','Felix']){
    await page.getByRole('button',{name:'New trade'}).click();
    await page.locator('#iapInput').fill(name);
    await page.locator('#iapOk').click();
    await expect(page.locator('#tradePartnerName')).toHaveText(name);
    await expect(page.locator('.trade-row')).toHaveCount(0);
  }
  await expect(page.locator('.trade-tabs button[aria-pressed]')).toHaveCount(6);
  await expect(page.getByRole('button',{name:'New trade'})).toBeVisible();
  await page.reload();
  await page.evaluate(()=>switchPage('trade'));
  const names = page.locator('.trade-tabs button[aria-pressed]');
  await expect(names).toHaveText(['Alex','Bea','Chris','Drew','Emma','Felix']);
  await page.locator('.trade-tabs').getByText('Bea').click();
  await expect(names).toHaveText(['Alex','Bea','Chris','Drew','Emma','Felix']);
  await page.locator('.trade-tabs').getByText('Alex').click();
  await expect(names).toHaveText(['Alex','Bea','Chris','Drew','Emma','Felix']);
  await expect(page.locator('.trade-row')).toHaveCount(2);
  const footer=await page.locator('.trade-toolbar').boundingBox();
  const viewport=await page.locator('main.trade-page .page-content').boundingBox();
  expect(footer.y).toBeGreaterThanOrEqual(viewport.y+viewport.height-1);
  await page.locator('#tradeClear').click();
  await page.locator('#iacOk').click();
  await expect(page.locator('.trade-tabs button[aria-pressed]')).toHaveCount(5);
  await expect(page.locator('.trade-tabs').getByText('Alex')).toHaveCount(0);
});

test('a shared offer opens inside the trade tabs and preserves the personal draft',async({page})=>{
  const bar=page.locator('.trade-toolbar-shell');
  const personal=await bar.boundingBox();
  await expect(page.locator('.trade-page')).not.toContainText('Estimated prices');
  await page.evaluate(()=>{
    accountSession={user:{id:ACCOUNT_OWNER,verified:true},csrf:'mock'};
    const other={name:'Taylor Test',handle:'friend',id:'room',state:'active'};
    groupStatus={pending:0,notices:[],me:{handle:'me'},trades:[other]};
    groupCall=async op=>op==='trade'?{room:{...other,give:[{name:'Bolt',qty:2,eur:4}],receive:[{name:'Sol Ring',qty:1,eur:3}],revision:1}}:groupStatus;
    paintTradeTabs();
  });
  const tabs=page.locator('.trade-tabs');
  await tabs.getByText('Taylor').click();
  await expect(page.locator('.trade-page .pg-row').first()).toContainText('Sol Ring');
  await expect(page.locator('.trade-step').first()).toHaveCSS('height','36px');
  await expect(page.locator('.trade-room-actions .primary-btn')).toHaveCSS('height','40px');
  await expect(page.locator('.trade-toolbar-shell')).toContainText('Confirm trade');
  await expect(page.locator('.trade-user')).toHaveText('Taylor Test');
  await expect(page.locator('.trade-page')).not.toContainText('Waiting for your friend to confirm');
  await expect(bar.locator('.trade-verdict')).toHaveText('Get €5.00');
  const shared=await bar.boundingBox();
  expect(shared.height).toBeCloseTo(personal.height,0);
  const balance=await bar.locator('.trade-verdict').boundingBox();
  expect(balance.x+balance.width/2).toBeCloseTo(shared.x+shared.width/2,0);
  await expect(tabs.locator('[data-trade-id]')).toHaveText('Taylor');
  await page.locator('.trade-page .pg-row').first().click();
  await expect(page.locator('.trade-print-review')).toContainText('Nonfoil');
  await expect(page.locator('#ciOfferPrint')).toHaveCount(0);
  await page.evaluate(()=>closeTopOverlay());
  await tabs.getByText('My trade').click();
  await expect(page.locator('.trade-row')).toHaveCount(2);
});

test('Playgroup keeps deep replies aligned and folds the whole conversation below its head',async({page})=>{
  const comments=[{id:1,hasReplies:true},{id:2,replyTo:1,hasReplies:true,branches:[false]},
    {id:3,replyTo:2,branches:[false,false]},{id:5,replyTo:3,branches:[false,false,false]},
    {id:6,replyTo:5,branches:[false,false,false,false]},{id:4}].map(c=>({...c,name:'Sam',message:'Thread '+c.id,posted:Date.now()}));
  await page.route('**/api/playgroup',route=>route.fulfill({json:{comments,pending:0,notices:[]}}));
  await page.evaluate(()=>{
    accountSession={user:{id:ACCOUNT_OWNER,verified:true},csrf:'mock'};
    const container=document.createElement('div');
    container.style.cssText='position:fixed;inset:10%;z-index:99999;background:black;overflow:auto';
    document.body.append(container);
    wireGroupComments(container,{handle:'a',deck:'deck:1'});
  });
  const post=id=>page.locator('.pg-chat [data-comment="'+id+'"]');
  await expect(page.locator('.pg-chat .pg-fold')).toHaveCount(1);
  const fold=post(1).locator('.pg-fold');
  await expect(fold).toContainText('See less replies (4)');
  const body=await post(1).locator('p').boundingBox();
  expect((await fold.boundingBox()).y).toBeGreaterThanOrEqual(body.y+body.height);
  const reply=await post(1).locator('.pg-reply-action').boundingBox();
  const toggle=await fold.boundingBox();
  expect(toggle.x+toggle.width).toBeLessThanOrEqual(reply.x);
  expect(Math.abs(toggle.y+toggle.height/2-reply.y-reply.height/2)).toBeLessThan(1);
  expect(toggle.x-body.x).toBeLessThan(80);
  await expect(post(6).locator('small')).toHaveText('↳ @Sam');
  const first=await post(2).locator('p').boundingBox();
  const deep=await post(6).locator('p').boundingBox();
  expect(deep.x).toEqual(first.x);
  expect(deep.width).toEqual(first.width);
  await fold.click();
  for(const id of [2,3,5,6])await expect(post(id)).toBeHidden();
  await expect(post(4)).toBeVisible();
  await expect(fold).toContainText('See more replies (4)');
  await fold.click();
  for(const id of [2,3,5,6])await expect(post(id)).toBeVisible();
});

test('Playgroup searches exact peer IDs and opens a restricted friend profile', async({page})=>{
  const player={handle:'0123456789abcdef@deckhand',name:'Peer player',remote:true};
  const requestId='98406a14-2461-4ad0-88c3-fcd52933cee2';
  let connected=false, seen=0;
  await page.route('**/api/playgroup',route=>{
    const data=route.request().postDataJSON();
    if(data.federation!=='friends-v1')return route.abort();
    if(data.op==='request' && data.handle===player.handle)connected=true;
    if(data.op==='profile' && data.requestId!==requestId)return route.abort();
    return route.fulfill({json:{me:{handle:'mage-0123456789ab',name:'Me'},pending:0,notices:[],incoming:[],outgoing:[],trades:[],
      presence:{[player.handle]:seen},activities:{[player.handle]:'Trading cards'},
      matches:[player],friends:connected?[{...player,requestId,decks:[]}]:[],profile:{...player,joined:1700000000000}}});
  });
  await page.evaluate(()=>{
    accountSession={user:{id:ACCOUNT_OWNER,verified:true},csrf:'mock'};
    openPlaygroup();
  });
  const pg=page.locator('#pgSheet');
  await pg.getByPlaceholder('User id or username').fill(player.handle);
  await pg.getByRole('button',{name:'Find',exact:true}).click();
  await pg.locator('.pg-results').getByText('Add',{exact:true}).click();
  await pg.locator('.pg-person').filter({hasText:player.name}).click();
  await expect(pg.locator('.transfer-heading h2')).toHaveText('Profile');
  await expect(pg.locator('.pg-banner')).toContainText('Joined');
  await expect(pg.locator('.pg-banner')).not.toContainText(player.handle);
  await expect(pg.locator('.pg-banner')).not.toContainText('User ID');
  await expect(pg.locator('.pg-banner')).toContainText('Not shared');
  await expect(pg.locator('.pg-presence')).toBeHidden();
  seen=Date.now();
  await page.evaluate(()=>refreshPlaygroup());
  await expect(pg.locator('.pg-banner .pg-presence.online')).toBeVisible();
  await expect(pg.locator('.pg-banner')).toContainText('Trading cards');
  seen-=3600000;
  await page.evaluate(()=>refreshPlaygroup());
  await expect(pg.locator('.pg-banner')).toContainText('Last online');
  await expect(pg.locator('.pg-banner')).not.toContainText('Trading cards');
  await pg.locator('#pgActions').click();
  await expect(pg).toContainText('Add nickname');
  await expect(pg).toContainText('Remove friend');
  await expect(pg).not.toContainText('Request trade');
  await expect(pg).not.toContainText('View wants');
  await pg.getByRole('button',{name:/Back to profile/i}).filter({visible:true}).first().click();
  await pg.getByRole('button',{name:/Back to Playgroup|Close/}).filter({visible:true}).first().click();
  await expect(pg.locator('.pg-person')).toContainText(player.name);
});

test('Playgroup lets a friend introduce players from the other Deckhand app',async({page})=>{
  const friend={handle:'mage-222222222222',name:'Alex',decks:[],friendCount:3};
  const peer={handle:'0123456789abcdef@deckhand',name:'Taylor',remote:true};
  const pending={handle:'abcdef0123456789@deckhand',name:'Chris',remote:true,requestId:'my-request'};
  const calls=[];
  await page.route('**/api/playgroup',route=>{
    const data=route.request().postDataJSON();
    if(['accept','request'].includes(data.op))calls.push(data);
    return route.fulfill({json:{me:{handle:'mage-0123456789ab',name:'Me'},pending:0,notices:[],incoming:[],outgoing:[],trades:[],
      friends:[friend,...(data.op==='accept'?[pending]:[])],
      connections:[{name:'Me',handle:'mage-0123456789ab',status:'self'},
        {...peer,status:'available'},{...pending,status:'incoming'}]}});
  });
  await page.evaluate(()=>{
    accountSession={user:{id:ACCOUNT_OWNER,verified:true},csrf:'mock'};
    openPlaygroup();
  });
  const pg=page.locator('#pgSheet');
  await pg.locator('.pg-person').click();
  await pg.locator('#pgActions').click();
  await pg.getByText('3 friends').click();
  const list=pg.locator('.pg-connections');
  await expect(list).toContainText(peer.name);
  await expect(list).not.toContainText('@deckhand');
  await list.getByRole('button',{name:'Add friend'}).click();
  await expect(list).toContainText('Request sent');
  await list.getByRole('button',{name:'Accept'}).click();
  await expect(list.getByText('Friends',{exact:true})).toBeVisible();
  expect(calls).toEqual([
    {op:'request',handle:peer.handle,federation:'friends-v1'},
    {op:'accept',handle:pending.handle,requestId:pending.requestId,federation:'friends-v1'},
  ]);
});

test('Notifications bell shows unread history once and open trades use friend rows',async({page},info)=>{
  await page.evaluate(()=>{
    accountSession={user:{id:ACCOUNT_OWNER,verified:true},csrf:'mock'};
    let seen=false;
    const friend={name:'Taylor',handle:'friend',decks:[]};
    groupCall=async op=>{
      if(op==='seen-notifications'){seen=true;return {}}
      if(op==='notifications')return {notifications:[
        {sequence:2,kind:'deck-like',body:'Taylor liked your deck Test',unseen:!seen,stamp:Date.now()},
        {sequence:1,kind:'friends',body:'Taylor sent you a friend request',unseen:false,stamp:Date.now()-400000},
      ]};
      return {me:{name:'Pat',handle:'me'},friends:[friend],notices:[],incoming:[],outgoing:[],pending:0,unseen:seen?0:1,
        trades:[{...friend,id:'room',state:'active',giveCount:2,receiveCount:1,differenceCents:-205}]};
    };
    openPlaygroup();
  });
  const panel=page.locator('#pgSheet');
  await expect(panel.locator('.pg-trade')).toContainText('Give 2 · Receive 1 · Difference −€2.05');
  await expect(panel.locator('.pg-friends-title')).toHaveText(['Open trades · 1','Friends · 1']);
  await expect(panel.locator('#pgBell .pg-badge')).toHaveText('1');
  for(const action of ['.pg-profile-back','#pgBell','#pgAdd'])
    await expect(panel.locator(action)).toHaveCSS('color','rgb(255, 255, 255)');
  await panel.locator('.transfer-dialog').screenshot({path:'var/previews/playgroup-'+info.project.name+'.png',animations:'disabled'});
  await panel.locator('#pgBell').click();
  await expect(panel.locator('.pg-notification.unseen')).toHaveCount(1);
  await expect(panel.locator('.pg-notification')).toHaveCount(2);
  await panel.getByRole('button',{name:/Back to Playgroup/}).click();
  await expect(panel.locator('#pgBell .pg-badge')).toBeEmpty();
  await panel.locator('#pgBell').click();
  await expect(panel.locator('.pg-notification')).toHaveCount(2);
  await expect(panel.locator('.pg-notification.unseen')).toHaveCount(0);
});
