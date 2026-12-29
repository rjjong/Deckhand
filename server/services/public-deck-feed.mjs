import { deckFormats } from './library.mjs';
import { printingId } from './playgroup.mjs';
import { peerDeck } from './federation-decks.mjs';
import { failure } from './federation-transport.mjs';

const publicId = /^[a-f0-9]{32}$/;
const remoteCursor = /^\d{1,9}\.\d{1,15}$/;
const text = (s, max = 250) =>
  typeof s === 'string' && s.trim() && s.length <= max && !/[\x00-\x1f\x7f]/.test(s)
    ? s.trim()
    : '';
const identity = (s) =>
  typeof s === 'string' && /^[WUBRGC]{0,5}$/.test(s)
    ? [...'WUBRG'].filter((c) => s.includes(c)).join('')
    : null;
const normalized = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const peerHandle = (row) => {
  // Only an explicit account identifier on the server's envelope is trusted.
  // Names and the contents of a player-created deck cannot establish identity.
  const id = row.handle ?? row.pid;
  return typeof id === 'string' && /^[0-9a-f]{16}(?:@deckhand)?$/.test(id)
    ? id.slice(0, 16) + '@deckhand'
    : '';
};
function tile(row) {
  const format = text(row?.fmt, 64).toLowerCase();
  const bracket = row?.bracket ?? row?.b;
  if (
    !deckFormats.has(format) ||
    typeof row.id !== 'string' ||
    !publicId.test(row.id) ||
    !text(row.n)
  )
    return null;
  return {
    id: 'stef-' + row.id,
    name: text(row.n),
    author: text(row.by) || 'Deckhand player',
    format,
    colors: identity(row.ci),
    coverId: typeof row.img === 'string' ? printingId(row.img) : undefined,
    likes: Number.isSafeInteger(row.likes) && row.likes >= 0 ? row.likes : 0,
    bracket: Number.isInteger(bracket) && bracket >= 1 && bracket <= 5 ? bracket : undefined,
  };
}
function matches(row, deck, search, { format, color, since, completion }) {
  if (format && deck.format !== format) return false;
  if (color) {
    if (deck.colors === null) return false;
    if (/^[1-5]$/.test(color)) {
      if (deck.colors.length !== Number(color)) return false;
    } else if (deck.colors !== identity(color)) return false;
  }
  // Do not infer publication dates or card counts from an opaque sequence number.
  if (since && !(Number.isSafeInteger(row.createdAt) && row.createdAt >= since)) return false;
  if (completion !== 'all' && row.completion !== completion) return false;
  return normalized([deck.name, text(row.cmdr), deck.author].join('\n')).includes(
    normalized(search),
  );
}

async function remotePage(request, cur, after, liked, search, filters) {
  if (!request) return { decks: [] };
  const params = { sort: liked ? 'likes' : 'new' };
  if (cur) params.cur = cur;
  if (filters.format) params.fmt = filters.format;
  const result = await request('', params);
  if (!result?.ok || !Array.isArray(result.decks) || result.decks.length > 24) throw failure(502);
  const start = after ? result.decks.findIndex((d) => d?.id === after) + 1 : 0;
  const decks = [];
  for (const row of result.decks.slice(start)) {
    const d = tile(row);
    if (d && matches(row, d, search, filters)) decks.push(d);
  }
  return {
    decks,
    next:
      typeof result.next === 'string' && remoteCursor.test(result.next) && cur !== result.next
        ? result.next
        : '',
  };
}

// One public feed, with independent positions. Stef's server returns publication
// order but no timestamps, so interleave chronological streams. Likes are comparable.
export async function publicFeed(index, request, cursor, liked, search, filters) {
  const pair = /^d~([^~]*)~((?:\d{1,9}\.\d{1,15})?)~([a-f0-9]{32})?$/.exec(cursor);
  const [local, cur, after] = pair ? [pair[1], pair[2], pair[3]] : [cursor, '', ''];
  if (
    local &&
    !(pair && local === '-') &&
    !(liked ? /^\d{1,15}\.[1-9]\d{0,14}$/ : /^[1-9]\d{0,14}$/).test(local)
  )
    throw failure(400);
  const [likes, seq] = liked
    ? local
      ? local.split('.').map(Number)
      : [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]
    : [null, Number(local) || Number.MAX_SAFE_INTEGER];
  const home =
    local === '-' ? { decks: [], next: null } : index.list(seq, likes, search, filters);
  // A local-only continuation follows an already exhausted peer. A peer outage
  // must never hide the local cards or prevent Moxfield fallback.
  const peer =
    cursor && !pair
      ? { decks: [] }
      : await remotePage(request, cur, after, liked, search, filters).catch(() => ({ decks: [] }));
  const decks = [];
  let i = 0,
    j = 0;
  while (decks.length < 12 && (i < home.decks.length || j < peer.decks.length)) {
    const a = home.decks[i],
      b = peer.decks[j];
    if (!b && peer.next && liked) break;
    if (!a || (b && (liked ? b.likes > a.likes : j < i))) decks.push(peer.decks[j++]);
    else decks.push(home.decks[i++]);
  }
  const localNext = i < home.decks.length ? (i ? home.positions[i - 1] : local) : home.next;
  const remaining = j < peer.decks.length;
  const next =
    remaining || peer.next
      ? [
          'd',
          localNext ?? '-',
          remaining ? cur : peer.next,
          remaining ? (j ? peer.decks[j - 1].id.slice(5) : after) : '',
        ].join('~')
      : localNext;
  return { decks, next };
}

// Translate Stef's public viewer format into the same validated snapshot used
// by the signed routes. Games, notes, logs and other unknown fields stay out.
export async function publicPeerDeck(request, reference) {
  const id = reference.slice(5);
  if (!request || !publicId.test(id)) throw failure(404);
  const reply = await request(id);
  const d = reply?.deck;
  if (!reply?.ok || reply.id !== id || !d) throw failure(404);
  const x = d.x || {};
  const format = text(d.fk || x.f || d.fmt, 64).toLowerCase();
  if (!deckFormats.has(format)) throw failure(404);
  const name = text(d.name || x.n),
    by = text(reply.by);
  const cards = [];
  const add = (name, board, quantity = 1) => cards.push({ name, board, quantity });
  if (Array.isArray(d.fc) && d.fc.length) {
    for (const c of d.fc) add(c.n, c.b || 'main', c.q);
  } else if (Array.isArray(x.c)) {
    for (const n of [x.a, x.a2]) if (n) add(n, 'commander');
    for (const n of x.c) add(n, 'main');
    let companion = x.cp;
    for (const [list, board] of [
      [x.m, 'maybeboard'],
      [x.s, 'sideboard'],
    ]) {
      if (list != null && !Array.isArray(list)) throw failure(502);
      for (const n of list || []) {
        if (companion && n === companion) {
          add(n, 'companion');
          companion = null;
        } else add(n, board);
      }
    }
    if (companion) add(companion, 'companion');
  } else if (Array.isArray(d.groups)) {
    for (const c of d.leaders || []) add(c.n, 'commander', c.q);
    for (const group of d.groups) for (const c of group.cards) add(c.n, 'main', c.q);
    for (const c of d.maybe || []) add(c.n, 'maybeboard', c.q);
  } else throw failure(502);
  const description = typeof d.desc === 'string' ? d.desc : typeof x.ds === 'string' ? x.ds : '';
  const { payload } = peerDeck({ name, format, description, cards, bracket: reply.bracket ?? reply.b }, by);
  return {
    payload,
    handle: peerHandle(reply),
    current: tile({
      id,
      n: name,
      fmt: format,
      ci: d.ci,
      img: d.leaders?.[0]?.img,
      bracket: payload.bracket,
      by,
      likes: reply.likes,
    }),
  };
}

export async function peerCreator(request, reference) {
  const { payload, handle, current } = await publicPeerDeck(request, reference);
  if (!payload.by) throw failure(404);
  const rows = [];
  let cur = '';
  // Some versions provide only a display name. Label those results as a name
  // search, never as a verified identity or as an existing friendship.
  for (let page = 0; page < 4; page++) {
    const result = await request('', { q: payload.by, cur });
    if (!result?.ok || !Array.isArray(result.decks) || result.decks.length > 24) throw failure(502);
    rows.push(...result.decks);
    if (typeof result.next !== 'string' || !remoteCursor.test(result.next) || cur === result.next)
      break;
    cur = result.next;
  }
  const owner = handle || peerHandle(rows.find((row) => row?.id === reference.slice(5)) || {});
  const decks = new Map();
  for (const row of rows) {
    const d = tile(row);
    if (!d || (owner ? peerHandle(row) !== owner : d.author !== payload.by)) continue;
    decks.set(d.id, d);
  }
  if (current && !decks.has(reference)) decks.set(reference, current);
  return {
    name: payload.by,
    handle: owner,
    publicOnly: true,
    remote: true,
    decks: [...decks.values()].slice(0, 80).map((d) => ({ ...d, shareType: 'public' })),
  };
}
