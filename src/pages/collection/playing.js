// Playing is a view of owned copies used by decks, never a second inventory.
function playingNameKey(name) {
  return String(name || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase();
}

function playingDeckCards(deck) {
  return deckLeaders(deck).concat(
    deck.cards || [],
    deckBoard(deck, 'side'),
    deckBoard(deck, 'maybe'),
  );
}

function playingDeckDemand(extraDeck, nameKey) {
  const decks = (state.decksIndex || []).slice();
  if (extraDeck && !decks.some((deck) => deck.id === extraDeck.id)) decks.push(extraDeck);
  const demand = new Map();
  for (const deck of decks) {
    for (const card of playingDeckCards(deck)) {
      if (!card?.name) continue;
      const key = playingNameKey(card.name);
      if ((nameKey != null && key !== nameKey) || isCollectionBasicLand(card)) continue;
      if (!demand.has(key))
        demand.set(key, { name: card.name, card, physical: [], proxies: [], decks: new Set() });
      const entry = demand.get(key);
      (deck.virtual || card.proxy ? entry.proxies : entry.physical).push({ card, deck });
      entry.decks.add(deck.name || 'Untitled deck');
    }
  }
  return demand;
}

function playingOwnedCounts() {
  const counts = new Map();
  for (const item of collectionTrackedItems()) {
    const key = playingNameKey(item.name);
    counts.set(key, (counts.get(key) || 0) + Math.max(0, Number(item.qty ?? 1) || 0));
  }
  return counts;
}

function playingDeckCopy(card, proxy = !!card.proxy) {
  const copy = { ...card, proxy };
  if (proxy) copy._foilPick = false;
  delete copy._playingOwned;
  delete copy._playingMovedCondition;
  delete copy._playingMissing;
  delete copy._wantsDismissed;
  return copy;
}

function releaseDeckCopyAsProxy(card) {
  if (!card.proxy || card._playingMissing) delete card._wantsDismissed;
  const changed =
    card.proxy !== true ||
    !!card._foilPick ||
    '_playingOwned' in card ||
    '_playingMovedCondition' in card ||
    '_playingMissing' in card;
  card.proxy = true;
  card._foilPick = false;
  delete card._playingOwned;
  delete card._playingMovedCondition;
  delete card._playingMissing;
  return changed;
}

function setDeckVirtual(deck, virtual) {
  deck.virtual = virtual;
  if (virtual) {
    for (const card of playingDeckCards(deck)) releaseDeckCopyAsProxy(card);
  }
  state._colDirty = true;
  scheduleSave(deck);
}

// Never invent inventory when an old deck, a restore or a collection change
// leaves a deck slot without an owned copy. Automatic proxies can become owned
// again when inventory arrives; an explicitly chosen proxy stays a proxy.
let playingReconcileSaving = false;
function reconcilePlayingOwnership(extraDeck, { skipDeck = null, persist = true } = {}) {
  if (playingReconcileSaving || (typeof _syncBusy !== 'undefined' && _syncBusy)) return [];
  const changed = new Set();
  const decks = (state.decksIndex || []).slice();
  if (extraDeck && !decks.some((deck) => deck.id === extraDeck.id)) decks.push(extraDeck);
  for (const deck of decks) {
    for (const card of playingDeckCards(deck)) {
      if (deck.virtual) {
        if (releaseDeckCopyAsProxy(card)) changed.add(deck);
        continue;
      }
      if (card.proxy && card._foilPick) {
        card._foilPick = false;
        changed.add(deck);
      }
      if (
        isCollectionBasicLand(card) &&
        (card.proxy || card._playingMissing || card._playingOwned || card._wantsDismissed)
      ) {
        card.proxy = false;
        delete card._playingMissing;
        delete card._playingOwned;
        delete card._wantsDismissed;
        changed.add(deck);
      }
    }
  }
  const owned = playingOwnedCounts();
  for (const [key, entry] of playingDeckDemand(extraDeck)) {
    let remaining = owned.get(key) || 0;
    const eligible = entry.physical
      .slice()
      .sort((a, b) => Number(b.card.proxy === false) - Number(a.card.proxy === false))
      .concat(entry.proxies.filter(({ card, deck }) => !deck.virtual && card._playingMissing));
    for (const { card, deck } of eligible) {
      const proxy = remaining <= 0;
      if (!proxy) remaining--;
      if (card.proxy !== proxy || !!card._playingMissing !== proxy) {
        card.proxy = proxy;
        if (proxy) {
          card._foilPick = false;
          card._playingMissing = true;
          delete card._playingOwned;
        } else {
          delete card._playingMissing;
          delete card._wantsDismissed;
        }
        changed.add(deck);
      }
    }
  }
  if (persist && changed.size) {
    playingReconcileSaving = true;
    try {
      for (const deck of changed) if (deck !== skipDeck) scheduleSave(deck);
    } finally {
      playingReconcileSaving = false;
    }
  }
  return Array.from(changed);
}

function playingStackMatches(item, card) {
  return (
    playingNameKey(item.name) === playingNameKey(card.name) &&
    String(item.set || '').toLowerCase() === String(card.set || '').toLowerCase() &&
    String(item.cn || '') === String(card.collector_number || '') &&
    !!item.foil === !!card._foilPick
  );
}

function* allocatePlayingCopies(owned, physical) {
  const remaining = new Map(owned.map((item) => [item, Number(item.qty ?? 1)]));
  // Explicit physical additions take priority over legacy deck slots.
  const slots = physical
    .slice()
    .sort((a, b) => Number(b.card.proxy === false) - Number(a.card.proxy === false));
  const reserve = (item) => remaining.set(item, remaining.get(item) - 1);
  const assigned = new Map();
  // Reserve transferred copies before legacy assignments can claim the newly
  // unfiled stack. The condition distinguishes otherwise identical printings.
  for (const slot of slots) {
    const condition = slot.card._playingMovedCondition;
    if (!condition) continue;
    const item = owned.find(
      (candidate) =>
        !candidate.binder &&
        remaining.get(candidate) > 0 &&
        (candidate.cond || 'NM') === condition &&
        playingStackMatches(candidate, slot.card),
    );
    if (!item) continue;
    assigned.set(slot, item);
    reserve(item);
  }
  // Match known printings first so a legacy slot that needs a fallback
  // cannot claim a copy reserved by a later exact match.
  // A new binder scan is prepended to inventory. Prefer unfiled copies of
  // the same printing so it cannot displace a deck copy into Unsorted.
  const unfiled = owned.filter((item) => !item.binder);
  for (const slot of slots) {
    if (assigned.has(slot)) continue;
    const matches = (item) => remaining.get(item) > 0 && playingStackMatches(item, slot.card);
    const item = unfiled.find(matches) || owned.find(matches);
    if (!item) continue;
    assigned.set(slot, item);
    reserve(item);
  }
  // Scans are prepended. For name-only matches use older inventory first
  // so a new binder stack cannot displace an existing deck copy into Unsorted.
  // Legacy stacks without an added date predate timestamped additions.
  const fallback =
    assigned.size < slots.length
      ? owned.slice().sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0))
      : [];
  for (const slot of slots) {
    const { card, deck } = slot;
    let item = assigned.get(slot);
    if (!item) {
      item = fallback.find((candidate) => remaining.get(candidate) > 0);
      if (!item) continue;
      reserve(item);
    }
    yield { item, deck, card };
  }
}

// Per-stack deck assignments use the same rules as the Playing folder.
function playingStackDecks(item) {
  const key = playingNameKey(item.name);
  const owned = collectionTrackedItems().filter(
    (candidate) => playingNameKey(candidate.name) === key,
  );
  const physical = playingDeckDemand(undefined, key).get(key)?.physical || [];
  const decks = new Map();
  for (const assignment of allocatePlayingCopies(owned, physical)) {
    if (assignment.item !== item) continue;
    const { deck, card } = assignment;
    if (!decks.has(deck.id)) decks.set(deck.id, { deck, cards: [] });
    decks.get(deck.id).cards.push(card);
  }
  return decks;
}

function computePlaying() {
  const allocated = new Map();
  const byName = new Map();
  for (const item of collectionTrackedItems()) {
    const key = playingNameKey(item.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(item);
  }
  for (const [key, entry] of playingDeckDemand()) {
    for (const { item, deck } of allocatePlayingCopies(byName.get(key) || [], entry.physical)) {
      if (!allocated.has(item))
        allocated.set(item, { ...item, qty: 0, decks: [], _collectionItem: item });
      const row = allocated.get(item);
      row.qty++;
      const name = deck.name || 'Untitled deck';
      if (!row.decks.includes(name)) row.decks.push(name);
    }
  }
  return Array.from(allocated.values());
}

function ownedCardStacks(card) {
  const key = playingNameKey(card.name);
  if (!key || isCollectionBasicLand(card)) return [];
  return collectionTrackedItems(
    (state.collection?.items || []).filter(
      (item) => playingNameKey(item.name) === key && Number(item.qty ?? 1) > 0,
    ),
  );
}

function collectionCardLocations(card) {
  const items = ownedCardStacks(card);
  const printings = new Map();
  const groups = new Map();
  const remaining = new Map();
  for (const item of items) {
    const set = String(item.set || '').toLowerCase();
    const number = String(item.cn || '');
    const foil = !!item.foil;
    const key = JSON.stringify([set, number, foil]);
    if (!printings.has(key))
      printings.set(key, { set, number, foil, setName: '', quantity: 0, locations: new Map() });
    const group = printings.get(key);
    const quantity = Number(item.qty ?? 1);
    group.setName ||= item.set_name;
    group.quantity += quantity;
    groups.set(item, group);
    remaining.set(item, quantity);
  }
  if (!items.length) return printings;
  const add = (item, key, location, quantity) => {
    const locations = groups.get(item).locations;
    if (!locations.has(key)) locations.set(key, { item, ...location, quantity: 0 });
    locations.get(key).quantity += quantity;
  };
  const name = playingNameKey(card.name);
  const physical = playingDeckDemand(undefined, name).get(name)?.physical || [];
  for (const { item, deck, card: slot } of allocatePlayingCopies(items, physical)) {
    remaining.set(item, remaining.get(item) - 1);
    add(item, 'deck:' + deck.id, { deck, slot }, 1);
  }
  for (const [item, quantity] of remaining) {
    if (quantity > 0) add(item, 'binder:' + (item.binder || ''), {}, quantity);
  }
  return printings;
}

// Unsorted contains unfiled spare copies, excluding the visible Wants list.
// View rows link to inventory so displaying a partial stack never duplicates it.
function collectionUnsortedItems() {
  const allocated = new Map(computePlaying().map((row) => [row._collectionItem, row.qty]));
  const wanted = new Set(computeWants().map((row) => playingNameKey(row.name)));
  return collectionTrackedItems().flatMap((item) => {
    if (item.binder || wanted.has(playingNameKey(item.name))) return [];
    const quantity = Math.max(0, Number(item.qty ?? 1) || 0);
    const spare = Math.max(0, quantity - (allocated.get(item) || 0));
    if (!spare) return [];
    return [spare === quantity ? item : { ...item, qty: spare, _collectionItem: item }];
  });
}

function collectionMoveCopies(item, quantity, binder) {
  const destination = binder || null;
  if ((item.binder || null) === destination) return item;
  const amount = Math.min(quantity, Number(item.qty ?? 1) || 0);
  if (amount <= 0) return null;
  const twin = state.collection.items.find(
    (candidate) =>
      candidate !== item &&
      playingNameKey(candidate.name) === playingNameKey(item.name) &&
      candidate.set === item.set &&
      String(candidate.cn || '') === String(item.cn || '') &&
      !!candidate.foil === !!item.foil &&
      candidate.cond === item.cond &&
      (candidate.binder || null) === destination,
  );
  if (twin) {
    twin.qty = (Number(twin.qty ?? 1) || 0) + amount;
    item.qty = (Number(item.qty ?? 1) || 0) - amount;
    if (!item.qty) state.collection.items.splice(state.collection.items.indexOf(item), 1);
    return twin;
  } else if (amount < Number(item.qty ?? 1)) {
    item.qty -= amount;
    const moved = { ...item, qty: amount, binder: destination };
    state.collection.items.push(moved);
    return moved;
  } else {
    item.binder = destination;
    return item;
  }
}

function collectionMoveSources(item, playingOnly) {
  const sources = Array.from(playingStackDecks(item).values(), ({ deck, cards }) => ({
    type: 'deck',
    id: deck.id,
    name: deck.name || 'Untitled deck',
    deck,
    cards,
    quantity: cards.length,
  }));
  const spare =
    Math.floor(Number(item.qty ?? 1)) - sources.reduce((sum, source) => sum + source.quantity, 0);
  if ((!playingOnly || !sources.length) && spare > 0) {
    const id = item.binder || '';
    sources.unshift({
      type: 'binder',
      id,
      name: id ? brBinderName(id) : 'Unsorted',
      quantity: spare,
    });
  }
  return sources;
}

function playingDeckSlot(deck, card) {
  if (deck.admiral === card) return { loc: 'admiral', index: -1 };
  if (deck.partner === card) return { loc: 'partner', index: -1 };
  for (const loc of ['main', 'side', 'maybe']) {
    const index = deckBoard(deck, loc).indexOf(card);
    if (index >= 0) return { loc, index };
  }
  return null;
}

function removePlayingDeckCopy(deck, card, { loc, index } = playingDeckSlot(deck, card)) {
  if (card === deckCompanion(deck)) delete deck.companion;
  if (loc === 'admiral' || loc === 'partner') {
    deck[loc] = null;
    state.inspireCache = {};
  } else deckBoard(deck, loc).splice(index, 1);
  const type =
    loc === 'admiral'
      ? 'admiralOff'
      : loc === 'side'
        ? 'removeSide'
        : loc === 'maybe'
          ? 'removeMaybe'
          : 'remove';
  logDeckChange(deck, { type, name: card.name, card, slot: loc });
}

function planCollectionDeckMove(deck, card, item, source, quantity) {
  if (!deck) return { error: 'This deck is no longer available.' };
  if (deck.virtual) return { error: 'Virtual decks only accept proxies.' };
  const format = deckFormat(deck);
  const maximum = deckSpec(deck).max;
  let warning = '';
  let unverified = false;
  if (deck.cards.length + deckLeaders(deck).length + quantity > maximum)
    warning = `This move would exceed the ${maximum}-card limit.`;
  const preview = { ...deck, cards: deck.cards.slice() };
  const printing = colSlimCard(item);
  const copies = [];
  for (let i = 0; i < quantity; i++) {
    const slot = source.cards?.[i];
    const copy = playingDeckCopy(
      {
        ...slot,
        ...card,
        ...printing,
        type_line: card.type_line || slot?.type_line || item.type_line,
        color_identity: card.color_identity ?? slot?.color_identity ?? item.colors,
        legalities: {
          commander: item.legal_cmd,
          standard: item.legal_std,
          ...slot?.legalities,
          ...card.legalities,
        },
        pin: 1,
      },
      false,
    );
    if (!warning) {
      const reason =
        !deck.admiral && !deckIsConstructed(deck)
          ? 'This deck has no commander.'
          : deckAddError(preview, copy);
      if (reason) {
        warning =
          i > 0 && atCopyLimit(preview, copy)
            ? `This move would exceed the ${copyLimit(copy, deck)}-copy limit.`
            : reason;
      } else {
        const verdict = fmtVerdict(copy, format);
        unverified =
          verdict === 'unknown' ||
          (format === 'commander' && verdict !== 'preview' && !knownCardLegality(copy, format)) ||
          (!deckIsConstructed(deck) && !Array.isArray(copy.color_identity));
        if (unverified) warning = `Could not verify this card’s legality in ${fmtLabelOf(format)}.`;
      }
    }
    copy._playingMovedCondition = item.cond || 'NM';
    copies.push(copy);
    preview.cards.push(copy);
  }
  return { copies, warning, unverified };
}

// Deck additions here use existing stock. Confirm the current warning before any mutation.
function transferCollectionCopies(card, item, source, destination, quantity, acceptedWarning) {
  const deck = destination.type === 'deck' ? getDeck(destination.id) : null;
  const plan =
    destination.type === 'deck' ? planCollectionDeckMove(deck, card, item, source, quantity) : null;
  if (plan?.error) return { error: plan.error };
  if (plan?.warning && plan.warning !== acceptedWarning) return { warning: plan.warning };
  const slots = source.cards?.slice(0, quantity) || [];
  for (const slot of slots) removePlayingDeckCopy(source.deck, slot);
  if (source.deck) reconcilePartner(source.deck);
  const survivor = collectionMoveCopies(item, quantity, deck ? null : destination.id);
  if (deck) {
    deck.cards.push(...plan.copies);
    for (const copy of plan.copies)
      logDeckChange(deck, { type: 'add', name: copy.name, card: copy });
  }
  if (source.deck) scheduleSave(source.deck);
  if (deck) scheduleSave(deck);
  saveCollection();
  state._colDirty = true;
  return { survivor };
}

// Only new additions can create owned copies; opening/syncing old decks cannot.
function ensurePlayingOwnership(deck, cards, { cond = 'NM' } = {}) {
  const demand = playingDeckDemand(deck);
  const owned = playingOwnedCounts();
  let changed = false;
  for (const card of cards) {
    if (deck.virtual || card.proxy) releaseDeckCopyAsProxy(card);
    if (isCollectionBasicLand(card)) continue;
    delete card._playingMissing;
    delete card._wantsDismissed;
    card.proxy = !!card.proxy;
    const key = playingNameKey(card.name);
    if (card.proxy) {
      state.collection.wantsExclude = state.collection.wantsExclude.filter(
        (name) => playingNameKey(name) !== key,
      );
      changed = true;
      continue;
    }
    if (card._playingOwned || (owned.get(key) || 0) >= (demand.get(key)?.physical.length || 0))
      continue;
    const slim = colFoilSlim(slimForCollection(card), card, !!card._foilPick);
    let item = state.collection.items.find(
      (item) => playingStackMatches(item, card) && item.cond === cond && !item.binder,
    );
    if (item) item.qty = (Number(item.qty) || 0) + 1;
    else {
      item = { ...slim, qty: 1, cond, binder: null, addedAt: Date.now() };
      state.collection.items.unshift(item);
    }
    card._playingOwned = {
      name: item.name,
      set: item.set,
      cn: item.cn,
      foil: !!item.foil,
      cond: item.cond,
      binder: item.binder || null,
    };
    owned.set(key, (owned.get(key) || 0) + 1);
    state.collection.wantsManual = state.collection.wantsManual.filter(
      (item) => playingNameKey(item.name) !== key,
    );
    changed = true;
  }
  if (changed) saveCollection();
}

function setPlayingProxy(deck, card, proxy, ownershipOptions) {
  if (deck.virtual) return;
  if (!!card.proxy === proxy && !card._playingMissing) return;
  delete card._playingMissing;
  delete card._wantsDismissed;
  if (proxy && card._playingOwned) {
    const linked = card._playingOwned;
    const item = state.collection.items.find(
      (item) =>
        playingNameKey(item.name) === playingNameKey(linked.name) &&
        item.set === linked.set &&
        item.cn === linked.cn &&
        !!item.foil === linked.foil &&
        item.cond === linked.cond &&
        (item.binder || null) === linked.binder,
    );
    if (item) {
      item.qty--;
      if (item.qty <= 0) state.collection.items.splice(state.collection.items.indexOf(item), 1);
    }
    delete card._playingOwned;
  }
  card.proxy = proxy;
  ensurePlayingOwnership(deck, [card], ownershipOptions);
  saveCollection();
  scheduleSave(deck);
}

function playingProxyOptionHtml(
  id,
  checked = false,
  label = 'Use proxies · Add to Wants',
  locked = false,
) {
  return `<label class="playing-proxy-option" for="${id}"><input type="checkbox" id="${id}"${checked || locked ? ' checked' : ''}${locked ? ' disabled' : ''}>${locked || id === 'newDeckVirtual' ? ICONS.virtualDeck : ICONS.proxy}<span>${locked ? 'Virtual deck · Proxies only' : label}</span></label>`;
}

function playingWantsRequired(name) {
  const key = playingNameKey(name);
  const entry = playingDeckDemand().get(key);
  return (
    !!entry &&
    (entry.proxies.some(({ card }) => !card._wantsDismissed) ||
      entry.physical.length > (playingOwnedCounts().get(key) || 0))
  );
}

// An acquired Wants copy can replace one proxy without creating another owned copy.
function fulfillPlayingProxy(name, quantity = 1) {
  const entry = playingDeckDemand().get(playingNameKey(name));
  if (!entry) return;
  let available = Math.max(
    0,
    (playingOwnedCounts().get(playingNameKey(name)) || 0) - entry.physical.length,
  );
  const proxies = entry.proxies
    .filter(({ deck }) => !deck.virtual)
    .sort((a, b) => Number(!!a.card._wantsDismissed) - Number(!!b.card._wantsDismissed));
  for (const { card, deck } of proxies) {
    if (quantity <= 0 || available <= 0) break;
    card.proxy = false;
    delete card._playingOwned;
    delete card._playingMissing;
    delete card._wantsDismissed;
    scheduleSave(deck);
    quantity--;
    available--;
  }
}
