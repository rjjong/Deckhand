import { createHash } from 'node:crypto';
import limitedSets from '../shared/limited-sets.cjs';
import { printingHistory } from './services/printing-history.mjs';
import { liveEvents } from './services/limited-events.mjs';
import { createAndroidPush } from './services/android-push.mjs';
import { createNotifications } from './services/notifications.mjs';
import { spoilerSnapshot } from './services/spoilers.mjs';
import { tradePrices } from './services/trade-prices.mjs';
import { createCardmarketGuide } from './services/cardmarket.mjs';
import { createMoxfield } from './services/moxfield.mjs';
import { peerCreator, publicFeed, publicPeerDeck } from './services/public-deck-feed.mjs';
import { createInspiration } from './services/inspiration.mjs';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { openStorage } from './storage.mjs';
import { createDataCache, DATA_FILES } from './data.mjs';
import { createScryfallClient } from './scryfall.mjs';
import { libraryRequest } from './services/library.mjs';
import { handle as sync } from './services/sync.mjs';
import { createSyncReports } from './services/sync-reports.mjs';
import { handle as judge } from './services/judge.mjs';
import { judgeSources } from './services/judge-sources.mjs';
import { judgeStatus } from './services/judge-limits.mjs';
import { handle as news } from './services/news.mjs';
import { scannerAssets } from '../scripts/scanner-assets.mjs';
import { createAccountService } from './services/accounts.mjs';
import { DECK_SHARE_ID, publishDeckShare } from './services/deck-sharing.mjs';
import { createMailer } from './mail.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const STATIC = new Map([
  ...scannerAssets.map(({ target }) => ['/' + target, 'public/' + target]),
  ['/assets/deck-combos.json.gz', 'assets/combos/deck-combos.json.gz'],
  ['/android/Deckhand.apk', 'assets/android/deckhand-release.apk'],
  // Older installations check this address when installing their first stable release.
  ['/android/Deckhand-preview.apk', 'assets/android/deckhand-release.apk'],
  ['/android/source.zip', 'assets/android/source.zip'],
  ['/android/release.json', 'assets/android/release.json'],
  ['/', 'public/index.html'], ['/share', 'public/index.html'], ['/index.html', 'public/index.html'], ['/sw.js', 'public/sw.js'],
  ...['app.js', 'app.css', 'app.js.map', 'app.css.map', 'fonts/cinzel.ttf', 'fonts/cinzel-license.txt',
    'images/deckhand-badge.webp', 'images/google-g.svg', 'images/oracle-symbols.svg', 'life-dice.mjs', 'life-dice.LICENSE.txt']
    .map(name => ['/assets/' + name, 'public/assets/' + name]),
  ['/assets/pdf-lib.min.js', 'node_modules/pdf-lib/dist/pdf-lib.min.js'],
  ['/manifest.json', 'manifest.json'], ['/version.json', 'public/version.json'],
  ['/favicon.ico', 'icon-192.png'],
  ...['icon-192.png', 'icon-512.png', 'icon-512-maskable.png', 'apple-touch-icon.png',
    'og-image.png', 'badge-d.png'].map(name => ['/' + name, name])
]);
const MIME = { apk: 'application/vnd.android.package-archive', zip: 'application/zip', html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8', ttf: 'font/ttf',
  png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', map: 'application/json; charset=utf-8', gz: 'application/gzip', wasm: 'application/wasm' };

function json(res, status, body, headers = {}) {
  sendJson(res, status, JSON.stringify(body), headers);
}

function sendJson(res, status, payload, headers) {
  res.writeHead(status, { 'content-type': MIME.json, 'cache-control': 'no-store',
    'x-content-type-options': 'nosniff', ...headers });
  res.end(payload);
}

const compress = promisify(gzip);
async function syncJson(req, res, body, headers = {}) {
  const payload = JSON.stringify(body);
  const options = { ...headers, vary: 'Accept-Encoding' };
  const encodings = (req.headers['accept-encoding'] || '').toLowerCase().split(',');
  if (payload.length < 4096 || !encodings.some((entry) => entry.trim() === 'gzip'))
    return sendJson(res, 200, payload, options);
  // Large library responses repeat shelf and card identifiers. Use a fast
  // compression level off the request thread, keeping small replies cheap.
  const compressed = await compress(payload, { level: 1 });
  if (!res.destroyed) sendJson(res, 200, compressed, { ...options, 'content-encoding': 'gzip' });
}

async function readBody(req, limit) {
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    throw Object.assign(new Error('Use application/json'), { status: 415 });
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Object.assign(new Error('Expected a JSON object'), { status: 400 });
  }
  return body;
}

/* Cached replies and early errors retain ordinary JSON status codes. Model
   output uses SSE; heartbeats also keep cold loads alive through the tunnel. */
async function streamResult(res, run) {
  if (res.destroyed) return;
  const controller = new AbortController();
  let started = false;
  const start = () => {
    if (started) return;
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no',
      'x-content-type-options': 'nosniff' });
    res.flushHeaders();
    started = true;
  };
  const send = (event, value) => {
    if (res.destroyed || res.writableEnded) return;
    start();
    res.write('event: ' + event + '\ndata: ' + JSON.stringify(value) + '\n\n');
  };
  const closed = () => { if (!res.writableEnded) controller.abort(); };
  res.once('close', closed);
  const heartbeat = setInterval(() => {
    if (res.destroyed || res.writableEnded) return;
    start();
    res.write(': keep-alive\n\n');
  }, 10000);
  heartbeat.unref();
  try {
    const result = await run({ signal: controller.signal,
      onProgress: fields => send('progress', fields) });
    if (res.destroyed) return;
    if (!started) return json(res, result.status, result.json, result.headers);
    send('result', result.json);
    res.end();
  } catch (error) {
    if (res.destroyed) return;
    if (!started) throw error;
    send('result', { ok: false, error: 'server' });
    res.end();
  } finally {
    clearInterval(heartbeat);
    res.off('close', closed);
  }
}

export function createApp({ databasePath = resolve('./var/deckhand.dev.sqlite'),
  dataDirectory = resolve('./var/data-sample'), env = process.env, fetchImpl = fetch, mailer, googleKeys, scanner = null } = {}) {
  const storage = openStorage(databasePath);
  mailer ||= createMailer(env, fetchImpl);
  const accounts = createAccountService({ storage, env, keys: googleKeys, mailer });
  const syncReports = createSyncReports({ db: storage.accounts, owner: env.SYNC_REPORT_OWNER, mailer });
  const prepareJudge = env.JUDGE_SOURCES === '1' ? judgeSources(dataDirectory, fetchImpl) : null;
  const cache = createDataCache({ directory: dataDirectory });
  const marketGuide = createCardmarketGuide(fetchImpl, storage.store('cardmarket-guide'));
  const inspiration = createInspiration(fetchImpl);
  const moxfield = createMoxfield(fetchImpl, env.MOXFIELD_USER_AGENT);
  const scryfall = createScryfallClient({ fetchImpl, store: storage.store('scryfall-http') });
  const androidPush = createAndroidPush(storage.accounts,env.FCM_SERVICE_ACCOUNT_B64,fetchImpl);
  const notifications = createNotifications(storage, scryfall);
  const push=(recipient,kind,event)=>{
    androidPush?.(recipient,kind).catch(()=>console.warn('Android push failed'));
    notifications.social(recipient,kind,event).catch(()=>console.warn('Playgroup push failed'));
  };
  const federation=storage.federation({env,fetchImpl,accounts:storage.accounts,push,catalog:scryfall});
  const daily = () => {
    void syncReports.flush();
    notifications.tick()?.catch(() => console.warn('Daily notification check failed'));
  };
  const timer = env.NODE_ENV === 'production' ? setInterval(daily, 15000).unref() : null;
  if (timer) daily();
  let newsCache, newsPending;
  const server = createServer(async (req, res) => {
    let syncRequest;
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      const api = path.startsWith('/api/') ? path.slice('/api/'.length) : null;
      if (req.headers.origin) {
        let sameOrigin = false;
        try { sameOrigin = new URL(req.headers.origin).host === req.headers.host; } catch {}
        if (!sameOrigin) return json(res, 403, { ok: false, error: 'origin' });
      }
      if (path.startsWith('/federation/')) {
        const result=await federation.receive(req);
        return json(res,result.status,result.json);
      }
      if (api !== null) {
        // A full navigation bypasses the cached PWA shell, allowing an Access
        // proxy to renew its login before returning to the application.
        if (api === 'login' && req.method === 'GET') {
          res.writeHead(302, { location: '/', 'cache-control': 'no-store' });
          return res.end();
        }
        if (api === 'trade-prices') {
          if (req.method !== 'POST') return json(res,405,{error:'method'});
          const result = await tradePrices((await readBody(req, 16384))?.items,scryfall,marketGuide);
          return json(res,result.status,result.json);
        }
        const product = /^cardmarket\/([1-9]\d{0,8})\/(foil|nonfoil)$/.exec(api);
        if (product) {
          if (req.method !== 'GET') return json(res, 405, { error: 'method' });
          const result = await marketGuide(product[1], product[2] === 'foil');
          return json(res, result.status, result.json);
        }
        if (api === 'notifications') {
          if (req.method === 'GET') return json(res, 200, {publicKey:await notifications.publicKey()});
          if (req.method !== 'POST') return json(res, 405, {error:'method'});
          const input=await readBody(req, 256 * 1024);
          let recipient=null;
          if(input?.social?.length){
            const auth=accounts.authorize(req);
            if(auth.failure)return json(res,auth.failure.status,auth.failure.json);
            recipient=auth.user.id;
          }
          await notifications.register(input,recipient);
          return json(res, 200, {ok:true});
        }
        if (api.startsWith('printing-history/') && req.method === 'GET') {
          const id = api.slice('printing-history/'.length);
          if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return json(res,400,{error:'printing'});
          return json(res,200,printingHistory(dataDirectory,id.toLowerCase()),{'Cache-Control':'public, max-age=900'});
        }
        if (api === 'spoilers' && req.method === 'GET') {
          return json(res, 200, { cards: await spoilerSnapshot(scryfall) });
        }
        if (api.startsWith('scryfall/')) {
          if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, { ok: false, error: 'method' });
          const body = req.method === 'POST' ? await readBody(req, 128 * 1024) : undefined;
          const query = new URL(req.url, 'http://localhost');
          const result = await scryfall.request('/' + api.slice('scryfall/'.length) + query.search,
            { method: req.method, body });
          return json(res, result.status, result.json, result.headers);
        }
        if (api === 'health' && req.method === 'GET') {
          storage.healthy();
          return json(res, 200, { ok: true, storage: 'sqlite' });
        }
        if (api === 'scanner/status') {
          if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method' });
          return json(res, 200, scanner?.status() ?? { ready: false });
        }
        if (api === 'scanner/mobile') {
          if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method' });
          const file = scanner?.mobile?.();
          if (!file) return json(res, 503, { ok: false, error: 'catalog_unavailable' });
          const stream = createReadStream(file.path);
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Cache-Control': 'public, max-age=0, must-revalidate',
            'X-Catalog-SHA256': file.sha256,
          });
          await pipeline(stream, res).catch(() => res.destroy());
          return;
        }
        if (api === 'scanner/lookup') {
          if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method' });
          const body = await readBody(req, 32768);
          if (!scanner) return json(res, 503, { ok: false, error: 'catalog_unavailable' });
          try { return json(res, 200, await scanner.lookup(body, req, env)); }
          catch (error) {
            if (!error.status) throw error;
            return json(res, error.status, { ok: false, error: error.message },
              error.status === 429 || error.status === 503 ? { 'retry-after': '2' } : {});
          }
        }
        // Only this window needs Google popups. Keep the scanner's main page isolated.
        if (api === 'google-login' && req.method === 'GET') {
          res.writeHead(200, {
            'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
            'cross-origin-opener-policy': 'same-origin-allow-popups',
            'content-security-policy': "frame-ancestors 'none'",
          });
          return await pipeline(createReadStream(new URL('./google-login.html', import.meta.url)), res);
        }
        if (api.startsWith('deck-creators/')) {
          if (req.method !== 'GET') return json(res, 405, { error: 'method' });
          const ref = api.slice('deck-creators/'.length);
          let profile;
          if (ref.startsWith('stef-')) {
            try {
              profile = await peerCreator(federation.publicDecks, ref);
            } catch (e) {
              return json(res, e.status === 404 ? 404 : 503, { error: 'unavailable' });
            }
          } else {
            const handle = /^[a-f0-9]{32}$/.test(ref)
              ? storage.playgroup.publicDecks.resolve(ref)?.handle
              : ref.startsWith('s') && DECK_SHARE_ID.test(ref.slice(1))
                ? storage.deckShares.get(ref.slice(1))?.creator
                : null;
            profile = storage.playgroup.publicProfile(handle);
          }
          return profile ? json(res, 200, { profile }) : json(res, 404, { error: 'unavailable' });
        }
        if (api === 'public-decks' || api.startsWith('public-decks/')) {
          if (req.method !== 'GET') return json(res,405,{error:'method'});
          const id = api.slice('public-decks/'.length);
          const params = new URL(req.url,'http://localhost').searchParams;
          const cursor = params.get('cursor') || '';
          const search = (params.get('q') || '').trim();
          if (search.length > 200) return json(res,400,{error:'query'});
          const format = (params.get('format') || '').toLowerCase();
          const color = (params.get('color') || '').toUpperCase();
          const date = params.get('date') || 'all';
          const completion = params.get('completion') || 'all';
          if ((format && !/^[a-z0-9-]{1,40}$/.test(format)) ||
              (color && !/^(?:C|[1-5]|[WUBRG]{1,5})$/.test(color)) ||
              !['all','year','month'].includes(date) ||
              !['all','complete','incomplete'].includes(completion)) return json(res,400,{error:'filters'});
          const now = new Date();
          const since = date === 'all' ? 0 : Date.UTC(now.getUTCFullYear(),date === 'month' ? now.getUTCMonth() : 0,1);
          const filters = {format,color,since,completion};
          const unfiltered = !search && !format && !color && !since && completion === 'all';
          const liked = params.get('sort') === 'likes';
          if (id.startsWith('stef-')) {
            try {
              const {payload} = await publicPeerDeck(federation.publicDecks,id);
              return json(res,200,{payload});
            } catch (e) { return json(res,e.status===404?404:503,{error:'unavailable'}); }
          }
          if (moxfield && (id.startsWith('mx-') || (!id && !liked && unfiltered && /^m[1-9][0-9]{0,2}$/.test(cursor)))) {
            try {
              if (!id) return json(res,200,await moxfield.list(Number(cursor.slice(1))));
              const payload = await moxfield.detail(id.slice(3));
              return payload ? json(res,200,{payload}) : json(res,404,{error:'unavailable'});
            } catch {
              return json(res,503,{error:'moxfield_unavailable'});
            }
          }
          if (id) {
            const payload = storage.playgroup.publicDecks.get(id);
            return payload ? json(res,200,{payload}) : json(res,404,{error:'unavailable'});
          }
          let page;
          try {
            page = await publicFeed(storage.playgroup.publicDecks,federation.publicDecks,cursor,liked,search,filters);
          } catch (e) {
            if (e.status===400) return json(res,400,{error:'cursor'});
            throw e;
          }
          if (!page.next && !liked && moxfield && unfiltered) page.next = 'm1';
          return json(res,200,page);
        }
        if (api === 'events' || api === 'events/guest') {
          if (req.method !== 'POST') return json(res,405,{error:'method'});
          const guest=api==='events/guest';
          let user;
          if(guest){
            const key=req.headers['x-draft-guest'];
            if(typeof key!=='string' || !/^[a-f0-9]{32}$/.test(key))
              return json(res,401,{error:'Missing draft guest key.'});
            user={guestHash:createHash('sha256').update(key).digest('hex')};
          }else{
            const auth=accounts.authorize(req);
            if(auth.failure)return json(res,auth.failure.status,auth.failure.json);
            user=auth.user;
          }
          const input=await readBody(req,16384);
          const op=input?.op;
          if(!guest && op==='sets'){
            const result=await scryfall.request('/sets');
            return json(res,200,{sets:limitedSets(result.json?.data||[]),now:Date.now()},{'cache-control':'no-store'});
          }
          const [bucket,amount,windowMs]=op==='create'?['create',30,86400000]
            :op==='join'?['join',20,60000]:op==='invite'?['invite',60,3600000]
            :op==='record'?['record',60,60000]:op==='get'||op==='list'?['read',360,60000]:['edit',120,60000];
          // Several players may be on the same Wi-Fi. Bound guest traffic even if keys rotate.
          const actor=guest?'guest:'+createHash('sha256').update(accounts.clientIp(req)).digest('hex'):user.id;
          const limit=guest?({read:1800,edit:360,record:180}[bucket]??amount):amount;
          if(!storage.accounts.limit('limited:'+bucket+':'+actor,limit,windowMs,Date.now()))
            return json(res,429,{error:'Try again in a moment.'});
          return json(res,200,await storage.events.handle(user,input,scryfall),{'cache-control':'no-store'});
        }
        if (api === 'playgroup') {
          if (req.method !== 'POST') return json(res,405,{error:'method'});
          const auth=accounts.authorize(req);
          if(auth.failure)return json(res,auth.failure.status,auth.failure.json);
          const input=await readBody(req,96*1024);
          if(input?.op!=='peer-trade' && Buffer.byteLength(JSON.stringify(input??null))>16384)return json(res,413,{error:'size'});
          if(!input || typeof input.op!=='string')return json(res,400,{error:'op'});
          if(input.op==='android-push') {
            if(!storage.accounts.limit('android-push:'+auth.user.id,40,60000,Date.now()))
              return json(res,429,{error:'limit'});
            const kinds=String(input.kinds || '').split(',').filter(Boolean);
            if(kinds.length>4 || kinds.some(k=>!['comments','friends','trades','events'].includes(k)) ||
              (kinds.length && (typeof input.device!=='string' || !/^[a-zA-Z0-9_-]{22}$/.test(input.device))))
              return json(res,400,{error:'subscription'});
            if(!storage.accounts.registerAndroid(auth.user,input.device,kinds)) return json(res,401,{error:'session'});
            return json(res,200,{ok:true});
          }
          let printing;
          if(input.op==='trade' && ['add','printing'].includes(input.action) && input.externalId) {
            const id=input.externalId;
            if(typeof id!=='string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
              return json(res,400,{error:'printing'});
            if(!storage.accounts.limit('trade-print:'+auth.user.id,40,60000,Date.now()))
              return json(res,429,{error:'limit'});
            const lookup=await scryfall.request('/cards/collection',{method:'POST',body:{identifiers:[{id}]}});
            printing=lookup.json?.data?.find(card=>card.id===id);
            if(!printing)return json(res,422,{error:'printing'});
          }
          const result=await federation.local(auth.user,input,
            data=>storage.playgroup.handle(auth.user,data,storage.accounts,push,printing));
          return json(res,result.status,result.json);
        }
        if (api === 'sync-report') {
          if (req.method !== 'POST') return json(res,405,{ok:false,error:'method'});
          const auth = accounts.authorize(req);
          if (auth.failure) return json(res,auth.failure.status,auth.failure.json);
          if (!storage.accounts.limit('sync-report:'+auth.user.id,30,60000,Date.now()))
            return json(res,429,{ok:false,error:'rate_limited'});
          const status = syncReports.submit(auth.user,await readBody(req,12288));
          return json(res,status,{ok:status===202});
        }
        if (api === 'library') {
          if (req.method !== 'POST') return json(res, 405, { error: 'method' });
          const auth = accounts.authorize(req);
          if (auth.failure) return json(res, auth.failure.status, auth.failure.json);
          syncRequest = { user:auth.user, operation:'sync' };
          const input = await readBody(req, 256 * 1024);
          syncRequest.operation = input?.op;
          const result = await libraryRequest(storage.sync, auth.user.sync_space, input, scryfall);
          return await syncJson(req, res, result);
        }
        if (api === 'feedback') {
          if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method' });
          // Check the session and CSRF before accepting a larger request body.
          const auth = accounts.authorize(req);
          if (auth.failure) return json(res, auth.failure.status, auth.failure.json);
          const input = await readBody(req, 2 * 1024 * 1024 + 16384);
          const result = await accounts.handle(req, { ...input, op: 'feedback' });
          return json(res, result.status, result.json, result.headers);
        }
        if (api === 'account') {
          if (!['GET', 'POST'].includes(req.method)) return json(res, 405, { ok: false, error: 'method' });
          const body = req.method === 'POST' ? await readBody(req, 16384) : null;
          const result = await accounts.handle(req, body);
          return json(res, result.status, result.json, result.headers);
        }
        if (api === 'deck-share') {
          if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method' });
          const body = await readBody(req, 1024 * 1024);
          const result = await publishDeckShare(body, req, { storage, accounts, env });
          return json(res, result.status, result.json);
        }
        if (api.startsWith('deck-share/')) {
          if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method' });
          const id = api.slice('deck-share/'.length);
          const payload = DECK_SHARE_ID.test(id) ? storage.deckShares.get(id) : null;
          return payload
            ? json(res, 200, { ok: true, payload }, { 'cache-control': 'private, max-age=3600' })
            : json(res, 404, { ok: false, error: 'not_found' });
        }
        if (api === 'inspiration' && req.method === 'GET') {
          const result = await inspiration(new URL(req.url, 'http://localhost').searchParams);
          return result
            ? json(res, 200, result, { 'cache-control': 'private, max-age=1800' })
            : json(res, 502, { error: 'inspiration_unavailable' });
        }
        if (api === 'news' && req.method === 'GET') {
          if (!newsCache || newsCache.expires < Date.now()) {
            if (!newsPending) newsPending = news({ fetchImpl }).then(value => {
              newsCache = { value, expires: Date.now() + 30 * 60_000 };
            }).finally(() => { newsPending = null; });
            await newsPending;
          }
          return json(res, 200, newsCache.value, { 'cache-control': 'public, max-age=1800' });
        }
        if (api === 'judge/status') {
          if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method' });
          const user = accounts.session(req);
          const device = new URL(req.url, 'http://localhost').searchParams.get('device');
          return json(res, 200, await judgeStatus(device, {
            store: storage.store, env, fetch: fetchImpl, ip: req.socket.remoteAddress || '',
            accountId: user?.verified_at ? user.id : null,
          }));
        }
        if (api !== 'sync' && api !== 'judge') return json(res, 404, { ok: false, error: 'not_found' });
        const handler = api === 'sync' ? sync : judge;
        if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method' }, { allow: 'POST' });
        const auth = api === 'sync' ? accounts.authorize(req) : null;
        if (auth?.failure) return json(res, auth.failure.status, auth.failure.json);
        if (auth) syncRequest = { user:auth.user, operation:'sync' };
        const body = await readBody(req, api === 'sync' ? 64 * 1024 * 1024 : 1024 * 1024);
        if (syncRequest) syncRequest.operation = body?.op;
        const judgeUser = api === 'judge' ? accounts.session(req) : null;
        const deps = api === 'sync' ? { sync: storage.sync, accountScope: auth.user.sync_space,
          onFailure: error => { syncRequest.error = error; } }
          : { store: storage.store, env, fetch: fetchImpl, ip: req.socket.remoteAddress || '',
              prepareJudge, accountId: judgeUser?.verified_at ? judgeUser.id : null };
        if (api === 'judge' && String(req.headers.accept || '').includes('text/event-stream'))
          return await streamResult(res, hooks => judge(body, { ...deps, ...hooks }));
        const controller = new AbortController();
        const disconnected = () => { if (!res.writableEnded) controller.abort(); };
        if (api === 'judge') res.once('close', disconnected);
        try {
          const result = await handler(body, api === 'judge' ? { ...deps, signal: controller.signal } : deps);
          if (syncRequest && result.status >= 400)
            syncReports.capture(res,auth.user,body?.op,result.status,syncRequest.error || new Error(result.json.error));
          if (res.destroyed) return;
          if (api === 'sync' && result.status === 200)
            return await syncJson(req, res, result.json, result.headers);
          return json(res, result.status, result.json, result.headers);
        } finally {
          res.off('close', disconnected);
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return json(res, 405, { ok: false, error: 'method' }, { allow: 'GET, HEAD' });
      }
      if (path === '/.well-known/assetlinks.json') {
        return json(res, 200, [{
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: 'com.mtgdeckhand.app.preview',
            sha256_cert_fingerprints: ['FB:B3:80:45:CF:A8:A7:8E:0B:AE:B0:2A:28:F2:F0:73:28:9A:30:26:A5:7E:26:47:15:47:A0:26:64:A9:0A:A5'],
          },
        }], { 'cache-control': 'public, max-age=3600' });
      }
      if (path === '/runtime-config.js') {
        const dataFiles = [];
        for (const name of DATA_FILES) {
          try { await cache.get(name); dataFiles.push(name); }
          catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
        res.writeHead(200, { 'content-type': MIME.js, 'cache-control': 'no-store' });
        return res.end(req.method === 'HEAD' ? undefined :
          'window.DECKHAND_CONFIG = ' + JSON.stringify({ selfHosted: true,
            scryfallBase: '/api/scryfall', dataFiles }) + ';');
      }
      const name = path.slice(1);
      let file;
      const draftLink = /^\/g\/draft(?:-([A-HJ-NP-Z2-9]{8}))?$/.exec(path);
      if (draftLink) {
        res.writeHead(302, { location: '/?event=' + (draftLink[1] || 'join'), 'cache-control': 'no-store' });
        return res.end();
      }
      if (STATIC.has(path)) file = join(ROOT, STATIC.get(path));
      else if (DATA_FILES.has(name)) {
        try { file = await cache.get(name); }
        catch (error) {
          return json(res, error.code === 'ENOENT' ? 404 : 503, { ok: false, error: 'data_unavailable' });
        }
      } else return json(res, 404, { ok: false, error: 'not_found' });
      const info = await stat(file).catch(error => {
        if (error.code === 'ENOENT') throw Object.assign(new Error('not_found'), {status:404});
        throw error;
      });
      res.writeHead(200, { 'content-type': MIME[file.split('.').pop()] || 'application/octet-stream',
        'content-length': info.size, 'cache-control': path==='/assets/deck-combos.json.gz' ? 'public, max-age=86400' : 'no-cache', 'x-content-type-options': 'nosniff',
        // SharedArrayBuffer unlocks threaded scanner inference. Credentialless
        // keeps public Scryfall/news images working without requiring CORP.
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-embedder-policy': 'credentialless' });
      if (req.method === 'HEAD') return res.end();
      await pipeline(createReadStream(file), res);
    } catch (error) {
      if (syncRequest) syncReports.capture(res,syncRequest.user,syncRequest.operation,error.status || 500,error);
      if (res.headersSent || res.destroyed) return res.destroy();
      if (!error.status) console.error(error);
      json(res, error.status || 500, { ok: false, error: error.status ? error.message : 'server' });
    }
  });
  const closeEvents=liveEvents(server,storage.events,accounts,push);
  return { server, storage, async close() {
    closeEvents();
    if (server.listening) {
      await new Promise((done, reject) => server.close(error => error ? reject(error) : done()));
    }
    clearInterval(timer);
    await syncReports.flush();
    await notifications.flush();
    await accounts.flush();
    await scanner?.close();
    federation.stop();
    storage.close();
  } };
}
