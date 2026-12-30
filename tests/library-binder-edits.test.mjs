import assert from 'node:assert/strict';
import test from 'node:test';
import { libraryRequest } from '../server/services/library.mjs';
import { openStorage } from '../server/storage.mjs';
import records from '../shared/sync-records.cjs';

const name = 'Bloodghast';
const binder = { id: 'mono', name: 'Monocolor' };
const shelf = 'binder:' + binder.id;
function printing(set, collector_number, id) {
  return { name, id, set, collector_number, finishes: ['nonfoil', 'foil'],
    image_uris: { normal: 'https://cards.scryfall.io/normal/front/0/0/' + id + '.jpg' } };
}
const promo = printing('pdft', '77p', '00000000-0000-4000-8000-000000000001');
const masters = printing('ima', '82', '00000000-0000-4000-8000-000000000002');
const zendikar = printing('zen', '83', '00000000-0000-4000-8000-000000000003');
const item = { name, binder: binder.id, set: promo.set, cn: promo.collector_number,
  img: promo.image_uris.normal, foil: false, cond: 'LP', qty: 1 };
const deck = { id: 'a', name: 'Vampires', cards: [{ ...masters, proxy: false, _foilPick: true }] };

async function fixture(t, { stock = [item], decks = [deck], binders = [binder] } = {}) {
  const db = openStorage(':memory:');
  t.after(() => db.close());
  const hash = 'test';
  db.sync.create(hash);
  db.sync.library(hash, 0, () => new Map([
    ...binders.map(b => ['binder:' + b.id, b]),
    ...decks.map(d => ['deck:' + d.id, d]),
    ...stock.map(row => [records.syncItemKey(row), row]),
  ]));
  const catalog = { request: async () => ({ status: 200, json: { data: [promo, masters, zendikar] } }) };
  const request = data => libraryRequest(db.sync, hash, data, catalog);
  const snapshot = await request({ op: 'read', rev: -1 });
  const card = snapshot.cards.find(c => c.shelf === shelf) || snapshot.cards.find(c => c.shelf === 'all');
  const edit = changes => request({ op: 'edit', rev: snapshot.rev, target: card.record, card,
    delta: 0, field: 'foil', value: true, ...changes });
  const rows = () => db.sync.library(hash, -1, null).rows;
  const inventory = () => [...rows()].filter(([k]) => k.startsWith('collection-item:')).map(([, row]) => row);
  return { edit, rows, inventory, card, snapshot };
}

test('changing a reserved Android binder printing preserves the deck printing and finish once', async t => {
  const { edit, rows, inventory, snapshot, card } = await fixture(t);
  assert.equal(snapshot.placementMetadata, true);
  const reservation = snapshot.cards.find(c => c.shelf === 'playing');
  assert.equal(reservation.separateQty, 1);
  assert.equal(reservation.record, card.record);
  assert.equal(reservation.printing, promo.id);
  assert.deepEqual(reservation.playedBy, [
    { deck: 'deck:a', printing: masters.id, edition: 'ima #82', foil: true, qty: 1 },
  ]);
  assert.deepEqual(inventory(), [item]);
  const change = { field: 'printing', value: zendikar.id, foil: false,
    requestId: '00000000-0000-4000-8000-000000000004' };
  const saved = await edit(change);
  assert.deepEqual(await edit(change), saved);
  assert.deepEqual(rows().get('deck:a'), deck);
  const stored = saved.cards.find(c => c.shelf === shelf);
  assert.equal(stored.printing, zendikar.id);
  assert.equal(stored.foil, false);
  const playing = saved.cards.find(c => c.shelf === 'playing');
  assert.equal(playing.separateQty, 0);
  assert.equal(playing.printing, masters.id);
  assert.equal(playing.foil, true);
  assert.equal(saved.cards.some(c => c.shelf === 'unsorted'), false);
  assert.deepEqual(inventory().map(r => [r.binder, r.set, r.cn, r.foil, r.cond, r.qty]).sort(), [
    [null, 'ima', '82', true, 'LP', 1], ['mono', 'zen', '83', false, 'LP', 1],
  ]);
  // The next edit uses the new record, even when it now matches the deck exactly.
  await edit({ rev: saved.rev, card: stored, target: stored.record, field: 'printing', value: masters.id, foil: true });
  assert.equal(inventory().reduce((n, r) => n + r.qty, 0), 2);
  assert.deepEqual(rows().get('deck:a'), deck);
});

test('a binder edit can distinguish a second copy even when the previous printings were identical', async t => {
  const same = { ...deck, cards: [{ ...promo, proxy: false }] };
  const { edit, inventory, rows, snapshot } = await fixture(t, { decks: [same] });
  assert.equal(snapshot.cards.find(c => c.shelf === 'playing').separateQty, 0);
  const saved = await edit({ field: 'printing', value: zendikar.id });
  assert.deepEqual(rows().get('deck:a'), same);
  assert.equal(saved.cards.find(c => c.shelf === 'playing').printing, promo.id);
  assert.equal(saved.cards.find(c => c.shelf === shelf).printing, zendikar.id);
  assert.equal(inventory().reduce((n,r) => n + r.qty, 0), 2);
});

test('a foil-only binder edit separates each reserved copy and changes one stored copy', async t => {
  const physical = { ...deck, sideboard: [{ ...promo, proxy: false }] };
  const { edit, rows, inventory, snapshot } = await fixture(t, { stock: [{ ...item, qty: 2 }], decks: [physical] });
  assert.equal(snapshot.cards.find(c => c.shelf === 'playing').separateQty, 1);
  await edit({});
  assert.deepEqual(rows().get('deck:a'), physical);
  assert.deepEqual(inventory().map(r => [r.binder, r.set, r.foil, r.qty]).sort(), [
    [null, 'ima', true, 1], [null, 'pdft', false, 1], ['mono', 'pdft', true, 1],
  ]);
});

test('a partially reserved binder stack keeps only spare copies after editing', async t => {
  for (const qty of [2, 3]) {
    const { edit, inventory, rows } = await fixture(t, { stock: [{ ...item, qty }] });
    const saved = await edit({});
    assert.deepEqual(rows().get('deck:a'), deck);
    assert.equal(inventory().reduce((n, r) => n + r.qty, 0), qty);
    assert.equal(inventory().find(r => !r.binder).set, 'ima');
    assert.equal(inventory().find(r => !r.binder).qty, 1);
    const stored = saved.cards.filter(c => c.shelf === shelf);
    assert.ok(stored.every(c => !c.inUse && c.qty === 1));
    assert.equal(stored.filter(c => c.foil).length, 1);
    assert.equal(stored.filter(c => !c.foil).length, qty - 2);
  }
});

test('proxy, virtual and independently backed slots need no new inventory', async t => {
  for (const options of [
    { decks: [{ ...deck, cards: [{ ...masters, proxy: true }] }, { ...deck, id: 'b', virtual: true }] },
    { decks: [{ ...deck, cards: [{ ...zendikar, proxy: false }] }],
      stock: [item, { ...item, binder: null, set: 'zen', cn: '83', img: zendikar.image_uris.normal }] },
    { decks: [deck],
      stock: [item, { ...item, binder: null, set: 'zen', cn: '83', img: zendikar.image_uris.normal }] },
  ]) {
    const { edit, inventory } = await fixture(t, options);
    const count = () => inventory().reduce((n, r) => n + r.qty, 0);
    const before = count();
    await edit({});
    assert.equal(count(), before);
    assert.ok(inventory().some(r => r.binder === 'mono' && r.foil && r.qty === 1));
  }
});

test('no-op binder printing and finish edits leave inventory unchanged', async t => {
  const { edit, inventory } = await fixture(t);
  const same = await edit({ value: false });
  await edit({ rev: same.rev, field: 'printing', value: promo.id, foil: false });
  assert.deepEqual(inventory(), [item]);
});

test('only an explicit edit from the matching binder may separate a reserved copy', async t => {
  const { edit, card, snapshot, rows } = await fixture(t, { binders: [binder, { id: 'other', name: 'Other' }] });
  const before = rows();
  for (const changes of [
    { card: undefined },
    { card: { ...card, shelf: 'all' } },
    { card: { ...card, shelf: 'binder:other' } },
    { card: { ...card, record: 'collection-item:stale' } },
    { card: { ...card, proxy: true } },
    { field: 'binder', value: 'unsorted' },
    { delta: -1 },
    { op: 'removeCollection', selection: [{ record: card.record, qty: 1 }] },
    { op: 'moveCollection', target: 'unsorted', selection: [{ record: card.record, qty: 1 }] },
  ]) await assert.rejects(edit(changes), { status: 422 });
  await assert.rejects(edit({ rev: snapshot.rev - 1 }), { status: 409 });
  assert.deepEqual(rows(), before);
  const orphan = await fixture(t, { binders: [] });
  await assert.rejects(orphan.edit({ card }), { status: 422 });
  assert.deepEqual(orphan.inventory(), [item]);
});
