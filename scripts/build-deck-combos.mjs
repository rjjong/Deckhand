// EDHREC's combo data is powered by Commander Spellbook. Stream the public
// bulk feed instead of scraping individual pages or uploading private decks.
import { createReadStream } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { jsonArrayItems } from './build-bulk.mjs';
import { resolveTemplates } from './combo-templates.mjs';

export async function buildCatalog(stream, resolve = resolveTemplates) {
  const names = new Map(), effects = new Map(), templates = new Map(), variants = [], frequency = [];
  function intern(map,value) {
    if (!map.has(value)) map.set(value,map.size);
    return map.get(value);
  }
  for await (const v of jsonArrayItems(stream)) {
    if (!v.uses) continue; // An aliases table follows the variants.
    if (!v.uses.length || !/^[0-9-]+$/.test(v.id)) throw Error('Invalid Spellbook variant');
    const slots = [];
    let mask = 0;
    function append(piece,index) {
      for (let n=0;n<piece.quantity;n++) {
        if (piece.mustBeCommander) mask |= 1 << slots.length;
        slots.push(index);
      }
    }
    for (const piece of v.uses) {
      const index = intern(names,piece.card.name);
      frequency[index] = (frequency[index] || 0)+1;
      append(piece,index);
    }
    for (const piece of v.requires) {
      templates.set(piece.template.id,piece.template);
      append(piece,-piece.template.id);
    }
    const result = v.produces.map(p=>p.feature.name).join(' · ');
    const status = v.status !== 'OK' ? 'example' : v.legalities.commander ? 'ok' : 'banned';
    variants.push([v.id,intern(effects,result),mask,status,slots]);
  }
  const replacements = await resolve(templates.values());
  const pools = {};
  for (const {id,name} of templates.values()) {
    pools[id] = {name, cards:(replacements.get(id)||[]).map(s=>intern(names,s))};
  }
  // Store each variant once under its least frequent required card.
  // Rows are id, effect, commander bit mask, status and required card indexes.
  // Negative indexes mean interchangeable pieces in the corresponding pool.
  const groups = {};
  for (const [id,effect,mask,status,slots] of variants) {
    const key = slots.reduce((best,n)=>n>=0 && frequency[n]<frequency[best] ? n : best);
    (groups[key] ??= []).push([id,effect,mask,status,...slots].join(' '));
  }
  for (const key of Object.keys(groups)) groups[key]=groups[key].join('\n');
  return {count:variants.length,names:[...names.keys()],effects:[...effects.keys()],pools,groups};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = 'https://json.commanderspellbook.com/variants.json';
  const file = 'assets/combos/deck-combos.json.gz';
  const input = process.argv[2] ? createReadStream(process.argv[2]) : await fetch(url).then(response=>{
    if (!response.ok) throw Error('Spellbook HTTP '+response.status);
    return response.body;
  });
  const result = await buildCatalog(input);
  const pools = Object.values(result.pools).filter(p=>p.cards.length);
  if (result.count<120000 || pools.length<150) throw Error('Incomplete combo catalog, keeping previous version');
  await mkdir('assets/combos',{recursive:true});
  await writeFile(file+'.tmp',gzipSync(JSON.stringify(result),{level:9}));
  await rename(file+'.tmp',file);
  console.log(result.count,'variants,',pools.length,'resolved templates');
}
