// services / collection-storage

const COLLECTION_BASIC_LAND_NAMES = new Set([
  'plains',
  'island',
  'swamp',
  'mountain',
  'forest',
  'wastes',
  'snow-covered plains',
  'snow-covered island',
  'snow-covered swamp',
  'snow-covered mountain',
  'snow-covered forest',
]);

function isCollectionBasicLand(card) {
  if (!card) return false;
  const name = String(card.name || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase();
  if (COLLECTION_BASIC_LAND_NAMES.has(name)) return true;
  const type = String(card.type_line || card.card_faces?.[0]?.type_line || '').split(/[—–]/)[0];
  return /\bBasic\b/i.test(type) && /\bLand\b/i.test(type);
}

// Preserve existing records in backups while excluding basics from app inventory.
function collectionTrackedItems(items = state.collection?.items || []) {
  return items.filter((item) => !isCollectionBasicLand(item));
}

/* ---------- Collection: binders + owned cards, stored locally ---------- */
function loadCollection() {
  try {
    const v = JSON.parse(localStorage.getItem(LS_PREFIX + 'collection') || 'null');
    if (v && Array.isArray(v.items) && Array.isArray(v.binders)) {
      if (!Array.isArray(v.wantsExclude)) v.wantsExclude = [];
      if (!Array.isArray(v.wantsManual)) v.wantsManual = [];
      return v;
    }
  } catch (e) {}
  return { binders: [], items: [], wantsExclude: [], wantsManual: [] };
}

// A sync refresh can replace every object while the printing picker is open.
// Reconnect by the complete inventory key, never by position or name alone.
function currentCollectionStack(item) {
  const items = state.collection.items;
  if (!item || items.includes(item)) return item;
  const key = syncItemKey(item);
  return items.find((entry) => syncItemKey(entry) === key);
}

function changeCollectionPrinting(original, printing) {
  return updateCollectionPrinting(original, slimForCollection(printing, true));
}

function updateCollectionPrinting(original, changes) {
  const item = currentCollectionStack(original);
  if (!item) {
    toast('This copy has changed or was removed. Reopen it from your collection.');
    return null;
  }
  const items = state.collection.items;
  const key = syncItemKey({ ...item, ...changes });
  if (playingBinderStack(item) && key !== syncItemKey(item)) {
    // Reserve the original deck printings before updating the binder. Keep
    // inventory references stable for the open card and its neighbours.
    const owned = ownedCardStacks(item);
    const copies = separateBinderCopies(owned, physicalPlayingSlots(item), item);
    if (copies.length)
      item.qty = Math.max(1, Number(item.qty ?? 1) - copies.length + separateBinderQty(item, copies));
    const stacks = new Map(owned.map((row) => [syncItemKey(row), row]));
    for (const copy of copies) {
      const copyKey = syncItemKey(copy);
      const stack = stacks.get(copyKey);
      if (stack) stack.qty = Number(stack.qty ?? 1) + 1;
      else {
        items.push(copy);
        stacks.set(copyKey, copy);
      }
    }
  }
  Object.assign(item, changes);
  // Matching stacks share a sync key. Combine quantities before saving so
  // projecting the collection into sync records cannot overwrite a stack.
  const duplicate = items.find((other) => other !== item && other.name === item.name && syncItemKey(other) === key);
  if (duplicate) {
    item.qty = Number(item.qty ?? 1) + Number(duplicate.qty ?? 1);
    items.splice(items.indexOf(duplicate), 1);
  }
  saveCollection();
  state._colDirty = true;
  if (state.screen === 'collection') render();
  return item;
}

function refreshCollectionPrintingImage(item, printing) {
  if (
    !item.set ||
    !item.cn ||
    String(item.set).toLowerCase() !== printing.set ||
    String(item.cn) !== String(printing.collector_number) ||
    printing.image_status === 'missing' ||
    printing.image_status === 'placeholder'
  )
    return false;
  // Only refresh images from Scryfall and keep custom art intact.
  const saved = String(item.img || '').match(
    /^https:\/\/(?:cards\.scryfall\.io|img\.scryfall\.com)\/(?:cards\/)?([^/]+)\//i,
  );
  if (item.img && !saved) return false;
  const images = printing.image_uris || printing.card_faces?.[0]?.image_uris;
  if (!images) return false;
  const format = saved?.[1];
  const preferred = /^(normal|grid|jpeg|large|display|png)$/.test(format) ? images[format] : null;
  const image =
    preferred || images.normal || images.grid || images.jpeg || images.large || images.display || images.png;
  if (typeof image !== 'string' || !image || image === item.img) return false;
  item.img = image;
  if (printing.border_color) item.border_color = printing.border_color;
  return true;
}

function saveCollectionMetadataRefresh() {
  _syncQuiet++;
  try {
    saveCollection();
  } finally {
    _syncQuiet--;
  }
}

/* Collection items froze their price (it.eur) on the day they were added —
   which made the total-value graph a flat recording of a number that could
   not move. Once a day, when the collection opens, every unique printing is
   re-priced in batches through /cards/collection (exact set+number identifiers via
   postWithTimeout, honoring the POST rule), it.eur thaws to the live trend,
   per-card breadcrumbs are left, and the header total re-renders — so the
   graphs finally track the market instead of the import date. The same responses
   refresh stored art for exact printings. */
async function repriceCollectionDaily() {
  try {
    // Price data is cached daily; opening the collection is not a live-price poll.
    const KEY = LS_PREFIX + 'colRepriceAt:printing-finish-v2';
    const last = parseInt(localStorage.getItem(KEY) || '0', 10) || 0;
    if (Date.now() - last < 24 * 3600 * 1000) return;
    const today = String(Date.now());
    const items = collectionTrackedItems();
    if (!items || !items.length) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    localStorage.setItem(KEY, today);
    const uniq = new Map();
    items.forEach((it) => {
      if (it && it.name) {
        const k = it.name + '|' + (it.set || '') + '|' + (it.cn || '');
        if (!uniq.has(k)) uniq.set(k, it);
      }
    });
    const ids = Array.from(uniq.values()).map((it) =>
      it.set && it.cn
        ? { set: it.set, collector_number: String(it.cn) }
        : it.set
          ? { name: it.name, set: it.set }
          : { name: it.name },
    );
    let changed = false;
    for (let i = 0; i < ids.length; i += 75) {
      const chunk = ids.slice(i, i + 75);
      try {
        const r = await postWithTimeout(
          `${SF_BASE}/cards/collection`,
          { identifiers: chunk },
          6000,
        );
        if (!r || !r.ok) continue;
        const data = await r.json();
        const got = new Map();
        (data.data || []).forEach((f) => {
          got.set(f.name + '|' + (f.set || '') + '|' + (f.collector_number || ''), f);
          // Only old rows without a collector number use the name fallback.
          got.set(f.name + '|' + (f.set || ''), f);
        });
        items.forEach((it) => {
          const fresh = got.get(it.name + '|' + (it.set || '') + (it.cn ? '|' + it.cn : ''));
          if (!fresh) return;
          if (refreshCollectionPrintingImage(it, fresh)) changed = true;
          const e = printEur(fresh, !!it.foil);
          if (e !== it.eur) {
            it.eur = e;
            changed = true;
          }
          if (e != null) noteCardPrice({ ...fresh, _foilPick: !!it.foil }, e);
        });
      } catch (err) {}
    }
    if (changed) {
      saveCollectionMetadataRefresh();
      recordCollectionTotal(collectionTotalValue(state.collection.items));
      if (state.screen === 'collection') render(); // header total + '__col' breadcrumb re-record
    }
  } catch (err) {}
}

function saveCollection() {
  if (typeof queueDailyPush === 'function') queueDailyPush();
  const changedDecks = reconcilePlayingOwnership();
  // Also record edits made from card details, scans, decks or trades.
  if (!_syncQuiet) {
    try {
      recordCollectionTotal(collectionTotalValue(state.collection.items));
    } catch {
      /* A damaged history cache must not stop inventory from being saved. */
    }
  }
  state._ownedSet = null;
  if (typeof refreshCardCollectionQuantities === 'function') refreshCardCollectionQuantities();
  if (state.screen === 'decklist' && state.builderTab === 'list') {
    const deck = changedDecks.find((deck) => deck.id === state.activeDeckId);
    if (deck && typeof refreshDecklistBox === 'function') refreshDecklistBox(deck);
  }
  saveLocalCollection(JSON.stringify(state.collection));
}

const COL_CONDS = [
  ['MT', 'Mint'],
  ['NM', 'Near Mint'],
  ['EX', 'Excellent'],
  ['GD', 'Good'],
  ['LP', 'Light Played'],
  ['PL', 'Played'],
  ['PO', 'Poor'],
];

// Only constrain the choice when the printing has known finish data.
function requiredPrintingFoil(card) {
  const finishes = card.finishes || [];
  if (!finishes.length) return card.foil === true && card.nonfoil === false ? true : null;
  if (!finishes.includes('foil') && !finishes.includes('etched')) return false;
  return finishes.includes('nonfoil') ? null : true;
}

// Mark a copy as foil, with the printing's foil price when there is one.
function colFoilSlim(slim, card, foil) {
  if (!(requiredPrintingFoil(card) ?? foil)) {
    if (slim.foil) {
      delete slim.foil;
      slim.eur = printEur(card, false);
    }
    return slim;
  }
  slim.foil = true;
  slim.eur = printEur(card, true);
  return slim;
}

function slimForCollection(card, exactPrinting = false) {
  return {
    name: card.name,
    set: card.set,
    set_name: card.set_name || '',
    cn: card.collector_number || '',
    img: exactPrinting ? cardImageMedRaw(card) : cardImageMed(card),
    eur: printEur(card, card._foilPick === true),
    type_line: card.type_line || '',
    colors: card.color_identity || card.colors || [],
    foil: card._foilPick ? true : undefined,
    mv: typeof card.cmc === 'number' ? card.cmc : undefined,
    cc: Array.isArray(card.colors)
      ? card.colors
      : card.card_faces && card.card_faces[0] && Array.isArray(card.card_faces[0].colors)
        ? card.card_faces[0].colors
        : undefined,
    rarity: card.rarity || '',
    border_color: card.border_color || '',
    legal_std: (card.legalities && card.legalities.standard) || '',
    legal_cmd: (card.legalities && card.legalities.commander) || '',
  };
}

/* The Banned / Illegal marker on a collection tile speaks Commander, the
   format a loose card is most often built into; the format filter above the
   collection judges every other format. Older items saved before we stored
   legalities fall back to the ban list. */
function collectionCardStatus(it, legalCodeSet) {
  const nm = norm(it.name || '');
  if (isPreviewCard(it)) return null; // 1.19: a spoiler becomes legal by itself on release day

  // pillars list. (Sol Ring wore a BANNED pill because an old branch
  // consulted bannedSet first.)
  if (it.legal_cmd === 'banned') return 'banned';
  if (it.legal_cmd && it.legal_cmd !== 'legal') return 'illegal'; // not_legal (e.g. un-set cards)
  if (!it.legal_cmd && cmdrBanSet().has(nm)) return 'banned'; // old items without stored legalities
  return null;
}
