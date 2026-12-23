import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const file = directory => join(directory, 'printing-history.sqlite');

// Run in the catalog refresh process. Seed from both dates of the existing
// download and never publish a partial day to readers.
export function archivePrices(directory, day, lines, previous) {
  if (!day) return;
  const db = new DatabaseSync(file(directory));
  try {
    db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS prices (
        printing TEXT, day TEXT, regular INTEGER, foil INTEGER,
        PRIMARY KEY(printing, day)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS prices_day ON prices(day);
      BEGIN IMMEDIATE;`);
    const exists = db.prepare('SELECT 1 FROM prices WHERE day=? LIMIT 1');
    const insert = db.prepare('INSERT OR REPLACE INTO prices VALUES(?,?,?,?)');
    for (const [date, index] of [[previous, 3], [day, 1]]) {
      if (!date || exists.get(date)) continue;
      for (const line of lines) {
        const fields = line.split('\t');
        const regular = Number(fields[index]), foil = Number(fields[index+1]);
        if (regular || foil) insert.run(fields[0], date, regular, foil);
      }
    }
    db.prepare("DELETE FROM prices WHERE day < date(?, '-29 days')").run(day);
    db.exec('COMMIT');
  } finally { db.close(); }
}

export function printingHistory(directory, id, today = new Date().toISOString().slice(0,10)) {
  if (!existsSync(file(directory))) return [];
  const db = new DatabaseSync(file(directory), {readOnly:true});
  try {
    return db.prepare(`SELECT day,regular,foil FROM prices
      WHERE printing=? AND day BETWEEN date(?, '-29 days') AND ? ORDER BY day`).all(id,today,today);
  } finally { db.close(); }
}
