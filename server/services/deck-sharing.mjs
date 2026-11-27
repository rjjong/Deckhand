import { createHash } from 'node:crypto';
import QRCode from 'qrcode';

export const DECK_SHARE_ID = /^[A-Za-z0-9_-]{22}$/;

const isCardName = (value) => typeof value === 'string' && !!value.trim();

export async function publishDeckShare(body, req, { storage, accounts, env }) {
  const { n, a, a2, c, m, cp, p, ds, wr, f } = body;
  if (
    !isCardName(n) ||
    !Array.isArray(c) ||
    !c.every(isCardName) ||
    !Array.isArray(m) ||
    !m.every(isCardName) ||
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
  const record = {
    n,
    a: a ?? null,
    a2: a2 ?? null,
    c,
    m,
    cp: cp ?? null,
    p: p ?? '',
    ds: ds ?? '',
    wr: Number.isSafeInteger(wr?.w) && Number.isSafeInteger(wr?.l) ? { w: wr.w, l: wr.l } : null,
    f: f ?? 'commander',
    by: user?.verified_at ? user.username || '' : '',
  };
  const id = storage.deckShares.save(record);
  const url = new URL('/?deck=s' + id, origin.origin).href;
  const qrCode = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', width: 256, margin: 4 });
  return { status: 200, json: { ok: true, url, qrCode, by: record.by } };
}
