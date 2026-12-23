// SPDX-License-Identifier: AGPL-3.0-or-later
// A destination belongs only to this camera session, never to saved preferences.
function scannerCreateDestinationRouter({ binder = null, claimedLeaders = new Map() } = {}) {
  let remembered = binder ? { type: 'binder', id: binder } : null;
  const valid = (destination) =>
    destination &&
    (destination.type === 'deck'
      ? !!getDeck(destination.id)
      : !destination.id || state.collection.binders.some((b) => b.id === destination.id));
  return (batch, options) => {
    if (options.signal.aborted || !batch.isValid()) return;
    const finish = (destination, onDone) => {
      if (options.signal.aborted || !batch.isValid() || !valid(destination)) return false;
      let label;
      if (destination.type === 'deck') {
        const deck = getDeck(destination.id);
        if (!claimedLeaders.has(deck.id)) claimedLeaders.set(deck.id, new Set());
        scannerAddScansToDeck(deck, batch.cards, claimedLeaders.get(deck.id), {
          cond: options.collectionDetails?.cond || 'NM',
        });
        label = deck.name;
      } else {
        scannerAddToCollection(batch.cards, destination.id, options.collectionDetails);
        label = destination.id ? brBinderName(destination.id) : 'Unsorted';
      }
      batch.commit('Added to ' + label, { remove: true });
      toast(
        `${batch.cards.length} scanned ${batch.cards.length === 1 ? 'card' : 'cards'} added to ${label}.`,
      );
      onDone?.();
      return true;
    };
    if (valid(remembered)) {
      finish(remembered, options.onDone);
      return;
    }
    remembered = null;
    openScannerDestinationPicker(batch, {
      ...options,
      onChoose(destination, remember) {
        if (!finish(destination)) return false;
        if (remember) remembered = destination;
        return true;
      },
    });
  };
}

function openScannerDestinationPicker(batch, { signal, returnFocus, onChoose, onDone }) {
  if (signal.aborted || !batch.isValid() || reusableDialog('scannerDestinationPicker'))
    return;
  const el = document.createElement('div');
  el.id = 'scannerDestinationPicker';
  el.className = 'deckpick-scrim card-transfer-backdrop';
  const choice = (type, id, name, icon) =>
    `<button type="button" class="hub-card" data-scan-destination="${type}" data-destination-id="${encodeURIComponent(id || '')}"><span class="hub-icon" aria-hidden="true">${icon}</span><span class="hub-copy"><strong>${escapeHtml(name)}</strong></span><span class="hub-arrow" aria-hidden="true">›</span></button>`;
  el.innerHTML = cardTransferDialogHtml(
    'Add scanned cards',
    'Choose where to put the selected cards',
    `${playingProxyOptionHtml('scannerRememberDestination', false, 'Use this destination for the rest of this scanning session')}
     ${choice('binder', null, 'Keep unsorted', ICONS.collection)}
     <h3>Binders</h3>
     ${state.collection.binders.map((b) => choice('binder', b.id, b.name, ICONS.collection)).join('')}
     <button type="button" class="hub-card" id="scannerNewBinder"><span class="hub-icon" aria-hidden="true">${ICONS.plus}</span><span class="hub-copy"><strong>New binder</strong></span></button>
     <h3>Decks · Playing</h3>
     ${state.decksIndex.map((deck) => choice('deck', deck.id, deck.name, ICONS.decks)).join('') || '<p class="hint">No decks yet.</p>'}`,
    '<button type="button" class="ghost-btn" id="scannerDestinationCancel">Cancel</button>',
  );
  const parent =
    returnFocus?.closest('[role="dialog"]') || document.getElementById('cardScannerCamera');
  const wasInert = parent?.inert;
  if (parent) parent.inert = true;
  document.body.appendChild(el);
  const controller = new AbortController();
  let closed = false,
    completed = false,
    prompt;
  const current = () => !closed && !signal.aborted && batch.isValid();
  const cleanup = () => {
    if (closed) return;
    closed = true;
    controller.abort();
    prompt?.remove();
    fadeDialog(el);
    if (parent?.isConnected) parent.inert = wasInert;
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    if (completed) onDone?.();
  };
  pushOverlay('scanner-destination', cleanup);
  signal.addEventListener('abort', cleanup, { once: true, signal: controller.signal });
  const choose = (destination) => {
    if (!current() || completed) return;
    completed = onChoose(destination, el.querySelector('#scannerRememberDestination').checked);
    if (completed) closeTopOverlay();
  };
  wireCardTransferDialog(el);
  el.querySelector('#scannerDestinationCancel').onclick = closeTopOverlay;
  el.querySelectorAll('[data-scan-destination]').forEach((button) => {
    button.onclick = () =>
      choose({
        type: button.dataset.scanDestination,
        id: button.dataset.destinationId ? decodeURIComponent(button.dataset.destinationId) : null,
      });
  });
  el.querySelector('#scannerNewBinder').onclick = () => {
    if (!current()) return;
    el.inert = true;
    openInAppPrompt('New binder name', 'Binder name', '', (name) => {
      if (!current()) return;
      el.inert = false;
      if (!name?.trim()) return;
      const binder = { id: 'bnd_' + crypto.randomUUID(), createdAt: Date.now(), name: name.trim() };
      state.collection.binders.push(binder);
      choose({ type: 'binder', id: binder.id });
    });
    prompt = document.getElementById('inAppPrompt');
  };
}
