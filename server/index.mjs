import { askLocal } from './services/local-ai.mjs';
import { fork } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { createApp } from './app.mjs';
import { createScannerService } from './scanner/service.mjs';
import { buildFrontend, watchFrontend } from '../scripts/build-frontend.mjs';

await buildFrontend();
const frontendWatcher = process.argv.includes('--watch-frontend') ? watchFrontend() : null;

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
const databasePath = resolve(process.env.DATABASE_PATH || './var/deckhand.dev.sqlite');
const scanner = createScannerService({
  directory: resolve(process.env.SCANNER_CATALOG_DIR || dirname(databasePath) + '/scanner-catalog'),
  autoUpdate: process.env.SCANNER_CATALOG_AUTO_UPDATE !== '0',
});
const app = createApp({ databasePath, scanner, dataDirectory: resolve(process.env.DATA_DIR || './var/data-sample') });
app.server.on('error', error => {
  console.error(error.message);
  process.exitCode = 1;
  app.close();
});
app.server.listen(port, host, () => {
  console.log(`Deckhand: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
  console.log(`SQLite: ${databasePath}`);
});
// Run one token to initialize GPU kernels as well as loading the model.
if (process.env.JUDGE_PRELOAD === '1') {
  askLocal({...process.env, OLLAMA_TIMEOUT_MS:'85000'}, fetch, 'Return JSON.', 'Return {}.', {maxTokens: 1})
    .then(({error}) => {
      if (error && error !== 'shape') console.warn('Judge preload:', error);
    });
}
// Parse and compress the daily Oracle and tag catalogs off the HTTP event loop.
if (process.env.NODE_ENV === 'production' && process.env.DATA_DIR) {
  const refresh = () => {
    const job = fork(new URL('../scripts/refresh-catalogs.mjs', import.meta.url));
    job.on('error', err => console.error('Catalog worker:', err.message));
    job.once('close', () => setTimeout(refresh, 6 * 3600000).unref());
  };
  refresh();
}
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  frontendWatcher?.close();
  await app.close();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
