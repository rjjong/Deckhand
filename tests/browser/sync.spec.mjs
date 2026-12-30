import { test, expect, prepare, seed, syncNow, link } from './helpers/accounts.mjs';

test('game participants, optional shared decks and a single winner sync to the deck owner', async ({page},info) => {
  await prepare(page);
  await seed(page, 'Group');
  await link(page);
  let remoteLookups=0;
  await page.route('**/api/playgroup', async route => {
    const {op,handle} = route.request().postDataJSON();
    if (op === 'list') return route.fulfill({ json:{ friends:[
      {handle:'alice',name:'Alice',avatar:'/icon-192.png',decks:[
        {id:'deck:local',name:'Dragons',format:'commander'},
        {id:'deck:cats',name:'Cats',format:'modern'},
      ]},
      {handle:'bob',name:'Bob',decks:[]},
      {handle:'carol@deckhand',name:'Carol',remote:true,requestId:'abc'},
    ] } });
    if (op === 'decks' && handle === 'carol@deckhand') {
      remoteLookups++;
      return route.fulfill({json:{decks:[{id:'deck:remote',name:'Merfolk',format:'commander'}]}});
    }
    return route.fallback();
  });
  await page.evaluate(() => {
    getDeck('sync-Group').format='commander';
    openDeck('sync-Group');
  });
  await page.locator('#dockAddCards').click();
  await page.locator('#deckLogGame').click();
  const log = page.getByRole('dialog',{name:'Log a game'});
  const add=log.getByRole('button',{name:'Add friend'});
  const friends=page.getByRole('dialog',{name:'Add friend'});
  const decks=page.getByRole('dialog',{name:'Shared decks'});
  await add.click();
  await expect(friends.locator('.pg-person small')).toHaveText(['2 shared decks','0 shared decks','1 shared deck']);
  await expect(friends).not.toContainText('carol@deckhand');
  await expect(friends.locator('.pg-initial img')).toHaveAttribute('src','/icon-192.png');
  await page.screenshot({path:`var/previews/game-friends-${info.project.name}.png`});
  await friends.getByText('Alice').click();
  await expect(decks.getByText('Alice')).toBeVisible();
  await page.screenshot({path:`var/previews/game-chooser-${info.project.name}.png`});
  await decks.getByRole('button',{name:/Dragons/}).click();
  await log.getByRole('button',{name:/Alice.*Dragons/}).click();
  await decks.getByText('None of these').click();
  await expect(log.getByText('Dragons')).toHaveCount(0);
  await log.getByRole('button',{name:/Alice.*Optional/}).click();
  await decks.getByRole('button',{name:/Dragons/}).click();
  await add.click();
  await friends.getByText('Bob').click();
  await expect(decks).toContainText('No shared decks yet');
  await decks.getByRole('button',{name:'Enter deck name'}).click();
  await page.getByRole('dialog',{name:'Deck name',exact:true}).getByRole('textbox').fill('Elves');
  await page.screenshot({path:`var/previews/game-deck-name-${info.project.name}.png`});
  await page.getByRole('dialog',{name:'Deck name',exact:true}).getByRole('textbox').press('Enter');
  await add.click();
  await friends.getByText('Carol').click();
  await decks.getByRole('button',{name:/Merfolk/}).click();
  expect(remoteLookups).toBe(1);
  await add.click();
  await friends.getByRole('button',{name:'Enter name'}).click();
  await page.getByRole('textbox',{name:'Player name'}).fill('Robin');
  await page.getByRole('textbox',{name:'Player name'}).press('Enter');
  await expect(log.getByText('Guest')).toBeVisible();
  await expect(log.getByRole('button',{name:/Winner/})).toHaveCount(0);
  await log.getByRole('button',{name:'Lost'}).click();
  await log.getByLabel('Winner · Alice').click();
  await log.getByLabel('Winner · Carol').click();
  await expect(log.getByLabel('Winner · Alice')).toHaveAttribute('aria-pressed','false');
  await expect(log.getByLabel('Winner · Carol')).toHaveAttribute('aria-pressed','true');
  await log.locator('.glog-form').evaluate(el => el.scrollTop=0);
  await page.screenshot({path:`var/previews/game-participants-${info.project.name}.png`});
  await log.getByRole('button',{name:'Log game'}).click();
  await expect(page.locator('#deckWinRate')).toContainText('0%');
  await syncNow(page);
  const saved=await page.evaluate(async () => JSON.parse((await syncCall({op:'sync',since:0})).changes['deck:sync-Group'].v).playLog[0]);
  expect(saved).toMatchObject({res:'L',winner:'carol@deckhand',participants:[
    {handle:'alice',name:'Alice',deckId:'deck:local',deckName:'Dragons'},
    {handle:'bob',name:'Bob',deckId:expect.stringMatching(/^manual:/),deckName:'Elves'},
    {handle:'carol@deckhand',name:'Carol',deckId:'deck:remote',deckName:'Merfolk'},
    {handle:expect.stringMatching(/^guest:/),name:'Robin'},
  ]});
  expect(saved.pod).toBe(5);
  expect(saved.participants[3].deckId).toBeUndefined();
  await page.locator('#deckWinRate').click();
  await expect(page.locator('#glogList')).toContainText('Winner · Carol · Merfolk');
  await expect(page.locator('#glogList .glog-detail')).toContainText('Participant: Bob · Elves');
  await expect(page.locator('#glogList .glog-detail')).toContainText('Winner: Carol · Merfolk');
  await expect(page.locator('#glogList .glog-detail')).not.toContainText('Participant: Carol');
});

test('one-on-one game log clears a removed winner and keeps a friend on a win', async ({page}) => {
  await prepare(page);
  await seed(page, 'Duel');
  await link(page);
  await page.route('**/api/playgroup', route => route.request().postDataJSON().op === 'list'
    ? route.fulfill({ json:{ friends:[
      {handle:'alice',name:'Alice',decks:[]},
      {handle:'bob',name:'Bob',decks:[{id:'deck:fish',name:'Fish',format:'duel'}]},
    ] } }) : route.fallback());
  await page.evaluate(() => {
    getDeck('sync-Duel').format='duel';
    openDeck('sync-Duel');
  });
  await page.locator('#dockAddCards').click();
  await page.locator('#deckLogGame').click();
  const log = page.getByRole('dialog',{name:'Log a game'});
  const add=log.getByRole('button',{name:'Add friend'});
  const friends=page.getByRole('dialog',{name:'Add friend'});
  const decks=page.getByRole('dialog',{name:'Shared decks'});
  await log.getByRole('button',{name:'Lost'}).click();
  await add.click();
  await friends.getByText('Alice').click();
  await decks.getByText('None of these').click();
  await expect(add).toHaveCount(0);
  await log.getByLabel('Winner · Alice').click();
  await log.getByLabel('Remove Alice').click();
  await add.click();
  await friends.getByText('Bob').click();
  await decks.getByRole('button',{name:/Fish/}).click();
  await expect(log.getByLabel('Winner · Bob')).toHaveAttribute('aria-pressed','false');
  await log.getByLabel('Winner · Bob').click();
  await log.getByRole('button',{name:'Won',exact:true}).click();
  await expect(log.getByLabel('Winner · Bob')).toHaveCount(0);
  await log.getByRole('button',{name:'Log game'}).click();
  await expect(page.locator('#deckWinRate')).toContainText('100%');
  const game=await page.evaluate(() => getDeck('sync-Duel').playLog[0]);
  expect(game).toMatchObject({res:'W',pod:2,opp:'Fish',participants:[
    {handle:'bob',name:'Bob',deckId:'deck:fish',deckName:'Fish'},
  ]});
  expect(game.winner).toBeUndefined();
});

test('game log can keep a friend when their server cannot list decks', async ({page}) => {
  await prepare(page);
  await seed(page, 'Unavailable');
  await link(page);
  await page.route('**/api/playgroup', route => {
    const {op}=route.request().postDataJSON();
    if(op==='list')return route.fulfill({json:{friends:[
      {handle:'guest@deckhand',name:'guest@deckhand',remote:true,requestId:'abc'},
    ]}});
    if(op==='decks')return route.fulfill({status:503,json:{}});
    return route.fallback();
  });
  await page.evaluate(() => openDeck('sync-Unavailable'));
  await page.locator('#dockAddCards').click();
  await page.locator('#deckLogGame').click();
  await page.getByRole('button',{name:'Add friend'}).click();
  const friends=page.getByRole('dialog',{name:'Add friend'});
  await expect(friends).toContainText('Shared decks unavailable');
  await expect(friends).not.toContainText('guest@deckhand');
  await friends.getByText('Deckhand player').click();
  const decks=page.getByRole('dialog',{name:'Shared decks'});
  await expect(decks.getByText('Retry')).toBeVisible();
  await decks.getByText('None of these').click();
  await page.getByRole('button',{name:'Log game'}).click();
  await expect(page.locator('#deckWinRate')).toContainText('100%');
  expect(await page.evaluate(()=>getDeck('sync-Unavailable').playLog[0].participants))
    .toEqual([{handle:'guest@deckhand',name:'Deckhand player'}]);
});

test('rapid edits upload together and show syncing until the server confirms', async ({ page }) => {
  await prepare(page);
  await seed(page, 'Rapid');
  await link(page);
  const uploads = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/sync', async (route) => {
    const change = route.request().postDataJSON().changes?.['deck:sync-Rapid'];
    if (change) {
      uploads.push(JSON.parse(change.v).name);
      await gate;
    }
    await route.continue();
  });
  try {
    await page.evaluate(async () => {
      const deck = state.decksIndex[0];
      for (const name of ['First', 'Second', 'Final']) {
        deck.name = name;
        await persistDeck(deck);
      }
    });
    await expect.poll(() => uploads, { timeout: 1200, intervals: [50] }).toEqual(['Final']);
    expect(await page.evaluate(() => syncLastLabel())).toBe('Syncing…');
    expect(await page.evaluate(() => syncHasPending(syncState()))).toBe(true);
  } finally {
    release();
  }
  await expect.poll(() => page.evaluate(() => syncLastLabel())).toContain('Last synced:');
  expect(await page.evaluate(() => syncHasPending(syncState()))).toBe(false);
  expect(uploads).toEqual(['Final']);
});

test('collection price visibility and pending data sync across account devices with true and false values', async ({
  page,
  browser,
}) => {
  await prepare(page);
  await seed(page, 'PricePreference');
  await link(page);
  await page.evaluate(async () => {
    state.hideCollectionFolderPrices = true;
    state.startupPage = 'scan-collection';
    await persistSettings();
  });
  await syncNow(page);
  const other = await browser.newContext();
  try {
    const second = await other.newPage();
    await prepare(second);
    await link(second);
    expect(await second.evaluate(() => state.hideCollectionFolderPrices)).toBe(true);
    expect(await second.evaluate(() => state.startupPage)).toBe('scan-collection');
    expect(await second.evaluate(() => state.decksIndex[0].name)).toBe('PricePreference deck');
    expect(await second.evaluate(() => state.collection.items[0].qty)).toBe(2);
    await second.evaluate(async () => {
      state.hideCollectionFolderPrices = false;
      await persistSettings();
    });
    await syncNow(second);
    await syncNow(page);
    expect(await page.evaluate(() => state.hideCollectionFolderPrices)).toBe(false);
    const saved = await page.evaluate(
      async () => (await syncCall({ op: 'sync', since: 0 })).changes,
    );
    expect(saved['setting:hideCollectionFolderPrices'].v).toBe('false');
    expect(JSON.parse(saved['deck:sync-PricePreference'].v).name).toBe('PricePreference deck');
  } finally {
    await other.close();
  }
});

test('a binder finish edit syncs from Android and a second printing edit from web keeps the deck intact', async ({page}) => {
  await prepare(page);
  await link(page);
  await page.evaluate(async () => {
    const name = 'Bloodghast';
    const deck = {
      id:'vampires', name:'Vampires', format:'modern', cards:[
        {name, set:'ima', collector_number:'82', proxy:false, id:'00000000-0000-4000-8000-000000000001'},
      ],
    };
    state.collection.binders = [{id:'mono', name:'Monocolor'}];
    state.collection.items = [{name, binder:'mono', set:'pdft', cn:'77p', cond:'NM', qty:1}];
    saveCollection();
    state.decksIndex = [deck];
    await persistDeck(deck);
  });
  await syncNow(page);
  const native = async (edit) => page.evaluate(async (edit) => {
    const request = async body => {
      const response = await fetch('/api/library', {
        method:'POST', headers:{'content-type':'application/json','x-csrf-token':accountSession.csrf},
        body:JSON.stringify(body),
      });
      if (!response.ok) throw new Error('library ' + response.status);
      return response.json();
    };
    let data = await request({op:'read', rev:-1});
    if (edit) {
      const card = data.cards.find(c=>c.shelf==='binder:mono');
      data = await request({op:'edit', rev:data.rev, card, target:card.record, delta:0, field:'foil', value:true});
    }
    return data.cards.filter(c=>c.shelf==='all').map(c=>[c.location,c.edition,c.foil,c.qty]).sort();
  },edit);
  expect(await native(true)).toEqual([
    ['binder:mono','pdft #77p',true,1], ['unsorted','ima #82',false,1],
  ]);
  await syncNow(page);
  const count = await page.evaluate(() => {
    const binder = state.collection.items.find(item => item.binder==='mono');
    changeCollectionPrinting(binder, {name:binder.name, set:'zen', collector_number:'83'});
    return collectionLocationCount(collectionCardLocations(binder));
  });
  expect(count).toBe(2);
  await syncNow(page);
  expect(await native(false)).toEqual([
    ['binder:mono','zen #83',false,1], ['unsorted','ima #82',false,1],
  ]);
  expect(await page.evaluate(()=>getDeck('vampires').cards[0])).toMatchObject({set:'ima',collector_number:'82',proxy:false});
});

test('a lost upload reply replays the same change once without overwriting an intervening edit', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Replay');
  await link(page);
  const uploads = [],
    revisions = [],
    reports = [];
  await page.route('**/api/sync-report', (route) => {
    reports.push(route.request().postDataJSON());
    return route.fulfill({ status: 202 });
  });
  await page.route('**/api/sync', async (route) => {
    const request = route.request();
    if (!request.postDataJSON().changes?.['deck:sync-Replay']) return route.continue();
    uploads.push(request.postData());
    // Let SQLite commit the first POST before simulating a gateway failure.
    const response = await route.fetch();
    revisions.push((await response.json()).rev);
    if (uploads.length === 1) {
      await route.fulfill({ status: 502, contentType: 'text/html', body: 'Bad Gateway' });
      return;
    }
    return route.fulfill({ response });
  });
  await page.evaluate(async () => {
    const deck = getDeck('sync-Replay');
    deck.name = 'First edit';
    await persistDeck(deck);
    clearTimeout(_syncTimer);
    window.upload = syncRun('manual');
  });
  await expect.poll(() => uploads.length, { intervals: [20] }).toBe(1);
  await page.evaluate(async () => {
    const deck = getDeck('sync-Replay');
    deck.name = 'Newer edit';
    await persistDeck(deck);
    await window.upload;
  });
  await expect.poll(() => uploads.length).toBe(3);
  await expect
    .poll(() => page.evaluate(() => !_syncBusy && !syncHasPending(syncState())))
    .toBe(true);
  expect(uploads[1]).toBe(uploads[0]);
  expect(revisions).toEqual([revisions[0], revisions[0], revisions[0] + 1]);
  const saved = await page.evaluate(async () => (await syncCall({ op: 'sync', since: 0 })).changes);
  expect(JSON.parse(saved['deck:sync-Replay'].v).name).toBe('Newer edit');
  expect(await page.evaluate(() => syncState().err)).toBeNull();
  expect(reports).toEqual([]);
});

test('unreadable HTTP 200 downloads retry from the original cursor and recover without a report', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Download');
  await link(page);
  const before = await page.evaluate(async () => {
    const deck = getDeck('sync-Download');
    await syncCall({
      op: 'sync',
      changes: {
        'deck:sync-Download': {
          t: Date.now() + 100,
          v: JSON.stringify({ ...deck, name: 'Remote edit' }),
        },
      },
    });
    return syncState().rev;
  });
  const downloads = [],
    reports = [];
  await page.route('**/api/sync-report', (route) => {
    reports.push(route.request().postDataJSON());
    return route.fulfill({ status: 202 });
  });
  await page.route('**/api/sync', (route) => {
    const data = route.request().postDataJSON();
    if (data.op === 'probe') return route.continue();
    downloads.push(data.since);
    if (downloads.length === 1)
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '{"ok":true,"rev":',
      });
    if (downloads.length === 2)
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<html>Unavailable</html>',
      });
    return route.continue();
  });
  await syncNow(page);
  expect(downloads).toEqual([before, before, before]);
  expect(await page.evaluate(() => getDeck('sync-Download').name)).toBe('Remote edit');
  expect(await page.evaluate(() => syncState().rev)).toBe(before + 1);
  expect(reports).toEqual([]);
});

test('incomplete success responses cannot acknowledge an edit and repeated failures still report', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Incomplete');
  await link(page);
  const before = await page.evaluate(() => syncState().rev);
  const reports = [];
  let attempts = 0;
  await page.route('**/api/sync-report', (route) => {
    reports.push(route.request().postDataJSON());
    return route.fulfill({ status: 202 });
  });
  await page.route('**/api/sync', (route) => {
    attempts++;
    return route.fulfill({
      json: { ok: true, protocol: 2, rev: before + 1, info: 'private content' },
    });
  });
  await page.evaluate(async () => {
    const deck = getDeck('sync-Incomplete');
    deck.name = 'Pending edit';
    await persistDeck(deck);
    clearTimeout(_syncTimer);
    await syncRun('manual');
  });
  await expect.poll(() => reports.length).toBe(1);
  expect(attempts).toBe(3);
  expect(reports[0]).toMatchObject({
    stage: 'upload',
    reason: 'sync_response',
    status: 200,
    revision: before,
    pending: 1,
    type: 'SyncProtocolError',
  });
  expect(JSON.stringify(reports)).not.toMatch(/private content|Pending edit|Incomplete/);
  expect(await page.evaluate(() => syncState().rev)).toBe(before);
  expect(await page.evaluate(() => syncHasPending(syncState()))).toBe(true);
  await page.unroute('**/api/sync');
  await syncNow(page);
  expect(await page.evaluate(() => syncHasPending(syncState()))).toBe(false);
});

test('unlinking during a network retry cancels the pending request without a diagnostic', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'CancelRetry');
  await link(page);
  let attempts = 0;
  await page.route('**/api/sync', (route) => {
    attempts++;
    return route.abort('failed');
  });
  await page.evaluate(() => {
    clearTimeout(_syncTimer);
    const wait = syncRetryWait;
    syncRetryWait = (...args) => {
      window.inRetry = true;
      return wait(...args);
    };
    window.runningSync = syncRun('manual');
  });
  await page.waitForFunction(() => window.inRetry);
  const stateAfter = await page.evaluate(async () => {
    syncUnlink();
    await window.runningSync;
    return { linked: syncState(), busy: _syncBusy, reports: syncReportSent.size };
  });
  expect(stateAfter).toEqual({ linked: null, busy: false, reports: 0 });
  expect(attempts).toBe(1);
});

test('a rejected sync explains the server validation error and retries the same pending local data', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'RetryPreference');
  await link(page);
  await expect(page.locator('#accountSheet')).toHaveCount(0);
  await page.evaluate(() => openAccountSheet('profile'));
  let rejected = true;
  const diagnostics = [];
  await page.route('**/api/sync-report', route => {
    diagnostics.push(route.request().postDataJSON());
    return route.fulfill({ status: 202, json: { ok: true } });
  });
  await page.route('**/api/sync', (route) =>
    rejected
      ? route.fulfill({ status: 400, headers: { 'x-deckhand-sync-ref': '00000000-1234-4456-8123-123456789012' },
        json: { ok: false, error: 'change' } })
      : route.continue(),
  );
  await page.evaluate(async () => {
    state.decksIndex[0].name = 'Pending retry deck';
    await persistDeck(state.decksIndex[0]);
    state.collection.items[0].qty = 9;
    saveCollection();
    state.hideCollectionFolderPrices = true;
    await persistSettings();
  });
  await expect(page.locator('#accountSyncIssue')).toContainText(
    'could not accept part of your saved data',
  );
  await expect(page.locator('#syncLastLine')).toContainText('Last synced:');
  expect(await page.evaluate(() => state.decksIndex[0].name)).toBe('Pending retry deck');
  expect(await page.evaluate(() => state.collection.items[0].qty)).toBe(9);
  expect(await page.evaluate(() => syncState().err)).toBe('change');
  await expect.poll(() => diagnostics.length).toBe(1);
  expect(diagnostics[0]).toMatchObject({
    platform:'web', stage:'upload', operation:'sync', reason:'change', status:400,
    ref:'00000000-1234-4456-8123-123456789012',
  });
  expect(diagnostics[0].pending).toBeGreaterThan(0);
  expect(diagnostics[0].trace).toContain('syncCall (');
  expect(JSON.stringify(diagnostics)).not.toMatch(/https?:|@|Pending retry deck|RetryPreference|csrf|cookie/i);
  await page.evaluate(() => syncRun('manual'));
  expect(diagnostics).toHaveLength(1);
  expect(await page.evaluate(() => Object.keys(syncPending()).length)).toBeGreaterThan(0);
  rejected = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#accountSyncIssue')).toBeHidden();
  expect(await page.evaluate(() => syncState().err)).toBeNull();
  const saved = await page.evaluate(async () => (await syncCall({ op: 'sync', since: 0 })).changes);
  expect(saved['setting:hideCollectionFolderPrices'].v).toBe('true');
  expect(JSON.parse(saved['deck:sync-RetryPreference'].v).name).toBe('Pending retry deck');
  expect(Object.values(saved).some((entry) => entry.v?.includes('"qty":9'))).toBe(true);
});

test('offline changes remain pending and are sent to SQLite when the device reconnects', async ({
  page,
  context,
}) => {
  await prepare(page);
  await seed(page, 'Offline');
  await link(page);
  await context.setOffline(true);
  await page.evaluate(async () => {
    const deck = state.decksIndex[0];
    deck.name = 'Edited offline';
    await persistDeck(deck);
    state.collection.items[0].qty = 9;
    saveCollection();
    state.guild = 'boros';
    state.scannerDebounceMs = 2500; // An obsolete value must never be persisted or uploaded.
    state.scannerIgnoreSession = true;
    state.scannerIdThreshold = 0.72;
    state.scannerCornerThreshold = 0.08;
    state.scannerIntervalMs = 950;
    state.scannerShowFramerate = true;
    await persistSettings();
    const games = lifeSavesAll();
    games[0].d.players[0].life = 11;
    localStorage.setItem(LS_PREFIX + 'lifeSaves', JSON.stringify(games));
  });
  expect(await page.evaluate(() => Object.keys(syncPending()).length)).toBeGreaterThan(3);
  expect(await page.evaluate(() => syncRun('manual'))).toBeNull();
  await context.setOffline(false);
  await syncNow(page);
  const stored = await page.evaluate(
    async () => (await syncCall({ op: 'sync', since: 0 })).changes,
  );
  expect(JSON.parse(stored['deck:sync-Offline'].v).name).toBe('Edited offline');
  expect(JSON.parse(stored['saved-game:game-Offline'].v).d.players[0].life).toBe(11);
  expect(stored['setting:guild'].v).toBe('"boros"');
  expect(stored['setting:scannerDebounceMs']).toBeUndefined();
  expect(stored['setting:scannerIgnoreSession'].v).toBe('true');
  expect(stored['setting:scannerIdThreshold'].v).toBe('0.72');
  expect(stored['setting:scannerCornerThreshold'].v).toBe('0.08');
  expect(stored['setting:scannerIntervalMs'].v).toBe('950');
  expect(stored['setting:scannerShowFramerate'].v).toBe('true');
  expect(Object.values(stored).some((record) => record.v?.includes('"qty":9'))).toBe(true);
});

test('collection edits made while saved decks are being read retain their new values', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Snapshot');
  await link(page);
  await page.evaluate(() => {
    const original = deckDbAll;
    window.snapshotReading = false;
    window.releaseSnapshot = null;
    deckDbAll = async () => {
      const saved = await original();
      window.snapshotReading = true;
      await new Promise((resolve) => {
        window.releaseSnapshot = resolve;
      });
      deckDbAll = original;
      return saved;
    };
    clearTimeout(_syncTimer);
    window.snapshotSync = syncRun('manual');
  });
  await expect.poll(() => page.evaluate(() => snapshotReading)).toBe(true);
  await page.evaluate(() => {
    state.collection.items[0].qty = 12;
    saveCollection();
    releaseSnapshot();
  });
  await page.evaluate(() => snapshotSync);
  await syncNow(page);
  expect(await page.evaluate(() => state.collection.items[0].qty)).toBe(12);
  const saved = await page.evaluate(
    async () =>
      (await syncCall({ op: 'sync', since: 0 })).changes[syncItemKey(state.collection.items[0])],
  );
  expect(JSON.parse(saved.v).qty).toBe(12);
});

test('a local edit made during a request stays pending until it is uploaded', async ({ page }) => {
  await prepare(page);
  await seed(page, 'Concurrent');
  await link(page);
  await page.evaluate(async () => {
    const remote = { ...state.decksIndex[0], name: 'Other device edit' };
    await syncCall({
      op: 'sync',
      changes: {
        ['deck:' + remote.id]: { t: Date.now() - 100, v: JSON.stringify(slimDeckForSave(remote)) },
      },
    });
  });
  let release, arrived;
  const wait = new Promise((resolve) => {
    arrived = resolve;
  });
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let held = false;
  await page.route('**/api/sync', async (route) => {
    if (held) return route.continue();
    held = true;
    const response = await route.fetch();
    arrived();
    await gate;
    await route.fulfill({ response });
  });
  await page.evaluate(() => {
    clearTimeout(_syncTimer);
    window.concurrentSync = syncRun('manual');
  });
  await wait;
  await page.evaluate(async () => {
    state.decksIndex[0].name = 'Newer local edit';
    await persistDeck(state.decksIndex[0]);
  });
  release();
  await page.evaluate(() => concurrentSync);
  expect(await page.evaluate(() => state.decksIndex[0].name)).toBe('Newer local edit');
  await syncNow(page);
  const name = await page.evaluate(
    async () =>
      JSON.parse((await syncCall({ op: 'sync', since: 0 })).changes['deck:sync-Concurrent'].v).name,
  );
  expect(name).toBe('Newer local edit');
});

test('aging a game out of the local ten-game list does not delete its server record', async ({
  page,
}) => {
  await prepare(page);
  await page.evaluate(() => {
    localStorage.setItem(
      LS_PREFIX + 'lifeSaves',
      JSON.stringify(
        Array.from({ length: 10 }, (_, i) => ({ id: 'slot-' + i, t: i, d: { players: [] } })),
      ),
    );
  });
  await link(page);
  const evicted = await page.evaluate(() => {
    const games = lifeSavesAll();
    const evicted = games.at(-1).id;
    games.unshift({ id: 'new-slot', t: 100, d: { players: [] } });
    localStorage.setItem(LS_PREFIX + 'lifeSaves', JSON.stringify(games.slice(0, 10)));
    return evicted;
  });
  await syncNow(page);
  const records = await page.evaluate(
    async () => (await syncCall({ op: 'sync', since: 0 })).changes,
  );
  expect(records['saved-game:' + evicted].del).toBeUndefined();
  expect(records['saved-game:new-slot'].del).toBeUndefined();
  expect(Object.keys(records).filter((key) => key.startsWith('saved-game:')).length).toBe(11);
});

test('an edit waiting for the deck autosave timer is preserved when a remote deck arrives', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Autosave');
  await link(page);
  const result = await page.evaluate(async () => {
    const deck = state.decksIndex[0];
    const old = { ...deck, name: 'Older remote copy' };
    deck.name = 'Still being edited';
    scheduleSave(deck);
    clearTimeout(saveTimers[deck.id]);
    await syncApply({
      ['deck:' + deck.id]: { t: Date.now() - 100, v: JSON.stringify(slimDeckForSave(old)) },
    });
    return { name: state.decksIndex[0].name, pending: Object.keys(syncPending()) };
  });
  expect(result.name).toBe('Still being edited');
  expect(result.pending).toContain('deck:sync-Autosave');
  await syncNow(page);
  const remote = await page.evaluate(async () =>
    JSON.parse((await syncCall({ op: 'sync', since: 0 })).changes['deck:sync-Autosave'].v),
  );
  expect(remote.name).toBe('Still being edited');
});

test('unlinking during an in-flight response prevents remote data from being applied', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Cancel');
  await link(page);
  const originalGuild = await page.evaluate(() => state.guild);
  const remote = await page.evaluate(async () =>
    syncCall({ op: 'sync', changes: { 'setting:guild': { t: Date.now() + 50, v: '"simic"' } } }),
  );
  expect(remote.ok).toBe(true);
  let release, arrived;
  const wait = new Promise((resolve) => {
    arrived = resolve;
  });
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/api/sync', async (route) => {
    const response = await route.fetch();
    arrived();
    await gate;
    try {
      await route.fulfill({ response });
    } catch {}
  });
  await page.evaluate(() => {
    clearTimeout(_syncTimer);
    window.cancelledSync = syncRun('manual');
  });
  await wait;
  await page.evaluate(() => syncUnlink());
  release();
  await page.evaluate(() => window.cancelledSync);
  expect(await page.evaluate(() => syncState())).toBeNull();
  expect(await page.evaluate(() => state.guild)).toBe(originalGuild);
  expect(await page.evaluate(() => state.decksIndex[0].name)).toBe('Cancel deck');
});

test('a deck saved during an IndexedDB read is captured with its new value and timestamp', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Reading');
  const result = await page.evaluate(async () => {
    const read = deckDbAll;
    let release,
      arrived,
      reads = 0;
    const ready = new Promise((resolve) => {
      arrived = resolve;
    });
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    deckDbAll = async () => {
      const values = await read();
      if (++reads === 1) {
        arrived();
        await gate;
      }
      return values;
    };
    try {
      const reading = syncReadSnapshot();
      await ready;
      state.decksIndex[0].name = 'Saved during the read';
      await persistDeck(state.decksIndex[0]);
      release();
      const captured = await reading;
      return {
        reads,
        name: JSON.parse(captured.values['deck:sync-Reading']).name,
        sameTimestamp: captured.meta['deck:sync-Reading'].t === syncMeta()['deck:sync-Reading'].t,
      };
    } finally {
      deckDbAll = read;
      release();
    }
  });
  expect(result).toEqual({ reads: 2, name: 'Saved during the read', sameTimestamp: true });
});

test('a deck edit made during a remote database write remains local and pending', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Writing');
  await link(page);
  const result = await page.evaluate(async () => {
    const write = deckDbPutMany;
    let release,
      arrived,
      writes = 0;
    const ready = new Promise((resolve) => {
      arrived = resolve;
    });
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    deckDbPutMany = async (values) => {
      const result = await write(values);
      if (++writes === 1) {
        arrived();
        await gate;
      }
      return result;
    };
    try {
      const deck = state.decksIndex[0];
      const applying = syncApply({
        ['deck:' + deck.id]: {
          t: Date.now() - 100,
          v: JSON.stringify(slimDeckForSave({ ...deck, name: 'Remote copy' })),
        },
      });
      await ready;
      deck.name = 'Edited during the write';
      scheduleSave(deck);
      clearTimeout(saveTimers[deck.id]);
      release();
      await applying;
      clearTimeout(_syncTimer);
      return { name: state.decksIndex[0].name, pending: Object.keys(syncPending()) };
    } finally {
      deckDbPutMany = write;
      release();
    }
  });
  expect(result.name).toBe('Edited during the write');
  expect(result.pending).toContain('deck:sync-Writing');
  await syncNow(page);
  const remote = await page.evaluate(async () =>
    JSON.parse((await syncCall({ op: 'sync', since: 0 })).changes['deck:sync-Writing'].v),
  );
  expect(remote.name).toBe('Edited during the write');
});

test('upgrading an existing link preserves an offline deck deletion', async ({ page }) => {
  await prepare(page);
  await seed(page, 'Legacy');
  await link(page);
  await page.evaluate(async () => {
    state.decksIndex = [];
    await deleteDeckStorage('sync-Legacy');
    delete state._syncSt.protocol;
    syncSaveState();
  });
  await syncNow(page);
  const result = await page.evaluate(async () => ({
    decks: state.decksIndex.map((deck) => deck.id),
    remote: (await syncCall({ op: 'sync', since: 0 })).changes['deck:sync-Legacy'],
    protocol: syncState().protocol,
    deletionSnapshots: (await dvList('sync-Legacy')).filter((version) => version.why === 'deleted'),
  }));
  expect(result.decks).toEqual([]);
  expect(result.remote.del).toBe(1);
  expect(result.protocol).toBe(2);
  expect(result.deletionSnapshots).toEqual([]);
});

test('deck ownership waits for collection sync pages and restores automatically missing proxies when inventory arrives', async ({
  page,
}) => {
  await prepare(page);
  await seed(page, 'Ownership');
  await link(page);
  const result = await page.evaluate(async () => {
    clearTimeout(_syncTimer);
    const card = {
      id: 'sync-owned-card',
      name: 'Sync Owned Adept',
      set: 'tst',
      collector_number: '1',
      type_line: 'Creature',
      colors: [],
      color_identity: [],
    };
    const deck = {
      id: 'sync-owned',
      name: 'Synced ownership',
      format: 'modern',
      cards: [card],
      maybeboard: [],
    };
    const t = Date.now() + 1000;
    const inventory = {
      binders: [],
      items: [{ name: card.name, set: 'tst', cn: '1', qty: 1, cond: 'NM' }],
      wantsManual: [],
      wantsExclude: [],
    };
    const records = Object.fromEntries(
      Object.entries(syncProjectStorage('collection', JSON.stringify(inventory))).map(
        ([key, v]) => [key, { t, v }],
      ),
    );
    _syncBusy = true;
    await syncApply({ ['deck:' + deck.id]: { t, v: JSON.stringify(deck) } });
    const betweenPages = getDeck(deck.id).cards[0].proxy;
    await syncApply(records);
    _syncBusy = false;
    reconcilePlayingOwnership();
    const afterSync = getDeck(deck.id).cards[0].proxy;
    state.collection.items = state.collection.items.filter((item) => item.name !== card.name);
    saveCollection();
    const missing = getDeck(deck.id).cards[0].proxy;
    _syncBusy = true;
    await syncApply(
      Object.fromEntries(
        Object.entries(records).map(([key, change]) => [key, { ...change, t: t + 1000 }]),
      ),
    );
    _syncBusy = false;
    reconcilePlayingOwnership();
    return {
      betweenPages,
      afterSync,
      missing,
      recovered: getDeck(deck.id).cards[0].proxy,
      owned: playingOwnedCounts().get(playingNameKey(card.name)),
    };
  });
  expect(result).toEqual({
    betweenPages: undefined,
    afterSync: false,
    missing: true,
    recovered: false,
    owned: 1,
  });
});

test('cloud saving recovers space from replaceable price cache when applying a download',async({page})=>{
  await prepare(page);
  await seed(page,'Room');
  await link(page);
  const result=await page.evaluate(async()=>{
    clearTimeout(_syncTimer);
    const cache=LS_PREFIX+'prices';
    const spare='test-fill';
    localStorage.setItem(cache,JSON.stringify({price:'x'.repeat(160000)}));
    let low=0, high=6000000;
    while(high-low>512){
      const size=Math.floor((high+low)/2);
      try { localStorage.setItem(spare,'x'.repeat(size)); low=size; }
      catch(e){if(e.name!=='QuotaExceededError')throw e; high=size;}
    }
    const change={t:Date.now(),v:JSON.stringify({name:'New card',qty:1,details:'a'.repeat(12000)})};
    const key=syncItemKey(JSON.parse(change.v));
    await syncCall({op:'sync',since:syncState().rev,changes:{[key]:change}});
    const applied=await syncRun();
    const error=syncState().err;
    localStorage.removeItem(spare);
    return {applied,error,items:state.collection.items.map(c=>c.name).sort(),decks:state.decksIndex.map(d=>d.name)};
  });
  expect(result.error).toBeNull();
  expect(result.applied).toBeGreaterThan(0);
  expect(result.items).toEqual(['New card','Room card']);
  expect(result.decks).toEqual(['Room deck']);
});

test('oversized collections survive sync, reload, offline edits and backup without leaking across accounts',async({page,context})=>{
  await prepare(page);
  await seed(page,'Spill');
  await link(page);
  await page.evaluate(async()=>{
    clearTimeout(_syncTimer);
    const changes={};
    for(let i=0;i<32;i++){
      const bytes=crypto.getRandomValues(new Uint8Array(36000));
      const card={name:'Spill '+i,set:'set',cn:String(i),qty:1,details:btoa(String.fromCharCode(...bytes))};
      changes[syncItemKey(card)]={t:Date.now(),v:JSON.stringify(card)};
    }
    await syncCall({op:'sync',since:syncState().rev,changes});
  });
  await syncNow(page);
  const check=()=>page.evaluate(()=>({
    idb:!!collectionPointer(),cards:state.collection.items.length,
    backup:JSON.parse(backupPayload().ls['admiral_app:collection']).items.length,
    pending:Object.keys(syncPending()).length,err:syncState().err,
  }));
  expect(await check()).toEqual({idb:true,cards:33,backup:33,pending:0,err:null});
  await page.reload();
  await page.waitForFunction(()=>state.homeLoaded);
  expect(await check()).toEqual({idb:true,cards:33,backup:33,pending:0,err:null});
  await context.setOffline(true);
  await page.evaluate(async()=>{
    const card=state.collection.items.find(i=>i.name==='Spill 1');
    card.qty=7;
    saveCollection();
    card.qty=8;
    saveCollection();
    await flushCollection();
  });
  await context.setOffline(false);
  await syncNow(page);
  expect(await page.evaluate(async()=>{
    const saved=await syncCall({op:'sync',since:0});
    const card=state.collection.items.find(i=>i.name==='Spill 1');
    return JSON.parse(saved.changes[syncItemKey(card)].v).qty;
  })).toBe(8);
  await page.evaluate(()=>openAccountSheet());
  await page.locator('#accountLogout').click();
  await page.waitForFunction(()=>!ACCOUNT_OWNER && state.homeLoaded);
  expect(await page.evaluate(()=>state.collection.items.length)).toBe(1);
  await link(page);
  expect(await page.evaluate(()=>state.collection.items.find(i=>i.name==='Spill 1').qty)).toBe(8);
});

test('an edit during a collection download wins and the remaining changes retry',async({page})=>{
  await prepare(page);
  await seed(page,'Concurrent');
  await link(page);
  await page.evaluate(async()=>{
    clearTimeout(_syncTimer);
    const card={name:'Download',qty:1};
    await syncCall({op:'sync',since:syncState().rev,changes:{[syncItemKey(card)]:{t:Date.now(),v:JSON.stringify(card)}}});
    const original=commitCollection;
    commitCollection=async(value,options)=>{
      commitCollection=original;
      state.collection.items[0].qty=12;
      saveCollection();
      options.validate();
      return original(value,options);
    };
    await syncRun();
  });
  await syncNow(page);
  const items=await page.evaluate(()=>state.collection.items.map(i=>[i.name,i.qty]).sort());
  expect(items).toEqual([['Concurrent card',12],['Download',1]]);
});

test('a failed IndexedDB collection commit keeps the previous data and revision for retry',async({page})=>{
  await prepare(page);
  await seed(page,'Durable');
  await link(page);
  const reports=[];
  await page.route('**/api/sync-report',route=>{
    reports.push(route.request().postDataJSON());
    return route.fulfill({status:reports.length===1 ? 503 : 202,json:{}});
  });
  const prior=await page.evaluate(async()=>{
    clearTimeout(_syncTimer);
    const rev=syncState().rev;
    const card={name:'Download',qty:1};
    await syncCall({op:'sync',since:rev,changes:{[syncItemKey(card)]:{t:Date.now(),v:JSON.stringify(card)}}});
    const original=nativeStorageGet.call(localStorage,collectionKey);
    const marker=collectionMarker+crypto.randomUUID();
    await collectionTransaction('readwrite',s=>s.put(unpackWorkspaceJSON(original),collectionKey+marker));
    nativeStorageSet.call(localStorage,collectionKey,marker);
    await hydrateCollection();
    const transaction=collectionTransaction;
    collectionTransaction=async()=>{throw new DOMException('Full','QuotaExceededError');};
    await syncRun();
    collectionTransaction=transaction;
    return {
      unchanged:rev===syncState().rev && marker===collectionPointer(), issue:syncIssueLabel(),
      local:JSON.parse(localStorage.getItem(collectionKey)).items.length
    };
  });
  expect(prior.unchanged).toBe(true);
  expect(prior.issue).toContain('out of space');
  expect(prior.local).toBe(1);
  await expect.poll(()=>reports.length).toBe(1);
  expect(reports[0]).toMatchObject({stage:'apply',reason:'local_quota',type:'QuotaExceededError'});
  expect(reports[0].trace).toContain('syncApply');
  await expect.poll(()=>page.evaluate(()=>syncReportRetryAt>0)).toBe(true);
  expect(await page.evaluate(()=>Object.keys(backupPayload().ls).some(k=>k.endsWith('syncDiagnostics')))).toBe(false);
  await page.evaluate(()=>{syncReportRetryAt=0;syncReportQueue=undefined;});
  await syncNow(page);
  await expect.poll(()=>reports.length).toBe(2);
  expect(reports[1]).toEqual(reports[0]);
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem(LS_PREFIX+'syncDiagnostics'))).toBeNull();
  expect(await page.evaluate(()=>state.collection.items.length)).toBe(2);
});
