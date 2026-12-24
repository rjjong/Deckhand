// Bundle the same offline renderer as the browser and release notes for this build.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { join } from 'node:path';

const dir = process.argv[2];
mkdirSync(dir, { recursive: true });
const { history } = JSON.parse(readFileSync('android/version.json', 'utf8'));
writeFileSync(join(dir, 'changes.json'), JSON.stringify(history));
const helpers = readFileSync('src/ui/card-helpers.js', 'utf8');
const quips = helpers.match(/const WAIT_QUIPS = (\[[\s\S]*?\n\]);/)[1];
writeFileSync(join(dir, 'wait-quips.txt'), runInNewContext(quips).join('\n'));
const preferences = readFileSync('src/core/preferences.js', 'utf8');
const themes = preferences.match(/const LIFE_DICE_THEMES = [\s\S]*?\n};/)[0];
await build({
  banner: { js: themes },
  entryPoints: ['src/pages/life/roll-scene.mjs'],
  bundle: true, minify: true, format: 'iife', globalName: 'TableRoll',
  outfile: join(dir, 'dice.js'),
});
writeFileSync(join(dir, 'dice-notices.txt'), [
  'open-dice-dnd/LICENSE', 'open-dice-dnd/THIRD_PARTY_NOTICES.txt', 'three/LICENSE',
].map(path => readFileSync('node_modules/' + path, 'utf8')).join('\n'));
