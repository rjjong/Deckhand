import { companionBoard, deckSlots, deckFormats } from './library.mjs';
import { printingId, sharedDeckColors, tileBracket } from './playgroup.mjs';
import { failure } from './federation-transport.mjs';

export const validDeckId = (id) => typeof id === 'string' && /^[A-Za-z0-9._:-]{1,160}$/.test(id);
const uuid = (value) => typeof value === 'string' && printingId(value) === value;
const label = (value, max = 250) =>
  typeof value === 'string' &&
  !!value.trim() &&
  value.length <= max * 2 &&
  Array.from(value).length <= max &&
  !/[\x00-\x1f\x7f]/.test(value);
const timestamp = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000;
const validBracket = (value) => Number.isInteger(value) && value >= 1 && value <= 5;
const maxCopies = 5000;
const boardNames = ['commander', 'main', 'sideboard', 'maybeboard', 'companion'];

function summary(id, deck) {
  const leaders = [deck.admiral, deck.partner].filter((c) => label(c?.name));
  const cards = Array.isArray(deck.cards) ? deck.cards : [];
  const sources = leaders.length ? leaders : cards;
  const cover = deck.cover && cards.find((c) => c?.name === deck.cover);
  const art = [
    deck.coverArt?.image,
    deck.coverArt?.key,
    ...[cover, ...leaders, cards[0]].flatMap((c) => [
      c?.id,
      c?.image_uris?.art_crop,
      c?.image_uris?.normal,
      c?.img,
    ]),
  ]
    .map((value) => typeof value === 'string' && printingId(value))
    .find(Boolean);
  return {
    id,
    name: label(deck.name) ? deck.name : null,
    format: label(deck.format, 64) ? deck.format.toLowerCase() : null,
    commanders: leaders.map((c) => c.name),
    colors: sources.some((c) => Array.isArray(c?.color_identity) || Array.isArray(c?.colors))
      ? sharedDeckColors(sources)
      : null,
    bracket: deck.format ? (tileBracket(deck) ?? null) : null,
    artworkId: art || null,
    updatedAt: timestamp(deck.updatedAt) ? deck.updatedAt : null,
  };
}

// Use the public deck-link schema, never an account record or the internal sharing payload.
function snapshot(deck) {
  const cards = new Map();
  let total = 0;
  for (const [card, section] of deckSlots(deck)) {
    if (!card) continue;
    if (!label(card.name) || ++total > maxCopies) throw failure(503);
    const board = section.toLowerCase() || 'main';
    const entry = {
      name: card.name,
      board,
      ...(uuid(card.id) && { scryfallId: card.id }),
      ...(uuid(card.oracle_id) && { oracleId: card.oracle_id }),
    };
    const key = JSON.stringify(entry);
    if (!cards.has(key)) cards.set(key, { ...entry, quantity: 0 });
    cards.get(key).quantity++;
  }
  return {
    name: label(deck.name) ? deck.name : 'Untitled deck',
    format: label(deck.format, 64) ? deck.format.toLowerCase() : 'commander',
    description: typeof deck.description === 'string' ? deck.description : '',
    ...(timestamp(deck.updatedAt) && { updated: new Date(deck.updatedAt).toISOString() }),
    cards: [...cards.values()],
  };
}

// Both queries check the owner and current visibility in the same read. Apply the limit
// after filtering so even a large number of newer private decks leaves no gaps.
export function readFriendDecks(db, owner, deckId) {
  const visible =
    " FROM sync_records WHERE code_hash=? AND record_key GLOB 'deck:*' AND value IS NOT NULL" +
    " AND json_extract(value,'$.shareType') IN ('friends','public')";
  if (deckId !== undefined) {
    const row = db.prepare('SELECT value' + visible + ' AND record_key=?').get(owner, deckId);
    return row ? snapshot(JSON.parse(row.value)) : null;
  }
  const rows = db
    .prepare(
      'SELECT record_key,value' +
        visible +
        " ORDER BY CAST(json_extract(value,'$.updatedAt') AS INTEGER) DESC,record_key LIMIT 80",
    )
    .all(owner);
  return {
    decks: rows
      .filter((row) => validDeckId(row.record_key))
      .map((row) => summary(row.record_key, JSON.parse(row.value))),
  };
}

function requirePeer(valid) {
  if (!valid) throw failure(502);
}
function shape(row, required, optional = []) {
  requirePeer(
    row &&
      typeof row === 'object' &&
      !Array.isArray(row) &&
      required.every((k) => Object.hasOwn(row, k)) &&
      Object.keys(row).every((k) => required.includes(k) || optional.includes(k)),
  );
}

// Map only validated, displayable fields to the local friend UI. Unknown formats
// must not fall through to Commander in the shared viewer.
export function peerDecks(reply) {
  shape(reply, ['decks']);
  requirePeer(Array.isArray(reply.decks) && reply.decks.length <= 80);
  const seen = new Set(),
    decks = [];
  for (const d of reply.decks) {
    shape(d, ['id', 'name', 'format', 'commanders', 'colors', 'bracket', 'artworkId', 'updatedAt'], ['shareType']);
    requirePeer(
      validDeckId(d.id) &&
        !seen.has(d.id) &&
        (d.name === null || label(d.name)) &&
        (d.format === null || label(d.format, 64)) &&
        (d.commanders === null ||
          (Array.isArray(d.commanders) &&
            d.commanders.length <= 2 &&
            d.commanders.every((c) => label(c)))) &&
        (d.colors === null || (typeof d.colors === 'string' && /^W?U?B?R?G?$/.test(d.colors))) &&
        (d.artworkId === null || uuid(d.artworkId)) &&
        (d.bracket === null || validBracket(d.bracket)) &&
        (d.shareType === undefined || d.shareType === 'friends' || d.shareType === 'public') &&
        (d.updatedAt === null || timestamp(d.updatedAt)),
    );
    seen.add(d.id);
    const format = d.format?.trim().toLowerCase();
    if (format && !deckFormats.has(format)) continue;
    decks.push({
      id: d.id,
      name: d.name || 'Untitled deck',
      format: format || 'unknown',
      edited: d.updatedAt ?? 0,
      colors: d.colors,
      bracket: d.bracket,
      shareType: d.shareType ?? 'friends',
      coverId: d.artworkId,
    });
  }
  return { decks: decks.sort((a, b) => b.edited - a.edited) };
}

export function peerDeck(reply, author) {
  shape(reply, ['name', 'format', 'description', 'cards'], ['updated', 'bracket']);
  requirePeer(
    label(reply.name) &&
      (reply.bracket == null || validBracket(reply.bracket)) &&
      label(reply.format, 64) &&
      typeof reply.description === 'string' &&
      Array.isArray(reply.cards) &&
      reply.cards.length <= maxCopies &&
      (reply.updated === undefined ||
        (typeof reply.updated === 'string' && Number.isFinite(Date.parse(reply.updated)))),
  );
  const format = reply.format.trim().toLowerCase();
  if (!deckFormats.has(format)) throw failure(404);
  const boards = new Map(boardNames.map((b) => [b, []]));
  let total = 0;
  for (const card of reply.cards) {
    shape(card, ['name', 'quantity', 'board'], ['scryfallId', 'oracleId']);
    requirePeer(
      label(card.name) &&
        boards.has(card.board) &&
        Number.isSafeInteger(card.quantity) &&
        card.quantity > 0 &&
        (card.scryfallId === undefined || uuid(card.scryfallId)) &&
        (card.oracleId === undefined || uuid(card.oracleId)),
    );
    total += card.quantity;
    requirePeer(total <= maxCopies);
    for (let i = 0; i < card.quantity; i++) boards.get(card.board).push(card.name);
  }
  const leaders = boards.get('commander'),
    companions = boards.get('companion');
  requirePeer(leaders.length <= 2 && companions.length <= 1);
  // Both existing viewers expect the designated companion to occupy one board slot.
  const cp = companions[0] ?? null;
  if (cp) boards.get(companionBoard({ format })).unshift(cp);
  return {
    payload: {
      n: reply.name,
      f: format,
      ...(validBracket(reply.bracket) && { bracket: reply.bracket }),
      ds: reply.description,
      by: author,
      a: leaders[0] ?? null,
      a2: leaders[1] ?? null,
      cp,
      c: boards.get('main'),
      m: boards.get('maybeboard'),
      s: boards.get('sideboard'),
    },
  };
}
