import { randomBytes } from 'node:crypto';
import { groupTrade, stock } from './group-trade.mjs';
import playing from '../../shared/playing.cjs';
import { project } from './library.mjs';
import records from '../../shared/sync-records.cjs';

// Roots are newest first. Replies are chronological within their own branch.
// A true entry keeps the vertical guide going to a later sibling.
function threadComments(comments) {
  const children = new Map(comments.map(c => [c.id, []]));
  const roots = [];
  for (const comment of comments) {
    (children.get(comment.replyTo) || roots).push(comment);
  }
  const ordered = [];
  function visit(comment, branches) {
    const replies = children.get(comment.id).reverse();
    ordered.push({ ...comment, branches, hasReplies: replies.length > 0 });
    replies.forEach((reply, i) => visit(reply, [...branches, i < replies.length - 1]));
  }
  roots.forEach(root => visit(root, []));
  return ordered;
}

const printingId = value => String(value).match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i)?.[0];
const visible = (deck) => ['friends', 'public'].includes(deck?.shareType);
const name = (card) =>
  typeof card?.name === 'string' && card.name.trim() ? card.name.slice(0, 250) : null;
const names = (cards) => (Array.isArray(cards) ? cards.map(name).filter(Boolean) : []);
const title = (deck) => String(deck.name || 'Untitled deck').slice(0, 99);
function snapshot(deck, by) {
  // Share the same limited projection as a deck link. Never expose the sync record.
  return {
    n: title(deck),
    journal: records.sharedDeckChanges(deck.changelog),
    by,
    f: String(deck.format || 'commander'),
    a: name(deck.admiral),
    a2: name(deck.partner),
    c: names(deck.cards),
    m: names(deck.maybeboard),
    s: names(deck.sideboard),
    cp: typeof deck.companion === 'string' ? deck.companion : name(deck.companion),
    ds: String(deck.description || ''),
    p: '',
    cover: String(deck.coverArt?.name || deck.cover || ''),
    bracket: Number.isInteger(deck.bracket) ? deck.bracket : undefined,
    houseRules: records.normalizeDeckHouseRules(deck.houseRules),
  };
}

// The index holds only publication order and opaque IDs. A deck keeps its place
// through edits. Unpublishing revokes the ID, even if it is published again.
function publicDeckIndex(db) {
  const isPublic = (row) => `${row}.record_key GLOB 'deck:*' AND
    CASE WHEN json_valid(${row}.value) THEN json_extract(${row}.value,'$.shareType') IS 'public' ELSE 0 END`;
  db.exec(`
    CREATE TABLE IF NOT EXISTS public_decks (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL,
      code_hash TEXT NOT NULL, record_key TEXT NOT NULL,
      UNIQUE(code_hash,record_key),
      FOREIGN KEY(code_hash,record_key) REFERENCES sync_records(code_hash,record_key) ON DELETE CASCADE
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS publish_deck AFTER INSERT ON sync_records
      WHEN ${isPublic('NEW')}
      BEGIN
        INSERT INTO public_decks(id,code_hash,record_key)
          VALUES(lower(hex(randomblob(16))),NEW.code_hash,NEW.record_key);
      END;
    CREATE TRIGGER IF NOT EXISTS change_deck_visibility AFTER UPDATE OF value ON sync_records
      WHEN NEW.record_key GLOB 'deck:*' AND (${isPublic('NEW')}) <> (${isPublic('OLD')})
      BEGIN
        DELETE FROM public_decks WHERE code_hash=NEW.code_hash AND record_key=NEW.record_key;
        INSERT INTO public_decks(id,code_hash,record_key)
          SELECT lower(hex(randomblob(16))),NEW.code_hash,NEW.record_key WHERE ${isPublic('NEW')};
      END;
    INSERT INTO public_decks(id,code_hash,record_key)
      SELECT lower(hex(randomblob(16))),s.code_hash,s.record_key FROM sync_records s
      WHERE ${isPublic('s')} AND NOT EXISTS
        (SELECT 1 FROM public_decks d WHERE d.code_hash=s.code_hash AND d.record_key=s.record_key)
      ORDER BY coalesce(nullif(json_extract(s.value,'$.createdAt'),0),s.changed_at),s.rowid;
  `);
  const source = `SELECT d.seq,d.id,s.value,coalesce(nullif(a.username,''),p.handle) AS author
    FROM public_decks d JOIN sync_records s USING(code_hash,record_key)
    JOIN accounts a ON a.sync_space=d.code_hash JOIN players p ON p.account=a.id
    WHERE a.verified_at IS NOT NULL AND ${isPublic('s')}`;
  const page = db.prepare(source + ' AND d.seq < ? ORDER BY d.seq DESC LIMIT 13');
  const detail = db.prepare(source + ' AND d.id=?');
  return {
    list(before) {
      const rows = page.all(before);
      const decks = rows.slice(0, 12).map(({ id, author, value }) => {
        const deck = JSON.parse(value);
        const cards = Array.isArray(deck.cards) ? deck.cards : [];
        const first = (deck.cover && cards.find((card) => card?.name === deck.cover)) || cards[0];
        const sources = deck.admiral ? [deck.admiral, deck.partner] : cards;
        const identity = new Set(
          sources.flatMap((card) => card?.color_identity || card?.colors || []),
        );
        const colors = [...'WUBRG'].filter((c) => identity.has(c)).join('');
        const coverId = [
          deck.coverArt?.image,
          deck.coverArt?.key,
          deck.cover && first?.name === deck.cover && first?.id,
          deck.admiral?.id,
          deck.admiral?.image_uris?.normal,
          deck.admiral?.img,
          first?.id,
          first?.img,
          first?.image_uris?.normal,
        ]
          .map(printingId)
          .find(Boolean);
        return {
          id,
          author,
          coverId,
          colors,
          name: title(deck),
          format: String(deck.format || 'commander').slice(0, 40),
          bracket: Number.isInteger(deck.bracket) ? deck.bracket : undefined,
        };
      });
      return { decks, next: rows.length > 12 ? String(rows[11].seq) : null };
    },
    get(id) {
      const row = detail.get(id);
      return row && snapshot(JSON.parse(row.value), row.author);
    },
  };
}

export function createPlaygroup(db, sync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS friend_trades (
      first TEXT REFERENCES accounts(id) ON DELETE CASCADE,
      second TEXT REFERENCES accounts(id) ON DELETE CASCADE,
      data TEXT NOT NULL, PRIMARY KEY(first,second)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS social_events (
      recipient TEXT REFERENCES accounts(id) ON DELETE CASCADE, kind TEXT,
      stamp INTEGER NOT NULL, PRIMARY KEY(recipient,kind)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS players (
      account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      handle TEXT NOT NULL UNIQUE, seen INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    INSERT OR IGNORE INTO players(account,handle)
      SELECT id,'mage-' || lower(hex(randomblob(6))) FROM accounts WHERE verified_at IS NOT NULL AND id NOT IN (SELECT account FROM players);
    CREATE TRIGGER IF NOT EXISTS player_on_signup AFTER INSERT ON accounts
      WHEN NEW.verified_at IS NOT NULL
      BEGIN INSERT OR IGNORE INTO players(account,handle) VALUES(NEW.id,'mage-' || lower(hex(randomblob(6)))); END;
    CREATE TRIGGER IF NOT EXISTS player_on_verify AFTER UPDATE OF verified_at ON accounts
      WHEN NEW.verified_at IS NOT NULL AND OLD.verified_at IS NULL
      BEGIN INSERT OR IGNORE INTO players(account,handle) VALUES(NEW.id,'mage-' || lower(hex(randomblob(6)))); END;
    CREATE TABLE IF NOT EXISTS friendships (
      sender TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      recipient TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      accepted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(sender,recipient), CHECK(sender<>recipient)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS friend_inbox ON friendships(recipient);
    CREATE TABLE IF NOT EXISTS deck_comments (
      id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      deck TEXT NOT NULL, author TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      message TEXT NOT NULL, posted INTEGER NOT NULL, unread INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS deck_discussion ON deck_comments(owner,deck,id);
    CREATE INDEX IF NOT EXISTS comment_inbox ON deck_comments(owner,unread);
    CREATE TRIGGER IF NOT EXISTS clear_deck_comments AFTER UPDATE OF value ON sync_records
      WHEN NEW.value IS NULL AND NEW.record_key GLOB 'deck:*'
      BEGIN DELETE FROM deck_comments WHERE owner=(SELECT id FROM accounts WHERE sync_space=NEW.code_hash)
        AND deck=NEW.record_key; END;
  `);
  if (!db.prepare('PRAGMA table_info(deck_comments)').all().some(col => col.name === 'reply_to')) {
    db.exec('ALTER TABLE deck_comments ADD COLUMN reply_to INTEGER REFERENCES deck_comments(id) ON DELETE SET NULL');
  }
  if (!db.prepare('PRAGMA table_info(deck_comments)').all().some(col => col.name === 'edited')) {
    db.exec('ALTER TABLE deck_comments ADD COLUMN edited INTEGER');
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS comment_likes (
      comment INTEGER REFERENCES deck_comments(id) ON DELETE CASCADE,
      player TEXT REFERENCES accounts(id) ON DELETE CASCADE,
      PRIMARY KEY(comment,player)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS comment_alerts (
      recipient TEXT REFERENCES accounts(id) ON DELETE CASCADE,
      comment INTEGER REFERENCES deck_comments(id) ON DELETE CASCADE,
      PRIMARY KEY(recipient,comment)
    ) STRICT;
  `);
  const query = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const player = `SELECT a.id,a.username,a.created_at AS joined,a.sync_space,p.handle,p.seen FROM accounts a
    JOIN players p ON p.account=a.id WHERE a.verified_at IS NOT NULL`;
  const label = (p) => p.username || p.handle;
  const person = (p) => ({ handle: p.handle, name: label(p) });
  const relation = (id, other) =>
    query(
      'SELECT * FROM friendships WHERE (sender=? AND recipient=?) OR (sender=? AND recipient=?)',
      id,
      other,
      other,
      id,
    )[0];
  const fail = (status, error) => ({ status, json: { error } });
  const ok = (json) => ({ status: 200, json });
  const read = (owner, key) => {
    const row = db
      .prepare('SELECT value FROM sync_records WHERE code_hash=? AND record_key=?')
      .get(owner.sync_space, key);
    return row?.value ? JSON.parse(row.value) : null;
  };
  // Only explicitly shared decks contribute to activity, including last edit.
  function library(p) {
    return query(
      `SELECT record_key AS id,json_extract(value,'$.name') AS name,
      json_extract(value,'$.format') AS format, json_extract(value,'$.updatedAt') AS edited,
      json_extract(value,'$.shareType') AS sharing, json_extract(value,'$.bracket') AS bracket,
      coalesce(json_extract(value,'$.admiral.id'), json_extract(value,'$.admiral.image_uris.art_crop'),
        json_extract(value,'$.admiral.image_uris.normal'), json_extract(value,'$.admiral.img'),
        json_extract(value,'$.partner.id')) AS commander,
      coalesce(json_extract(value,'$.coverArt.image'), json_extract(value,'$.coverArt.key'),
        json_extract(value,'$.admiral.id'), json_extract(value,'$.admiral.image_uris.normal'),
        json_extract(value,'$.admiral.img'), json_extract(value,'$.cards[0].img'),
        json_extract(value,'$.cards[0].id'), json_extract(value,'$.cards[0].image_uris.normal')) AS art
      FROM sync_records WHERE code_hash=? AND record_key GLOB 'deck:*' AND value IS NOT NULL
      AND json_extract(value,'$.shareType') IN ('friends','public')`,
      p.sync_space,
    )
      .map((d) => ({
        id: d.id,
        name: title(d),
        format: String(d.format || 'commander'),
        edited: Number(d.edited) || 0,
        shareType: d.sharing,
        bracket: Number.isInteger(d.bracket) ? d.bracket : undefined,
        commanderId: printingId(d.commander),
        coverId: printingId(d.art) || printingId(d.commander),
      }))
      .sort((a, b) => b.edited - a.edited);
  }
  function touch(id) {
    if (!db.prepare('SELECT 1 FROM players WHERE account=?').get(id))
      run(
        'INSERT INTO players(account,handle) VALUES (?,?)',
        id,
        'mage-' + randomBytes(6).toString('hex'),
      );
    const now = Date.now();
    run('UPDATE players SET seen=? WHERE account=? AND seen<?', now, id, now - 30000);
  }
  // Cache only normalized spare names, never the friends' full inventory.
  const spareCache = new Map();
  function spareNames(space) {
    const rev = sync.probe(space);
    const cached = spareCache.get(space);
    if (cached?.rev === rev) return cached.names;
    const names = new Set([...stock(sync.library(space,-1).rows).values()].map(c=>playing.playingNameKey(c.name)));
    if (spareCache.size >= 64) spareCache.delete(spareCache.keys().next().value);
    spareCache.set(space,{rev,names});
    return names;
  }
  function handle(user, body, accounts, push = () => {}, printing = null) {
    function notify(recipient, kind, comment) {
      if (recipient === user.id) return;
      if (comment) run('INSERT OR IGNORE INTO comment_alerts VALUES(?,?)',recipient,comment);
      run(`INSERT INTO social_events VALUES(?,?,?) ON CONFLICT(recipient,kind)
        DO UPDATE SET stamp=max(stamp+1,excluded.stamp)`,recipient,kind,Date.now());
      push(recipient,kind);
    }
    const { id } = user;
    if (body.op !== 'alerts') touch(id);
    const events = () => Object.fromEntries(query('SELECT kind, stamp FROM social_events WHERE recipient=?',id).map(e=>[e.kind,e.stamp]));
    if (body.op === 'alerts') return ok({events:events()});
    const me = query(player + ' AND a.id=?', id)[0];
    const op = body.op;
    if (op === 'search') {
      if (!accounts.limit('pg-search:' + id, 40, 60000, Date.now())) return fail(429, 'limit');
      const q = String(body.query || '').trim();
      if (!q || q.length > 50) return fail(400, 'query');
      return ok({
        matches: query(
          player +
            ' AND a.id<>? AND (p.handle=? OR a.username=? COLLATE NOCASE) ORDER BY p.handle=? DESC LIMIT 10',
          id,
          q.toLowerCase(),
          q,
          q.toLowerCase(),
        ).map(person),
      });
    }
    const other =
      typeof body.handle === 'string' ? query(player + ' AND p.handle=?', body.handle)[0] : null;
    const edge = other && relation(id, other.id);
    if (op === 'trade-matches') {
      if (!accounts.limit('pg-matches:'+id,30,60000,Date.now())) return fail(429,'limit');
      const wants = project(sync.library(me.sync_space,-1).rows).cards.filter(c=>c.shelf==='wants');
      if (!wants.length) return ok({available:[]});
      const friends = query(player + ` AND a.id IN (SELECT CASE WHEN sender=? THEN recipient ELSE sender END
        FROM friendships WHERE accepted=1 AND (sender=? OR recipient=?))`, id,id,id)
        .map(p=>({friend:person(p), names:spareNames(p.sync_space)}));
      const available = wants.map(({name})=>({name, friends:friends
        .filter(f=>f.names.has(playing.playingNameKey(name))).map(f=>f.friend)}));
      return ok({available:available.filter(item=>item.friends.length)});
    }
    if (op === 'wants' || op === 'trade') {
      if (!edge?.accepted) return fail(403,'friend');
      if (op === 'wants') {
        if (!accounts.limit('pg-wants:'+id,30,60000,Date.now())) return fail(429,'limit');
        const cards = project(sync.library(other.sync_space,-1).rows).cards;
        const spare = spareNames(me.sync_space);
        return ok({wants:cards.filter(c=>c.shelf==='wants').map(({name,qty,printing,foil})=>({
          name,qty,printing,foil,available:spare.has(playing.playingNameKey(name)),
        }))});
      }
      if (!accounts.limit('pg-trade:'+id,120,60000,Date.now()) ||
          (body.action==='request' && !accounts.limit('pg-invite:'+id,15,60000,Date.now()))) return fail(429,'limit');
      try { return ok(groupTrade(db,sync,me,other,body,notify,printing)); }
      catch (e) { if(e.status) return fail(e.status,e.message); throw e; }
    }
    if (['request', 'accept', 'remove'].includes(op)) {
      if (!other || other.id === id) return fail(404, 'player');
      if (op === 'request' && !edge) {
        if (!accounts.limit('pg-request:' + id, 50, 86400000, Date.now()))
          return fail(429, 'limit');
        run('INSERT INTO friendships(sender,recipient) VALUES (?,?)', id, other.id);
        notify(other.id,'friends');
      }
      if (op === 'accept') {
        if (edge?.recipient !== id) return fail(403, 'request');
        run('UPDATE friendships SET accepted=1 WHERE sender=? AND recipient=?', other.id, id);
      }
      if (op === 'remove' && edge) {
        run('DELETE FROM friend_trades WHERE first=? AND second=?', ...[id,other.id].sort());
        run('DELETE FROM friendships WHERE sender=? AND recipient=?', edge.sender, edge.recipient);
      }
    } else if (['deck', 'comments', 'comment', 'react', 'delete-comment', 'edit-comment'].includes(op)) {
      const owner = body.handle ? other : me;
      const key = body.deck;
      if (
        !owner ||
        (owner.id !== id && !edge?.accepted) ||
        typeof key !== 'string' ||
        !key.startsWith('deck:')
      )
        return fail(404, 'deck');
      const deck = read(owner, key);
      if (!visible(deck)) return fail(404, 'deck');
      if (op === 'deck') return ok({ payload: snapshot(deck, label(owner)) });
      if (op === 'edit-comment') {
        const comment = Number(body.comment), posted = Number(body.posted);
        const text = typeof body.message === 'string' ? body.message.trim() : '';
        if (!Number.isSafeInteger(comment) || !Number.isSafeInteger(posted) || !text || text.length > 1000)
          return fail(400, 'comment');
        if (!accounts.limit('pg-edit:'+id,40,60000,Date.now())) return fail(429,'limit');
        const result = run(`UPDATE deck_comments SET message=?, edited=?
          WHERE owner=? AND deck=? AND id=? AND posted=? AND author=?`,
          text, Date.now(), owner.id, key, comment, posted, id);
        if (!result.changes) return fail(404, 'comment');
      }
      if (op === 'delete-comment') {
        // Keep replies, dropping their quote via the reply_to foreign key.
        const comment = Number(body.comment), posted = Number(body.posted);
        if (!Number.isSafeInteger(comment) || !Number.isSafeInteger(posted)) return fail(400,'comment');
        const removed = run(`DELETE FROM deck_comments WHERE owner=? AND deck=? AND id=? AND posted=?
          AND (author=? OR owner=?)`, owner.id, key, comment, posted, id, id);
        if (!removed.changes) return fail(404,'comment');
      }
      if (op === 'react') {
        if (!accounts.limit('pg-react:'+id,40,60000,Date.now())) return fail(429,'limit');
        const c = db.prepare('SELECT id,author FROM deck_comments WHERE owner=? AND deck=? AND id=?').get(owner.id,key,Number(body.comment));
        if (!c || c.author===id) return fail(400,'comment');
        if (body.like === 'yes') {
          if (run('INSERT OR IGNORE INTO comment_likes VALUES(?,?)',c.id,id).changes)
            notify(c.author,'comments',c.id);
        } else run('DELETE FROM comment_likes WHERE comment=? AND player=?',c.id,id);
      }
      if (op === 'comment') {
        const text = typeof body.message === 'string' ? body.message.trim() : '';
        if (!text || text.length > 1000) return fail(400, 'message');
        if (!accounts.limit('pg-post:' + id, 20, 60000, Date.now())) return fail(429, 'limit');
        const parent = body.replyTo == null ? null : Number(body.replyTo);
        if (parent !== null && (!Number.isSafeInteger(parent) ||
          !db.prepare('SELECT 1 FROM deck_comments WHERE id=? AND owner=? AND deck=?').get(parent, owner.id, key)))
          return fail(400, 'reply');
        const posted = run(
          'INSERT INTO deck_comments(owner,deck,author,message,posted,unread,reply_to) VALUES (?,?,?,?,?,?,?)',
          owner.id,
          key,
          id,
          text,
          Date.now(),
          Number(id !== owner.id),
          parent,
        );
        if (id!==owner.id) notify(owner.id,'comments');
        if (parent) {
          const author=db.prepare('SELECT author FROM deck_comments WHERE id=?').get(parent).author;
          if (author!==owner.id) notify(author,'comments',posted.lastInsertRowid);
        }
      }
      if (owner.id === id)
        run('UPDATE deck_comments SET unread=0 WHERE owner=? AND deck=?', id, key);
      run('DELETE FROM comment_alerts WHERE recipient=? AND comment IN (SELECT id FROM deck_comments WHERE owner=? AND deck=?)',id,owner.id,key);
      const comments = query(
        `SELECT c.id,coalesce(nullif(a.username,''),p.handle) AS name,a.google_picture AS avatar,c.message,c.posted,c.edited,c.author=? AS mine,
          (SELECT count(*) FROM comment_likes WHERE comment=c.id) AS likes,
          EXISTS(SELECT 1 FROM comment_likes WHERE comment=c.id AND player=?) AS liked,
          r.id AS replyTo, coalesce(nullif(ra.username,''),rp.handle) AS replyName, substr(r.message,1,160) AS replyMessage
        FROM deck_comments c JOIN players p ON p.account=c.author JOIN accounts a ON a.id=c.author
        LEFT JOIN deck_comments r ON r.id=c.reply_to AND r.owner=c.owner AND r.deck=c.deck
        LEFT JOIN players rp ON rp.account=r.author LEFT JOIN accounts ra ON ra.id=r.author
        WHERE c.owner=? AND c.deck=? ORDER BY c.id DESC LIMIT 100`,
        id, id, owner.id, key,
      ).map(c => ({...c, mine: Boolean(c.mine), canDelete: Boolean(c.mine) || owner.id === id, liked: Boolean(c.liked)}));
      return ok({ comments: body.threaded === '1' ? threadComments(comments) : comments });
    } else if (!['list', 'status'].includes(op)) return fail(400, 'op');
    const pending = query(
      'SELECT count(*) AS n FROM friendships WHERE recipient=? AND accepted=0',
      id,
    )[0].n;
    const notices = query(
      `SELECT deck,count(*) AS count,json_extract(value,'$.name') AS name FROM deck_comments
      JOIN sync_records ON code_hash=? AND record_key=deck WHERE owner=? AND unread=1
      AND json_extract(value,'$.shareType') IN ('friends','public') GROUP BY deck`,
      user.sync_space,
      id,
    ).map((row) => ({ ...row, name: title(row) }));
    for (const n of query(`SELECT c.deck,p.handle, count(*) AS count,json_extract(s.value,'$.name') AS name
      FROM comment_alerts x JOIN deck_comments c ON c.id=x.comment JOIN accounts a ON a.id=c.owner
      JOIN players p ON p.account=a.id JOIN sync_records s ON s.code_hash=a.sync_space AND s.record_key=c.deck
      WHERE x.recipient=? AND json_extract(s.value,'$.shareType') IN ('friends','public')
      AND (c.owner=? OR EXISTS(SELECT 1 FROM friendships f WHERE f.accepted=1 AND
        ((f.sender=c.owner AND f.recipient=?) OR (f.recipient=c.owner AND f.sender=?))))
      GROUP BY c.owner,c.deck`,id,id,id,id)) {
      const handle=n.handle===me.handle?'':n.handle;
      const prev=notices.find(note=>note.deck===n.deck && !handle);
      if(prev) prev.count+=n.count;
      else notices.push({...n,handle,name:title(n)});
    }
    const trades=query(`SELECT p.handle,coalesce(nullif(a.username,''),p.handle) AS name,json_extract(data,'$.id') AS id,json_extract(data,'$.state') AS state,
        (CASE WHEN first=? THEN 0 ELSE 1 END) != json_extract(data,'$.sender') AS incoming
      FROM friend_trades JOIN players p ON p.account=CASE WHEN first=? THEN second ELSE first END JOIN accounts a ON a.id=p.account
      WHERE (first=? OR second=?) AND json_extract(data,'$.state') IN ('pending','active')`,id,id,id,id)
      .map(t=>({...t,incoming:Boolean(t.incoming)}));
    const status = { me: person(me), pending, notices, trades, events:events() };
    if (op === 'status') {
      // Refresh presence with the foreground heartbeat, without loading every deck.
      if (body.presence === '1') status.presence = Object.fromEntries(query(
        `SELECT p.handle,p.seen FROM friendships f
         JOIN players p ON p.account=CASE WHEN f.sender=? THEN f.recipient ELSE f.sender END
         WHERE f.accepted=1 AND (f.sender=? OR f.recipient=?)`,id,id,id
      ).map(p=>[p.handle,p.seen]));
      return ok(status);
    }
    const friends = [],
      incoming = [],
      outgoing = [];
    for (const row of query('SELECT * FROM friendships WHERE sender=? OR recipient=?', id, id)) {
      const p = query(player + ' AND a.id=?', row.sender === id ? row.recipient : row.sender)[0];
      if (!p) continue;
      if (row.accepted) friends.push({ ...person(p), joined:p.joined, seen: p.seen, decks: library(p) });
      else (row.recipient === id ? incoming : outgoing).push(person(p));
    }
    return ok({ ...status, friends, incoming, outgoing });
  }
  return { handle, touch, publicDecks:publicDeckIndex(db) };
}
