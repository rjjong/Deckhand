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
const basic = (card) =>
  /\bBasic\b.*\bLand\b/.test(card.type_line || '') ||
  /^(snow-covered )?(plains|island|swamp|mountain|forest|wastes)$/i.test(card.name);

function* slots(deck) {
  yield [deck.admiral, 'Commander'];
  yield [deck.partner, 'Commander'];
  for (const [field, section] of [
    ['cards', ''],
    ['sideboard', 'Sideboard'],
    ['maybeboard', 'Maybeboard'],
  ])
    for (const card of deck[field] || []) yield [card, section];
}

function wantKey(name) {
  return 'want:' + encodeURIComponent(name);
}
function tagsFor(rows) {
  const tags = rows.get('globalTags');
  return tags && typeof tags === 'object' && !Array.isArray(tags) ? tags : {};
}
function project(rows) {
  const wants = new Map(),
    excluded = new Set(),
    proxies = new Map();
  function want(card, qty, names, manual) {
    if (!card?.name || basic(card) || !qty) return;
    const k = keyOf(card.name);
    const copy = wants.get(k) || {
      shelf: 'wants',
      name: card.name,
      printing: card.id || String(card.img).match(uuid)?.[0] || 'name:' + card.name,
      foil: !!(card._foilPick || (card.foil === true && !card.id)),
      proxy: false,
      section: [...new Set(names)].join(', '),
      qty: 0,
    };
    copy.qty = Math.max(copy.qty, qty);
    if (manual) copy.record = wantKey(card.name);
    wants.set(k, copy);
  }
  const shelves = [],
    cards = [];
  const owned = new Map(),
    demand = new Map();
  function group(map, name, entry) {
    const k = keyOf(name);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(entry);
  }
  for (const [key, row] of rows) {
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
      format: deck ? row.format || 'commander' : '',
      houseRules: deck ? records.normalizeDeckHouseRules(row.houseRules) : undefined,
    });
    if (!deck) continue;
    const stacks = new Map();
    for (const [card, section] of slots(row)) {
      if (!card?.name) continue;
      if (!row.virtual && !card.proxy && !basic(card))
        group(demand, card.name, { card, deck: row });
      if ((row.virtual || card.proxy) && !card._wantsDismissed && !basic(card))
        group(proxies, card.name, { card, deck: row });
      const copy = {
        shelf: key,
        printing: card.id || 'name:' + card.name,
        name: card.name,
        foil: !!card._foilPick,
        proxy: !!(row.virtual || card.proxy),
        section,
      };
      const id = JSON.stringify(copy);
      if (!stacks.has(id)) stacks.set(id, { ...copy, qty: 0 });
      stacks.get(id).qty++;
    }
    cards.push(...stacks.values());
  }
  for (const [name, items] of owned) {
    const used = new Map();
    for (const { item } of allocatePlayingCopies(items, demand.get(name) || []))
      used.set(item, (used.get(item) || 0) + 1);
    for (const row of items) {
      const copy = {
        record: records.syncItemKey(row),
        eur: Number(row.eur) || null,
        printing: String(row.img).match(uuid)?.[0] || 'name:' + row.name,
        name: row.name,
        qty: Number(row.qty) || 1,
        section: row.cond || '',
        foil: !!row.foil,
        proxy: false,
      };
      const count = used.get(row) || 0;
      copy.location =
        row.binder && rows.has('binder:' + row.binder) ? 'binder:' + row.binder : 'unsorted';
      copy.inUse = count >= copy.qty;
      cards.push({ ...copy, shelf: 'all' });
      if (count) cards.push({ ...copy, shelf: 'playing', qty: count });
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
  }
  for (const [key, row] of rows)
    if (
      key.startsWith('want:') &&
      !excluded.has(keyOf(row.name)) &&
      (row.extraCopy || !owned.has(keyOf(row.name)))
    )
      want(row, Number(row.qty) || 1, [], true);
  cards.push(...wants.values());
  const tags = Object.fromEntries(
    Object.entries(tagsFor(rows)).filter(
      ([, v]) => Array.isArray(v) && v.every((t) => typeof t === 'string'),
    ),
  );
  return { shelves, cards, tags, trade: tradeSnapshot(rows) };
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
  for (const id of input.ids) {
    const card = printings.get(id);
    check(card?.name, 'printing', 422);
    const proxy = !!(deck && (deck.virtual || input.proxy) && !basic(card));
    const foil = !proxy && !!input.foil;
    if (input.acquire) {
      check(!deck && input.ids.length === 1);
      const key = wantKey(card.name),
        manual = rows.get(key);
      if (manual) save(key, manual.qty > 1 ? { ...manual, qty: manual.qty - 1 } : null);
      for (const [id, d] of rows) {
        if (!id.startsWith('deck:') || d.virtual) continue;
        const match = [...slots(d)].find(
          ([c]) => c?.proxy && !c._wantsDismissed && keyOf(c.name) === keyOf(card.name),
        );
        if (!match) continue;
        Object.assign(match[0], card, { proxy: false, _foilPick: foil, pin: 1 });
        save(id, { ...d, updatedAt: Date.now() });
        break;
      }
    }
    let slot;
    if (deck) {
      slot = { ...card, proxy, _foilPick: foil };
      deck.cards.push(slot);
      if (basic(card) || proxy) continue;
      count(card, -1);
      if (balance.get(keyOf(card.name)) >= 0) continue;
    }
    check(!basic(card), 'basic', 422);
    const identity = {
      name: card.name,
      set: card.set,
      cn: card.collector_number,
      foil,
      cond: 'NM',
      binder: deck ? null : target?.id || null,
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
      ['read', 'create', 'add', 'rename', 'delete', 'edit', 'tag', 'want', 'trade'].includes(
        input.op,
      ),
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
  const incoming = op === 'trade' && input.action === 'add' && input.side === 'a';
  if (incoming) input = { ...input, ids: [input.value], target: 'trade' };
  if (op === 'edit' && input.field === 'printing' && input.delta === 0)
    input = { ...input, ids: [input.value] };
  if (
    incoming ||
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
          function save(key, row) {
            if (row === null) rows.delete(key);
            else rows.set(key, row);
            changes.set(key, row);
          }
          if (op === 'create') {
            check(typeof input.name === 'string' && input.name.trim() && input.name.length <= 99);
            const format = input.format?.toLowerCase?.() || '';
            check(!format || formats.has(format), 'format', 422);
            const id = randomUUID(),
              now = Date.now(),
              name = input.name.trim();
            if (format)
              save('deck:' + id, {
                id,
                name,
                format,
                cards: [],
                sideboard: [],
                maybeboard: [],
                createdAt: now,
                updatedAt: now,
              });
            else save('binder:' + id, { id, name });
          } else if (op === 'add') addCards(rows, input, printings, save);
          else if (op === 'tag' || op === 'want') annotate(rows, input, save);
          else if (op === 'trade')
            editTrade(rows, input, save, printings.get(input.value), {
              project,
              mergeStack,
              basic,
            });
          else editLibrary(rows, input, save, printings.get(input.value));
          return changes;
        },
    requestId,
  );
  return { rev: result.rev, ...(result.rows ? project(result.rows) : {}) };
}

function annotate(rows, { op, name, value, remove, printing }, save) {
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
    if (remove) {
      check(rows.has(key));
      return save(key, null);
    }
    check(!basic({ name }), 'basic', 422);
    check(typeof printing === 'string' && uuid.test(printing) && printing.length === 36);
    const exclude = 'want-exclude:' + encodeURIComponent(name);
    if (rows.has(exclude)) save(exclude, null);
    save(key, {
      ...rows.get(key),
      name,
      qty: rows.get(key)?.qty || 1,
      extraCopy: true,
      img:
        'https://cards.scryfall.io/normal/front/' +
        printing[0] +
        '/' +
        printing[1] +
        '/' +
        printing +
        '.jpg',
    });
  }
}

function editLibrary(rows, input, save, printing) {
  const { op, target, card, delta, field, value } = input;
  check(typeof target === 'string');
  const item = rows.get(target);
  check(item, 'missing', 422);
  const deck = target.startsWith('deck:');
  if (op === 'rename' || op === 'delete') {
    check(deck || target.startsWith('binder:'));
    if (op === 'rename') {
      check(typeof input.name === 'string' && input.name.trim() && input.name.length <= 99);
      item.name = input.name.trim();
      if (deck) {
        check(
          typeof input.format === 'string' && formats.has(input.format.toLowerCase()),
          'format',
          422,
        );
        if (item.format !== input.format.toLowerCase()) item.folderId = null;
        item.format = input.format.toLowerCase();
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
    const free = project(rows).cards.filter((c) => c.record === target);
    const used = free.find((c) => c.shelf === 'playing')?.qty || 0;
    check(Number(item.qty ?? 1) > used, 'playing', 422);
    save(target, Number(item.qty ?? 1) > 1 ? { ...item, qty: item.qty - 1 } : null);
    if (delta === 0) {
      if (field === 'binder') {
        check(
          value === 'unsorted' ||
            (typeof value === 'string' && value.startsWith('binder:') && rows.has(value)),
        );
        return mergeStack(rows, save, { ...item, binder: rows.get(value)?.id || null, qty: 1 });
      }
      if (field === 'printing') {
        check(printing?.name === item.name, 'printing', 422);
        return mergeStack(rows, save, {
          ...item,
          set: printing.set,
          set_name: printing.set_name,
          cn: printing.collector_number,
          img: printing.image_uris?.normal || printing.card_faces?.[0]?.image_uris?.normal,
          rarity: printing.rarity,
          eur: Number(printing.prices?.[item.foil ? 'eur_foil' : 'eur']) || null,
          qty: 1,
        });
      }
      check(field === 'foil' && typeof value === 'boolean');
      mergeStack(rows, save, { ...item, foil: value, qty: 1, eur: null });
    }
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
  const boards = { '': 'cards', Sideboard: 'sideboard', Maybeboard: 'maybeboard' };
  function detach() {
    if (slot === item.admiral) {
      item.admiral = item.partner || null;
      item.partner = null;
    } else if (slot === item.partner) item.partner = null;
    else {
      const board = item[boards[section]];
      board.splice(board.indexOf(slot), 1);
      if (section && item.companion === slot.name) delete item.companion;
    }
  }
  if (delta === -1) detach();
  else if (delta === 1 || (field === 'proxy' && value === false)) {
    check(delta !== 1 || section !== 'Commander', 'commander', 422);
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
      } else item[boards[section]].push(copy);
    }
  } else if (field === 'printing') {
    check(
      printing?.name === slot.name && (!slot.oracle_id || printing.oracle_id === slot.oracle_id),
      'printing',
      422,
    );
    delete slot.image_uris;
    delete slot.card_faces;
    Object.assign(slot, printing, { pin: 1 });
  } else if (field === 'section') {
    check(typeof value === 'string' && (Object.hasOwn(boards, value) || value === 'Commander'));
    detach();
    if (value === 'Commander') {
      check(!item.admiral || !item.partner, 'commander', 422);
      if (!item.admiral) item.admiral = slot;
      else item.partner = slot;
    } else (item[boards[value]] ??= []).push(slot);
  } else if (field === 'foil') {
    check(typeof value === 'boolean' && !slot.proxy && !item.virtual, 'proxy', 422);
    slot._foilPick = value;
  } else {
    check(field === 'proxy' && value === true && !basic(slot), 'basic', 422);
    slot.proxy = true;
    slot._foilPick = false;
    delete slot._playingOwned;
    delete slot._playingMissing;
  }
  save(target, { ...item, updatedAt: Date.now() });
}

function mergeStack(rows, save, row) {
  const key = records.syncItemKey(row);
  const old = rows.get(key);
  save(key, old ? { ...old, qty: Number(old.qty ?? 1) + Number(row.qty ?? 1) } : row);
}
