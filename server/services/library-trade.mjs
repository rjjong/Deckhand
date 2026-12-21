import { randomUUID } from 'node:crypto';
import playing from '../../shared/playing.cjs';

function requireTrade(ok, message = 'trade') {
  if (!ok) throw Object.assign(new Error(message), { status: 422 });
}
function matches(item, card) {
  return (
    playing.playingNameKey(item.name) === playing.playingNameKey(card.name) &&
    String(item.set || '').toLowerCase() === String(card.set || '').toLowerCase() &&
    String(item.cn || '') === String(card.cn || '') &&
    !!item.foil === !!card.foil &&
    (!card.source ||
      ((item.binder || null) === card.source.binder &&
        (item.cond || 'NM') === card.source.condition))
  );
}
function valid(cards) {
  return (
    Array.isArray(cards) &&
    cards.every((c) => typeof c?.name === 'string' && Number.isSafeInteger(c.qty) && c.qty > 0)
  );
}

function readTrade(rows) {
  const draft = rows.has('trade') ? rows.get('trade') : { a: [], b: [] };
  if (!valid(draft?.a) || !valid(draft.b)) return null;
  return { ...draft, history: Array.isArray(draft.history) ? draft.history : [] };
}

// Only send fields used by the app. Preserve the full web records on writes.
export function tradeSnapshot(rows) {
  const draft = readTrade(rows);
  if (!draft) return null;
  function item(c) {
    return {
      name: c.name,
      qty: c.qty,
      foil: !!c.foil,
      set: String(c.set || ''),
      cn: String(c.cn || ''),
      img:
        typeof c.img === 'string' && c.img.startsWith('https://cards.scryfall.io/') ? c.img : null,
      eur: c.eur != null && Number.isFinite(Number(c.eur)) ? Number(c.eur) : null,
    };
  }
  function entry(t) {
    return {
      partnerName: String(t.partnerName || ''),
      at: Number.isSafeInteger(t.at) ? t.at : 0,
      a: t.a.map(item),
      b: t.b.map(item),
    };
  }
  return {
    ...entry(draft),
    history: draft.history
      .filter((t) => valid(t?.a) && valid(t.b))
      .slice(0, 100)
      .map(entry),
  };
}

// Reserve the exact source first. A web draft can also contain unassigned outgoing cards.
function reserve(rows, outgoing, projected) {
  const available = new Map(
    projected.filter((c) => c.shelf === 'all').map((c) => [c.record, c.qty]),
  );
  for (const c of projected)
    if (c.shelf === 'playing') available.set(c.record, available.get(c.record) - c.qty);
  const used = new Map();
  for (const card of [...outgoing].sort((a, b) => Number(!!b.source) - Number(!!a.source))) {
    let need = card.qty;
    for (const [key, qty] of available) {
      if (!qty || !matches(rows.get(key), card)) continue;
      const take = Math.min(qty, need);
      available.set(key, qty - take);
      used.set(key, (used.get(key) || 0) + take);
      need -= take;
      if (!need) break;
    }
    requireTrade(!need, 'stock');
  }
  return used;
}

export function editTrade(rows, input, save, printing, { project, mergeStack, basic }) {
  const draft = readTrade(rows);
  requireTrade(draft);
  const { action, side, index, delta } = input;
  if (action === 'historyName' || action === 'historyRemove') {
    const entries = draft.history.filter(t => valid(t?.a) && valid(t.b)).slice(0, 100);
    requireTrade(Number.isSafeInteger(index) && entries[index] && entries[index].at === input.at);
    const entry = entries[index];
    if (action === 'historyName') {
      requireTrade(typeof input.name === 'string' && input.name.length <= 99);
      entry.partnerName = input.name.trim();
    } else draft.history.splice(draft.history.indexOf(entry), 1);
  } else if (action === 'historyClear') {
    draft.history = [];
  } else if (action === 'name') {
    requireTrade(typeof input.name === 'string' && input.name.length <= 99);
    draft.partnerName = input.name.trim();
  } else if (action === 'clear') {
    draft.a = [];
    draft.b = [];
    draft.partnerName = '';
  } else if (action === 'confirm') {
    requireTrade(draft.a.length + draft.b.length > 0);
    const used = reserve(rows, draft.b, project(rows).cards);
    for (const [key, count] of used) {
      const item = rows.get(key),
        qty = Number(item.qty ?? 1) - count;
      save(key, qty ? { ...item, qty } : null);
    }
    const now = Date.now();
    for (const card of draft.a) {
      requireTrade(!basic(card) && card.name && card.qty <= 10000);
      const { name, set, set_name, cn, img, type_line, colors, rarity, eur, foil, qty } = card;
      mergeStack(rows, save, {
        name,
        set,
        set_name,
        cn,
        img,
        type_line,
        colors,
        rarity,
        eur,
        foil: !!foil,
        qty,
        border_color: card.wb ? 'white' : '',
        cond: 'NM',
        binder: null,
        addedAt: now,
      });
      const want = 'want:' + encodeURIComponent(name);
      if (rows.has(want)) save(want, null);
    }
    const entry = {
      id: randomUUID(),
      at: now,
      partnerName: draft.partnerName || '',
      a: draft.a,
      b: draft.b,
    };
    draft.history = [entry, ...draft.history].slice(0, 100);
    draft.a = [];
    draft.b = [];
    draft.partnerName = '';
  } else {
    requireTrade(side === 'a' || side === 'b');
    const list = draft[side];
    if (action === 'adjust') {
      requireTrade(Number.isSafeInteger(index) && list[index] && (delta === 1 || delta === -1));
      if (!(list[index].qty += delta)) list.splice(index, 1);
    } else {
      requireTrade(action === 'add');
      let item;
      if (side === 'b') {
        requireTrade(
          typeof input.target === 'string' && input.target.startsWith('collection-item:'),
        );
        item = rows.get(input.target);
      } else {
        requireTrade(!!printing);
        item = {
          ...printing,
          cn: printing.collector_number,
          img: printing.image_uris?.normal || printing.card_faces?.[0]?.image_uris?.normal,
          foil: !!input.foil,
          eur: Number(printing.prices?.[input.foil ? 'eur_foil' : 'eur']) || null,
        };
      }
      requireTrade(item?.name && !basic(item), 'basic');
      const existing = list.find((c) => !!c.source === (side === 'b') && matches(item, c));
      if (existing) existing.qty++;
      else {
        const { name, set, set_name, cn, img, type_line, colors, rarity, eur, foil } = item;
        const source =
          side === 'b' ? { binder: item.binder || null, condition: item.cond || 'NM' } : undefined;
        list.push({
          name,
          set,
          set_name,
          cn,
          img,
          type_line,
          colors,
          rarity,
          eur,
          foil: !!foil,
          qty: 1,
          source,
          wb: item.border_color === 'white' ? 1 : 0,
        });
      }
    }
    if (side === 'b' && delta !== -1) reserve(rows, list, project(rows).cards);
  }
  save('trade', draft);
}
