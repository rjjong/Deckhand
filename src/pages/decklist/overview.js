// The deck banner uses the same saved cover as the library tile.
function deckBannerArt(deck) {
  if (deck.coverArt?.image) return deck.coverArt.image;
  if (deck.cover) {
    const chosen = playingDeckCards(deck).find((card) => card.name === deck.cover);
    if (chosen) return libraryCardArt(chosen);
  }
  if (!deckIsConstructed(deck) && deck.admiral) return libraryCardArt(deck.admiral);
  let best = null;
  let highest = -1;
  for (const card of deck.cards) {
    const price = printEur(card) ?? state.priceCache[card.name]?.v ?? 0;
    if (price > highest && libraryCardArt(card)) {
      highest = price;
      best = card;
    }
  }
  return libraryCardArt(best);
}

function refreshDeckBannerArt(deck, img = document.getElementById('deckBannerImage')) {
  if (!img) return;
  const url = deckBannerArt(deck);
  if (url === img.getAttribute('src')) return;
  img.hidden = !url;
  if (url) img.src = url;
  else img.removeAttribute('src');
}

function deckFormatSubtitle(deck) {
  return fmtLabelOf(deckFormat(deck)) + (deck.virtual ? ' · Virtual' : '');
}

function deckWinRateLabel(deck) {
  const games = deck.playLog || [];
  const wins = games.filter((game) => game.res === 'W').length;
  return games.length ? Math.round(100 * wins / games.length) + '%' : '—';
}

function deckTitleColorsHtml(deck, readOnly = false, loading = false) {
  const colors = loading ? [] : deckDisplayColors(deck);
  return `<span${readOnly ? '' : ' id="deckTitleColors"'} class="pips-mini deck-title-colors" role="group" aria-label="Deck color identity">${loading ? '' : pipsHtml(colors, 'sm')}</span>`;
}

function deckTitleCountHtml(deck, readOnly = false) {
  return `<span class="deck-title-count"${readOnly ? '' : ' id="capDeckCount"'}> · <span${readOnly ? '' : ' id="deckCardCountValue"'}>${deckSummaryCount(deck)}</span></span>`;
}

function deckWinRateHtml(deck) {
  return `<button type="button" id="deckWinRate" aria-haspopup="dialog" title="Game log">Win rate <strong>${deckWinRateLabel(deck)}</strong></button>`;
}

function deckBannerHtml(deck, { readOnly = false, loading = false } = {}) {
  const issues = loading || readOnly ? [] : deckDisplayIssues(deck);
  const description = escapeHtml(deck.description || '');
  // The shared page can sit above an open editor. Only the editor owns
  // the live IDs used by background price updates and editing controls.
  const id = name => readOnly ? '' : ` id="${name}"`;
  const warning = escapeHtml(deckIssueMessage(issues)).replaceAll('"', '&quot;');
  return `<div class="deck-banner">
      <img class="deck-banner-image"${id('deckBannerImage')} alt="" hidden>
      <h1>${escapeHtml(deck.name || 'Untitled deck')}</h1>
      <div class="deck-description-row">
        ${readOnly
          ? `<div class="deck-banner-description">${description}</div>`
          : `<textarea class="deck-banner-description" id="deckBannerDescription" rows="1" aria-label="Change description"
            placeholder="Change description">${description}</textarea>`}
      </div>
      <div class="deck-banner-footer">
        <div class="deck-banner-facts">
          ${readOnly ? '' : deckWinRateHtml(deck)}
          ${loading ? '' : comboButtonHtml(deck)}
          ${!loading && deckFormat(deck) === 'commander' ? deckBracketButtonHtml(deck) : ''}
          <span aria-label="Estimated deck value"><strong${id('deckPriceValue')}>${deckSummaryPriceHtml(deck)}</strong></span>
          ${readOnly ? '' : `<button type="button" id="deckBannerWarning" aria-label="View deck issues" aria-haspopup="dialog"
                title="${warning}" ${issues.length ? '' : 'hidden'}
                class="${onlyLandAdvice(issues) ? 'land-advice' : ''}">${ICONS.warn}</button>`}
        </div>
        ${readOnly ? '' : `<button type="button" id="deckBannerChange" aria-haspopup="dialog">${ICONS.image}Change artwork</button>`}
      </div>
    </div>`;
}

function deckListToggleHtml(shared = false) {
  return `<button type="button" class="deck-list-toggle" id="${shared ? 'sharedListToggle' : 'deckListToggle'}"
      aria-expanded="true" aria-controls="${shared ? 'sharedLayout' : 'deckCommandZone decklistBox'}">
    Deck List <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
  </button>`;
}

function desktopDeckOverviewHtml(deck) {
  return `<section class="deck-list-tools deck-overview-banner" aria-label="Deck summary">
    ${deckBannerHtml(deck)}
    <div class="deck-banner-tools">
      ${deckListToggleHtml()}
      <button type="button" id="mInspiration" aria-controls="builderBody">${ICONS.spark}Inspiration</button>
      ${deckQuickAddHtml(deck)}
    </div>
  </section>`;
}

function deckQuickAddHtml(deck) {
  return `<div class="app-search-field deck-quick-add">
        <span class="app-search-icon" aria-hidden="true">${ICONS.search}</span>
        <input id="deckQuickSearch" type="search" aria-label="Find and add cards" autocomplete="off"
          placeholder="${cardPanelEnabled() ? 'Find and add cards…' : 'Add cards…'}" spellcheck="false">
        <button type="button" id="dockSearchBtn" aria-label="Clear deck filters"
          title="Clear deck filters" ${state.dlFilterOn ? '' : 'hidden'}>${ICONS.close}</button>
        <button type="button" id="deckQuickScan" title="Scan cards" aria-label="Scan cards">${SCANNER_ICON}</button>
        <details class="quick-search-options">
          <summary aria-label="Search options" title="Search options">${ICONS.dots}</summary>
          <div class="quick-search-menu">
            <fieldset><legend>Add to…</legend>
              <label><input type="radio" name="quickBoard" value="main" checked>Main deck</label>
              <label><input type="radio" name="quickBoard" value="maybe">Maybeboard</label>
              <label id="quickSide" ${sideboardEnabled(deck) ? '' : 'hidden'}><input type="radio" name="quickBoard" value="side">Sideboard</label>
            </fieldset>
            <fieldset><legend>Options</legend>
              ${cardPanelEnabled() ? `<label><input type="checkbox" id="quickProxy"${deck.virtual ? ' checked disabled' : ''}>Add as proxy</label>` : ''}
              <label><input type="checkbox" id="quickLegal" checked>Search only legal cards</label>
              <label><input type="checkbox" id="quickOwned">Search only collection</label>
            </fieldset>
            <button type="button" id="quickAdvanced">${ICONS.search} Advanced search</button>
          </div>
        </details>
      </div>
      <button type="button" class="header-filter" id="dockFilterChev" aria-label="Filter deck cards"
        title="Filter or highlight matching cards"
        aria-expanded="${state.dlPanel === 'dsearch'}">
        ${ICONS.filter}
      </button>`;
}

function mobileDeckOverviewHtml(deck, mode, readOnly=false) {
  const id = name => readOnly ? '' : ` id="${name}"`;
  const description = escapeHtml(deck.description || '');
  return `<section class="deck-list-tools deck-overview-banner mobile-overview" aria-label="Deck summary">
    <div class="deck-banner">
      <img class="deck-banner-image"${id('deckBannerImage')} alt="" hidden>
      <div class="deck-description-row">
        ${readOnly ? `<div class="deck-banner-description">${description}</div>` : `
        <textarea class="deck-banner-description" id="deckBannerDescription" maxlength="10000" rows="1"
          aria-label="Change description" placeholder="Add description">${description}</textarea>`}
      </div>
      <div class="deck-display-row">
        <div class="deck-banner-facts">
          ${readOnly ? '' : deckWinRateHtml(deck)}
          ${comboButtonHtml(deck)}
          ${deckFormat(deck) === 'commander' ? deckBracketButtonHtml(deck) : ''}
          <div class="mobile-deck-metrics">
            <span aria-label="Estimated deck value"><strong${id('deckPriceValue')}>${deckSummaryPriceHtml(deck)}</strong></span>
          </div>
        </div>
        ${readOnly ? deckViewPickerHtml(mode) : ''}
      </div>
    </div>
  </section>`;
}

function wireDeckOverview(deck) {
  const banner = document.querySelector('#builderBody .deck-overview-banner');
  if (!banner) return;
  const image = banner.querySelector('#deckBannerImage');
  image.onerror = () => { image.hidden = true; };
  refreshDeckBannerArt(deck);
  banner.querySelector('#deckWinRate')?.addEventListener('click', (event) => openDeckLog(deck, event.currentTarget));
  const warning = banner.querySelector('#deckBannerWarning');
  if (warning) warning.onclick = () => openDeckActions(deck);
  const description = banner.querySelector('#deckBannerDescription');
  const fit = () => {
    description.style.height = 'auto';
    description.style.height = description.scrollHeight + 'px';
  };
  fit();
  description.onfocus = fit;
  description.oninput = () => {
    fit();
    deck.description = description.value;
    scheduleSave(deck, { typing: 'description' });
  };
  banner.querySelector('#deckBannerChange')?.addEventListener('click', event => changeDeckBannerArt(deck, event.currentTarget));
  if (banner.classList.contains('mobile-overview')) return;
  const toggle = banner.querySelector('#deckListToggle');
  toggle.onclick = () => {
    if (toggle.getAttribute('aria-expanded') === 'false') return expandDesktopDeckList();
    dlSelClear();
    toggle.setAttribute('aria-expanded', 'false');
  };
  banner.querySelector('#mInspiration').onclick = () => selectDeckTab(deck, 'inspiration');
  wireQuickAddControls(banner, deck);
}

function wireQuickAddControls(banner, deck) {
  wireDeckFilterControls(banner, deck);
  banner.querySelector('#deckQuickScan').onclick = () => {
    closeNameSuggest();
    openCardScanner({ mode: 'deck', deckId: deck.id });
  };
  const options = banner.querySelector('.quick-search-options');
  options.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    options.open = false;
    options.querySelector('summary').focus();
  });
  options.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !options.contains(event.relatedTarget)) options.open = false;
  });
  banner.querySelector('#quickAdvanced').onclick = () => openAddCardsFor(deck);
  wireDeckQuickSearch(banner.querySelector('#deckQuickSearch'), deck, options);
}

function expandDesktopDeckList() {
  const toggle = document.getElementById('deckListToggle');
  if (toggle?.getAttribute('aria-expanded') !== 'false') return;
  toggle.setAttribute('aria-expanded', 'true');
  wireDeckStacks();
}

function wireDeckQuickSearch(input, deck, options) {
  const proxy = options.querySelector('#quickProxy');
  const owned = options.querySelector('#quickOwned');
  const legal = options.querySelector('#quickLegal');
  // Keep the draft and destination when switching tabs or resizing the workspace.
  if (state.deckQuickAdd?.id !== deck.id)
    state.deckQuickAdd = { id: deck.id, query: '', board: 'main', legal: true, owned: false, proxy: false };
  const draft = state.deckQuickAdd;
  if (draft.board === 'side' && !sideboardEnabled(deck)) draft.board = 'main';
  input.value = draft.query;
  legal.checked = draft.legal;
  owned.checked = draft.owned;
  if (proxy && !proxy.disabled) proxy.checked = draft.proxy;
  for (const radio of options.querySelectorAll('[name="quickBoard"]'))
    radio.checked = radio.value === draft.board;
  input.addEventListener('input', () => { draft.query = input.value; });
  options.addEventListener('change', () => {
    draft.legal = legal.checked;
    draft.owned = owned.checked;
    if (proxy && !proxy.disabled) draft.proxy = proxy.checked;
    draft.board = options.querySelector('[name="quickBoard"]:checked').value;
  });
  const cache = new Map();
  const lookup = (name) =>
    bulkToCardish(_bulkIdx?.byName?.get(name.toLowerCase())) || cache.get(norm(name));
  const allowed = (card) => card &&
    deckFormatIssueLevel(card, deck, deckFormatVerdict(card, deck)) !== 'error' &&
    colorIdentityOkDeck(card, deck);
  const suggestions = async (q) => {
    const names = owned.checked
      ? collectionTrackedItems().filter((item) => (item.qty ?? 1) > 0).map((item) => item.name)
      : await allCardNamesFor(q);
    if (!legal.checked) return names;
    // Rank before checking legality to avoid converting the entire card index per keystroke.
    const candidates = suggestMatch(names, q, 200);
    const missing = candidates.filter((name) => !lookup(name)).slice(0, 40);
    if (missing.length && input.isConnected && input.value === q) {
      try {
        const response = await sfPost(SF_BASE + '/cards/collection', {
          identifiers: missing.map((name) => ({ name: sharedLookupName(name) })),
        }, 5000);
        if (response.ok) {
          const result = await response.json();
          for (const card of result.data || [])
            for (const key of sharedCardNames(card)) cache.set(key, card);
        }
      } catch {} // Offline suggestions can still use the local index.
    }
    return candidates.filter((name) => allowed(lookup(name)));
  };
  const add = async (value) => {
    const name = value.trim();
    if (!name || input.readOnly) return;
    input.value = name;
    input.readOnly = true;
    input.setAttribute('aria-busy', 'true');
    let card;
    try {
      // Only add exact matches. A fuzzy match could silently change the deck.
      card = lookup(name);
      if (!card) {
        const response = await sfFetch(SF_BASE + '/cards/named?exact=' + encodeURIComponent(name));
        if (response.ok) card = await response.json();
        else if (response.status !== 404) throw new Error('Card lookup failed');
      }
    } catch {
      if (input.isConnected) toast('Could not look up this card. Please try again.');
      return;
    } finally {
      input.readOnly = false;
      input.removeAttribute('aria-busy');
    }
    if (!input.isConnected || getDeck(deck.id) !== deck) return;
    if (!card?.name || !isRealCard(card)) {
      toast('Choose a suggestion or enter an exact card name.');
    } else if (owned.checked && !playingOwnedCounts().get(playingNameKey(card.name))) {
      toast('This card is not in your collection.');
    } else if (legal.checked && !allowed(card)) {
      toast(deckBlockReason(card, deck) || 'This card is outside the deck’s color identity.');
    } else {
      const loc = options.querySelector('input[name="quickBoard"]:checked').value;
      const copy = playingDeckCopy(card, !!deck.virtual || !!proxy?.checked);
      const added = loc === 'main'
        ? addCardToDeckValidated(deck, copy)
        : addToReserveBoard(deck, copy, loc);
      if (added) {
        draft.query = input.value = '';
        expandDesktopDeckList();
        refreshDecklistBox(deck);
        ensureDeckPriced(deck);
      }
    }
    if (document.activeElement === input) input.select();
  };
  wireNameSuggest(input, suggestions, add);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      add(input.value);
    }
  });
}

function changeDeckBannerArt(deck, currentTarget) {
    openLibraryCoverPicker({
      title: deck.name,
      cards: playingDeckCards(deck),
      selected: deck.coverArt,
      refresh: false,
      onSelect(cover) {
        if (cover) deck.coverArt = cover;
        else delete deck.coverArt;
        delete deck.cover;
        scheduleSave(deck);
        refreshDeckBannerArt(deck);
      },
      onClose: () => currentTarget.focus({ preventScroll: true }),
    });
}
