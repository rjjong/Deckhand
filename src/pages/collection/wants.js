// Wants selection is keyed by card name, independently of owned collection rows.
function pruneWantsSelection(items) {
  const visible = new Set(items.map((item) => playingNameKey(item.name)));
  state.wantSel = new Set(Array.from(state.wantSel || []).filter((key) => visible.has(key)));
  if (!state.wantSel.size) state.wantSel = null;
}

function selectedWantedRows() {
  return computeWants(state.colFilter?.binder).filter((item) => state.wantSel?.has(playingNameKey(item.name)));
}

let wantsBulkBusy = false;

function paintWantsSelection() {
  const root = document.querySelector('.wants-page');
  if (!root) return;
  const rows = selectedWantedRows();
  const selected = rows.length > 0;
  root.classList.toggle('wants-selecting', selected);
  root.querySelectorAll('.want-tile').forEach((tile) => {
    const on = !!state.wantSel?.has(playingNameKey(tile.dataset.wn));
    tile.classList.toggle('csel', on);
    tile.setAttribute('aria-label', tile.dataset.wn + (on ? ', selected' : ''));
    const mark = tile.querySelector('.csel-mark');
    if (on && !mark) tile.insertAdjacentHTML('beforeend', '<span class="csel-mark">✓</span>');
    if (!on) mark?.remove();
  });
  const count = rows.reduce((sum, row) => sum + row.qty, 0);
  const label = wantsBulkBusy
    ? 'Adding selected cards…'
    : selected
      ? `${count} selected cards`
      : 'Add cards to collection';
  const button = root.querySelector('#binderFab');
  button.disabled = wantsBulkBusy;
  button.innerHTML = selected ? selFabLabel(count) : ICONS.plus;
  button.setAttribute('aria-label', label);
  button.title = label;
  root.querySelector('#wantSelectionCount').textContent = selected ? label : '';
}

function clearWantsSelection() {
  state.wantSel = null;
  paintWantsSelection();
}

function removeFromWantList(names, folder = state.colFilter?.binder) {
  const id = wantListId(folder);
  if (!id) return false;
  const keys = new Set(names.map(playingNameKey));
  state.collection.wantsManual = state.collection.wantsManual.filter(card => {
    if (!keys.has(playingNameKey(card.name)) || !card.listIds?.includes(id)) return true;
    card.listIds = card.listIds.filter(item => item !== id);
    return card.unlisted || card.listIds.length;
  });
  saveCollection();
  return true;
}

function dismissWantedCards(names) {
  if (removeFromWantList(names)) return;
  reconcilePlayingOwnership();
  const keys = new Set(names.map(playingNameKey));
  const changed = new Set();
  if (state.colFilter?.binder !== '__proxies__') {
    state.collection.wantsManual = state.collection.wantsManual.filter(
      (card) => !keys.has(playingNameKey(card.name)),
    );
    state.collection.wantsExclude = Array.from(new Set(state.collection.wantsExclude.concat(names)));
  }
  for (const [key, entry] of playingDeckDemand()) {
    if (!keys.has(key)) continue;
    for (const { card, deck } of entry.proxies) {
      if (card._wantsDismissed) continue;
      card._wantsDismissed = true;
      changed.add(deck);
    }
  }
  for (const deck of changed) scheduleSave(deck);
  saveCollection();
}

function wantedDeckChoices(rows) {
  const choices = new Map();
  const demand = playingDeckDemand();
  const owned = playingOwnedCounts();
  for (const row of rows) {
    const key = playingNameKey(row.name);
    const entry = demand.get(key);
    if (!entry) continue;
    const missing = entry.physical
      .slice()
      .sort((a, b) => Number(b.card.proxy === false) - Number(a.card.proxy === false))
      .slice(owned.get(key) || 0);
    for (const { deck, card } of entry.proxies.concat(missing)) {
      if (deck.virtual || card._wantsDismissed) continue;
      if (!choices.has(deck.id)) choices.set(deck.id, { deck, cards: new Map() });
      const slots = choices.get(deck.id).cards;
      if (!slots.has(key)) slots.set(key, []);
      if (slots.get(key).length < row.qty) slots.get(key).push(card);
    }
  }
  return choices;
}

function storeAcquiredWant(card, qty, binder) {
  const slim = colFoilSlim(slimForCollection(card), card, !!card._foilPick);
  const same = state.collection.items.find(
    (item) =>
      playingStackMatches(item, card) && item.cond === 'NM' && (item.binder || null) === binder,
  );
  if (same) same.qty = Number(same.qty ?? 1) + qty;
  else state.collection.items.unshift({ ...slim, qty, cond: 'NM', binder, addedAt: Date.now() });
  const key = playingNameKey(card.name);
  state.collection.wantsManual = state.collection.wantsManual.filter(
    (item) => playingNameKey(item.name) !== key,
  );
}

function addWantedCardsToDeck(rows, deckId, printing) {
  return acquireWantedDecks(rows, [deckId], printing);
}

function acquireWantedDecks(rows, ids, printing) {
  const choices = wantedDeckChoices(rows);
  const updated = [];
  let total = 0;
  for (const id of ids) {
    const choice = choices.get(id);
    if (!choice) continue;
    const added = acquireWantedSlots(choice, printing);
    if (!added) continue;
    total += added;
    updated.push(choice.deck);
  }
  if (!total) {
    toast('These cards are no longer needed.');
    return false;
  }
  // Reconcile ownership only after every selected slot has its physical copy.
  saveCollection();
  for (const deck of updated) scheduleSave(deck);
  const destination = updated.length > 1 ? updated.length + ' decks' : updated[0].name || 'Untitled deck';
  toast(`${total} ${total === 1 ? 'card' : 'cards'} added to ${destination}.`);
  if (state.screen === 'collection') render();
  return true;
}

function acquireWantedSlots(choice, printing) {
  const { deck, cards } = choice;
  let added = 0;
  for (const slots of cards.values()) {
    for (const slot of slots) {
      const position = playingDeckSlot(deck, slot);
      if (!position) continue;
      const acquired = printing || slot;
      const copy = { ...playingDeckCopy(acquired, false), _playingMovedCondition: 'NM' };
      if (printing) copy.pin = 1;
      if (position.loc === 'admiral' || position.loc === 'partner') deck[position.loc] = copy;
      else deckBoard(deck, position.loc)[position.index] = copy;
      storeAcquiredWant(acquired, 1, null);
      added++;
    }
  }
  return added;
}

// A selected Wants row acquires its displayed quantity, preserving deck copies.
function addWantedCardsToBinder(rows, cards, binder) {
  if (binder && !state.collection.binders.some((item) => item.id === binder))
    throw new Error('The destination binder is no longer available.');
  const wanted = new Map(computeWants(state.colFilter?.binder).map((row) => [playingNameKey(row.name), row]));
  const completed = new Set(),
    failed = [];
  let added = 0;
  rows.forEach((row, index) => {
    const key = playingNameKey(row.name);
    const qty = Math.min(row.qty, wanted.get(key)?.qty || 0);
    if (!qty) {
      completed.add(key);
      return;
    }
    const card = cards[index];
    if (!card || playingNameKey(card.name) !== key || isCollectionBasicLand(card)) {
      failed.push(row.name);
      return;
    }
    storeAcquiredWant(card, qty, binder);
    fulfillPlayingProxy(row.name, qty);
    completed.add(key);
    added += qty;
  });
  if (added) saveCollection();
  return { added, completed, failed };
}

async function addSelectedWantsToBinder() {
  if (wantsBulkBusy) return;
  const rows = selectedWantedRows();
  if (!rows.length) return;
  wantsBulkBusy = true;
  paintWantsSelection();
  try {
    const count = rows.reduce((sum, row) => sum + row.qty, 0);
    const destination = await openBinderConflict(
      { name: `${count} cards · ${rows.length} card ${rows.length === 1 ? 'name' : 'names'}` },
      state.collection.binders,
      { noneFit: true, cancelable: true },
    );
    if (destination.cancelled) return;
    const cards = await runLimited(rows, (row) => wantCardFor(row.name).catch(() => null), 2);
    const result = addWantedCardsToBinder(rows, cards, destination.id);
    for (const key of result.completed) state.wantSel?.delete(key);
    if (result.added) toast(`${result.added} cards added to ${brBinderName(destination.id)}.`);
    if (result.failed.length)
      toast(`${result.failed.length} cards could not be found. They remain selected.`);
    if (state.screen === 'collection') render();
  } catch (error) {
    console.error(error);
    toast('Could not add the selected cards. Please try again.');
  } finally {
    wantsBulkBusy = false;
    paintWantsSelection();
  }
}

async function openWantedCard(name) {
  const pool = Array.from(document.querySelectorAll('.want-tile')).map((tile) => tile.dataset.wn);
  const card = await wantCardFor(name);
  if (state.screen !== 'collection' || !isWantFolder(state.colFilter.binder)) return;
  if (card) openCardInfo(card, { wantName: name, wantPool: pool, wantIdx: pool.indexOf(name) });
  else openWantSheet(name);
}

function chooseWantedDeck(rows, choices) {
  const root = document.createElement('div');
  root.id = 'wantedDeckDialog';
  root.className = 'deckpick-scrim card-transfer-backdrop';
  const options = choices.map(({ deck, cards }, index) => {
    const count = [...cards.values()].reduce((sum, slots) => sum + slots.length, 0);
    return `<button type="button" class="dp-row" data-choice="${index}">
      <span class="dp-txt">${escapeHtml(deck.name || 'Untitled deck')}</span>
      <span class="dp-meta">${count} ${count === 1 ? 'copy' : 'copies'}</span>
    </button>`;
  });
  root.innerHTML = cardTransferDialogHtml(
    'Add to deck',
    'Add the selected cards to one deck or fill all listed decks.',
    `<div class="deckpick-list">${options.join('')}</div>`,
    `<button type="button" class="ghost-btn card-transfer-cancel">Cancel</button>
     <button type="button" class="primary-btn" id="wantedAddAll">Add all</button>`,
  );
  brSheetOpen(root, root.id);
  wireCardTransferDialog(root);
  root.querySelector('.card-transfer-cancel').onclick = closeTopOverlay;
  root.querySelector('#wantedAddAll').onclick = () => {
    const ids = choices.map(({ deck }) => deck.id);
    closeOverlayThen(() => acquireWantedDecks(rows, ids));
  };
  root.querySelectorAll('[data-choice]').forEach((button) => {
    button.onclick = () => {
      const id = choices[Number(button.dataset.choice)].deck.id;
      closeOverlayThen(() => addWantedCardsToDeck(rows, id));
    };
  });
}

function openWantsSelectionMenu(anchor) {
  if (wantsBulkBusy || !state.wantSel?.size) return;
  const root = anchor.closest('.wants-page');
  const rows = selectedWantedRows();
  const choices = [...wantedDeckChoices(rows).values()];
  const deckActions = [];
  if (choices.length === 1) {
    const { deck } = choices[0];
    deckActions.push({
      label: ICONS.decks + 'Add to ' + escapeHtml(deck.name || 'Untitled deck'),
      fn: () => addWantedCardsToDeck(rows, deck.id),
    });
  } else if (choices.length) {
    deckActions.push({ label: ICONS.decks + 'Add to deck…', fn: () => chooseWantedDeck(rows, choices) });
  }
  const selectAll = () => {
    state.wantSel = new Set(
      Array.from(root.querySelectorAll('.want-tile')).map((tile) =>
        playingNameKey(tile.dataset.wn),
      ),
    );
    paintWantsSelection();
  };
  const named = wantListId(state.colFilter.binder);
  const remove = () => {
    const rows = selectedWantedRows();
    const count = rows.reduce((sum, row) => sum + row.qty, 0);
    openInAppConfirm(
      `Remove ${count} selected cards from ${named ? 'this list' : 'Wants'}? Your deck contents and owned cards will stay unchanged.`,
      (ok) => {
        if (!ok) return;
        dismissWantedCards(rows.map((row) => row.name));
        state.wantSel = null;
        render();
      },
      { danger: true, ok: 'Remove' },
    );
  };
  openFabMenu(
    [
      { label: ICONS.trash + (named ? 'Remove from list' : 'Remove from Wants'), fn: remove, danger: true },
      ...(namedWantLists().some(list => list.id !== named) ? [{
        label: mIco('heart') + 'Add to want list',
        fn: () => chooseWantList(anchor, rows, () => { state.wantSel = null; render(); }),
      }] : []),
      { label: ICONS.close + 'Deselect all', fn: clearWantsSelection },
      { label: ICONS.copy + 'Export to Cardmarket', fn: openCardmarketExport },
      ...(root.querySelector('.want-tile:not(.csel)')
        ? [{ label: ICONS.selectAll + 'Select all', fn: selectAll }]
        : []),
      {
        label: ICONS.trade + 'Add to trade',
        fn: () => {
          const rows = selectedWantedRows().map((item) => ({ item, qty: item.qty }));
          if (addInventoryToTrade('a', rows)) clearWantsSelection();
        },
      },
      { label: ICONS.binder + 'Add to binder…', fn: addSelectedWantsToBinder },
      ...(rows.length === 1
        ? [{ label: ICONS.plus + 'Add one copy…', fn: () => wantGotIt(rows[0].name) }]
        : []),
      ...deckActions,
    ],
    anchor,
    {
      label: 'Selected Wants actions',
      closeLabel: 'Close selection menu',
      startAtTop: true,
    },
  );
}

// Keep a short-lived, account-scoped result. The server intersects saved
// wants with spare copies and never exposes a friend's full collection.
let wantedTrades;
function getWantMatches() {
  if (!groupAccount()) return Promise.resolve(new Map());
  const owner = accountSession.user.id;
  if (wantedTrades?.owner !== owner || Date.now() >= wantedTrades.until) {
    const entry = { owner, until: Date.now() + 20000 };
    entry.result = groupCall('trade-matches').then(({available}) => {
      if (!groupAccount() || accountSession.user.id !== owner) return new Map();
      return new Map(available.map(({name,friends}) => [playingNameKey(name), friends]));
    }).catch(() => {
      entry.until = 0;
      return new Map();
    });
    wantedTrades = entry;
  }
  return wantedTrades.result;
}

async function wireWantFriends(box,name) {
  const friends = (await getWantMatches()).get(playingNameKey(name));
  if (!box?.isConnected || !friends?.length) return;
  box.hidden = false;
  box.textContent = 'Available for trade';
  for (const friend of friends) {
    const button = document.createElement('button');
    button.className = 'ghost-btn';
    button.innerHTML = groupIcon;
    button.append(friend.name || friend.handle);
    button.onclick = () => {
      const existing = groupStatus?.trades?.some(t => t.handle === friend.handle);
      const label = existing ? 'Add to trade' : 'Request trade';
      openInAppConfirm('Ask '+(friend.name || friend.handle)+' for '+name+'? They choose the printing. Both players must confirm.', async yes => {
        if (!yes || !box.isConnected) return;
        button.disabled = true;
        try {
          const {room} = await groupCall('trade',{action:'request',handle:friend.handle,want:name});
          if (box.isConnected) openPlaygroup(false,'',false,{player:friend,invite:room});
        } catch(e) { toast(e.message); }
        finally { button.disabled = false; }
      }, {title:label,ok:label});
    };
    box.append(button);
  }
}

function wireWantsSelection() {
  const root = document.querySelector('.wants-page');
  if (!root) return;
  if (groupAccount()) getWantMatches().then(matches => {
    if (!root.isConnected) return;
    for (const tile of root.querySelectorAll('[data-wn]')) {
      if (!matches.has(playingNameKey(tile.dataset.wn))) continue;
      const image = tile.querySelector('.want-img');
      if (image && !image.querySelector('.pg-friend'))
        image.insertAdjacentHTML('beforeend',`<span class="pg-spare pg-friend" role="img" aria-label="A friend has a spare copy">${groupIcon}</span>`);
    }
  });
  root.addEventListener('click', (event) => {
    const bell = event.target.closest('[data-wantbell]');
    if (bell) openPriceWatchSheet(bell.dataset.wantbell);
  });
  const toggle = (name) => {
    if (wantsBulkBusy || !root.isConnected) return;
    const key = playingNameKey(name);
    if (!state.wantSel) state.wantSel = new Set();
    if (state.wantSel.has(key)) state.wantSel.delete(key);
    else state.wantSel.add(key);
    if (!state.wantSel.size) state.wantSel = null;
    paintWantsSelection();
  };
  root.querySelectorAll('.want-tile').forEach((tile) => {
    wireSelectableTile(
      tile,
      () => state.wantSel?.size,
      () => toggle(tile.dataset.wn),
      () => openWantedCard(tile.dataset.wn),
    );
  });
  paintWantsSelection();
}

function cardmarketWantsBatches(rows, withSets) {
  const lines = [...rows].sort((a,b) => a.name.localeCompare(b.name)).map(row => {
    const set = withSets && row.set_name?.trim();
    return `${row.qty} ${row.name.trim()}${set ? ' (' + set + ')' : ''}`.replace(/[\r\n]+/g,' ');
  });
  const batches = [];
  for (let i=0; i<lines.length; i+=150) batches.push(lines.slice(i,i+150));
  return batches;
}

function openCardmarketExport() {
  const selected = !!state.wantSel?.size;
  const rows = selected ? selectedWantedRows() : computeWants(state.colFilter?.binder);
  if (!rows.length) return toast('No cards to export.');
  const dialog = document.createElement('div');
  dialog.id = 'cardmarketExport';
  dialog.className = 'deckpick-scrim card-transfer-backdrop';
  dialog.innerHTML = cardTransferDialogHtml(
    'Export to Cardmarket', selected ? 'Selected Wants' : 'All Wants',
    `<p>Paste each batch into a separate Cardmarket Wants list and press Add. Set foil and condition there.</p>
    <label><input type="checkbox"> Include expansions</label>
    <small hidden>Cards without a known expansion accept any printing.</small>
    <div class="market-pages"><button type="button" class="ghost-btn">Prev</button><span></span><button type="button" class="ghost-btn">Next</button></div>
    <textarea readonly aria-label="Cardmarket list" rows="7"></textarea>
    <div role="status"></div>`,
    '<button type="button" class="ghost-btn dialog-secondary" id="marketCopy">Copy</button><button type="button" class="primary-btn" id="marketOpen">Copy &amp; open</button>',
  );
  brSheetOpen(dialog, 'cardmarket-export');
  wireCardTransferDialog(dialog);
  const check=dialog.querySelector('input');
  const text=dialog.querySelector('textarea');
  const status=dialog.querySelector('[role=status]');
  const [prev,next]=dialog.querySelectorAll('.market-pages button');
  let index=0;
  function show() {
    const lists=cardmarketWantsBatches(rows,check.checked);
    dialog.querySelector('small').hidden=!check.checked || rows.every(row=>row.set_name?.trim());
    dialog.querySelector('.market-pages span').textContent=`List ${index+1}/${lists.length} · ${lists[index].length} entries`;
    prev.hidden=next.hidden=lists.length===1;
    prev.disabled=!index;
    next.disabled=index===lists.length-1;
    text.value=lists[index].join('\n');
    text.scrollTop=0;
    status.textContent='';
  }
  prev.onclick=()=>{index--;show()};
  next.onclick=()=>{index++;show()};
  check.onchange=show;
  show();
  async function copy(open) {
    try {
      await navigator.clipboard.writeText(text.value);
    } catch {
      text.focus();
      text.select();
      status.textContent='Copy the selected list manually.';
      return;
    }
    status.textContent='Copied. Open My Wants on Cardmarket.';
    const url='https://www.cardmarket.com/en/Magic/Wants';
    if(open) window.open(url,'_blank','noopener,noreferrer');
  }
  dialog.querySelector('#marketCopy').onclick=()=>copy(false);
  dialog.querySelector('#marketOpen').onclick=()=>copy(true);
}
