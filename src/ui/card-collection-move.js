// Move selected owned copies between their current deck or binder and a new location.
function openCollectionCardMove(card, item, onMoved, only = null) {
  if (!state.collection.items.includes(item) || !(Number(item.qty ?? 1) > 0)) return;
  if (reusableDialog('collectionCardMove')) return;
  const playingOnly = state.colFilter.binder === '__playing__';
  const sources = collectionMoveSources(item, playingOnly);
  if (!sources.length) return;
  const trigger = document.activeElement;
  const el = document.createElement('div');
  el.id = 'collectionCardMove';
  el.className = 'deckpick-scrim';
  const row = (type, id, name, icon, detail = '', pips = '') =>
    `<button type="button" class="dp-row" data-move-type="${type}" data-move-id="${escapeHtml(id).replace(/"/g, '&quot;')}"><span class="ib" aria-hidden="true">${icon}</span><span class="dp-txt">${escapeHtml(name)}${detail ? `<span class="dp-meta">${escapeHtml(detail)}</span>` : ''}<span class="dp-meta" data-move-origin hidden>Current location</span><span class="dp-meta" data-move-note hidden></span></span>${pips}</button>`;
  const sourceName = (source) =>
    `${source.name}${source.type === 'deck' ? ' · Deck' : source.id ? ' · Binder' : ''}`;
  el.innerHTML = /* HTML */ `<section
    class="deckpick collection-move-picker"
    role="dialog"
    aria-modal="true"
    aria-labelledby="collectionMoveTitle"
  >
    <h4 id="collectionMoveTitle">${only === 'deck' ? 'Add to deck' : only === 'binder' ? 'Move to binder' : 'Move to…'}</h4>
    <p class="dp-sub">${escapeHtml(item.name)}</p>
    ${
      sources.length > 1
        ? `<div class="nd-field collection-move-source"><label for="collectionMoveSource">From</label><select id="collectionMoveSource" class="col-filter-input" data-nsel="native">${sources.map((source, index) => `<option value="${index}">${escapeHtml(sourceName(source))} · ${source.quantity}</option>`).join('')}</select></div>`
        : `<p class="dp-sub collection-move-source">From <strong>${escapeHtml(sourceName(sources[0]))}</strong></p>`
    }
    <div class="nd-field collection-move-quantity">
      <label for="collectionMoveQty">Copies</label
      ><input
        type="number"
        id="collectionMoveQty"
        class="col-filter-input"
        inputmode="numeric"
        min="1"
        step="1"
        value="1"
      />
    </div>
    <p class="dp-sub" id="collectionMoveStatus" role="status" hidden></p>
    <div class="deckpick-list">
      ${only === 'deck' ? '' : `<h5 class="collection-move-label">Binders</h5>
      ${state.collection.binders.map((binder) => row('binder', binder.id, binder.name, ICONS.binder)).join('')}
      ${row('binder', '', 'Unsorted', ICONS.collection)}`}
      ${only === 'binder' ? '' : `<h5 class="collection-move-label">Decks</h5>
      ${
        state.decksIndex
          .slice()
          .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
          .map((deck) =>
            row(
              'deck',
              deck.id,
              deck.name || 'Untitled deck',
              deck.virtual ? ICONS.virtualDeck : ICONS.decks,
              deck.virtual
                ? 'Virtual deck · Proxies only'
                : `${fmtLabelOf(deckFormat(deck))} · ${deck.cards.length + deckLeaders(deck).length} cards`,
              dpPipsHtml(deck),
            ),
          )
          .join('') || '<p class="hint">No decks yet.</p>'
      }`}
    </div>
    <button type="button" class="dp-cancel" id="collectionMoveCancel">Cancel</button>
  </section>`;
  const picker = el.querySelector('#collectionMoveSource');
  const copies = el.querySelector('#collectionMoveQty');
  const status = el.querySelector('#collectionMoveStatus');
  const destinations = [...el.querySelectorAll('[data-move-type]')];
  const sameLocation = (a, b) => a.type === b.type && a.id === b.id;
  const locationFor = (button) => ({ type: button.dataset.moveType, id: button.dataset.moveId });
  const selectedSource = () => sources[Number(picker?.value || 0)];
  const requestedQuantity = (source) =>
    Math.min(source.quantity, Math.max(1, Math.floor(Number(copies.value) || 1)));
  let moveCard = card;
  let checking = !card.legalities || !Array.isArray(card.color_identity);
  const paintDestinations = () => {
    const source = selectedSource();
    const quantity = requestedQuantity(source);
    for (const button of destinations) {
      const destination = locationFor(button);
      const current = sameLocation(source, destination);
      const deck = destination.type === 'deck' ? getDeck(destination.id) : null;
      const plan =
        !current && destination.type === 'deck'
          ? planCollectionDeckMove(deck, moveCard, item, source, quantity)
          : null;
      const message =
        checking && plan?.unverified ? 'Checking card legality…' : plan?.warning || plan?.error;
      button.disabled = current || !!plan?.error;
      button.querySelector('[data-move-origin]').hidden = !current;
      const reason = button.querySelector('[data-move-note]');
      reason.hidden = !message || !!deck?.virtual;
      reason.textContent = reason.hidden ? '' : message;
    }
  };
  const updateSource = () => {
    const source = selectedSource();
    copies.max = String(source.quantity);
    copies.value = String(requestedQuantity(source));
    status.hidden = true;
    paintDestinations();
  };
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
  wireAppDialogKeys(el, close);
  el.addEventListener('click', (event) => {
    if (event.target === el) close();
  });
  el.querySelector('#collectionMoveCancel').onclick = close;
  el.querySelector('#collectionMoveCancel').focus({ preventScroll: true });
  picker?.addEventListener('change', updateSource);
  copies.addEventListener('input', () => {
    status.hidden = true;
    paintDestinations();
  });
  updateSource();
  if (checking && only !== 'binder') {
    fetchCollectionCard(item)
      .then((full) => {
        if (playingNameKey(full?.name) === playingNameKey(item.name)) moveCard = full;
      })
      .catch(() => {})
      .finally(() => {
        checking = false;
        if (el.isConnected) paintDestinations();
      });
  }

  for (const button of destinations) {
    button.onclick = () => {
      if (closing || button.disabled) return;
      const source = selectedSource();
      const destination = locationFor(button);
      const virtualTarget = destination.type === 'deck' && !!getDeck(destination.id)?.virtual;
      const name =
        destination.type === 'deck'
          ? getDeck(destination.id)?.name
          : destination.id
            ? brBinderName(destination.id)
            : 'Unsorted';
      const quantity = requestedQuantity(source);
      const amount = `${quantity} ${quantity === 1 ? 'copy' : 'copies'}`;
      const leavesCommandZone = source.cards
        ?.slice(0, quantity)
        .some((copy) => source.deck.admiral === copy || source.deck.partner === copy);
      const sourceNotice = source.deck
        ? `Moving to ${name} will remove ${amount} of ${item.name} from ${source.name}.${leavesCommandZone ? ' This also changes the source deck’s command zone.' : ''}`
        : '';
      const showError = (error) => {
        status.textContent = error;
        status.hidden = false;
      };
      const confirmMove = (warning) => {
        const virtual = destination.type === 'deck' && getDeck(destination.id)?.virtual;
        const prompt = virtual ? '' : sourceNotice || `Move ${amount} of ${item.name} to ${name}?`;
        const message = warning ? `${prompt} ${warning}` : prompt;
        openInAppConfirm(
          message,
          (confirmed) => {
            if (confirmed) move(warning);
          },
          virtual ? { title:'Add as proxy?', ok:'Add', icon:'proxy' } :
            { title: 'Move card?', ok: 'Move', icon: 'swap' },
        );
      };
      const move = (acceptedWarning) => {
        if (closing || !el.isConnected) return;
        const live =
          state.collection.items.includes(item) &&
          collectionMoveSources(item, playingOnly).find((location) =>
            sameLocation(location, source),
          );
        const exists =
          destination.type === 'deck'
            ? getDeck(destination.id)
            : !destination.id ||
              state.collection.binders.some((binder) => binder.id === destination.id);
        const changedSlots = source.cards
          ?.slice(0, quantity)
          .some((slot, index) => live?.cards?.[index] !== slot);
        if (!live || live.quantity < quantity || !exists || changedSlots || (virtualTarget && !exists.virtual)) {
          showError('The available copies or locations changed. Reopen Move to… and try again.');
          return;
        }
        const { survivor, error, warning, virtual } = transferCollectionCopies(
          moveCard,
          item,
          live,
          destination,
          quantity,
          acceptedWarning,
        );
        if (error) {
          showError(error);
          paintDestinations();
          return;
        }
        if (warning) {
          confirmMove(warning);
          return;
        }
        toast(virtual ? `Added to ${name} as ${quantity === 1 ? 'a proxy' : 'proxies'}.` : `Moved ${amount} from ${source.name} to ${name}.`);
        afterClose = () => onMoved(survivor);
        close();
      };
      if (sourceNotice) {
        const plan =
          destination.type === 'deck'
            ? planCollectionDeckMove(getDeck(destination.id), moveCard, item, source, quantity)
            : null;
        confirmMove(plan?.warning);
      } else move();
    };
  }
}
