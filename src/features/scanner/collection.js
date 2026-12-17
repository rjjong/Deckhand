// SPDX-License-Identifier: AGPL-3.0-or-later
const scannerCollectionKey = (name) =>
  String(name || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase();

function scannerCollectionCounts() {
  const counts = new Map();
  for (const item of collectionTrackedItems()) {
    const key = scannerCollectionKey(item.name);
    counts.set(key, (counts.get(key) || 0) + (Number(item.qty) || 0));
  }
  return counts;
}

// Every scan is one physical copy. Quick-add uses Near Mint/nonfoil; review
// can supply its chosen condition and finish.
function scannerAddToCollection(cards, binder = null, { cond = 'NM', foil = false } = {}) {
  cards = collectionTrackedItems(cards);
  if (!cards.length) return 0;
  for (const card of cards) {
    const slim = colFoilSlim(slimForCollection(card, true), card, foil);
    const same = state.collection.items.find(
      (item) =>
        item.name === slim.name &&
        item.set === slim.set &&
        (item.cn || '') === slim.cn &&
        item.cond === cond &&
        !!item.foil === foil &&
        (item.binder || null) === binder,
    );
    if (same) same.qty = (Number(same.qty ?? 1) || 0) + 1;
    else
      state.collection.items.unshift({
        ...slim,
        qty: 1,
        cond,
        binder,
        addedAt: Date.now(),
      });
    state.collection.wantsManual = state.collection.wantsManual.filter(
      (item) => item.name !== slim.name,
    );
  }
  saveCollection();
  return cards.length;
}
