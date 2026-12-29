import { randomBytes, randomUUID } from 'node:crypto';

export function createAccountsStorage(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
      verified_at INTEGER, sync_space TEXT NOT NULL UNIQUE REFERENCES sync_links(code_hash),
      created_at INTEGER NOT NULL, username TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('bug', 'feedback')),
      message TEXT NOT NULL, version TEXT NOT NULL, created_at INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '', image BLOB
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sync_reports (
      id INTEGER PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      signature TEXT NOT NULL, created_at INTEGER NOT NULL,
      title TEXT NOT NULL, message TEXT, due INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sync_report_time ON sync_reports(created_at);
    CREATE TABLE IF NOT EXISTS account_sessions (
      token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      csrf TEXT NOT NULL, expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS account_session_owner ON account_sessions(account_id);
    CREATE TABLE IF NOT EXISTS android_push (
      session TEXT PRIMARY KEY REFERENCES account_sessions(token_hash) ON DELETE CASCADE,
      device TEXT UNIQUE NOT NULL, kinds TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS account_tokens (
      token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('verify','reset')), expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS account_limits (
      bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS account_legacy_claims (
      code_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id)
    ) STRICT;
  `);
  const transaction = (run) => {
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
  const hasUsername = () =>
    db.prepare('PRAGMA table_info(accounts)').all().some((column) => column.name === 'username');
  if (!hasUsername()) transaction(() => {
    if (!hasUsername()) db.exec('ALTER TABLE accounts ADD COLUMN username TEXT');
  });
  transaction(() => {
    if (!db.prepare('PRAGMA table_info(accounts)').all().some(column => column.name === 'google_sub'))
      db.exec('ALTER TABLE accounts ADD COLUMN google_sub TEXT');
    if (!db.prepare('PRAGMA table_info(feedback)').all().some(column => column.name === 'image'))
      db.exec('ALTER TABLE feedback ADD COLUMN image BLOB');
    if (!db.prepare('PRAGMA table_info(feedback)').all().some(column => column.name === 'title'))
      db.exec("ALTER TABLE feedback ADD COLUMN title TEXT NOT NULL DEFAULT ''");
    if (!db.prepare('PRAGMA table_info(accounts)').all().some(column => column.name === 'google_picture'))
      db.exec('ALTER TABLE accounts ADD COLUMN google_picture TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS account_google ON accounts(google_sub)');
  });
  const byGoogle = db.prepare('SELECT * FROM accounts WHERE google_sub = ?');
  const byEmail = db.prepare('SELECT * FROM accounts WHERE email = ?');
  const byId = db.prepare('SELECT * FROM accounts WHERE id = ?');
  const setUsername = db.prepare('UPDATE accounts SET username = ? WHERE id = ?');
  const deleteToken = db.prepare('DELETE FROM account_tokens WHERE token_hash = ?');
  const clean = db.prepare('DELETE FROM account_limits WHERE expires_at <= ?');
  return {
    byEmail: (email) => byEmail.get(email) || null,
    byId: (id) => byId.get(id) || null,
    byGoogle: (sub) => byGoogle.get(sub) || null,
    saveGooglePicture(id, sub, picture) {
      db.prepare('UPDATE accounts SET google_picture=? WHERE id=? AND google_sub=? AND google_picture IS NOT ?')
        .run(picture, id, sub, picture);
    },
    linkGoogle(id, sub) {
      return db.prepare('UPDATE OR IGNORE accounts SET google_sub = ? WHERE id = ? AND google_sub IS NULL').run(sub, id).changes === 1;
    },
    create(email, passwordHash, now, username = null, sub = null) {
      return transaction(() => {
        if (byEmail.get(email) || (sub && byGoogle.get(sub))) return null;
        const id = randomUUID(),
          space = randomBytes(32).toString('hex');
        db.prepare('INSERT INTO sync_links VALUES (?, 0, ?)').run(space, now);
        db.prepare(
          'INSERT INTO accounts (id, email, password_hash, sync_space, created_at, username, google_sub, verified_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        ).run(
          id,
          email,
          passwordHash,
          space,
          now,
          username,
          sub,
          sub ? now : null,
        );
        return byId.get(id);
      });
    },
    setUsername(id, username) {
      setUsername.run(username, id);
      return byId.get(id);
    },
    registerAndroid(user,device,kinds) {
      const session=db.prepare('SELECT token_hash FROM account_sessions WHERE account_id=? AND csrf=? AND expires_at>?')
        .get(user.id,user.csrf,Date.now());
      if (!session) return false;
      if (!kinds.length) db.prepare('DELETE FROM android_push WHERE session=?').run(session.token_hash);
      else db.prepare('INSERT OR REPLACE INTO android_push VALUES(?,?,?)')
        .run(session.token_hash,device,JSON.stringify(kinds));
      return true;
    },
    androidDevices(owner,kind) {
      return db.prepare(`SELECT device FROM android_push JOIN account_sessions ON session=token_hash
        WHERE account_id=? AND expires_at>? AND ? IN (SELECT value FROM json_each(kinds))`)
        .all(owner,Date.now(),kind).map(row=>row.device);
    },
    removeAndroid(device) {
      db.prepare('DELETE FROM android_push WHERE device=?').run(device);
    },
    session(hash, now) {
      return (
        db
          .prepare(
            `SELECT a.*, s.csrf FROM account_sessions s JOIN accounts a
        ON a.id = s.account_id WHERE s.token_hash = ? AND s.expires_at > ?`,
          )
          .get(hash, now) || null
      );
    },
    addSession(hash, userId, csrf, expiresAt) {
      db.prepare('DELETE FROM account_sessions WHERE expires_at <= ?').run(Date.now());
      db.prepare('INSERT INTO account_sessions VALUES (?, ?, ?, ?)').run(
        hash,
        userId,
        csrf,
        expiresAt,
      );
    },
    removeSession(hash) {
      db.prepare('DELETE FROM account_sessions WHERE token_hash = ?').run(hash);
    },
    addToken(hash, userId, kind, expiresAt) {
      db.prepare('DELETE FROM account_tokens WHERE expires_at <= ?').run(Date.now());
      db.prepare('INSERT INTO account_tokens VALUES (?, ?, ?, ?)').run(
        hash,
        userId,
        kind,
        expiresAt,
      );
    },
    removeToken(hash) {
      deleteToken.run(hash);
    },
    token(hash, kind, now) {
      return (
        db
          .prepare(
            'SELECT * FROM account_tokens WHERE token_hash = ? AND kind = ? AND expires_at > ?',
          )
          .get(hash, kind, now) || null
      );
    },
    consumeToken(hash, kind, now, passwordHash) {
      return transaction(() => {
        const token = this.token(hash, kind, now);
        if (!token) return false;
        if (kind === 'reset') {
          db.prepare(
            'UPDATE accounts SET password_hash = ?, verified_at = coalesce(verified_at, ?) WHERE id = ?',
          ).run(passwordHash, now, token.account_id);
          db.prepare('DELETE FROM account_sessions WHERE account_id = ?').run(token.account_id);
          // A password change invalidates every outstanding recovery link.
          db.prepare('DELETE FROM account_tokens WHERE account_id = ?').run(token.account_id);
        } else {
          db.prepare('UPDATE accounts SET verified_at = coalesce(verified_at, ?) WHERE id = ?').run(
            now,
            token.account_id,
          );
          db.prepare("DELETE FROM account_tokens WHERE account_id = ? AND kind = 'verify'").run(
            token.account_id,
          );
        }
        return true;
      });
    },
    addFeedback(accountId, {kind, title, message, version, image = null}) {
      db.prepare('INSERT INTO feedback (account_id, kind, title, message, version, created_at, image) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(accountId, kind, title, message, version, Date.now(), image);
    },
    queueSyncReport(accountId, {signature, title, message}, now) {
      return transaction(() => {
        const since = now - 3600000;
        // Bound mail volume per failure, player and deployment, independently
        // of the quota for manually submitted feedback.
        if (db.prepare('SELECT 1 FROM sync_reports WHERE account_id=? AND signature=? AND created_at>?')
          .get(accountId,signature,since)) return false;
        if (db.prepare('SELECT count(*) AS n FROM sync_reports WHERE created_at>? AND account_id=?')
          .get(since,accountId).n >= 6 ||
          db.prepare('SELECT count(*) AS n FROM sync_reports WHERE created_at>?').get(since).n >= 60) return false;
        db.prepare('INSERT INTO sync_reports(account_id,signature,created_at,title,message,due) VALUES(?,?,?,?,?,?)')
          .run(accountId,signature,now,title,message,now);
        return true;
      });
    },
    nextSyncReport(now) {
      db.prepare('DELETE FROM sync_reports WHERE created_at<=? OR (message IS NULL AND created_at<=?)')
        .run(now-86400000,now-3600000);
      return db.prepare('SELECT id,title,message,attempts FROM sync_reports WHERE message IS NOT NULL AND due<=? ORDER BY due,id LIMIT 1').get(now);
    },
    finishSyncReport(id, retryAt) {
      if (retryAt) db.prepare('UPDATE sync_reports SET attempts=attempts+1,due=? WHERE id=?').run(retryAt,id);
      else db.prepare('UPDATE sync_reports SET message=NULL WHERE id=?').run(id);
    },
    limit(key, maximum, windowMs, now) {
      clean.run(now);
      const found = db.prepare('SELECT * FROM account_limits WHERE bucket = ?').get(key);
      if (found && found.attempts >= maximum) return false;
      db.prepare(
        `INSERT INTO account_limits VALUES (?, 1, ?) ON CONFLICT(bucket)
        DO UPDATE SET attempts = attempts + 1`,
      ).run(key, now + windowMs);
      return true;
    },
    deleteAccount(userId) {
      return transaction(() => {
        const account = byId.get(userId);
        if (!account) return false;
        const legacy = db.prepare('SELECT code_hash FROM account_legacy_claims WHERE account_id = ?').all(userId);
        db.prepare('DELETE FROM account_legacy_claims WHERE account_id = ?').run(userId);
        // Sessions, feedback and verification/reset tokens cascade from the account.
        db.prepare('DELETE FROM accounts WHERE id = ?').run(userId);
        for (const hash of [account.sync_space, ...legacy.map(row => row.code_hash)]) {
          if (db.prepare('SELECT 1 FROM accounts WHERE sync_space = ?').get(hash)) continue;
          db.prepare('DELETE FROM library_receipts WHERE code_hash = ?').run(hash);
          db.prepare('DELETE FROM sync_records WHERE code_hash = ?').run(hash);
          db.prepare('DELETE FROM sync_links WHERE code_hash = ?').run(hash);
        }
        return true;
      });
    },
    claimLegacy(hash, userId) {
      return transaction(() => {
        const owner = db
          .prepare('SELECT account_id FROM account_legacy_claims WHERE code_hash = ?')
          .get(hash);
        if (owner) return owner.account_id === userId;
        if (!db.prepare('SELECT 1 FROM sync_links WHERE code_hash = ?').get(hash)) return false;
        const account = byId.get(userId);
        const max = db
          .prepare('SELECT revision FROM sync_links WHERE code_hash = ?')
          .get(account.sync_space).revision;
        db.prepare(
          `INSERT INTO sync_records SELECT ?, record_key, changed_at, ?, value FROM sync_records WHERE code_hash = ?
          ON CONFLICT(code_hash, record_key) DO UPDATE SET changed_at=excluded.changed_at,
          revision=excluded.revision,value=excluded.value WHERE excluded.changed_at > sync_records.changed_at`,
        ).run(account.sync_space, max + 1, hash);
        const bytes = db
          .prepare(
            'SELECT coalesce(sum(length(cast(value AS BLOB)) + length(record_key) + 80),0) AS n FROM sync_records WHERE code_hash = ?',
          )
          .get(account.sync_space).n;
        if (bytes > 60_000_000) throw Object.assign(new Error('size'), { status: 413 });
        db.prepare('UPDATE sync_links SET revision = ? WHERE code_hash = ?').run(
          max + 1,
          account.sync_space,
        );
        db.prepare('INSERT INTO account_legacy_claims VALUES (?, ?)').run(hash, userId);
        return true;
      });
    },
  };
}
