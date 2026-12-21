import { createHash, randomUUID } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { scannerAllowedRows } from '../../assets/scanner/collectorvision/set-filters.mjs';
import { MODEL } from './catalog.mjs';

// A row-aligned matrix followed by tab-delimited printing metadata. Build on
// the scanner worker once per generation, never on a user's HTTP request.
export async function publishMobile(directory, catalog) {
  const temp = join(directory, randomUUID() + '.tmp');
  const hash = createHash('sha256');
  const out = await open(temp, 'wx');
  let size = 0;
  async function append(bytes) {
    hash.update(bytes);
    size += bytes.length;
    await out.writeFile(bytes);
  }
  try {
    try {
      await append(Buffer.from(`DH1\t${MODEL}\t${catalog.version}\t${catalog.rows}\n`));
      const m = catalog.embeddings;
      await append(Buffer.from(m.buffer, m.byteOffset, m.byteLength));
      const list = scannerAllowedRows(catalog, { excludePromoSets: false });
      const promo = scannerAllowedRows(catalog, { excludeTheList: false });
      for (let i = 0; i < catalog.rows; i += 2048) {
        const lines = catalog.records.slice(i, i + 2048).map((r, j) => {
          const flags = (list[i+j] ? 0 : 1) | (promo[i+j] ? 0 : 2);
          return [flags, r.metadata?.set, r.id, r.identifiers?.scryfall_oracle, r.name]
            .map(x => String(x ?? '').replace(/[\r\n\t]/g, ' ')).join('\t') + '\n';
        });
        await append(Buffer.from(lines.join('')));
      }
    } finally { await out.close(); }
    await rename(temp, join(directory, 'mobile.bin'));
    return { sha256: hash.digest('hex'), size, version: catalog.version };
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}
