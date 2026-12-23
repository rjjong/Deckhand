import { randomBytes } from 'node:crypto';
import records from '../../shared/sync-records.cjs';

const visible = (deck) => ['friends', 'public'].includes(deck?.shareType);
const name = (card) =>
  typeof card?.name === 'string' && card.name.trim() ? card.name.slice(0, 250) : null;
const names = (cards) => (Array.isArray(cards) ? cards.map(name).filter(Boolean) : []);
const title = (deck) => String(deck.name || 'Untitled deck').slice(0, 99);
function snapshot(deck, by) {
  // Share the same limited projection as a deck link. Never expose the sync record.
  return {
    n: title(deck),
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

export function createPlaygroup(db) {
  db.exec(`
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
  const query = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const player = `SELECT a.id,a.username,a.sync_space,p.handle,p.seen FROM accounts a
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
      json_extract(value,'$.format') AS format, json_extract(value,'$.updatedAt') AS edited
      FROM sync_records WHERE code_hash=? AND record_key GLOB 'deck:*' AND value IS NOT NULL
      AND json_extract(value,'$.shareType') IN ('friends','public')`,
      p.sync_space,
    )
      .map((d) => ({
        id: d.id,
        name: title(d),
        format: String(d.format || 'commander'),
        edited: Number(d.edited) || 0,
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
  function handle(user, body, accounts) {
    const { id } = user;
    touch(id);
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
    if (['request', 'accept', 'remove'].includes(op)) {
      if (!other || other.id === id) return fail(404, 'player');
      if (op === 'request' && !edge) {
        if (!accounts.limit('pg-request:' + id, 50, 86400000, Date.now()))
          return fail(429, 'limit');
        run('INSERT INTO friendships(sender,recipient) VALUES (?,?)', id, other.id);
      }
      if (op === 'accept') {
        if (edge?.recipient !== id) return fail(403, 'request');
        run('UPDATE friendships SET accepted=1 WHERE sender=? AND recipient=?', other.id, id);
      }
      if (op === 'remove' && edge)
        run('DELETE FROM friendships WHERE sender=? AND recipient=?', edge.sender, edge.recipient);
    } else if (['deck', 'comments', 'comment'].includes(op)) {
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
      if (op === 'comment') {
        const text = typeof body.message === 'string' ? body.message.trim() : '';
        if (!text || text.length > 1000) return fail(400, 'message');
        if (!accounts.limit('pg-post:' + id, 20, 60000, Date.now())) return fail(429, 'limit');
        run(
          'INSERT INTO deck_comments(owner,deck,author,message,posted,unread) VALUES (?,?,?,?,?,?)',
          owner.id,
          key,
          id,
          text,
          Date.now(),
          Number(id !== owner.id),
        );
      }
      if (owner.id === id)
        run('UPDATE deck_comments SET unread=0 WHERE owner=? AND deck=?', id, key);
      const comments = query(
        `SELECT coalesce(a.username,p.handle) AS name,c.message,c.posted FROM deck_comments c
        JOIN accounts a ON c.author=a.id JOIN players p ON p.account=a.id
        WHERE owner=? AND deck=? ORDER BY c.id DESC LIMIT 100`,
        owner.id,
        key,
      );
      return ok({ comments });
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
    const status = { me: person(me), pending, notices };
    if (op === 'status') return ok(status);
    const friends = [],
      incoming = [],
      outgoing = [];
    for (const row of query('SELECT * FROM friendships WHERE sender=? OR recipient=?', id, id)) {
      const p = query(player + ' AND a.id=?', row.sender === id ? row.recipient : row.sender)[0];
      if (!p) continue;
      if (row.accepted) friends.push({ ...person(p), seen: p.seen, decks: library(p) });
      else (row.recipient === id ? incoming : outgoing).push(person(p));
    }
    return ok({ ...status, friends, incoming, outgoing });
  }
  return { handle, touch };
}
