import { archivePrices } from '../server/services/printing-history.mjs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import { bulkIndex, bulkLines, requireDownloadUrl } from './build-bulk.mjs';

function cents(value) {
  const n = Math.round(Number(value) * 100);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

// A public, anonymous snapshot lets the phone compare exact printings offline.
// Never compare the price of one finish to the other.
export async function refreshPrintingPrices(directory, fetchImpl = fetch, minimum = 30000) {
  const file = join(directory, 'printing-prices.tsv.gz');
  let lines = [];
  try {
    lines = (await promisify(gunzip)(await readFile(file))).toString().trimEnd().split('\n');
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const [last, older] = (lines.shift() || '').split('\t');
  archivePrices(directory, last, lines, older);
  if (last && last >= new Date().toISOString().slice(0,10)) return;
  const entry = (await bulkIndex(fetchImpl)).default_cards;
  const day = new Date(entry.updated_at).toISOString().slice(0,10);
  if (last >= day) return;
  const previous = new Map(lines.map(line => {
    const [id, regular, foil] = line.split('\t');
    return [id, [regular, foil]];
  }));
  const rows = [day + '\t' + last];
  for await (const card of bulkLines(requireDownloadUrl(entry, 'Default Cards'), fetchImpl)) {
    if (card.digital || !card.id) continue;
    const regular = cents(card.prices?.eur), foil = cents(card.prices?.eur_foil);
    if (!regular && !foil) continue;
    rows.push([card.id, regular, foil, ...(previous.get(card.id) || [0,0])].join('\t'));
  }
  if (rows.length-1 < Math.max(minimum,previous.size*.9)) throw new Error('Incomplete printing prices');
  await writeFile(file+'.tmp', await promisify(gzip)(rows.join('\n')));
  archivePrices(directory, day, rows.slice(1));
  await rename(file+'.tmp',file);
  console.log('Printing prices updated',day,rows.length-1);
}
