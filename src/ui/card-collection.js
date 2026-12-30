// Collection information and quantity controls in card details.

function focusPlayingLocationCard(findTile) {
  // Page navigation resets scroll on the second frame. Reveal the card after
  // that reset and let deck stacks use the same focus treatment as keyboard navigation.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const tile = findTile();
      if (!tile) return;
      tile.dataset.playingLocationTarget = '';
      const focus = tile.querySelector('.vg-hit, button') || tile;
      if (focus.tabIndex < 0) focus.tabIndex = -1;
      focus.focus({ preventScroll: true });
      tile.scrollIntoView({ block: 'center', inline: 'nearest' });
    }),
  );
}

function jumpToPlayingDeckCard(deck, card) {
  const slot = playingDeckSlot(deck, card);
  if (!slot) return;
  state.dlSearchOpen = false;
  state.dlFilter = { ci: [] };
  state.dlFilterOn = false;
  state._dlSel = null;
  openDeck(deck.id);
  const findTile = () => {
    if (state.screen !== 'decklist' || state.activeDeckId !== deck.id) return null;
    const tiles = [...document.querySelectorAll(`.app > main [data-loc="${slot.loc}"][data-idx]`)];
    const direct = tiles.find((tile) => Number(tile.dataset.idx) === slot.index);
    if (direct) return direct;
    // Identical main deck and sideboard copies may share a single rendered tile.
    const pool = deckBoard(deck, slot.loc);
    return tiles.find((tile) => {
      const displayed = pool[Number(tile.dataset.idx)];
      return displayed?.name === card.name && !displayed.proxy;
    });
  };
  const tile = findTile();
  const group = tile?.closest('.cat-body.collapsed')?.previousElementSibling;
  if (group?.dataset.cat) {
    state.collapsed[group.dataset.cat] = false;
    refreshDecklistBox(deck);
  }
  focusPlayingLocationCard(findTile);
}

function jumpToPlayingBinderCard(item) {
  clearCollectionFilters(false);
  switchPage('collection');
  const index = state.collection.items.indexOf(item);
  if (item.binder) openBinderIn(binderName(item.binder) ? item.binder : '__all__');
  else if (!collectionGridLocation(index)) openBinderIn('__all__');
  const binder = state.colFilter.binder;
  focusPlayingLocationCard(() =>
    state.screen === 'collection' && state.colFilter.binder === binder
      ? revealCollectionGridCard(index)
      : null,
  );
}

function collectionCopyLabel(quantity) {
  return `${quantity} ${quantity === 1 ? 'copy' : 'copies'}`;
}

function collectionLocationCount(printings) {
  return [...printings.values()].reduce((total, printing) => total + printing.quantity, 0);
}

function collectionPrintingName(printing) {
  return (
    printing.setName ||
    state.allSetsRaw?.find((set) => set.code === printing.set)?.name ||
    printing.set.toUpperCase() ||
    'Unknown set'
  );
}

function collectionPrintingHeading(printing) {
  const name = collectionPrintingName(printing);
  const code = printing.set.toUpperCase();
  const details = [code !== name && code, printing.number && '#' + printing.number]
    .filter(Boolean).join(' · ');
  const image = printing.img
    ? `<img alt="" loading="lazy" decoding="async" src="${escapeHtml(printing.img).replaceAll('"', '&quot;')}">`
    : '';
  return `<h3>
    <span class="collection-printing-thumb" aria-hidden="true">${ICONS.collection}${image}</span>
    <span class="collection-printing-title">${escapeHtml(name)}
      <small>${escapeHtml(details)}
        <span class="collection-finish${printing.foil ? ' is-foil' : ''}">${printing.foil ? 'Foil' : 'Nonfoil'}</span>
      </small>
    </span>
    ${printing.locations.size > 1 ? `<span class="collection-printing-total">${collectionCopyLabel(printing.quantity)}</span>` : ''}
  </h3>`;
}

function collectionLocationInfo(item, deck) {
  const binder = item.binder && binderName(item.binder);
  const name = deck
    ? deck.name || 'Untitled deck'
    : binder || (item.binder ? 'All cards' : 'Unsorted');
  const kind = deck ? 'Deck' : binder ? 'Binder' : 'Collection';
  const icon = deck ? ICONS.decks : kind === 'Binder' ? ICONS.binder : ICONS.collection;
  return { name, kind, icon };
}

function openCollectionCardLocations(sheet, card, trigger) {
  if (reusableDialog('cardCollectionLocations')) return;
  const printings = collectionCardLocations(card);
  const copies = collectionLocationCount(printings);
  const links = [];
  const sections = [...printings.entries()]
    .sort(([, a], [, b]) =>
      collectionPrintingName(a).localeCompare(collectionPrintingName(b)) ||
      a.number.localeCompare(b.number, undefined, { numeric: true }) ||
      Number(a.foil) - Number(b.foil),
    )
    .map(([printKey, printing]) => {
      const rows = [...printing.locations.entries()].map(([key, { item, deck, quantity }]) => {
        const { name, kind, icon } = collectionLocationInfo(item, deck);
        const index = links.push({ printKey, key }) - 1;
        return `<li><a href="${deck ? '#decklist' : '#collection'}" data-collection-location="${index}">
          <span class="collection-location-icon" aria-hidden="true">${icon}</span>
          <span class="collection-location-name"><small>${kind}</small>${escapeHtml(name)}</span>
          <span class="collection-location-count">${collectionCopyLabel(quantity)}</span>
          <span class="collection-location-arrow" aria-hidden="true">${ICONS.chevRight}</span>
        </a></li>`;
      });
      return `<section class="collection-printing-locations">
        ${collectionPrintingHeading(printing)}
        <ul>${rows.join('')}</ul>
      </section>`;
    });
  const locations = new Set(links.map((link) => link.key)).size;
  const summary = `${collectionCopyLabel(copies)} · ${locations} ${locations === 1 ? 'location' : 'locations'}`;
  const popup = document.createElement('div');
  popup.id = 'cardCollectionLocations';
  popup.className = 'deckpick-scrim card-transfer-backdrop';
  popup.addEventListener('error', (event) => {
    if (event.target.matches('.collection-printing-thumb img')) event.target.remove();
  }, true);
  popup.innerHTML = /* HTML */ `<section
    class="deckpick app-dialog transfer-dialog card-transfer-dialog"
    role="dialog"
    aria-modal="true"
    aria-label="Collection locations"
  >
    ${transferHeaderHtml(card.name, summary, '', 'card-transfer-close', 'Close collection locations')}
    <div class="card-transfer-body">
      ${sections.join('') || '<p class="hint">No copies in your collection.</p>'}
    </div>
  </section>`;
  sheet.inert = true;
  brSheetOpen(popup, 'cardCollectionLocations', () => {
    sheet.inert = false;
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  });
  wireCardTransferDialog(popup);
  popup.addEventListener('click', (event) => {
    const link = event.target.closest('[data-collection-location]');
    if (!link) return;
    event.preventDefault();
    const { printKey, key } = links[Number(link.dataset.collectionLocation)];
    const location = collectionCardLocations(card).get(printKey)?.locations.get(key);
    if (!location) {
      closeTopOverlay();
      toast('This copy moved. Open collection locations again to see where it is.');
      return;
    }
    if (location.deck) jumpToPlayingDeckCard(location.deck, location.slot);
    else jumpToPlayingBinderCard(location.item);
  });
}

function wireCollectionCardLocations(sheet, card) {
  const trigger = sheet.querySelector('[data-collection-locations]');
  if (trigger) trigger.onclick = () => openCollectionCardLocations(sheet, card, trigger);
  refreshCardCollectionQuantities();
}

function refreshCardCollectionQuantities() {
  const sheet = document.getElementById('cardSheetOverlay');
  if (!sheet?._cardPanelContext) return;
  const move = sheet.querySelector('#ciMove');
  if (move)
    move.disabled =
      !state.collection.items.includes(sheet._collectionItem) ||
      !(Number(sheet._collectionItem?.qty ?? 1) > 0);
  const proxy = sheet.querySelector('#csProxy');
  if (proxy && sheet._playingDeckCopy) proxy.checked = proxy.ariaDisabled === 'true' || !!sheet._playingDeckCopy.proxy;
  const value = sheet.querySelector('[data-collection-count]');
  if (!value) return;
  const { card } = sheet._cardPanelContext;
  const count = collectionLocationCount(collectionCardLocations(card));
  value.textContent = String(count);
  value.closest('.deck-card-count [data-collection-locations]')?.setAttribute('aria-label', 'In collection ' + count);
  const decrease = sheet.querySelector('[data-collection-decrease]');
  if (decrease) decrease.disabled = count === 0;
}

function cardCollectionLinkHtml() {
  return `<button type="button" class="card-collection-link" data-collection-locations aria-haspopup="dialog">
    <span>In collection</span><strong data-collection-count aria-live="polite">0</strong>
  </button>`;
}

function printingSwitchHtml(id) {
  return `<button type="button" class="card-print-switch" id="${id}" aria-label="Change printing"
    title="Change printing">${ICONS.swap}</button>`;
}

function deckCollectionSummaryHtml(card, controls) {
  if (isCollectionBasicLand(card))
    return controls ? `<div class="card-deck-collection-heading">${controls}</div>` : '';
  return `<section class="card-quantity card-deck-collection" aria-label="Collection">
    <div class="card-deck-collection-heading">${cardCollectionLinkHtml()}${controls}</div>
  </section>`;
}

function cardCollectionQuantityHtml(card, printing, inHeading = false) {
  if (isCollectionBasicLand(card)) return deckCollectionSummaryHtml(card, printing);
  const minus = `<button type="button" data-collection-decrease aria-label="Remove one from collection" title="Remove one from collection" disabled>${ICONS.minus}</button>`;
  const plus = `<button type="button" data-collection-increase aria-label="Add one to collection" title="Add one to collection">${ICONS.plus}</button>`;
  if (inHeading) return `<div class="deck-card-count card-collection-quantity" role="group" aria-label="In collection">
    ${minus}
    <button type="button" class="card-collection-link" data-collection-locations aria-haspopup="dialog" title="View collection locations">
      <strong data-collection-count aria-live="polite">0</strong>
    </button>
    ${plus}${printing}
  </div>`;
  return `<div class="card-quantity card-collection-quantity">
    ${cardCollectionLinkHtml()}
    <div>${minus}${plus}${printing}</div>
  </div>`;
}

function wireCardCollectionQuantity(root, card, { item = null, onChange } = {}) {
  const control = root.querySelector('.card-collection-quantity');
  if (!control) return;
  let preferred = item;
  const nameKey = playingNameKey(card.name);
  const sameName = (candidate) => playingNameKey(candidate.name) === nameKey;
  const quantity = (candidate) => Math.max(0, Number(candidate.qty ?? 1) || 0);
  const matchesPrinting = (candidate) =>
    sameName(candidate) &&
    candidate.set === card.set &&
    String(candidate.cn || '') === String(card.collector_number || '') &&
    !!candidate.foil === !!card._foilPick;
  const save = (delta) => {
    saveCollection();
    state._colDirty = true;
    onChange?.(delta);
  };
  control.querySelector('[data-collection-increase]').onclick = () => {
    if (preferred && !state.collection.items.includes(preferred)) {
      preferred.qty = 1;
      state.collection.items.unshift(preferred);
    } else {
      preferred = preferred || state.collection.items.find(matchesPrinting);
      if (preferred) preferred.qty = quantity(preferred) + 1;
      else {
        preferred = {
          ...colFoilSlim(slimForCollection(card), card, !!card._foilPick),
          qty: 1,
          cond: 'NM',
          binder: null,
          addedAt: Date.now(),
        };
        state.collection.items.unshift(preferred);
      }
    }
    state.collection.wantsManual = state.collection.wantsManual.filter(
      (candidate) => !sameName(candidate),
    );
    save(1);
  };
  control.querySelector('[data-collection-decrease]').onclick = () => {
    const candidates = state.collection.items.filter(
      (candidate) => sameName(candidate) && quantity(candidate) > 0,
    );
    const target = candidates.includes(preferred)
      ? preferred
      : candidates.find(matchesPrinting) || candidates[0];
    if (!target) {
      refreshCardCollectionQuantities();
      return;
    }
    if (!preferred && matchesPrinting(target)) preferred = target;
    target.qty = quantity(target) - 1;
    if (target.qty === 0) state.collection.items.splice(state.collection.items.indexOf(target), 1);
    save(-1);
  };
}
