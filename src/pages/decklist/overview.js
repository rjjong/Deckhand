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

function refreshDeckBannerArt(deck) {
  const img = document.getElementById('deckBannerImage');
  if (!img) return;
  const url = deckBannerArt(deck);
  if (url === img.getAttribute('src')) return;
  img.hidden = !url;
  if (url) img.src = url;
  else img.removeAttribute('src');
}

function desktopDeckOverviewHtml(deck) {
  const colors = deckDisplayColors(deck);
  const description = deck.description?.trim();
  const issues = deckDisplayIssues(deck);
  return `<section class="deck-list-tools deck-overview-banner" aria-label="Deck summary">
    <div class="deck-banner">
      <img id="deckBannerImage" alt="" hidden>
      <h1>${escapeHtml(deck.name || 'Untitled deck')}</h1>
      <button id="deckBannerDescription" type="button" aria-label="Change description" aria-haspopup="dialog"
        class="${description ? '' : 'empty'}">${escapeHtml(description || 'Change description')}</button>
      <div class="deck-banner-footer">
        <div class="deck-banner-facts">
          <span id="deckFormatValue">${escapeHtml(fmtLabelOf(deckFormat(deck)))}${deck.virtual ? ' · Virtual' : ''}</span>
          ${deckFormat(deck) === 'commander' ? `<button type="button" class="bracket-details" aria-haspopup="dialog">${deckBracketLabel(deck)}</button>` : ''}
          <span id="deckTitleColors" class="pips-mini" role="group" aria-label="Deck color identity">${pipsHtml(colors.length ? colors : ['C'], 'sm')}</span>
          <span id="capDeckCount">Cards <strong id="deckCardCountValue">${deckSummaryCount(deck)}</strong></span>
          <span aria-label="Estimated deck value">Cost <strong id="deckPriceValue">${deckSummaryPriceHtml(deck)}</strong></span>
          <button type="button" id="deckBannerWarning" aria-label="View deck issues" aria-haspopup="dialog"
            title="${escapeHtml(deckIssueMessage(issues))}" ${issues.length ? '' : 'hidden'}
            class="${onlyLandAdvice(issues) ? 'land-advice' : ''}">${ICONS.warn}</button>
        </div>
        <button type="button" id="deckBannerChange" aria-haspopup="dialog">${ICONS.image}Change artwork</button>
      </div>
    </div>
    <div class="deck-banner-tools">
      <dl class="deck-cards-breakdown">${deckCardBreakdownHtml(deck)}</dl>
      <div class="app-search-field deck-quick-add">
        <span class="app-search-icon" aria-hidden="true">${ICONS.search}</span>
        <input id="deckQuickSearch" type="search" aria-label="Find and add cards" autocomplete="off"
          placeholder="Find and add cards…" spellcheck="false">
        <button type="button" id="deckQuickScan" title="Scan cards" aria-label="Scan cards">${SCANNER_ICON}</button>
      </div>
    </div>
  </section>`;
}

function wireDesktopDeckOverview(deck) {
  const banner = document.querySelector('.deck-overview-banner');
  if (!banner) return;
  const image = banner.querySelector('#deckBannerImage');
  image.onerror = () => { image.hidden = true; };
  refreshDeckBannerArt(deck);
  banner.querySelector('#deckBannerWarning').onclick = () => openDeckActions(deck);
  banner.querySelector('#deckBannerDescription').onclick = ({ currentTarget }) =>
    openDeckDescription(deck, currentTarget);
  banner.querySelector('#deckBannerChange').onclick = ({ currentTarget }) =>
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
  banner.querySelector('#deckQuickScan').onclick = () => {
    closeNameSuggest();
    openCardScanner({ mode: 'deck', deckId: deck.id });
  };
  wireDeckQuickSearch(banner.querySelector('#deckQuickSearch'), deck);
}

function wireDeckQuickSearch(input, deck) {
  const add = async (value) => {
    const name = value.trim();
    if (!name || input.readOnly) return;
    input.value = name;
    input.readOnly = true;
    input.setAttribute('aria-busy', 'true');
    let card;
    try {
      // Only add exact matches. A fuzzy match could silently change the deck.
      card = bulkToCardish(_bulkIdx?.byName?.get(name.toLowerCase()));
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
    } else if (addCardToDeckValidated(deck, playingDeckCopy(card, !!deck.virtual))) {
      input.value = '';
      refreshDecklistBox(deck);
      ensureDeckPriced(deck);
    }
    if (document.activeElement === input) input.select();
  };
  wireNameSuggest(input, allCardNamesFor, add);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      add(input.value);
    }
  });
}
