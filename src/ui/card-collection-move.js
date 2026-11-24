// Move owned copies between binders, or add their exact printing to a deck.
function openCollectionCardMove(card, item, onMoved) {
  if (!state.collection.items.includes(item) || !(Number(item.qty ?? 1) > 0)) return;
  if (document.getElementById('collectionCardMove')) return;
  const trigger = document.activeElement;
  const el = document.createElement('div');
  el.id = 'collectionCardMove';
  el.className = 'deckpick-scrim card-transfer-backdrop';
  const row = (type, id, name, icon, disabled = false) =>
    `<button type="button" class="hub-card" data-move-type="${type}" data-move-id="${escapeHtml(id || '')}"${disabled ? ' disabled' : ''}><span class="hub-icon" aria-hidden="true">${icon}</span><span class="hub-copy"><strong>${escapeHtml(name)}</strong></span><span class="hub-arrow" aria-hidden="true">›</span></button>`;
  el.innerHTML = cardTransferDialogHtml(
    'Move to…',
    item.name,
    `<div class="adv-row"><label for="collectionMoveQty">Copies</label><input type="number" id="collectionMoveQty" class="col-filter-input" inputmode="numeric" min="1" max="${Number(item.qty ?? 1)}" step="1" value="1"></div>
    <section aria-label="Binders"><h3>Binders</h3><div class="binder-choice-list">
      ${state.collection.binders.map((binder) => row('binder', binder.id, binder.name, ICONS.binder, binder.id === item.binder)).join('')}
      ${row('binder', '', 'Unsorted', ICONS.collection, !item.binder)}
    </div></section>
    <section aria-label="Decks"><h3>Add to a deck</h3><div class="binder-choice-list">
      ${state.decksIndex.map((deck) => row('deck', deck.id, deck.name || 'Untitled deck', ICONS.decks)).join('') || '<p class="hint">No decks yet.</p>'}
    </div></section>`,
    '<button type="button" class="ghost-btn card-transfer-cancel" id="collectionMoveCancel">Cancel</button>',
  );
  let closing = false;
  let afterClose = null;
  const close = () => {
    if (closing) return;
    closing = true;
    closeTopOverlay();
  };
  brSheetOpen(el, 'collection-move', () => {
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    const next = afterClose;
    afterClose = null;
    if (next) queueMicrotask(next);
  });
  wireCardTransferDialog(el, close);
  el.querySelector('#collectionMoveCancel').onclick = close;
  el.querySelectorAll('[data-move-type]').forEach((button) => {
    button.onclick = () => {
      if (closing || !state.collection.items.includes(item)) return;
      const quantity = Math.min(
        Math.max(0, Number(item.qty ?? 1) || 0),
        Math.max(1, Math.floor(Number(el.querySelector('#collectionMoveQty').value) || 1)),
      );
      if (!quantity) return;
      let survivor = item;
      if (button.dataset.moveType === 'binder') {
        const id = button.dataset.moveId || null;
        if (id && !state.collection.binders.some((binder) => binder.id === id)) return;
        survivor = collectionMoveCopies(item, quantity, id);
        saveCollection();
        toast(
          `Moved ${quantity} ${quantity === 1 ? 'copy' : 'copies'} to ${id ? brBinderName(id) : 'Unsorted'}.`,
        );
      } else {
        const deck = getDeck(button.dataset.moveId);
        if (!deck) return;
        let added = 0;
        for (; added < quantity; added++) {
          const copy = playingDeckCopy({ ...card, ...colSlimCard(item), pin: 1 }, false);
          if (!addCardToDeckValidated(deck, copy)) break;
        }
        if (!added) return;
        toast(
          `Added ${added}${added < quantity ? ' of ' + quantity : ''} ${added === 1 ? 'copy' : 'copies'} to ${deck.name}.`,
        );
      }
      state._colDirty = true;
      el.querySelectorAll('button').forEach((control) => {
        control.disabled = true;
      });
      afterClose = () => onMoved(survivor);
      close();
    };
  });
}
