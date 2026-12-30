import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import { randomBytes } from 'node:crypto';
import { openStorage } from '../server/storage.mjs';
import { createNotifications } from '../server/services/notifications.mjs';

function fixture(t) {
  const storage = openStorage(':memory:');
  t.after(() => storage.close());
  const sub = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/fixture',
    keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') },
  };
  const notices = [],
    cards = [];
  let reads = 0;
  const scryfall = {
    async request(path) {
      if (path === '/sets') {
        reads++;
        return { status: 200, json: { data: [{ code: 'abc', released_at: '2030-01-01' }] } };
      }
      return { status: 200, json: { data: cards } };
    },
  };
  const send = async (subscription, payload, options) => {
    const request = generateRequestDetails(subscription, payload, options);
    assert.ok(request.body.length > 0);
    notices.push(JSON.parse(payload));
  };
  const start = () => createNotifications(storage, scryfall, send);
  return { storage, start, scryfall, sub, notices, cards, reads: () => reads };
}

test('13:00 Amsterdam daily push skips seen previews, alternate art and duplicates across restarts', async (t) => {
  const f = fixture(t);
  const service = f.start();
  const data = { subscription: f.sub, wants: 2, spoilers: { session: 'abc', known: ['known'] } };
  await service.register(data);
  f.cards.push(
    { id: 'reprint', reprint: true, name: 'Reprint' },
    { id: 'tok', layout: 'token', name: 'Token' },
    { id: 'old', oracle_id: 'known', name: 'Old' },
    { id: 'new', oracle_id: 'abc', name: 'New' },
    { id: 'alt', oracle_id: 'abc', name: 'Alternate' },
  );
  await service.tick(new Date('2026-03-28T11:59:59Z'));
  assert.equal(f.reads(), 0);
  await service.tick(new Date('2026-03-28T12:00:00Z'));
  assert.deepEqual(
    f.notices.map((m) => m.kind),
    ['wants', 'spoilers'],
  );
  assert.equal(f.notices[1].body, '1 new spoiler — Alternate');
  const restarted = f.start();
  assert.equal(await service.publicKey(), await restarted.publicKey());
  await restarted.register(data);
  await restarted.tick(new Date('2026-03-28T14:00:00Z'));
  assert.equal(f.notices.length, 2);
  assert.equal(f.reads(), 1);
  await restarted.tick(new Date('2026-03-29T10:59:59Z'));
  assert.equal(f.reads(), 1);
  await restarted.tick(new Date('2026-03-29T11:00:00Z'));
  assert.equal(f.reads(), 2);
  assert.deepEqual(
    f.notices.map((m) => m.kind),
    ['wants', 'spoilers', 'wants'],
  );
  await restarted.register({ subscription: f.sub, remove: true });
  await restarted.tick(new Date('2026-03-30T11:00:00Z'));
  assert.equal(f.notices.length, 3);
});

test('push validates destinations and removes expired subscriptions', async (t) => {
  const f = fixture(t);
  const service = createNotifications(f.storage, f.scryfall, async () => {
    throw { statusCode: 410 };
  });
  const data = { subscription: f.sub, wants: 1, spoilers: null };
  await assert.rejects(
    service.register({ ...data, subscription: { ...f.sub, endpoint: 'https://example.org/' } }),
    { status: 400 },
  );
  await service.register(data);
  await service.tick(new Date('2026-01-01T12:00:00Z'));
  assert.equal((await f.storage.store('push-devices').list()).blobs.length, 0);
});

test('a failed spoiler feed retries independently without repeating Wants', async (t) => {
  const f = fixture(t);
  let available = false;
  const sent = [];
  const service = createNotifications(
    f.storage,
    { request: (path) => (available ? f.scryfall.request(path) : { status: 503 }) },
    async (_, payload) => sent.push(JSON.parse(payload).kind),
  );
  await service.register({
    subscription: f.sub,
    wants: 1,
    spoilers: { session: 'current', known: [] },
  });
  f.cards.push({ id: 'new', name: 'New' });
  await service.tick(new Date('2026-01-01T12:00:00Z'));
  available = true;
  await service.tick(new Date('2026-01-01T12:05:00Z'));
  assert.deepEqual(sent, ['wants', 'spoilers']);
});

test('service worker displays daily push without an open app', async () => {
  const events = {},
    shown = [];
  runInNewContext(await readFile(new URL('../sw.js', import.meta.url), 'utf8'), {
    self: {
      addEventListener: (type, fn) => (events[type] = fn),
      registration: {
        showNotification: async (title, opts) => shown.push([title, opts.tag, opts.body]),
      },
    },
  });
  for (const kind of ['spoilers', 'wants'])
    events.push({ data: { json: () => ({ kind, body: 'Today' }) }, waitUntil() {} });
  assert.deepEqual(shown, [
    ['Deckhand · Spoilers', 'deckhand-spoilers', 'Today'],
    ['Deckhand · Wants', 'deckhand-wants', 'Today'],
  ]);
});

test('Playgroup push is opt-in and limited to the authenticated recipient and selected events', async t=>{
  const f=fixture(t), service=f.start();
  const data={subscription:f.sub,wants:0,spoilers:null,social:['friends','comments']};
  await assert.rejects(service.register(data),{status:400});
  await service.register(data,'a');
  await service.social('b','friends');
  await service.social('a','trades');
  const activity={token:'0123456789abcdef01234567',body:'Mage liked your comment on Elves · Hi'};
  await service.social('a','comments',activity);
  assert.deepEqual(f.notices[0],{kind:'comments',...activity});
  await service.social('a','friends');
  await service.register({...data,social:[]});
  await service.social('a','friends');
  assert.deepEqual(f.notices.map(m=>m.kind),['comments','friends']);
});

test('each comment push opens its own opaque notification link',async()=>{
  const events={},shown=[],opened=[];
  runInNewContext(await readFile(new URL('../sw.js',import.meta.url),'utf8'),{
    self:{
      addEventListener:(type,fn)=>events[type]=fn,
      registration:{showNotification:async(_,opts)=>shown.push(opts)},
      clients:{openWindow:async url=>opened.push(url)},
    },
  });
  const tokens=['a'.repeat(24),'b'.repeat(24)];
  for(const token of tokens)
    events.push({data:{json:()=>({kind:'comments',token,body:'Mage replied'})},waitUntil(){}});
  assert.notEqual(shown[0].tag,shown[1].tag);
  for(const item of shown)events.notificationclick({notification:{...item,close(){}},waitUntil(){}});
  assert.deepEqual(opened,tokens.map(token=>'./?go=playgroup&commentEvent='+token));
  const tradeId='832e176b-0b61-4ec1-9cb8-53b73c394479';
  events.push({data:{json:()=>({kind:'trades',tradeId,body:'Mage invited you to trade.'})},waitUntil(){}});
  events.notificationclick({notification:{...shown.at(-1),close(){}},waitUntil(){}});
  assert.equal(opened.at(-1),'./?go=playgroup&tradeRequest='+tradeId);
  events.push({data:{json:()=>({kind:'events',eventCode:'ABCDEFGH',body:'Table 1 vs Robin'})},waitUntil(){}});
  events.notificationclick({notification:{...shown.at(-1),close(){}},waitUntil(){}});
  assert.equal(opened.at(-1),'./?event=ABCDEFGH');
});

test('Limited event push honors each browser’s chosen alert types and account',async t=>{
  const f=fixture(t),service=f.start();
  const data={subscription:f.sub,wants:0,spoilers:null,social:['events'],eventKinds:['round']};
  await assert.rejects(service.register({...data,eventKinds:['other']},'a'),{status:400});
  await service.register(data,'a');
  const round={eventKind:'round',body:'Round 2 · Table 1',eventCode:'ABCDEFGH'};
  await service.social('b','events',round);
  await service.social('a','events',{...round,eventKind:'invite'});
  await service.social('a','events',round);
  await service.register({...data,eventKinds:[]},'a');
  await service.social('a','events',round);
  assert.deepEqual(f.notices,[{kind:'events',...round}]);
});
