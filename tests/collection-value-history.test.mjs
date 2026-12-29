import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const sources = await Promise.all(
  [
    'shared/sync-records.cjs',
    'src/services/price-history.js',
    'src/features/prices-and-rules.js',
    'src/services/collection-storage.js',
    'src/services/sync-reports.js',
    'src/services/collection-database.js',
    'src/pages/collection/index.js',
  ].map((path) => readFile(new URL('../' + path, import.meta.url), 'utf8')),
);

function setup() {
  let now = Date.parse('2026-11-23T12:00:00Z');
  const stored = new Map(),
    timers = new Map();
  let timerId = 0;
  class ClockDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now]));
    }
    static now() {
      return now;
    }
  }
  const state = { screen: 'search', collection: { items: [], binders: [], wantsManual: [] } };
  const context = vm.createContext({
    state,
    Date: ClockDate,
    LS_PREFIX: 'test:',
    nativeStorageGet: (key) => stored.get(key) || null,
    window: { addEventListener() {} },
    localStorage: { getItem: (k) => stored.get(k) || null, setItem: (k, v) => stored.set(k, v) },
    setTimeout: (fn) => {
      timers.set(++timerId, fn);
      return timerId;
    },
    clearTimeout: (id) => timers.delete(id),
    reconcilePlayingOwnership: () => [],
    _syncQuiet: 0,
  });
  sources.forEach((source) => vm.runInContext(source, context));
  return {
    context,
    state,
    stored,
    nextDay: () => {
      now += 86400000;
    },
    history: (key = '__col:all') => JSON.parse(JSON.stringify(context.priceHistOf(key))),
    flush: () => {
      for (const fn of timers.values()) fn();
      timers.clear();
    },
  };
}

test('daily collection snapshots count owned copies, including unpriced cards, and exclude basics and wants', () => {
  const s = setup();
  s.state.collection.items = [
    { name: 'Adept', qty: 3, eur: 2 },
    { name: 'Adept', qty: 2, eur: 4, binder: 'blue', foil: true },
    { name: 'Unpriced relic' },
    { name: 'Snow-Covered Island', qty: 12, eur: 1 },
    { name: 'Plains', qty: 40, eur: 0.1 },
  ];
  s.state.collection.wantsManual.push({ name: 'Wanted card', qty: 5, eur: 10 });
  s.context.saveCollection();
  assert.deepEqual(s.history(), [['2026-11-23', 14, 6]]);
  s.state.collection.items[0].qty = 4;
  s.context.saveCollection();
  assert.deepEqual(s.history(), [['2026-11-23', 16, 7]]);
  s.nextDay();
  s.state.collection.items = [];
  s.context.saveCollection();
  assert.deepEqual(s.history(), [
    ['2026-11-23', 16, 7],
    ['2026-11-24', 0, 0],
  ]);
  s.flush();
  assert.deepEqual(JSON.parse(s.stored.get('test:collectionTrends'))['__col:all'], s.history());
});

test('legacy price-only points stay unknown and history migration preserves known counts and canonical dates', () => {
  const s = setup();
  s.stored.set(
    'test:priceHist',
    JSON.stringify({
      '__col:all': [
        ['2026-11-20', 10],
        ['2026-11-21', 12, 4],
      ],
      '__col:__all__': [
        ['2026-11-21', 99, 99],
        ['2026-11-22', 13, 5],
      ],
    }),
  );
  s.state.collection.items = [{ name: 'Adept', qty: 6 }];
  s.context.recordCollectionTotal(15);
  assert.deepEqual(s.history(), [
    ['2026-11-20', 10],
    ['2026-11-21', 12, 4],
    ['2026-11-22', 13, 5],
    ['2026-11-23', 15, 6],
  ]);
  assert.deepEqual(s.history('__col:__all__'), []);
  s.context.notePrice('__col:all', 16);
  assert.deepEqual(s.history().at(-1), ['2026-11-23', 16, 6]);
});

test('card prices retain 30 daily points while collection history keeps earlier months for account sync', () => {
  const s = setup();
  s.context.notePrice('Adept', 2);
  assert.deepEqual(s.history('adept'), [['2026-11-23', 2]]);
  for (let i = 0; i < 35; i++) {
    s.context.notePrice('__col:all', i, true, i * 2);
    s.context.notePrice('Adept', i + 1);
    s.nextDay();
  }
  assert.equal(s.history().length, 35);
  assert.equal(s.history()[0][2], 0);
  assert.equal(s.history().at(-1)[2], 68);
  assert.equal(s.history('adept').length, 30);
});

test('migrated history seeds missing account dates without overwriting newer cloud snapshots', () => {
  const s = setup();
  const metadata = { 'collection-trend:2026-11-20:__col%3Aall': { t: 100 } };
  s.context.syncMeta = () => metadata;
  s.context.syncSaveMeta = () => {};
  s.stored.set(
    'test:priceHist',
    JSON.stringify({
      '__col:all': [
        ['2026-11-20', 10],
        ['2026-11-21', 12, 4],
      ],
    }),
  );
  s.context.collectionTrendHistory();
  assert.equal(metadata['collection-trend:2026-11-20:__col%3Aall'].t, 100);
  assert.equal(metadata['collection-trend:2026-11-21:__col%3Aall'].t, 0.5);
});

test('an inventory edit preserves a different day saved by another tab since the last read', () => {
  const s = setup();
  s.context.notePrice('__col:all', 10, true, 3);
  s.stored.set(
    'test:collectionTrends',
    JSON.stringify({
      '__col:all': [
        ['2026-11-22', 8, 2],
        ['2026-11-23', 10, 3],
      ],
    }),
  );
  s.context.notePrice('__col:all', 12, true, 4);
  assert.deepEqual(s.history(), [
    ['2026-11-22', 8, 2],
    ['2026-11-23', 12, 4],
  ]);
});
