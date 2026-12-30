import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');
const fixture = (name = 'Adept') => ({
  name,
  set: 'tst',
  collector_number: '1',
  colors: ['U'],
  color_identity: ['U'],
  prices: { eur: '2' },
  type_line: 'Creature',
  oracle_text: 'Draw a card.',
});

async function setup() {
  let collectionSaves = 0;
  const deckSaves = [];
  const state = {
    decksIndex: [],
    collection: { items: [], binders: [], wantsManual: [], wantsExclude: [] },
    priceCache: {},
  };
  const context = vm.createContext({
    state,
    window: { addEventListener() {} },
    deckLeaders: (deck) => [deck.admiral, deck.partner].filter(Boolean),
    deckFormat: (deck) => deck.format || 'commander',
    cardImageMed: () => '/icon-192.png',
    cardImageMedRaw: (card) => card.image_uris?.normal || '/icon-192.png',
    scheduleSave: (deck) => deckSaves.push(deck.id),
    brItemEur: (item) => item.eur ?? null,
    deckBlockReason: () => null,
    allowsDuplicates: () => true,
    colorIdentityOkDeck: () => true,
    atCopyLimit: () => false,
    ensureMaybeboard: (deck) => (deck.maybeboard ||= []),
    logDeckChange() {},
    toast() {},
    sfFetch: async () => ({ ok: false }),
  });
  for (const path of [
    'src/core/formats.js',
    'src/pages/decklist/companion.js',
    'src/services/price-history.js',
    'src/services/collection-storage.js',
    'shared/sync-records.cjs',
    'shared/playing.cjs',
    'src/pages/collection/playing.js',
    'src/ui/card-collection.js',
    'src/pages/collection/binders.js',
    'src/pages/collection/index.js',
    'src/pages/collection/wants.js',
    'src/core/deck-cards.js',
  ])
    vm.runInContext(await read(path), context);
  context.saveCollection = () => collectionSaves++;
  return { context, state, deckSaves, collectionSaves: () => collectionSaves };
}

test('Unsorted displays only spare copies without changing inventory or duplicating Playing', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const item = { name: card.name, set: 'tst', cn: '1', cond: 'NM', qty: 4 };
  state.collection.items.push(
    item,
    { name: 'Loose relic', qty: 1 },
    { name: 'Filed relic', qty: 2, binder: 'safe' },
  );
  state.decksIndex.push({
    id: 'a',
    name: 'A',
    format: 'modern',
    cards: [
      { ...card, proxy: false },
      { ...card, proxy: false },
    ],
  });
  const rows = context.collectionUnsortedItems();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].qty, 2);
  assert.equal(rows[0]._collectionItem, item);
  assert.equal(item.qty, 4);
  assert.equal(context.computePlaying()[0].qty, 2);
  context.collectionMoveCopies(item, rows[0].qty, 'safe');
  assert.equal(item.qty, 2);
  assert.equal(item.binder, undefined);
  assert.equal(
    state.collection.items.find((row) => row.name === item.name && row.binder === 'safe').qty,
    2,
  );
  assert.equal(context.computePlaying()[0].qty, 2);
  assert.equal(
    context.collectionUnsortedItems().some((row) => row.name === item.name),
    false,
  );
  assert.equal(
    state.collection.items
      .filter((row) => row.name === item.name)
      .reduce((sum, row) => sum + row.qty, 0),
    4,
  );
});

test('proxy copies drop the selected foil finish without changing the source card', async () => {
  const { context, state } = await setup();
  const physical = { ...fixture('Adept'), _foilPick:true };
  const proxy = context.playingDeckCopy(physical, true);
  assert.equal(physical._foilPick, true);
  assert.equal(proxy._foilPick, false);
  const old = { ...physical, proxy:true };
  const missing = { ...physical, proxy:false };
  const deck = { id:'legacy', cards:[old,missing], maybeboard:[] };
  state.decksIndex.push(deck);
  context.reconcilePlayingOwnership();
  assert.ok(deck.cards.every(card => card.proxy && !card._foilPick));
  assert.equal(physical._foilPick, true);
});

test('converting to virtual releases owned copies and leaves every deck slot as a proxy', async () => {
  const { context, state, deckSaves } = await setup();
  const deck = {
    id: 'a',
    name: 'Example',
    format: 'commander',
    admiral: fixture('Captain'),
    partner: fixture('Partner'),
    cards: [fixture('Adept'), { ...fixture('Mountain'), type_line: 'Basic Land — Mountain' }],
    maybeboard: [fixture('Companion')],
    companion: 'Companion',
  };
  state.decksIndex.push(deck);
  context.ensurePlayingOwnership(deck, context.playingDeckCards(deck));
  assert.equal(context.computePlaying().length, 4);
  const owned = JSON.stringify(state.collection.items);
  context.setDeckVirtual(deck, true);
  assert.equal(deck.virtual, true);
  assert.equal(context.computePlaying().length, 0);
  assert.equal(JSON.stringify(state.collection.items), owned);
  assert.ok(context.playingDeckCards(deck).every((card) => card.proxy && !card._playingOwned));
  assert.equal(context.computeWants().length, 4);

  context.setPlayingProxy(deck, deck.admiral, false);
  context.fulfillPlayingProxy(deck.admiral.name);
  assert.equal(deck.admiral.proxy, true);
  assert.equal(context.addCardToDeckValidated(deck, fixture('New card')), true);
  assert.equal(deck.cards.at(-1).proxy, true);
  assert.equal(JSON.stringify(state.collection.items), owned);

  context.getDeck = () => deck;
  const move = context.transferCollectionCopies(
    deck.admiral,
    state.collection.items[0],
    {},
    { type: 'deck', id: deck.id },
    1,
  );
  assert.match(move.warning, /virtual deck.*proxies.*stay/);
  assert.equal(deck.cards.at(-1).name, 'New card');
  const added = context.transferCollectionCopies(
    deck.admiral, state.collection.items[0], {}, { type: 'deck', id: deck.id }, 1, move.warning,
  );
  assert.equal(added.virtual, true);
  assert.equal(deck.cards.at(-1).name, state.collection.items[0].name);
  assert.equal(deck.cards.at(-1).proxy, true);
  assert.equal(context.computePlaying().length, 0);
  assert.equal(JSON.stringify(state.collection.items), owned);

  context.setDeckVirtual(deck, false);
  context.reconcilePlayingOwnership();
  assert.equal(deck.virtual, false);
  assert.equal(deck.admiral.proxy, true);
  context.setPlayingProxy(deck, deck.admiral, false);
  assert.equal(context.computePlaying().length, 1);
  assert.equal(JSON.stringify(state.collection.items), owned);
  assert.ok(deckSaves.includes(deck.id));
});

test('collection locations group physical copies by printing and finish without double counting', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const current = { id: 'a', name: 'Current', cards: [{ ...card, set: 'missing', proxy: false }] };
  state.decksIndex.push(current, {
    id: 'b',
    name: 'Other',
    maybeboard: [{ ...card, set: 'old', collector_number: '2', _foilPick: true, proxy: false }],
    cards: [{ ...card, proxy: true }],
  });
  state.collection.items.push(
    { name: card.name, set: 'old', cn: '2', qty: 1, foil: true },
    { name: card.name, set: 'tst', cn: '1', qty: 2, binder: 'safe' },
    { name: card.name, set: 'TST', cn: '1', qty: 2, binder: 'safe' },
    { name: card.name, set: 'old', cn: '2', qty: 1 },
    { name: card.name, set: 'old', cn: '3', qty: 0 },
  );
  const printings = context.collectionCardLocations(card);
  assert.equal(context.collectionLocationCount(printings), 6);
  const locations = (printing) =>
    Object.fromEntries([...printing.locations].map(([key, value]) => [key, value.quantity]));
  assert.equal(printings.size, 3);
  const first = printings.get('["tst","1",false]');
  assert.equal(first.quantity, 4);
  assert.deepEqual(locations(first), { 'deck:a': 1, 'binder:safe': 3 });
  const second = printings.get('["old","2",true]');
  assert.equal(second.quantity, 1);
  assert.deepEqual(locations(second), { 'deck:b': 1 });
  assert.deepEqual(locations(printings.get('["old","2",false]')), { 'binder:': 1 });
  assert.equal(
    context.computePlaying().reduce((sum, row) => sum + row.qty, 0),
    2,
  );
  assert.equal(state.collection.items[1].qty, 2);
});

test('a binder edit preserves a physical deck printing without saving projected copies on read', async () => {
  const { context, state, deckSaves, collectionSaves } = await setup();
  const card = fixture('Bloodghast');
  const slot = {
    ...card, set: 'zen', collector_number: '83', _foilPick: true, proxy: false,
    image_uris: { normal: '/deck-art.jpg' }, prices: { eur_foil: '8' },
  };
  const binder = { ...context.slimForCollection(card), binder: 'safe', cond: 'EX', qty: 1 };
  state.collection.binders.push({ id: 'safe', name: 'Trade' });
  state.collection.items.push(binder);
  state.decksIndex.push({ id: 'a', cards: [slot], sideboard: [], maybeboard: [] });
  const original = JSON.stringify(state);
  const locations = context.collectionCardLocations(card);
  assert.equal(context.collectionLocationCount(locations), 2);
  assert.equal(locations.get('["zen","83",true]').locations.get('deck:a').slot, slot);
  assert.equal(locations.get('["tst","1",false]').locations.get('binder:safe').item, binder);
  assert.equal(JSON.stringify(state), original);
  assert.equal(collectionSaves(), 0);

  // A sync refresh can replace the binder object while the picker is open.
  const current = { ...binder };
  state.collection.items = [current];
  const updated = context.changeCollectionPrinting(binder, { ...card, set: 'alt', collector_number: '7' });
  assert.equal(updated, current);
  assert.equal(updated.set, 'alt');
  assert.equal(updated.binder, 'safe');
  assert.equal(state.collection.items.length, 2);
  const stock = state.collection.items.find((item) => !item.binder);
  assert.deepEqual(
    [stock.set, stock.cn, stock.foil, stock.img, stock.eur, stock.cond, stock.qty],
    ['zen', '83', true, '/deck-art.jpg', 8, 'EX', 1],
  );
  assert.equal(context.computePlaying()[0]._collectionItem, stock);
  assert.equal(context.collectionUnsortedItems().length, 0);
  context.changeCollectionPrinting(updated, slot);
  context.changeCollectionPrinting(updated, card);
  assert.equal(context.collectionLocationCount(context.collectionCardLocations(card)), 2);
  assert.equal(state.collection.items.length, 2);
  assert.equal(stock.qty, 1);
  assert.deepEqual(state.decksIndex, JSON.parse(original).decksIndex);
  assert.equal(collectionSaves(), 3);
  assert.deepEqual(deckSaves, []);
});

test('a binder finish edit merges only overlapping physical copies into the unfiled stack', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const stock = { ...context.slimForCollection(card), cond: 'NM' };
  const binder = { ...stock, binder: 'safe', qty: 4 };
  state.collection.binders.push({ id: 'safe', name: 'Spare cards' });
  state.collection.items.push(binder, stock);
  state.decksIndex.push(
    { id: 'a', cards: [{ ...card }, { ...card }, { ...card }, { ...card, proxy: true }] },
    { id: 'b', virtual: true, cards: [{ ...card }] },
  );
  const locations = context.collectionCardLocations(card);
  assert.equal(context.collectionLocationCount(locations), 5);
  assert.equal(locations.get('["tst","1",false]').locations.get('deck:a').quantity, 3);
  assert.equal(locations.get('["tst","1",false]').locations.get('binder:safe').quantity, 2);
  context.changeCollectionPrinting(binder, card);
  assert.equal(stock.qty, undefined, 'selecting the same printing does not create inventory');
  context.updateCollectionPrinting(binder, { foil: true });
  assert.equal(binder.foil, true);
  assert.equal(binder.qty, 2);
  assert.equal(stock.qty, 3);
  assert.equal(state.collection.items.length, 2);
  context.updateCollectionPrinting(binder, { foil: undefined });
  assert.equal(stock.qty, 3);
  assert.equal(context.collectionLocationCount(context.collectionCardLocations(card)), 5);
});

test('a partially reserved binder keeps the deck printing visible before and after the edit', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const slot = { ...card, set: 'old', collector_number: '5', _foilPick: true };
  const binder = { ...context.slimForCollection(card), binder: 'blue', qty: 2 };
  state.collection.binders.push({ id: 'blue', name: 'Trade' });
  state.collection.items.push(binder);
  state.decksIndex.push({ id: 'a', cards: [slot] });
  const before = context.collectionCardLocations(card);
  assert.equal(context.collectionLocationCount(before), 2);
  assert.equal(before.get('["tst","1",false]').locations.get('binder:blue').quantity, 1);
  assert.equal(before.get('["old","5",true]').locations.get('deck:a').quantity, 1);
  context.changeCollectionPrinting(binder, { ...card, _foilPick: true });
  const after = context.collectionCardLocations(card);
  assert.equal(context.collectionLocationCount(after), 2);
  assert.equal(after.get('["tst","1",true]').locations.get('binder:blue').quantity, 1);
  assert.equal(after.get('["old","5",true]').locations.get('deck:a').quantity, 1);
});

test('stale binder references do not create an extra physical copy', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const orphan = { ...context.slimForCollection(card), binder: 'deleted', qty: 1 };
  state.collection.items.push(orphan);
  state.decksIndex.push({ id: 'a', cards: [card] });
  assert.equal(context.collectionLocationCount(context.collectionCardLocations(card)), 1);
  context.changeCollectionPrinting(orphan, { ...card, _foilPick: true });
  assert.equal(state.collection.items.length, 1);
  assert.equal(orphan.qty, 1);
});

test('cards shown in Wants are excluded from Unsorted while remaining in All cards', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const item = { name: card.name, set: 'tst', cn: '1', cond: 'NM', qty: 2 };
  state.collection.items.push(item);
  state.decksIndex.push({
    id: 'proxy',
    name: 'Proxy deck',
    format: 'modern',
    cards: [{ ...card, proxy: true }],
  });
  assert.equal(context.computeWants()[0].name, item.name);
  assert.equal(context.collectionUnsortedItems().length, 0);
  assert.equal(state.collection.items[0].qty, 2);
});

test('moving spare copies into a legacy binder stack preserves its implicit single copy', async () => {
  const { context, state } = await setup();
  const item = { name: 'Adept', set: 'tst', cn: '1', cond: 'NM', qty: 4 };
  const legacy = { name: 'Adept', set: 'tst', cn: '1', cond: 'NM', binder: 'safe' };
  state.collection.items.push(item, legacy);
  context.collectionMoveCopies(item, 2, 'safe');
  assert.equal(item.qty, 2);
  assert.equal(legacy.qty, 3);
});

test('deck adds reuse owned copies and create only the shortfall without moving binders', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const deck = { id: 'a', name: 'A', format: 'modern', cards: [] };
  state.decksIndex.push(deck);
  const owned = {
    name: card.name,
    set: 'tst',
    cn: '1',
    qty: 2,
    binder: 'binder-a',
    cond: 'EX',
    eur: 2,
  };
  state.collection.items.push(owned);
  for (let i = 0; i < 3; i++) assert.equal(context.addCardToDeckValidated(deck, card), true);
  assert.equal(owned.qty, 2);
  assert.equal(owned.binder, 'binder-a');
  assert.equal(
    state.collection.items.reduce((n, item) => n + item.qty, 0),
    3,
  );
  assert.equal(state.collection.items.find((item) => !item.binder).qty, 1);
  assert.equal(
    context.computePlaying().reduce((n, row) => n + row.qty, 0),
    3,
  );
  assert.equal(context.computeWants().length, 0);
  assert.equal(card._playingOwned, undefined);
  assert.equal(card.proxy, undefined);
  assert.notEqual(deck.cards[0], deck.cards[1]);
  deck.cards.length = 0;
  assert.equal(context.computePlaying().length, 0);
  assert.equal(
    state.collection.items.reduce((n, item) => n + item.qty, 0),
    3,
  );
});

test('proxies always appear in Wants and changing an auto-added copy removes only its linked inventory', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const deck = { id: 'a', name: 'A', format: 'modern', cards: [] };
  state.decksIndex.push(deck);
  state.collection.items.push({
    name: card.name,
    set: 'old',
    cn: '9',
    qty: 1,
    binder: 'keep',
    cond: 'NM',
  });
  context.addCardToDeckValidated(deck, card);
  context.addCardToDeckValidated(deck, card);
  assert.equal(
    state.collection.items.reduce((n, item) => n + item.qty, 0),
    2,
  );
  const added = deck.cards[1];
  assert.ok(added._playingOwned);
  context.setPlayingProxy(deck, added, true);
  assert.equal(state.collection.items.length, 1);
  assert.equal(state.collection.items[0].binder, 'keep');
  assert.equal(context.computePlaying()[0].qty, 1);
  assert.equal(context.computeWants()[0].qty, 1);
  context.setPlayingProxy(deck, added, false);
  assert.equal(
    state.collection.items.reduce((n, item) => n + item.qty, 0),
    2,
  );
  assert.equal(context.computeWants().length, 0);
  context.setPlayingProxy(deck, deck.cards[0], true);
  assert.equal(
    state.collection.items.reduce((n, item) => n + item.qty, 0),
    2,
    'a reused real copy remains owned',
  );
  assert.equal(
    context.computeWants()[0].qty,
    1,
    'an explicitly proxied slot is wanted even when another copy is owned',
  );
});

test('Playing allocates exact owned printings once across main decks and all maybeboards, excluding proxies', async () => {
  const { context, state } = await setup();
  const first = fixture();
  const second = { ...first, set: 'new', collector_number: '2' };
  const older = { name: first.name, set: 'tst', cn: '1', qty: 5, cond: 'NM' };
  const newer = { name: first.name, set: 'new', cn: '2', qty: 1, cond: 'NM' };
  state.collection.items.push(older, newer, { name: 'Wishlist', set: 'tst', cn: '1', qty: 1 });
  state.decksIndex.push(
    {
      id: 'a',
      name: 'A',
      format: 'modern',
      cards: [first, { ...first, proxy: true }],
      maybeboard: [second],
    },
    {
      id: 'b',
      name: 'B',
      format: 'commander',
      admiral: first,
      cards: [],
      maybeboard: [fixture('Wishlist')],
    },
  );
  const rows = context.computePlaying();
  assert.equal(rows.length, 3);
  assert.equal(rows.find((row) => row.set === 'tst').qty, 2);
  assert.equal(rows.find((row) => row.set === 'new').qty, 1);
  assert.equal(rows.find((row) => row.set === 'tst')._collectionItem, older);
  assert.equal(older.qty, 5);
  assert.equal(rows.find((row) => row.name === 'Wishlist').qty, 1);
  assert.equal(context.computeWants()[0].qty, 1);
});

test('Commander maybeboard additions reuse owned copies and add only a missing copy to inventory', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const deck = {
    id: 'commander-maybe',
    name: 'Commander',
    format: 'commander',
    cards: [],
    maybeboard: [],
  };
  state.decksIndex.push(deck);
  state.collection.items.push({ name: card.name, set: 'tst', cn: '1', qty: 1 });
  assert.equal(context.addToMaybeValidated(deck, card), true);
  assert.equal(state.collection.items[0].qty, 1);
  assert.equal(context.computePlaying()[0].qty, 1);
  assert.equal(context.collectionUnsortedItems().length, 0);
  assert.equal(context.computeWants().length, 0);
  deck.cards.push(deck.maybeboard.pop());
  assert.equal(
    context.computePlaying()[0].qty,
    1,
    'moving between zones keeps the same owned copy',
  );
  context.addToMaybeValidated(deck, card);
  assert.equal(
    state.collection.items.reduce((sum, item) => sum + item.qty, 0),
    2,
  );
  assert.equal(
    context.computePlaying().reduce((sum, item) => sum + item.qty, 0),
    2,
  );
  deck.maybeboard.pop();
  assert.equal(
    context.computePlaying().reduce((sum, item) => sum + item.qty, 0),
    1,
  );
  assert.equal(
    context.collectionUnsortedItems().reduce((sum, item) => sum + item.qty, 0),
    1,
  );
});

test('maybeboard proxies stay in Wants and legacy missing maybeboard copies never invent inventory', async () => {
  const { context, state } = await setup();
  const deck = {
    id: 'maybe-proxy',
    name: 'Maybe proxies',
    format: 'commander',
    cards: [],
    maybeboard: [fixture('Legacy consideration')],
  };
  state.decksIndex.push(deck);
  context.addToMaybeValidated(deck, { ...fixture('New proxy'), proxy: true });
  context.reconcilePlayingOwnership();
  assert.equal(state.collection.items.length, 0);
  assert.equal(context.computePlaying().length, 0);
  assert.equal(deck.maybeboard[0]._playingMissing, true);
  assert.equal(context.computeWants().length, 2);
  state.collection.items.push({ name: 'Legacy consideration', set: 'tst', cn: '1', qty: 1 });
  context.reconcilePlayingOwnership();
  assert.equal(deck.maybeboard[0].proxy, false);
  assert.equal(deck.maybeboard[1].proxy, true);
  assert.equal(context.computePlaying()[0].name, 'Legacy consideration');
  assert.equal(context.computeWants()[0].name, 'New proxy');
});

test('legacy decks do not inflate inventory and future adds do not backfill unrelated missing copies', async () => {
  const { context, state, collectionSaves } = await setup();
  const card = fixture();
  const legacy = { id: 'legacy', name: 'Old deck', format: 'modern', cards: [card, { ...card }] };
  const fresh = { id: 'fresh', name: 'New deck', format: 'modern', cards: [] };
  state.decksIndex.push(legacy, fresh);
  assert.equal(context.computePlaying().length, 0);
  assert.equal(context.computeWants()[0].qty, 2);
  assert.equal(collectionSaves(), 0);
  context.addCardToDeckValidated(fresh, card);
  assert.equal(state.collection.items[0].qty, 1);
  assert.deepEqual(Array.from(context.computePlaying()[0].decks), ['New deck']);
  assert.equal(context.computeWants()[0].qty, 2);
});

test('acquiring a wanted card replaces a proxy using the acquired copy', async () => {
  const { context, state, deckSaves } = await setup();
  const proxy = { ...fixture(), proxy: true };
  const deck = { id: 'a', name: 'A', format: 'modern', cards: [proxy] };
  state.decksIndex.push(deck);
  state.collection.items.push({ name: proxy.name, set: 'tst', cn: '1', qty: 1, cond: 'NM' });
  context.fulfillPlayingProxy(proxy.name);
  assert.equal(proxy.proxy, false);
  assert.equal(context.computePlaying()[0].qty, 1);
  assert.equal(context.computeWants().length, 0);
  assert.deepEqual(deckSaves, ['a']);
});

test('proxy status and ownership links survive compact deck storage', async () => {
  const { context } = await setup();
  context.cardSetReleaseDate = () => '';
  const storage = await read('src/core/deck-storage.js');
  vm.runInContext(
    storage.slice(storage.indexOf('const SLIM_KEYS'), storage.indexOf('function slimDeckForSave')),
    context,
  );
  const card = {
    ...fixture(),
    proxy: true,
    _playingMissing: true,
    _wantsDismissed: true,
    _playingOwned: { name: 'Adept', set: 'tst', cn: '1', cond: 'NM', foil: false, binder: null },
  };
  const saved = JSON.parse(JSON.stringify(context.slimCard(card)));
  assert.equal(saved.proxy, true);
  assert.equal(saved._playingMissing, true);
  assert.equal(saved._wantsDismissed, true);
  assert.deepEqual(saved._playingOwned, card._playingOwned);
});

test('existing unowned deck copies become persistent automatic proxies without inventing inventory', async () => {
  const { context, state, deckSaves, collectionSaves } = await setup();
  const deck = {
    id: 'old',
    name: 'Old deck',
    format: 'modern',
    cards: [fixture(), { ...fixture(), proxy: false }],
  };
  state.decksIndex.push(deck);
  state.collection.wantsExclude = ['Adept'];
  context.reconcilePlayingOwnership();
  assert.ok(deck.cards.every((card) => card.proxy === true && card._playingMissing === true));
  assert.equal(state.collection.items.length, 0);
  assert.equal(collectionSaves(), 0);
  assert.deepEqual(deckSaves, ['old']);
  assert.equal(
    context.computeWants()[0].qty,
    2,
    'deck proxies cannot be hidden with a Wants exclusion',
  );
  context.reconcilePlayingOwnership();
  assert.deepEqual(deckSaves, ['old'], 'unchanged reconciliation does not schedule more writes');
});

test('each owned copy covers one slot across decks and removing inventory turns the shortage into proxies', async () => {
  const { context, state } = await setup();
  const a = { id: 'a', format: 'modern', cards: [fixture()], maybeboard: [fixture()] };
  const b = {
    id: 'b',
    format: 'commander',
    admiral: fixture(),
    cards: [],
    maybeboard: [fixture('Consideration')],
  };
  state.decksIndex.push(a, b);
  state.collection.items.push({ name: 'Adept', qty: 1, set: 'tst', cn: '1', cond: 'NM' });
  context.reconcilePlayingOwnership();
  assert.equal(a.maybeboard.length, 0);
  const slots = a.cards.concat(a.sideboard, b.admiral);
  assert.equal(slots.filter((card) => card.proxy === false).length, 1);
  assert.equal(slots.filter((card) => card.proxy === true).length, 2);
  assert.equal(
    b.maybeboard[0].proxy,
    true,
    'unowned Commander maybeboard cards are automatically proxied',
  );
  state.collection.items = [];
  context.reconcilePlayingOwnership();
  assert.ok(slots.every((card) => card.proxy === true));
  assert.equal(context.computePlaying().length, 0);
  assert.equal(context.computeWants()[0].qty, 3);
  state.collection.items.push({ name: 'Adept', qty: 2, set: 'tst', cn: '1', cond: 'NM' });
  context.reconcilePlayingOwnership();
  assert.equal(slots.filter((card) => card.proxy === false).length, 2);
  assert.equal(context.computeWants().find((row) => row.name === 'Adept').qty, 1);
  assert.equal(context.computeWants().find((row) => row.name === 'Consideration').qty, 1);
});

test('inventory restores automatic proxies but leaves explicit proxies wanted', async () => {
  const { context, state } = await setup();
  const automatic = { ...fixture(), proxy: true, _playingMissing: true };
  const explicit = { ...fixture(), proxy: true };
  state.decksIndex.push({ id: 'a', format: 'modern', cards: [automatic, explicit] });
  state.collection.items.push({ name: 'Adept', qty: 2, set: 'tst', cn: '1', cond: 'NM' });
  context.reconcilePlayingOwnership();
  assert.equal(automatic.proxy, false);
  assert.equal(automatic._playingMissing, undefined);
  assert.equal(explicit.proxy, true);
  assert.equal(context.computeWants()[0].qty, 1);
  assert.equal(
    context.playingDeckCopy({ ...automatic, _playingMissing: true })._playingMissing,
    undefined,
  );
});

test('sync reconciles after deck and collection records have both arrived', async () => {
  const { context, state } = await setup();
  const card = fixture();
  state.decksIndex.push({ id: 'a', format: 'modern', cards: [card] });
  context._syncBusy = true;
  context.reconcilePlayingOwnership();
  assert.equal(card.proxy, undefined);
  state.collection.items.push({ name: card.name, qty: 1 });
  context._syncBusy = false;
  context.reconcilePlayingOwnership();
  assert.equal(card.proxy, false);
  assert.equal(context.computeWants().length, 0);
});

test('lost generated inventory clears its stale link so switching back to physical can add a real copy', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const deck = { id: 'a', format: 'modern', cards: [card] };
  state.decksIndex.push(deck);
  context.ensurePlayingOwnership(deck, [card]);
  assert.ok(card._playingOwned);
  state.collection.items = [];
  context.reconcilePlayingOwnership();
  assert.equal(card.proxy, true);
  assert.equal(card._playingOwned, undefined);
  context.setPlayingProxy(deck, card, false);
  assert.equal(card.proxy, false);
  assert.equal(card._playingMissing, undefined);
  assert.equal(state.collection.items[0].qty, 1);
});

test('all basics, snow basics and Wastes are excluded while nonbasic lands with basic land types remain tracked', async () => {
  const { context } = await setup();
  for (const name of [
    'Plains',
    'Island',
    'Swamp',
    'Mountain',
    'Forest',
    'Wastes',
    'Snow-Covered Plains',
    'Snow-Covered Island',
    'Snow-Covered Swamp',
    'Snow-Covered Mountain',
    'Snow-Covered Forest',
  ])
    assert.equal(
      context.isCollectionBasicLand({ name }),
      true,
      name + ' in older records without a type line',
    );
  assert.equal(
    context.isCollectionBasicLand({ name: 'Future basic', type_line: 'Basic Snow Land — Forest' }),
    true,
  );
  for (const card of [
    { name: 'Hallowed Fountain', type_line: 'Land — Plains Island' },
    { name: 'Wasteland', type_line: 'Land' },
    { name: 'Dryad Arbor', type_line: 'Land Creature — Forest Dryad' },
  ])
    assert.equal(context.isCollectionBasicLand(card), false);
});

test('basics never generate collection inventory or Wants when added as physical copies or proxies', async () => {
  const { context, state } = await setup();
  const deck = { id: 'basics', name: 'Basics', format: 'modern', cards: [] };
  state.decksIndex.push(deck);
  for (const name of ['Forest', 'Snow-Covered Island', 'Wastes']) {
    context.addCardToDeckValidated(deck, {
      ...fixture(name),
      type_line: 'Basic Land',
      proxy: false,
    });
    context.addCardToDeckValidated(deck, {
      ...fixture(name),
      type_line: 'Basic Land',
      proxy: true,
    });
    state.collection.wantsManual.push({ name });
  }
  context.reconcilePlayingOwnership();
  assert.equal(deck.cards.length, 6, 'deck contents are retained');
  assert.deepEqual(deck.cards.map(card => card.proxy), [false, true, false, true, false, true]);
  assert.ok(deck.cards.every(card => !card._playingMissing && !card._wantedAt));
  assert.equal(state.collection.items.length, 0);
  assert.equal(context.computePlaying().length, 0);
  assert.equal(context.computeWants().length, 0);
  context.addCardToDeckValidated(deck, {
    ...fixture('Hallowed Fountain'),
    type_line: 'Land — Plains Island',
  });
  assert.equal(state.collection.items[0].name, 'Hallowed Fountain');
  assert.equal(context.computePlaying()[0].qty, 1);
});

test('legacy basic records remain in storage but are excluded from inventory totals and automatic proxies', async () => {
  const { context, state } = await setup();
  state.collection.items.push(
    { name: 'Forest', qty: 100, eur: 5 },
    { name: 'Snow-Covered Island', qty: 40, eur: 3 },
    { name: 'Hallowed Fountain', qty: 2, eur: 10, type_line: 'Land — Plains Island' },
  );
  const basic = {
    ...fixture('Forest'),
    proxy: true,
    _playingMissing: true,
    _playingOwned: { name: 'Forest' },
  };
  state.decksIndex.push({ id: 'old', format: 'modern', cards: [basic] });
  context.reconcilePlayingOwnership();
  assert.equal(basic.proxy, false);
  assert.equal(basic._playingMissing, undefined);
  assert.equal(basic._playingOwned, undefined);
  assert.equal(context.collectionTrackedItems().length, 1);
  assert.equal(context.collectionTotalValue(state.collection.items), 20);
  assert.equal(context.playingOwnedCounts().has('forest'), false);
  assert.equal(state.collection.items.length, 3, 'existing records are preserved for backups');
  assert.equal(state.collection.items[0].qty, 100);
});

test('bulk dismiss removes manual Wants and hides current proxies without deleting owned or deck cards', async () => {
  const { context, state } = await setup();
  const proxy = { ...fixture(), proxy: true };
  const deck = { id: 'a', format: 'modern', cards: [proxy, { ...proxy }] };
  state.decksIndex.push(deck);
  state.collection.items.push({ name: 'Kept owned card', qty: 4 });
  state.collection.wantsManual.push(fixture('Manual wish'));
  context.dismissWantedCards(['Adept', 'Manual wish']);
  assert.equal(context.computeWants().length, 0);
  assert.equal(deck.cards.length, 2);
  assert.ok(deck.cards.every((card) => card.proxy && card._wantsDismissed));
  assert.equal(state.collection.items[0].qty, 4);
  assert.equal(state.collection.wantsManual.length, 0);
  context.addCardToDeckValidated(deck, proxy);
  assert.equal(context.computeWants()[0].qty, 1, 'a newly added proxy is wanted again');
  assert.equal(deck.cards.length, 3);
  assert.equal(deck.cards[2]._wantsDismissed, undefined);
});

test('bulk acquisition adds displayed quantities to one binder and fulfills proxies without duplicating deck cards', async () => {
  const { context, state } = await setup();
  const a = fixture();
  const b = fixture('Manual wish');
  state.collection.binders.push({ id: 'destination' });
  state.decksIndex.push({
    id: 'a',
    format: 'modern',
    cards: [
      { ...a, proxy: true },
      { ...a, proxy: true },
    ],
  });
  state.collection.wantsManual.push({ ...b, qty: 3 });
  const rows = context.computeWants();
  const result = context.addWantedCardsToBinder(
    rows,
    rows.map((row) => (row.name === a.name ? a : b)),
    'destination',
  );
  assert.equal(result.added, 5);
  assert.equal(result.failed.length, 0);
  assert.equal(state.collection.items.find((card) => card.name === a.name).qty, 2);
  assert.equal(state.collection.items.find((card) => card.name === b.name).qty, 3);
  assert.ok(state.collection.items.every((card) => card.binder === 'destination'));
  assert.equal(state.decksIndex[0].cards.length, 2);
  assert.ok(state.decksIndex[0].cards.every((card) => card.proxy === false));
  assert.equal(context.computeWants().length, 0);
});

test('bulk acquisition leaves unresolved cards wanted and rejects a deleted destination without writing inventory', async () => {
  const { context, state } = await setup();
  state.collection.binders.push({ id: 'destination' });
  state.collection.wantsManual.push(fixture(), fixture('Missing card'));
  const rows = context.computeWants();
  assert.throws(() => context.addWantedCardsToBinder(rows, [fixture(), null], 'deleted'));
  assert.equal(state.collection.items.length, 0);
  const result = context.addWantedCardsToBinder(rows, [fixture(), null], 'destination');
  assert.equal(result.added, 1);
  assert.deepEqual(Array.from(result.failed), ['Missing card']);
  assert.equal(context.computeWants()[0].name, 'Missing card');
});

test('acquiring a visible wanted proxy prioritizes it over previously dismissed copies', async () => {
  const { context, state } = await setup();
  const hidden = { ...fixture(), proxy: true, _wantsDismissed: true };
  const wanted = { ...fixture(), proxy: true };
  state.decksIndex.push({ id: 'a', format: 'modern', cards: [hidden, wanted] });
  state.collection.items.push({ name: 'Adept', qty: 1 });
  context.fulfillPlayingProxy('Adept');
  assert.equal(hidden.proxy, true);
  assert.equal(wanted.proxy, false);
  assert.equal(context.computeWants().length, 0);
});

test('binder additions do not displace exact or name-only deck copies into Unsorted', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const older = { name: card.name, set: 'tst', cn: '1', qty: 1, addedAt: 100 };
  const scanned = { ...older, binder: 'blue', addedAt: 200 };
  state.collection.binders.push({ id: 'blue', name: 'Blue' });
  state.collection.items.push(scanned, older);
  state.decksIndex.push({ id: 'a', name: 'Deck', cards: [card] });
  for (const [deckSet, unfiledSet] of [['tst', 'tst'], ['other', 'tst'], ['other', 'other']]) {
    card.set = deckSet;
    older.set = unfiledSet;
    assert.equal(context.computePlaying()[0]._collectionItem, older);
    assert.equal(context.collectionUnsortedItems().length, 0);
    assert.equal(context.collectionLocationCount(context.collectionCardLocations(card)), 2);
  }
  context.changeCollectionPrinting(scanned, { ...card, _foilPick: true });
  assert.equal(state.collection.items.length, 2);
  assert.equal(older.qty, 1);
});

test('a different loose printing never displaces a physical deck’s exact match', async () => {
  const { context, state } = await setup();
  const card = fixture();
  const exact = { name: card.name, set: 'tst', cn: '1', qty: 1, binder: 'blue' };
  const loose = { name: card.name, set: 'other', cn: '5', qty: 1 };
  state.collection.binders.push({ id: 'blue', name: 'Blue' });
  state.collection.items.push(exact, loose);
  state.decksIndex.push({ id: 'a', name: 'Deck', cards: [card] });
  assert.equal(context.computePlaying()[0]._collectionItem, exact);
  assert.equal(context.collectionUnsortedItems()[0], loose);
  context.changeCollectionPrinting(exact, { ...card, set:'new', collector_number:'12' });
  assert.equal(context.computePlaying()[0].set, 'tst');
  assert.equal(context.collectionUnsortedItems()[0], loose);
  assert.equal(context.collectionLocationCount(context.collectionCardLocations(card)), 3);
});

test('Named wants share totals, retain earlier manual entries, and never dismiss proxies on removal', async () => {
  const { context, state } = await setup();
  state.collection.wantLists = [{id:'a',name:'Cube'}, {id:'b',name:'Gifts'}];
  state.decksIndex.push({id:'d', name:'Modern', format:'modern', cards:[{...fixture(), proxy:true}]});
  context.addManualWant(fixture('Manual'));
  for (const id of ['a','b']) {
    for (const name of ['Manual','Adept','Wishlist']) context.addManualWant(fixture(name),'want-list:'+id);
  }
  assert.equal(context.computeWants().length,3);
  assert.equal(context.computeWants('__proxies__').length,1);
  assert.equal(context.computeWants('want-list:a').length,3);
  assert.equal(context.computeWants('want-list:b').length,3);
  assert.equal(context.computeWants().find(row=>row.name==='Adept').qty,1);
  for (const id of ['a','b']) {
    state.colFilter = {binder:'want-list:'+id};
    context.dismissWantedCards(['Adept','Wishlist','Manual']);
    assert.equal(context.computeWants(state.colFilter.binder).length,0);
  }
  assert.equal(context.computeWants().length,2);
  assert.equal(context.computeWants('__proxies__').length,1);
  assert.equal(state.collection.wantsManual[0].name,'Manual');
  assert.equal(state.collection.items.length,0);
});
