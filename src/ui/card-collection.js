// Collection information and quantity controls in card details.
function cardPlayingDecksHtml(item) {
  if (!item || state.screen !== 'collection' || state.colFilter.binder !== '__playing__') return '';
  if (!state.collection.items.includes(item))
    return '<section class="detail-sec card-playing-decks" aria-label="Location"><div class="detail-h">Location</div><p class="hint">No owned copies here.</p></section>';
  const decks = Array.from(playingStackDecks(item).values());
  const title = decks.length ? 'In decks' : 'Location';
  const links = decks.length
    ? decks
        .map(
          ({ deck }) =>
            `<li><a href="#decklist" data-playing-deck="${escapeHtml(deck.id).replace(/"/g, '&quot;')}">${escapeHtml(deck.name || 'Untitled deck')}</a></li>`,
        )
        .join('')
    : `<li><a href="#collection" data-playing-binder>${escapeHtml(item.binder ? brBinderName(item.binder) : 'Unsorted')}</a></li>`;
  return `<section class="detail-sec card-playing-decks" aria-label="${title}"><div class="detail-h">${title}</div><ul>${links}</ul></section>`;
}

function wirePlayingLocationLinks(sheet) {
  const section = sheet.querySelector('.card-playing-decks');
  if (!section) return;
  section.onclick = (event) => {
    const link = event.target.closest('[data-playing-deck], [data-playing-binder]');
    if (!link) return;
    event.preventDefault();
    const item = sheet._collectionItem;
    if (!state.collection.items.includes(item)) return;
    if (link.hasAttribute('data-playing-deck')) {
      const source = playingStackDecks(item).get(link.dataset.playingDeck);
      if (source) jumpToPlayingDeckCard(source.deck, source.cards[0]);
    } else jumpToPlayingBinderCard(item);
  };
}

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
  state.dlSearchQ = '';
  state.dlSearchOpen = false;
  state.dlFilterOn = false;
  state._dlSel = null;
  openDeck(deck.id);
  const findTile = () => {
    if (state.screen !== 'decklist' || state.activeDeckId !== deck.id) return null;
    const tiles = [...document.querySelectorAll(`.app > main [data-loc="${slot.loc}"][data-idx]`)];
    const direct = tiles.find((tile) => Number(tile.dataset.idx) === slot.index);
    if (direct) return direct;
    // Identical main deck and sideboard copies may share a single rendered tile.
    const pool = slot.loc === 'maybe' ? deck.maybeboard : deck.cards;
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
  dismissAllOverlays();
  clearCollectionFilters(false);
  if (item.binder) openBinderIn(item.binder);
  else switchPage('collection');
  const findTile = () =>
    state.screen === 'collection' &&
    document.querySelector(`.app > main [data-ci="${state.collection.items.indexOf(item)}"]`);
  if (!item.binder && !findTile()) openBinderIn('__all__');
  const tile = findTile();
  const group = tile?.closest('.col-group[hidden]');
  if (group)
    document.querySelector(`.col-group-toggle[aria-controls="${CSS.escape(group.id)}"]`)?.click();
  focusPlayingLocationCard(findTile);
}

function refreshCardCollectionQuantities() {
  const sheet = document.getElementById('cardSheetOverlay');
  const move = sheet?.querySelector('#ciMove');
  if (move)
    move.disabled =
      !state.collection.items.includes(sheet._collectionItem) ||
      !(Number(sheet._collectionItem?.qty ?? 1) > 0);
  const decks = sheet?.querySelector('.card-playing-decks');
  if (decks) {
    decks.outerHTML = cardPlayingDecksHtml(sheet._collectionItem);
    wirePlayingLocationLinks(sheet);
  }
  const proxy = sheet?.querySelector('#csProxy');
  if (proxy && sheet._playingDeckCopy) proxy.checked = !!sheet._playingDeckCopy.proxy;
  refreshDeckCollectionBreakdown(sheet);
  const counts = new Map();
  for (const item of collectionTrackedItems())
    counts.set(item.name, (counts.get(item.name) || 0) + Math.max(0, Number(item.qty ?? 1) || 0));
  document.querySelectorAll('.card-collection-quantity').forEach((widget) => {
    const count = counts.get(widget.dataset.cardName) || 0;
    widget.querySelector('[data-collection-count]').textContent = String(count);
    widget.querySelector('[data-collection-decrease]').disabled = count === 0;
  });
}

function deckCollectionBreakdownHtml(card, { compact = false, proxy = '' } = {}) {
  if (isCollectionBasicLand(card)) return proxy ? `<div class="card-deck-collection-heading">${proxy}</div>` : '';
  return `<section class="card-quantity card-deck-collection" aria-label="Collection breakdown">
    <div class="card-deck-collection-heading">
      <span>In collection <strong data-collection-count aria-live="polite">0</strong></span>
      ${proxy}
    </div>
    <dl>
      ${compact ? '' : `<div><dt>In binders</dt><dd data-owned-location="binders">0</dd></div>
      <div><dt>In this deck</dt><dd data-owned-location="currentDeck">0</dd></div>`}
      <div><dt>In other decks</dt><dd data-owned-location="otherDecks">0</dd></div>
      ${compact ? '<div><dt>Not in decks</dt><dd data-owned-location="notInDecks">0</dd></div>' : '<div><dt>Unfiled</dt><dd data-owned-location="unfiled">0</dd></div>'}
    </dl>
  </section>`;
}

function refreshDeckCollectionBreakdown(sheet) {
  const breakdown = sheet?.querySelector('.card-deck-collection');
  if (!breakdown) return;
  const { card, deck } = sheet._cardPanelContext;
  const counts = playingCardBreakdown(card, deck);
  counts.notInDecks = counts.binders + counts.unfiled;
  breakdown.querySelector('[data-collection-count]').textContent = String(counts.total);
  for (const value of breakdown.querySelectorAll('[data-owned-location]'))
    value.textContent = String(counts[value.dataset.ownedLocation]);
}

function cardCollectionQuantityHtml(card, { compact = false } = {}) {
  if (isCollectionBasicLand(card)) return '';
  const count = '<strong data-collection-count aria-live="polite">0</strong>';
  const plus = `<button type="button" data-collection-increase aria-label="Add one to collection" title="Add one to collection">${ICONS.plus}</button>`;
  const minus = `<button type="button" data-collection-decrease aria-label="Remove one from collection" title="Remove one from collection" disabled>${ICONS.minus}</button>`;
  if (compact)
    return `<div class="deck-card-count card-collection-quantity" role="group" aria-label="In collection" data-card-name="${escapeHtml(card.name)}">
      ${minus}${count}${plus}
    </div>`;
  return `<div class="card-quantity card-collection-quantity" data-card-name="${escapeHtml(card.name)}">
    <span>In collection ${count}</span>
    <div>${plus}${minus}</div>
  </div>`;
}

function wireCardCollectionQuantity(root, card, { item = null, onChange } = {}) {
  const control = root.querySelector('.card-collection-quantity');
  if (!control) return;
  let preferred = item;
  const sameName = (candidate) => candidate.name === card.name;
  const quantity = (candidate) => Math.max(0, Number(candidate.qty ?? 1) || 0);
  const matchesPrinting = (candidate) =>
    sameName(candidate) &&
    candidate.set === card.set &&
    String(candidate.cn || '') === String(card.collector_number || '') &&
    !!candidate.foil === !!card._foilPick;
  const refresh = refreshCardCollectionQuantities;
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
      refresh();
      return;
    }
    if (!preferred && matchesPrinting(target)) preferred = target;
    target.qty = quantity(target) - 1;
    if (target.qty === 0) state.collection.items.splice(state.collection.items.indexOf(target), 1);
    save(-1);
  };
  refresh();
}
