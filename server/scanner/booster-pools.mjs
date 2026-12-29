import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const pools = new Map();
const file = new URL('../../assets/limited/booster-pools.tsv.gz', import.meta.url);
for (const line of gunzipSync(readFileSync(file)).toString().trimEnd().split('\n')) {
  const [code, , , ids] = line.split('\t');
  pools.set(code, new Set(ids.split(',')));
}

export function boosterPool(code) {
  return pools.get(code);
}
