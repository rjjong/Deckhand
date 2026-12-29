import { peerTrades } from './federated-trades.mjs';
import { tradePaths } from './peer-trade-rules.mjs';
import { publicPeerDeck } from './public-deck-feed.mjs';
import { checkMutation, discussionCleanup, noticeWorker, peerComments, receiveComments, receiveNotice, supportsComments, validArt } from './federated-comments.mjs';
import { sharedBinders, peerBinders } from './federated-binders.mjs';
import { threadComments } from './playgroup.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { activityCode, screens } from './presence.mjs';
import { largeResponseLimit, failure, transport, uuid } from './federation-transport.mjs';
import { peerDeck, peerDecks, readFriendDecks, validDeckId } from './federation-decks.mjs';

const localId = /^mage-[0-9a-f]{12}@mtgdeckhand$/;
const peerId = /^[0-9a-f]{16}@deckhand$/;
// The other server uses the bare player ID when a display name is unavailable.
const peerName = (handle, name) =>
  !name || [handle, handle.split('@')[0]].includes(name.trim().toLowerCase()) ? 'Deckhand player' : name;
const art = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const nameOK = (s) =>
  typeof s === 'string' && s.trim() && Array.from(s).length <= 80 && !/[\x00-\x1f\x7f]/.test(s);
const exact = (obj, ...keys) =>
  obj &&
  typeof obj === 'object' &&
  !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length &&
  keys.every((k) => Object.hasOwn(obj, k));
const ok = (json) => ({ status: 200, json });
const fail = (status) => ({ status, json: { error: 'federation' } });
const receipt = (requestId, state) => ok({ requestId, state });
const mutations = new Map([['comment','post'],['edit-comment','edit'],['delete-comment','delete'],['react','like']]);
const social = ['/players/comments','/players/comment','/players/comment-notice','/players/binders','/players/binder'];
const paths = [...tradePaths, ...social, '/players/lookup', '/players/profile', '/players/connections', '/players/decks', '/players/deck', '/friendships'];

// Remote identities never get an account or a row in local friendships.
// The delivery columns are the outbox. Changing the edge and enqueueing a
// message is one write, even on account deletion or withdrawal during an outage.
export function createFederation(db, { env, fetchImpl, accounts, push, playgroup, sync, catalog }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS peer_nonces(nonce TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS peer_retired(handle TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS peer_edges(
      id TEXT PRIMARY KEY, home TEXT NOT NULL, peer TEXT NOT NULL, name TEXT,
      incoming INTEGER NOT NULL, state TEXT NOT NULL, delivery TEXT,
      due INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS peer_nicknames(
      edge TEXT PRIMARY KEY, nickname TEXT NOT NULL
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS clear_peer_nickname AFTER UPDATE OF state ON peer_edges
      WHEN NEW.state='removed' BEGIN DELETE FROM peer_nicknames WHERE edge=NEW.id; END;
    CREATE UNIQUE INDEX IF NOT EXISTS peer_pair ON peer_edges(home,peer) WHERE state!='removed';
    CREATE INDEX IF NOT EXISTS peer_delivery ON peer_edges(due) WHERE delivery IS NOT NULL;
    CREATE TRIGGER IF NOT EXISTS remove_peer_links BEFORE DELETE ON players BEGIN
      INSERT OR IGNORE INTO peer_retired VALUES(OLD.handle);
      UPDATE peer_edges SET state='removed',name=NULL,delivery='remove',due=0,attempts=0
        WHERE home=OLD.handle||'@mtgdeckhand' AND state!='removed';
    END;
    CREATE TRIGGER IF NOT EXISTS protect_peer_id BEFORE INSERT ON players
      WHEN EXISTS(SELECT 1 FROM peer_retired WHERE handle=NEW.handle)
      BEGIN SELECT RAISE(ABORT,'Retired player ID'); END;
  `);
  discussionCleanup(db);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const wire = transport(env, fetchImpl, (nonce, expires) => {
    run('DELETE FROM peer_nonces WHERE expires<=?', Date.now());
    return run('INSERT OR IGNORE INTO peer_nonces VALUES(?,?)', nonce, expires).changes;
  });
  const limit = (key, n, ms = 60000) => accounts.limit(key, n, ms, Date.now());
  function player(home) {
    const p = one(
      `SELECT a.id,a.username,a.sync_space,a.created_at AS joined,pr.avatar,p.seen,pr.hide_activity,pr.activity,pr.active_at,
        (SELECT printing FROM profile_banners WHERE account=a.id) AS banner FROM players p
      JOIN accounts a ON p.account=a.id LEFT JOIN player_profiles pr ON pr.account=p.account
      WHERE p.handle=? AND a.verified_at IS NOT NULL`,
      home.split('@')[0],
    );
    if (p)
      p.name = nameOK(p.username) && !p.username.includes('@') ? p.username : home.split('@')[0];
    return p;
  }
  const trades=peerTrades(db,{sync,wire,player,push,catalog,limit});
  const active = (home, peer) =>
    one("SELECT * FROM peer_edges WHERE home=? AND peer=? AND state!='removed'", home, peer);
  const close = (id) =>
    run("UPDATE peer_edges SET state='removed',name=NULL,delivery=NULL WHERE id=?", id);
  function insert(id, home, peer, name, incoming, state, delivery = null) {
    run(
      'INSERT INTO peer_edges(id,home,peer,name,incoming,state,delivery) VALUES(?,?,?,?,?,?,?)',
      id,
      home,
      peer,
      name,
      +incoming,
      state,
      delivery,
    );
  }
  function incoming({ op, requestId: id, handle: home, actor: peer, name }, target) {
    const edge = one('SELECT * FROM peer_edges WHERE id=?', id);
    if (edge && (home !== edge.home || peer !== edge.peer)) return fail(409);
    if (edge?.state === 'removed') return receipt(id, 'removed');
    if (op === 'remove') {
      if (edge) close(id);
      else insert(id, home, peer, null, true, 'removed');
      return receipt(id, 'removed');
    }
    if (op === 'accept') {
      if (!edge || edge.incoming) return fail(409);
      run("UPDATE peer_edges SET state='accepted',delivery=NULL WHERE id=?", id);
      return receipt(id, 'accepted');
    }
    if (edge) return edge.incoming ? receipt(id, edge.state) : fail(409);
    if (!target) return fail(404);
    if (!limit('peer-inbox:' + target.id, 50, 86400000)) return fail(429);
    const previous = active(home, peer);
    if (previous && (previous.incoming || previous.state === 'accepted' || previous.id < id)) {
      insert(id, home, peer, null, true, 'removed');
      return receipt(id, 'removed');
    }
    if (previous) close(previous.id);
    insert(id, home, peer, name, true, 'pending');
    run("INSERT INTO playgroup_inbox(recipient,peer,kind,stamp) VALUES(?,?,'friends',?)",target.id,peer,Date.now());
    run(
      `INSERT INTO social_events VALUES(?,'friends',?) ON CONFLICT(recipient,kind)
        DO UPDATE SET stamp=max(stamp+1,excluded.stamp)`,
      target.id,
      Date.now(),
    );
    return { ...receipt(id, 'pending'), notify: true };
  }
  async function receive(req) {
    if (req.method === 'GET' && req.url === '/federation/v1/info')
      return ok({
        server: 'mtgdeckhand.com',
        version: 1,
        capabilities: wire ? ['friends-v1', 'profiles-v1', 'profiles-v2', 'decks-v1', 'connections-v1', 'comments-v1', 'binders-v1', 'trades-v1', 'wants-v1'] : [],
      });
    const path = paths.find((p) => req.url === '/federation/v1' + p);
    if (!wire || !path || req.method !== 'POST') return fail(404);
    let data;
    try {
      data = await wire.authenticate(req, ['/players/trade','/players/trade-update'].includes(path)?65536:4096);
    } catch (e) {
      return fail(e instanceof SyntaxError || e.status === 400 ? 400 : 403);
    }
    if (!limit('peer:deckhand', 240)) return fail(429);
    if (typeof data?.handle !== 'string' || !localId.test(data.handle)) return fail(400);
    const { handle, actor, requestId, op } = data;
    const target = player(handle);
    if (path === '/players/lookup') {
      if (!exact(data, 'handle')) return fail(400);
      return ok({ player: target ? { handle, name: target.name } : null });
    }
    if (
      typeof actor !== 'string' ||
      !peerId.test(actor) ||
      typeof requestId !== 'string' ||
      !uuid.test(requestId)
    )
      return fail(400);
    if (tradePaths.includes(path)) {
      const edge=active(handle,actor);
      if(!target || edge?.id!==requestId || edge.state!=='accepted')return fail(403);
      try{
        return ok(trades.receive(path,data,edge,target));
      }catch(err){
        if(err.status===409 && err.trade)return {status:409,json:{trade:err.trade}};
        return fail([400,403,404,429].includes(err.status)?err.status:503);
      }
    }
    if (social.includes(path)) {
      const edge=active(handle,actor);
      if(!target || edge?.id!==requestId || edge.state!=='accepted')return fail(403);
      const pending=[];
      const send=(...args)=>pending.push(args);
      try {
        let result;
        if(path.startsWith('/players/binder')){
          const detail=path==='/players/binder';
          if(!exact(data,'actor','handle','requestId',...(detail?['binderId']:[])) ||
            (detail && !validDeckId(data.binderId)))return fail(400);
          result=sharedBinders(db,target.sync_space,data.binderId);
          if(!result)return fail(404);
        }else{
          if(!validDeckId(data.deckId))return fail(400);
          if(path==='/players/comments' && !exact(data,'actor','handle','requestId','deckId'))return fail(400);
          if(path==='/players/comment'){
            checkMutation(data);
            if(!mutationLimit(actor,op))return fail(429);
          }
          db.exec('BEGIN IMMEDIATE');
          try{
            result=path==='/players/comment-notice' ? receiveNotice(db,target,data,send) :
              receiveComments(db,target,edge,data,(...args)=>playgroup.peerComment(send,...args));
            db.exec('COMMIT');
          }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e;}
          for(const args of pending)push(...args);
        }
        if(Buffer.byteLength(JSON.stringify(result))>largeResponseLimit)return fail(503);
        return ok(result);
      }catch(e){return fail([400,404,429].includes(e.status)?e.status:503);}
    }
    if (path !== '/friendships') {
      // Only profiles-v2 takes a version. All reads require the exact live edge.
      const extended = path === '/players/profile' && data.version === 2;
      const detail = path === '/players/deck';
      const extra = detail ? ['deckId'] : extended ? ['version'] : [];
      if (!exact(data, 'actor', 'handle', 'requestId', ...extra) ||
          (detail && !validDeckId(data.deckId))) return fail(400);
      const edge = active(handle, actor);
      if (!target || edge?.id !== requestId || edge.state !== 'accepted') return fail(403);
      if (path !== '/players/profile') {
        try {
          const result = path === '/players/connections'
            ? sharedConnections(target.id, handle)
            : readFriendDecks(db, target.sync_space, detail ? data.deckId : undefined);
          if (!result) return fail(404);
          if (Buffer.byteLength(JSON.stringify(result)) > largeResponseLimit) return fail(503);
          return ok(result);
        } catch { return fail(503); }
      }
      return ok({
        player: {
          handle,
          name: target.name,
          joined: Math.floor(target.joined / 86400000) * 86400000,
          avatarId: art.test(target.avatar) ? target.avatar : null,
          ...(extended && {
            bannerId: art.test(target.banner) ? target.banner : null,
            seen: target.seen || null,
            activity: activityCode(target),
          }),
        },
      });
    }
    if (
      !['request', 'remove', 'accept'].includes(op) ||
      !exact(data, 'actor', 'handle', 'requestId', 'op', ...(op === 'request' ? ['name'] : [])) ||
      (op === 'request' && !nameOK(data.name))
    )
      return fail(400);
    db.exec('BEGIN IMMEDIATE');
    let result;
    try {
      result = incoming(data, target);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    if (result.notify) push(target.id, 'friends');
    return result;
  }

  async function remotePlayer(handle, edge) {
    if (!wire || !(await wire.supports('friends-v1'))) throw failure(503);
    const extended = edge && (await wire.supports('profiles-v2'));
    const full = extended || (edge && (await wire.supports('profiles-v1')));
    const result = full
      ? await wire.call('/players/profile', { actor: edge.home, handle, requestId: edge.id, ...(extended && {version:2}) })
      : await wire.call('/players/lookup', { handle });
    if (!exact(result, 'player')) throw failure(502);
    const p = result.player;
    if (p === null && !full) return null;
    if (
      !exact(p, 'handle', 'name', ...(full ? ['joined', 'avatarId'] : []),
        ...(extended ? ['bannerId','seen','activity'] : [])) ||
      p.handle !== handle ||
      !nameOK(p.name) ||
      (full &&
        (!Number.isSafeInteger(p.joined) ||
          p.joined <= 0 || p.joined > 8640000000000000 ||
          !(p.avatarId === null || (typeof p.avatarId === 'string' && art.test(p.avatarId)))))
    )
      throw failure(502);
    if (!full) return { ...p, remote: true };
    const a = p.avatarId;
    const profile = {
      handle, name: p.name, remote: true, joined:p.joined, avatarId:a,
      avatar:a ? 'https://cards.scryfall.io/art_crop/front/' + a[0] + '/' + a[1] + '/' + a + '.jpg' : null,
    };
    if (extended) {
      if (typeof p.bannerId === 'string' && art.test(p.bannerId)) profile.banner = p.bannerId;
      const now = Date.now();
      if (Number.isSafeInteger(p.seen) && p.seen > 0 && p.seen <= now + 30000) {
        profile.seen = Math.min(now,p.seen);
        if (now-profile.seen < 120000) profile.activityLabel = screens.get(p.activity);
      }
    }
    return profile;
  }

  // Presence is transient and scoped to one accepted invitation. Share in-flight
  // reads across tabs and devices, never across users or a renewed friendship.
  const profiles = new Map();
  const reading = new Map();
  function readProfile(edge) {
    const {id,home,peer} = edge;
    if (reading.has(id)) return reading.get(id);
    const task = remotePlayer(peer,edge).catch(()=>null).then(profile=>{
      if (stopped || active(home,peer)?.id !== id) return null;
      if (profile && profile.name !== edge.name)
        run('UPDATE peer_edges SET name=? WHERE id=?',profile.name,id);
      profiles.set(id,{profile, until:Date.now() + (profile?.seen ? 20000 : profile ? 60000 : 15000)});
      return profile;
    }).finally(()=>reading.delete(id));
    reading.set(id,task);
    return task;
  }
  async function refreshProfiles(home) {
    const now = Date.now();
    const due = db.prepare("SELECT * FROM peer_edges WHERE home=? AND state='accepted'").all(home)
      .filter(e=>!(profiles.get(e.id)?.until > now)).slice(0,6);
    await Promise.all(due.map(readProfile));
  }
  const nickname = id => one('SELECT nickname FROM peer_nicknames WHERE edge=?',id)?.nickname;

  const sending = new Set();
  let stopped = false;
  async function deliver(id) {
    if (!wire || sending.has(id)) return;
    const edge = one(
      'SELECT * FROM peer_edges WHERE id=? AND delivery IS NOT NULL AND due<=?',
      id,
      Date.now(),
    );
    if (!edge) return;
    sending.add(id);
    const { delivery: op, home: actor, peer: handle } = edge;
    let status = 503,
      retry = 0,
      state;
    try {
      if (!(await wire.supports('friends-v1'))) throw failure(503);
      if (stopped || one('SELECT delivery FROM peer_edges WHERE id=?', id)?.delivery !== op) return;
      const event = { op, requestId: id, actor, handle };
      if (op === 'request') event.name = player(actor).name;
      const reply = await wire.call('/friendships', event);
      if (
        !exact(reply, 'requestId', 'state') ||
        reply.requestId !== id ||
        !(
          reply.state === 'removed' ||
          (op !== 'remove' && reply.state === 'accepted') ||
          (op === 'request' && reply.state === 'pending')
        )
      )
        throw failure(502);
      state = reply.state;
      status = 200;
    } catch (e) {
      status = e.status || 503;
      retry = e.retry || 0;
    } finally {
      sending.delete(id);
    }
    // A remove or a crossed invitation can supersede an in-flight response.
    if (stopped || one('SELECT delivery FROM peer_edges WHERE id=?', id)?.delivery !== op) return;
    if (state === 'removed' || (status === 404 && op === 'request')) close(id);
    else if (status === 200)
      run('UPDATE peer_edges SET delivery=NULL,state=? WHERE id=?', state, id);
    else if (status >= 400 && status < 500 && status !== 429) {
      run('UPDATE peer_edges SET delivery=NULL,attempts=-1 WHERE id=?', id);
      console.warn('Federation delivery stopped', op, status);
    } else {
      const ms = Math.min(3600000, 5000 * 2 ** Math.min(edge.attempts, 10));
      run(
        'UPDATE peer_edges SET due=?,attempts=attempts+1 WHERE id=?',
        Math.ceil(Date.now() + Math.max(ms * (1 + Math.random()), retry)),
        id,
      );
    }
    return status;
  }
  const notices=wire && noticeWorker(db,wire);
  function flush() {
    notices?.flush();
    trades.flush();
    for (const [id,entry] of profiles) if (entry.until <= Date.now()) profiles.delete(id);
    for (const { id } of db
      .prepare(
        'SELECT id FROM peer_edges WHERE delivery IS NOT NULL AND due<=? ORDER BY due LIMIT 8',
      )
      .all(Date.now()))
      deliver(id).catch(() => console.warn('Federation queue failed'));
  }
  const timer = wire && setInterval(flush, 5000).unref();

  async function search(input, local) {
    const q = String(input.query || '')
      .trim()
      .toLowerCase();
    const qualified = q.includes('@');
    if (qualified && !peerId.test(q) && !localId.test(q)) return ok({ matches: [] });
    const result = local({ ...input, query: q.split('@')[0] });
    if (result.status !== 200) return result;
    if (qualified)
      result.json.matches = result.json.matches.filter((p) => p.handle + '@mtgdeckhand' === q);
    const handle = qualified ? q : q + '@deckhand';
    if (peerId.test(handle)) {
      try {
        const p = await remotePlayer(handle);
        if (p) result.json.matches.push(p);
      } catch {
        result.json.unavailable = ['deckhand'];
      }
    }
    return result;
  }
  // Only public names and qualified IDs cross the boundary. Never send a
  // nickname, invitation ID or the viewer's relationship to a third party.
  function sharedConnections(id, owner) {
    const rows = db.prepare(`SELECT p.handle||'@mtgdeckhand' AS handle, a.username AS name
      FROM friendships f JOIN accounts a ON a.id=CASE WHEN f.sender=? THEN f.recipient ELSE f.sender END
      JOIN players p ON p.account=a.id
      WHERE f.accepted=1 AND (f.sender=? OR f.recipient=?) AND a.verified_at IS NOT NULL
      UNION ALL SELECT peer, name FROM peer_edges WHERE home=? AND state='accepted'`).all(id,id,id,owner);
    return { connections: rows.map(({handle,name}) => ({
      handle, name: nameOK(name) && !name.includes('@') ? name : handle.split('@')[0],
    })) };
  }

  function viewConnections(id, home, owner, result) {
    if (!exact(result, 'connections') || !Array.isArray(result.connections)) throw failure(502);
    const names = new Map();
    for (const p of result.connections) {
      if (!exact(p,'handle','name') || typeof p.handle !== 'string' ||
          (!localId.test(p.handle) && !peerId.test(p.handle)) || p.handle === owner ||
          names.has(p.handle) || !nameOK(p.name) || p.name.includes('@')) throw failure(502);
      names.set(p.handle,p.name);
    }

    // A peer cannot introduce an arbitrary local account. Verify its live
    // relationship with the owner and resolve its username from our database.
    const connections = db.prepare(`SELECT p.handle, coalesce(nullif(a.username,''),p.handle) AS name,
        CASE WHEN a.id=? THEN 'self' WHEN mine.accepted=1 THEN 'friend'
             WHEN mine.sender=? THEN 'outgoing' WHEN mine.recipient=? THEN 'incoming'
             ELSE 'available' END AS status
      FROM peer_edges e JOIN players p ON p.handle=substr(e.home,1,instr(e.home,'@')-1)
      JOIN accounts a ON a.id=p.account
      LEFT JOIN friendships mine ON (mine.sender=? AND mine.recipient=a.id)
        OR (mine.recipient=? AND mine.sender=a.id)
      WHERE e.peer=? AND e.state='accepted' AND a.verified_at IS NOT NULL
        AND e.home IN (SELECT value FROM json_each(?))`)
      .all(id,id,id,id,id,owner,JSON.stringify([...names.keys()]));
    const mine = new Map(db.prepare("SELECT peer,id,state,incoming FROM peer_edges WHERE home=? AND state!='removed'")
      .all(home).map(e => [e.peer,e]));
    for (const [handle,name] of names) {
      if (!peerId.test(handle)) continue;
      const e = mine.get(handle);
      const status = !e ? 'available' : e.state === 'accepted' ? 'friend' : e.incoming ? 'incoming' : 'outgoing';
      connections.push({handle, name:peerName(handle,name), remote:true, status,
        ...(status === 'incoming' && {requestId:e.id})});
    }
    return {connections:connections.sort((a,b)=>a.name.localeCompare(b.name) || a.handle.localeCompare(b.handle))};
  }

  const mutationLimit = (actor,op) => op==='post' ? limit('pg-post:'+actor,20) : limit('pg-action:'+actor,40);
  function addMutation(data,home,user,input) {
    const {op}=input;
    data.op=mutations.get(op);
    if(op==='react'){
      if(!['yes','no'].includes(input.like))throw failure(400);
      if(input.like==='no')data.op='unlike';
    }
    if(data.op==='post'){
      const me=player(home);
      Object.assign(data,{name:me.name===home.split('@')[0]?'Player':me.name,avatarId:validArt(me.avatar)?me.avatar?.toLowerCase()??null:null,postId:input.postId,
        replyTo:input.replyTo??null});
    }else data.commentId=input.comment;
    if(data.op==='post'||data.op==='edit')data.message=typeof input.message==='string'?input.message.trim():'';
    checkMutation(data, !!data.publicId);
    if(!mutationLimit(user.id,data.op))throw failure(429);
  }

  // Before public-comments-v1, a publication and its friend snapshot use
  // unrelated IDs. Never route a comment by display name or title alone.
  function samePublication(a,b) {
    const same=(x,y)=>JSON.stringify([...x].sort())===JSON.stringify([...y].sort());
    return a.n===b.n && a.f===b.f && a.ds===b.ds && a.cp===b.cp &&
      same([a.a,a.a2],[b.a,b.a2]) && same(a.c,b.c) && same(a.m,b.m) && same(a.s,b.s);
  }

  async function publicDiscussion(user,home,input) {
    const ref=input.deck.slice('public:'.length);
    if(!/^stef-[0-9a-f]{32}$/.test(ref))return fail(400);
    if(!limit('pg-public-thread:'+user.id,60))return fail(429);
    const unavailable=reason=>ok({comments:[],unsupported:true,reason});
    try{
      const features=await wire?.capabilities();
      if(!features)return fail(503);
      if(!supportsComments(features))return unavailable('unsupported');
      // Bind writes to the conversation and audience actually loaded by the UI.
      const revision=(...ids)=>createHash('sha256').update(JSON.stringify([home,ref,...ids])).digest('hex');
      if(features.includes('public-comments-v1')){
        const threadRevision=revision('public');
        if(input.op!=='comments' && input.threadRevision!==threadRevision)return fail(409);
        const data={actor:home,publicId:ref.slice(5)};
        const writing=mutations.has(input.op);
        if(writing)addMutation(data,home,user,input);
        if(Buffer.byteLength(JSON.stringify(data))>4096)return fail(400);
        const rows=peerComments(await wire.call(writing?'/public/comment':'/public/comments',data));
        return ok({threadRevision,publicThread:true,comments:input.threaded==='1'?threadComments(rows):rows});
      }

      // Re-resolve on every operation. No permanent mapping or local copy.
      if(!one("SELECT 1 FROM peer_edges WHERE home=? AND state='accepted'",home))
        return unavailable('friends-only');
      const {handle,payload}=await publicPeerDeck(wire.publicDecks,ref);
      const edge=handle && active(home,handle);
      if(edge?.state!=='accepted')return unavailable('friends-only');
      const pair={handle,requestId:edge.id};
      const list=await friendRequest(user,home,{...pair,op:'decks'});
      if(list.status!==200)return list;
      const candidates=list.json.decks.filter(d=>d.shareType==='public' && d.name===payload.n && d.format===payload.f);
      if(candidates.length!==1 || list.json.decks.length>=80)return unavailable('unmatched');
      const deck=candidates[0].id;
      const detail=await friendRequest(user,home,{...pair,op:'deck',deck});
      if(detail.status!==200)return detail;
      if(!samePublication(payload,detail.json.payload))return unavailable('unmatched');
      const threadRevision=revision('friend',edge.id,deck);
      if(input.op!=='comments' && input.threadRevision!==threadRevision)return fail(409);
      const response=await friendRequest(user,home,{...input,...pair,deck});
      if(response.status===200)response.json.threadRevision=threadRevision;
      return response;
    }catch(e){
      return fail([400,403,404,429].includes(e.status)?e.status:503);
    }
  }

  async function friendRequest(user,home,input) {
    const {handle,requestId,op,deck,binderId}=input;
    const edge=active(home,handle);
    if(!edge || edge.id!==requestId || edge.state!=='accepted')return fail(403);
    const connections=op==='connections',binder=op==='binders'||op==='binder';
    const writing=mutations.has(op),comments=writing||op==='comments';
    if(((comments||op==='deck') && !validDeckId(deck)) || (op==='binder' && !validDeckId(binderId)))return fail(400);
    if(!limit((connections?'pg-connections:':binder?'pg-binders:':'pg-peer-decks:')+user.id,connections?40:binder?30:100))
      return fail(429);
    const features=await wire.capabilities();
    if(!features)return fail(503);
    const authorized=()=>{
      const current=!stopped && active(home,handle);
      return current?.id===requestId && current.state==='accepted';
    };
    if(!authorized())return fail(403);
    if(!features.includes('friends-v1') || !features.includes(connections?'connections-v1':binder?'binders-v1':'decks-v1') ||
       (comments && !supportsComments(features))){
      if(['connections','decks','binders','comments'].includes(op))return ok({[op]:[],unsupported:true});
      return fail(404);
    }
    try{
      const data={actor:home,handle,requestId};
      if(op==='deck'||comments)data.deckId=deck;
      if(op==='binder')data.binderId=binderId;
      if(writing)addMutation(data,home,user,input);
      if(Buffer.byteLength(JSON.stringify(data))>4096)return fail(400);
      const result=await wire.call('/players/'+(writing?'comment':op),data);
      if(!authorized())return fail(403);
      if(connections)return ok(viewConnections(user.id,home,handle,result));
      if(binder)return ok(peerBinders(result,op==='binder'?binderId:undefined));
      if(comments){
        const rows=peerComments(result);
        run(`UPDATE playgroup_inbox SET seen=1 WHERE recipient=? AND peer=? AND deck=?
          AND id IN (SELECT sequence FROM peer_comment_inbox WHERE edge=?)`,user.id,handle,deck,requestId);
        return ok({comments:input.threaded==='1'?threadComments(rows):rows});
      }
      if(op==='decks')return ok(peerDecks(result));
      const view=peerDeck(result,peerName(handle,edge.name));
      if(supportsComments(features))view.payload.federatedComments=true;
      return ok(view);
    }catch(e){
      return fail([400,403,404,429].includes(e.status)?e.status:503);
    }
  }
  async function local(user, input, handleLocal) {
    if (input.federation !== 'friends-v1') return handleLocal(input);
    const { op, handle, requestId } = input;
    if (op === 'search') return search(input, handleLocal);
    const publication = typeof input.deck==='string' && input.deck.startsWith('public:stef-') &&
      (op==='comments' || mutations.has(op));
    const remote = typeof handle === 'string' && peerId.test(handle);
    if (
      !remote && !publication &&
      ![
        'list',
        'status',
        'alerts',
        'peer-wants-sharing',
        'connections',
        'request',
        'accept',
        'remove',
        'profile-art',
        'profile-avatar',
        'friend-nickname',
      ].includes(op)
    )
      return handleLocal(input);
    const me = one("SELECT handle||'@mtgdeckhand' AS home FROM players WHERE account=?", user.id);
    if (!me) return fail(403);
    const { home } = me;
    if(publication)return publicDiscussion(user,home,input);
    if(op==='peer-wants-sharing' || remote && ['peer-trade','wants'].includes(op)){
      if(!wire)return fail(503);
      try{
        return ok(op==='peer-wants-sharing'?trades.sharing(user,input.enabled):
          await trades.local(user,active(home,handle),input));
      }catch(err){
        return fail([400,403,404,409,413,422,429].includes(err.status)?err.status:503);
      }
    }

    if (remote) {
      const sharing=['decks','deck','connections','binders','binder','comments'].includes(op) || mutations.has(op);
      if (!sharing && !['request','accept','remove','profile','friend-nickname'].includes(op))return fail(403);
      if (!wire) return fail(503);
      if (sharing)return friendRequest(user,home,input);
      const edge = active(home, handle);
      if (op === 'request') {
        if (edge) return fail(409);
        if (!limit('pg-request:' + user.id, 50, 86400000)) return fail(429);
        const p = await remotePlayer(handle).catch(() => undefined);
        if (!p) return fail(p === null ? 404 : 503);
        if (!player(home) || active(home, handle)) return fail(409);
        const id = randomUUID();
        insert(id, home, handle, p.name, false, 'pending', 'request');
        await deliver(id);
        if (!active(home, handle)) return fail(404);
      } else {
        if (!edge || edge.id !== requestId) return fail(409);
        if (op === 'friend-nickname') {
          if (edge.state !== 'accepted') return fail(403);
          if (typeof input.nickname !== 'string' || input.nickname.length > 40) return fail(400);
          const value = input.nickname.replace(/\s+/g,' ').trim();
          if (value) run('INSERT OR REPLACE INTO peer_nicknames VALUES (?,?)',requestId,value);
          else run('DELETE FROM peer_nicknames WHERE edge=?',requestId);
          return ok({nickname:value || null});
        }
        if (op === 'profile') {
          if (edge.state !== 'accepted') return fail(403);
          if (!limit('pg-search:' + user.id, 40)) return fail(429);
          const p = await readProfile(edge);
          if (active(home,handle)?.id !== requestId) return fail(404);
          if (!p) return fail(503);
          return ok({profile:{...p,name:peerName(handle,p.name),requestId,nickname:nickname(requestId)}});
        }
        if (op === 'remove')
          run(
            "UPDATE peer_edges SET state='removed',name=NULL,delivery='remove',due=0,attempts=0 WHERE id=?",
            requestId,
          );
        else if (op === 'accept' && edge.incoming && edge.state === 'pending')
          run("UPDATE peer_edges SET delivery='accept',due=0,attempts=0 WHERE id=?", requestId);
        else return fail(403);
        await deliver(requestId);
      }
      if (!player(home)) return fail(403);
      const latest = active(home, handle);
      if (op === 'accept' && (!latest || latest.id !== requestId)) return fail(409);
      if (latest?.attempts === -1) return fail(409);
    }
    if (wire && (op === 'list' || (op === 'status' && input.presence === '1'))) {
      await refreshProfiles(home);
      if (stopped || !one('SELECT 1 FROM players WHERE account=?',user.id)) return fail(403);
    }
    const caps=wire && (op==='list' || remote) && one("SELECT 1 FROM peer_edges WHERE home=? AND state='accepted'",home)
      ? await wire.capabilities() : null;
    if(stopped)return fail(503);
    const result = handleLocal(remote ? { op: 'list' } : input);
    const body = result.json;
    if (!wire || result.status !== 200) return result;
    if (op === 'connections') {
      // handleLocal verified that this is the viewer or an accepted local friend.
      // Only the viewer's own incoming request can be acted on from this list.
      const peers = db.prepare(`SELECT e.peer AS handle, e.name,
          CASE WHEN mine.state='accepted' THEN 'friend'
               WHEN mine.incoming=1 THEN 'incoming' WHEN mine.incoming=0 THEN 'outgoing'
               ELSE 'available' END AS status,
          CASE WHEN mine.incoming=1 AND mine.state='pending' THEN mine.id END AS requestId
        FROM peer_edges e LEFT JOIN peer_edges mine
          ON mine.home=? AND mine.peer=e.peer AND mine.state!='removed'
        WHERE e.home=? AND e.state='accepted'`).all(home, handle+'@mtgdeckhand');
      for (const p of peers) body.connections.push({
        handle:p.handle, name:peerName(p.handle,p.name), remote:true, status:p.status,
        ...(p.requestId && {requestId:p.requestId}),
      });
      if (peers.length) body.connections.sort((a,b) => a.name.localeCompare(b.name) || a.handle.localeCompare(b.handle));
      return result;
    }
    if (!body.me && op!=='alerts') return result;
    if(body.me)body.me.sharePeerWants=trades.shared(user.id);
    if (body.friends?.length) {
      const counts = db.prepare(`SELECT home, count(*) AS n FROM peer_edges
        WHERE state='accepted' AND home IN (SELECT value FROM json_each(?)) GROUP BY home`)
        .all(JSON.stringify(body.friends.map(p => p.handle+'@mtgdeckhand')));
      const byHome = new Map(counts.map(row => [row.home,row.n]));
      for (const p of body.friends) p.friendCount += byHome.get(p.handle+'@mtgdeckhand') || 0;
    }

    const edges = db
      .prepare("SELECT e.*,n.nickname FROM peer_edges e LEFT JOIN peer_nicknames n ON e.id=n.edge WHERE e.home=? AND e.state!='removed' ORDER BY e.id")
      .all(home);
    const features=caps?.includes('friends-v1') ? caps : [];
    body.remoteRevision = createHash('sha256')
      .update(JSON.stringify(edges.map((e) => [e.id, e.state, e.delivery, e.name, e.nickname, profiles.get(e.id)?.profile?.avatarId])))
      .digest('base64url');
    if(body.trades)for(const e of edges)if(e.state==='accepted')body.trades.push(...trades.summaries(e));
    if(op==='alerts' || op==='status')body.tradeAlerts=trades.alerts(user.id);
    if(!body.me)return result;
    for (const e of edges) {
      const key = e.state === 'accepted' ? 'friends' : e.incoming ? 'incoming' : 'outgoing';
      if (key === 'incoming') body.pending++;
      if (key === 'friends' && body.me.friendCount != null) body.me.friendCount++;
      const profile = key === 'friends' && profiles.get(e.id)?.profile;
      if (body.presence && key === 'friends') {
        body.presence[e.peer] = profile?.seen || 0;
        if (profile?.activityLabel) body.activities[e.peer] = profile.activityLabel;
      }
      body[key]?.push({ handle:e.peer, ...profile, name:peerName(e.peer,profile?.name || e.name), nickname:e.nickname,
        requestId:e.id, remote:true, decks:[],
        canTrade:features.includes('trades-v1') || body.trades?.some(t=>t.handle===e.peer),
        canViewWants:features.includes('wants-v1') });
      if (e.attempts === -1 || e.delivery) body.unavailable = ['deckhand'];
    }
    return result;
  }
  return {
    receive,
    local,
    publicDecks: wire?.publicDecks,
    flush,
    stop() {
      stopped = true;
      notices?.stop();
      trades.stop();
      clearInterval(timer);
    },
  };
}
