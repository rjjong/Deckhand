import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import combos from '../shared/deck-combos.cjs';
import brackets from '../shared/commander-bracket.cjs';
import { buildCatalog } from '../scripts/build-deck-combos.mjs';

const rows = (...names) => names.map(name => ({ name }));
test('the published catalog resolves actual two-card combos and preserves higher brackets', () => {
  const data = JSON.parse(gunzipSync(readFileSync('assets/combos/deck-combos.json.gz')));
  assert.ok(data.count > 120000);
  const find = combos.createComboIndex(data);
  const pair = rows('Exquisite Blood','Sanguine Bond');
  const matches = find(pair,[],true,true);
  assert.equal(matches.length,1);
  assert.match(matches[0].result,/Infinite lifegain/);
  assert.equal(find(pair.slice(1),[]).length,0);
  assert.equal(find([...pair,...pair],[]).length,1);
  assert.equal(find(rows('Time Warp'), rows('Emeritus of Abundance'),true,true).length,1);
  const facts = () => ({text:'',tags:[]});
  assert.equal(brackets.bracketFromCards(pair, facts, matches).estimate,4);
  assert.equal(brackets.bracketFromCards([...pair,{name:'Winter Orb'}], facts, matches).estimate,5);
});

test('bulk import keeps longer recipes, commander requirements and separate copies for templates', async () => {
  const piece = (name,quantity=1,mustBeCommander=false) => ({card:{name},quantity,mustBeCommander});
  const base = {id:'1-2',status:'OK',legalities:{commander:true},produces:[{feature:{name:'Infinite mana'}}],
    uses:[piece('First',1,true),piece('Second')],requires:[]};
  const variants = [base,{...base,id:'1-2-3-4',uses:[...base.uses,piece('Third',2),piece('Fourth')]},
    {...base,id:'1--4',uses:[piece('First')],requires:[{template:{id:4,name:'A creature'},quantity:1}]}];
  const bytes = Buffer.from(JSON.stringify({variants,aliases:[{id:'100',variant:null}]}));
  const data = await buildCatalog([bytes.subarray(0,51),bytes.subarray(51)],async()=>new Map([[4,['First','Third']]]));
  const find = combos.createComboIndex(data);
  assert.equal(find(rows('First','Second'),[]).length,0);
  assert.equal(find(rows('First','First'),[]).length,1);
  const leaders = rows('First');
  assert.equal(find(rows('Second','Third','Fourth'),leaders).length,2);
  const main=rows('Second','Third','Third','Fourth');
  assert.deepEqual(find(main,leaders).map(m=>m.cards.length),[2,2,5]);
  assert.equal(find(main,leaders,true,true).length,2);
});
