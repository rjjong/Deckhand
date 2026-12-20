import test from 'node:test';
import assert from 'node:assert/strict';
import { spoilerSnapshot } from '../server/services/spoilers.mjs';

test('spoiler notifications query only upcoming paper sets and include all preview pages', async () => {
  const calls = [];
  const scryfall = {
    async request(path) {
      calls.push(path);
      if (path === '/sets')
        return {
          status: 200,
          json: {
            data: [
              { code: 'new', released_at: '2027-01-03' },
              { code: 'soon', released_at: '2027-01-02' },
              { code: 'tok', released_at: '2027-01-02', set_type: 'token' },
              { code: 'old', released_at: '2027-01-01' },
              { code: 'online', released_at: '2027-01-02', digital: true },
            ],
          },
        };
      const params = new URL(path, 'https://example.org').searchParams;
      assert.equal(params.get('q'), '(set:soon or set:new) -is:reprint');
      const more = !params.has('page');
      return {
        status: 200,
        json: {
          has_more: more,
          data: more
            ? [
                { id: 'one', name: 'First', oracle_id: 'a', set_name: 'Early', image_uris: {} },
                { id: 'old-card', name: 'Reprint', reprint: true },
              ]
            : [{ id: 'two', name: 'Second' }],
        },
      };
    },
  };
  const result = await spoilerSnapshot(scryfall, '2027-01-01');
  assert.equal(calls.length, 3);
  assert.deepEqual(
    result.map((card) => card.id),
    ['one', 'two'],
  );
  assert.equal(result[0].oracle_id, 'a');
  assert.equal(result[0].set_name, 'Early');
  assert.ok(!('image_uris' in result[0]));
});

test('incomplete spoiler checks cannot establish an empty or partial baseline', async () => {
  const request = async (path) =>
    path === '/sets'
      ? { status: 200, json: { data: [{ code: 'new', released_at: '2027-01-03' }] } }
      : path.includes('page=2')
        ? { status: 429 }
        : { status: 200, json: { data: [], has_more: true } };
  await assert.rejects(spoilerSnapshot({ request }, '2027-01-01'), { status: 503 });
});

test('device notifications take players to the right page', async () => {
  const { readFile } = await import('node:fs/promises');
  const { runInNewContext } = await import('node:vm');
  const events = {};
  const opened = [];
  runInNewContext(await readFile(new URL('../sw.js', import.meta.url), 'utf8'), {
    self: {
      addEventListener(type, fn) {
        events[type] = fn;
      },
      clients: { openWindow: async (path) => opened.push(path) },
    },
  });
  for (const tag of ['deckhand-spoilers', 'deckhand-wants', 'other']) {
    events.notificationclick({ notification: { tag, close() {} }, waitUntil() {} });
  }
  assert.deepEqual(opened, ['./?go=spoilers', './?go=wants']);
});
