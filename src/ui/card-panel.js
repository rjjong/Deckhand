// One desktop card panel for deck editing, collection, search and discovery.
function cardPanelEnabled() {
  return window.matchMedia('(min-width: 1000px)').matches && pcFinePointer();
}

function cancelPrintingForCard(openCard) {
  const printing = document.querySelector('#printOverlay.card-printing-panel:not(.dialog-leaving)');
  if (!printing) return false;
  printing._cancelPrintingThen?.(openCard);
  return true;
}

// Filters can stay mounted under a card so their draft and scroll position survive.
// Return to that panel directly, or replace the card before opening fresh filters.
function switchCardToFilters(openFilters) {
  if (!cardPanelEnabled()) return false;
  if (cancelPrintingForCard(openFilters)) return true;
  if (!['cardInfo', 'cardSheet'].includes(state.overlayStack.at(-1)?.id)) return false;
  if (activeDialog('advancedSearchScreen') || state.dlPanel === 'dsearch') {
    closeTopOverlay();
  } else {
    const source = state.screen;
    closeOverlayThen(() => {
      if (state.screen === source && !state.overlayStack.length) openFilters();
    });
  }
  return true;
}

function applyCardPanel(el, context) {
  const panel = cardPanelEnabled();
  el._cardPanelContext = context;
  el.classList.toggle('card-details-panel', panel);
  state._zoomAt = null;
  state._csPopAt = null;
  el.classList.remove('cs-pop');
  el.querySelector(':scope > .cs-pop-x')?.remove();
  delete el._csPopXY;
  for (const property of ['top', 'bottom', 'left', 'right', 'width', 'max-height'])
    el.style.removeProperty(property);
  if (panel) {
    el.setAttribute('role', 'complementary');
    el.setAttribute('aria-label', context.kind === 'deck' ? 'Deck card details' : 'Card details');
    if (!el._cardPanelHost?.isConnected) {
      const overlays = [...document.querySelectorAll('body > .overlay:not(.swipe-leaving, .dialog-leaving)')];
      const source = overlays.at(-1);
      el._cardPanelHost =
        source && source !== el && !source.matches('[id^="cardSheetOverlay"], #printOverlay')
          ? source
          : document.querySelector('.app > main');
    }
  } else {
    el.removeAttribute('role');
    el.removeAttribute('aria-label');
  }
  return panel;
}

function applyPrintingPanel(el) {
  const panel = el._cardPanelPrinting && cardPanelEnabled();
  el.classList.toggle('card-printing-panel', !!panel);
  const content = el.querySelector('.overlay-inner');
  content?.setAttribute('role', panel ? 'region' : 'dialog');
  if (panel) content?.removeAttribute('aria-modal');
  else content?.setAttribute('aria-modal', 'true');
}

function renderCardPanelContext(el, scrollTop) {
  const context = el._cardPanelContext;
  if (context.kind === 'deck')
    renderCardSheet(context.deck, context.card, context.loc, context.idx, { scrollTop });
  else openCardInfo(context.card, { ...context.opts, _replace: true }, { scrollTop });
}

function syncCardPanelLayout() {
  let sheet = activeDialog('cardSheetOverlay');
  // Nested discovery pages temporarily park the earlier card. Restore its
  // controls and handlers when Back returns to that card, without a new entry.
  if (!sheet && ['cardInfo', 'cardSheet'].includes(state.overlayStack.at(-1)?.id)) {
    sheet = [...document.querySelectorAll('body > [id^="cardSheetOverlay_bg"]')].at(-1);
    if (sheet?._cardPanelContext) {
      reusableDialog('cardSheetOverlay');
      const scrollTop = sheet.querySelector('main')?.scrollTop || 0;
      sheet.id = 'cardSheetOverlay';
      renderCardPanelContext(sheet, scrollTop);
    }
  }
  const tool = syncDesktopToolPanels();
  const top = [...document.querySelectorAll('body > .overlay:not(.swipe-leaving, .dialog-leaving)')].at(-1);
  let host = null;
  let side = 'right';
  if (
    sheet?.classList.contains('card-details-panel') &&
    (top === sheet || top?.classList.contains('card-printing-panel'))
  ) {
    if (!sheet._cardPanelHost?.isConnected)
      sheet._cardPanelHost = document.querySelector('.app > main');
    host = sheet._cardPanelHost;
  }
  if (!host && tool) {
    host = tool._toolPanelHost;
    side = tool.dataset.panelSide || 'right';
  }
  // Keep the grid at its docked width during the history transition.
  if (!host && cardPanelEnabled() && !top) {
    const leaving = document.querySelector('.card-details-panel.dialog-leaving');
    if (leaving?._cardPanelHost?.isConnected) host = leaving._cardPanelHost;
  }
  document.querySelectorAll('.card-panel-source').forEach((source) => {
    if (source === host) return;
    source.classList.remove('card-panel-source');
    delete source.dataset.cardPanelSide;
    const saved = source._cardPanelScroll;
    if (saved?.element.isConnected) {
      saved.element.scrollTop = saved.top;
      saved.element.scrollLeft = saved.left;
    }
    delete source._cardPanelScroll;
  });
  if (host) host.dataset.cardPanelSide = side;
  if (host && !host.classList.contains('card-panel-source')) {
    const scroller = host.matches('main')
      ? host.querySelector('.tab-viewport') || host
      : host.querySelector('.overlay-inner > main');
    if (scroller)
      host._cardPanelScroll = {
        element: scroller,
        top: scroller.scrollTop,
        left: scroller.scrollLeft,
      };
    host.classList.add('card-panel-source');
  }
}

let cardPanelLayoutFrame = 0;
new MutationObserver(() => {
  if (cardPanelLayoutFrame) return;
  cardPanelLayoutFrame = requestAnimationFrame(() => {
    cardPanelLayoutFrame = 0;
    syncCardPanelLayout();
  });
}).observe(document.body, { childList: true, subtree: true });

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented || state._localCsClose || state.openCSelect)
    return;
  const panel = document.getElementById('cardSheetOverlay');
  if (
    !panel?.classList.contains('card-details-page') ||
    !['cardInfo', 'cardSheet'].includes(state.overlayStack.at(-1)?.id)
  )
    return;
  event.preventDefault();
  closeTopOverlay();
});

window.addEventListener('resize', () => {
  const printing = activeDialog('printOverlay');
  if (printing) applyPrintingPanel(printing);
  const el = activeDialog('cardSheetOverlay');
  if (el?._cardPanelContext && cardPanelEnabled() !== el.classList.contains('card-details-panel'))
    renderCardPanelContext(el, el.querySelector('main')?.scrollTop || 0);
  syncCardPanelLayout();
});
