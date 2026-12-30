// Short-lived editor history. A replacement deck from sync or restore gets a
// new history, even if it has the same ID. Nothing here enters the sync payload.
const deckEdits = new WeakMap();
const editFields = [
  'name', 'format', 'folderId', 'description', 'primer', 'cover', 'coverArt', 'bracket',
  'companion', 'virtual', 'tagHide', 'houseRules', 'landSettings',
];

function deckEditSnapshot(deck) {
  const fields = Object.fromEntries(editFields.map(key => [key, deck[key]]));
  fields.houseRules = normalizeDeckHouseRules(deck.houseRules);
  // Copy mutable slots but share the heavier, immutable printing data. Keep
  // the journal linked to the right copy even for identical basic lands.
  const copies = new Map();
  function copy(card) {
    if (!card) return card;
    if (!copies.has(card)) copies.set(card, { ...card });
    return copies.get(card);
  }
  const data = {
    ...structuredClone(fields),
    admiral: copy(deck.admiral), partner: copy(deck.partner),
    cards: (deck.cards || []).map(copy),
    maybeboard: (deck.maybeboard || []).map(copy),
    sideboard: (deck.sideboard || []).map(copy),
    changelog: (deck.changelog || []).map(e => e && { ...e, card: copy(e.card), prev: copy(e.prev) }),
  };
  // Background pricing, rules refreshes and save timestamps aren't edits.
  const slot = c => c && [c.name, c.id, c.set, c.collector_number, !!c._foilPick, !!c.proxy, !!c.pin, !!c._playingMissing];
  const key = JSON.stringify([
    fields, slot(data.admiral), slot(data.partner), data.cards.map(slot),
    data.maybeboard.map(slot), data.sideboard.map(slot),
    data.changelog.map(e => e && [e.id, e.undone, e.reason]),
  ]);
  return { data, key };
}

// A deck addition can also acquire an owned copy, consume a want or move a
// printing from a binder. Track just the affected names for that one action.
function deckStockRows(names) {
  const rows = {};
  for (const key of ['items', 'wantsManual', 'wantsExclude']) {
    rows[key] = [];
    (state.collection[key] || []).forEach((item, index) => {
      if (item && names.has(playingNameKey(item.name ?? item))) rows[key].push({ index, item });
    });
  }
  return structuredClone(rows);
}

function watchDeckStock(deck, cards) {
  const edits = deckEdits.get(deck);
  if (!edits || edits.stock || !cards.length || state.activeDeckId !== deck.id) return;
  const names = new Set(cards.map(c => playingNameKey(c.name)));
  edits.stock = { names, before: deckStockRows(names) };
}

function stockMatches(a, b) {
  return Object.keys(a).every(key =>
    JSON.stringify(a[key].map(row => row.item)) === JSON.stringify(b[key].map(row => row.item)));
}

function recordDeckEdit(deck, { typing, automatic } = {}) {
  const edits = deckEdits.get(deck);
  if (!edits || edits.restoring || playingReconcileSaving) return;
  if (!cardPanelEnabled() || state.activeDeckId !== deck.id ||
      (state.screen !== 'decklist' && state.searchDeckId !== deck.id)) {
    deckEdits.delete(deck);
    return;
  }
  const next = deckEditSnapshot(deck);
  const stock = edits.stock;
  edits.stock = null;
  if (stock) stock.after = deckStockRows(stock.names);
  const changedStock = stock && !stockMatches(stock.before, stock.after);
  if (!automatic && (next.key !== edits.current.key || changedStock)) {
    const now = Date.now();
    if (!typing || typing !== edits.typing || now - edits.time > 1000 || changedStock) {
      edits.undo.push({ snapshot: edits.current, stock: changedStock ? stock : null });
      if (edits.undo.length > 50) edits.undo.shift();
    }
    edits.typing = typing;
    edits.time = now;
    edits.redo.length = 0;
    updateDeckEditButtons(deck);
  }
  edits.current = next;
}

function updateDeckEditButtons(deck) {
  const edits = deckEdits.get(deck);
  const row = document.getElementById('deckMeterRow');
  if (!row || deck.id !== state.activeDeckId) return;
  for (const button of row.querySelectorAll('[data-deck-step]'))
    button.disabled = !edits?.[button.dataset.deckStep].length;
}

function wireDeckEdits(row, deck) {
  if (!deckEdits.has(deck))
    deckEdits.set(deck, { current: deckEditSnapshot(deck), undo: [], redo: [] });
  for (const button of row.querySelectorAll('[data-deck-step]'))
    button.onclick = () => stepDeckEdit(deck, button.dataset.deckStep);
  updateDeckEditButtons(deck);
}

function stepDeckEdit(deck, direction) {
  const edits = deckEdits.get(deck);
  const step = edits?.[direction].at(-1);
  if (!step || getDeck(state.activeDeckId) !== deck || state.screen !== 'decklist' ||
      state.builderTab !== 'list' || !cardPanelEnabled()) return;
  const { snapshot, stock } = step;
  const undo = direction === 'undo';
  const sheet = activeDialog('cardSheetOverlay');
  const context = sheet?._cardPanelContext;
  if (edits.current.key !== deckEditSnapshot(deck).key ||
      (stock && !stockMatches(deckStockRows(stock.names), undo ? stock.after : stock.before))) {
    deckEdits.delete(deck);
    wireDeckEdits(document.getElementById('deckMeterRow'), deck);
    toast('Your deck or collection changed elsewhere. Edit history has been reset.');
    return;
  }
  edits.restoring = true;
  try {
    edits[direction].pop();
    edits[undo ? 'redo' : 'undo'].push({ snapshot: edits.current, stock });
    edits.typing = null;
    state._dlSel = null;
    state.inspireCache = {};
    for (const [key, value] of Object.entries(snapshot.data)) {
      if (value === undefined) delete deck[key];
      else deck[key] = value;
    }
    if (stock) {
      for (const [key, rows] of Object.entries(undo ? stock.before : stock.after)) {
        const keep = (state.collection[key] || []).filter(item =>
          !item || !stock.names.has(playingNameKey(item.name ?? item)));
        for (const {index, item} of rows) keep.splice(index, 0, structuredClone(item));
        state.collection[key] = keep;
      }
      saveCollection();
    }
    scheduleSave(deck);
    edits.current = deckEditSnapshot(deck);
  } finally {
    edits.restoring = false;
  }
  paintDeckPrice(deck);
  render();
  if (context?.kind === 'deck' && context.deck === deck) {
    // Rebind the panel's quantity and proxy controls to the restored slot.
    const { card, loc, idx } = context;
    const match = playingDeckCards(deck).filter(c => c.name === card.name);
    const same = deckSelectionCard(deck, loc, idx);
    const copy = match.includes(same) ? same : match.find(c => c.id === card.id) || match[0];
    const slot = copy && playingDeckSlot(deck, copy);
    renderCardSheet(deck, copy || card, slot?.loc || (isCommandSlot(loc) ? 'main' : loc),
      slot?.index ?? -1, { scrollTop: sheet.querySelector('main').scrollTop });
  }
}
