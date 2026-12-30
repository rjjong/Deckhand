import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { currentLibraryFormat, downloadLibrary } from '../scripts/download-library.mjs';

test('full library publishes compressed cards and rulings and keeps the cache on refresh failure', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'deckhand-library-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let fail = false;
  const requests = [];
  const fetchImpl = async url => {
    requests.push(url);
    if (url.endsWith('/bulk-data')) return Response.json({ data: [
      { type: 'oracle_cards', download_uri: 'https://example.test/cards.jsonl', updated_at: '2026-11-01' },
      { type: 'rulings', download_uri: 'https://example.test/rulings.jsonl' }
    ] });
    if (fail) return new Response('unavailable', { status: 503 });
    if (url.endsWith('/cards.jsonl')) return new Response(Array.from({ length: 1001 }, (_, i) => JSON.stringify({
      id: 'card-' + i, name: 'Card ' + i, oracle_id: 'oracle-' + i, type_line: 'Creature', layout: 'normal'
    })).join('\n'));
    if (url.endsWith('/rulings.jsonl')) return new Response(Array.from({ length: 101 }, (_, i) => JSON.stringify({
      oracle_id: 'oracle-' + i, comment: 'Official ruling ' + i, published_at: '2026-11-01'
    })).join('\n'));
    throw new Error('Unexpected URL: ' + url);
  };
  const result = await downloadLibrary({ directory, fetchImpl, log() {} });
  assert.equal(result.sample, false);
  assert.equal(result.oracle.count, 1001);
  assert.equal(result.rulings.count, 101);
  assert.equal(requests.length, 3);
  const path = join(directory, 'oracle-slim.jsonl.gz');
  const previous = await readFile(path);
  const cards = gunzipSync(previous).toString().trim().split('\n').map(JSON.parse);
  assert.equal(cards.length, 1001);
  assert.equal(cards[0].n, 'Card 0');
  const stale = {...result, oracle:{...result.oracle,sourceUpdatedAt:'2026-10-01'},tags:{cards:45}};
  const refreshed = await downloadLibrary({directory, fetchImpl, previous:stale,log(){}});
  assert.deepEqual(refreshed.tags,stale.tags);
  const before = requests.length;
  await downloadLibrary({directory, fetchImpl, previous:refreshed,log(){}});
  assert.equal(requests.length,before+1);
  fail = true;
  await assert.rejects(downloadLibrary({ directory, fetchImpl, log() {} }), /HTTP 503/);
  assert.deepEqual(await readFile(path), previous);
  assert.equal((await readdir(directory)).some(name => name.startsWith('.library-')), false);
});

test('a paper printing replaces an MTGO or Un-set representative, even on an unchanged source date', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'deckhand-paper-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const date = '2026-12-30';
  const source = ['oracle_cards', 'default_cards', 'rulings'].map(type => ({
    type, download_uri: 'https://example.test/' + type, updated_at: date,
  }));
  const regular = Array.from({length: 1000}, (_, i) => ({
    name: 'Card ' + i, id: 'print-' + i, oracle_id: 'oracle-' + i, games: ['paper'],
  }));
  const pit = { name:'Spawning Pit', oracle_id:'pit', type_line:'Artifact', legalities:{commander:'legal'} };
  const saw = { name:'Saw in Half', oracle_id:'saw', legalities:{commander:'legal'} };
  const cards = [...regular,
    {...pit, id:'online', digital:true, games:['mtgo']},
    {...saw, id:'unfinity', set:'unf'},
    {name:'Un-set original', id:'un', oracle_id:'un', set:'unh', legalities:{commander:'not_legal'}},
    {name:'Only digital', id:'arena', oracle_id:'arena', games:['arena']},
    {name:'Spawn', id:'spawn', oracle_id:'token', layout:'token'},
  ];
  const prints = [...cards,
    {...pit, id:'old', set:'dst', released_at:'2004-02-06'},
    {...pit, id:'paper', set:'j22', collector_number:'136', released_at:'2022-12-02'},
    {...pit, id:'prize', oversized:true, released_at:'2025-01-01'},
    {...pit, id:'digital', digital:true, released_at:'2026-01-01'},
    {...saw, id:'reprint', set:'blc'},
    {name:'Un-set original', id:'new-art', oracle_id:'un', set:'ulst', legalities:{commander:'not_legal'}},
    {...regular[0], id:'other-edition'},
  ];
  let response = () => Response.json(prints);
  let requests = 0;
  const fetchImpl = async url => {
    if (url.endsWith('bulk-data')) return Response.json({data:source});
    if (url.endsWith('oracle_cards')) return Response.json(cards);
    if (url.endsWith('default_cards')) { requests++; return response(); }
    if (url.endsWith('rulings')) return Response.json(regular.slice(0,100).map(c=>({...c,comment:'Test ruling'})));
    throw Error('Unexpected URL ' + url);
  };
  const previous = { oracle: { count:1000, sourceUpdatedAt:date, searchFields:true } };
  const build = prior => downloadLibrary({directory, fetchImpl, previous:prior, log(){}});
  assert.ok(!currentLibraryFormat(previous));
  const manifest = await build(previous);
  assert.ok(currentLibraryFormat(manifest));
  assert.ok(!currentLibraryFormat({oracle:{...manifest.oracle,paperPrintings:true}}));
  const path = join(directory, 'oracle-slim.jsonl.gz');
  const before = await readFile(path);
  const rows = gunzipSync(before).toString().trim().split('\n').map(JSON.parse);
  assert.equal(manifest.oracle.count, 1003);
  assert.equal(new Set(rows.map(c=>c.o)).size, rows.length);
  assert.equal(rows.find(c=>c.o==='oracle-0').id, 'print-0');
  assert.equal(rows.find(c=>c.o==='pit').id,'paper');
  assert.equal(rows.find(c=>c.o==='saw').id,'reprint');
  assert.equal(rows.find(c=>c.o==='un').id,'un');
  assert.equal(rows.find(c=>c.o==='pit').lg,'legal');
  assert.equal(await build(manifest),manifest);
  assert.equal(requests,1);
  source[1].updated_at = '2026-12-31';
  response = () => new Response('unavailable', {status:503});
  await assert.rejects(build(manifest), /HTTP 503/);
  response = () => Response.json(regular.map(c => ({...c, oracle_id:'one-card'})));
  await assert.rejects(build(manifest), /Incomplete Default Cards/);
  assert.deepEqual(await readFile(path),before);
  assert.deepEqual(JSON.parse(await readFile(join(directory,'bulk-meta.json'),'utf8')),manifest);
});
