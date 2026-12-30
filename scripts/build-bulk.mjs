#!/usr/bin/env node
/* ============================================================
   Weekly Scryfall bulk trimmer — Deckhand MTG
   ============================================================
   Runs on GitHub Actions (see .github/workflows/bulk-data.yml).
   Downloads the official Oracle Cards, Default Cards and Rulings bulk files,
   keeps only the fields the app uses, and writes three files
   into OUT_DIR (copy these into the server's DATA_DIR):

     oracle-slim.jsonl.gz    one trimmed card per line
     rulings-slim.jsonl.gz   one {o, r:[{d,c}]} line per oracle_id
     bulk-meta.json          tiny manifest the app can poll cheaply

   The phone never touches the raw 148 MB — all trimming happens
   on GitHub's machines, and Scryfall sees ONE download a week.

   Run with --prices (or BULK_MODE=prices) and it does something much
   smaller instead: it streams the Default Cards bulk file, which holds
   EVERY printing, and writes the cheapest paper euro price per card name:

     prices-slim.tsv.gz      "name<TAB>eur" per line, ~300 KB
     prices-meta.json        when it was built, and how many names

   That mode runs daily. It is the same arithmetic the app does when it
   asks Scryfall itself — cheapest prices.eur across non-digital prints —
   so a deck total is right without a single request from the phone.

   Field legend for oracle-slim lines (absent = empty/false):
     n  name                id  scryfall id (drives image URLs)
     o  oracle_id           mc  mana_cost        mv cmc
     tl type_line           ot  oracle_text
     c  colors "WU"         ci  color_identity "WUB"
     kw keywords []         pm  produced_mana "WUBRGC"
     pw power               tg  toughness        ly layout
     st set code            cn  collector_number
     sn set_name            r   rarity
     lg legalities.commander ('legal' | 'banned' | 'not_legal' | 'restricted')
     lx the other formats, one letter each in the order of LX_FORMATS
        (standard, pauper, modern, legacy, vintage, paupercommander, duel,
        predh, premodern): l legal, b banned, r restricted, n not legal --
        e.g. "nllllnlnn". Lets the phone judge those decks, and filter the
        collection and search by them, offline -- like it already does
        Commander with lg.
     eur cheapest of prices.eur / eur_foil   eurf prices.eur_foil
     rk edhrec_rank         gc  1 when game_changer
     f  card_faces, each {name, mc, tl, ot, c, pw, tg}
   ============================================================ */
import { createGunzip, createGzip, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { writeFile, readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import readline from 'node:readline';
import { StringDecoder } from 'node:string_decoder';

const UA = { headers: { 'User-Agent': 'Deckhand-bulk/1.1 (self-hosted)', 'Accept': '*/*' } };
const OUT_DIR = process.env.OUT_DIR || '.';

/* ---- the official index tells us today's download URLs ---- */
export async function bulkIndex(fetchImpl){
  const f = fetchImpl || fetch;
  const r = await f('https://api.scryfall.com/bulk-data', UA);
  if(!r.ok) throw new Error('bulk-data index: HTTP ' + r.status);
  const d = await r.json();
  const by = {};
  (d.data || []).forEach(x => { by[x.type] = x; });
  if(!by.oracle_cards || !by.rulings) throw new Error('bulk-data index is missing oracle_cards or rulings');
  // Oracle Tags is optional — Scryfall added it recently and may rename it.
  by._tags = by.oracle_tags || by['oracle-tags'] || by.otags || null;
  return by;
}

/* ---- find the download link, whatever Scryfall calls it today ----
   The index schema has drifted before (the JSONL migration). Try every
   plausible shape; if none fits, dump the whole entry into the log so
   the failing run documents the real schema for the next fix. */
export function downloadUrlOf(item){
  if(!item) return null;
  if(typeof item.jsonl_download_uri === 'string') return item.jsonl_download_uri;
  if(typeof item.download_uri === 'string') return item.download_uri;
  if(typeof item.download_url === 'string') return item.download_url;
  if(item.download_uris && typeof item.download_uris === 'object'){
    const vals = Object.values(item.download_uris).filter(v=>typeof v === 'string');
    const jsonl = vals.find(v=>v.includes('jsonl'));
    if(jsonl) return jsonl;
    if(vals.length) return vals[0];
  }
  if(Array.isArray(item.files)){
    for(const fl of item.files){
      if(!fl) continue;
      if(typeof fl.download_uri === 'string') return fl.download_uri;
      if(typeof fl.url === 'string') return fl.url;
      if(typeof fl.uri === 'string' && /^https?:/.test(fl.uri)) return fl.uri;
    }
  }
  return null;
}
export function requireDownloadUrl(item, label){
  const u = downloadUrlOf(item);
  if(u) return u;
  console.error(`Could not find a download link on the ${label} bulk entry.`);
  console.error('Here is the full entry Scryfall sent — this tells us their new schema:');
  console.error(JSON.stringify(item, null, 2));
  throw new Error(`No download link found for ${label} — see the entry dump above.`);
}

/* ---- stream any bulk download as one JSON object per yield ----
   Handles every shape Scryfall has served: a pretty-printed JSON
   array (one object per line with trailing commas), plain JSONL,
   raw bytes, Content-Encoding gzip (auto-undone by fetch), or a
   .gz payload (detected by magic bytes and gunzipped here). A
   compact single-line array is split on "},{" as a last resort. */
export async function* bulkLines(url, fetchImpl){
  const f = fetchImpl || fetch;
  const r = await f(url, UA);
  if(!r.ok || !r.body) throw new Error('bulk download: HTTP ' + r.status + ' for ' + url);
  let stream = Readable.fromWeb(r.body);
  const first = await new Promise((resolve, reject)=>{
    const onReadable = ()=>{ const b = stream.read(2); if(b !== null){ cleanup(); resolve(b); } };
    const onEnd = ()=>{ cleanup(); resolve(null); };
    const onErr = (e)=>{ cleanup(); reject(e); };
    const cleanup = ()=>{ stream.off('readable', onReadable); stream.off('end', onEnd); stream.off('error', onErr); };
    stream.on('readable', onReadable); stream.once('end', onEnd); stream.once('error', onErr);
  });
  if(first === null) return;
  stream.unshift(first);
  if(first.length >= 2 && first[0] === 0x1f && first[1] === 0x8b){
    const gz = createGunzip();
    stream.on('error', e=>gz.destroy(e));
    stream = stream.pipe(gz);
  }
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const raw of rl){
    let line = raw.trim();
    if(!line || line === '[' || line === ']') continue;
    if(line.endsWith(',')) line = line.slice(0, -1);
    if(line.startsWith('[')){
      // compact array on one line — parse it whole and yield each element
      // (defensive path; a naive text split would shatter nested card_faces)
      const arr = JSON.parse(line);
      for(const el of arr) if(el && typeof el === 'object') yield el;
      continue;
    }
    if(!line.startsWith('{')) continue;
    yield JSON.parse(line);
  }
}

/* ---- paper representatives for the shared search catalog ---- */
export function isPaperPrint(c){
  return !!c && !c.digital && !SKIP_LAYOUTS.has(c.layout) && (!Array.isArray(c.games) || c.games.includes('paper'));
}

// Keep in step with isSearchUnSet on the web and SEARCH_LEGAL on Android.
const unSet = c => /^(ugl|unh|ust|und|unf|punf|sunf)$/i.test(c.set);
function hiddenByEdition(c) {
  // Only switch editions when the printing is the reason a playable card
  // would be hidden. Keep the representative art of silver-bordered cards.
  return unSet(c) && (c.legalities?.commander === 'legal' || /[lr]/.test(legalityLetters(c.legalities)));
}

function printRank(c) {
  // Prefer a regular playable printing over an oversized prize or display copy.
  return [
    !unSet(c),
    !c.oversized && c.set_type !== 'memorabilia' && c.border_color !== 'gold',
    c.lang === 'en',
    !['placeholder', 'missing'].includes(c.image_status),
    !c.textless,
    c.released_at || '',
    c.id,
  ].join('|');
}

export async function pickPaperPrints(wanted, prints, minimum = 0){
  const best = new Map();
  const distinct = new Set();
  for await (const c of prints){
    if(!c?.id || !c.name || !c.oracle_id || !isPaperPrint(c)) continue;
    distinct.add(c.oracle_id);
    if(!wanted.has(c.oracle_id)) continue;
    const cur = best.get(c.oracle_id);
    if(!cur || printRank(c) > printRank(cur)) best.set(c.oracle_id, c);
  }
  // Many reprints of a few cards shouldn't let a truncated feed pass this check.
  if(distinct.size < minimum) throw new Error('Incomplete Default Cards download, keeping the previous catalog');
  return best;
}

// Oracle Cards may represent a paper card with an online-only printing (e.g.
// Spawning Pit). Resolve all such IDs in a single pass through Default Cards.
// Both catalog publishers must use the same selection and fail before publication
// if the printing feed is unavailable.
export async function* paperOracleCards(index, fetchImpl) {
  const wanted = new Set();
  const originals = new Map();
  let count = 0;
  for await (const card of bulkLines(requireDownloadUrl(index.oracle_cards, 'Oracle Cards'), fetchImpl)) {
    if (!card.id || !card.name || SKIP_LAYOUTS.has(card.layout)) continue;
    const paper = isPaperPrint(card);
    if (card.oracle_id && (!paper || hiddenByEdition(card))) {
      wanted.add(card.oracle_id);
      if (paper) originals.set(card.oracle_id, card);
    } else if (paper) {
      count++;
      yield trimCard(card);
    }
  }
  if (!wanted.size) return;
  const entry = index.default_cards || index['default-cards'];
  const prints = bulkLines(requireDownloadUrl(entry, 'Default Cards'), fetchImpl);
  const best = await pickPaperPrints(wanted, prints, Math.floor(count * .99));
  for (const id of wanted) {
    const replacement = best.get(id);
    // Keep an Un-set original when there is no conventional reprint. Players
    // can still find it by turning off the Un-set filter.
    const card = replacement && !unSet(replacement) ? replacement : originals.get(id) || replacement;
    if (card) yield trimCard(card);
  }
}

/* ---- trimming ---- */
const SKIP_LAYOUTS = new Set(['art_series', 'token', 'double_faced_token', 'emblem']);

export function trimFace(fc){
  const o = { name: fc.name };
  if(fc.mana_cost) o.mc = fc.mana_cost;
  if(fc.type_line) o.tl = fc.type_line;
  if(fc.oracle_text) o.ot = fc.oracle_text;
  if(fc.colors && fc.colors.length) o.c = fc.colors.join('');
  if(fc.power != null) o.pw = fc.power;
  if(fc.toughness != null) o.tg = fc.toughness;
  return o;
}

export function trimCard(c){
  if(!c || !c.name || !c.id) return null;
  if(c.digital) return null;                       // never selectable in the app
  if(SKIP_LAYOUTS.has(c.layout)) return null;
  const eur  = c.prices && c.prices.eur  != null ? Number(c.prices.eur)      : null;
  const eurf = c.prices && c.prices.eur_foil != null ? Number(c.prices.eur_foil) : null;
  const cheapest = (eur != null && eurf != null) ? Math.min(eur, eurf) : (eur != null ? eur : eurf);
  const o = { n: c.name, id: c.id, o: c.oracle_id };
  if(c.mana_cost) o.mc = c.mana_cost;
  o.mv = c.cmc || 0;
  o.tl = c.type_line || '';
  if(c.oracle_text) o.ot = c.oracle_text;
  if(c.colors && c.colors.length) o.c = c.colors.join('');
  if(c.color_identity && c.color_identity.length) o.ci = c.color_identity.join('');
  if(c.keywords && c.keywords.length) o.kw = c.keywords;
  if(c.produced_mana && c.produced_mana.length) o.pm = c.produced_mana.join('');
  if(c.power != null) o.pw = c.power;
  if(c.toughness != null) o.tg = c.toughness;
  if(c.loyalty != null) o.lo = c.loyalty;
  if(c.artist) o.ar = c.artist;
  if(c.flavor_text) o.ft = c.flavor_text;
  if(c.layout) o.ly = c.layout;
  if(c.set) o.st = c.set;
  if(c.collector_number) o.cn = c.collector_number;
  if(c.set_name) o.sn = c.set_name;
  if(c.rarity) o.r = c.rarity;
  if(c.legalities && c.legalities.commander) o.lg = c.legalities.commander;
  if(c.legalities){ const lx = legalityLetters(c.legalities); if(lx) o.lx = lx; }
  if(cheapest != null && !Number.isNaN(cheapest)) o.eur = cheapest;
  if(eurf != null && !Number.isNaN(eurf)) o.eurf = eurf;
  if(c.edhrec_rank) o.rk = c.edhrec_rank;
  if(c.game_changer) o.gc = 1;
  if(c.card_faces && c.card_faces.length) o.f = c.card_faces.map(trimFace);
  return o;
}

/* The constructed formats the app builds, in the fixed order of the lx field. */
export const LX_FORMATS = ['standard', 'pauper', 'modern', 'legacy', 'vintage', 'paupercommander', 'duel', 'predh', 'premodern'];
const LX_LETTER = { legal: 'l', banned: 'b', restricted: 'r', not_legal: 'n' };
export function legalityLetters(leg){
  if(!leg) return '';
  const s = LX_FORMATS.map(f=>LX_LETTER[leg[f]] || 'n').join('');
  return /^n+$/.test(s) ? '' : s;   // never legal anywhere: leave the field out
}
import { publishOracleTags } from './oracle-tags.mjs';

/* ---- stream a GIANT JSON array without ever holding it whole ----
   Commander Spellbook's variants.json is bigger than Node's maximum
   string (the 0x1ffffe8 crash) — so this walks the byte stream and
   yields one top-level array element at a time: quote/escape-aware,
   multibyte-safe, constant memory. */
export async function* jsonArrayItems(stream){
  const dec = new StringDecoder('utf8');
  let buf = '', pos = 0, inStr = false, esc = false;
  let inArr = false, arrDepth = 0;     // the FIRST array is the one we want —
  let objDepth = 0, objStart = -1;     // variants.json wraps it in an object
  for await (const chunk of stream){
    buf += dec.write(chunk);
    while(pos < buf.length){
      const ch = buf[pos];
      if(inStr){
        if(esc) esc = false;
        else if(ch === '\\') esc = true;
        else if(ch === '"') inStr = false;
      }else if(ch === '"'){ inStr = true; }
      else if(!inArr){
        if(ch === '[') inArr = true;               // found the array — everything before was wrapper
      }else if(objStart < 0){
        if(ch === '{'){ objStart = pos; objDepth = 1; }
        else if(ch === '[') arrDepth++;
        else if(ch === ']'){ if(arrDepth > 0) arrDepth--; else inArr = false; }
      }else{
        if(ch === '{') objDepth++;
        else if(ch === '}'){
          objDepth--;
          if(objDepth === 0){
            yield JSON.parse(buf.slice(objStart, pos + 1));
            buf = buf.slice(pos + 1); pos = -1; objStart = -1;
          }
        }
      }
      pos++;
    }
    // Constant memory: the state machine survives buffer wipes, so anything
    // between objects (wrapper keys, separators) can be dropped freely.
    if(objStart < 0 && buf.length > 4096){ buf = ''; pos = 0; }
    else if(objStart > 0){ buf = buf.slice(objStart); pos -= objStart; objStart = 0; }
  }
}
/* One Commander Spellbook variant, trimmed — or null when unusable:
   template combos (arbitrary extra cards), wrong sizes, or non-commander. */
export function comboRecordOf(v){
  if(!v || typeof v !== 'object') return null;
  if(Array.isArray(v.requires) && v.requires.length) return null;
  if(v.status && String(v.status).toUpperCase() !== 'OK') return null;
  const nm = (v.uses || []).map(u=>u && u.card && u.card.name).filter(Boolean);
  if(nm.length < 2 || nm.length > 4) return null;
  const leg = v.legalities || v.legal || null;
  if(leg && leg.commander === false) return null;
  const r = (v.produces || []).map(p=>(p && ((p.feature && p.feature.name) || p.name)) || '').filter(Boolean).join(' · ');
  return { nm, r, i: v.identity || '' };
}
export function groupRuling(map, r){
  if(!r || !r.oracle_id || !r.comment) return;
  let a = map.get(r.oracle_id);
  if(!a){ a = []; map.set(r.oracle_id, a); }
  a.push({ d: r.published_at || '', c: r.comment });
}

/* Writes the file and returns a fingerprint of its CONTENT (not of the gzip,
   whose bytes drift with the compressor). A rebuild that produces the same
   data keeps the same fingerprint, so its stamp does not move and no phone
   downloads it again. */
async function writeJsonlGz(path, lines){
  const h = createHash('sha1');
  const tapped = (function*(){ for(const l of lines){ h.update(l); yield l; } })();
  await pipeline(Readable.from(tapped), createGzip({ level: 9 }), createWriteStream(path));
  return h.digest('hex');
}

/* ---- what has to be rebuilt this run ----
   The standalone builder refreshes rulings and tags monthly. The production
   service also checks the Oracle Tags bulk feed daily.
   Legality is not in this list at all: it comes from the
   official ban list the app fetches itself every 24 hours, and from the
   legality field inside the card file. It never waited on this build. */
const MONTHLY_DAYS = 28;
const NOW_ISO = new Date().toISOString();

async function readPrevMeta(){
  try{ return JSON.parse(await readFile(`${OUT_DIR}/bulk-meta.json`, 'utf-8')); }
  catch(e){ return null; }
}
async function fileExists(p){
  try{ await readFile(p); return true; }catch(e){ return false; }
}
/* Due when: forced, never built, the previous file is gone, or the stamp is
   older than a month. Anything unclear counts as due -- the cheap mistake is
   rebuilding something that did not need it. */
export function monthlyDue(prevSection, fileThere, force, now){
  if(force) return true;
  if(!fileThere) return true;
  const built = prevSection && prevSection.built;
  if(!built) return true;
  const age = ((now || Date.now()) - Date.parse(built)) / 86400000;
  if(!isFinite(age) || age < 0) return true;
  return age >= MONTHLY_DAYS;
}
/* The stamp only advances when the fingerprint changed. */
export function stampOf(prevSection, sha, extra, now){
  const kept = prevSection && prevSection.sha === sha && prevSection.built;
  return Object.assign({ sha, built: kept || (now || NOW_ISO) }, extra || {});
}

/* ---- the daily price file ----
   Default Cards carries every printing, so this is where "cheapest" can
   actually be worked out. Streamed line by line: constant memory, however
   large Scryfall's file grows.

   Deliberately the same rule as cheapestEur() in the app: the lowest
   prices.eur among non-digital printings. Foil prices are left out, exactly
   as the app leaves them out -- a foil is not the cheapest way to own the
   card. */
export function priceOf(card, best){
  if(!card || !card.name || card.digital) return;
  const raw = card.prices && card.prices.eur;
  if(!raw) return;
  const e = Number(raw);
  if(!isFinite(e) || e <= 0) return;
  // Double-faced cards are sold as one card; the app prices them by full name.
  const key = String(card.name).toLowerCase();
  const cur = best.get(key);
  if(cur === undefined || e < cur) best.set(key, e);
}

async function buildPrices(){
  console.log('Fetching bulk-data index\u2026');
  const idx = await bulkIndex();
  const entry = idx.default_cards || idx['default-cards'] || idx.all_cards;
  if(!entry) throw new Error('bulk-data index has no default_cards entry');
  const url = requireDownloadUrl(entry, 'Default Cards');
  console.log('Default Cards:', url);

  const best = new Map();
  let seen = 0;
  for await (const card of bulkLines(url)){
    seen++;
    priceOf(card, best);
    if(seen % 100000 === 0) console.log(`  \u2026${seen} printings read, ${best.size} names priced`);
  }
  console.log(`${seen} printings read, ${best.size} names priced`);
  if(best.size < 15000) throw new Error(`Sanity check failed: only ${best.size} priced names \u2014 refusing to publish a broken file.`);

  // A day where Scryfall served a partial file must not shrink the app's
  // knowledge. Same ratchet the weekly artifacts use.
  let prev = 0;
  try{ prev = gunzipSync(await readFile(`${OUT_DIR}/prices-slim.tsv.gz`)).toString('utf-8').split('\n').filter(Boolean).length; }catch(e){}
  if(prev && best.size < prev * 0.8){
    console.log(`Thinner than yesterday (${best.size} vs ${prev}) \u2014 keeping yesterday's file.`);
    return;
  }

  // Sorted, so an unchanged day produces a byte-identical file and git has
  // nothing to commit.
  const names = Array.from(best.keys()).sort();
  const lines = (function*(){
    for(const n of names) yield n + '\t' + best.get(n).toFixed(2) + '\n';
  })();
  await writeJsonlGz(`${OUT_DIR}/prices-slim.tsv.gz`, lines);
  await writeFile(`${OUT_DIR}/prices-meta.json`, JSON.stringify({
    format: 1,
    built: new Date().toISOString(),
    count: best.size,
    sourceUpdatedAt: entry.updated_at || ''
  }, null, 2) + '\n');
  console.log(`prices-slim.tsv.gz: ${best.size} names. prices-meta.json written. Done.`);
}

/* ---- main ---- */
async function main(){
  const prev = await readPrevMeta();
  const forceAll = !!process.env.BULK_FORCE_ALL;
  const rulingsDue = monthlyDue(prev && prev.rulings, await fileExists(`${OUT_DIR}/rulings-slim.jsonl.gz`), forceAll);
  const tagsDue    = monthlyDue(prev && prev.tags,    await fileExists(`${OUT_DIR}/tags-slim.jsonl.gz`),    forceAll);
  console.log(`This run: cards + combos always; rulings ${rulingsDue ? 'YES' : 'no (monthly, not due)'}; function tags ${tagsDue ? 'YES' : 'no (monthly, not due)'}.`);

  console.log('Fetching bulk-data index…');
  const idx = await bulkIndex();
  const oracleUrl  = requireDownloadUrl(idx.oracle_cards, 'Oracle Cards');
  const rulingsUrl = requireDownloadUrl(idx.rulings, 'Rulings');
  console.log('Oracle Cards:', oracleUrl);
  console.log('Rulings:     ', rulingsUrl);

  // Oracle Cards — stream, trim, count, write
  let oracleCount = 0;
  const oracleOut = [];
  for await (const card of paperOracleCards(idx)){
    oracleOut.push(JSON.stringify(card) + '\n');
    oracleCount++;
  }
  if(oracleCount < 25000) throw new Error(`Sanity check failed: only ${oracleCount} oracle cards — refusing to publish a broken file.`);
  const oracleSha = await writeJsonlGz(`${OUT_DIR}/oracle-slim.jsonl.gz`, oracleOut);
  console.log(`oracle-slim.jsonl.gz: ${oracleCount} cards`);

  // Rulings — group by oracle_id, write. Monthly: a card's official rulings
  // are written once, when it is printed, and then almost never touched.
  let rulingsSection = prev && prev.rulings;
  if(!rulingsDue){
    console.log('rulings-slim.jsonl.gz: kept (last built ' + (rulingsSection && rulingsSection.built) + ')');
  }else{
    const rmap = new Map();
    let rulingCount = 0;
    for await (const r of bulkLines(rulingsUrl)){
      groupRuling(rmap, r);
      rulingCount++;
    }
    if(rulingCount < 20000) throw new Error(`Sanity check failed: only ${rulingCount} rulings — refusing to publish a broken file.`);
    const rulingLines = (function*(){
      for(const [oid, arr] of rmap) yield JSON.stringify({ o: oid, r: arr }) + '\n';
    })();
    const sha = await writeJsonlGz(`${OUT_DIR}/rulings-slim.jsonl.gz`, rulingLines);
    rulingsSection = stampOf(prev && prev.rulings, sha,
      { count: rulingCount, cards: rmap.size, sourceUpdatedAt: idx.rulings.updated_at });
    console.log(`rulings-slim.jsonl.gz: ${rulingCount} rulings on ${rmap.size} cards`);
  }

  let tagsSection = prev && prev.tags;
  if (tagsDue && idx._tags) {
    try {
      tagsSection = await publishOracleTags(OUT_DIR, idx._tags, tagsSection);
      console.log('Oracle Tags:', tagsSection.cards, 'cards');
    } catch (error) {
      console.warn('Keeping previous Oracle Tags:', error.message);
    }
  }

  // Commander Spellbook combos — optional artifact; problems here never
  // sink the job. Source URLs are tried in order and self-document.
  let comboCount = (prev && prev.combos && prev.combos.count) || 0;
  let comboSha = null;
  try{
    // The bulk file is larger than Node's maximum string — STREAM it,
    // one variant at a time, constant memory.
    const CANDIDATE_URLS = [
      'https://json.commanderspellbook.com/variants.json',
      'https://spellbook-prod.s3.us-east-2.amazonaws.com/variants.json',
    ];
    let out = null, used = '', seen = 0; const samples = [];
    for(const u of CANDIDATE_URLS){
      try{
        const r = await fetch(u, UA);
        if(!r.ok || !r.body){ console.log('combos: ' + u + ' -> HTTP ' + r.status); continue; }
        out = []; seen = 0; used = u;
        for await (const v of jsonArrayItems(Readable.fromWeb(r.body))){
          seen++;
          if(samples.length < 2) samples.push(JSON.stringify(v).slice(0, 300));
          const rec = comboRecordOf(v);
          if(rec) out.push(rec);
          if(seen % 50000 === 0) console.log(`  …${seen} variants read, ${out.length} kept`);
        }
        break;
      }catch(e){ console.log('combos: ' + u + ' -> ' + (e && e.message || e)); out = null; }
    }
    if(!out){
      console.log('Combos: no source answered — skipping this week.');
    }else{
      console.log('Combos source:', used, '(' + seen + ' variants streamed)');
      if(out.length < 4000){
        console.log(`Combos parsed thin (${out.length} of ${seen}) — refusing to publish. Sample variants:`);
        samples.forEach(x=>console.log('  ', x));
      }else{
        let prev = 0;
        try{ prev = gunzipSync(await readFile(`${OUT_DIR}/combos-slim.jsonl.gz`)).toString('utf-8').split('\n').filter(Boolean).length; }catch(e){}
        if(out.length < prev * 0.8){
          console.log(`Combos thinner than the previous run (${out.length} vs ${prev}) — keeping the previous file.`);
          comboCount = prev;
        }else{
          comboSha = await writeJsonlGz(`${OUT_DIR}/combos-slim.jsonl.gz`, (function*(){ for(const c of out) yield JSON.stringify(c) + '\n'; })());
          comboCount = out.length;
          console.log(`combos-slim.jsonl.gz: ${comboCount} combos (2–4 cards, commander-legal)`);
        }
      }
    }
  }catch(e){
    console.log('Combos step failed — continuing without it:', e && e.message || e);
  }

  // Manifest — the app polls this tiny file to know when to refresh
  /* Format 2: every file carries its own stamp, and a stamp only moves when
     that file's contents actually changed. The app compares them one by one,
     so a week in which only the card file moved costs a phone the card file
     and nothing else. `built` at the top stays the run time, for the line in
     Data Sources and for any older app version reading this. */
  const meta = {
    format: 2,
    built: NOW_ISO,
    oracle:  stampOf(prev && prev.oracle, oracleSha, { count: oracleCount, sourceUpdatedAt: idx.oracle_cards.updated_at }),
    rulings: rulingsSection || null,
    tags:    tagsSection || null,
    combos:  comboSha ? stampOf(prev && prev.combos, comboSha, { count: comboCount })
                      : ((prev && prev.combos) || { count: comboCount, built: NOW_ISO })
  };
  await writeFile(`${OUT_DIR}/bulk-meta.json`, JSON.stringify(meta, null, 2) + '\n');
  console.log('bulk-meta.json written. Done.');
}

const runDirectly = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if(runDirectly && !process.env.BULK_NO_MAIN){
  const pricesOnly = process.argv.includes('--prices') || process.env.BULK_MODE === 'prices';
  (pricesOnly ? buildPrices() : main()).catch(e=>{ console.error(e); process.exit(1); });
}
