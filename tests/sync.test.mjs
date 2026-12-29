import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStorage } from '../server/storage.mjs';
import { handle, idOf } from '../server/services/sync.mjs';
import records from '../shared/sync-records.cjs';

test('collection trends merge by scope and day, persist in account SQLite across restarts, and stay private', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'deckhand-trends-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'app.sqlite');
  let storage = openStorage(path);
  const owner = storage.accounts.create('owner@example.test', 'fixture-hash', 1);
  const other = storage.accounts.create('other@example.test', 'fixture-hash', 1);
  let ctx = { sync: storage.sync, accountScope: owner.sync_space };
  const source = {
    '__col:all': [
      ['2026-11-20', 10],
      ['2026-11-21', 20, 4],
    ],
    '__col:blue': [['2026-11-21', 5, 1]],
  };
  const projected = records.syncProjectStorage('collectionTrends', JSON.stringify(source));
  const changes = Object.fromEntries(
    Object.entries(projected).map(([key, v]) => [key, { t: 10, v }]),
  );
  assert.equal((await handle({ op: 'sync', changes }, ctx)).status, 200);
  const latest = records.collectionTrendRecordKey('__col:all', '2026-11-21');
  const next = records.collectionTrendRecordKey('__col:all', '2026-11-22');
  await handle({ op: 'sync', changes: { [next]: { t: 11, v: '["2026-11-22",0,0]' } } }, ctx);
  await handle({ op: 'sync', changes: { [latest]: { t: 12, v: '["2026-11-21",25,5]' } } }, ctx);
  const rejected = await handle(
    { op: 'sync', changes: { [latest]: { t: 9, v: '["2026-11-21",1,1]' } } },
    ctx,
  );
  assert.equal(JSON.parse(rejected.json.current[latest].v)[2], 5);
  storage.close();
  storage = openStorage(path);
  t.after(() => storage.close());
  ctx = { sync: storage.sync, accountScope: owner.sync_space };
  const saved = (await handle({ op: 'sync', since: 0 }, ctx)).json.changes;
  const values = Object.fromEntries(Object.entries(saved).map(([key, record]) => [key, record.v]));
  assert.deepEqual(JSON.parse(records.syncRestoreStorage('collectionTrends', values)), {
    '__col:all': [
      ['2026-11-20', 10],
      ['2026-11-21', 25, 5],
      ['2026-11-22', 0, 0],
    ],
    '__col:blue': [['2026-11-21', 5, 1]],
  });
  assert.deepEqual(
    Object.keys(
      (await handle({ op: 'sync' }, { sync: storage.sync, accountScope: other.sync_space })).json
        .changes,
    ),
    [],
  );
  const db = new DatabaseSync(path, { readOnly: true });
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM sync_records WHERE code_hash = ? AND record_key LIKE 'collection-trend:%'",
      )
      .get(owner.sync_space).n,
    4,
  );
  db.close();
});

test('collection trend records validate dates, scope, value and owned-copy counts before accepting a changeset', () => {
  const key = records.collectionTrendRecordKey('__col:all', '2026-11-24');
  assert.equal(records.syncRecordValid(key, '["2026-11-24",0,0]'), true);
  assert.equal(records.syncRecordValid(key, '["2026-11-24",2]'), true);
  for (const point of [
    null,
    {},
    ['2026-11-23', 1, 1],
    ['2026-11-24', -1, 1],
    ['2026-11-24', '2', 1],
    ['2026-11-24', 1, -1],
    ['2026-11-24', 1, 1.5],
    ['2026-11-24', 1, null],
    ['2026-11-24', 1, 2, 3],
  ])
    assert.equal(records.syncRecordValid(key, JSON.stringify(point)), false);
  for (const invalid of [
    'collection-trend:2026-02-30:__col%3Aall',
    'collection-trend:2026-11-24:%GG',
    'collection-trend:2026-11-24:price-cache',
    'collection-trend:2026-11-24:__proto__',
  ])
    assert.equal(records.syncRecordAllowed(invalid), false);
});

test('scanner preferences project, validate and persist as independent numeric/boolean settings', async (t) => {
  const storage = openStorage(':memory:');
  t.after(() => storage.close());
  const ctx = { sync: storage.sync };
  const code = (await handle({ op: 'create' }, ctx)).json.code;
  const raw = {
    theme: 'dark',
    scannerIgnoreSession: true,
    scannerNameCooldown: true,
    scannerIdThreshold: 0.72,
    scannerCornerThreshold: 0.08,
    scannerIntervalMs: 950,
    scannerShowFramerate: true,
  };
  const projected = records.syncProjectStorage('settings:app', JSON.stringify(raw));
  assert.equal(projected['setting:scannerDebounceMs'], undefined);
  assert.equal(projected['setting:scannerIgnoreSession'], 'true');
  const changes = Object.fromEntries(
    Object.entries(projected).map(([key, v]) => [key, { t: 1, v }]),
  );
  assert.equal((await handle({ op: 'sync', code, changes }, ctx)).status, 200);
  const saved = (await handle({ op: 'sync', code, since: 0 }, ctx)).json.changes;
  const values = Object.fromEntries(Object.entries(saved).map(([key, value]) => [key, value.v]));
  assert.deepEqual(JSON.parse(records.syncRestoreStorage('settings:app', values)), raw);
  for (const value of ['2500', -1, 60001, 2.5, null])
    assert.equal(
      records.syncRecordValid('setting:scannerDebounceMs', JSON.stringify(value)),
      false,
    );
  for (const value of ['true', 1, {}, null])
    assert.equal(
      records.syncRecordValid('setting:scannerIgnoreSession', JSON.stringify(value)),
      false,
    );
  assert.equal(records.syncRecordValid('setting:scannerIgnoreSession', 'false'), true);
  assert.equal(records.syncRecordValid('setting:scannerNameCooldown', '1'), false);
  assert.equal(records.syncRecordValid('setting:scannerDebounceMs', '0'), true);
  for (const key of ['scannerIdThreshold', 'scannerCornerThreshold']) {
    for (const value of ['0.5', -0.1, 1.01, null, true])
      assert.equal(records.syncRecordValid('setting:' + key, JSON.stringify(value)), false);
    for (const value of [0, 0.6, 1])
      assert.equal(records.syncRecordValid('setting:' + key, JSON.stringify(value)), true);
  }
  for (const value of ['650', 99, 10001, 650.1, null])
    assert.equal(
      records.syncRecordValid('setting:scannerIntervalMs', JSON.stringify(value)),
      false,
    );
  assert.equal(records.syncRecordValid('setting:scannerIntervalMs', '100'), true);
  assert.equal(records.syncRecordValid('setting:scannerIntervalMs', '10000'), true);
  assert.equal(records.syncRecordValid('setting:scannerShowFramerate', 'true'), true);
  assert.equal(records.syncRecordValid('setting:scannerShowFramerate', 'false'), true);
  assert.equal(records.syncRecordValid('setting:scannerShowFramerate', '1'), false);
});

test('obsolete scanner debounce does not reject old-client batches or return in current preferences', async (t) => {
  const storage = openStorage(':memory:');
  t.after(() => storage.close());
  const ctx = { sync: storage.sync };
  const code = (await handle({ op: 'create' }, ctx)).json.code;
  const reply = await handle(
    {
      op: 'sync',
      code,
      changes: {
        'setting:scannerDebounceMs': { t: 1, v: '60000' },
        'setting:scannerIgnoreSession': { t: 1, v: 'true' },
        'setting:theme': { t: 1, v: '"dark"' },
      },
    },
    ctx,
  );
  assert.equal(reply.status, 200);
  const saved = (await handle({ op: 'sync', code, since: 0 }, ctx)).json.changes;
  const values = Object.fromEntries(Object.entries(saved).map(([key, record]) => [key, record.v]));
  assert.deepEqual(JSON.parse(records.syncRestoreStorage('settings:app', values)), {
    scannerIgnoreSession: true,
    theme: 'dark',
  });
  const projected = records.syncProjectStorage(
    'settings:app',
    JSON.stringify({
      scannerDebounceMs: 60000,
      scannerIgnoreSession: true,
    }),
  );
  assert.equal(projected['setting:scannerDebounceMs'], undefined);
  assert.equal(projected['setting:scannerIgnoreSession'], 'true');
});

test('sync codes isolate SQLite data across restarts without storing credentials or the code', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'deckhand-sync-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'sync.sqlite');
  let storage = openStorage(path);
  let ctx = { sync: storage.sync };
  const first = await handle({ op: 'create', username: 'ignored', password: 'ignored' }, ctx);
  const second = await handle({ op: 'create' }, ctx);
  assert.equal(first.status, 201);
  const code = first.json.code;
  assert.match(code, /^(?:[A-Z2-9]{4}-){5}[A-Z2-9]{4}$/);
  const deck = JSON.stringify({ id: 'persisted', name: 'Persisted deck', cards: [] });
  assert.equal(
    (await handle({ op: 'sync', code, changes: { 'deck:persisted': { t: 1, v: deck } } }, ctx))
      .status,
    200,
  );
  storage.close();
  storage = openStorage(path);
  t.after(() => storage.close());
  ctx = { sync: storage.sync };
  const restored = await handle(
    { op: 'sync', code: code.toLowerCase().replaceAll('-', ' '), since: 0 },
    ctx,
  );
  assert.equal(restored.json.changes['deck:persisted'].v, deck);
  assert.deepEqual(
    Object.keys((await handle({ op: 'sync', code: second.json.code }, ctx)).json.changes),
    [],
  );
  assert.equal(
    (await handle({ op: 'probe', code: 'ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ' }, ctx)).status,
    404,
  );
  const db = new DatabaseSync(path, { readOnly: true });
  const links = db.prepare('SELECT * FROM sync_links').all();
  assert.equal(links.length, 2);
  assert.equal(links[0].code_hash.length, 64);
  const content =
    JSON.stringify(links) + JSON.stringify(db.prepare('SELECT * FROM sync_records').all());
  assert.ok(!content.includes(code));
  assert.ok(
    !content.includes('username') && !content.includes('password') && !content.includes('ignored'),
  );
  db.close();
});

test('legacy SQLite sync documents migrate without changing the existing code', async (t) => {
  const storage = openStorage(':memory:');
  t.after(() => storage.close());
  const code = 'LEGACY12345678901234';
  const collection = {
    items: [{ name: 'Island', set: 'tst', qty: 3, cond: 'NM' }],
    binders: [{ id: 'b1', name: 'Binder' }],
    wantsManual: [],
    wantsExclude: [],
  };
  const game = { id: 'game-1', t: 50, d: { players: [{ name: 'Player', life: 20 }] } };
  await storage.store('deckhand-sync').setJSON(idOf(code), {
    rev: 8,
    keys: {
      collection: { t: 10, r: 2, v: JSON.stringify(collection) },
      'settings:app': {
        t: 11,
        r: 3,
        v: JSON.stringify({ theme: 'light', guild: 'dimir', startupPage: 'life' }),
      },
      lifeSaves: { t: 12, r: 4, v: JSON.stringify([game]) },
      'deck:deleted': { t: 15, r: 8, del: 1 },
      username: { t: 16, r: 8, v: 'not an account' },
    },
  });
  const ctx = { sync: storage.sync, legacy: storage.store('deckhand-sync') };
  const result = await handle({ op: 'sync', code }, ctx);
  assert.equal(result.status, 200);
  assert.equal(result.json.rev, 8);
  assert.equal(JSON.parse(result.json.changes[records.syncItemKey(collection.items[0])].v).qty, 3);
  assert.equal(result.json.changes['saved-game:game-1'].v, JSON.stringify(game));
  assert.equal(result.json.changes['setting:guild'].v, '"dimir"');
  assert.deepEqual(result.json.changes['deck:deleted'], { t: 15, del: 1 });
  assert.equal(Object.hasOwn(result.json.changes, 'username'), false);
});

test('collection records preserve independent cards, binders, wants, and printing identities', () => {
  const collection = {
    items: [
      { name: 'A "card"', qty: 2, cond: 'NM', foil: false, binder: 'b1' },
      { name: 'A "card"', qty: 1, cond: 'NM', foil: true },
    ],
    binders: [{ id: 'b1', name: 'Trades' }],
    wantsManual: [{ name: 'Want' }],
    wantsExclude: ['Excluded & card'],
  };
  const projected = records.syncProjectStorage('collection', JSON.stringify(collection));
  assert.equal(Object.keys(projected).length, 5);
  for (const [key, value] of Object.entries(projected))
    assert.equal(records.syncRecordValid(key, value), true, key);
  assert.deepEqual(JSON.parse(records.syncRestoreStorage('collection', projected)), collection);
  projected[records.syncItemKey({ name: 'Independent card' })] = JSON.stringify({
    name: 'Independent card',
    qty: 1,
  });
  assert.equal(JSON.parse(records.syncRestoreStorage('collection', projected)).items.length, 3);
});

test('library cover choices survive sync for decks, folders, binders and automatic folders', async (t) => {
  const storage = openStorage(':memory:');
  t.after(() => storage.close());
  const ctx = { sync: storage.sync };
  const code = (await handle({ op: 'create' }, ctx)).json.code;
  const coverArt = {
    key: 'printing',
    name: 'Cover card',
    image: 'https://cards.scryfall.io/art_crop/front/a/b/card.jpg',
  };
  const sources = {
    folders: [{ id: 'folder', name: 'Projects', coverArt }],
    collection: {
      items: [],
      binders: [{ id: 'binder', name: 'Trades', coverArt }],
      wantsManual: [],
      wantsExclude: [],
    },
    tileCovers: { 'collection:__all__': coverArt, 'deck:__fmt__:commander': coverArt },
    deckSort: { sort: 'price', sortDir: 'desc' },
  };
  const projected = {};
  for (const [source, value] of Object.entries(sources))
    Object.assign(projected, records.syncProjectStorage(source, JSON.stringify(value)));
  projected['deck:deck'] = JSON.stringify({ id: 'deck', cards: [], coverArt });
  const changes = Object.fromEntries(
    Object.entries(projected).map(([key, v]) => [key, { t: 1, v }]),
  );
  assert.equal((await handle({ op: 'sync', code, changes }, ctx)).status, 200);
  const saved = (await handle({ op: 'sync', code, since: 0 }, ctx)).json.changes;
  const values = Object.fromEntries(Object.entries(saved).map(([key, record]) => [key, record.v]));
  for (const [source, value] of Object.entries(sources))
    assert.deepEqual(JSON.parse(records.syncRestoreStorage(source, values)), value);
  assert.deepEqual(JSON.parse(values['deck:deck']).coverArt, coverArt);
});

test('SQLite sync validates whole changesets before writing and returns winners for rejected old edits', async (t) => {
  const storage = openStorage(':memory:');
  t.after(() => storage.close());
  const ctx = { sync: storage.sync },
    code = (await handle({ op: 'create' }, ctx)).json.code;
  await handle({ op: 'sync', code, changes: { 'setting:theme': { t: 20, v: '"dark"' } } }, ctx);
  const conflict = await handle(
    { op: 'sync', code, since: 1, changes: { 'setting:theme': { t: 20, v: '"light"' } } },
    ctx,
  );
  assert.equal(conflict.json.current['setting:theme'].v, '"dark"');
  assert.equal(conflict.json.rev, 1);
  for (const changes of [
    { username: { t: 21, v: 'user' } },
    { password: { t: 21, v: 'secret' } },
    { 'setting:theme': { t: 21, v: 'not-json' } },
    { 'deck:a': { t: 21, v: JSON.stringify({ id: 'b', cards: [] }) } },
    { 'setting:guild': { t: 21, v: '"simic"' }, 'arbitrary-key': { t: 21, v: 'bad' } },
  ])
    assert.equal((await handle({ op: 'sync', code, changes }, ctx)).status, 400);
  assert.equal((await handle({ op: 'probe', code }, ctx)).json.rev, 1);
});

test('saved-game projection merges devices and shows the ten newest games', () => {
  const all = Object.create(null);
  for (let i = 0; i < 12; i++)
    all['saved-game:' + i] = JSON.stringify({ id: String(i), t: i, d: { players: [] } });
  const games = JSON.parse(records.syncRestoreStorage('lifeSaves', all));
  assert.equal(games.length, 10);
  assert.equal(games[0].id, '11');
  assert.equal(games.at(-1).id, '2');
  assert.equal(records.syncRecordAllowed('syncState'), false);
  assert.equal(records.syncRecordAllowed('prices'), false);
  assert.equal(records.syncRecordAllowed('packages'), false);
  assert.equal(records.syncRecordAllowed('lifeBright'), false);
});

test('Collection sync round-trips named wants and validates memberships', () => {
  const source = {items:[],binders:[],wantLists:[{id:'a',name:'Cube',createdAt:123}],
    wantsManual:[{name:'Sol Ring',qty:1,listIds:['a']},{name:'Bolt',qty:1}],wantsExclude:[]};
  const all=records.syncProjectStorage('collection',JSON.stringify(source));
  for (const [k,v] of Object.entries(all)) {
    assert.equal(records.syncRecordValid(k,v),true);
    assert.equal(records.syncRecordSource(k),'collection');
  }
  assert.deepEqual(JSON.parse(records.syncRestoreStorage('collection',all)),source);
  assert.equal(records.syncRecordValid('want-list:b',all['want-list:a']),false);
  assert.equal(records.syncRecordValid('want:Bolt',JSON.stringify({name:'Bolt',listIds:'a'})),false);
});
