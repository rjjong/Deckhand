import { refreshPrintingPrices } from './printing-prices.mjs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { currentLibraryFormat, downloadLibrary } from './download-library.mjs';
import { refreshOracleTags } from './oracle-tags.mjs';

// Serialize writers to the shared manifest. Leave sample installations alone.
const directory = process.env.DATA_DIR;
try {
  const previous = JSON.parse(await readFile(join(directory, 'bulk-meta.json'), 'utf8'));
  if (!previous.sample && previous.oracle && (!currentLibraryFormat(previous) || !(Date.now() - Date.parse(previous.built) < 86400000))) {
    await downloadLibrary({ directory, previous });
  }
} catch (error) {
  console.error('Oracle refresh failed:', error.message);
  process.exitCode = 1;
}
try {
  await refreshOracleTags(directory);
} catch (error) {
  console.error('Oracle tag refresh failed:', error.message);
  process.exitCode = 1;
}
try {
  const meta = JSON.parse(await readFile(join(directory,'bulk-meta.json'),'utf8'));
  if (!meta.sample && meta.oracle) await refreshPrintingPrices(directory);
} catch (error) {
  console.error('Printing price refresh failed:',error.message);
  process.exitCode = 1;
}
