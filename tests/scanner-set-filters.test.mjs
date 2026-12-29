import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scannerAllowedRows,
  scannerSetFiltersValid,
} from '../assets/scanner/collectorvision/set-filters.mjs';
import { BrowserCatalogV2 as ServerCatalog } from '../server/scanner/vendor/collectorvision-catalog-v2.mjs';
import { BrowserCatalogV2 as LocalCatalog } from '../assets/scanner/collectorvision/catalog-v2.mjs';
import { scannerFixture } from './fixtures/scanner-catalog.mjs';
import { createRequire } from 'node:module';
const { syncRecordValid, syncProjectStorage, syncRestoreStorage } = createRequire(import.meta.url)(
  '../shared/sync-records.cjs',
);

function fixture(Catalog) {
  const base = scannerFixture();
  const sets = [
    ['plst', 'The List'],
    ['pm20', 'Core Set 2020 Promos'],
    ['m20', 'Core Set 2020'],
    ['ulst', 'The List (Unfinity Foil Edition)'],
    ['sld', 'Secret Lair Drop'],
  ];
  return new Catalog({
    ...base,
    records: sets.map(([set, set_name], i) => ({
      ...base.records[0],
      id: 'printing-' + i,
      metadata: { set, set_name, promo: true },
    })),
    embeddings: Uint16Array.from(sets.flatMap((_, i) => [0x3c00 - i * 8, ...Array(127).fill(0)])),
    metadataLoaded: true,
  });
}
const query = Float32Array.from([1, ...Array(127).fill(0)]);
test('server and local matching rank allowed printings rather than rejecting a winning excluded printing', () => {
  for (const Catalog of [ServerCatalog, LocalCatalog]) {
    const catalog = fixture(Catalog);
    const match = (filters) =>
      catalog.searchRecords(query, 1, scannerAllowedRows(catalog, filters))[0]?.card_id;
    assert.equal(match(), 'printing-2');
    assert.equal(match({ excludeTheList: false }), 'printing-0');
    assert.equal(match({ excludePromoSets: false }), 'printing-1');
    assert.equal(match({ excludedSets: ['m20'] }), 'printing-4');
    assert.equal(match({ excludedSets: ['m20', 'sld'] }), undefined);
    assert.equal(catalog.records.length, 5, 'filtering preserves the complete catalog');
    assert.equal(match(), 'printing-2', 'one user’s filters cannot affect another user');
    assert.throws(() => catalog.searchRecords(query, 1, new Uint8Array(1)), /allowedRows/);
  }
});
test('masks are reused and rebuilt for catalog metadata updates', () => {
  const catalog = fixture(ServerCatalog);
  assert.equal(
    scannerAllowedRows(catalog, { excludedSets: ['m20', 'sld'] }),
    scannerAllowedRows(catalog, { excludedSets: ['sld', 'm20'] }),
  );
  const next = fixture(ServerCatalog);
  assert.notEqual(scannerAllowedRows(catalog), scannerAllowedRows(next));
  assert.equal(
    scannerAllowedRows(next)[2],
    1,
    'promo flag on a regular set does not exclude that set',
  );
});
test('request and sync validation reject malformed or unbounded set filters', () => {
  for (const filters of [
    undefined,
    {},
    { excludeTheList: false, excludePromoSets: true, excludedSets: ['pm20'] },
  ])
    assert.equal(scannerSetFiltersValid(filters), true);
  for (const filters of [
    null,
    [],
    'm20',
    { extra: true },
    { excludeTheList: 'false' },
    { excludedSets: ['../../secret'] },
    { excludedSets: Array(1001).fill('m20') },
  ])
    assert.equal(scannerSetFiltersValid(filters), false);
  for (const key of ['scannerExcludeTheList', 'scannerExcludePromoSets']) {
    assert.equal(syncRecordValid('setting:' + key, 'false'), true);
    assert.equal(syncRecordValid('setting:' + key, '"false"'), false);
  }
  assert.equal(syncRecordValid('setting:scannerExcludedSets', '["m20","pm20"]'), true);
  assert.equal(syncRecordValid('setting:scannerExcludedSets', '["../secret"]'), false);
  const settings = {
    scannerExcludeTheList: false,
    scannerExcludePromoSets: true,
    scannerExcludedSets: ['m20', 'pm20'],
  };
  const records = syncProjectStorage('settings:app', JSON.stringify(settings));
  assert.deepEqual(JSON.parse(syncRestoreStorage('settings:app', records)), settings);
});

test('ghost scans rank booster printings including eligible inserts and card backs', async () => {
  const {boosterPool} = await import('../server/scanner/booster-pools.mjs');
  const pool = boosterPool('otj');
  const catalog = {records:[
    ['otj','4f8dc511-e307-4412-bb79-375a6077312d'],
    ['otj','ddec615b-537a-4fef-a2a7-9bdf74c0192a'],
    ['otp','fbd897e0-0f6b-4a35-9f33-a16d85ddfad8'],
    ['spg','11130547-391b-4fe7-8821-ef9514f6073f'],
    ['spg','3d5073a2-4839-4f33-bda4-6f0a98d3739b'],
    ['otj','4f8dc511-e307-4412-bb79-375a6077312d_back'],
    ['new','unlisted']
  ].map(([set,id])=>({metadata:{set},id}))};
  const filter={boosterSet:'otj',excludedSets:['otj','otp']};
  assert.ok(scannerSetFiltersValid(filter));
  for (const boosterSet of [123,'OTJ','../xyz','a'.repeat(11)])
    assert.equal(scannerSetFiltersValid({boosterSet}),false);
  assert.deepEqual([...scannerAllowedRows(catalog,filter,pool)],[1,0,1,1,0,1,0]);
  assert.deepEqual([...scannerAllowedRows(catalog,{boosterSet:'new'})],[0,0,0,0,0,0,1]);
  assert.deepEqual([...scannerAllowedRows(catalog)],[1,1,1,1,1,1,1]);
});
