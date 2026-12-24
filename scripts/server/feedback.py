"""List the latest Deckhand reports from the private server database."""
import json
import sqlite3

with sqlite3.connect("file:/srv/deckhand/data/deckhand.sqlite?mode=ro", uri=True) as db:
    db.row_factory = sqlite3.Row
    reports = db.execute("""
        SELECT f.id, datetime(f.created_at / 1000, 'unixepoch') AS utc,
               f.kind, f.title, f.version, a.email, f.message, length(f.image) AS image_bytes
        FROM feedback f JOIN accounts a ON a.id = f.account_id
        ORDER BY f.id DESC LIMIT 50
    """)
    for report in reports:
        print(json.dumps(dict(report), ensure_ascii=False))
