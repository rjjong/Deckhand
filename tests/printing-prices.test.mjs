import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { refreshPrintingPrices } from '../scripts/printing-prices.mjs';

test('daily printing prices retain both finishes and survive incomplete refreshes',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'printing-prices-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let date='2025-01-01',rows=[{id:'one',prices:{eur:'2.13',eur_foil:'3.74'}}];
  const fetcher=async url=>url.endsWith('bulk-data')?Response.json({data:[
    {type:'oracle_cards'},{type:'rulings'},{type:'default_cards',updated_at:date,download_uri:'https://example.test/data'}
  ]}):Response.json(rows);
  const read=async()=>gunzipSync(await readFile(join(dir,'printing-prices.tsv.gz'))).toString();
  await refreshPrintingPrices(dir,fetcher,1);
  date='2025-01-02';
  rows[0].prices={eur:'1.23'};
  await refreshPrintingPrices(dir,fetcher,1);
  const second=await read();
  assert.equal(second,'2025-01-02\t2025-01-01\none\t123\t0\t213\t374');
  date='2025-01-03';
  rows=[];
  await assert.rejects(refreshPrintingPrices(dir,fetcher,1));
  assert.equal(await read(),second);
});
