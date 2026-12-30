import { autoBinder, configureBinder } from './library-binders.mjs';
import { gameList, saveGame } from './library-games.mjs';
import { editTrade, tradeSnapshot } from './library-trade.mjs';
import { randomUUID } from 'node:crypto';
import playing from '../../shared/playing.cjs';
import records from '../../shared/sync-records.cjs';

const formats = new Set([
  'commander',
  'paupercommander',
  'predh',
  'duel',
  'standard',
  'pauper',
  'modern',
  'legacy',
  'vintage',
]);
const uuid = /[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i;
function check(condition, message = 'request', status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}
const { playingNameKey: keyOf, allocatePlayingCopies } = playing;
export const basic = (card) =>
  /\bBasic\b.*\bLand\b/.test(card.type_line || '') ||
  /^(snow-covered )?(plains|island|swamp|mountain|forest|wastes)$/i.test(card.name);

function companionBoard(deck) {
  return ['commander','duel','predh','paupercommander'].includes((deck.format || 'commander').toLowerCase()) ? 'maybeboard' : 'sideboard';
}
function companionSlot(deck) {
  if (!deck.companion) return;
  const preferred=companionBoard(deck);
  const other=preferred==='maybeboard' ? 'sideboard' : 'maybeboard';
  return deck[preferred]?.find(c=>c?.name===deck.companion) || deck[other]?.find(c=>c?.name===deck.companion);
}
export { slots as deckSlots, formats as deckFormats, companionBoard };
function* slots(deck) {
  const companion = companionSlot(deck);
  yield [deck.admiral, 'Commander'];
  yield [deck.partner, 'Commander'];
  for (const [field, section] of [
    ['cards', ''],
    ['sideboard', 'Sideboard'],
    ['maybeboard', 'Maybeboard'],
  ])
    for (const card of deck[field] || []) {
      if (companion && card === companion) {
        yield [card, 'Companion'];
      } else yield [card, section];
    }
}

function timestamp(value) {
  const ms = typeof value === 'string' && !Number.isFinite(Number(value)) ? Date.parse(value) : Number(value);
  return Number.isSafeInteger(ms) && ms > 0 ? ms : 0;
}

// Android edits mutate slots in place. Snapshot only the affected deck before
// the transaction and record its net changes, including bulk board transfers.
function slotCounts(deck) {
  const counts = new Map();
  for (const [card, board] of slots(deck)) {
    if (!card?.name) continue;
    const key = JSON.stringify([card.name, card.id, board, !!card.proxy, !!card._foilPick]);
    const entry = counts.get(key) || { name: card.name, id: card.id, board, qty: 0 };
    entry.qty++;
    counts.set(key, entry);
  }
  return counts;
}

function recordChanges(deck, before) {
  const after = slotCounts(deck);
  const changes = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const delta = (after.get(key)?.qty || 0) - (before.get(key)?.qty || 0);
    if (!delta) continue;
    const { name, id, board } = after.get(key) || before.get(key);
    const verb = delta > 0 ? 'Added' : 'Removed';
    const where = board ? (delta > 0 ? ' to ' : ' from ') + board : '';
    // A summary is not a reversible web edit. Use the existing bulk journal type.
    changes.push({ type: 'bulk', ts: Date.now(), id: randomUUID(), card: { name, id },
      name: verb + ' ' + Math.abs(delta) + ' × ' + name + where });
  }
  if (changes.length) deck.changelog = changes.concat(Array.isArray(deck.changelog) ? deck.changelog : []).slice(0, 300);
}

function wantKey(name) {
  return 'want:' + encodeURIComponent(name);
}
function tagsFor(rows) {
  const tags = rows.get('globalTags');
  return tags && typeof tags === 'object' && !Array.isArray(tags) ? tags : {};
}
// These are historical labels in the owner's log. They never grant access to
// another player's deck and do not contain the friend's cards or share token.
function gameParticipants(game, strict = false) {
  const valid = value => typeof value === 'string' && value.trim() && value.length <= 256;
  const players = Array.isArray(game.participants) ? game.participants : [];
  const participants = [];
  const seen = new Set();
  for (const p of players.slice(0, 7)) {
    if (!valid(p?.handle) || !valid(p.name) || seen.has(p.handle)) continue;
    const player = { handle: p.handle, name: p.name };
    if (valid(p.deckId) && valid(p.deckName)) {
      player.deckId = p.deckId;
      player.deckName = p.deckName;
    } else if (strict) check(p.deckId == null && p.deckName == null);
    participants.push(player);
    seen.add(p.handle);
  }
  const winner = game.res === 'L' && seen.has(game.winner) ? game.winner : null;
  if (strict) {
    check(game.participants == null || Array.isArray(game.participants));
    check(participants.length === players.length && participants.length < game.pod);
    check(game.winner == null || winner != null);
  }
  return participants.length ? { participants, ...(winner && { winner }) } : {};
}

export function project(rows, { sharedWantsOnly = false } = {}) {
  const wants = new Map(),
    excluded = new Set(),
    proxies = new Map();
  function want(card, qty, names, manual) {
    if (!card?.name || basic(card) || !qty) return;
    const k = keyOf(card.name);
    const copy = wants.get(k) || {
      shelf: 'wants',
      expansion: card.set_name || null,
      name: card.name,
      printing: card.id || String(card.img).match(uuid)?.[0] || 'name:' + card.name,
      foil: !!(card._foilPick || (card.foil === true && !card.id)),
      proxy: false,
      section: [...new Set(names)].join(', '),
      qty: 0,
    };
    copy.qty = Math.max(copy.qty, qty);
    if (manual) {
      copy.record = wantKey(card.name);
      if (card.listIds?.length) copy.listIds = card.listIds;
    }
    wants.set(k, copy);
  }
  const shelves = [], wantLists = [],
    cards = [];
  const owned = new Map(),
    demand = new Map();
  function group(map, name, entry) {
    const k = keyOf(name);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(entry);
  }
  for (const [key, row] of rows) {
    if (key.startsWith('want-list:')) {
      const shareType = row.shareType ?? 'friends';
      if (!sharedWantsOnly || shareType === 'friends')
        wantLists.push({id:row.id,name:row.name,createdAt:timestamp(row.createdAt),shareType});
      continue;
    }
    if (key.startsWith('collection-item:')) {
      if (basic(row)) continue;
      group(owned, row.name, row);
      continue;
    }
    if (key.startsWith('want-exclude:')) {
      try {
        excluded.add(keyOf(decodeURIComponent(key.slice(13))));
      } catch {
        /* Ignore malformed legacy exclusions. */
      }
      continue;
    }
    const deck = key.startsWith('deck:');
    if (!deck && !key.startsWith('binder:')) continue;
    shelves.push({
      id: key,
      name: row.name || 'Untitled',
      coverId: String(row.coverArt?.image || row.coverArt?.key || '').match(uuid)?.[0],
      binderSettings: deck ? undefined : {...(row.friendsVisible === true && {friendsVisible:true}),glyphs:row.glyphs || [],view:row.view || {},rules:row.rules || {}},
      format: deck ? row.format || 'commander' : '',
      companion: deck && typeof row.companion === 'string' ? row.companion : undefined,
      description: deck && typeof row.description==='string' ? row.description : undefined,
      journal: deck ? (Array.isArray(row.changelog) ? row.changelog : []).slice(0, 300).filter(e=>e && timestamp(e.ts)).map(e=>({
        deck:key, ts:timestamp(e.ts), type:String(e.type || ''), name:String(e.name || e.card?.name || ''),
        printing:e.card?.id || undefined, undone:!!e.undone, to:String(e.to || ''),
      })).concat(timestamp(row.createdAt) ? [{deck:key,ts:timestamp(row.createdAt),type:'created',name:row.name}] : []) : undefined,
      playLog: deck && Array.isArray(row.playLog) ? row.playLog.filter(g=>g && Number.isSafeInteger(g.t)).map(g=>({
        ...gameParticipants(g),t:g.t,res:g.res==='W'?'W':'L',note:String(g.note||''),opp:String(g.opp||''),mana:String(g.mana||'ok'),
        play:String(g.play||''),pod:Number(g.pod)||2,turns:Number(g.turns)||null,mull:Number(g.mull)||0,
      })) : undefined,
      landSettings: deck ? row.landSettings : undefined,
      shareType: deck && ['friends','public'].includes(row.shareType) ? row.shareType : 'private',
      bracket: deck ? row.bracket : undefined,
      createdAt: timestamp(row.createdAt) ||
        (!deck && /^bnd_[a-z0-9]{8,9}$/.test(row.id) ? parseInt(row.id.slice(4),36) : 0),
      updatedAt: deck ? timestamp(row.updatedAt || row.createdAt) : 0,
      fav: deck && !!row.fav,
      virtual: deck && !!row.virtual,
      houseRules: deck ? records.normalizeDeckHouseRules(row.houseRules) : undefined,
    });
    if (!deck) continue;
    const stacks = new Map();
    for (const [card, section] of slots(row)) {
      if (!card?.name) continue;
      if (!row.virtual && !card.proxy && !basic(card))
        group(demand, card.name, { card, deck: row });
      if ((row.virtual || card.proxy) && !card._wantsDismissed && !basic(card))
        group(proxies, card.name, { card, deck: row, key });
      const copy = {
        shelf: key,
        printing: card.id || 'name:' + card.name,
        name: card.name,
        foil: !!card._foilPick,
        proxy: !!(row.virtual || card.proxy),
        section,
      };
      const id = JSON.stringify(copy);
      if (!stacks.has(id)) stacks.set(id, {
        ...copy, qty: 0, eur: Number(card.prices?.[copy.foil ? 'eur_foil' : 'eur']) || null,
      });
      stacks.get(id).qty++;
    }
    cards.push(...stacks.values());
  }
  for (const [name, items] of owned) {
    const used = new Map();
    // Keep the reservation record for stock checks. Locations needs the
    // physical deck printing as well, especially for older binder-backed slots.
    for (const { item, deck, card } of allocatePlayingCopies(items, demand.get(name) || [])) {
      const filed = item.binder && rows.has('binder:' + item.binder);
      const source = filed ? playing.playingBinderCopy(item, card) : item;
      const printing = String(source.img).match(uuid)?.[0] || card.id || 'name:' + source.name;
      const edition = [source.set, source.cn].filter(Boolean).join(' #');
      const foil = !!source.foil;
      const id = 'deck:' + deck.id;
      if (!used.has(item)) used.set(item, { decks: new Map(), assigned: [] });
      const { decks, assigned } = used.get(item);
      assigned.push(source);
      const key = JSON.stringify([id, printing, edition, foil]);
      if (!decks.has(key)) decks.set(key, { deck: id, printing, edition, foil, qty: 0 });
      decks.get(key).qty++;
    }
    for (const row of items) {
      const copy = {
        addedAt: Number(row.addedAt) || 0,
        record: records.syncItemKey(row),
        edition: [row.set, row.cn].filter(Boolean).join(" #"),
        eur: Number(row.eur) || null,
        printing: String(row.img).match(uuid)?.[0] || 'name:' + row.name,
        name: row.name,
        qty: Number(row.qty) || 1,
        section: row.cond || '',
        foil: !!row.foil,
        proxy: false,
      };
      const allocation = used.get(row);
      const count = allocation?.assigned.length || 0;
      copy.location =
        row.binder && rows.has('binder:' + row.binder) ? 'binder:' + row.binder : 'unsorted';
      copy.inUse = count >= copy.qty;
      cards.push({ ...copy, shelf: 'all' });
      if (count) cards.push({
        ...copy, shelf: 'playing', qty: count,
        playedBy: Array.from(allocation.decks.values()),
        separateQty: playing.separateBinderQty(row, allocation.assigned),
      });
      if (row.binder && rows.has('binder:' + row.binder))
        cards.push({ ...copy, shelf: 'binder:' + row.binder });
      else if (copy.qty > count) cards.push({ ...copy, shelf: 'unsorted', qty: copy.qty - count });
    }
  }
  for (const k of new Set([...proxies.keys(), ...demand.keys()])) {
    const real = demand.get(k) || [],
      pending = proxies.get(k) || [];
    const missing = Math.max(
      0,
      real.length - (owned.get(k) || []).reduce((n, r) => n + Number(r.qty ?? 1), 0),
    );
    const sources = pending.concat(missing ? real : []);
    want(
      sources[0]?.card,
      missing + pending.length,
      sources.map((s) => s.deck.name),
      false,
    );
    if (pending.length && wants.has(k)) wants.get(k).proxyQty = pending.length;
    if (wants.has(k)) wants.get(k).wantedBy = [...new Set(pending.filter(s=>!s.deck.virtual).map(s=>s.key))];
  }
  // Filter private contributions before merging manual quantities with proxies.
  const visibleLists = sharedWantsOnly && new Set(wantLists.map(list => list.id));
  for (const [key, row] of rows)
    if (
      key.startsWith('want:') &&
      !excluded.has(keyOf(row.name)) &&
      (row.extraCopy || !owned.has(keyOf(row.name)))
    ) {
      if (visibleLists && row.listIds?.length) {
        const listIds = row.listIds.filter(id => visibleLists.has(id));
        if (listIds.length) want({ ...row, listIds }, Number(row.qty) || 1, [], true);
      } else want(row, Number(row.qty) || 1, [], true);
    }
  cards.push(...wants.values());
  const tags = Object.fromEntries(
    Object.entries(tagsFor(rows)).filter(
      ([, v]) => Array.isArray(v) && v.every((t) => typeof t === 'string'),
    ),
  );
  const trends = [];
  for (const [key, point] of rows) {
    if (key.startsWith('collection-trend:') && Array.isArray(point)) {
      trends.push({ day: point[0], price: point[1], count: point[2] });
    }
  }
  trends.sort((a,b) => a.day.localeCompare(b.day));
  return { wantLists, placementMetadata: true, wantsMetadata: true, landMetadata: true, shareMetadata: true, journalMetadata: true, coverMetadata: true, binderMetadata: true, shelfMetadata: true, bracketMetadata: true, shelves, cards, tags, trade: tradeSnapshot(rows), trends, games: gameList(rows) };
}

function addCards(rows, input, printings, save) {
  const target = rows.get(input.target);
  check((target && /^(deck|binder):/.test(input.target)) || input.target === 'unsorted');
  const deck = input.target.startsWith('deck:') ? target : null;
  const balance = new Map();
  function count(card, n) {
    const key = keyOf(card.name);
    balance.set(key, (balance.get(key) || 0) + n);
  }
  if (deck) {
    for (const [key, row] of rows) {
      if (key.startsWith('collection-item:')) count(row, Number(row.qty) || 1);
      if (key.startsWith('deck:') && !row.virtual)
        for (const [card] of slots(row)) if (card?.name && !card.proxy) count(card, -1);
    }
  }
  if(input.foils!==undefined)check(Array.isArray(input.foils) && input.foils.length===input.ids.length &&
    input.foils.every(foil=>typeof foil==='boolean'));
  for (const [index,id] of input.ids.entries()) {
    const card = printings.get(id);
    check(card?.name, 'printing', 422);
    const isBasic = basic(card);
    // Keep the import default for basics, but respect explicit deck edits and extra copies.
    const proxy = !!(deck && (deck.virtual || (input.proxy && !(isBasic && input.op === 'import'))));
    const foil = !proxy && selectedFoil(card, input.foils?.[index] ?? input.foil);
    if (input.acquire) {
      check(!deck && input.ids.length === 1);
      const key = wantKey(card.name),
        manual = rows.get(key);
      if (manual) save(key, manual.qty > 1 ? { ...manual, qty: manual.qty - 1 } : null);
      // Older clients chose the first eligible deck. An explicit empty ID keeps the copy in storage.
      const requested = input.acquireDeck;
      let replaced = false;
      for (const [id, d] of rows) {
        if (!id.startsWith('deck:') || d.virtual || (requested !== undefined && requested !== id)) continue;
        const match = [...slots(d)].find(
          ([c]) => c?.proxy && !c._wantsDismissed && keyOf(c.name) === keyOf(card.name),
        );
        if (!match) continue;
        Object.assign(match[0], card, { proxy: false, _foilPick: foil, pin: 1 });
        save(id, { ...d, updatedAt: Date.now() });
        replaced = true;
        break;
      }
      check(!requested || replaced, 'proxy', 422);
    }
    let slot;
    if (deck) {
      slot = { ...card, proxy, _foilPick: foil };
      if (proxy && !isBasic) slot._wantedAt = Date.now();
      else delete slot._wantedAt;
      const board = input.board ?? '';
      check(['', 'Maybeboard', 'Sideboard'].includes(board));
      const key = board ? board.toLowerCase() : 'cards';
      (deck[key] ??= []).push(slot);
      if (isBasic || proxy) continue;
      count(card, -1);
      if (balance.get(keyOf(card.name)) >= 0) continue;
    }
    check(!isBasic, 'basic', 422);
    const identity = {
      name: card.name,
      set: card.set,
      cn: card.collector_number,
      foil,
      cond: 'NM',
      binder: deck ? null : target?.id || autoBinder(rows, {
        ...card, foil, cc:card.colors, eur: Number(card.prices?.[foil ? 'eur_foil' : 'eur']) || null,
      }),
    };
    const key = records.syncItemKey(identity);
    const item = rows.get(key) || {
      ...identity,
      qty: 0,
      addedAt: Date.now(),
      set_name: card.set_name,
      img: card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal,
      type_line: card.type_line,
      mv: card.cmc,
      colors: card.color_identity,
      cc: card.colors,
      rarity: card.rarity,
      eur: Number(card.prices?.[foil ? 'eur_foil' : 'eur']) || null,
    };
    item.qty = Number(item.qty ?? 1) + 1;
    save(key, item);
    if (slot) {
      slot._playingOwned = identity;
      count(card, 1);
    }
  }
  if (deck) save(input.target, { ...deck, updatedAt: Date.now() });
}

export async function libraryRequest(sync, hash, input, scryfall) {
  check(
    input &&
      [
        'read',
        'create',
        'add',
        'rename',
        'duplicate',
        'cover',
        'delete',
        'edit',
        'bulk',
        'removeCollection',
        'moveCollection',
        'clearLifeHistory',
        'saveGame',
        'logGame',
        'tag',
        'want',
        'createWantList',
        'editWantList',
        'deleteWantList',
        'trade',
        'import',
      ].includes(input.op),
  );
  const { op, rev, requestId } = input;
  if (requestId !== undefined) {
    check(typeof requestId === 'string' && requestId.length === 36 && uuid.test(requestId));
    if (sync.applied(hash, requestId)) {
      const current = sync.library(hash, -1, null);
      return { rev: current.rev, ...project(current.rows) };
    }
  }
  check(Number.isSafeInteger(rev));
  const printings = new Map();
  if (op === 'import') {
    check(
      Array.isArray(input.boards) &&
        Array.isArray(input.ids) &&
        input.boards.length === input.ids.length,
    );
    check(
      input.boards.every((b) =>
        ['', 'Commander', 'Sideboard', 'Maybeboard', 'Companion'].includes(b),
      ),
    );
    check(
      input.boards.filter((b) => b === 'Commander').length <= 2 &&
        input.boards.filter((b) => b === 'Companion').length <= 1,
    );
    check(typeof input.proxy === 'boolean' && formats.has(input.format), 'format', 422);
    input = { ...input, target: 'import' };
  }
  const incoming = op === 'trade' && ['add','printing'].includes(input.action) && (input.side === 'a' || (input.side === 'b' && input.external === true));
  if (incoming) input = { ...input, ids: [input.value], target: 'trade' };
  if (op === 'edit' && input.field === 'printing' && input.delta === 0)
    input = { ...input, ids: [input.value] };
  if (
    incoming ||
    op === 'import' ||
    op === 'add' ||
    (op === 'edit' && input.field === 'printing' && input.delta === 0)
  ) {
    check(
      typeof input.target === 'string' &&
        Array.isArray(input.ids) &&
        input.ids.length &&
        input.ids.length <= 300 &&
        input.ids.every((id) => typeof id === 'string' && id.length === 36 && uuid.test(id)),
    );
    check(sync.probe(hash) === rev, 'refresh', 409);
    const ids = [...new Set(input.ids)];
    for (let i = 0; i < ids.length; i += 75) {
      const result = await scryfall.request('/cards/collection', {
        method: 'POST',
        body: { identifiers: ids.slice(i, i + 75).map((id) => ({ id })) },
      });
      check(result.status === 200 && Array.isArray(result.json.data), 'catalog', 503);
      for (const card of result.json.data) printings.set(card.id, card);
    }
  }
  const result = sync.library(
    hash,
    rev,
    op === 'read'
      ? null
      : (rows) => {
          const changes = new Map();
          const before = ['add','edit','bulk'].includes(op) && typeof input.target === 'string' &&
            input.target.startsWith('deck:') && rows.has(input.target) ? slotCounts(rows.get(input.target)) : null;
          function save(key, row) {
            if (row === null) rows.delete(key);
            else rows.set(key, row);
            changes.set(key, row);
          }
          if (op === 'create' || op === 'import') {
            check(typeof input.name === 'string' && input.name.trim() && input.name.length <= 99);
            const format = input.format?.toLowerCase?.() || '';
            check(!format || formats.has(format), 'format', 422);
            const id = randomUUID(),
              now = Date.now(),
              name = input.name.trim();
            if (format)
              save('deck:' + id, deckOptions(input, {
                id,
                name,
                format,
                cards: [],
                sideboard: [],
                maybeboard: [],
                createdAt: now,
                updatedAt: now,
              }));
            else {
              const binder = {id,name,createdAt:now,friendsVisible:false};
              save('binder:' + id,binder);
              configureBinder(rows,binder,input.binderSettings,save,mergeStack,check);
            }
            if (op === 'import') {
              const target = 'deck:' + id;
              addCards(rows, { op, target, ids: input.ids, proxy: input.proxy }, printings, save);
              const deck = rows.get(target);
              const all = deck.cards;
              deck.cards = [];
              all.forEach((card, i) => {
                const board = input.boards[i];
                if (board === 'Commander') deck[deck.admiral ? 'partner' : 'admiral'] = card;
                else if (board === 'Sideboard') deck.sideboard.push(card);
                else if (board === 'Maybeboard' || board === 'Companion') {
                  if (board === 'Companion') {
                    deck[companionBoard(deck)].unshift(card);
                    deck.companion = card.name;
                  } else deck.maybeboard.push(card);
                } else deck.cards.push(card);
              });
              save(target, deck);
            }
          } else if (op === 'add') addCards(rows, input, printings, save);
          else if (op === 'clearLifeHistory') {
            for (const [key, game] of rows) {
              if (key.startsWith('saved-game:') && game?.d?.history?.length)
                save(key, { ...game, d: { ...game.d, history: [] } });
            }
          }
          else if (op === 'saveGame') saveGame(input, save);
          else if (op === 'logGame') editLog(rows, input, save);
          else if (op === 'removeCollection' || op === 'moveCollection') {
            const { selection, target } = input;
            const moving = op === 'moveCollection';
            if (moving) check(target === 'unsorted' ||
              (typeof target === 'string' && target.startsWith('binder:') && rows.has(target)), 'missing', 422);
            const binder = moving && target !== 'unsorted' ? rows.get(target).id : null;
            check(Array.isArray(selection) && selection.length > 0);
            const used = new Map(project(rows).cards.filter(c => c.shelf === 'playing').map(c => [c.record, c.qty]));
            const seen = new Set();
            for (const entry of selection) {
              const { record, qty } = entry || {};
              check(typeof record === 'string' && record.startsWith('collection-item:') && !seen.has(record));
              check(Number.isSafeInteger(qty) && qty > 0);
              seen.add(record);
              const row = rows.get(record);
              check(row && Number(row.qty ?? 1) >= qty, 'missing', 422);
              if (moving && (row.binder || null) === binder) continue;
              const remaining = Number(row.qty ?? 1) - qty;
              check(remaining >= (used.get(record) || 0), 'playing', 422);
              save(record, remaining ? { ...row, qty: remaining } : null);
              if (moving) mergeStack(rows, save, { ...row, binder, qty });
            }
          }
          else if (op === 'bulk') {
            const { target, selection, action } = input;
            check(typeof target === 'string' && target.startsWith('deck:'));
            check(Array.isArray(selection) && selection.length > 0 && selection.length <= 300);
            check(['Remove','Proxies','Maybeboard','Sideboard','Main'].includes(action));
            let total = 0;
            for (const card of selection) {
              check(card?.shelf === target && Number.isSafeInteger(card.qty) && card.qty > 0);
              total += card.qty;
              check(total <= 300);
              const proxy = action === 'Proxies';
              const value = proxy ? true : action === 'Main' ? '' : action;
              if (proxy && card.proxy || !proxy && value === card.section) continue;
              for (let i=0; i<card.qty; i++) {
                editLibrary(rows, { op:'edit', target, card, delta:action==='Remove' ? -1 : 0,
                  field:proxy ? 'proxy' : 'section', value }, save);
              }
            }
          }
          else if (['createWantList','editWantList','deleteWantList'].includes(op))
            editWantList(rows, input, save);
          else if (op === 'want' && Array.isArray(input.cards)) {
            check(input.cards.length > 0 && input.cards.length <= 300);
            let listId = input.listId;
            if (input.newListName !== undefined) {
              check(listId == null && typeof input.newListName === 'string');
              listId = editWantList(rows, {op:'createWantList', name:input.newListName}, save);
              check(listId, 'duplicate', 422);
            }
            for (const card of input.cards)
              annotate(rows, {op, name:card?.name, printing:card?.printing, importQty:card?.qty, listId}, save);
          }
          else if (op === 'tag' || op === 'want') annotate(rows, input, save);
          else if (op === 'trade') {
            editTrade(rows, input, save, printings.get(input.value), {
              project,
              mergeStack,
              basic,
            });
          } else editLibrary(rows, input, save, printings.get(input.value));
          if (before && changes.get(input.target)) recordChanges(changes.get(input.target), before);
          return changes;
        },
    requestId,
  );
  // Only a confirmed trade mutates inventory. A draft can advance the
  // reviewed revision without downloading every deck and collection record.
  if (op === 'trade' && input.tradeOnly === true && input.action !== 'confirm' &&
      result.rows && result.rev === rev + 1)
    return { rev: result.rev, trade: tradeSnapshot(result.rows) };
  return { rev: result.rev, ...(result.rows ? project(result.rows) : {}) };
}

function editWantList(rows, input, save) {
  const creating = input.op === 'createWantList';
  const id = creating ? randomUUID() : input.listId;
  check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id));
  const key = 'want-list:' + id;
  const previous = rows.get(key);
  if (!creating) check(previous, 'missing', 422);
  if (input.op === 'deleteWantList') {
    for (const [k, row] of rows) {
      if (!k.startsWith('want:')) continue;
      const updated = records.withoutWantList(row, id);
      if (updated !== row) save(k, updated);
    }
    save(key, null);
    return;
  }
  const next = previous || { id, createdAt: Date.now(), shareType: 'friends' };
  const name = input.name === undefined ? next.name : typeof input.name === 'string' && input.name.trim();
  check(name && name.length <= 80 && !['all wants','proxies'].includes(name.toLowerCase()));
  const shareType = input.shareType === undefined ? next.shareType ?? 'friends' : input.shareType;
  check(['friends','private'].includes(shareType));
  const duplicate = [...rows].some(([k, r]) => k !== key && k.startsWith('want-list:') &&
    r.name.toLowerCase() === name.toLowerCase());
  if (creating && duplicate) return;
  check(!duplicate, 'duplicate', 422);
  save(key, { ...next, name, shareType });
  return id;
}

function annotate(rows, { op, name, value, remove, printing, listId, importQty }, save) {
  check(typeof name === 'string' && name.trim() && name.length <= 300);
  if (op === 'tag') {
    check(typeof value === 'string' && value.trim() && value.length <= 60);
    const registry = tagsFor(rows);
    check(!rows.has('globalTags') || registry === rows.get('globalTags'));
    const list = Object.hasOwn(registry, name) ? registry[name] : [];
    check(Array.isArray(list) && list.every((t) => typeof t === 'string'));
    const tag = value.trim();
    const next = list.filter((t) => t.toLowerCase() !== tag.toLowerCase());
    if (!remove) next.push(tag);
    const updated = { ...registry, [name]: next };
    if (!next.length) delete updated[name];
    save('globalTags', updated);
  } else {
    const key = wantKey(name);
    const previous = rows.get(key);
    const memberships = new Set(previous?.listIds || []);
    if (listId != null) check(typeof listId === 'string' && rows.has('want-list:'+listId));
    if (remove) {
      check(previous);
      if (listId != null) {
        check(memberships.delete(listId));
        if (memberships.size || previous.unlisted) {
          const listAddedAt = {...previous.listAddedAt};
          delete listAddedAt[listId];
          return save(key,{...previous,listIds:[...memberships],listAddedAt});
        }
      }
      return save(key, null);
    }
    check(!basic({ name }), 'basic', 422);
    if (importQty !== undefined) check(Number.isInteger(importQty) && importQty >= 1 && importQty <= 300);
    const nameOnly = printing === 'name:' + name;
    check(nameOnly || (typeof printing === 'string' && uuid.test(printing) && printing.length === 36));
    const exclude = 'want-exclude:' + encodeURIComponent(name);
    if (rows.has(exclude)) save(exclude, null);
    const unlisted = !listId || previous?.unlisted || (previous && !memberships.size);
    const now = Date.now();
    const joined = listId && !memberships.has(listId);
    if (listId) memberships.add(listId);
    save(key, {
      ...previous,
      ...(!previous && { addedAt: now }),
      ...(joined && { listAddedAt: {...previous?.listAddedAt, [listId]:now} }),
      ...(memberships.size && {listIds:[...memberships], unlisted:!!unlisted}),
      name,
      qty: Math.max(previous?.qty || 1, importQty || 1),
      extraCopy: true,
      img: nameOnly || (importQty && previous?.img) ? previous?.img :
        `https://cards.scryfall.io/normal/front/${printing[0]}/${printing[1]}/${printing}.jpg`,
    });
  }
}

function editLog(rows, input, save) {
  const { target, game, remove } = input;
  check(typeof target === 'string' && target.startsWith('deck:'));
  const deck=rows.get(target);
  check(deck && (deck.playLog==null || Array.isArray(deck.playLog)), 'missing', 422);
  const log=deck.playLog ??= [];
  if (remove !== undefined) {
    check(Number.isSafeInteger(remove) && log.filter(g=>g?.t===remove).length===1, 'missing', 422);
    deck.playLog=log.filter(g=>g?.t!==remove);
  } else {
    check(game && ['W','L'].includes(game.res) && ['ok','screw','flood'].includes(game.mana));
    check(typeof game.note==='string' && game.note.length<=2000 && typeof game.opp==='string' && game.opp.length<=99);
    check(Number.isInteger(game.pod) && game.pod>=2 && game.pod<=8 && Number.isInteger(game.mull) && game.mull>=0 && game.mull<=99);
    check(game.turns==null || (Number.isInteger(game.turns) && game.turns>=0 && game.turns<=999));
    check(['play','draw',''].includes(game.play));
    const t = timestamp(game.t) || Date.now();
    check(!log.some(g=>g?.t===t), 'duplicate', 422);
    log.push({...gameParticipants(game, true),t,res:game.res,mana:game.mana,opp:game.opp,note:game.note,
      pod:game.pod,play:game.play,mull:game.mull,turns:game.turns});
  }
  save(target,{...deck,updatedAt:Date.now()});
}

function deckOptions(input, item) {
  if (input.landSettings !== undefined) {
    const {curve, mdfc, ramp, strategy, offset, factor} = input.landSettings || {};
    check([curve, mdfc, ramp].every(v => typeof v === 'boolean') &&
      (strategy == null || typeof strategy === 'boolean') &&
      (offset == null || (Number.isInteger(offset) && offset >= -10 && offset <= 15)) &&
      Number.isFinite(factor) && factor >= 0 && factor <= 1, 'landSettings', 422);
    item.landSettings = {curve, mdfc, ramp, strategy, offset, factor};
  }
  if (input.shareType !== undefined) {
    check(['private','friends','public'].includes(input.shareType),'shareType',422);
    item.shareType=input.shareType;
  }
  if (input.bracket !== undefined) {
    check(Number.isInteger(input.bracket) && input.bracket >= 0 && input.bracket <= 5, 'bracket', 422);
    if (input.bracket) item.bracket = input.bracket;
    else delete item.bracket;
  }
  if (input.description !== undefined) {
    check(typeof input.description==='string' && input.description.length<=10000);
    item.description=input.description;
  }
  if (input.fav !== undefined) {
    check(typeof input.fav === 'boolean');
    item.fav = input.fav;
  }
  if (input.houseRules !== undefined) {
    const rules = input.houseRules;
    check(rules && typeof rules === 'object' && !Array.isArray(rules) &&
      Object.values(rules).every(value => typeof value === 'boolean'));
    item.houseRules = records.normalizeDeckHouseRules(rules);
  }
  if (input.virtual !== undefined) {
    check(typeof input.virtual === 'boolean');
    if (item.virtual || input.virtual) {
      // Converting back permits real additions but keeps existing proxies.
      for (const [card] of slots(item)) {
        if (!card || basic(card)) continue;
        if (!card.proxy) card._wantedAt = Date.now();
        card.proxy = true;
        card._foilPick = false;
        delete card._playingOwned;
        delete card._playingMissing;
      }
    }
    item.virtual = input.virtual;
  }
  return item;
}

function selectedFoil(card, requested) {
  const finishes = card.finishes || [];
  if (!finishes.length) return !!requested;
  return (finishes.includes('foil') || finishes.includes('etched')) &&
    (!finishes.includes('nonfoil') || !!requested);
}

// Validate the full selection against the current revision before moving any
// inventory. A stale Android action must never consume another deck's copy.
function convertWithInventory(rows, deck, picks, save) {
  check(Array.isArray(picks) && picks.length > 0 && picks.every(p => p && typeof p.record === 'string'));
  const available = new Map();
  for (const card of project(rows).cards) {
    if (card.shelf === 'all') available.set(card.record,card.qty);
    if (card.shelf === 'playing') available.set(card.record,available.get(card.record)-card.qty);
  }
  const slotsByName = new Map();
  for (const [slot] of slots(deck)) {
    if (!slot || basic(slot)) continue;
    const name = keyOf(slot.name);
    if (!slotsByName.has(name)) slotsByName.set(name,[]);
    slotsByName.get(name).push(slot);
  }
  const moves = picks.map(({record,qty}) => {
    const row = rows.get(record);
    check(row && available.has(record) && Number.isSafeInteger(qty) && qty > 0 &&
      qty <= available.get(record), 'missing', 422);
    available.delete(record);
    const matches = slotsByName.get(keyOf(row.name));
    check(matches && matches.length >= qty, 'missing', 422);
    return {record,row,qty,chosen:matches.splice(0,qty)};
  });
  for (const {record,row,qty,chosen} of moves) {
    if (row.binder) {
      const remaining = Number(row.qty ?? 1) - qty;
      save(record, remaining ? {...row,qty:remaining} : null);
      mergeStack(rows,save,{...row,qty,binder:null});
    }
    for (const card of chosen) playing.assignOwnedPrinting(card,row);
  }
}

// A binder edit can distinguish a stored copy from one a physical deck was
// borrowing. Resolve just this name using the same slots as the library view.
function collectionReservations(rows, item, binderEdit) {
  const name = keyOf(item.name);
  const owned = [], physical = [];
  for (const [key, row] of rows) {
    if (key.startsWith('collection-item:') && keyOf(row.name) === name && !basic(row))
      owned.push(row);
    if (!key.startsWith('deck:') || row.virtual) continue;
    for (const [card] of slots(row))
      if (card?.name && !card.proxy && keyOf(card.name) === name && !basic(card))
        physical.push({ card, deck: row });
  }
  if (binderEdit) {
    const copies = playing.separateBinderCopies(owned, physical, item);
    return { used: copies.length, copies };
  }
  let used = 0;
  for (const copy of allocatePlayingCopies(owned, physical)) if (copy.item === item) used++;
  return { used };
}

function editLibrary(rows, input, save, printing) {
  const { op, target, card, delta, field, value } = input;
  check(typeof target === 'string');
  const item = rows.get(target);
  check(item, 'missing', 422);
  const deck = target.startsWith('deck:');
  if (op === 'cover') {
    check(deck || target.startsWith('binder:'));
    const {printing, name} = input;
    if (printing === '') delete item.coverArt;
    else {
      check(typeof printing === 'string' && printing.length === 36 && uuid.test(printing));
      check(typeof name === 'string' && name.trim() && name.length <= 512);
      item.coverArt = {
        key: printing, name,
        image: 'https://cards.scryfall.io/art_crop/front/' + printing[0] + '/' + printing[1] + '/' + printing + '.jpg',
      };
    }
    delete item.cover;
    if (deck) item.updatedAt = Date.now();
    save(target, item);
    return;
  }
  if (op === 'duplicate') {
    check(deck && typeof input.name === 'string' && input.name.trim() && input.name.length <= 99);
    const id = randomUUID();
    const now = Date.now();
    const copy = { ...item, id, name: input.name.trim(), fav: false, createdAt: now, updatedAt: now };
    for (const key of ['playLog', 'creation', '_saveStatus', 'history', 'changelog', 'versions']) delete copy[key];
    save('deck:' + id, copy);
    return;
  }
  if (op === 'rename' || op === 'delete') {
    check(deck || target.startsWith('binder:'));
    if (op === 'rename') {
      check(typeof input.name === 'string' && input.name.trim() && input.name.length <= 99);
      item.name = input.name.trim();
      if (!deck) configureBinder(rows,item,input.binderSettings,save,mergeStack,check);
      if (deck) {
        check(
          typeof input.format === 'string' && formats.has(input.format.toLowerCase()),
          'format',
          422,
        );
        if (item.format !== input.format.toLowerCase()) item.folderId = null;
        item.format = input.format.toLowerCase();
        if (input.ownedCopies !== undefined) check(input.virtual === false && item.virtual);
        deckOptions(input, item);
        if (input.ownedCopies !== undefined) convertWithInventory(rows, item, input.ownedCopies, save);
        item.updatedAt = Date.now();
      }
      save(target, item);
    } else {
      if (!deck) {
        for (const [key, row] of [...rows])
          if (key.startsWith('collection-item:') && row.binder === item.id) {
            save(key, null);
            mergeStack(rows, save, { ...row, binder: null });
          }
      }
      save(target, null);
    }
    return;
  }
  check(
    delta === 1 ||
      delta === -1 ||
      (delta === 0 && ['foil', 'proxy', 'section', 'binder', 'printing'].includes(field)),
  );
  if (!deck) {
    check(target.startsWith('collection-item:'));
    if (delta === 1) return save(target, { ...item, qty: Number(item.qty ?? 1) + 1 });
    const binderEdit = delta === 0 && (field === 'printing' || field === 'foil') &&
      typeof card?.shelf === 'string' && card.shelf.startsWith('binder:');
    if (binderEdit) check(
      item.binder && card.record === target && card.shelf === 'binder:' + item.binder &&
        rows.get(card.shelf)?.id === item.binder && !card.proxy,
      'missing', 422,
    );
    const { used, copies } = collectionReservations(rows, item, binderEdit);
    const qty = Number(item.qty ?? 1);
    check(qty > used || (binderEdit && qty === used && used > 0), 'playing', 422);
    let remaining = qty - 1;
    let replacement;
    if (delta === 0) {
      if (field === 'binder') {
        check(
          value === 'unsorted' ||
            (typeof value === 'string' && value.startsWith('binder:') && rows.has(value)),
        );
        replacement = { ...item, binder: rows.get(value)?.id || null, qty: 1 };
      } else if (field === 'printing') {
        check(printing?.name === item.name, 'printing', 422);
        const foil = selectedFoil(printing, input.foil ?? item.foil);
        replacement = {
          ...item, foil,
          set: printing.set,
          set_name: printing.set_name,
          cn: printing.collector_number,
          img: printing.image_uris?.normal || printing.card_faces?.[0]?.image_uris?.normal,
          rarity: printing.rarity,
          eur: Number(printing.prices?.[foil ? 'eur_foil' : 'eur']) || null,
          qty: 1,
        };
      } else {
        check(field === 'foil' && typeof value === 'boolean');
        replacement = { ...item, foil: value, qty: 1, eur: null };
      }
      if (binderEdit && used) {
        if (records.syncItemKey(replacement) === target) return;
        // Move every assigned deck copy out of the binder. Selecting a new
        // printing explicitly identifies one binder copy even if it used
        // to match a fully allocated stack.
        const binderQty = qty - used + playing.separateBinderQty(item, copies);
        remaining = Math.max(0, binderQty - 1);
        for (const copy of copies) mergeStack(rows, save, copy);
      }
    }
    save(target, remaining > 0 ? { ...item, qty: remaining } : null);
    if (replacement) mergeStack(rows, save, replacement);
    return;
  }
  check(card && typeof card.name === 'string');
  const found = [...slots(item)].find(
    ([c, section]) =>
      c &&
      c.name === card.name &&
      (c.id || 'name:' + c.name) === card.printing &&
      section === card.section &&
      !!c._foilPick === card.foil &&
      !!(item.virtual || c.proxy) === card.proxy,
  );
  check(found, 'missing', 422);
  const [slot, section] = found;
  const boards = { '': 'cards', Companion: 'maybeboard', Sideboard: 'sideboard', Maybeboard: 'maybeboard' };
  if (section==='Companion') boards.Companion=item.sideboard?.includes(slot) ? 'sideboard' : 'maybeboard';
  function detach() {
    if (slot === item.admiral) {
      item.admiral = item.partner || null;
      item.partner = null;
    } else if (slot === item.partner) item.partner = null;
    else {
      const board = item[boards[section]];
      board.splice(board.indexOf(slot), 1);
      if (section === 'Companion') delete item.companion;
    }
  }
  if (delta === -1) detach();
  else if (delta === 1 || (field === 'proxy' && value === false)) {
    check(delta !== 1 || !['Commander', 'Companion'].includes(section), 'commander', 422);
    check(delta === 1 || (!item.virtual && slot.proxy), 'virtual', 422);
    if (!delta) detach();
    const clone = { ...slot };
    for (const k of ['_playingOwned', '_playingMissing', '_wantsDismissed']) delete clone[k];
    addCards(
      rows,
      { target, ids: [slot.id], proxy: delta === 1 && slot.proxy, foil: slot._foilPick },
      new Map([[slot.id, clone]]),
      save,
    );
    if (section) {
      const copy = item.cards.pop();
      if (section === 'Commander') {
        if (!item.admiral) item.admiral = copy;
        else item.partner = copy;
      } else {
        if (section === 'Companion') {
          item[boards[section]].unshift(copy);
          item.companion = copy.name;
        } else item[boards[section]].push(copy);
      }
    }
  } else if (field === 'printing') {
    check(
      printing?.name === slot.name && (!slot.oracle_id || printing.oracle_id === slot.oracle_id),
      'printing',
      422,
    );
    delete slot.image_uris;
    delete slot.card_faces;
    const foil = !slot.proxy && !item.virtual && selectedFoil(printing, input.foil ?? slot._foilPick);
    Object.assign(slot, printing, { pin: 1, _foilPick:foil });
  } else if (field === 'section') {
    check(typeof value === 'string' && (Object.hasOwn(boards, value) || value === 'Commander'));
    detach();
    if (value === 'Commander') {
      check(!item.admiral || !item.partner, 'commander', 422);
      if (!item.admiral) item.admiral = slot;
      else item.partner = slot;
    } else {
      if (value === 'Companion') {
        check(!item.companion, 'companion', 422);
        item.companion = slot.name;
        (item[companionBoard(item)] ??= []).unshift(slot);
      } else (item[boards[value]] ??= []).push(slot);
    }
  } else if (field === 'foil') {
    check(typeof value === 'boolean' && !slot.proxy && !item.virtual, 'proxy', 422);
    slot._foilPick = selectedFoil(slot, value);
  } else {
    check(field === 'proxy' && value === true, 'proxy', 422);
    // A basic land can be marked in the deck without creating a collection or Wants entry.
    if (!basic(slot)) slot._wantedAt = Date.now();
    else delete slot._wantedAt;
    slot.proxy = true;
    slot._foilPick = false;
    delete slot._playingOwned;
    delete slot._playingMovedCondition;
    delete slot._playingMissing;
  }
  save(target, { ...item, updatedAt: Date.now() });
}

export function mergeStack(rows, save, row) {
  const key = records.syncItemKey(row);
  const old = rows.get(key);
  save(key, old ? { ...old, qty: Number(old.qty ?? 1) + Number(row.qty ?? 1) } : row);
}
