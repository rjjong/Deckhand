import { createHash } from 'node:crypto';
import QRCode from 'qrcode';
import syncRecords from '../../shared/sync-records.cjs';

export const DECK_SHARE_ID = /^[A-Za-z0-9_-]{22}$/;

const isCardName = (value) => typeof value === 'string' && !!value.trim();

export async function publishDeckShare(body, req, { storage, accounts, env }) {
  const { n, a, a2, c, m, s, cp, p, ds, wr, f } = body;
  if (
    !isCardName(n) ||
    !Array.isArray(c) ||
    !c.every(isCardName) ||
    !Array.isArray(m) ||
    !m.every(isCardName) ||
    (s != null && (!Array.isArray(s) || !s.every(isCardName))) ||
    ![a, a2, cp].every((name) => name == null || isCardName(name)) ||
    ![p, ds, f].every((value) => value == null || typeof value === 'string')
  )
    return { status: 400, json: { ok: false, error: 'deck' } };

  const user = accounts.session(req);
  const owner = user?.verified_at ? user.id : accounts.clientIp(req);
  const bucket = 'deck-share:' + createHash('sha256').update(owner).digest('hex');
  if (!storage.accounts.limit(bucket, 40, 3600000, Date.now()))
    return { status: 429, json: { ok: false, error: 'rate_limited' } };

  const origin = new URL(req.headers.origin || env.PUBLIC_URL || 'http://' + req.headers.host);
  if (!['http:', 'https:'].includes(origin.protocol))
    return { status: 400, json: { ok: false, error: 'origin' } };
  const houseRules = syncRecords.normalizeDeckHouseRules(body.houseRules);
  const journal = syncRecords.sharedDeckChanges(body.journal);
  const record = {
    ...(journal.length ? { journal } : {}),
    n,
    a: a ?? null,
    a2: a2 ?? null,
    c,
    m,
    ...(Array.isArray(s) ? { s } : {}),
    cp: cp ?? null,
    p: p ?? '',
    ds: ds ?? '',
    ...(isCardName(body.cover) && [a, a2, ...c, ...m, ...(s || [])].includes(body.cover)
      ? { cover: body.cover } : {}),
    ...(f === 'commander' && Number.isInteger(body.bracket) && body.bracket >= 1 && body.bracket <= 5
      ? { bracket: body.bracket } : {}),
    wr: Number.isSafeInteger(wr?.w) && Number.isSafeInteger(wr?.l) ? { w: wr.w, l: wr.l } : null,
    f: f ?? 'commander',
    ...(Object.keys(houseRules).length ? { houseRules } : {}),
    by: user?.verified_at ? user.username || '' : '',
    ...(user?.verified_at && { creator: storage.playgroup.creatorHandle(user.id) }),
  };
  const id = storage.deckShares.save(record);
  const url = new URL('/share?deck=s' + id, origin.origin).href;
  const qrCode = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', width: 256, margin: 4 });
  return { status: 200, json: { ok: true, url, qrCode, by: record.by } };
}
