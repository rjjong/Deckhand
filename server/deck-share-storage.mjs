import { createHash, randomBytes } from 'node:crypto';

export function createDeckShareStorage(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS deck_shares (
      id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, snapshot TEXT NOT NULL
    ) STRICT;
  `);
  const insert = db.prepare(
    'INSERT INTO deck_shares (id, digest, snapshot) VALUES (?, ?, ?) ON CONFLICT(digest) DO NOTHING',
  );
  const findId = db.prepare('SELECT id FROM deck_shares WHERE digest = ?');
  const findSnapshot = db.prepare('SELECT snapshot FROM deck_shares WHERE id = ?');
  return {
    save(payload) {
      const snapshot = JSON.stringify(payload);
      const digest = createHash('sha256').update(snapshot).digest('hex');
      const id = randomBytes(16).toString('base64url');
      insert.run(id, digest, snapshot);
      return findId.get(digest).id;
    },
    get(id) {
      const row = findSnapshot.get(id);
      return row ? JSON.parse(row.snapshot) : null;
    },
  };
}
