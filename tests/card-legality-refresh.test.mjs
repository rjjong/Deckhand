import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { collationTrimatrix, previewEraTrimatrix } from './fixtures/collation-trimatrix.mjs';
const sources = await Promise.all(
  ['cards', 'legality'].map((name) =>
    readFile(new URL('../src/core/' + name + '.js', import.meta.url), 'utf8'),
  ),
);
function setup() {
  let now = Date.parse('2026-11-23T12:00:00Z'),
    ui = 0;
  const stored = new Map(),
    timers = [],
    requests = [];
  let respond = (names) =>
    Response.json({ data: names.map((name) => ({ ...collationTrimatrix, name })) });
  class ClockDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now]));
    }
    static now() {
      return now;
    }
  }
  const context = vm.createContext({
    Date: ClockDate,
    document: { addEventListener() {} },
    localStorage: { getItem: (k) => stored.get(k) || null, setItem: (k, v) => stored.set(k, v) },
    LS_PREFIX: 'test:',
    SF_BASE: 'http://fixture/api/scryfall',
    state: { cmdrBans: { t: 1, names: [] }, decksIndex: [] },
    cardSetReleaseDate: () => '',
    isPreviewCard: (card) => Date.parse(card.released_at) > now,
    isConstructedFmt: (fmt) => ['standard', 'modern', 'pauper', 'legacy', 'vintage'].includes(fmt),
    setTimeout: (fn) => {
      timers.push(fn);
      return timers.length;
    },
    postWithTimeout: async (url, body) => {
      const names = Array.from(body.identifiers, (c) => c.name);
      requests.push(names);
      return respond(names);
    },
  });
  sources.forEach((source) => vm.runInContext(source, context));
  context._cmdrBansTouchUi = () => ui++;
  return {
    context,
    stored,
    timers,
    requests,
    advance: (ms) => (now += ms),
    respond: (fn) => (respond = fn),
    ui: () => ui,
    flush: async () => {
      assert.ok(timers.length);
      await timers.shift()();
    },
  };
}

test('released cards with preview-era legality refresh automatically and fresh values beat saved snapshots', async () => {
  const s = setup(),
    card = previewEraTrimatrix();
  for (let i = 0; i < 20; i++) assert.equal(s.context.commanderVerdict(card), 'not_legal');
  assert.equal(s.timers.length, 1);
  await s.flush();
  assert.equal(s.requests.length, 1);
  assert.deepEqual(s.requests[0], ['Collation Trimatrix']);
  assert.equal(s.context.commanderVerdict(card), 'legal');
  assert.equal(s.context.fmtVerdict(card, 'modern'), 'legal');
  assert.equal(card.legalities.commander, 'legal');
  assert.equal(s.context.liveLegality('collation trimatrix', 'commander'), 'legal');
  assert.equal(JSON.parse(s.stored.get('test:fmtLeg'))['collation trimatrix'][2], 'legal');
  assert.equal(s.ui(), 1);
});
test('confirmed illegal cards do not cause a fetch loop', async () => {
  const s = setup(),
    card = previewEraTrimatrix();
  s.respond((names) => Response.json({ data: names.map((name) => ({ ...card, name })) }));
  s.context.commanderVerdict(card);
  await s.flush();
  for (let i = 0; i < 100; i++) assert.equal(s.context.commanderVerdict(card), 'not_legal');
  assert.equal(s.requests.length, 1);
  assert.equal(s.timers.length, 0);
});
test('lookups batch at 75 names and deduplicate case variants', async () => {
  const s = setup();
  s.context.queueFmtLegality(Array.from({ length: 151 }, (_, i) => 'Fixture ' + i));
  s.context.queueFmtLegality(['FIXTURE 0', 'fixture 0']);
  await s.flush();
  assert.deepEqual(
    s.requests.map((names) => names.length),
    [75, 75, 1],
  );
});
test('failed lookups keep data and retry only after a cooldown', async () => {
  const s = setup(),
    card = previewEraTrimatrix();
  s.respond(() => new Response(null, { status: 503 }));
  s.context.commanderVerdict(card);
  await s.flush();
  for (let i = 0; i < 50; i++) s.context.commanderVerdict(card);
  assert.equal(s.timers.length, 0);
  s.advance(61000);
  s.respond((names) =>
    Response.json({ data: names.map((name) => ({ ...collationTrimatrix, name })) }),
  );
  s.context.commanderVerdict(card);
  await s.flush();
  assert.equal(s.context.commanderVerdict(card), 'legal');
  assert.equal(s.requests.length, 2);
});
test('legacy format caches with no Commander field are unknown and upgrade safely', async () => {
  const s = setup(),
    card = previewEraTrimatrix();
  s.stored.set(
    'test:fmtLeg',
    JSON.stringify({ [card.name]: [Date.parse('2026-11-23T11:00:00Z'), 'nnnnnnnnn'] }),
  );
  assert.equal(s.context.liveLegality(card.name, 'commander'), null);
  assert.equal(s.context.liveLegality(card.name, 'modern'), null);
  s.context.commanderVerdict(card);
  await s.flush();
  assert.equal(s.context.commanderVerdict(card), 'legal');
});
test('negative data fetched before release is rechecked even within its daily cache lifetime', async () => {
  const s = setup(),
    card = { ...previewEraTrimatrix(), released_at: '2026-11-23' };
  s.stored.set(
    'test:fmtLeg',
    JSON.stringify({
      'collation trimatrix': [Date.parse('2026-11-22T23:00:00Z'), 'nnnnnnnnn', 'not_legal'],
    }),
  );
  s.context.commanderVerdict(card);
  assert.equal(s.timers.length, 1);
  await s.flush();
  assert.equal(s.context.commanderVerdict(card), 'legal');
});
test('a current Commander bulk verdict heals an old card snapshot without an external request', () => {
  const s = setup(),
    card = previewEraTrimatrix();
  s.context._bulkIdx = {
    byName: new Map([['collation trimatrix', { lg: 'legal' }]]),
    hasLx: false,
  };
  assert.equal(s.context.commanderVerdict(card), 'legal');
  assert.equal(s.timers.length, 0);
});
test('fresh cache never overrides the live Commander ban list', () => {
  const s = setup();
  s.context.rememberFormatLegality(collationTrimatrix);
  s.context.state.cmdrBans = { t: 2, names: ['Collation Trimatrix'] };
  assert.equal(s.context.commanderVerdict(previewEraTrimatrix()), 'banned');
});
