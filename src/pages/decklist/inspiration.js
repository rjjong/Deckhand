function isDeckInspirationActive(deckId = state.inspireDeckId) {
  return (
    state.inspireDeckId === deckId &&
    state.screen === 'decklist' &&
    state.builderTab === 'inspiration' &&
    state.activeDeckId === deckId
  );
}

function deckInspirationTabHtml(d) {
  state.inspireDeckId = d.id;
  const template = document.createElement('template');
  template.innerHTML = inspirationPageHtml(d);
  const page = template.content.querySelector('main');
  return `<section class="deck-inspiration" aria-label="Deck inspiration">
    ${page?.innerHTML || ''}</section>`;
}

function repaintDeckInspiration() {
  if (!isDeckInspirationActive()) return;
  const deck = getDeck(state.activeDeckId);
  if (deck) renderBuilderBody(deck);
}

function syncDeckInspirationHeader(d) {
  if (cardPanelEnabled()) syncDesktopDeckNav(d);
  const actions = document.getElementById('menuBtn');
  if (actions) actions.hidden = state.builderTab === 'inspiration';
  document.getElementById('recommendationTools')?.remove();
  document.getElementById('desktopBackToDeck')?.remove();
  if (state.builderTab !== 'inspiration') return;
  const desktop = cardPanelEnabled();
  const recommendations = !deckIsConstructed(d) && d.admiral;
  const sel = state.inspireSel;
  const groups = { edhrec: 'EDHREC', none: 'None', type: 'Type', color: 'Color' };
  const tools = document.createElement('div');
  tools.id = 'recommendationTools';
  tools.className = 'page-order';
  if (desktop) {
    tools.innerHTML = cardSizeSliderHtml();
    const back = document.createElement('button');
    back.type = 'button';
    back.id = 'desktopBackToDeck';
    back.title = 'Back to deck';
    back.setAttribute('aria-label', back.title);
    back.innerHTML = ICONS.back;
    back.onclick = () => selectDeckTab(d, 'list');
    document.getElementById('brandTitle').prepend(back);
  }
  if (recommendations && desktop) {
    tools.insertAdjacentHTML(
      'beforeend',
      headerOrderHtml(
        'inspSortBtn',
        SORT_ICON,
        sel.sort ? desktopDeckSorts[sel.sort] : 'Sort',
        sel.sort ? (sel.direction === 'desc' ? 'Desc' : 'Asc') : 'Recommended',
        'Sort recommendations',
      ) +
        headerOrderHtml(
          'inspGroupBtn',
          headerGroupIcon,
          'Group',
          groups[sel.groupBy || 'edhrec'],
          'Group recommendations',
        ),
    );
    const update = (changes, id) => {
      Object.assign(sel, changes);
      syncDeckInspirationHeader(d);
      state._inspRepaint?.();
      pageScroller().scrollTop = 0;
      document.getElementById(id)?.focus({ preventScroll: true });
    };
    tools.querySelector('#inspSortBtn').onclick = ({ currentTarget }) =>
      openCardSortMenu(
        currentTarget,
        [
          ['', 'asc', 'Recommended'],
          ...Object.entries(desktopDeckSorts).filter(([key])=>key!=='price').flatMap(([key, label]) => [
            [key, 'asc', label + ' · Ascending'],
            [key, 'desc', label + ' · Descending'],
          ]),
        ],
        sel.sort || '',
        sel.direction || 'asc',
        (sort, direction) => update({ sort, direction }, 'inspSortBtn'),
      );
    tools.querySelector('#inspGroupBtn').onclick = ({ currentTarget }) =>
      openCardSortMenu(
        currentTarget,
        Object.entries(groups).map(([key, label]) => [key, 'asc', label]),
        sel.groupBy || 'edhrec',
        'asc',
        (groupBy) => update({ groupBy }, 'inspGroupBtn'),
      );
  }
  if (recommendations) {
    tools.insertAdjacentHTML('beforeend', browseFilterButtonHtml());
    const filter = tools.querySelector('#bsChev');
    filter.classList.toggle('active', !!(sel.group || sel.color || sel.kindred || sel.theme));
    filter.onclick = () => openAdvancedSearch('browse');
  }
  if (tools.childElementCount) actions?.before(tools);
}

function paintRecommendationSelection() {
  const box = document.getElementById('inspireResults');
  const button = document.getElementById('dockAddCards');
  if (!button || state.builderTab !== 'inspiration') return;
  const count = box?.selection?.size || 0;
  button.hidden = !count;
  button.innerHTML = count ? selFabLabel(count) : ICONS.plus;
  button.title = count + ' selected · Add cards';
  button.setAttribute('aria-label', button.title);
  box?.querySelectorAll('.sr-tile[data-name]').forEach((tile) => {
    tile.setAttribute(
      'aria-pressed',
      String(!!box.selection?.has(decodeURIComponent(tile.dataset.name))),
    );
  });
}

function wireRecommendationSelection(section, selection, cards, d, refresh) {
  section.querySelectorAll('.sr-tile:not([aria-pressed])').forEach((tile) => {
    const name = decodeURIComponent(tile.dataset.name);
    const card = cards.find((c) => c.name === name);
    if (!card) return;
    tile.inspirationCard = card;
    tile.setAttribute('role', 'button');
    tile.setAttribute('aria-label', name);
    tile.setAttribute('aria-pressed', String(selection.has(name)));
    tile.tabIndex = 0;
    tile.querySelector('img').draggable = false;
    wireSelectableTile(
      tile,
      () => selection.size,
      () => {
        if (!tile.isConnected) return;
        if (selection.has(name)) selection.delete(name);
        else selection.set(name, card);
        paintRecommendationSelection();
      },
      () => openCardInfo(card, { pool: cards, refreshFn: refresh, deckId: d.id }),
    );
  });
}

function openRecommendationMenu(d, anchor) {
  const selected = document.getElementById('inspireResults')?.selection;
  if (!selected?.size) return;
  const clear = () => {
    selected.clear();
    paintRecommendationSelection();
  };
  const add = (to) => {
    const existing = new Set(playingDeckCards(d).map((c) => edhNameKey(c.name)));
    const copies = [];
    let error = '';
    for (const card of selected.values()) {
      if (existing.has(edhNameKey(card.name))) continue;
      const reason =
        to === 'main'
          ? deckAddError(d, card)
          : to === 'maybe'
            ? deckBlockReason(card, d)
            : deckBoardEntryError(d, card, to);
      if (reason) {
        error ||= reason;
        continue;
      }
      copies.push(playingDeckCopy(card));
      existing.add(edhNameKey(card.name));
    }
    if (!copies.length) return toast(error || 'These cards are already in the deck.');
    const board = deckBoard(d, to);
    board.push(...copies);
    ensurePlayingOwnership(d, copies);
    for (const card of copies) {
      logDeckChange(d, {
        type: to === 'main' ? 'add' : to === 'maybe' ? 'addMaybe' : 'addSide',
        name: card.name,
        card,
      });
      useOwnedPrinting(d, board, card);
      selected.delete(card.name);
    }
    scheduleSave(d);
    state._inspRepaint?.();
    refreshLegality(d);
    toast(`Added ${copies.length} to ${deckBoardName(to)}.${error ? ' ' + error : ''}`);
  };
  openFabMenu(
    [
      ...(sideboardEnabled(d)
        ? [{ label: ICONS.sideboard + 'Add to sideboard', fn: () => add('side') }]
        : []),
      { label: ICONS.maybe + 'Add to maybeboard', fn: () => add('maybe') },
      { label: ICONS.decks + 'Add to deck', fn: () => add('main') },
      { label: ICONS.close + 'Deselect all', fn: clear },
      ...selectionWantActions(anchor, selected.values(), clear),
      ...mobileInspirationActions([...selected.values()], clear),
    ],
    anchor,
    { label: 'Selected recommendation actions', closeLabel: 'Close selection menu' },
  );
}
