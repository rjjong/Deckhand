import records from '../shared/sync-records.cjs';
import { personalTradeCount } from './services/library-trade.mjs';

const PAGE_BYTES = 3_500_000;
const SPACE_BYTES = 60_000_000;

export function createSyncStorage(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_links (
      code_hash TEXT PRIMARY KEY,
      revision INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sync_records (
      code_hash TEXT NOT NULL REFERENCES sync_links(code_hash),
      record_key TEXT NOT NULL,
      changed_at REAL NOT NULL,
      revision INTEGER NOT NULL,
      value TEXT,
      PRIMARY KEY (code_hash, record_key)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS library_receipts (
      code_hash TEXT NOT NULL REFERENCES sync_links(code_hash),
      request_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      PRIMARY KEY (code_hash, request_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sync_records_revision ON sync_records(code_hash, revision, record_key);
  `);
  const receipt = db.prepare('SELECT revision FROM library_receipts WHERE code_hash = ? AND request_id = ?');
  const acknowledge = db.prepare('INSERT INTO library_receipts VALUES (?, ?, ?)');
  const link = db.prepare('SELECT revision FROM sync_links WHERE code_hash = ?');
  const create = db.prepare('INSERT OR IGNORE INTO sync_links VALUES (?, 0, ?)');
  const current = db.prepare(
    'SELECT changed_at AS t, value AS v FROM sync_records WHERE code_hash = ? AND record_key = ?',
  );
  const put = db.prepare(`INSERT INTO sync_records VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(code_hash, record_key) DO UPDATE SET changed_at=excluded.changed_at,
    revision=excluded.revision, value=excluded.value`);
  const revision = db.prepare('UPDATE sync_links SET revision = ? WHERE code_hash = ?');
  const size = db.prepare(
    'SELECT coalesce(sum(coalesce(length(cast(value AS BLOB)), 0) + length(record_key) + 80), 0) AS bytes FROM sync_records WHERE code_hash = ?',
  );
  const page = db.prepare(`SELECT record_key AS k, changed_at AS t, revision AS r, value AS v
    FROM sync_records WHERE code_hash = ? AND revision > ? AND revision <= ?
    AND (revision > ? OR (revision = ? AND record_key > ?)) ORDER BY revision, record_key`);
  const libraryRows = db.prepare(`SELECT record_key AS k, value AS v FROM sync_records
    WHERE code_hash = ? AND value IS NOT NULL AND
    (record_key IN ('globalTags','trade') OR record_key GLOB 'saved-game:*' OR record_key GLOB 'collection-trend:*:__col%3Aall' OR record_key GLOB 'want:*' OR record_key GLOB 'want-exclude:*' OR record_key GLOB 'deck:*' OR record_key GLOB 'binder:*' OR record_key GLOB 'collection-item:*')`);
  const transaction = (run) => {
    // Paired Playgroup exchanges wrap both library edits in one transaction.
    if (db.isTransaction) return run();
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = run();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  return {
    transaction,
    create(hash) {
      return create.run(hash, Date.now()).changes > 0;
    },
    tradeRooms(hash) {
      return db.prepare(`SELECT count(*) AS n FROM friend_trades t JOIN accounts a
        ON a.id=t.first OR a.id=t.second WHERE a.sync_space=?
        AND json_extract(t.data,'$.state') IN ('pending','active')`).get(hash).n;
    },
    probe(hash) {
      return link.get(hash)?.revision ?? null;
    },
    // Apply library operations to the original records inside one SQLite transaction.
    // The revision precondition also prevents a retried POST from adding twice.
    applied(hash, id) {
      return !!id && !!receipt.get(hash, id);
    },
    library(hash, expected, edit, requestId) {
      return transaction(() => {
        let rev = link.get(hash)?.revision;
        if (rev == null) throw Object.assign(new Error('missing'), { status: 404 });
        const replay = requestId && receipt.get(hash, requestId);
        if (replay) edit = null;
        if (edit && expected !== rev) throw Object.assign(new Error('refresh'), { status: 409 });
        if (!edit && !replay && expected === rev) return { rev };
        const rows = new Map();
        for (const { k, v } of libraryRows.iterate(hash)) {
          try { rows.set(k, JSON.parse(v)); }
          catch (error) { if (k !== 'globalTags' && k !== 'trade') throw error; rows.set(k, null); }
        }
        if (edit) {
          const changes = edit(rows);
          rev++;
          for (const [key, data] of changes) {
            const value = data === null ? null : JSON.stringify(data);
            if (value === null ? !records.syncRecordAllowed(key) : (!records.syncRecordValid(key, value) || Buffer.byteLength(value) > 16000000))
              throw Object.assign(new Error('change'), { status: 400 });
            const t = Math.max(Date.now(), (current.get(hash, key)?.t || 0) + 1);
            put.run(hash, key, t, rev, value);
          }
          if (size.get(hash).bytes > SPACE_BYTES)
            throw Object.assign(new Error('size'), { status: 413 });
          revision.run(rev, hash);
          if (requestId) acknowledge.run(hash, requestId, rev);
        }
        return { rev, rows };
      });
    },
    migrate(hash, document) {
      return transaction(() => {
        if (link.get(hash)) return;
        create.run(hash, Date.now());
        let rev = Math.max(1, Number(document.rev) || 0);
        for (const [key, entry] of Object.entries(document.keys || {})) {
          if (!entry || !Number.isFinite(entry.t)) continue;
          const projected = records.syncRecordAllowed(key)
            ? { [key]: entry.v }
            : records.SYNC_SOURCES.includes(key) && !entry.del
              ? records.syncProjectStorage(key, entry.v)
              : {};
          for (const [name, value] of Object.entries(projected)) {
            if (!entry.del && !records.syncRecordValid(name, value)) continue;
            const old = current.get(hash, name);
            if (!old || entry.t > old.t)
              put.run(hash, name, entry.t, rev, entry.del ? null : value);
          }
        }
        revision.run(rev, hash);
      });
    },
    exchange(hash, { since, changes, after }) {
      return transaction(() => {
        const found = link.get(hash);
        if (!found) return null;
        let rev = found.revision;
        const rejected = Object.create(null);
        for (const [key, change] of Object.entries(changes)) {
          const old = current.get(hash, key);
          if (old && change.t <= old.t) {
            rejected[key] = old.v === null ? { t: old.t, del: 1 } : { t: old.t, v: old.v };
            continue;
          }
          if (key === 'trade' && !change.del) {
            let draft;
            try { draft = JSON.parse(change.v); }
            catch { throw Object.assign(new Error('trade'), { status: 400 }); }
            if ((draft?.drafts?.length || 0) > 3 || personalTradeCount(draft) + this.tradeRooms(hash) > 4)
              throw Object.assign(new Error('limit'), { status: 423 });
          }
          put.run(hash, key, change.t, found.revision + 1, change.del ? null : change.v);
          rev = found.revision + 1;
        }
        if (size.get(hash).bytes > SPACE_BYTES)
          throw Object.assign(new Error('size'), { status: 413 });
        if (rev !== found.revision) revision.run(rev, hash);
        // A pagination cursor retains its original high-water mark even if
        // another device writes while the following pages are being read.
        const until = after ? after.until : rev;
        if (since > rev || until > rev || until < since)
          throw Object.assign(new Error('revision'), { status: 409 });
        const out = Object.create(null);
        let bytes = 0,
          last,
          more = null;
        const cursor = after || { r: since, k: '' };
        for (const row of page.iterate(hash, since, until, cursor.r, cursor.r, cursor.k)) {
          const item = row.v === null ? { t: row.t, del: 1 } : { t: row.t, v: row.v };
          const length = Buffer.byteLength(JSON.stringify(item)) + Buffer.byteLength(row.k) + 8;
          if (bytes && bytes + length > PAGE_BYTES) {
            more = { r: last.r, k: last.k, until };
            break;
          }
          out[row.k] = item;
          bytes += length;
          last = row;
        }
        return { rev: until, changes: out, current: rejected, more };
      });
    },
  };
}
