import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');
const pricing = await read('src/services/price-history.js');
const storage = await read('src/services/collection-storage.js');
const actions = await read('src/ui/card-actions.js');
const card = {
  name: 'Ancient Tomb',
  set: 'ltc',
  collector_number: '387',
  prices: { eur: '200.00', eur_foil: '627.22' },
};

test('printing prices honor the selected finish, zero quotes and unavailable prices', () => {
  const c = vm.createContext({});
  vm.runInContext(pricing, c);
  assert.equal(c.printEur(card), 200);
  assert.equal(c.printEur({ ...card, _foilPick: true }), 627.22);
  assert.equal(c.printEur(card, false), 200);
  assert.equal(c.printEur(card, true), 627.22);
  assert.equal(c.printEur({ ...card, prices: { eur: null, eur_foil: '627.22' } }), 627.22);
  assert.equal(c.printEur({ ...card, prices: { eur: '200', eur_foil: null } }, true), null);
  assert.equal(c.printEur({ ...card, prices: { eur: null, eur_foil: '627.22' } }, false), null);
  assert.equal(c.printEur({ ...card, prices: { eur: '0.00' } }), 0);
  vm.runInContext(storage, c);
  assert.equal(
    c.colFoilSlim({ eur: 200 }, { ...card, prices: { eur: '200', eur_foil: null } }, true).eur,
    null,
  );
});

test('price histories distinguish printings and finishes and never reuse mixed card-name points', () => {
  const c = vm.createContext({});
  vm.runInContext(pricing, c);
  const regular = c.cardPriceHistoryKey({ ...card, _foilPick: false });
  const foil = c.cardPriceHistoryKey({ ...card, _foilPick: true });
  assert.notEqual(regular, foil);
  assert.notEqual(
    foil,
    c.cardPriceHistoryKey({ ...card, collector_number: '999', _foilPick: true }),
  );
  assert.notEqual(foil, c.cardPriceHistoryKey({ ...card, set: 'uma', _foilPick: true }));
  assert.notEqual(foil, card.name.toLowerCase());
  assert.equal(c.cardPriceHistoryKey({ name: card.name }), null);
});

test('refreshing a card updates only matching printing and finish inventory rows', () => {
  const items = [
    { name: card.name, set: 'ltc', cn: '387', foil: true, eur: 600 },
    { name: card.name, set: 'ltc', cn: '387', eur: 200 },
    { name: card.name, set: 'ltc', cn: '999', foil: true, eur: 300 },
    { name: card.name, set: 'uma', cn: '236', eur: 108 },
  ];
  let saves = 0;
  const c = vm.createContext({
    state: { screen: 'search' },
    collectionTrackedItems: () => items,
    saveCollection: () => saves++,
  });
  vm.runInContext(actions, c);
  c.syncCollectionPrice({ ...card, _foilPick: true }, 627.22);
  assert.deepEqual(
    items.map((item) => item.eur),
    [627.22, 200, 300, 108],
  );
  assert.equal(saves, 1);
});

test('daily collection repricing requests exact collector numbers and records separate foil and nonfoil histories', async () => {
  const small = 'https://cards.scryfall.io/small/front/a/b/fixture.jpg';
  const normal = 'https://cards.scryfall.io/normal/front/a/b/fixture.jpg';
  const custom = 'data:image/png;base64,custom';
  const printing = { ...card, image_uris: { small, normal } };
  const items = [
    { name: card.name, set: 'ltc', cn: '387', foil: true, qty: 1, eur: 1, img: small },
    { name: card.name, set: 'ltc', cn: '387', qty: 1, eur: 1, img: custom },
    { name: card.name, set: 'ltc', cn: '999', qty: 1, eur: 1 },
  ];
  const stored = new Map(),
    requests = [],
    notes = [];
  let saves = 0;
  const c = vm.createContext({
    state: { screen: 'collection', collection: { items } },
    LS_PREFIX: 'test:',
    SF_BASE: '/api/scryfall',
    _syncQuiet: 0,
    localStorage: { getItem: (k) => stored.get(k), setItem: (k, v) => stored.set(k, v) },
    postWithTimeout: async (_url, body) => {
      requests.push(body);
      return {
        ok: true,
        json: async () => ({
          data: [
            printing,
            { ...card, collector_number: '999', prices: { eur: '300', eur_foil: '900' } },
          ],
        }),
      };
    },
    recordCollectionTotal() {},
    collectionTotalValue: () => 0,
    render() {},
  });
  vm.runInContext(pricing, c);
  vm.runInContext(storage, c);
  c.noteCardPrice = (card, value) => notes.push([c.cardPriceHistoryKey(card), value]);
  c.saveCollection = () => saves++;
  await c.repriceCollectionDaily();
  assert.deepEqual(
    items.map((item) => item.eur),
    [627.22, 200, 300],
  );
  assert.deepEqual(items.map((item) => item.img), [normal, custom, undefined]);
  assert.equal(c.refreshCollectionPrintingImage(items[2], printing), false);
  assert.deepEqual(JSON.parse(JSON.stringify(requests[0].identifiers)), [
    { set: 'ltc', collector_number: '387' },
    { set: 'ltc', collector_number: '999' },
  ]);
  assert.equal(new Set(notes.map(([key]) => key)).size, 3);
  assert.equal(saves, 1);
  await c.repriceCollectionDaily();
  assert.equal(requests.length, 1, 'opening the collection again does not poll prices');
});

test('Cardmarket shares its daily guide across requests and restarts, including foil averages', async () => {
  const {createCardmarketGuide} = await import('../server/services/cardmarket.mjs');
  const {openStorage} = await import('../server/storage.mjs');
  const storage = openStorage(':memory:');
  const store = storage.store('market');
  let calls = 0, time = Date.now();
  const fetchGuide = async () => {
    if (++calls > 1) throw Error('offline');
    return Response.json({ createdAt:'2026-12-17T02:44:41+0100', priceGuides:[
      {idProduct:249580,idCategory:1,trend:23.76,avg1:18,avg7:24.73,avg30:22.24,'trend-foil':0},
      {idProduct:10835,idCategory:1,trend:116.06,'trend-foil':700.39,'avg7-foil':624.21},
    ]});
  };
  try {
    const guide = createCardmarketGuide(fetchGuide,store,()=>time);
    const [regular, foil] = await Promise.all([guide(249580,false),guide(10835,true)]);
    assert.equal(calls,1);
    assert.deepEqual(regular.json,{date:'2026-12-17',trend:23.76,avg1:18,avg7:24.73,avg30:22.24});
    assert.equal(foil.json.trend,700.39);
    assert.equal(foil.json.avg7,624.21);
    const reload = createCardmarketGuide(fetchGuide,store,()=>time);
    assert.equal((await reload(249580,true)).json.trend,null);
    assert.equal((await reload(1,false)).status,404);
    assert.equal(calls,1);
    time+=86400001;
    assert.deepEqual(await reload(249580,false),regular);
    assert.equal(calls,2);
  } finally { storage.close(); }
});
