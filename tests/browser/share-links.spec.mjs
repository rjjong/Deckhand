import { test, expect, link, prepare } from './helpers/accounts.mjs';

const origin = 'https://deckhand.stefvandervelden.workers.dev';
const local = 'mage-a0123456789b';
const remote = 'abcdef0123456789@deckhand';
const code = 'sAb_C-0123456789DefGhIJ';
const peerLink = page => page.getByRole('link', {name:'Open in Deckhand'});

for (const id of [local,remote]) {
  test('invitation finds ' + id + ' after login and with an existing session', async ({page,accountServer}) => {
    await prepare(page);
    const calls = [];
    await page.route('**/api/playgroup', async route => {
      const body = route.request().postDataJSON();
      if (body.op === 'search') {
        calls.push(body.query);
        return route.fulfill({json:{matches:[{handle:id, name:'Invited player', remote:id===remote}]}});
      }
      if (['request','accept'].includes(body.op)) {
        calls.push(body.op);
        return route.abort();
      }
      if (body.op === 'list' && id === remote) {
        const response = await route.fetch();
        const json = await response.json();
        json.friends = [{handle:'mage-ffffffffffff',name:'Existing friend',decks:[]}];
        return route.fulfill({response,json});
      }
      return route.fallback();
    });
    const checkLink = async () => {
      if (id === remote) return expect(peerLink(page)).toHaveCount(0);
      await expect(peerLink(page)).toBeVisible();
      await expect(peerLink(page)).toHaveAttribute('href',origin+'/d/'+local);
      await expect(peerLink(page)).toHaveAttribute('rel','noopener noreferrer');
    };
    const url = accountServer.base+'/share?invite='+encodeURIComponent(id);
    await page.goto(url);
    await expect(page.locator('#accountEmail')).toBeVisible();
    await checkLink();
    expect(calls).toEqual([]);
    expect(await page.evaluate(()=>sessionStorage.getItem('pendingPlaygroupInvite'))).toBe(id);
    // Sign in after navigating away, so the pending invitation is the only source.
    await page.goto(accountServer.base);
    await expect(page.locator('#accountEmail')).toBeVisible();
    await link(page);
    for (let attempt=1; attempt<=2; attempt++) {
      if (attempt === 2) await page.goto(url);
      await expect(page.locator('#pgSheet form input')).toHaveValue(id);
      await expect(page.locator('.pg-results').getByRole('button',{name:'Add',exact:true})).toBeVisible();
      await checkLink();
      expect(calls).toEqual(Array(attempt).fill(id));
      expect(await page.evaluate(()=>sessionStorage.getItem('pendingPlaygroupInvite'))).toBeNull();
      expect(new URL(page.url()).searchParams.has('invite')).toBe(false);
    }
  });
}

test('published code is preserved for visitors and members, inline decks stay local', async ({page,accountServer,context}) => {
  await prepare(page);
  const hits=[];
  const payload = {n:'Linked deck',f:'modern',c:[]};
  const outgoing=[];
  await context.route(origin+'/**',route=>{
    outgoing.push(route.request().url());
    return route.fulfill({body:'Offline peer fixture',contentType:'text/plain'});
  });
  await page.route('**/api/deck-share/*',route=>{
    hits.push(new URL(route.request().url()).pathname);
    return route.fulfill({json:{payload}});
  });
  for (const signed of [false,true]) {
    if (signed) await link(page);
    await page.goto(accountServer.base+'/share?deck='+code+'&utm_source=test');
    await expect(page.locator('#sharedDeck')).toContainText('Linked deck');
    await expect(peerLink(page)).toBeVisible();
    await expect(peerLink(page)).toHaveAttribute('href',origin+'/?ds='+code);
    expect(outgoing).toHaveLength(0);
    expect(hits.pop()).toBe('/api/deck-share/'+code.slice(1));
    if (signed) {
      const popup = page.waitForEvent('popup');
      await peerLink(page).click();
      const tab = await popup;
      await expect(tab).toHaveURL(origin+'/?ds='+code);
      await tab.close();
      expect(outgoing).toEqual([origin+'/?ds='+code]);
    }
    await page.goto(accountServer.base+'/?deck=r'+Buffer.from(JSON.stringify(payload)).toString('base64url'));
    await expect(page.locator('#sharedDeck')).toContainText('Linked deck');
    await expect(peerLink(page)).toHaveCount(0);
    await page.goto(accountServer.base);
  }
});

test('rejects malformed or ambiguous IDs with and without a session', async ({page,accountServer})=>{
  await prepare(page);
  const unexpected=[];
  page.on('request',req=>{
    if(req.url().includes('/api/deck-share/') ||
      req.url().endsWith('/api/playgroup') && ['search','request','accept'].includes(req.postDataJSON()?.op))
      unexpected.push(req.url());
  });
  for(const signed of [false,true]){
    if(signed)await link(page);
    for(const query of ['invite='+remote+'x','invite='+local+'%0A','invite='+local+'&invite='+remote,
      'invite=zzzzzzzzzzzzzzzz@deckhand','deck='+code+'%2F','deck='+code+'&deck='+code,'deck='+code+'&invite='+local]){
      await page.goto(accountServer.base+'/share?'+query);
      await page.evaluate(async()=>{await initialSettings;await accountRefresh()});
      expect(await page.evaluate(()=>[groupInvite,sessionStorage.getItem('pendingPlaygroupInvite')])).toEqual([null,null]);
      await expect(page.locator('#accountSheet,#pgSheet,#sharedDeck,.peer-share-link')).toHaveCount(0);
    }
  }
  expect(unexpected).toEqual([]);
});

test('shared deck lists open read-only before import for guests and members',async({page,accountServer})=>{
  await prepare(page);
  const list="2 Island\n1 A+B & C\n1 Fire // Ice";
  const send = text=>page.goto(accountServer.base+'/?'+new URLSearchParams({share_text:text}));
  const view=page.locator('#sharedDeck');
  await page.route('**/api/scryfall/cards/collection', route=>{
    const data=route.request().postDataJSON().identifiers.map(({name},i)=>({
      name:name==='Fire'?'Fire // Ice':name, id:'shared-'+i,
      type_line:name==='Island'?'Basic Land — Island':'Legendary Creature',
      image_uris:{normal:'/icon-192.png'},
    }));
    return route.fulfill({json:{data}});
  });
  for(const signed of [false,true]){
    if(signed)await link(page);
    await send("Commander\r\n1 Alpha\r\n1 Beta\r\n\r\nDeck\r\n"+list);
    await expect(view.locator('.shared-deck-status')).toBeEmpty();
    await expect(view.locator('#sharedCommandZone').getByRole('button',{name:'Alpha'})).toBeVisible();
    await expect(view.locator('#sharedCommandZone').getByRole('button',{name:'Beta'})).toBeVisible();
    await expect(view.locator('#sharedDeckGroups').getByRole('button',{name:'A+B & C'})).toBeVisible();
    await expect(view.locator('#sharedDeckGroups').getByRole('button',{name:'Fire // Ice'})).toBeVisible();
    await expect(view).toContainText('6 / 100');
    await expect(page.locator('#pasteDeckText,#sharedCollectionDialog,.peer-share-link')).toHaveCount(0);
    await view.locator('#sharedDeckBack').click();
    await expect(view).toHaveCount(0);
    expect(await page.evaluate(()=>state.decksIndex.length)).toBe(0);
    await send(list);
    await expect(view.locator('.shared-deck-status')).toBeEmpty();
    await expect(view).toContainText('Format unspecified');
    await expect(view.locator('.deck-banner-warning')).toHaveCount(0);
    await view.locator('#sharedDeckActions').click();
    await page.getByRole('dialog',{name:'Shared deck actions'}).getByText('Import deck').click();
    await expect(page.locator('#sharedCollectionAdd')).toBeDisabled();
    await page.locator('#sharedImportFormat').selectOption('modern');
    await expect(page.locator('#sharedCollectionAdd')).toBeEnabled();
    await page.locator('#sharedCollectionDialog .card-transfer-close').click();
    expect(await page.evaluate(()=>state.decksIndex.length)).toBe(0);
    const manual='1 Island\nunknown line';
    await send(manual);
    await expect(page.locator('#pasteDeckText')).toHaveValue(manual);
    await expect(view).toHaveCount(0);
    await page.goto(accountServer.base);
  }
});
