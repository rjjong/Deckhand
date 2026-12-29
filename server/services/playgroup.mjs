import { discussionSchema, discussionTables, firstLike, peerAlerts, queueNotice, validMessage } from './federated-comments.mjs';
import { screens, activityCode } from './presence.mjs';
import { randomBytes } from 'node:crypto';
import { groupTrade, stock, tradeSummary } from './group-trade.mjs';
import playing from '../../shared/playing.cjs';
import { project } from './library.mjs';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import combos from '../../shared/deck-combos.cjs';
import brackets from '../../shared/commander-bracket.cjs';
import records from '../../shared/sync-records.cjs';

// Roots are newest first. Replies are chronological within their own branch.
// A true entry keeps the vertical guide going to a later sibling.
export function threadComments(comments) {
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

export const printingId = value => String(value).match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i)?.[0];
const visible = (deck) => ['friends', 'public'].includes(deck?.shareType);
const name = (card) =>
  typeof card?.name === 'string' && card.name.trim() ? card.name.slice(0, 250) : null;
const names = (cards) => (Array.isArray(cards) ? cards.map(name).filter(Boolean) : []);
const title = (deck) => String(deck.name || 'Untitled deck').slice(0, 99);
export function sharedDeckColors(sources) {
  const identity = new Set(sources.flatMap(card => card?.color_identity || card?.colors || []));
  return [...'WUBRG'].filter(color => identity.has(color)).join('');
}
const findCombos = combos.createComboIndex(JSON.parse(gunzipSync(
  readFileSync(new URL('../../assets/combos/deck-combos.json.gz',import.meta.url)))));
// Tiles can show an estimate without sending the deck's cards or fetching each deck.
export function tileBracket(deck) {
  if (String(deck.format || 'commander').toLowerCase() !== 'commander') return undefined;
  if (Number.isInteger(deck.bracket) && deck.bracket >= 1 && deck.bracket <= 5) return deck.bracket;
  const cards = Array.isArray(deck.cards) ? deck.cards : [];
  return brackets.bracketFromCards([deck.admiral, deck.partner, ...cards], card => ({
    tags: [],
    text: typeof card.oracle_text === 'string' ? card.oracle_text :
      Array.isArray(card.card_faces) ? card.card_faces.map(face => face?.oracle_text || '').join('\n') : '',
  }), findCombos(cards,[deck.admiral,deck.partner],true,true)).estimate;
}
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
  const source = `SELECT d.seq,d.id,s.value,s.changed_at,a.id AS owner,p.handle,d.record_key,
    (SELECT count(*) FROM deck_likes l WHERE l.owner=a.id AND l.deck=d.record_key) AS likes,coalesce(nullif(a.username,''),p.handle) AS author
    FROM public_decks d JOIN sync_records s USING(code_hash,record_key)
    JOIN accounts a ON a.sync_space=d.code_hash JOIN players p ON p.account=a.id
    WHERE a.verified_at IS NOT NULL AND ${isPublic('s')}`;
  // Filter the same public fields the deck viewer can see, before applying the page limit.
  const normalize = text => String(text || '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
  db.function('deck_search_text', { deterministic: true }, normalize);
  function identity(deck) {
    return sharedDeckColors(deck.admiral ? [deck.admiral, deck.partner] : Array.isArray(deck.cards) ? deck.cards : []);
  }
  db.function('deck_identity', { deterministic: true }, value => identity(JSON.parse(value)));
  // Match the shared deck's mainboard and command zone, independent of legality and house rules.
  db.function('deck_completion', { deterministic: true }, value => {
    const deck = JSON.parse(value);
    const format = String(deck.format || 'commander').toLowerCase();
    const count = names(deck.cards).length;
    if (['commander','duel','predh','paupercommander'].includes(format)) {
      const leaders = names([deck.admiral, deck.partner]).length;
      return leaders && count + leaders === 100 ? 'complete' : 'incomplete';
    }
    return count >= (format === 'limited' ? 40 : 60) ? 'complete' : 'incomplete';
  });
  db.function('deck_creation_time', { deterministic: true }, value => {
    const time = Number(value) || (typeof value === 'string' ? Date.parse(value) : 0);
    return Number.isSafeInteger(time) && time > 0 ? time : null;
  });
  const matches = `(? = '' OR lower(coalesce(nullif(json_extract(value,'$.format'),''),'commander')) = ?)
    AND (? = 0 OR coalesce(deck_creation_time(json_extract(value,'$.createdAt')),changed_at) >= ?)
    AND (? = '' OR CASE WHEN ? >= 0 THEN length(deck_identity(value)) = ? ELSE deck_identity(value) = ? END)
    AND (? = 'all' OR deck_completion(value) = ?)
    AND (? = '' OR instr(deck_search_text(
    coalesce(nullif(json_extract(value,'$.name'),''),'Untitled deck') || char(10) ||
    coalesce(json_extract(value,'$.admiral.name'),'') || char(10) ||
    coalesce(json_extract(value,'$.partner.name'),'') || char(10) || author
  ), ?) > 0)`;
  const page = db.prepare(`SELECT * FROM (${source})
    WHERE seq < ? AND ${matches} ORDER BY seq DESC LIMIT 13`);
  const popular = db.prepare(`SELECT * FROM (${source})
    WHERE (likes,seq) < (?,?) AND ${matches} ORDER BY likes DESC,seq DESC LIMIT 13`);
  const detail = db.prepare(source + ' AND d.id=?');
  const publishedBy = db.prepare(source + ' AND p.handle=? ORDER BY d.seq DESC');
  return {
    resolve(id) {
      return detail.get(id);
    },
    byCreator(handle) {
      return publishedBy.all(handle).map((row) => ({
        ...tile(row),
        edited: Number(row.changed_at) || 0,
        shareType: 'public',
      }));
    },
    list(
      before,
      beforeLikes = null,
      search = '',
      { format = '', color = '', since = 0, completion = 'all' } = {},
    ) {
      const q = normalize(search);
      const count = /^[1-5]$/.test(color) ? Number(color) : -1;
      const colors = [...'WUBRG'].filter((c) => color.includes(c)).join('');
      const args = [
        format,
        format,
        since,
        since,
        color,
        count,
        count,
        colors,
        completion,
        completion,
        q,
        q,
      ];
      const rows =
        beforeLikes === null
          ? page.all(before, ...args)
          : popular.all(beforeLikes, before, ...args);
      const decks = rows.slice(0, 12).map(tile);
      const cursor = (row) => (beforeLikes === null ? '' : row.likes + '.') + row.seq;
      return {
        decks,
        next: rows.length > 12 ? cursor(rows[11]) : null,
        positions: rows.slice(0, 12).map(cursor),
      };
    },
    get(id) {
      const row = detail.get(id);
      return row && snapshot(JSON.parse(row.value), row.author);
    },
  };
  function tile({ id, author, value, likes }) {
    const deck = JSON.parse(value);
    const cards = Array.isArray(deck.cards) ? deck.cards : [];
    const first = (deck.cover && cards.find((card) => card?.name === deck.cover)) || cards[0];
    const colors = identity(deck);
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
      likes,
      coverId,
      colors,
      name: title(deck),
      format: String(deck.format || 'commander').slice(0, 40),
      bracket: tileBracket(deck),
    };
  }
}

export function createPlaygroup(db, sync) {
  discussionSchema(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS friend_trades (
      first TEXT REFERENCES accounts(id) ON DELETE CASCADE,
      second TEXT REFERENCES accounts(id) ON DELETE CASCADE,
      data TEXT NOT NULL, PRIMARY KEY(first,second)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS trade_cancellations (
      room TEXT PRIMARY KEY, recipient TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      actor TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, declined INTEGER NOT NULL,
      stamp INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS trade_cancellations_recipient ON trade_cancellations(recipient,stamp);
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
    CREATE INDEX IF NOT EXISTS deck_discussion ON deck_comments(owner,deck,id);
    CREATE INDEX IF NOT EXISTS comment_inbox ON deck_comments(owner,unread);
    CREATE TRIGGER IF NOT EXISTS clear_deck_comments AFTER UPDATE OF value ON sync_records
      WHEN NEW.value IS NULL AND NEW.record_key GLOB 'deck:*'
      BEGIN DELETE FROM deck_comments WHERE owner=(SELECT id FROM accounts WHERE sync_space=NEW.code_hash)
        AND deck=NEW.record_key; END;
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS deck_likes (
      owner TEXT REFERENCES accounts(id) ON DELETE CASCADE,
      deck TEXT NOT NULL, player TEXT REFERENCES accounts(id) ON DELETE CASCADE,
      PRIMARY KEY(owner,deck,player), CHECK(owner<>player)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS clear_deck_likes AFTER UPDATE OF value ON sync_records
      WHEN NEW.value IS NULL AND NEW.record_key GLOB 'deck:*'
      BEGIN DELETE FROM deck_likes WHERE owner=(SELECT id FROM accounts WHERE sync_space=NEW.code_hash)
        AND deck=NEW.record_key; END;
    CREATE TABLE IF NOT EXISTS comment_events (
      token TEXT PRIMARY KEY, recipient TEXT REFERENCES accounts(id) ON DELETE CASCADE,
      actor TEXT REFERENCES accounts(id) ON DELETE CASCADE,
      comment INTEGER REFERENCES deck_comments(id) ON DELETE CASCADE,
      action TEXT NOT NULL, stamp INTEGER NOT NULL, UNIQUE(recipient,stamp)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS events_for_comment ON comment_events(comment);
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
  // Backfill the existing comment history once, preserving its read state.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='playgroup_inbox'").get()) {
    db.exec(`
      BEGIN;
      CREATE TABLE playgroup_inbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipient TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        actor TEXT REFERENCES accounts(id) ON DELETE CASCADE,
        kind TEXT NOT NULL, stamp INTEGER NOT NULL,
        token TEXT UNIQUE REFERENCES comment_events(token) ON DELETE CASCADE,
        deck TEXT, room TEXT, peer TEXT, seen INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE INDEX inbox_for_player ON playgroup_inbox(recipient,id);
      CREATE TRIGGER limit_playgroup_history AFTER INSERT ON playgroup_inbox
        BEGIN DELETE FROM playgroup_inbox WHERE recipient=NEW.recipient AND id <=
          (SELECT id FROM playgroup_inbox WHERE recipient=NEW.recipient ORDER BY id DESC LIMIT 1 OFFSET 100); END;
      INSERT INTO playgroup_inbox(recipient,actor,kind,stamp,token,seen)
        SELECT e.recipient,e.actor,e.action,e.stamp,e.token,
          NOT ((e.recipient=c.owner AND c.unread=1) OR EXISTS (
            SELECT 1 FROM comment_alerts x WHERE x.recipient=e.recipient AND x.comment=e.comment))
        FROM comment_events e JOIN deck_comments c ON c.id=e.comment ORDER BY e.stamp;
      INSERT INTO playgroup_inbox(recipient,actor,kind,stamp)
        SELECT f.recipient,f.sender,'friends',coalesce(e.stamp,0) FROM friendships f
        LEFT JOIN social_events e ON e.recipient=f.recipient AND e.kind='friends' WHERE f.accepted=0;
      INSERT INTO playgroup_inbox(recipient,actor,kind,stamp,room)
        SELECT CASE json_extract(data,'$.sender') WHEN 0 THEN second ELSE first END,
          CASE json_extract(data,'$.sender') WHEN 0 THEN first ELSE second END,
          'trades',coalesce(json_extract(data,'$.requestedAt'),0),json_extract(data,'$.id')
        FROM friend_trades WHERE json_extract(data,'$.state')='pending';
      CREATE TRIGGER clear_deck_like_notice AFTER DELETE ON deck_likes
        BEGIN DELETE FROM playgroup_inbox WHERE recipient=OLD.owner AND actor=OLD.player AND deck=OLD.deck; END;
      COMMIT;
    `);
  }
  discussionTables(db);
  db.exec(`CREATE TABLE IF NOT EXISTS profile_banners(
    account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    printing TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS player_profiles(
    account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    avatar TEXT, activity TEXT, active_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS friend_aliases(
    viewer TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    friend TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    nickname TEXT NOT NULL, PRIMARY KEY(viewer,friend)
  )`);
  const avatarUrl = (art, fallback) => art
    ? `https://cards.scryfall.io/art_crop/front/${art[0]}/${art[1]}/${art}.jpg` : fallback;
  if (!db.prepare('PRAGMA table_info(player_profiles)').all().some(column => column.name === 'editing_deck'))
    db.exec('ALTER TABLE player_profiles ADD COLUMN editing_deck TEXT');
  if (!db.prepare('PRAGMA table_info(player_profiles)').all().some(column => column.name === 'hide_activity'))
    db.exec('ALTER TABLE player_profiles ADD COLUMN hide_activity INTEGER NOT NULL DEFAULT 0');
  // Resolve against current sharing on every read so a visibility change takes effect immediately.
  const activeScreen = p => {
    const screen = activityCode(p);
    if (screen === 'edit' && p.editing_deck) {
      const deck = read(p, p.editing_deck);
      if (deck?.shareType === 'friends' && typeof deck.name === 'string' && deck.name.trim())
        return 'Editing deck: ' + deck.name.trim();
    }
    return screens.get(screen);
  };
  const query = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const profileColumns = `a.google_picture, pr.avatar, pr.activity, pr.active_at, pr.editing_deck, pr.hide_activity`;
  const player = `SELECT a.id,a.username,a.created_at AS joined,a.sync_space,p.handle,p.seen,${profileColumns},
    (SELECT printing FROM profile_banners WHERE account=a.id) AS banner FROM accounts a
    JOIN players p ON p.account=a.id LEFT JOIN player_profiles pr ON pr.account=a.id WHERE a.verified_at IS NOT NULL`;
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
  db.function('tile_bracket', {deterministic:true}, value => tileBracket(JSON.parse(value)) ?? null);
  function library(p) {
    return query(
      `SELECT record_key AS id,json_extract(value,'$.name') AS name,
      json_extract(value,'$.format') AS format, json_extract(value,'$.updatedAt') AS edited,
      json_extract(value,'$.shareType') AS sharing, tile_bracket(value) AS bracket,
      CASE WHEN json_type(value,'$.admiral')='object' THEN json_extract(value,'$.admiral','$.partner')
        WHEN json_type(value,'$.cards')='array' THEN json_extract(value,'$.cards') ELSE '[]' END AS color_sources,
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
        colors: sharedDeckColors(JSON.parse(d.color_sources)),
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
  const publicDecks = publicDeckIndex(db);
  // Keep the notification link opaque. Resolve it only for its recipient and
  // check access again on every read, including delayed Android deliveries.
  // Public replies link back through the revocable publication ID, never the owner's sync key.
  const alertPublication = `LEFT JOIN public_decks pub ON pub.code_hash=s.code_hash
    AND pub.record_key=c.deck AND c.public_post=1 AND c.owner<>?`;
  const alertDeck = `CASE WHEN pub.id IS NULL THEN c.deck ELSE 'public:' || pub.id END`;
  function activity(id, since = 0, token = '') {
    const local = query(`SELECT e.token,e.action,e.stamp,c.id AS comment,c.posted,${alertDeck} AS deck,
        CASE WHEN c.owner=? OR pub.id IS NOT NULL THEN '' ELSE p.handle END AS handle,
        coalesce(n.name,nullif(a.username,''),actor.handle) AS sender,c.message,
        json_extract(s.value,'$.name') AS name
      FROM comment_events e JOIN deck_comments c ON c.id=e.comment
      LEFT JOIN peer_event_names n ON n.token=e.token
      LEFT JOIN accounts a ON a.id=e.actor LEFT JOIN players actor ON actor.account=a.id
      JOIN accounts owner ON owner.id=c.owner JOIN players p ON p.account=c.owner
      JOIN sync_records s ON s.code_hash=owner.sync_space AND s.record_key=c.deck
      ${alertPublication}
      WHERE e.recipient=? AND e.stamp>? AND (?='' OR e.token=?)
        AND json_extract(s.value,'$.shareType') IN ('friends','public')
        AND (pub.id IS NOT NULL OR c.owner=? OR EXISTS(SELECT 1 FROM friendships f WHERE f.accepted=1 AND
          ((f.sender=c.owner AND f.recipient=?) OR (f.recipient=c.owner AND f.sender=?))))
      ORDER BY e.stamp DESC LIMIT 100`,id,id,id,since,token,token,id,id,id)
      .map(({name,sender,message,action,...target}) => {
        const verb = action === 'like' ? 'liked your comment on' :
          action === 'reply' ? 'replied to your comment on' : 'commented on';
        const snippet = message.replace(/\s+/g,' ').slice(0,120);
        return {...target, body: `${sender} ${verb} ${title({name})} · ${snippet}`};
      });
    return [...local,...peerAlerts(db,id,since,token)].sort((a,b)=>b.stamp-a.stamp).slice(0,100);
  }
  // Resolve comment text through activity() so deleted comments and private
  // decks never leak through an older notification.
  function inbox(id) {
    const comments = new Map(activity(id).map(item => [item.token,item]));
    const items = [];
    for (const row of query(`SELECT n.id,n.kind,n.stamp,n.seen,trade_message.body AS tradeBody,coalesce(n.token,remote.token) AS token,n.room,n.deck,
        coalesce(p.handle,n.peer) AS handle,coalesce(nullif(a.username,''),p.handle,n.peer) AS sender,
        json_extract(s.value,'$.name') AS deckName
      FROM playgroup_inbox n LEFT JOIN peer_trade_messages trade_message ON trade_message.sequence=n.id LEFT JOIN peer_comment_inbox remote ON remote.sequence=n.id LEFT JOIN players p ON p.account=n.actor
      LEFT JOIN accounts a ON a.id=n.actor
      JOIN accounts me ON me.id=n.recipient
      LEFT JOIN sync_records s ON n.deck IS NOT NULL AND s.code_hash=me.sync_space AND s.record_key=n.deck
      WHERE n.recipient=? ORDER BY n.id DESC LIMIT 100`,id)) {
      const {id:sequence,kind,stamp,token,room,deck,handle,sender} = row;
      const target = comments.get(token);
      if (token && !target) continue;
      const message = row.tradeBody || target?.body || sender + ' ' + ({
        'deck-like': 'liked your deck ' + title({name:row.deckName}),
        friends:'sent you a friend request', accepted:'accepted your friend request',
        trades:'invited you to trade', cancelled:'cancelled the trade', declined:'declined the trade',
        trading:'accepted your trade request',
      })[kind];
      items.push({sequence,kind,stamp,unseen:!row.seen,body:message,handle,room,deck,target});
    }
    return items;
  }
  function saveAlert(recipient,actor,comment,action,markedUnread,stamp,push,peer=null,name=null) {
    if (!markedUnread) run('INSERT OR IGNORE INTO comment_alerts VALUES(?,?)',recipient,comment);
    const token = randomBytes(12).toString('hex');
    run('INSERT INTO comment_events VALUES(?,?,?,?,?,?)',token,recipient,actor,comment,action,stamp);
    if(peer)run('INSERT INTO peer_event_names VALUES(?,?,?)',token,peer,name);
    run(`DELETE FROM comment_events WHERE recipient=? AND stamp <=
      (SELECT stamp FROM comment_events WHERE recipient=? ORDER BY stamp DESC LIMIT 1 OFFSET 100)`,recipient,recipient);
    run('INSERT INTO playgroup_inbox(recipient,actor,kind,stamp,token) VALUES(?,?,?,?,?)',recipient,actor,action,stamp,token);
    const event=activity(recipient,0,token)[0];
    if(event)push(recipient,'comments',{token,body:event.body});
  }
  function peerComment(push,recipient,comment,action,markedUnread,peer,name) {
    const {stamp}=db.prepare(`INSERT INTO social_events VALUES(?,'comments',?) ON CONFLICT(recipient,kind)
      DO UPDATE SET stamp=max(stamp+1,excluded.stamp) RETURNING stamp`).get(recipient,Date.now());
    saveAlert(recipient,null,comment,action,markedUnread,stamp,push,peer,name);
  }
  function handle(user, body, accounts, push = () => {}, printing = null) {
    function record(recipient,kind,{token=null,deck=null,room=null,stamp=Date.now()}={}) {
      run(`INSERT INTO playgroup_inbox(recipient,actor,kind,stamp,token,deck,room)
           VALUES(?,?,?,?,?,?,?)`,recipient,user.id,kind,stamp,token,deck,room);
    }
    function notify(recipient, kind, comment, action, markedUnread = false) {
      if (recipient === user.id) return;
      const {stamp} = db.prepare(`INSERT INTO social_events VALUES(?,?,?) ON CONFLICT(recipient,kind)
        DO UPDATE SET stamp=max(stamp+1,excluded.stamp) RETURNING stamp`).get(recipient,kind,Date.now());
      if (kind!=='comments') {
        record(recipient,kind,{stamp,room:comment?.tradeId});
        return push(recipient,kind,comment);
      }
      saveAlert(recipient,user.id,comment,action,markedUnread,stamp,push);
    }
    const { id } = user;
    if (body.op !== 'alerts') touch(id);
    const events = () => Object.fromEntries(query('SELECT kind, stamp FROM social_events WHERE recipient=?',id).map(e=>[e.kind,e.stamp]));
    if (body.op === 'notifications') return ok({ notifications: inbox(id) });
    if (body.op === 'seen-notifications') {
      const through = Number(body.through);
      if (!Number.isSafeInteger(through) || through < 1) return fail(400,'through');
      run('UPDATE playgroup_inbox SET seen=1 WHERE recipient=? AND id<=? AND seen=0',id,through);
      return ok({ok:true});
    }
    if (body.op === 'dismiss-trade-cancellation') {
      run('DELETE FROM trade_cancellations WHERE recipient=? AND room=?',id,String(body.room || ''));
      return ok({ok:true});
    }
    if (body.op === 'open-alert') {
      const token = String(body.token || '');
      const target = /^[a-f0-9]{24}$/.test(token) && activity(id,0,token)[0];
      return target ? ok({target}) : fail(404,'comment');
    }
    const tradeList=()=>query(`SELECT p.handle,coalesce(nullif(a.username,''),p.handle) AS name,data,
        CASE WHEN first=? THEN 0 ELSE 1 END AS side
      FROM friend_trades JOIN players p ON p.account=CASE WHEN first=? THEN second ELSE first END JOIN accounts a ON a.id=p.account
      WHERE (first=? OR second=?) AND json_extract(data,'$.state') IN ('pending','active')`,id,id,id,id)
      .map(({handle,name,side,data})=>{
        const room = JSON.parse(data);
        return {handle, name, id:room.id, state:room.state, revision:room.revision,
          requestedAt:room.requestedAt ?? null, incoming:side !== room.sender,
          ...(room.state === 'pending' && side !== room.sender && {requestedCount:room.requests?.[room.sender]?.length || 0}),
          ...(room.state === 'active' && tradeSummary(room.offers, side))};
      });
    const alerts = () => ({events:events(), eventAlerts:query(
      'SELECT code,stamp,kind,body FROM limited_notices WHERE recipient=? AND stamp>? ORDER BY stamp DESC LIMIT 20',id,Date.now()-86400000),
      ...(body.since != null &&
      {activity:activity(id, Math.max(0,Number(body.since) || 0))})});
    if (body.op === 'alerts') return ok({...alerts(), trades:tradeList()});
    const me = query(player + ' AND a.id=?', id)[0];
    const op = body.op;
    if (op === 'activity-privacy') {
      if (!['yes','no'].includes(body.hide)) return fail(400,'privacy');
      const hide=body.hide==='yes';
      run(`INSERT INTO player_profiles(account,hide_activity) VALUES(?,?)
        ON CONFLICT(account) DO UPDATE SET hide_activity=excluded.hide_activity,activity=NULL,editing_deck=NULL,active_at=NULL`,id,+hide);
      return ok({hideActivity:hide});
    }
    if (!me.hide_activity && op === 'status' && screens.has(body.screen)) {
      const now = Date.now();
      const editing = body.screen === 'edit' && typeof body.editingDeck === 'string' &&
        /^deck:.{1,160}$/.test(body.editingDeck) ? body.editingDeck : null;
      if (me.activity !== body.screen || me.editing_deck !== editing || now - me.active_at > 30000)
        run(`INSERT INTO player_profiles(account,activity,active_at,editing_deck) VALUES (?,?,?,?)
          ON CONFLICT(account) DO UPDATE SET activity=excluded.activity, active_at=excluded.active_at,
            editing_deck=excluded.editing_deck`, id,body.screen,now,editing);
    }
    if (op === 'profile-art' || op === 'profile-avatar') {
      if (body.handle && body.handle !== me.handle) return fail(403,'profile');
      const art = body.printing;
      if (typeof art !== 'string' || (art && printingId(art) !== art)) return fail(400,'printing');
      if (op === 'profile-avatar') {
        run(`INSERT INTO player_profiles(account,avatar) VALUES (?,?)
          ON CONFLICT(account) DO UPDATE SET avatar=excluded.avatar`,id,art || null);
        return ok({avatar:avatarUrl(art,me.google_picture) || null});
      }
      if (art) run('INSERT OR REPLACE INTO profile_banners(account,printing) VALUES (?,?)',id,art);
      else run('DELETE FROM profile_banners WHERE account=?',id);
      return ok({banner:art || null});
    }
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
    if (op === 'friend-nickname') {
      if (!edge?.accepted || other.id === id) return fail(403,'friend');
      if (typeof body.nickname !== 'string' || body.nickname.length > 40) return fail(400,'nickname');
      const nickname = body.nickname.replace(/\s+/g,' ').trim();
      if (nickname) run('INSERT OR REPLACE INTO friend_aliases(viewer,friend,nickname) VALUES (?,?,?)',id,other.id,nickname);
      else run('DELETE FROM friend_aliases WHERE viewer=? AND friend=?',id,other.id);
      return ok({nickname});
    }
    const publicId = typeof body.publicId === 'string' ? body.publicId :
      typeof body.deck === 'string' && body.deck.startsWith('public:') ? body.deck.slice(7) : null;
    if (op === 'deck-likes' || op === 'like-deck') {
      let owner, deck;
      if (publicId !== null) {
        const published = publicDecks.resolve(publicId);
        if (!published) return fail(404,'deck');
        owner = published.owner;
        deck = published.record_key;
      } else {
        const profile = body.handle ? other : me;
        deck = body.deck;
        if (!profile || (profile.id !== id && !edge?.accepted) ||
            typeof deck !== 'string' || !deck.startsWith('deck:') || !visible(read(profile,deck)))
          return fail(404,'deck');
        owner = profile.id;
      }
      if (op === 'like-deck') {
        if (owner === id || !['yes','no'].includes(body.like)) return fail(400,'like');
        if (!accounts.limit('pg-deck-like:'+id,60,60000,Date.now())) return fail(429,'limit');
        if (body.like === 'yes') {
          if (run('INSERT OR IGNORE INTO deck_likes VALUES(?,?,?)',owner,deck,id).changes)
            record(owner,'deck-like',{deck});
        } else run('DELETE FROM deck_likes WHERE owner=? AND deck=? AND player=?',owner,deck,id);
      }
      const {likes, liked} = db.prepare(`SELECT count(*) AS likes, max(player=?) AS liked
        FROM deck_likes WHERE owner=? AND deck=?`).get(id,owner,deck);
      return ok({likes,liked:Boolean(liked),mine:owner===id});
    }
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
    if (op === 'connections') {
      if (!other || (other.id !== id && !edge?.accepted)) return fail(403,'friend');
      if (!accounts.limit('pg-connections:'+id,40,60000,Date.now())) return fail(429,'limit');
      // A mutual friend can introduce players, but cannot grant access to their activity or library.
      const connections = query(`SELECT p.handle, coalesce(nullif(a.username,''),p.handle) AS name,
          CASE WHEN a.id=? THEN 'self' WHEN mine.accepted=1 THEN 'friend'
               WHEN mine.sender=? THEN 'outgoing' WHEN mine.recipient=? THEN 'incoming'
               ELSE 'available' END AS status
        FROM friendships f
        JOIN accounts a ON a.id=CASE WHEN f.sender=? THEN f.recipient ELSE f.sender END
        JOIN players p ON p.account=a.id
        LEFT JOIN friendships mine ON (mine.sender=? AND mine.recipient=a.id)
          OR (mine.recipient=? AND mine.sender=a.id)
        WHERE f.accepted=1 AND (f.sender=? OR f.recipient=?) AND a.verified_at IS NOT NULL
        ORDER BY name COLLATE NOCASE,p.handle`,id,id,id,other.id,id,id,other.id,other.id);
      return ok({connections});
    }
    if (op === 'binders') {
      if (!other || (other.id !== id && !edge?.accepted)) return fail(403,'friend');
      if (!accounts.limit('pg-binders:'+id,30,60000,Date.now())) return fail(429,'limit');
      // Even the owner's profile previews only the binders friends can see.
      const {shelves, cards} = project(sync.library(other.sync_space, -1).rows);
      const binders = shelves.filter(s => s.binderSettings?.friendsVisible === true)
        .map(({id,name,coverId}) => ({id,name,...(coverId && {coverId})}))
        .sort((a,b) => a.name.localeCompare(b.name));
      const shared = new Set(binders.map(b => b.id));
      const binderCards = cards.filter(c => shared.has(c.shelf))
        .map(({shelf,name,printing,qty,foil}) => ({name,printing,qty,foil,listIds:[shelf]}));
      return ok({binders,binderCards});
    }
    if (op === 'wants' || op === 'trade') {
      if (!other || (other.id === id ? op === 'trade' : !edge?.accepted)) return fail(403,'friend');
      if (op === 'wants') {
        if (!accounts.limit('pg-wants:'+id,30,60000,Date.now())) return fail(429,'limit');
        const { cards, wantLists } = project(sync.library(other.sync_space, -1).rows, {
          sharedWantsOnly: other.id !== id,
        });
        const spare = other.id === id ? new Set() : spareNames(me.sync_space);
        return ok({
          trades: tradeList().filter(trade => trade.handle === other.handle),
          wantLists: wantLists.map(({id, name}) => ({id, name})),
          wants: cards.filter(c => c.shelf === 'wants').map(({name,qty,printing,foil,listIds}) => ({
            name, qty, printing, foil, ...(listIds && {listIds}),
            available: spare.has(playing.playingNameKey(name)),
          })),
        });
      }
      if (!accounts.limit('pg-trade:'+id,120,60000,Date.now()) ||
          ((body.action==='request' || (body.action==='offer' && !body.room)) &&
            !accounts.limit('pg-invite:'+id,15,60000,Date.now()))) return fail(429,'limit');
      try {
        const result = groupTrade(db,sync,me,other,body,notify,printing);
        if (body.action === 'cancel' || body.action === 'accept') {
          const room = result.room.id;
          run('UPDATE playgroup_inbox SET seen=1 WHERE recipient=? AND room=?',id,room);
          const declined = query('SELECT declined FROM trade_cancellations WHERE room=?',room)[0]?.declined;
          record(other.id,body.action === 'accept' ? 'trading' : declined ? 'declined' : 'cancelled',{room});
        }
        return ok(result);
      }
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
        if (run('UPDATE friendships SET accepted=1 WHERE sender=? AND recipient=? AND accepted=0', other.id, id).changes)
          record(other.id,'accepted');
      }
      if ((op === 'remove' || op === 'accept') && edge)
        run("UPDATE playgroup_inbox SET seen=1 WHERE recipient=? AND actor=? AND kind='friends'",id,other.id);
      if (op === 'remove' && edge) {
        run('DELETE FROM friend_trades WHERE first=? AND second=?', ...[id,other.id].sort());
        run('DELETE FROM trade_cancellations WHERE (recipient=? AND actor=?) OR (recipient=? AND actor=?)',id,other.id,other.id,id);
        run('DELETE FROM friend_aliases WHERE (viewer=? AND friend=?) OR (viewer=? AND friend=?)',id,other.id,other.id,id);
        run('DELETE FROM friendships WHERE sender=? AND recipient=?', edge.sender, edge.recipient);
      }
    } else if (['deck', 'comments', 'comment', 'react', 'delete-comment', 'edit-comment'].includes(op)) {
      const published = publicId !== null && publicDecks.resolve(publicId);
      if (publicId !== null && !published) return fail(404,'deck');
      const owner = published ? {id:published.owner,username:published.author} : body.handle ? other : me;
      const key = published ? published.record_key : body.deck;
      if (!owner || typeof key !== 'string' || !key.startsWith('deck:')) return fail(404,'deck');
      const trusted = owner.id === id || (published ? relation(id,owner.id) : edge)?.accepted;
      if (!published && !trusted) return fail(404,'deck');
      const deck = published ? JSON.parse(published.value) : read(owner,key);
      if (!visible(deck)) return fail(404,'deck');
      const friends = trusted ? 1 : 0;
      const accessible = comment => db.prepare(`SELECT id,author,peer,posted,public_post FROM deck_comments
        WHERE owner=? AND deck=? AND id=? AND (? OR public_post=1)`).get(owner.id,key,comment,friends);
      if (op === 'deck') return ok({ payload: snapshot(deck, label(owner)) });
      if (op === 'edit-comment') {
        const comment = Number(body.comment), posted = Number(body.posted);
        const text = typeof body.message === 'string' ? body.message.trim() : '';
        if (!Number.isSafeInteger(comment) || !Number.isSafeInteger(posted) || !validMessage(text))
          return fail(400, 'comment');
        if (!accounts.limit('pg-edit:'+id,40,60000,Date.now())) return fail(429,'limit');
        if (!friends && !accessible(comment)) return fail(404,'comment');
        const result = run(`UPDATE deck_comments SET message=?, edited=?
          WHERE owner=? AND deck=? AND id=? AND posted=? AND author=?`,
          text, Date.now(), owner.id, key, comment, posted, id);
        if (!result.changes) return fail(404, 'comment');
      }
      if (op === 'delete-comment') {
        // Keep replies, dropping their quote via the reply_to foreign key.
        const comment = Number(body.comment), posted = Number(body.posted);
        if (!Number.isSafeInteger(comment) || !Number.isSafeInteger(posted)) return fail(400,'comment');
        if (!friends && !accessible(comment)) return fail(404,'comment');
        const removed = run(`DELETE FROM deck_comments WHERE owner=? AND deck=? AND id=? AND posted=?
          AND (author=? OR owner=?)`, owner.id, key, comment, posted, id, id);
        if (!removed.changes) return fail(404,'comment');
      }
      if (op === 'react') {
        if (!accounts.limit('pg-react:'+id,40,60000,Date.now())) return fail(429,'limit');
        const c = accessible(Number(body.comment));
        if (!c || c.author===id || (body.posted != null && Number(body.posted)!==c.posted)) return fail(400,'comment');
        if (!['yes','no'].includes(body.like)) return fail(400,'like');
        if (body.like === 'yes') {
          if (run('INSERT OR IGNORE INTO comment_likes VALUES(?,?)',c.id,id).changes && firstLike(db,c.id,id)) {
            if(c.peer) queueNotice(db,owner,{key,name:deck.name},c.peer,label(me),c.id,'like');
            else notify(c.author,'comments',c.id,'like');
          }
        } else run('DELETE FROM comment_likes WHERE comment=? AND player=?',c.id,id);
      }
      if (op === 'comment') {
        const text = typeof body.message === 'string' ? body.message.trim() : '';
        if (!validMessage(text)) return fail(400, 'message');
        if (!accounts.limit('pg-post:' + id, 20, 60000, Date.now())) return fail(429, 'limit');
        const parent = body.replyTo == null ? null : Number(body.replyTo);
        const reply = Number.isSafeInteger(parent) && accessible(parent);
        if (parent !== null && !reply) return fail(400, 'reply');
        const publicPost = deck.shareType === 'public' && (!reply || reply.public_post);
        const posted = run(
          'INSERT INTO deck_comments(owner,deck,author,message,posted,unread,reply_to,public_post) VALUES (?,?,?,?,?,?,?,?)',
          owner.id,
          key,
          id,
          text,
          Date.now(),
          Number(id !== owner.id),
          parent, Number(publicPost),
        );
        if(reply?.peer)queueNotice(db,owner,{key,name:deck.name},reply.peer,label(me),posted.lastInsertRowid,'reply');
        const author=reply?.author;
        notify(owner.id,'comments',posted.lastInsertRowid,author===owner.id?'reply':'comment',true);
        if (author && author!==owner.id) notify(author,'comments',posted.lastInsertRowid,'reply');
      }
      run(`UPDATE playgroup_inbox SET seen=1 WHERE recipient=? AND seen=0 AND token IN
        (SELECT e.token FROM comment_events e JOIN deck_comments c ON c.id=e.comment
          WHERE e.recipient=? AND c.owner=? AND c.deck=?)`,id,id,owner.id,key);
      if (owner.id === id)
        run('UPDATE deck_comments SET unread=0 WHERE owner=? AND deck=?', id, key);
      run('DELETE FROM comment_alerts WHERE recipient=? AND comment IN (SELECT id FROM deck_comments WHERE owner=? AND deck=?)',id,owner.id,key);
      const comments = query(
        `SELECT c.id,coalesce(c.peer_name,nullif(a.username,''),p.handle) AS name,a.google_picture AS avatar,coalesce(c.peer_avatar,(SELECT avatar FROM player_profiles WHERE account=c.author)) AS art,c.message,c.posted,c.edited,c.author=? AS mine,
          (SELECT count(*) FROM comment_likes WHERE comment=c.id)+(SELECT count(*) FROM peer_comment_likes WHERE comment=c.id) AS likes,
          EXISTS(SELECT 1 FROM comment_likes WHERE comment=c.id AND player=?) AS liked,
          r.id AS replyTo, coalesce(r.peer_name,nullif(ra.username,''),rp.handle) AS replyName, substr(r.message,1,160) AS replyMessage
        FROM deck_comments c LEFT JOIN players p ON p.account=c.author LEFT JOIN accounts a ON a.id=c.author
        LEFT JOIN deck_comments r ON r.id=c.reply_to AND r.owner=c.owner AND r.deck=c.deck
        LEFT JOIN players rp ON rp.account=r.author LEFT JOIN accounts ra ON ra.id=r.author
        WHERE c.owner=? AND c.deck=? AND (? OR c.public_post=1) AND (c.id=? OR c.id IN (
          SELECT id FROM deck_comments WHERE owner=? AND deck=? AND (? OR public_post=1) ORDER BY id DESC LIMIT 100))
        ORDER BY c.id DESC`,
        id, id, owner.id, key, friends, Number(body.focus) || 0, owner.id, key, friends,
      ).map(({art,...c}) => ({...c, avatar:avatarUrl(art,c.avatar), mine: Boolean(c.mine), canDelete: Boolean(c.mine) || owner.id === id, liked: Boolean(c.liked)}));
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
    for (const n of query(`SELECT ${alertDeck} AS deck,CASE WHEN pub.id IS NULL THEN p.handle ELSE '' END AS handle,
      count(*) AS count,json_extract(s.value,'$.name') AS name
      FROM comment_alerts x JOIN deck_comments c ON c.id=x.comment JOIN accounts a ON a.id=c.owner
      JOIN players p ON p.account=a.id JOIN sync_records s ON s.code_hash=a.sync_space AND s.record_key=c.deck
      ${alertPublication}
      WHERE x.recipient=? AND json_extract(s.value,'$.shareType') IN ('friends','public')
      AND (pub.id IS NOT NULL OR c.owner=? OR EXISTS(SELECT 1 FROM friendships f WHERE f.accepted=1 AND
        ((f.sender=c.owner AND f.recipient=?) OR (f.recipient=c.owner AND f.sender=?))))
      GROUP BY c.owner,c.deck,pub.id`,id,id,id,id,id)) {
      const handle=n.handle===me.handle?'':n.handle;
      const prev=notices.find(note=>note.deck===n.deck && !handle);
      if(prev) prev.count+=n.count;
      else notices.push({...n,handle,name:title(n)});
    }
    const recent = notices.length ? activity(id) : [];
    if (notices.length) {
      for (const note of notices) {
        const latest = recent.find(e=>e.deck===note.deck && e.handle===(note.handle || ''));
        if (latest) note.target = latest;
      }
    }
    const trades=tradeList();
    // Match the history's access checks if a shared deck goes private.
    const visibleTokens = new Set(recent.map(event => event.token));
    const unseen = query('SELECT token FROM playgroup_inbox WHERE recipient=? AND seen=0', id)
      .filter(row => !row.token || visibleTokens.has(row.token)).length;
    const status = { me: person(me), pending, notices, trades, unseen, ...alerts() };
    const cancellation = query(`SELECT t.room,t.declined,coalesce(nullif(a.username,''),p.handle) AS name
      FROM trade_cancellations t JOIN accounts a ON a.id=t.actor JOIN players p ON p.account=t.actor
      WHERE t.recipient=? ORDER BY t.stamp LIMIT 1`,id)[0];
    if (cancellation) status.cancellation = {...cancellation,declined:Boolean(cancellation.declined)};
    if (op === 'status') {
      // Refresh presence with the foreground heartbeat, without loading every deck.
      if (body.presence === '1') {
        const online = query(
          `SELECT p.handle,p.seen,a.sync_space,pr.activity,pr.active_at,pr.editing_deck,pr.hide_activity FROM friendships f
           JOIN players p ON p.account=CASE WHEN f.sender=? THEN f.recipient ELSE f.sender END
           JOIN accounts a ON a.id=p.account
           LEFT JOIN player_profiles pr ON pr.account=p.account
           WHERE f.accepted=1 AND (f.sender=? OR f.recipient=?)`,id,id,id
        );
        status.presence = Object.fromEntries(online.map(p=>[p.handle,p.seen]));
        status.activities = Object.fromEntries(online.map(p=>[p.handle,activeScreen(p)]));
      }
      return ok(status);
    }
    const friends = [],
      incoming = [],
      outgoing = [];
    const profile = (p,friendCount) => ({...person(p), joined:p.joined, seen:p.seen, friendCount,
      ...(p.nickname && {nickname:p.nickname}), activityLabel:activeScreen(p),
      avatar:avatarUrl(p.avatar,p.google_picture) || undefined, avatarId:p.avatar || undefined,
      ...(p.banner && {banner:p.banner}), decks:library(p)});
    const members = query(`SELECT a.username,a.created_at AS joined,a.sync_space,p.handle,p.seen,${profileColumns},
        (SELECT nickname FROM friend_aliases WHERE viewer=? AND friend=a.id) AS nickname,
        (SELECT printing FROM profile_banners WHERE account=a.id) AS banner,
        f.accepted,f.recipient,CASE WHEN f.accepted=1 THEN
          (SELECT count(*) FROM friendships c WHERE c.accepted=1 AND (c.sender=a.id OR c.recipient=a.id))
        END AS friendCount
      FROM friendships f
      JOIN accounts a ON a.id=CASE WHEN f.sender=? THEN f.recipient ELSE f.sender END
      JOIN players p ON p.account=a.id
      LEFT JOIN player_profiles pr ON pr.account=a.id
      WHERE (f.sender=? OR f.recipient=?) AND a.verified_at IS NOT NULL`,id,id,id,id);
    for (const p of members) {
      if (p.accepted) friends.push(profile(p,p.friendCount));
      else (p.recipient === id ? incoming : outgoing).push(person(p));
    }
    return ok({ ...status, me:{...profile(me,friends.length),hideActivity:!!me.hide_activity,avatarOptions:[
      {name:'Serra Angel',id:'b8c5e74c-96e7-4a1f-93b7-14d776fe4b2d'},
      {name:'Lord of Atlantis',id:'a9407b60-8921-4531-bdbe-9a82aaa38d28'},
      {name:'Hypnotic Specter',id:'9695f390-f791-4d64-90b2-731d6d37df1c'},
      {name:'Shivan Dragon',id:'702c4781-670b-49ae-b511-90ed119841b0'},
      {name:'Llanowar Elves',id:'6a0b230b-d391-4998-a3f7-7b158a0ec2cd'},
      {name:'Sol Ring',id:'fc817e07-c1f3-469f-9cf7-0945dea7400f'},
    ]}, friends, incoming, outgoing });
  }
  // A share is attributed by the server, never by a caller-supplied username.
  function creatorHandle(account) {
    touch(account);
    return db.prepare('SELECT handle FROM players WHERE account=?').get(account).handle;
  }
  function publicProfile(handle) {
    if (!handle) return null;
    const p = db.prepare(player + ' AND p.handle=?').get(handle);
    if (!p) return null;
    return {
      ...person(p),
      publicOnly: true,
      decks: publicDecks.byCreator(handle),
      avatar: avatarUrl(p.avatar, null) || undefined,
      avatarId: p.avatar || undefined,
      banner: p.banner || undefined,
    };
  }
  return { handle, peerComment, touch, publicDecks, creatorHandle, publicProfile };
}
