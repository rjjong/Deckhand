import { readFile, writeFile, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

// Tagger stores direct assignments on children. Include inherited roles such
// as removal and ramp so that the same categories work in deck filters.
export function compileOracleTags(records) {
  const tags = new Map(
    records.filter((t) => t.type === 'oracle' && t.id && t.slug).map((t) => [t.id, t]),
  );
  const cards = new Map();
  for (const tag of tags.values()) {
    const labels = new Set();
    function visit(t) {
      if (!t || labels.has(t.slug)) return;
      labels.add(t.slug);
      for (const parent of t.parent_ids || []) visit(tags.get(parent));
    }
    visit(tag);
    for (const { oracle_id } of tag.taggings || []) {
      if (!oracle_id) continue;
      if (!cards.has(oracle_id)) cards.set(oracle_id, new Set());
      const set = cards.get(oracle_id);
      for (const label of labels) set.add(label);
    }
  }
  const dict = [...tags.values()]
    .map(({ slug, description }) => ({ slug, description: description || '' }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
  const rows = [...cards].map(([o, set]) => ({ o, g: [...set].sort() }));
  return { dict, rows };
}

async function replace(path, content) {
  const temp = path + '.' + process.pid + '.tmp';
  await writeFile(temp, content);
  await rename(temp, path);
}

async function request(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Deckhand/2.3 (https://mtgdeckhand.com)',
      Accept: 'application/json, application/gzip, */*',
    },
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error('Scryfall tags HTTP ' + res.status);
  return res;
}

export async function publishOracleTags(dir, entry, previous) {
  const url = new URL(entry.jsonl_download_uri);
  if (url.origin !== 'https://data.scryfall.io')
    throw new Error('Unexpected Oracle Tags download host');
  const bytes = Buffer.from(await (await request(url)).arrayBuffer());
  const text = (bytes[0] === 31 ? gunzipSync(bytes) : bytes).toString('utf8');
  const { dict, rows } = compileOracleTags(
    text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line)),
  );
  if (rows.length < Math.max(1000, (previous?.cards || 0) * 0.85) || dict.length < 1000)
    throw new Error('Incomplete Oracle tag catalog');
  const gz = gzipSync(rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
  const sha256 = createHash('sha256').update(gz).digest('hex');
  await replace(join(dir, 'tags-index.json'), JSON.stringify(dict));
  await replace(join(dir, 'tags-slim.jsonl.gz'), gz);
  return {
    cards: rows.length,
    index: dict.length,
    sha256,
    sourceUpdatedAt: entry.updated_at,
    built: previous?.sha256 === sha256 ? previous.built : new Date().toISOString(),
  };
}

export async function refreshOracleTags(dir) {
  const path = join(dir, 'bulk-meta.json');
  const meta = JSON.parse(await readFile(path, 'utf8'));
  if (meta.sample || !meta.oracle) return;
  const present = await stat(join(dir, 'tags-slim.jsonl.gz')).catch(() => null);
  if (present && Date.now() - Date.parse(meta.tags?.checkedAt) < 86400000) return;
  const bulk = await (await request('https://api.scryfall.com/bulk-data')).json();
  const entry = bulk.data.find((t) => t.type === 'oracle_tags');
  if (!entry?.updated_at) throw new Error('Oracle Tags unavailable');
  const tags =
    present && meta.tags?.sourceUpdatedAt === entry.updated_at
      ? meta.tags
      : await publishOracleTags(dir, entry, meta.tags);
  const current = JSON.parse(await readFile(path, 'utf8'));
  current.tags = { ...tags, checkedAt: new Date().toISOString() };
  await replace(path, JSON.stringify(current));
  console.log('Oracle tags:', tags.cards, 'cards,', tags.index, 'tags');
}

if (import.meta.main) {
  await refreshOracleTags(process.env.DATA_DIR).catch((err) => {
    console.error('Oracle tag refresh failed:', err.message);
    process.exitCode = 1;
  });
}
