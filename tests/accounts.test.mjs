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
  const register = async (email, username) => {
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

test('existing accounts gain the optional username without losing their sessions', async (t) => {
  const f = await fixture(t);
  const session = await f.register('older@example.test');
  assert.equal(session.user.username, null);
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
    by: 'Old name',
    email: 'private@example.test',
  };
  const publish = (deck, session) => f.call(deck, session, '/api/deck-share');
  const read = (url) =>
    f.call(null, null, '/api/deck-share/' + new URL(url).searchParams.get('deck').slice(1));
  const anonymous = await publish(deck);
  assert.equal(anonymous.status, 200);
  assert.match(anonymous.body.url, /\/\?deck=s[A-Za-z0-9_-]{22}$/);
  assert.match(anonymous.body.qrCode, /^data:image\/png;base64,iVBOR/);
  assert.equal((await publish(deck)).body.url, anonymous.body.url);
  const saved = (await read(anonymous.body.url)).body.payload;
  assert.deepEqual(saved.c, deck.c);
  assert.deepEqual(saved.m, deck.m);
  assert.deepEqual(saved.s, deck.s);
  assert.deepEqual(saved.houseRules, { allowIllegalDeckCards: true });
  assert.equal(saved.ds, deck.ds);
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
  assert.equal((await f.call({ op: 'username', username: '' }, session)).body.user.username, null);
  assert.equal((await publish(deck, session)).body.url, anonymous.body.url);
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
    [itemKey]: { t: 1, v: JSON.stringify(item) },
    globalTags: { t: 1, v: JSON.stringify({ 'Sol Ring': ['Keep', 'Tested'] }) },
    'setting:hideCollectionFolderPrices': { t: 1, v: 'false' },
    'setting:startupPage': { t: 1, v: '"scan-collection"' },
    'setting:lifeTableDefaults': { t: 1, v: '{"rotate":false,"poison":true}' },
  };
  const first = await f.call({ op: 'sync', since: 0, changes }, session, '/api/sync');
  assert.equal(first.status, 200);
  assert.equal(first.body.changes['setting:hideCollectionFolderPrices'].v, 'false');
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

test('accounts store salted password hashes, verify email and use protected sessions', async (t) => {
  const f = await fixture(t);
  const result = await f.call({ op: 'register', email: 'First@example.com', password });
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
  assert.equal((await f.call({ op: 'reset', token, password: 'short' })).body.error, 'password');
  assert.equal((await f.call(null, a)).body.user.email, 'recover@example.com');
  const newPassword = 'My new long password is different!';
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
  await mailer.send({kind:'feedback', report:{kind:'bug',title:'Review issue',message:'Example',email:'reporter@example.test',version:'2.4.26'}});
  const report = JSON.parse(requests[1].options.body);
  assert.deepEqual(report.to,['support@mtgdeckhand.com']);
  assert.equal(report.reply_to,'reporter@example.test');
  assert.match(report.subject,/Review issue/);
  assert.match(report.text,/Example/);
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
    const submit = () => service.handle(req, {op:session ? 'google-link' : 'google-login', credential});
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
  assert.equal((await attempt({}, session)).user.googleLinked, true);
  assert.equal((await attempt({sub:'new'}, session)).error, 'google_linked');
  assert.equal((await attempt()).user.id, session.user.id);
  const req = {method:'POST', headers:{origin}, socket:{remoteAddress:'127.0.0.1'}};
  const verifier = randomBytes(32).toString('hex');
  const start = await service.handle(req,{op:'google-start',android:digest(verifier)});
  req.headers.cookie = start.headers['set-cookie'].split(';')[0];
  const credential = await new SignJWT({
    nonce:start.json.nonce, email, email_verified:true, sub:'subject',
    iss:'https://accounts.google.com', aud:start.json.clientId, exp:Math.floor(Date.now()/1000)+60,
  }).setProtectedHeader({alg:'RS256'}).setIssuedAt().sign(privateKey);
  assert.equal((await service.handle(req,{op:'google-login',credential})).status,401);
  const ticket = await service.handle(req,{op:'google-android',credential});
  assert.equal(ticket.status,200);
  assert.equal(ticket.headers['set-cookie'],undefined);
  const redeem = {op:'google-redeem',code:ticket.json.code,verifier};
  req.headers = {};
  assert.equal((await service.handle(req,{...redeem,verifier:'0'.repeat(64)})).status,401);
  const native = await service.handle(req,redeem);
  assert.equal(native.json.user.id,session.user.id);
  assert.ok(native.headers['set-cookie']);
  assert.equal((await service.handle(req,redeem)).status,401);
  assert.equal((await attempt({sub:'new'})).error, 'google_existing');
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
  const cards=[card,{...card,id:alt,set:'plst',image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+alt+'.jpg'}}];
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
  await send({op:'want',name,printing:id});
  assert.equal(get('wants').qty,1);
  await send({op:'tag',name,value:'Ramp'});
  assert.deepEqual(snap.tags,{Other:['keep'],[name]:['Ramp']});
  await send({op:'add',target:'unsorted',ids:[id],acquire:true});
  assert.equal(get('deck:a').proxy,false);
  assert.equal(get('wants'),undefined);
  assert.equal(get('playing').qty,1);
  assert.equal(get('all').eur,1.21);
  await send({op:'create',name:'Foils'});
  const binder=snap.shelves.find(s=>!s.format).id;
  await send({op:'edit',target:get('all').record,delta:1});
  await send({op:'edit',target:get('unsorted').record,delta:0,field:'binder',value:binder});
  assert.equal(get(binder).qty,1);
  await send({op:'edit',target:get(binder).record,delta:0,field:'printing',value:alt});
  assert.equal(get(binder).printing,alt);
  assert.equal(get('playing').printing,id);
  await send({op:'tag',name,value:'ramp',remove:true});
  assert.deepEqual(snap.tags,{Other:['keep']});
});

test('Android trades share web drafts, reserve spare stock, and confirm once at the reviewed revision',async t=>{
  const id='7286819f-6c57-4503-898c-528786ad86e9',alt='7286819f-6c57-4503-898c-528786ad86ea';
  const c={id,name:'Scrying Glass',type_line:'Artifact',set:'uds',collector_number:'137',prices:{eur:'1.21'},
    image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+id+'.jpg'}};
  const cards=[c,{...c,id:alt,name:'Lotus Petal',set:'tmp',collector_number:'294',image_uris:{normal:'https://cards.scryfall.io/normal/front/7/2/'+alt+'.jpg'}}];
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
  await send({action:'adjust',side:'a',index:0,delta:1});
  await send({action:'name',name:'Morgan'});
  const reviewed=snap.rev;
  await web({changes:{'binder:test':{v:JSON.stringify({id:'test',name:'Spare'}),t:2}}});
  await send({action:'confirm'},409);
  await send({op:'read',rev:-1});
  assert.ok(snap.rev>reviewed);
  assert.equal(snap.trade.b.length,1);
  const confirm={action:'confirm',requestId:id,rev:snap.rev};
  await send(confirm);
  await send(confirm);
  assert.equal(snap.cards.find(c=>c.shelf==='playing').qty,1);
  assert.equal(snap.cards.find(c=>c.shelf==='unsorted').name,'Lotus Petal');
  assert.equal(snap.cards.find(c=>c.shelf==='unsorted').qty,2);
  const trade=JSON.parse((await web({since:0})).body.changes.trade.v);
  assert.deepEqual(trade.a,[]);
  assert.deepEqual(trade.b,[]);
  assert.equal(trade.history.length,1);
  assert.equal(trade.history[0].partnerName,'Morgan');
  assert.equal(trade.history[0].b[0].source.condition,'NM');
});
