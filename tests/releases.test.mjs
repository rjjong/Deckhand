import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

async function releases(version) {
  const context = vm.createContext({
    DECKHAND_VERSION: version,
    DECKHAND_RELEASE_DATE: '2026-12-17',
    URL,
    window: { addEventListener() {} },
    location: { href: 'https://example.org/' },
  });
  for (const file of ['pages/settings/index', 'features/releases', 'pages/settings/changelog']) {
    vm.runInContext(
      await readFile(new URL('../src/' + file + '.js', import.meta.url), 'utf8'),
      context,
    );
  }
  return context;
}

test('Settings and update notices use the notes for each installed release', async () => {
  const app = await releases('2.4.27');
  const entries = app.settingsChangelogEntries();
  assert.deepEqual(
    Array.from(entries.slice(0, 28), (entry) => entry.v),
    Array.from({ length: 28 }, (_, index) => '2.4.' + (27 - index)),
  );
  assert.equal(app.changelogSince('2.4.27').length, 0);
  assert.equal(app.changelogSince('2.4.26').length, 1);
  assert.match(app.changelogSince('2.4.26')[0].en.join(' '), /Unsorted/);
  assert.equal(app.changelogSince('2.4.1').length, 26);
  const previous = await releases('2.4.26');
  assert.match(previous.changelogSince(null)[0].en.join(' '), /scanner review/);
});

test('a build with no notes never reuses a previous release message', async () => {
  const app = await releases('999.0.0');
  const latest = app.changelogSince(null);
  assert.equal(latest.length, 1);
  assert.equal(latest[0].v, '999.0.0');
  assert.match(latest[0].en[0], /No release notes/);
});
