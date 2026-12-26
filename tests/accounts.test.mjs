import { generateKeyPair, SignJWT } from 'jose';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.mjs';
import { idOf } from '../server/services/sync.mjs';
import { createAccountService, normalizeEmail } from '../server/services/accounts.mjs';
import { openStorage } from '../server/storage.mjs';
import { createMailer } from '../server/mail.mjs';
import syncRecords from '../shared/sync-records.cjs';

const password = 'My very long testing password!';
const digest = (value) => createHash('sha256').update(value).digest('hex');

async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'deckhand-accounts-'));
  const messages = [];
  const app = createApp({
    databasePath: join(directory, 'app.sqlite'),
    dataDirectory: directory,
    env: { PUBLIC_URL: 'https://mtgdeckhand.com' },
    mailer: {
      ready: true,
      async send(message) {
        messages.push(message);
      },
    },
    ...options,
  });
  const close = app.close.bind(app);
  let closed = false;
  app.close = async () => {
    if (!closed) {
      closed = true;
      await close();
    }
  };
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });
  const call = async (body, session, path = '/api/account', headers = {}) => {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(body ? { 'content-type': 'application/json', origin: base } : {}),
        ...(session ? { cookie: session.cookie, 'x-csrf-token': session.csrf } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json(), headers: response.headers };
  };
  const token = (kind, email) =>
    new URL(messages.findLast((message) => message.kind === kind && message.to === email).url).hash
      .split('=')
      .at(-1);
  const register = async (email, username = 'Test player') => {
    assert.equal((await call({ op: 'register', email, password, username })).status, 202);
    await app.storage.accounts.byEmail(email);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal((await call({ op: 'verify', token: token('verify', email) })).status, 200);
    return login(email);
  };
  const login = async (email, value = password) => {
    const result = await call({ op: 'login', email, password: value });
    assert.equal(result.status, 200);
    return {
      cookie: result.headers.get('set-cookie').split(';')[0],
      csrf: result.body.csrf,
      user: result.body.user,
    };
  };
  return { app, directory, base, messages, call, token, register, login };
}

test('Android push registration follows session, device and opt-in settings',async t=>{
  const f=await fixture(t);
  const a=await f.register('push@example.test');
  const device='d'.repeat(22);
  const register=(kinds,fid=device)=>f.call({op:'android-push',device:fid,kinds},a,'/api/playgroup');
  const devices=kind=>f.app.storage.accounts.androidDevices(a.user.id,kind);
  assert.equal((await register('trades','')).status,400);
  assert.equal((await register('trades,comments')).status,200);
  assert.deepEqual(devices('trades'),[device]);
  assert.deepEqual(devices('friends'),[]);
  await register('');
  assert.deepEqual(devices('comments'),[]);
  await register('friends');
  assert.deepEqual(devices('friends'),[device]);
  await f.call({op:'logout'},a);
  assert.deepEqual(devices('friends'),[]);
});

test('existing accounts gain the optional username without losing their sessions', async (t) => {
  const f = await fixture(t);
  const session = await f.register('older@example.test');
  assert.equal(session.user.username, 'Test player');
  await f.app.close();
  const path = join(f.directory, 'app.sqlite');
  const old = new DatabaseSync(path);
  old.exec('ALTER TABLE accounts DROP COLUMN username');
  old.close();
  const storage = openStorage(path);
  t.after(() => storage.close());
  const existing = storage.accounts.session(digest(session.cookie.split('=')[1]), Date.now());
  assert.equal(existing.id, session.user.id);
  assert.equal(existing.username, null);
  assert.equal(storage.accounts.setUsername(existing.id, 'Previously registered').username, 'Previously registered');
});

test('deck shares are short, carry only their snapshot and use the account username when set', async (t) => {
  const f = await fixture(t);
  const deck = {
    n: 'Large deck',
    cover: 'Sol Ring',
    f: 'commander',
    bracket: 4,
    c: ['Sol Ring', 'Island'],
    m: ['Brainstorm'],
    s: ['Negate'],
    houseRules: { allowIllegalDeckCards: true, allowBannedDeckCards: false, extra: true },
    ds: 'A detailed deck description. '.repeat(220),
    journal: [{type:'remove',ts:52,name:'Plains',reason:'private',deck:'private'}],
    by: 'Old name',
    email: 'private@example.test',
  };
  const publish = (deck, session) => f.call(deck, session, '/api/deck-share');
  const read = (url) =>
    f.call(null, null, '/api/deck-share/' + new URL(url).searchParams.get('deck').slice(1));
  const association=await f.call(null,null,'/.well-known/assetlinks.json');
  assert.equal(association.status,200);
  assert.equal(association.body[0].target.package_name,'com.mtgdeckhand.app.preview');
  const anonymous = await publish(deck);
  const fallback=await fetch(f.base+'/share'+new URL(anonymous.body.url).search);
  assert.equal(fallback.status,200);
  assert.match(fallback.headers.get('content-type'),/text\/html/);
  assert.equal(anonymous.status, 200);
  assert.match(anonymous.body.url, /\/share\?deck=s[A-Za-z0-9_-]{22}$/);
  assert.match(anonymous.body.qrCode, /^data:image\/png;base64,iVBOR/);
  assert.equal((await publish(deck)).body.url, anonymous.body.url);
  const saved = (await read(anonymous.body.url)).body.payload;
  assert.deepEqual(saved.c, deck.c);
  assert.deepEqual(saved.m, deck.m);
  assert.deepEqual(saved.s, deck.s);
  assert.deepEqual(saved.houseRules, { allowIllegalDeckCards: true });
  assert.equal(saved.ds, deck.ds);
  assert.deepEqual(saved.journal,[{type:'remove',ts:52,name:'Plains'}]);
  assert.equal(saved.cover, deck.cover);
  assert.equal(saved.bracket, 4);
  const invalid = await publish({ ...deck, cover: 'Not in this deck', bracket: 9 });
  const clean = (await read(invalid.body.url)).body.payload;
  assert.equal(clean.cover, undefined);
  assert.equal(clean.bracket, undefined);
  assert.equal(saved.by, '');
  assert.equal(Object.hasOwn(saved, 'email'), false);
  assert.equal((await publish({ ...deck, c: [56] })).status, 400);
  assert.equal((await publish({ ...deck, s: [56] })).status, 400);
  assert.equal((await f.call({ op: 'username', username: 'No session' })).status, 401);

  const session = await f.register('share@example.test', '  Éowyn  ');
  assert.equal(session.user.username, 'Éowyn');
  const named = await publish(deck, session);
  assert.equal((await read(named.body.url)).body.payload.by, 'Éowyn');
  assert.equal((await f.call({ op: 'username', username: 'share@example.test' }, session)).status, 400);
  assert.equal((await f.call({ op: 'username', username: '' }, session)).status, 400);
  assert.equal((await publish(deck, session)).body.url, named.body.url);
  assert.equal((await read(named.body.url)).body.payload.by, 'Éowyn');
});

test('authenticated sync stores custom tags, collection-price and Life Tracker preferences alongside decks and collection', async (t) => {
  const f = await fixture(t);
  const session = await f.register('boolean-settings@example.test');
  const deck = {
    id: 'boolean-settings-deck',
    name: 'Pending deck',
    cards: [],
    maybeboard: [],
    houseRules: { allowIllegalDeckCards: true },
  };
  const item = { name: 'Pending collection card', qty: 3, set: 'tst', cn: '1', cond: 'NM' };
  const itemKey = syncRecords.syncItemKey(item);
  const changes = {
    ['deck:' + deck.id]: { t: 1, v: JSON.stringify(deck) },
    'collection-trend:2026-12-01:__col%3Aall': { t: 1, v: '["2026-12-01",50,3]' },
    'collection-trend:2026-12-01:__col%3Abinder': { t: 1, v: '["2026-12-01",1,1]' },
    [itemKey]: { t: 1, v: JSON.stringify(item) },
    globalTags: { t: 1, v: JSON.stringify({ 'Sol Ring': ['Keep', 'Tested'] }) },
    'setting:hideCollectionFolderPrices': { t: 1, v: 'false' },
    'setting:startupPage': { t: 1, v: '"scan-collection"' },
    'setting:lifeTableDefaults': { t: 1, v: '{"rotate":false,"poison":true}' },
  };
  const first = await f.call({ op: 'sync', since: 0, changes }, session, '/api/sync');
  assert.equal(first.status, 200);
  assert.equal(first.body.changes['setting:hideCollectionFolderPrices'].v, 'false');
  const android = await f.call({op:'read',rev:-1},session,'/api/library');
  assert.deepEqual(android.body.trends,[{day:'2026-12-01',price:50,count:3}]);
  assert.equal(JSON.parse(first.body.changes['deck:' + deck.id].v).name, 'Pending deck');
  assert.deepEqual(JSON.parse(first.body.changes['deck:' + deck.id].v).houseRules, deck.houseRules);
  assert.equal(JSON.parse(first.body.changes[itemKey].v).qty, 3);
  const second = await f.call(
    {
      op: 'sync',
      since: first.body.rev,
      changes: { 'setting:hideCollectionFolderPrices': { t: 2, v: 'true' } },
    },
    session,
    '/api/sync',
  );
  assert.equal(second.status, 200);
  const anotherDevice = await f.login('boolean-settings@example.test');
  const saved = await f.call({ op: 'sync', since: 0 }, anotherDevice, '/api/sync');
  assert.deepEqual(JSON.parse(saved.body.changes.globalTags.v), { 'Sol Ring': ['Keep', 'Tested'] });
  assert.equal(saved.body.changes['setting:hideCollectionFolderPrices'].v, 'true');
  assert.deepEqual(JSON.parse(saved.body.changes['setting:lifeTableDefaults'].v), {
    rotate: false,
    poison: true,
  });
  assert.equal(JSON.parse(saved.body.changes['deck:' + deck.id].v).name, 'Pending deck');
  assert.equal(JSON.parse(saved.body.changes[itemKey].v).qty, 3);
  assert.equal(
    (
      await f.call(
        { op: 'sync', changes: { 'setting:hideCollectionFolderPrices': { t: 3, v: '"false"' } } },
        session,
        '/api/sync',
      )
    ).status,
    400,
  );
});

test('accounts advertise and enforce a minimum of ten characters', async t => {
  const f = await fixture(t);
  const credentials = { op: 'register', email: 'length@example.test', username: 'Mage' };
  assert.equal((await f.call()).body.minPassword, 10);
  assert.equal((await f.call({ ...credentials, password: '12345678🃏' })).body.error, 'password');
  assert.equal((await f.call({ ...credentials, password: '123456789🃏' })).status, 202);
});

test('accounts store salted password hashes, verify email and use protected sessions', async (t) => {
  const f = await fixture(t);
  const result = await f.call({ op: 'register', email: 'First@example.com', username: 'First', password });
  assert.equal(result.status, 202);
  assert.equal(
    (await f.call({ op: 'login', email: 'first@example.com', password })).body.error,
    'email_unverified',
  );
  await new Promise((resolve) => setImmediate(resolve));
  const token = f.token('verify', 'first@example.com');
  assert.equal(f.app.storage.accounts.token(token, 'verify', Date.now()), null);
  assert.ok(f.app.storage.accounts.token(digest(token), 'verify', Date.now()));
  assert.equal((await f.call({ op: 'verify', token })).status, 200);
  assert.equal((await f.call({ op: 'verify', token })).body.error, 'invalid_link');
  const login = await f.call({ op: 'login', email: ' FIRST@EXAMPLE.COM ', password });
  assert.equal(login.status, 200);
  assert.match(
    login.headers.get('set-cookie'),
    /^__Host-deckhand_session=.*HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$/,
  );
  const first = f.app.storage.accounts.byEmail('first@example.com');
  assert.match(first.password_hash, /^scrypt\$131072\$8\$1\$/);
  assert.ok(!first.password_hash.includes(password));
  await f.register('second@example.com');
  assert.notEqual(
    first.password_hash,
    f.app.storage.accounts.byEmail('second@example.com').password_hash,
  );
  const session = await f.login('first@example.com');
  assert.equal((await f.call(null, session)).body.user.email, 'first@example.com');
  assert.equal(
    (await f.call({ op: 'logout' }, session, '/api/account', { 'x-csrf-token': '' })).body.error,
    'csrf',
  );
  assert.equal(
    (await f.call({ op: 'logout' }, session, '/api/account', { 'x-csrf-token': 'é'.repeat(32) }))
      .body.error,
    'csrf',
  );
  assert.equal(
    (await f.call({ op: 'logout' }, session, '/api/account', { origin: 'https://hostile.example' }))
      .status,
    403,
  );
  assert.equal((await f.call({ op: 'logout' }, session)).status, 200);
  assert.equal((await f.call(null, session)).body.user, null);
});

test('sync requires an account and never accepts another account scope or a legacy code as authority', async (t) => {
  const f = await fixture(t);
  const a = await f.register('a@example.com'),
    b = await f.register('b@example.com');
  const changes = {
    'deck:private': { t: 10, v: JSON.stringify({ id: 'private', name: 'Private', cards: [] }) },
  };
  assert.equal((await f.call({ op: 'sync', changes }, a, '/api/sync')).status, 200);
  const otherScope = f.app.storage.accounts.byEmail('a@example.com').sync_space;
  const other = await f.call(
    { op: 'sync', code: otherScope, accountId: a.user.id, since: 0 },
    b,
    '/api/sync',
  );
  assert.deepEqual(other.body.changes, {});
  assert.equal((await f.call({ op: 'probe', code: otherScope }, null, '/api/sync')).status, 401);
  assert.equal((await f.call({ op: 'create' }, null, '/api/sync')).status, 401);
  assert.equal((await f.call({ op: 'probe' }, a, '/api/sync', { 'x-csrf-token': '' })).status, 403);
  assert.equal(
    (await f.call({ op: 'sync', since: 0 }, a, '/api/sync')).body.changes['deck:private'].v,
    changes['deck:private'].v,
  );
});

test('password recovery is generic, expiring, single-use and revokes every existing session', async (t) => {
  const f = await fixture(t);
  const a = await f.register('recover@example.com'),
    b = await f.login('recover@example.com');
  const known = await f.call({ op: 'forgot', email: 'recover@example.com' });
  const unknown = await f.call({ op: 'forgot', email: 'unknown@example.com' });
  assert.deepEqual(known.body, unknown.body);
  await new Promise((resolve) => setImmediate(resolve));
  const token = f.token('reset', 'recover@example.com');
  assert.equal((await f.call({ op: 'reset', token, password: 'ninechars' })).body.error, 'password');
  assert.equal((await f.call(null, a)).body.user.email, 'recover@example.com');
  const newPassword = 'ten-chars!';
  assert.equal((await f.call({ op: 'reset', token, password: newPassword })).status, 200);
  assert.equal(
    (await f.call({ op: 'reset', token, password: newPassword })).body.error,
    'invalid_link',
  );
  assert.equal((await f.call(null, a)).body.user, null);
  assert.equal((await f.call(null, b)).body.user, null);
  assert.equal(
    (await f.call({ op: 'login', email: 'recover@example.com', password })).body.error,
    'credentials',
  );
  await f.login('recover@example.com', newPassword);
  const expired = randomBytes(32).toString('hex');
  f.app.storage.accounts.addToken(digest(expired), a.user.id, 'reset', Date.now() - 1);
  assert.equal(
    (await f.call({ op: 'reset', token: expired, password: newPassword })).body.error,
    'invalid_link',
  );
});

test('a legacy space is claimed once into an account while its data remains intact', async (t) => {
  const f = await fixture(t);
  const a = await f.register('migrate@example.com'),
    b = await f.register('different@example.com');
  const code = 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ',
    hash = idOf(code);
  f.app.storage.sync.create(hash);
  const old = {
    'deck:old': { t: 40, v: JSON.stringify({ id: 'old', name: 'Old saved deck', cards: [] }) },
  };
  f.app.storage.sync.exchange(hash, { since: 0, changes: old });
  assert.equal((await f.call({ op: 'migrate', code }, a)).status, 200);
  assert.equal((await f.call({ op: 'migrate', code }, a)).status, 200);
  assert.equal((await f.call({ op: 'migrate', code }, b)).body.error, 'legacy_unavailable');
  assert.equal(
    (await f.call({ op: 'sync', since: 0 }, a, '/api/sync')).body.changes['deck:old'].v,
    old['deck:old'].v,
  );
  assert.equal((await f.call({ op: 'sync', code, since: 0 }, null, '/api/sync')).status, 401);
  assert.equal(
    f.app.storage.sync.exchange(hash, { since: 0, changes: {} }).changes['deck:old'].v,
    old['deck:old'].v,
  );
});

test('passwords, session secrets and reset tokens never appear in stored plaintext', async (t) => {
  const f = await fixture(t);
  const session = await f.register('stored@example.com');
  await f.call({ op: 'forgot', email: 'stored@example.com' });
  await new Promise((resolve) => setImmediate(resolve));
  const reset = f.token('reset', 'stored@example.com');
  const db = new DatabaseSync(join(f.directory, 'app.sqlite'), { readOnly: true });
  try {
    const data = JSON.stringify({
      accounts: db.prepare('SELECT * FROM accounts').all(),
      sessions: db.prepare('SELECT * FROM account_sessions').all(),
      tokens: db.prepare('SELECT * FROM account_tokens').all(),
    });
    assert.ok(data.includes('stored@example.com'));
    assert.ok(!data.includes(password));
    assert.ok(!data.includes(session.cookie.split('=')[1]));
    assert.ok(!data.includes(reset));
  } finally {
    db.close();
  }
});

test('rate limits and account sessions survive a server restart', async (t) => {
  const f = await fixture(t);
  const session = await f.register('restart@example.com');
  for (let i = 0; i < 3; i++)
    assert.equal((await f.call({ op: 'forgot', email: 'restart@example.com' })).status, 202);
  await f.app.close();
  const reopened = createApp({
    databasePath: join(f.directory, 'app.sqlite'),
    dataDirectory: f.directory,
    env: { PUBLIC_URL: 'https://mtgdeckhand.com' },
  });
  await new Promise((done) => reopened.server.listen(0, '127.0.0.1', done));
  t.after(() => reopened.close());
  const origin = `http://127.0.0.1:${reopened.server.address().port}`;
  const status = await (
    await fetch(origin + '/api/account', { headers: { cookie: session.cookie } })
  ).json();
  assert.equal(status.user.email, 'restart@example.com');
  const blocked = await fetch(origin + '/api/account', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'forgot', email: 'restart@example.com' }),
  });
  assert.equal(blocked.status, 429);
});

test('without configured email local use works and signup does not create an unrecoverable account', async (t) => {
  const f = await fixture(t, { mailer: { ready: false } });
  assert.equal((await f.call(null)).body.emailReady, false);
  assert.equal(
    (await f.call({ op: 'register', email: 'offline@example.com', password })).body.error,
    'email_not_configured',
  );
  assert.equal(f.app.storage.accounts.byEmail('offline@example.com'), null);
  assert.equal((await fetch(f.base)).status, 200);
});

test('email normalization rejects invalid input and does not alter plus addresses', () => {
  assert.equal(normalizeEmail(' Person+cards@Example.COM '), 'person+cards@example.com');
  for (const invalid of ['', 'not-an-email', 'bad\r\n@example.com', 'a@localhost', null, 42])
    assert.equal(normalizeEmail(invalid), null);
});

test('mail delivery uses the configured sender and never exposes provider responses', async () => {
  const requests = [];
  const env = { EMAIL_FROM: 'Deckhand <accounts@example.test>', RESEND_API_KEY: 'test-only-key' };
  const mailer = createMailer(env, async (url, options) => {
    requests.push({ url, options });
    return Response.json({ id: 'test-message' });
  });
  await mailer.send({
    to: 'person@example.test',
    kind: 'reset',
    url: 'https://mtgdeckhand.com/#account-reset=test-token',
  });
  assert.equal(requests[0].url, 'https://api.resend.com/emails');
  const body = JSON.parse(requests[0].options.body);
  assert.equal(body.from, env.EMAIL_FROM);
  assert.deepEqual(body.to, ['person@example.test']);
  assert.match(body.text, /30 minutes/);
  assert.match(body.html, /#account-reset=test-token/);
  await mailer.send({kind:'feedback', report:{kind:'bug',title:'Review issue',message:'Example',image:Buffer.from('test attachment'),email:'reporter@example.test',version:'2.4.26'}});
  const report = JSON.parse(requests[1].options.body);
  assert.deepEqual(report.to,['support@mtgdeckhand.com']);
  assert.equal(report.reply_to,'reporter@example.test');
  assert.match(report.subject,/Review issue/);
  assert.match(report.text,/Example/);
  assert.deepEqual(report.attachments,[{filename:'screenshot.jpg',content:Buffer.from('test attachment').toString('base64')}]);
  const failed = createMailer(env, async () =>
    Response.json({ message: 'Private provider error' }, { status: 403 }),
  );
  await assert.rejects(
    () =>
      failed.send({ to: 'person@example.test', kind: 'verify', url: 'https://mtgdeckhand.com/' }),
    { message: 'email_delivery' },
  );
});

test('Google verifies signed one-time credentials and requires explicit linking', async (t) => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const f = await fixture(t, { googleKeys: publicKey });
  const origin = 'https://mtgdeckhand.com';
  const service = createAccountService({storage:f.app.storage, env:{PUBLIC_URL:origin}, keys:publicKey});
  const email = 'tester@gmail.com';
  async function attempt(extra = {}, session, key = privateKey) {
    const req = {method:'POST', headers:{origin}, socket:{remoteAddress:'127.0.0.1'}};
    const start = await service.handle(req, {op:'google-start'});
    assert.equal(start.status, 200);
    const cookie = start.headers['set-cookie'].split(';')[0];
    const credential = await new SignJWT({
      nonce: start.json.nonce, email, email_verified: true, sub: 'subject',
      iss: 'https://accounts.google.com', aud: start.json.clientId,
      exp: Math.floor(Date.now()/1000) + 60, ...extra,
    }).setProtectedHeader({ alg: 'RS256' }).setIssuedAt().sign(key);
    req.headers.cookie = session ? cookie + '; ' + session.cookie : cookie;
    req.headers['x-csrf-token'] = session?.csrf || '';
    const submit = () => service.handle(req, {op:session ? 'google-link' : 'google-login', credential, username:'Tester'});
    const res = await submit();
    assert.equal((await submit()).json.error, 'google_invalid');
    return res.json;
  }
  for (const bad of [{aud:'other'}, {iss:'other'}, {exp:1}, {nonce:'wrong'}, {email_verified:false}])
    assert.equal((await attempt(bad)).error, 'google_invalid');
  assert.equal((await attempt({}, null, (await generateKeyPair('RS256')).privateKey)).error, 'google_invalid');
  assert.equal((await attempt({email:'tester@example.com'})).error, 'google_verify');
  const session = await f.register(email);
  assert.equal((await attempt()).error, 'google_existing');
  assert.equal((await attempt({}, {...session, csrf:'bad'})).error, 'csrf');
  assert.equal((await attempt({email:'other@gmail.com'}, session)).error, 'google_email');
  const picture='https://lh3.googleusercontent.com/a/example=s96-c';
  assert.equal((await attempt({picture}, session)).user.googleLinked, true);
  assert.equal(f.app.storage.accounts.byId(session.user.id).google_picture,picture);
  await attempt({picture:'https://lh3.googleusercontent.com.example.org/test'});
  assert.equal(f.app.storage.accounts.byId(session.user.id).google_picture,null);
  assert.equal((await attempt({sub:'new'}, session)).error, 'google_linked');
  assert.equal((await attempt()).user.id, session.user.id);
  const req = {method:'POST', headers:{origin}, socket:{remoteAddress:'127.0.0.1'}};
  const verifier = randomBytes(32).toString('hex');
  const start = await service.handle(req,{op:'google-start',android:digest(verifier)});
  req.headers.cookie = start.headers['set-cookie'].split(';')[0];
  const credential = await new SignJWT({
    nonce:start.json.nonce, email, email_verified:true, sub:'subject', picture,
    iss:'https://accounts.google.com', aud:start.json.clientId, exp:Math.floor(Date.now()/1000)+60,
  }).setProtectedHeader({alg:'RS256'}).setIssuedAt().sign(privateKey);
  assert.equal((await service.handle(req,{op:'google-login',credential})).status,401);
  const ticket = await service.handle(req,{op:'google-android',credential,username:'Tester'});
  assert.equal(ticket.status,200);
  assert.equal(f.app.storage.accounts.byId(session.user.id).google_picture,picture);
  assert.equal(ticket.headers['set-cookie'],undefined);
  const redeem = {op:'google-redeem',code:ticket.json.code,verifier};
  req.headers = {};
  assert.equal((await service.handle(req,{...redeem,verifier:'0'.repeat(64)})).status,401);
  const native = await service.handle(req,redeem);
  assert.equal(native.json.user.id,session.user.id);
  assert.ok(native.headers['set-cookie']);
  assert.equal((await service.handle(req,redeem)).status,401);
  assert.equal((await attempt({sub:'new'})).error, 'google_existing');
  req.headers = {cookie:native.headers['set-cookie'].split(';')[0], 'x-csrf-token':native.json.csrf};
  const removed = await service.handle(req,{op:'delete-account',confirmation:'DELETE'});
  assert.equal(removed.status,200);
  assert.match(removed.json.unlinkCode,/^[a-f0-9]{64}$/);
  const unlink = {op:'google-unlink',code:removed.json.unlinkCode};
  assert.equal((await service.handle(req,unlink)).status,403);
  req.headers = {origin};
  assert.equal((await service.handle(req,unlink)).json.hint,'subject');
  assert.equal((await service.handle(req,unlink)).status,401);
});

test('feedback requires a verified session and stays bound to its sender', async (t) => {
  const f = await fixture(t);
  const body = { op: 'feedback', kind: 'bug', title: ' Test title ', message: '  Test report  ', version: '2.4.23' };
  assert.equal((await f.call(body)).status, 401);
  const session = await f.register('reporter@example.test');
  assert.equal((await f.call(body, { ...session, csrf: 'invalid' })).status, 403);
  for (const invalid of [{ title: undefined }, {title:' '}, {title:'bad\r\ntitle'}, { kind: 'other' }, { message: ' ' }, { message: 'a'.repeat(2001) }])
    assert.equal((await f.call({ ...body, ...invalid }, session)).status, 400);
  assert.equal((await f.call({ ...body, accountId: 'other' }, session)).status, 201);
  const db = new DatabaseSync(join(f.directory, 'app.sqlite'), { readOnly: true });
  t.after(() => db.close());
  const rows = db.prepare('SELECT * FROM feedback').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].account_id, session.user.id);
  assert.equal(rows[0].message, 'Test report');
  assert.equal(rows[0].title, 'Test title');
  assert.equal(f.messages.at(-1).report.email, 'reporter@example.test');
  assert.equal(rows[0].image, null);
  const post = (image, user) => f.call({...body, image}, user, '/api/feedback');
  const sharp = (await import('sharp')).default;
  const jpeg = await sharp({create:{width:72,height:90,channels:3,background:'red'}})
    .withMetadata().jpeg().toBuffer();
  const encoded = jpeg.toString('base64');
  assert.equal((await post(encoded, null)).status,401);
  assert.equal((await post(encoded, {...session,csrf:'no'})).status,403);
  for (const bad of [12, 'broken', '/9j/AAAA', encoded+'!', '/9j/'+'A'.repeat(2*1024*1024)])
    assert.equal((await post(bad, session)).status,400);
  assert.equal((await post(encoded, session)).status,201);
  const image = f.messages.at(-1).report.image;
  const metadata = await sharp(image).metadata();
  assert.equal(metadata.width,72);
  assert.equal(metadata.exif,undefined);
  assert.deepEqual(Buffer.from(db.prepare('SELECT image FROM feedback WHERE image IS NOT NULL').get().image),image);
});

test('Android library shares account records with web sync and rejects stale or partial transfers', async t=>{
  const id='7286819f-6c57-4503-898c-528786ad86e9';
  const card={id,name:'Scrying Glass',type_line:'Artifact',set:'uds',collector_number:'137',
    image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+id+'.jpg'}};
  const f=await fixture(t,{fetchImpl:async()=>Response.json({data:[card]})});
  const account=await f.register('native@example.test');
  const other=await f.register('other@example.test');
  const lib=(body,session=account)=>f.call(body,session,'/api/library');
  const read={op:'read',rev:-1};
  assert.equal((await lib(read,null)).status,401);
  assert.equal((await lib(read,{...account,csrf:'no'})).status,403);
  const deck={id:'a',name:'Test',cards:[],houseRules:{allowBannedDeckCards:true},description:'keep'};
  await f.call({op:'sync',changes:{'deck:a':{v:JSON.stringify(deck),t:1}}},account,'/api/sync');
  const initial=(await lib(read)).body;
  assert.equal(initial.shelves[0].name,'Test');
  const create={op:'create',rev:initial.rev,name:'Binder',format:''};
  const created=(await lib(create)).body;
  const target=created.shelves.find(s=>!s.format).id;
  const save={op:'add',rev:created.rev,ids:[id],target};
  assert.equal((await lib({...save,ids:[id,'00000000-0000-0000-0000-000000000000']})).status,422);
  const saved=(await lib(save)).body;
  assert.equal(saved.cards[0].qty,1);
  assert.equal((await lib(save)).status,409);
  const update=(await lib({...save,target:'deck:a',ids:[id,id],rev:saved.rev})).body;
  assert.equal(update.cards.find(c=>c.shelf==='deck:a').qty,2);
  assert.equal(update.cards.some(c=>c.shelf==='unsorted'),false);
  assert.equal(update.cards.filter(c=>c.shelf==='playing').reduce((n,c)=>n+c.qty,0),2);
  const web=(await f.call({op:'sync',since:0},account,'/api/sync')).body.changes;
  const edited=JSON.parse(web['deck:a'].v);
  assert.equal(edited.description,'keep');
  assert.deepEqual(edited.houseRules,deck.houseRules);
  assert.equal(edited.cards.length,2);
  assert.equal(Object.keys(web).filter(k=>k.startsWith('collection-item:')).length,2);
  assert.deepEqual((await lib({...read,rev:update.rev})).body,{rev:update.rev});
  assert.deepEqual((await lib(read,other)).body.cards,[]);
});

test('offline library operations survive a lost reply and reject concurrent web changes',async t=>{
  const f=await fixture(t);
  const user=await f.register('offline@example.test');
  const lib=body=>f.call(body,user,'/api/library');
  const id='7286819f-6c57-4503-898c-528786ad86e9';
  const c={id,name:'Scrying Glass',type_line:'Artifact',set:'uds',collector_number:'137'};
  const deck={id:'a',name:'Native',cards:[{...c,proxy:true}],houseRules:{allowBannedDeckCards:true}};
  const web=changes=>f.call({op:'sync',changes},user,'/api/sync');
  await web({'deck:a':{v:JSON.stringify(deck),t:1}});
  let snap=(await lib({op:'read',rev:-1})).body;
  const change={op:'edit',target:'deck:a',card:snap.cards[0],rev:snap.rev,delta:0,field:'proxy',value:false,requestId:id};
  snap=(await lib(change)).body;
  assert.equal(snap.cards.find(c=>c.shelf==='playing').qty,1);
  assert.deepEqual((await lib(change)).body,snap);
  const row=snap.cards.find(c=>c.shelf==='all');
  assert.equal((await lib({op:'edit',rev:snap.rev,target:row.record,delta:-1})).status,422);
  const adjust={op:'edit',rev:snap.rev,target:row.record,delta:1};
  await web({'binder:red':{t:2,v:JSON.stringify({name:'Red',id:'red'})}});
  assert.equal((await lib(adjust)).status,409);
  snap=(await lib({op:'read',rev:-1})).body;
  snap=(await lib({...adjust,rev:snap.rev})).body;
  assert.equal(snap.cards.find(c=>c.shelf==='unsorted').qty,1);
  snap=(await lib({op:'edit',rev:snap.rev,target:'deck:a',card:snap.cards.find(c=>c.shelf==='deck:a'),delta:0,field:'section',value:'Sideboard'})).body;
  assert.equal(snap.cards.find(c=>c.shelf==='deck:a').section,'Sideboard');
  snap=(await lib({op:'delete',target:'deck:a',rev:snap.rev})).body;
  assert.equal(snap.cards.find(c=>c.shelf==='unsorted').qty,2);
  assert.equal((await web({})).body.changes['deck:a'].del,1);
});

test('Android collection edits preserve stacks, web tags and proxy demand',async t=>{
  const id='7286819f-6c57-4503-898c-528786ad86e9',alt='7286819f-6c57-4503-898c-528786ad86ea';
  const name='Scrying Glass';
  const card={id,name,type_line:'Artifact',set:'uds',collector_number:'137',prices:{eur:'1.21'},
    image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+id+'.jpg'}};
  const cards=[card,{...card,id:alt,set:'plst',finishes:['foil'],image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+alt+'.jpg'}}];
  const f=await fixture(t,{fetchImpl:async()=>Response.json({data:cards})});
  const user=await f.register('collect@example.test');
  const deck={id:'a',name:'Native',cards:[{...card,proxy:true}]};
  await f.call({op:'sync',changes:{'deck:a':{v:JSON.stringify(deck),t:1},
    globalTags:{v:JSON.stringify({Other:['keep']}),t:1}}},user,'/api/sync');
  let snap={rev:-1};
  const send=async data=>{
    const reply=await f.call({...data,rev:snap.rev},user,'/api/library');
    assert.equal(reply.status,200,JSON.stringify(reply.body));
    snap=reply.body;
  };
  const get=shelf=>snap.cards.find(c=>c.shelf===shelf);
  await send({op:'read'});
  assert.equal(get('wants').section,'Native');
  assert.equal(get('wants').proxyQty,1);
  await send({op:'createWantList',name:'Draft'});
  const first=snap.wantLists[0].id;
  await send({op:'createWantList',name:'Gifts'});
  const secondList=snap.wantLists.find(l=>l.name==='Gifts').id;
  await send({op:'want',name:'Fallback',printing:'name:Fallback',listId:first});
  assert.equal(snap.cards.find(c=>c.name==='Fallback').printing,'name:Fallback');
  await send({op:'want',name:'Fallback',remove:true,listId:first});
  await send({op:'want',cards:[{name,printing:id}],listId:first});
  await send({op:'want',name,printing:id,listId:secondList});
  assert.deepEqual(get('wants').listIds,[first,secondList]);
  assert.equal(get('wants').qty,1);
  assert.equal(snap.shelves.length,1);
  await send({op:'want',name,remove:true,listId:first});
  assert.deepEqual(get('wants').listIds,[secondList]);
  await send({op:'want',name,remove:true,listId:secondList});
  assert.equal(get('wants').record,undefined);
  assert.equal(get('wants').proxyQty,1);
  assert.equal((await f.call({op:'want',rev:snap.rev,name,printing:id,listId:'missing'},user,'/api/library')).status,400);
  await send({op:'want',cards:[{name,printing:id},{name:'Sol Ring',printing:alt}]});
  assert.equal(snap.cards.filter(c=>c.shelf==='wants').length,2);
  assert.equal(get('all'),undefined);
  await send({op:'want',name:'Sol Ring',remove:true});
  await send({op:'want',name,printing:id});
  assert.equal(get('wants').qty,1);
  await send({op:'tag',name,value:'Ramp'});
  assert.deepEqual(snap.tags,{Other:['keep'],[name]:['Ramp']});
  await send({op:'add',target:'unsorted',ids:[id],acquire:true});
  assert.equal(get('deck:a').proxy,false);
  assert.equal(get('wants'),undefined);
  assert.equal(get('playing').qty,1);
  const rec=get('all').record;
  const remove=qty=>({op:'removeCollection',selection:[{record:rec,qty}]});
  assert.equal((await f.call({...remove(1),rev:snap.rev},user,'/api/library')).status,422);
  await send({op:'edit',target:rec,delta:1});
  await send(remove(1));
  assert.equal(get('all').qty,1);
  assert.equal(get('playing').qty,1);
  assert.equal(get('all').eur,1.21);
  await send({op:'create',name:'Foils'});
  const binder=snap.shelves.find(s=>!s.format).id;
  await send({op:'edit',target:get('all').record,delta:1});
  const move = qty => ({op:'moveCollection',target:binder,selection:[{record:get('unsorted').record,qty}]});
  assert.equal((await f.call({...move(2),rev:snap.rev},user,'/api/library')).status,422);
  await send(move(1));
  assert.equal(get('playing').qty,1);
  assert.equal(get(binder).qty,1);
  await send({op:'moveCollection',target:'unsorted',selection:[{record:get(binder).record,qty:1}]});
  assert.equal(get('all').qty,2);
  await send({op:'edit',target:get('unsorted').record,delta:0,field:'binder',value:binder});
  assert.equal(get(binder).qty,1);
  await send({op:'edit',target:get(binder).record,delta:0,field:'printing',value:alt});
  assert.equal(get(binder).printing,alt);
  assert.equal(get(binder).foil,true);
  await send({op:'edit',target:get(binder).record,delta:0,field:'printing',value:id,foil:false});
  assert.equal(get(binder).foil,false);
  assert.equal(get(binder).printing,id);
  assert.equal(get('playing').printing,id);
  await send({op:'tag',name,value:'ramp',remove:true});
  assert.deepEqual(snap.tags,{Other:['keep']});
  await send({op:'create',name:'Second deck',format:'modern'});
  const second=snap.shelves.find(s=>s.name==='Second deck').id;
  await send({op:'add',target:second,ids:[id],proxy:true});
  await send({op:'add',target:'deck:a',ids:[id],proxy:true});
  assert.deepEqual(get('wants').wantedBy.sort(),[second,'deck:a'].sort());
  await send({op:'add',target:'unsorted',ids:[id],acquire:true,acquireDeck:second});
  assert.equal(get(second).proxy,false);
  assert.deepEqual(get('wants').wantedBy,['deck:a']);
  const stale=await f.call({op:'add',target:'unsorted',ids:[id],acquire:true,acquireDeck:second,rev:snap.rev},user,'/api/library');
  assert.equal(stale.status,422);
  await send({op:'add',target:binder,ids:[id],acquire:true,acquireDeck:''});
  assert.deepEqual(get('wants').wantedBy,['deck:a']);
});

test('Android trades share web drafts, reserve spare stock, and confirm once at the reviewed revision',async t=>{
  const id='7286819f-6c57-4503-898c-528786ad86e9',alt='7286819f-6c57-4503-898c-528786ad86ea';
  const c={id,name:'Scrying Glass',type_line:'Artifact',set:'uds',collector_number:'137',prices:{eur:'1.21'},
    image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+id+'.jpg'}};
  const other='7286819f-6c57-4503-898c-528786ad86eb';
  const cards=[c,{...c,id:other,name:'Lotus Petal',set:'tst'},{...c,id:alt,name:'Lotus Petal',set:'tmp',collector_number:'294',image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+alt+'.jpg'}}];
  const f=await fixture(t,{fetchImpl:async()=>Response.json({data:cards})});
  const user=await f.register('trade@example.test');
  const web=data=>f.call({op:'sync',...data},user,'/api/sync');
  const deck={id:'a',name:'Native',cards:[c]};
  await web({changes:{'deck:a':{v:JSON.stringify(deck),t:1},trade:{v:JSON.stringify({a:[],b:[],partnerName:'Alex'}),t:1}}});
  let snap={rev:-1};
  const send=async(data,status=200)=>{
    const reply=await f.call({op:'trade',rev:snap.rev,...data},user,'/api/library');
    assert.equal(reply.status,status,JSON.stringify(reply.body));
    if(status===200)snap=reply.body;
  };
  await send({op:'read'});
  assert.equal(snap.trade.partnerName,'Alex');
  await send({op:'add',ids:[id,id],target:'unsorted'});
  const give={action:'add',side:'b',target:snap.cards.find(c=>c.shelf==='all').record};
  await send(give);
  await send(give,422);
  await send({action:'add',side:'a',value:alt});
  await send({action:'adjust',side:'a',index:0,delta:1,tradeOnly:true});
  assert.deepEqual(Object.keys(snap).sort(),['rev','trade']);
  assert.equal(snap.trade.a[0].qty,2);
  await send({action:'printing',side:'a',index:0,value:id},422);
  await send({action:'printing',side:'a',index:0,value:other,tradeOnly:true});
  assert.equal(snap.trade.a[0].set,'tst');
  assert.equal(snap.trade.a[0].qty,2);
  assert.equal(snap.trade.b[0].record,give.target);
  await send({action:'name',name:'Morgan'});
  const reviewed=snap.rev;
  await web({changes:{'binder:test':{v:JSON.stringify({id:'test',name:'Spare'}),t:2}}});
  await send({action:'confirm'},409);
  await send({op:'read',rev:-1});
  assert.ok(snap.rev>reviewed);
  assert.equal(snap.trade.b.length,1);
  const confirm={action:'confirm',requestId:id,rev:snap.rev,tradeOnly:true,reviewedPrices:[2.57,null]};
  await send(confirm);
  await send(confirm);
  assert.equal(snap.cards.find(c=>c.shelf==='playing').qty,1);
  assert.equal(snap.cards.find(c=>c.shelf==='unsorted').name,'Lotus Petal');
  assert.equal(snap.cards.find(c=>c.shelf==='unsorted').qty,2);
  const trade=JSON.parse((await web({since:0})).body.changes.trade.v);
  assert.deepEqual(trade.a,[]);
  assert.deepEqual(trade.b,[]);
  assert.equal(trade.history.length,1);
  assert.equal(trade.history[0].a[0].eur,2.57);
  assert.equal(trade.history[0].partnerName,'Morgan');
  assert.equal(trade.history[0].b[0].source.condition,'NM');
  const target={index:0,at:trade.history[0].at};
  await send({...target,action:'historyName',name:'Jo'});
  assert.equal(snap.trade.history[0].partnerName,'Jo');
  await send({...target,action:'historyRemove',at:1},422);
  const copies=snap.cards;
  await send({...target,action:'historyRemove'});
  assert.deepEqual(snap.trade.history,[]);
  assert.deepEqual(snap.cards,copies);
});

test('Android deck import keeps all boards and rolls back unresolved printings',async t=>{
  const id='7286819f-6c57-4503-898c-528786ad86e9';
  const card={id,name:'Sample',type_line:'Creature',set:'uds',collector_number:'137'};
  const f=await fixture(t,{fetchImpl:async()=>Response.json({data:[card]})});
  const user=await f.register('deckimport@example.test');
  const lib=body=>f.call(body,user,'/api/library');
  const initial=(await lib({op:'read',rev:-1})).body;
  const data={op:'import',name:'New deck',format:'commander',proxy:true,rev:initial.rev,
    ids:Array(5).fill(id),boards:['Commander','','Sideboard','Maybeboard','Companion'],requestId:id};
  assert.equal((await lib({...data,ids:[...data.ids.slice(1),'00000000-0000-0000-0000-000000000000']})).status,422);
  assert.equal((await lib({...data,boards:['Commander']})).status,400);
  const saved=(await lib(data)).body;
  assert.equal(saved.shelves.length,1);
  assert.equal(saved.shelves[0].companion,'Sample');
  assert.equal(saved.cards.some(c=>c.shelf==='all'),false);
  assert.deepEqual((await lib(data)).body,saved);
  const web=(await f.call({op:'sync',since:0},user,'/api/sync')).body.changes;
  const deck=JSON.parse(web[saved.shelves[0].id].v);
  assert.equal(deck.admiral.name,'Sample');
  assert.equal(deck.cards.length,1);
  assert.equal(deck.sideboard.length,1);
  assert.equal(deck.maybeboard.length,2);
});

test('Android deck options preserve ownership and isolate the companion on the web maybeboard',async t=>{
  const id='7286819f-6c57-4503-898c-528786ad86e9';
  const card={id,name:'Sample',type_line:'Creature',set:'uds',collector_number:'137'};
  const f=await fixture(t,{fetchImpl:async()=>Response.json({data:[card]})});
  const user=await f.register('decksettings@example.test');
  let snap={rev:-1};
  async function send(op,data={}){
    const res=await f.call({op,rev:snap.rev,...data},user,'/api/library');
    assert.equal(res.status,200,JSON.stringify(res.body));
    snap=res.body;
  }
  await send('read');
  const options={format:'commander',name:'Sample',fav:true,houseRules:{allowBannedDeckCards:true}};
  await send('create',options);
  const target=snap.shelves[0].id;
  assert.equal(snap.shelves[0].fav,true);
  assert.deepEqual(snap.shelves[0].houseRules,options.houseRules);
  const landSettings={curve:false,mdfc:true,ramp:true,factor:0.35,strategy:true,offset:-2};
  await send('rename',{...options,target,landSettings});
  assert.deepEqual(snap.shelves[0].landSettings,landSettings);
  for (const board of ['Sideboard','Maybeboard']) {
    await send('add',{target,ids:[id],board,proxy:true});
    const pick=snap.cards.find(c=>c.shelf===target);
    assert.equal(snap.shelves[0].journal[0].name,'Added 1 × Sample to '+board);
    assert.equal(snap.shelves[0].journal[0].printing,id);
    assert.equal(pick.section,board);
    assert.equal(pick.proxy,true);
    await send('bulk',{target,selection:[pick],action:'Remove'});
    assert.equal(snap.shelves[0].journal[0].name,'Removed 1 × Sample from '+board);
  }
  await send('add',{target,ids:[id]});
  const slot=()=>snap.cards.find(c=>c.shelf===target);
  await send('edit',{target,card:slot(),delta:0,field:'section',value:'Companion'});
  assert.equal(slot().section,'Companion');
  assert.equal(snap.shelves[0].companion,'Sample');
  await send('cover',{target,printing:id,name:card.name});
  assert.equal(snap.shelves[0].coverId,id);
  await send('duplicate',{target,name:'Second build'});
  const copy=snap.shelves.find(s=>s.id!==target);
  assert.equal(copy.name,'Second build');
  assert.equal(copy.fav,false);
  assert.equal(copy.companion,'Sample');
  assert.deepEqual(copy.houseRules,options.houseRules);
  assert.equal(snap.cards.find(c=>c.shelf===copy.id).section,'Companion');
  assert.equal(snap.cards.find(c=>c.shelf==='all').qty,1);
  await send('delete',{target:copy.id});
  assert.equal(slot().section,'Companion');
  await send('rename',{...options,target,bracket:4,virtual:true});
  assert.equal(snap.shelves.find(s=>s.id===target).bracket,4);
  assert.equal(slot().proxy,true);
  assert.equal(snap.cards.find(c=>c.shelf==='unsorted').qty,1);
  await send('rename',{...options,target,bracket:0,virtual:false});
  assert.equal(snap.shelves.find(s=>s.id===target).bracket,undefined);
  assert.equal(slot().proxy,true);
  await send('edit',{target,card:slot(),delta:0,field:'section',value:''});
  assert.equal(snap.shelves[0].companion,undefined);
  await send('bulk',{target,selection:[slot()],action:'Maybeboard'});
  assert.equal(slot().section,'Maybeboard');
  await send('bulk',{target,selection:[slot()],action:'Remove'});
  assert.equal(slot(),undefined);
  assert.equal(snap.cards.find(c=>c.shelf==='all').qty,1);
  await send('rename',{...options,target,format:'modern'});
  await send('add',{target,ids:[id]});
  await send('edit',{target,card:slot(),delta:0,field:'section',value:'Companion'});
  const changes=(await f.call({op:'sync',since:0},user,'/api/sync')).body.changes;
  assert.equal(JSON.parse(changes[target].v).sideboard[0].name,'Sample');
  assert.equal(slot().section,'Companion');
});

test('Android saves a separate web-compatible table and updates deck logs without losing games',async t=>{
  const f=await fixture(t);
  const user=await f.register('games@example.test');
  let snap={rev:-1};
  async function send(op,data={}){
    const res=await f.call({op,rev:snap.rev,...data},user,'/api/library');
    assert.equal(res.status,200,JSON.stringify(res.body));
    snap=res.body;
  }
  await send('read');
  const save={start:40,active:1,turnNum:16,timer:true,elapsed:1000,format:'Commander',
    players:[{name:'Player A',life:36,damage:{1:3},monarch:true,counters:{Tax:4,U:1}},
      {name:'Player B',life:40,dungeon:'Undercity',room:'Secret Entrance'}],
    events:[{kind:'Life',amount:-1,player:0},{kind:'Commander',amount:3,player:0,from:1},{kind:'Monarch',player:0,amount:1}]};
  await send('saveGame',save);
  const game=snap.games[0];
  assert.equal(game.initial[0].life,40);
  assert.equal(game.initial[1].room,'Secret Entrance');
  assert.equal(game.counters[0].Tax,4);
  assert.equal(game.events[1].amount,3);
  assert.equal(game.elapsed,1000);
  assert.equal(game.turnNum,16);
  await send('create',{name:'Deck',format:'commander',description:'My deck'});
  assert.equal(snap.shelves[0].description,'My deck');
  const target=snap.shelves[0].id;
  await send('logGame',{target,game:{res:'W',pod:4,play:'',opp:'Table',mana:'ok',mull:1,note:'Nice'}});
  const changes=(await f.call({op:'sync',since:0},user,'/api/sync')).body.changes;
  const stored=JSON.parse(Object.entries(changes).find(([key])=>key.startsWith('saved-game:'))[1].v);
  assert.equal(stored.d.layout,'2f');
  assert.equal(stored.d.players[0].counters.commander.value,2);
  assert.equal(stored.d.players[1].dg.id,'uc');
  assert.equal(stored.d.history[1].life,36);
  assert.equal(JSON.parse(changes[target].v).playLog[0].note,'Nice');
  await send('logGame',{target,remove:snap.shelves[0].playLog[0].t});
  assert.equal(snap.shelves[0].playLog.length,0);
  assert.equal(snap.games.length,1);
  await send('saveGame',{...save,layout:'4m',players:[...save.players,{name:'C',life:40},{name:'D',life:40}]});
  assert.ok(snap.games.some(g=>g.layout==='4m'));
  await send('clearLifeHistory');
  assert.equal(snap.games.length,2);
  assert.ok(snap.games.every(g=>g.events.length===0 && g.initial[0].life===36 && g.counters[0].Tax===4));
});

test('Android binder rules sync with web, file new copies and preserve owned quantities',async t=>{
  const id='7286819f-6c57-4503-898c-528786ad86e9';
  const card={id,name:'Sample',type_line:'Artifact Creature',set:'uds',collector_number:'137',
    rarity:'rare',colors:['U'],prices:{eur:'4.50'}};
  const f=await fixture(t,{fetchImpl:async()=>Response.json({data:[card]})});
  const user=await f.register('binderlayout@example.test');
  let snap={rev:-1};
  async function send(op,data={}){
    const res=await f.call({op,rev:snap.rev,...data},user,'/api/library');
    assert.equal(res.status,200,JSON.stringify(res.body));
    snap=res.body;
  }
  await send('read');
  await send('add',{target:'unsorted',ids:[id]});
  const binderSettings={glyphs:['U','rR'],view:{group:'color',sort:'price',sortDir:'desc'},
    rules:{type:['Creature'],color:['U'],rarity:['rare'],finish:['nonfoil'],price:{min:2,max:5}}};
  await send('create',{name:'Blue',binderSettings});
  const target=snap.shelves[0].id;
  assert.deepEqual(snap.shelves[0].binderSettings,binderSettings);
  await send('rename',{target,name:'Blue',binderSettings:{...binderSettings,friendsVisible:true}});
  await send('cover',{target,printing:id,name:card.name});
  assert.equal(snap.shelves[0].coverId,id);
  assert.deepEqual(snap.shelves[0].binderSettings,{...binderSettings,friendsVisible:true});
  assert.equal(snap.cards.find(c=>c.shelf===target).qty,1);
  await send('add',{target:'unsorted',ids:[id]});
  assert.equal(snap.cards.find(c=>c.shelf===target).qty,2);
  await send('create',{name:'Another',binderSettings:{...binderSettings,rules:{type:['Artifact']}}});
  assert.equal(snap.cards.find(c=>c.shelf===target).qty,2);
  const changes=(await f.call({op:'sync',since:0},user,'/api/sync')).body.changes;
  assert.deepEqual(JSON.parse(changes[target].v).view,binderSettings.view);
  assert.equal(JSON.parse(changes[target].v).coverArt.image,'https://cards.scryfall.io/art_crop/front/7/2/'+id+'.jpg');
  await send('cover',{target,printing:''});
  assert.equal(snap.shelves.find(s=>s.id===target).coverId,undefined);
  await send('delete',{target});
  assert.equal(snap.cards.find(c=>c.shelf==='unsorted').qty,2);
  const item=snap.cards.find(c=>c.shelf==='unsorted');
  const removal={record:item.record,qty:2};
  assert.equal((await f.call({rev:snap.rev,op:'removeCollection',selection:[removal,removal]},user,'/api/library')).status,400);
  await send('removeCollection',{selection:[removal]});
  assert.equal(snap.cards.length,0);
});

test('registration requires a username and confirmed deletion clears only the signed-in library',async t=>{
  const f=await fixture(t);
  const email='erase@example.test';
  assert.equal((await f.call({op:'register',email,password,username:'  '})).body.error,'username');
  const a=await f.register(email);
  const second=await f.login(email);
  const b=await f.register('retain@example.test');
  const space=f.app.storage.accounts.byEmail(email).sync_space;
  const createdAt='2026-10-12T10:00:00Z';
  const deck={id:'test',name:'Test',cards:[],createdAt,changelog:[{name:'Plains',type:'add',ts:1781234567890}]};
  const changes={'deck:test':{t:10,v:JSON.stringify(deck)}};
  assert.equal((await f.call({op:'sync',changes},a,'/api/sync')).status,200);
  const library=(await f.call({op:'read',rev:-1},a,'/api/library')).body;
  assert.equal(library.journalMetadata,true);
  assert.equal(library.shelves[0].journal[0].name,'Plains');
  assert.equal(library.shelves[0].createdAt,Date.parse(createdAt));
  const op='delete-account';
  assert.equal((await f.call({op,confirmation:'delete'},a)).status,400);
  assert.equal((await f.call({op,confirmation:'DELETE'},null)).status,401);
  assert.equal((await f.call({op,confirmation:'DELETE'},a)).status,200);
  assert.equal((await f.call({op:'read',rev:-1},second,'/api/library')).status,401);
  assert.equal((await f.call({op:'read',rev:-1},b,'/api/library')).status,200);
  assert.equal(f.app.storage.accounts.byEmail(email),null);
  const db=new DatabaseSync(join(f.directory,'app.sqlite'));
  try{
    for(const table of ['sync_records','library_receipts','sync_links'])
      assert.equal(db.prepare('SELECT count(*) AS n FROM '+table+' WHERE code_hash=?').get(space).n,0);
  }finally{db.close()}
});

test('Only accepted friends can see connections, with viewer-specific actions and no library details', async t=>{
  const f=await fixture(t);
  const a=await f.register('a@example.test','Alpha'),b=await f.register('b@example.test','Bravo'),c=await f.register('c@example.test','Charlie');
  const pg=(user,op,handle)=>f.call({op,handle},user,'/api/playgroup');
  const ah=(await pg(a,'status')).body.me.handle,bh=(await pg(b,'status')).body.me.handle,ch=(await pg(c,'status')).body.me.handle;
  const list=()=>pg(a,'connections',bh);
  const count=async()=>(await pg(a,'list')).body.friends.find(p=>p.handle===bh).friendCount;
  assert.equal((await pg(null,'connections',bh)).status,401);
  assert.equal((await list()).status,403);
  await pg(a,'request',bh);
  assert.equal((await list()).status,403);
  await pg(b,'accept',ah);
  await pg(b,'request',ch);
  assert.equal(await count(),1);
  assert.deepEqual((await list()).body.connections,[{name:'Alpha',handle:ah,status:'self'}]);
  await pg(c,'accept',bh);
  assert.equal(await count(),2);
  assert.deepEqual((await list()).body.connections[1],{name:'Charlie',handle:ch,status:'available'});
  assert.equal((await pg(a,'connections',ch)).status,403);
  assert.equal((await pg(a,'wants',ch)).status,403);
  await pg(a,'request',ch);
  assert.equal((await list()).body.connections[1].status,'outgoing');
  assert.equal((await pg(c,'connections',bh)).body.connections[0].status,'incoming');
  await pg(c,'accept',ah);
  assert.equal((await list()).body.connections[1].status,'friend');
  await pg(a,'remove',bh);
  assert.equal((await list()).status,403);
});

test('Avatar and foreground activity are shared with friends, aliases stay private',async t=>{
  const f=await fixture(t);
  const a=await f.register('a@example.test','Alpha'),b=await f.register('b@example.test','Bravo'),c=await f.register('c@example.test','Charlie');
  const pg=(user,op,extra={})=>f.call({op,...extra},user,'/api/playgroup');
  const handle=(await pg(a,'status')).body.me.handle;
  const friend=(await pg(b,'status')).body.me.handle;
  const art='0000419b-0bba-4488-8f7a-6194544ce91e';
  const presence=async who=>(await pg(who,'status',{presence:'1'})).body.activities;
  const alias=nickname=>pg(b,'friend-nickname',{handle,nickname});
  assert.equal((await pg(a,'profile-avatar',{printing:'https://example.test/'})).status,400);
  assert.equal((await pg(b,'profile-avatar',{handle,printing:art})).status,403);
  const picture=(await pg(a,'profile-avatar',{printing:art})).body.avatar;
  assert.ok(picture.endsWith(art+'.jpg'));
  await pg(a,'status',{screen:'edit'});
  await pg(b,'request',{handle});
  assert.deepEqual(await presence(b),{});
  assert.equal((await alias('Alex')).status,403);
  await pg(a,'accept',{handle:friend});
  assert.equal((await alias('x'.repeat(41))).status,400);
  assert.equal((await alias('  Alex  ')).body.nickname,'Alex');
  const member=(await pg(b,'list')).body.friends[0];
  assert.equal(member.nickname,'Alex');
  assert.equal(member.name,'Alpha');
  assert.equal(member.avatar,picture);
  assert.equal(member.activityLabel,'Editing a deck');
  const save = (shareType,t) => f.call({op:'sync',changes:{'deck:test':{
    t,v:JSON.stringify({id:'test',name:'Cycling Legends',shareType,cards:[]})
  }}},a,'/api/sync');
  await save('friends',1);
  await pg(a,'status',{screen:'edit',editingDeck:'deck:test'});
  assert.deepEqual(await presence(b),{[handle]:'Editing deck: Cycling Legends'});
  assert.equal((await pg(b,'list')).body.friends[0].activityLabel,'Editing deck: Cycling Legends');
  assert.deepEqual(await presence(c),{});
  await save('private',2);
  assert.deepEqual(await presence(b),{[handle]:'Editing a deck'});
  await save('public',3);
  assert.deepEqual(await presence(b),{[handle]:'Editing a deck'});
  await save('friends',4);
  await pg(a,'status',{screen:'edit'});
  assert.deepEqual(await presence(b),{[handle]:'Editing a deck'});
  assert.equal((await pg(a,'list')).body.friends[0].nickname,undefined);
  assert.deepEqual(await presence(c),{});
  assert.deepEqual((await pg(c,'search',{query:handle})).body.matches,[{name:'Alpha',handle}]);
  await pg(a,'status',{screen:'search'});
  await pg(a,'status',{screen:'my secret query'});
  assert.deepEqual(await presence(b),{[handle]:'Searching cards'});
  await alias('');
  assert.equal((await pg(b,'list')).body.friends[0].nickname,undefined);
  await alias('Old nickname');
  await pg(a,'profile-avatar',{printing:''});
  await pg(a,'remove',{handle:friend});
  assert.deepEqual(await presence(b),{});
  await pg(a,'request',{handle:friend});
  const restored=(await pg(b,'accept',{handle})).body.friends[0];
  assert.equal(restored.nickname,undefined);
  assert.equal(restored.avatar,undefined);
});

test('Playgroup requires acceptance and checks current deck visibility for every operation',async t=>{
  const f=await fixture(t);
  const a=await f.register('a@example.test','Alpha'),b=await f.register('b@example.test','Bravo'),c=await f.register('c@example.test','Charlie');
  const pg=(user,op,extra={})=>f.call({op,...extra},user,'/api/playgroup');
  assert.equal((await pg(null,'list')).status,401);
  const handle=(await pg(a,'status')).body.me.handle;
  assert.equal((await pg(a,'search',{query:'bravo'})).body.matches[0].name,'Bravo');
  const friend=(await pg(b,'status')).body.me.handle;
  const target={handle,deck:'deck:one'};
  assert.equal((await pg(a,'request',{handle})).status,404);
  assert.equal((await pg(a,'search',{query:handle})).body.matches.length,0);
  const save=(shareType,t)=>f.call({op:'sync',changes:{'deck:one':{t,v:JSON.stringify({id:'one',name:'Sample',admiral:{name:'A',color_identity:['B','U'],id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'},coverArt:{key:'0000419b-0bba-4488-8f7a-6194544ce91e'},cards:[{name:'Island',id:'0000419b-0bba-4488-8f7a-6194544ce91e'}],shareType,updatedAt:123,secret:'hidden',
    changelog:[{ts:42,type:'add',name:'Island',reason:'hidden',card:{name:'Island',notes:'hidden'}},
      {ts:99,type:'remove',name:'Plains',id:'hidden',prev:{secret:'hidden'}}]})}}},a,'/api/sync');
  await save('friends',1);
  assert.equal((await pg(b,'search',{query:handle})).body.matches[0].name,'Alpha');
  await pg(b,'request',{handle});
  const presence=async()=> (await pg(b,'status',{presence:'1'})).body.presence;
  assert.deepEqual(await presence(),{});
  assert.equal((await pg(b,'accept',{handle})).status,403);
  assert.equal((await pg(b,'deck',target)).status,404);
  assert.equal((await pg(a,'accept',{handle:friend})).body.friends.length,1);
  const list=(await pg(b,'list')).body;
  assert.deepEqual(await presence(),{[handle]:list.friends[0].seen});
  assert.equal(list.friends[0].decks[0].name,'Sample');
  assert.equal(list.friends[0].decks[0].bracket,2);
  assert.equal(list.friends[0].decks[0].colors,'UB');
  assert.equal(list.friends[0].decks[0].commanderId,'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  assert.equal(list.friends[0].decks[0].coverId,'0000419b-0bba-4488-8f7a-6194544ce91e');
  assert.equal(list.friends[0].name,'Alpha');
  assert.ok(list.friends[0].joined>0);
  assert.ok(!JSON.stringify(list).includes('@example.test'));
  const art='0000419b-0bba-4488-8f7a-6194544ce91e';
  assert.equal((await pg(a,'profile-art',{printing:'https://example.test/'})).status,400);
  assert.equal((await pg(b,'profile-art',{printing:art,handle})).status,403);
  assert.equal((await pg(a,'profile-art',{printing:art})).status,200);
  const ownProfile=(await pg(a,'list')).body.me;
  assert.equal(ownProfile.banner,art);
  assert.equal(ownProfile.friendCount,1);
  assert.deepEqual(ownProfile.decks,list.friends[0].decks);
  assert.equal((await pg(b,'list')).body.friends[0].banner,art);
  assert.equal((await pg(a,'connections',{handle})).body.connections[0].handle,friend);
  assert.equal((await pg(a,'wants',{handle})).status,200);
  assert.equal((await pg(a,'trade',{handle,action:'request'})).status,403);
  await pg(a,'profile-art',{printing:''});
  assert.equal((await pg(b,'list')).body.friends[0].banner,undefined);
  const detail=(await pg(b,'deck',target)).body.payload;
  assert.deepEqual(detail.c,['Island']);
  assert.equal(detail.secret,undefined);
  assert.deepEqual(detail.journal,[{ts:99,type:'remove',name:'Plains'},{ts:42,type:'add',name:'Island'}]);
  assert.equal((await pg(c,'comment',{...target,message:'Hi'})).status,404);
  assert.equal((await pg(b,'comment',{...target,message:'Hi'})).body.comments[0].message,'Hi');
  assert.equal((await pg(a,'status')).body.notices[0].count,1);
  const note=(await pg(a,'alerts',{since:'0'})).body.activity[0];
  assert.match(note.body,/Bravo commented on Sample · Hi/);
  assert.equal((await pg(b,'open-alert',{token:note.token})).status,404);
  assert.deepEqual((await pg(a,'open-alert',{token:note.token})).body.target,note);
  assert.equal((await pg(c,'like-deck',{...target,like:'yes'})).status,404);
  assert.equal((await pg(a,'like-deck',{deck:target.deck,like:'yes'})).status,400);
  for(const like of ['yes','yes','no']){
    const result=await pg(b,'like-deck',{...target,like});
    assert.deepEqual(result.body,{mine:false,likes:like==='yes'?1:0,liked:like==='yes'});
  }
  const history=async user=>(await pg(user,'notifications')).body.notifications;
  const beforeLike=await history(a);
  assert.equal(beforeLike[0].target.token,note.token);
  assert.equal(beforeLike[0].unseen,true);
  assert.equal((await history(c)).length,0);
  await pg(b,'like-deck',{...target,like:'yes'});
  await pg(b,'like-deck',{...target,like:'yes'});
  await pg(a,'seen-notifications',{through:beforeLike[0].sequence});
  assert.equal((await pg(a,'status')).body.unseen,1);
  const recent=await history(a);
  assert.equal(recent[0].body,'Bravo liked your deck Sample');
  assert.equal(recent[1].unseen,false);
  await pg(a,'seen-notifications',{through:recent[0].sequence});
  assert.equal((await pg(a,'status')).body.unseen,0);
  assert.equal((await history(a)).length,recent.length);
  await pg(b,'like-deck',{...target,like:'no'});
  const [parent]=(await pg(a,'comments',{deck:target.deck})).body.comments;
  assert.equal(parent.mine,false);
  assert.equal((await pg(a,'comment',{deck:target.deck,message:'Bad',replyTo:parent.id+1})).status,400);
  const [reply]=(await pg(a,'comment',{deck:target.deck,message:'Hello',replyTo:String(parent.id)})).body.comments;
  assert.equal(reply.replyMessage,'Hi');
  assert.equal(reply.replyName,'Bravo');
  assert.equal((await pg(b,'status')).body.notices[0].handle,handle);
  const reaction=await pg(a,'react',{deck:target.deck,comment:parent.id,like:'yes'});
  assert.equal(reaction.body.comments[1].likes,1);
  assert.equal(reaction.body.comments[1].liked,true);
  assert.ok((await pg(b,'alerts')).body.events.comments>0);
  const {activity}=(await pg(b,'alerts',{since:0})).body;
  assert.equal(activity.length,2);
  assert.match(activity[0].body,/Alpha liked your comment on Sample · Hi/);
  assert.equal(activity[0].comment,parent.id);
  assert.match(activity[1].body,/Alpha replied to your comment on Sample · Hello/);
  assert.equal(activity[1].comment,reply.id);
  assert.deepEqual((await pg(b,'alerts',{since:activity[1].stamp})).body.activity,[activity[0]]);
  assert.equal(reply.mine,true);
  assert.equal((await pg(b,'comments',target)).body.comments[0].replyTo,parent.id);
  assert.deepEqual((await pg(a,'status')).body.notices,[]);
  const edit=(user,post,message)=>pg(user,'edit-comment',{deck:target.deck,handle:user===a?'':handle,
    comment:post.id,posted:post.posted,message});
  assert.equal((await edit(a,parent,'Changed by owner')).status,404);
  assert.equal((await edit(b,reply,'Changed by friend')).status,404);
  assert.equal((await edit(b,parent,'   ')).status,400);
  assert.equal((await edit(b,{...parent,posted:parent.posted-1},'Wrong post')).status,404);
  const updated=(await edit(b,parent,'Edited message')).body.comments;
  assert.equal(updated[1].id,parent.id);
  assert.equal(updated[1].message,'Edited message');
  assert.ok(updated[1].edited>=parent.posted);
  assert.equal(updated[0].replyTo,parent.id);
  assert.equal(updated[0].replyMessage,'Edited message');
  assert.deepEqual((await pg(a,'status')).body.notices,[]);
  assert.equal(parent.canDelete,true);
  assert.equal(parent.avatar,null);
  assert.equal((await pg(b,'comments',target)).body.comments[0].canDelete,false);
  const remove=(user,post)=>pg(user,'delete-comment',{deck:target.deck,handle:user===a?'':handle,
    comment:String(post.id),posted:String(post.posted)});
  assert.equal((await remove(b,reply)).status,404);
  assert.equal((await remove(c,parent)).status,404);
  assert.equal((await remove(a,{...parent,posted:parent.posted-1})).status,404);
  const moderated=await remove(a,parent);
  assert.equal(moderated.body.comments.length,1);
  assert.equal((await pg(b,'open-alert',{token:activity[0].token})).status,404);
  assert.equal((await pg(b,'open-alert',{token:activity[1].token})).status,200);
  assert.equal(moderated.body.comments[0].replyTo,null);
  assert.equal(moderated.body.comments[0].replyMessage,null);
  const own=(await pg(b,'comment',{...target,message:'My own post'})).body.comments[0];
  assert.equal(own.canDelete,true);
  assert.equal((await remove(b,own)).body.comments.length,1);
  const post=async(message,replyTo)=> (await pg(a,'comment',{deck:target.deck,message,replyTo})).body.comments[0];
  const root=await post('Parent');
  const first=await post('First',root.id);
  await post('Second',root.id);
  await post('Nested',first.id);
  await post('New thread');
  const tree=(await pg(b,'comments',{...target,threaded:'1'})).body.comments;
  assert.deepEqual(tree.slice(0,5).map(c=>[c.message,c.branches,c.hasReplies]),[
    ['New thread',[],false],['Parent',[],true],['First',[true],true],
    ['Nested',[true,false],false],['Second',[false],false],
  ]);
  await save('private',2);
  assert.equal((await pg(b,'open-alert',{token:activity[1].token})).status,404);
  assert.deepEqual((await pg(b,'alerts',{since:'0'})).body.activity,[]);
  assert.equal((await pg(b,'list')).body.friends[0].decks.length,0);
  assert.equal((await pg(b,'comments',target)).status,404);
  await save('public',3);
  assert.equal((await pg(c,'deck',target)).status,404);
  assert.equal((await pg(b,'deck',target)).status,200);
  await pg(a,'remove',{handle:friend});
  assert.equal((await pg(b,'open-alert',{token:activity[1].token})).status,404);
  assert.deepEqual(await presence(),{});
  assert.equal((await pg(b,'deck',target)).status,404);
});

test('Only accepted friends can read opted-in binders, without notes, prices or private cards', async t=>{
  const f=await fixture(t);
  const a=await f.register('a@example.test','Alpha'),b=await f.register('b@example.test','Bravo');
  const pg=(user,op,extra={})=>f.call({op,...extra},user,'/api/playgroup');
  const handle=(await pg(a,'status')).body.me.handle, friend=(await pg(b,'status')).body.me.handle;
  const read=()=>pg(b,'binders',{handle});
  const save=(entries,t)=>f.call({op:'sync',changes:Object.fromEntries(entries.map(([k,v])=>[k,{t,v:JSON.stringify(v)}]))},a,'/api/sync');
  const binder={id:'blue',name:'Blue'};
  const card={name:'Lotus Petal',set:'tmp',cn:'294',binder:'blue',cond:'NM',foil:false,qty:2,eur:8};
  const hidden={...card,name:'Sol Ring',binder:'red'};
  await save([['binder:blue',binder],['binder:red',{id:'red',name:'Red'}],
    [syncRecords.syncItemKey(card),card],[syncRecords.syncItemKey(hidden),hidden]],1);
  await pg(b,'request',{handle});
  assert.equal((await read()).status,403);
  await pg(a,'accept',{handle:friend});
  assert.deepEqual((await read()).body.binders,[]);
  await save([['binder:blue',{...binder,friendsVisible:true}]],2);
  const shared=(await read()).body;
  assert.deepEqual(shared.binders,[{id:'binder:blue',name:'Blue'}]);
  assert.deepEqual(shared.binderCards,[{name:card.name,qty:2,printing:'name:Lotus Petal',foil:false,listIds:['binder:blue']}]);
  await save([['binder:blue',{...binder,friendsVisible:false}]],3);
  assert.deepEqual((await read()).body.binderCards,[]);
  await pg(a,'remove',{handle:friend});
  assert.equal((await read()).status,403);
});

test('Playgroup Wants marks only spare copies across printings and keeps inventory private',async t=>{
  const f=await fixture(t);
  const a=await f.register('a@example.test','Alpha'),b=await f.register('b@example.test','Bravo');
  const pg=(user,op,extra={})=>f.call({op,...extra},user,'/api/playgroup');
  const ah=(await pg(a,'status')).body.me.handle,bh=(await pg(b,'status')).body.me.handle;
  await pg(a,'request',{handle:bh});
  await pg(b,'accept',{handle:ah});
  const name='Lotus Petal',id='7286819f-6c57-4503-898c-528786ad86ea';
  const save=(user,entries,t)=>f.call({op:'sync',changes:Object.fromEntries(entries.map(([k,v])=>[k,{t,v:JSON.stringify(v)}]))},user,'/api/sync');
  const wants=async()=> (await pg(a,'wants',{handle:bh})).body.wants;
  await save(b,[['want:Lotus%20Petal',{name,id,qty:2,foil:false}]],1);
  assert.deepEqual(await wants(),[{name,qty:2,printing:id,foil:false,available:false}]);
  const card={name,set:'tmp',cn:'294',binder:null,cond:'NM',foil:false,qty:1};
  const key=syncRecords.syncItemKey(card);
  await save(a,[[key,card],['deck:a',{id:'a',name:'Deck',cards:[{name,proxy:false}]}]],1);
  assert.equal((await wants())[0].available,false);
  await save(a,[[key,{...card,qty:2}]],2);
  assert.deepEqual(await wants(),[{name,qty:2,printing:id,foil:false,available:true}]);
  assert.deepEqual((await pg(b,'wants',{handle:ah})).body.wants,[]);

  // A private list never contributes names, artwork or quantities to friends.
  // The same card can still appear independently as a proxy or on a shared list.
  await save(b,[
    ['want-list:hidden',{id:'hidden',name:'Surprise',shareType:'private'}],
    ['want-list:cube',{id:'cube',name:'Cube'}],
    ['want:Lotus%20Petal',{name,id,qty:2,listIds:['hidden','cube']}],
    ['want:Secret',{name:'Secret',qty:1,listIds:['hidden']}],
    ['want:Orphan',{name:'Orphan',qty:1,listIds:['missing']}],
    ['want:Stone',{name:'Stone',qty:7,listIds:['hidden']}],
    ['deck:proxy',{id:'proxy',name:'Build',cards:[{name:'Stone',proxy:true}]}],
  ],2);
  const shared=(await pg(a,'wants',{handle:bh})).body;
  assert.deepEqual(shared.wantLists,[{id:'cube',name:'Cube'}]);
  assert.equal(shared.wants.length,2);
  assert.deepEqual(shared.wants.find(c=>c.name===name).listIds,['cube']);
  assert.equal(shared.wants.find(c=>c.name==='Stone').qty,1);
  assert.doesNotMatch(JSON.stringify(shared),/hidden|Secret|Surprise|Orphan/);
  const mine=(await pg(b,'wants',{handle:bh})).body;
  assert.equal(mine.wantLists.length,2);
  assert.equal(mine.wants.find(c=>c.name==='Stone').qty,7);
});

test('want list ownership, sharing, rename and deletion sync with the account library',async t=>{
  const f=await fixture(t);
  const user=await f.register('lists@example.test');
  let snap={rev:-1};
  const send=async (op,body={},status=200)=>{
    const reply=await f.call({op,rev:snap.rev,...body},user,'/api/library');
    assert.equal(reply.status,status,JSON.stringify(reply.body));
    if(status===200)snap=reply.body;
  };
  await send('read');
  await send('createWantList',{name:'Draft'});
  const first=snap.wantLists[0];
  assert.equal(first.shareType,'friends');
  await send('editWantList',{listId:first.id,name:'Picks',shareType:'private'});
  assert.deepEqual(snap.wantLists[0],{...first,name:'Picks',shareType:'private'});
  await send('editWantList',{listId:first.id,shareType:'public'},400);
  await send('createWantList',{name:'Other'});
  const second=snap.wantLists.find(l=>l.name==='Other');
  await send('editWantList',{listId:first.id,name:'other'},422);
  const card=name=>({name,printing:'name:'+name});
  await send('want',{...card('Bolt')});
  await send('want',{cards:[card('Bolt'),card('Brainstorm'),card('Island Sanctuary')],listId:first.id});
  await send('want',{...card('Brainstorm'),listId:second.id});
  await send('deleteWantList',{listId:first.id});
  assert.deepEqual(snap.wantLists,[second]);
  const wants=snap.cards.filter(c=>c.shelf==='wants');
  assert.deepEqual(wants.map(c=>c.name),['Brainstorm']);
  assert.deepEqual(wants[0].listIds,[second.id]);
  const records=(await f.call({op:'sync',changes:{}},user,'/api/sync')).body.changes;
  assert.equal(records['want-list:'+first.id].del,1);
  assert.equal(records['want:Bolt'].del,1);
  assert.equal(records['want:Island%20Sanctuary'].del,1);
  assert.equal(JSON.parse(records['want-list:'+second.id].v).name,'Other');
  const manual=JSON.parse(records['want:Brainstorm'].v);
  assert.ok(manual.addedAt>0 && manual.listAddedAt[second.id]>=manual.addedAt);
  assert.equal(manual.listAddedAt[first.id],undefined);
  await send('want',{cards:[card('Bolt'),card('Brainstorm')],newListName:'Presents'});
  const created=snap.wantLists.find(l=>l.name==='Presents');
  assert.equal(snap.cards.filter(c=>c.listIds?.includes(created.id)).length,2);
  await send('want',{cards:[card('Bad'),'invalid'],newListName:'Invalid'},400);
  snap.rev=-1;
  await send('read');
  assert.equal(snap.wantLists.some(l=>l.name==='Invalid'),false);
});

test('Playgroup trades require both players to approve the same offer and exchange spare cards once',async t=>{
  const one='7286819f-6c57-4503-898c-528786ad86e9',two='7286819f-6c57-4503-898c-528786ad86ea';
  const cards=[one,two].map((id,i)=>({id,name:['Scrying Glass','Lotus Petal'][i],type_line:'Artifact',set:'uds',collector_number:String(137+i),prices:{eur:'1.21'},image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+id+'.jpg'}}));
  const f=await fixture(t,{fetchImpl:async()=>Response.json({data:cards})});
  const a=await f.register('a@example.test','Alpha'),b=await f.register('b@example.test','Bravo');
  const pg=(user,op,extra={})=>f.call({op,...extra},user,'/api/playgroup');
  const ah=(await pg(a,'status')).body.me.handle,bh=(await pg(b,'status')).body.me.handle;
  const trade=(user,action,room={},extra={})=>pg(user,'trade',{handle:user===a?bh:ah,action,room:room.id,revision:room.revision,...extra});
  assert.equal((await trade(a,'request')).status,403);
  assert.equal((await pg(b,'wants',{handle:ah})).status,403);
  await pg(a,'request',{handle:bh});
  assert.ok((await pg(b,'alerts')).body.events.friends);
  await pg(b,'accept',{handle:ah});
  const library=(user,op='read',extra={})=>f.call({op,rev:-1,...extra},user,'/api/library');
  const add=async(user,id)=>library(user,'add',{ids:[id],target:'unsorted',rev:(await library(user)).body.rev});
  await add(a,one);await add(b,two);
  let r=(await trade(a,'request')).body.room;
  assert.equal(r.state,'pending');
  assert.ok((await pg(b,'status')).body.trades[0].incoming);
  const alert=(await pg(b,'alerts')).body;
  assert.ok(alert.events.trades);
  assert.equal(alert.trades[0].revision,r.revision);
  assert.equal(alert.trades[0].id,r.id);
  assert.ok(alert.trades[0].requestedAt);
  assert.equal((await trade(a,'accept',r)).status,409);
  r=(await trade(b,'accept',r)).body.room;
  const first=(await trade(a,'stock',r)).body.stock[0].record;
  const second=(await trade(b,'stock',r)).body.stock[0].record;
  assert.equal((await trade(a,'add',r,{record:second})).status,422);
  r=(await trade(a,'add',r,{record:first})).body.room;
  const seen=(await trade(b,'view',r)).body.room;
  assert.equal(seen.receive[0].name,'Scrying Glass');
  assert.equal(seen.receive[0].record,undefined);
  const giving=(await pg(a,'list')).body.trades[0],receiving=(await pg(b,'status')).body.trades[0];
  assert.deepEqual([giving.giveCount,giving.receiveCount,giving.differenceCents],[1,0,-121]);
  assert.deepEqual([receiving.giveCount,receiving.receiveCount,receiving.differenceCents],[0,1,121]);
  assert.equal(giving.offers,undefined);
  await pg(a,'status',{screen:'trade'});
  assert.equal((await pg(b,'list')).body.friends[0].activityLabel,'Trading cards');
  r=(await trade(a,'confirm',r)).body.room;
  assert.equal((await trade(b,'confirm',seen)).status,409);
  r=(await trade(b,'add',r,{record:second})).body.room;
  assert.equal(r.partnerConfirmed,false);
  r=(await trade(b,'confirm',r)).body.room;
  assert.equal((await trade(a,'confirm',r)).body.room.state,'completed');
  assert.equal((await trade(a,'confirm',r)).status,409);
  for(const [player,received] of [[a,'Lotus Petal'],[b,'Scrying Glass']]){
    const snapshot=(await library(player)).body;
    assert.deepEqual(snapshot.cards.filter(c=>c.shelf==='all').map(c=>c.name),[received]);
    assert.equal(snapshot.trade.history.length,1);
    assert.equal(snapshot.trade.history[0].partnerName,player===a?'Bravo':'Alpha');
  }
  // Replace a real offer with a spare foil of the same card, then review it from the other side.
  await library(a,'add',{ids:[two],target:'unsorted',foil:true,rev:(await library(a)).body.rev});
  r=(await trade(a,'request')).body.room;
  r=(await trade(b,'accept',r)).body.room;
  const stock=(await trade(a,'stock',r)).body.stock;
  const record=stock.find(c=>!c.foil).record, target=stock.find(c=>c.foil).record;
  r=(await trade(a,'add',r,{record})).body.room;
  r=(await trade(b,'confirm',r)).body.room;
  assert.equal((await trade(a,'printing',r,{record,target:'missing'})).status,422);
  r=(await trade(a,'printing',r,{record,target})).body.room;
  assert.equal(r.partnerConfirmed,false);
  assert.equal(r.give.length,1);
  assert.equal(r.give[0].record,target);
  assert.equal((await trade(b,'view',r)).body.room.receive[0].foil,true);
  await trade(a,'cancel',r);
  const cancelled = r.id;
  r=(await trade(a,'request')).body.room;
  assert.equal((await pg(a,'status')).body.cancellation,undefined);
  await pg(a,'dismiss-trade-cancellation',{room:cancelled});
  assert.deepEqual((await pg(b,'status')).body.cancellation,{room:cancelled,name:'Alpha',declined:false});
  await pg(b,'dismiss-trade-cancellation',{room:cancelled});
  assert.equal((await pg(b,'status')).body.cancellation,undefined);
  await trade(b,'cancel',r);
  assert.deepEqual((await pg(a,'status')).body.cancellation,{room:r.id,name:'Bravo',declined:true});
  r=(await trade(a,'request')).body.room;
  await pg(a,'remove',{handle:bh});
  assert.equal((await pg(a,'status')).body.cancellation,undefined);
  assert.equal((await trade(b,'accept',r)).status,403);
});

test('Wants trade matches and shared offers alongside more than four personal drafts',async t=>{
  const one='7286819f-6c57-4503-898c-528786ad86e9',two='7286819f-6c57-4503-898c-528786ad86ea';
  const cards=[one,two].map((id,i)=>({id,name:['Scrying Glass','Lotus Petal'][i],type_line:'Artifact',set:'uds',collector_number:String(137+i),prices:{eur:'1.21'},image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+id+'.jpg'}}));
  const f=await fixture(t,{fetchImpl:async()=>Response.json({data:cards})});
  const a=await f.register('a@example.test','Alpha'),b=await f.register('b@example.test','Bravo');
  const pg=(user,op,extra={})=>f.call({op,...extra},user,'/api/playgroup');
  const ah=(await pg(a,'status')).body.me.handle,bh=(await pg(b,'status')).body.me.handle;
  const trade=(user,action,room={},extra={})=>pg(user,'trade',{handle:user===a?bh:ah,action,room:room.id,revision:room.revision,...extra});
  assert.equal((await trade(a,'request')).status,403);
  assert.equal((await pg(b,'wants',{handle:ah})).status,403);
  await pg(a,'request',{handle:bh});
  assert.ok((await pg(b,'alerts')).body.events.friends);
  await pg(b,'accept',{handle:ah});
  const library=(user,op='read',extra={})=>f.call({op,rev:-1,...extra},user,'/api/library');
  const add=async(user,id)=>library(user,'add',{ids:[id],target:'unsorted',rev:(await library(user)).body.rev});
  await add(a,one);await add(b,two);

  const matches=async()=> (await pg(a,'trade-matches')).body.available;
  assert.deepEqual(await matches(),[]);
  await library(a,'want',{rev:(await library(a)).body.rev,name:'Lotus Petal',printing:two});
  const found=await matches();
  assert.equal(found.length,1);
  assert.equal(found[0].name,'Lotus Petal');
  assert.equal(found[0].friends[0].handle,bh);
  assert.equal((await trade(a,'request',{}, {want:'Not wanted'})).status,422);
  let r=(await trade(a,'request',{}, {want:'Lotus Petal'})).body.room;
  assert.deepEqual(r.requested,['Lotus Petal']);
  r=(await trade(b,'accept',r)).body.room;
  assert.deepEqual(r.asked,['Lotus Petal']);
  r=(await trade(b,'dismiss',r,{direction:'asked',name:'Lotus Petal'})).body.room;
  const again=(await trade(a,'request',{}, {want:'Lotus Petal'})).body.room;
  assert.equal(again.id,r.id);
  const rec=(await trade(b,'stock',again)).body.stock[0].record;
  r=(await trade(b,'add',again,{record:rec})).body.room;
  assert.deepEqual(r.asked,[]);
  const edit=async(action,opts={})=>library(a,'trade',{rev:(await library(a)).body.rev,action,...opts});
  for(const name of ['First','Second','Third','Fourth','Fifth','Sixth']){
    if(name!=='First')assert.equal((await edit('new')).status,200);
    assert.equal((await edit('name',{name})).status,200);
  }
  assert.equal((await edit('switch',{index:0})).body.trade.partnerName,'First');
  r=(await trade(b,'confirm',r)).body.room;
  assert.equal((await trade(a,'confirm',r)).body.room.state,'completed');
  assert.deepEqual(await matches(),[]);
  assert.equal((await edit('new')).status,200);
  const added=await edit('add',{side:'b',external:true,value:one});
  assert.equal(added.body.trade.b[0].external,true);
  assert.equal((await trade(a,'request')).status,200);
  const done=await edit('confirm',{requestId:one});
  assert.equal(done.body.trade.drafts.length,5);
  assert.equal(done.body.trade.history.length,2);
  assert.ok((await library(a)).body.cards.some(c=>c.shelf==='all' && c.name==='Scrying Glass'));
  assert.equal((await edit('clear')).body.trade.drafts.length,4);
});

test('Trade offers from outside the collection and web sync both respect the active room',async t=>{
  const one='7286819f-6c57-4503-898c-528786ad86e9',two='7286819f-6c57-4503-898c-528786ad86ea';
  const cards=[one,two].map((id,i)=>({id,name:['Scrying Glass','Lotus Petal'][i],type_line:'Artifact',set:'uds',collector_number:String(137+i),prices:{eur:'1.21'},image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+id+'.jpg'}}));
  const f=await fixture(t,{fetchImpl:async()=>Response.json({data:cards})});
  const a=await f.register('a@example.test','Alpha'),b=await f.register('b@example.test','Bravo');
  const pg=(user,op,extra={})=>f.call({op,...extra},user,'/api/playgroup');
  const ah=(await pg(a,'status')).body.me.handle,bh=(await pg(b,'status')).body.me.handle;
  const trade=(user,action,room={},extra={})=>pg(user,'trade',{handle:user===a?bh:ah,action,room:room.id,revision:room.revision,...extra});
  assert.equal((await trade(a,'request')).status,403);
  assert.equal((await pg(b,'wants',{handle:ah})).status,403);
  await pg(a,'request',{handle:bh});
  assert.ok((await pg(b,'alerts')).body.events.friends);
  await pg(b,'accept',{handle:ah});
  const library=(user,op='read',extra={})=>f.call({op,rev:-1,...extra},user,'/api/library');
  const add=async(user,id)=>library(user,'add',{ids:[id],target:'unsorted',rev:(await library(user)).body.rev});
  await add(a,one);await add(b,two);

  let r=(await trade(a,'request')).body.room;
  r=(await trade(b,'accept',r)).body.room;
  const full={a:[],b:[],partnerName:'Local',drafts:['A','B','C','D','E'].map(partnerName=>({partnerName,a:[],b:[]}))};
  const raw=await f.call({op:'sync',changes:{trade:{t:Date.now(),v:JSON.stringify(full)}}},a,'/api/sync');
  assert.equal(raw.status,200);
  assert.equal((await library(a)).body.trade.drafts.length,5);
  r=(await trade(a,'add',r,{externalId:two})).body.room;
  assert.equal(r.give[0].external,true);
  r=(await trade(a,'confirm',r)).body.room;
  const replace={record:r.give[0].record,externalId:two,foil:true};
  assert.equal((await trade(b,'printing',r,replace)).status,422);
  assert.equal((await trade(a,'printing',r,{...replace,externalId:one})).status,422);
  const old=r;
  r=(await trade(a,'printing',r,replace)).body.room;
  assert.equal(r.give[0].foil,true);
  assert.equal(r.confirmed,false);
  assert.equal((await trade(b,'confirm',old)).status,409);
  r=(await trade(a,'printing',r,{...replace,record:r.give[0].record,foil:false})).body.room;
  r=(await trade(b,'confirm',r)).body.room;
  assert.equal((await trade(a,'confirm',r)).body.room.state,'completed');
  assert.equal((await library(a)).body.cards.find(c=>c.shelf==='all').name,'Scrying Glass');
  assert.equal((await library(b)).body.cards.find(c=>c.shelf==='all').qty,2);
});

test('Inspiration lists only published decks, newest first, and revokes access immediately', async (t) => {
  const f = await fixture(t);
  const a = await f.register('public@example.test', 'Alpha');
  const b = await f.register('other@example.test', 'Bravo');
  const save = async (session, id, shareType, t, name = id) => {
    const v =
      shareType === null
        ? null
        : JSON.stringify({
            id,
            name,
            shareType,
            secret: 'hidden',
            createdAt: id === 'deck1' ? Date.now() : '2020-01-10T00:00:00Z',
            format: id === 'deck1' ? 'duel' : 'commander',
            bracket: id === 'deck13' ? 1 : undefined,
            partner: id === 'deck1' ? {name: 'Sílās Renn'} : null,
            admiral: {
              name: 'A',
              id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
              color_identity: ['B', 'U'],
            },
            cards: [{ name: id === 'deck12' ? 'Ancient Tomb' : 'Island', notes: 'hidden' }],
          });
    const result = await f.call(
      { op: 'sync', changes: { ['deck:' + id]: v === null ? { t, del: 1 } : { t, v } } },
      session,
      '/api/sync',
    );
    assert.equal(result.status, 200);
  };
  const get = (path = '') => f.call(null, null, '/api/public-decks' + path);
  for (const type of ['private', 'friends', undefined]) await save(a, 'own', type, Date.now());
  assert.deepEqual((await get()).body, { decks: [], next: null });
  for (let i = 1; i <= 13; i++) await save(a, 'deck' + i, 'public', i);
  await save(b, 'another', 'public', 1);
  await save(a, 'deck1', 'public', 50, 'Revised');
  const first = await get();
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.equal(first.body.decks.find(d=>d.name==='deck13').bracket,1);
  assert.equal(first.body.decks.find(d=>d.name==='deck12').bracket,4);
  assert.equal(first.body.decks.find(d=>d.name==='another').bracket,2);
  for (const q of ['SILAS','revised']) {
    assert.deepEqual((await get('?q='+q)).body.decks.map(d=>d.name),['Revised']);
  }
  assert.deepEqual((await get('?q=brAVo&sort=likes')).body.decks.map(d=>d.name),['another']);
  assert.equal((await get('?q=Alpha')).body.decks.length,12);
  for (const params of ['date=month','format=duel','date=year&color=BU&sort=likes&q=Alpha','color=2&format=duel']) {
    assert.deepEqual((await get('?'+params)).body.decks.map(d=>d.name),['Revised']);
  }
  for (const params of ['color=U','color=C','format=modern','color=3','date=year&format=commander'])
    assert.deepEqual((await get('?'+params)).body,{decks:[],next:null});
  assert.equal((await get('?date=invalid')).status,400);
  for (const q of ['Island','hidden','%25','example.test','own'])
    assert.deepEqual((await get('?q='+q)).body,{decks:[],next:null});
  assert.equal(first.body.decks.length, 12);
  const deck = first.body.decks[0];
  assert.equal(deck.author, 'Bravo');
  assert.equal(deck.colors, 'UB');
  assert.equal(deck.name, 'another');
  assert.equal(deck.coverId, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  assert.doesNotMatch(JSON.stringify(first.body), /hidden|example.test|deck:/);
  await save(a, 'later', 'public', 60);
  const next = await get('?cursor=' + first.body.next);
  assert.deepEqual(
    next.body.decks.map((d) => d.name),
    ['deck2', 'Revised'],
  );
  assert.equal(next.body.next, null);
  const opened = await get('/' + deck.id);
  assert.deepEqual(opened.body.payload.c, ['Island']);
  assert.equal(opened.body.payload.by, 'Bravo');
  assert.doesNotMatch(JSON.stringify(opened.body), /hidden|example.test/);
  const like=()=>f.call({op:'like-deck',publicId:deck.id,like:'yes'},a,'/api/playgroup');
  assert.equal((await like()).body.likes,1);
  const popular=await get('?sort=likes');
  assert.equal(popular.body.decks[0].id,deck.id);
  assert.equal(popular.body.decks[0].likes,1);
  assert.equal(popular.body.decks[1].name,'later');
  const more=await get('?sort=likes&cursor='+popular.body.next);
  assert.equal(new Set([...popular.body.decks,...more.body.decks].map(d=>d.id)).size,15);
  assert.equal((await get('?sort=likes&cursor=m1')).status,400);
  await save(b, 'another', 'friends', 2);
  assert.equal((await like()).status,404);
  assert.equal((await get('/' + deck.id)).status, 404);
  await save(b, 'another', 'public', 3);
  assert.equal((await get('/' + deck.id)).status, 404);
  const again = (await get()).body.decks[0].id;
  await save(b, 'another', null, 4);
  assert.equal((await get('/' + again)).status, 404);
  assert.equal((await get('?cursor=bad')).status, 400);
  assert.equal((await get('/mx-anything')).status, 404);
});

test('Inspiration checks completion before pagination and counts only the main deck and commanders', async t => {
  const f = await fixture(t);
  const session = await f.register('completion@example.test', 'Builder');
  const card = {name:'Island'};
  const changes = {};
  function publish(id, format, size, leaders = 0) {
    changes['deck:' + id] = { t:1, v:JSON.stringify({
      id, name:id, format, shareType:'public', cards:Array(size).fill(card),
      admiral:leaders ? {name:'A'} : null, partner:leaders === 2 ? {name:'B'} : null,
      companion:card, maybeboard:[card], sideboard:[card],
    }) };
  }
  publish('pair', 'duel', 98, 2);
  publish('solo', 'commander', 99, 1);
  publish('modern', 'modern', 60);
  publish('extra', 'standard', 61);
  publish('missing', 'predh', 100);
  publish('short', 'modern', 59);
  publish('over', 'commander', 100, 1);
  for (let i=0; i<13; i++) publish('draft'+i, 'paupercommander', 98, 1);
  assert.equal((await f.call({op:'sync',changes}, session, '/api/sync')).status,200);
  const get = params => f.call(null, null, '/api/public-decks?completion=' + params);
  for (const sort of ['', '&sort=likes']) {
    const result = await get('complete'+sort);
    assert.deepEqual(result.body.decks.map(d=>d.name).sort(), ['extra','modern','pair','solo']);
    assert.equal(result.body.next, null);
    const page = (await get('incomplete'+sort)).body;
    const rest = (await get('incomplete'+sort+'&cursor='+page.next)).body;
    assert.equal(page.decks.length,12);
    assert.equal(rest.decks.length,4);
    assert.equal(rest.next,null);
  }
  assert.deepEqual((await get('incomplete&format=modern')).body.decks.map(d=>d.name), ['short']);
  assert.equal((await get('invalid')).status,400);
});

test('Optional Moxfield continuation uses public search and opens a shared deck snapshot', async (t) => {
  const requests = [];
  const f = await fixture(t, {
    env: { MOXFIELD_USER_AGENT: 'test-access' },
    fetchImpl: async (url, init) => {
      requests.push(url);
      assert.equal(init.headers['User-Agent'], 'test-access');
      const deck = {
        publicId: 'example',
        name: 'Example',
        format: 'modern',
        createdByUser: { userName: 'Mage' },
        visibility: 'public',
      };
      if (url.includes('search?'))
        return Response.json({ data: [deck, { ...deck, visibility: 'private' }], totalPages: 2 });
      const cards = { a: { card: { name: 'Island' }, quantity: 2 } };
      return Response.json({
        ...deck,
        visibility: url.endsWith('/example') ? 'public' : 'unlisted',
        boards: { mainboard: { cards } },
      });
    },
  });
  const get = (path = '') => f.call(null, null, '/api/public-decks' + path);
  assert.equal((await get()).body.next, 'm1');
  assert.equal(requests.length, 0);
  const { decks, next } = (await get('?cursor=m1')).body;
  assert.equal(decks.length, 1);
  assert.equal(next, 'm2');
  assert.match(requests[0], /sortType=Created&sortDirection=Descending/);
  assert.deepEqual((await get('/' + decks[0].id)).body.payload.c, ['Island', 'Island']);
  assert.equal((await get('/mx-hidden')).status, 404);
});

test('The public feed backfills previously published decks once in creation order', async (t) => {
  const f = await fixture(t);
  const a = await f.register('upgrade@example.test', 'Alpha');
  const changes = {};
  for (const [id, createdAt, shareType] of [
    ['new', 90, 'public'],
    ['hidden', 100, 'friends'],
    ['old', 80, 'public'],
  ]) {
    changes['deck:' + id] = {
      t: 100,
      v: JSON.stringify({ name: id, id, createdAt, shareType, cards: [] }),
    };
  }
  assert.equal((await f.call({ op: 'sync', changes }, a, '/api/sync')).status, 200);
  await f.app.close();
  const path = join(f.directory, 'app.sqlite');
  const old = new DatabaseSync(path);
  old.exec(
    'DROP TRIGGER publish_deck; DROP TRIGGER change_deck_visibility; DROP TABLE public_decks',
  );
  old.close();
  const reopen = () => {
    const store = openStorage(path);
    try {
      return store.playgroup.publicDecks.list(Number.MAX_SAFE_INTEGER);
    } finally {
      store.close();
    }
  };
  const page = reopen();
  assert.deepEqual(
    page.decks.map((d) => d.name),
    ['new', 'old'],
  );
  assert.deepEqual(reopen(), page);
});

for (const v2 of [false,true]) test('Playgroup federation signs both ways and isolates peer profiles ' + (v2?'v2':'v1'),async t=>{
  const {generateKeyPairSync,randomUUID}=await import('node:crypto');
  const {createSigner,createVerifier,httpbis}=await import('http-message-signatures');
  const {signedPost}=await import('../server/services/federation-transport.mjs');
  const self=generateKeyPairSync('ed25519'),peer=generateKeyPairSync('ed25519');
  const key=createSigner(peer.privateKey,'ed25519','deckhand-1');
  const env={PUBLIC_URL:'https://mtgdeckhand.com',
    FEDERATION_SIGNING_KEY_B64:self.privateKey.export({format:'der',type:'pkcs8'}).toString('base64'),
    FEDERATION_PEER_KEY_B64:peer.publicKey.export({format:'der',type:'spki'}).toString('base64')};
  const calls=[];
  const remote='0123456789abcdef@deckhand';
  const player={handle:remote,name:'Other'};
  let offline=false;
  const fetchImpl=async(url,req)=>{
    const u=new URL(url);
    assert.equal(u.host,'deckhand.stefvandervelden.workers.dev');
    assert.equal(req.redirect,'error');
    if(u.pathname.endsWith('/info'))return Response.json({server:u.host,version:1,capabilities:['friends-v1','profiles-v1',...(v2?['profiles-v2']:[])]});
    const valid=await httpbis.verifyMessage({keyLookup:async p=>p.keyid==='mtgdeckhand-1'?
      {id:p.keyid,algs:['ed25519'],verify:createVerifier(self.publicKey,'ed25519')}:null},req);
    assert.equal(valid,true);
    const data=JSON.parse(req.body);
    calls.push(data);
    if(offline)return new Response(null,{status:503});
    if(u.pathname.endsWith('/lookup'))return Response.json({player});
    if(u.pathname.endsWith('/profile')){
      assert.equal(data.version,v2?2:undefined);
      if(!v2)return Response.json({player:{...player,joined:1700000000000,avatarId:null}});
      return Response.json({player:{...player,joined:1700000000000,avatarId:null,
        bannerId:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',seen:Date.now(),activity:'trade'}});
    }
    return Response.json({requestId:data.requestId,state:{request:'pending',accept:'accepted',remove:'removed'}[data.op]});
  };
  const f=await fixture(t,{env,fetchImpl});
  const session=await f.register('federated@example.test','Local');
  const local=(op,fields={})=>f.call({op,federation:'friends-v1',...fields},session,'/api/playgroup');
  const home=(await local('list')).body.me.handle+'@mtgdeckhand';
  const sign=(path,data,created)=>signedPost(key,env.PUBLIC_URL+'/federation/v1'+path,data,created);
  const post=async req=>{
    const r=await fetch(f.base+new URL(req.url).pathname,req);
    return {status:r.status,...await r.json()};
  };
  const send=async(path,data)=>post(await sign(path,data));
  const lookup=await sign('/players/lookup',{handle:home});
  assert.equal((await post({...lookup,body:lookup.body+' '})).status,403);
  assert.deepEqual(await post(lookup),{status:200,player:{handle:home,name:'Local'}});
  assert.equal((await post(lookup)).status,403);
  assert.equal((await post(await sign('/players/lookup',{handle:home},new Date(Date.now()-80000)))).status,403);
  assert.equal((await send('/players/lookup',{handle:home,email:true})).status,400);
  for(const query of ['abc','Other','a@b.c',home])await local('search',{query});
  assert.equal(calls.length,0);
  assert.equal((await local('search',{query:'0123456789ABCDEF'})).body.matches[0].handle,remote);
  const requestId=randomUUID();
  const pair={requestId,actor:remote,handle:home};
  const event={...pair,op:'request',name:'Other'};
  assert.equal((await send('/friendships',event)).state,'pending');
  assert.equal((await send('/friendships',event)).state,'pending');
  assert.equal((await send('/friendships',{...pair,op:'accept'})).status,409);
  assert.equal((await send('/players/profile',pair)).status,403);
  assert.equal((await local('list')).body.pending,1);
  assert.equal((await local('accept',{handle:remote,requestId})).body.friends[0].handle,remote);
  assert.deepEqual(calls.at(-1),{requestId,actor:home,handle:remote,op:'accept'});
  const p=(await send('/players/profile',pair)).player;
  assert.deepEqual(Object.keys(p).sort(),['avatarId','handle','joined','name']);
  await local('status',{screen:'search'});
  const presence=(await send('/players/profile',{...pair,version:2})).player;
  assert.equal(presence.activity,'search');
  assert.ok(presence.seen > 0);
  assert.deepEqual(Object.keys(presence).sort(),['activity','avatarId','bannerId','handle','joined','name','seen']);
  assert.equal((await send('/players/profile',{...pair,version:3})).status,400);
  const friend={handle:remote,requestId};
  assert.equal((await local('profile',friend)).body.profile.joined,1700000000000);
  const before=calls.length;
  assert.equal((await local('friend-nickname',{...friend,nickname:'Game night'})).body.nickname,'Game night');
  const profile=(await local('list')).body.friends[0];
  assert.equal(profile.nickname,'Game night');
  assert.equal(profile.activityLabel,v2?'Trading cards':undefined);
  assert.equal(profile.banner,v2?'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee':undefined);
  const status=(await local('status',{presence:'1'})).body;
  assert.equal(status.activities[remote],v2?'Trading cards':undefined);
  assert.equal(status.presence[remote],profile.seen || 0);
  assert.equal(calls.length,before);
  assert.equal((await local('wants',{handle:remote})).status,403);
  if (v2) {
    const viewer=await f.register('mutual@example.test','Viewer');
    const browse=(op,fields={})=>f.call({op,federation:'friends-v1',...fields},viewer,'/api/playgroup');
    const viewerId=(await browse('status')).body.me.handle;
    const target={handle:home.split('@')[0]};
    const connections=()=>browse('connections',target);
    assert.equal((await connections()).status,403);
    await browse('request',target);
    assert.equal((await connections()).status,403);
    await local('accept',{handle:viewerId});
    const list=async()=> (await connections()).body.connections.find(p=>p.remote);
    const expected={name:'Other',handle:remote,remote:true,status:'available'};
    assert.deepEqual(await list(),expected);
    assert.equal((await browse('list')).body.friends[0].friendCount,2);
    assert.equal((await local('connections',target)).body.connections.length,2);
    assert.equal((await browse('connections',{handle:remote})).status,403);
    const invitation=(await browse('request',{handle:remote})).body.outgoing[0];
    assert.deepEqual(await list(),{...expected,status:'outgoing'});
    await browse('remove',invitation);
    const ownRequest=randomUUID();
    const fromPeer={...event,handle:viewerId+'@mtgdeckhand',requestId:ownRequest};
    assert.equal((await send('/friendships',fromPeer)).state,'pending');
    assert.deepEqual(await list(),{...expected,status:'incoming',requestId:ownRequest});
    assert.equal((await browse('accept',friend)).status,409);
    await browse('accept',await list());
    assert.deepEqual(await list(),{...expected,status:'friend'});
    await browse('remove',target);
    assert.equal((await connections()).status,403);
  }
  assert.equal((await send('/friendships',{...pair,op:'remove'})).state,'removed');
  assert.equal((await send('/friendships',event)).state,'removed');
  assert.equal((await send('/players/profile',pair)).status,403);
  assert.equal((await send('/players/profile',{...pair,version:2})).status,403);
  assert.equal((await local('profile',friend)).status,409);
  const out=(await local('request',{handle:remote})).body.outgoing[0];
  assert.equal(calls.at(-1).name,'Local');
  assert.equal((await local('accept',out)).status,403);
  assert.equal((await send('/friendships',{...pair,requestId:out.requestId,op:'accept'})).state,'accepted');
  assert.equal((await local('list')).body.friends[0].nickname,null);
  assert.equal((await local('remove',out)).body.friends.length,0);
  assert.equal(calls.at(-1).op,'remove');
  offline=true;
  const missed=await local('search',{query:remote});
  assert.deepEqual(missed.body.unavailable,['deckhand']);
  assert.deepEqual(missed.body.matches,[]);
  const fresh={...event,requestId:randomUUID()};
  assert.equal((await send('/friendships',fresh)).state,'pending');
  const delayed=await local('accept',{handle:remote,requestId:fresh.requestId});
  assert.equal(delayed.body.pending,1);
  assert.deepEqual(delayed.body.unavailable,['deckhand']);
  assert.equal(delayed.body.friends.length,0);
  offline=false;
  player.name=remote.split('@')[0];
  await local('accept',{handle:remote,requestId:fresh.requestId});
  assert.equal((await local('list')).body.friends.length,1);
  assert.equal((await local('profile',{handle:remote,requestId:fresh.requestId})).body.profile.name,'Deckhand player');
  assert.ok(f.app.storage.accounts.deleteAccount(session.user.id));
  assert.equal((await send('/players/lookup',{handle:home})).player,null);
  assert.equal((await send('/friendships',fresh)).state,'removed');
  const check=new DatabaseSync(join(f.directory,'app.sqlite'));
  const row=check.prepare('SELECT delivery,name,state FROM peer_edges WHERE id=?').get(fresh.requestId);
  check.close();
  assert.deepEqual({...row},{delivery:'remove',name:null,state:'removed'});
});

test('Playgroup discovery keeps local matches when only deck links are available',async t=>{
  const {generateKeyPairSync}=await import('node:crypto');
  const self=generateKeyPairSync('ed25519'),peer=generateKeyPairSync('ed25519');
  const env={PUBLIC_URL:'https://mtgdeckhand.com',
    FEDERATION_SIGNING_KEY_B64:self.privateKey.export({format:'der',type:'pkcs8'}).toString('base64'),
    FEDERATION_PEER_KEY_B64:peer.publicKey.export({format:'der',type:'spki'}).toString('base64')};
  const calls=[];
  const f=await fixture(t,{env,fetchImpl:async url=>{
    calls.push(url);
    return Response.json({server:new URL(url).hostname,version:1,capabilities:['deck-links']});
  }});
  const session=await f.register('first@example.test','Local player');
  const name='1234567890123456';
  await f.register('second@example.test',name);
  const search=query=>f.call({op:'search',query,federation:'friends-v1'},session,'/api/playgroup');
  const reply=await search(name);
  assert.equal(reply.body.matches[0].name,name);
  assert.deepEqual(reply.body.unavailable,['deckhand']);
  assert.deepEqual((await search(name+'@deckhand')).body.matches,[]);
  assert.deepEqual(calls,['https://deckhand.stefvandervelden.workers.dev/federation/v1/info']);
});

test('virtual conversion uses only spare inventory and retains the chosen foil printing', async t=>{
  const id='7286819f-6c57-4503-898c-528786ad86e9';
  const alt='7286819f-6c57-4503-898c-528786ad86e8';
  const cards=[id,alt].map((id,i)=>({id,name:'Sample',set:i?'alt':'tst',collector_number:String(i+1),
    type_line:'Creature',image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+id+'.jpg'}}));
  const f=await fixture(t,{fetchImpl:async()=>Response.json({data:cards})});
  const user=await f.register('convert@example.test');
  let snap={rev:-1};
  async function send(op,data={},status=200){
    const res=await f.call({op,rev:snap.rev,...data},user,'/api/library');
    assert.equal(res.status,status,JSON.stringify(res.body));
    if(status===200)snap=res.body;
  }
  await send('read');
  await send('create',{name:'Binder'});
  const binder=snap.shelves[0].id;
  await send('add',{target:binder,ids:[alt,alt],foil:true});
  await send('create',{name:'Active',format:'modern'});
  await send('add',{target:snap.shelves.find(s=>s.name==='Active').id,ids:[alt],foil:true});
  await send('create',{name:'Ideas',format:'modern',virtual:true});
  const target=snap.shelves.find(s=>s.name==='Ideas').id;
  await send('add',{target,ids:[id,id]});
  const options={target,format:'modern',name:'Ideas',virtual:false};
  const stock=snap.cards.find(c=>c.shelf===binder);
  assert.equal(stock.qty,2);
  assert.equal(snap.cards.find(c=>c.shelf===target).proxy,true);
  await send('rename',{...options,ownedCopies:[{record:stock.record,qty:2}]},422);
  await send('read');
  await send('rename',{...options,ownedCopies:[{record:stock.record,qty:1}]});
  const deck=snap.cards.filter(c=>c.shelf===target);
  assert.equal(deck.find(c=>!c.proxy).printing,alt);
  assert.equal(deck.find(c=>!c.proxy).foil,true);
  assert.equal(deck.find(c=>c.proxy).qty,1);
  assert.equal(snap.cards.find(c=>c.shelf===binder).qty,1);
  for(const scope of ['all','playing'])assert.equal(snap.cards.filter(c=>c.shelf===scope).reduce((n,c)=>n+c.qty,0),2);
});

test('Public deck comments use revocable IDs and protect friends-only conversations', async t => {
  const f = await fixture(t);
  const a = await f.register('author@example.test','Alpha');
  const b = await f.register('visitor@example.test','Bravo');
  const pg = (user,op,body={}) => f.call({op,...body},user,'/api/playgroup');
  const deck = 'deck:original';
  const save = (shareType,t) => f.call({op:'sync',changes:{[deck]:{t,v:JSON.stringify({
    id:'original',name:'Elves',format:'modern',cards:[],shareType
  })}}},a,'/api/sync');
  await save('friends',1);
  const secret = (await pg(a,'comment',{deck,message:'Friends only'})).body.comments[0];
  await save('public',2);
  const publicId = (await f.call(null,null,'/api/public-decks')).body.decks[0].id;
  const visitor = (op,body={})=>pg(b,op,{publicId,...body});
  assert.deepEqual((await visitor('comments',{focus:secret.id})).body.comments,[]);
  assert.equal((await visitor('comment',{message:'Hidden?',replyTo:secret.id})).status,400);
  const post = (await visitor('comment',{message:'Hello'})).body.comments[0];
  assert.ok(post.mine);
  const ref = {comment:post.id,posted:post.posted};
  assert.equal((await visitor('edit-comment',{...ref,message:'Hello again'})).status,200);
  const reply = (await pg(a,'comment',{deck,message:'Thanks',replyTo:post.id})).body.comments[0];
  assert.equal(reply.replyMessage,'Hello again');
  const target = (await pg(b,'status')).body.notices[0].target;
  assert.equal(target.deck,'public:'+publicId);
  assert.equal((await pg(b,'deck',{deck:target.deck})).body.payload.n,'Elves');
  assert.equal((await pg(b,'open-alert',{token:target.token})).status,200);
  assert.equal((await visitor('comments')).body.comments.length,2);
  assert.equal((await visitor('delete-comment',{comment:reply.id,posted:reply.posted})).status,404);
  await save('friends',3);
  assert.equal((await visitor('comments')).status,404);
  assert.equal((await visitor('comment',{message:'Again'})).status,404);
  assert.equal((await pg(b,'open-alert',{token:target.token})).status,404);
  assert.deepEqual((await pg(b,'status')).body.notices,[]);
  assert.equal((await pg(a,'delete-comment',{...ref,deck})).status,200);
});
