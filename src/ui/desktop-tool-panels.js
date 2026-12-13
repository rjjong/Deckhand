// Desktop tools share the card panel's bounds and preserve their source page.
const workspacePanelPages = {
  life: { title: 'Life Tracker', wire: wireLifePage },
  draft: { title: 'Draft tools', wire: wireDraftPage },
  settings: { title: 'Settings', wire: wireSettingsPage },
  formatrules: { title: 'Format rules' },
  banlists: { title: 'Ban lists' },
};

function openWorkspacePanel(page) {
  const id = page + '-panel';
  const existing = reusableDialog(id);
  if (existing) {
    const top = state.overlayStack.at(-1);
    if (top?.id === id) {
      closeTopOverlay();
    }
    return;
  }
  const { title } = workspacePanelPages[page];
  const trigger = document.activeElement;
  const el = document.createElement('div');
  el.id = id;
  el.className = 'overlay workspace-tool-overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', title);
  document.body.appendChild(el);
  pushOverlay(id, () => {
    fadeDialog(el);
    syncCardPanelLayout();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  });
  renderWorkspacePanel(el, page);
  el.querySelector('[data-tool-back]').focus({ preventScroll: true });
}

function renderWorkspacePanel(el, page) {
  const { title, wire } = workspacePanelPages[page];
  const content = pageBodyHtml(page);
  const backLabel = 'Close ' + title.toLowerCase();
  const back = `<button type="button" class="header-filter" data-tool-back aria-label="${backLabel}">${ICONS.back}</button>`;
  el.innerHTML = `<div class="overlay-inner">${overlayCapHtml(title, back + workspaceHeaderActions(page))}${content}${overlayNavHtml()}</div>`;
  wireOverlayNav(el);
  el.querySelector('[data-tool-back]').addEventListener('click', closeTopOverlay);
  wire?.();
  syncCardPanelLayout();
}

function desktopToolElements() {
  return [
    ...document.querySelectorAll(
      '#advancedSearchScreen, #menuPop.deck-actions-page, #binderRulesSheet, #phOverlay.collection-value-page, #desktopTradePanel, .workspace-tool-overlay, #crOverlay:not(.cr-from-life)',
    ),
  ].concat(
    state.dlPanel === 'dsearch' ? [...document.querySelectorAll('#dlPanelBox.dl-cover')] : [],
  );
}

function syncDesktopToolPanels() {
  const wide = cardPanelEnabled();
  const isTool = (page) => page === 'menu' || Object.hasOwn(workspacePanelPages, page);
  if (wide && isTool(state.screen) && !state.overlayStack.length) {
    const ladder = state.navLadder || [];
    let source = ladder.length - 1;
    while (source >= 0 && isTool(ladder[source])) source--;
    const pending = [...new Set([...ladder.slice(source + 1), state.screen])];
    state.screen = ladder[source] || 'home';
    state.navLadder = ladder.slice(0, source + 1);
    render();
    pending.filter((page) => page !== 'menu').forEach(openWorkspacePanel);
  }
  if (
    wide &&
    state.screen === 'trade' &&
    !state.overlayStack.length &&
    !document.getElementById('desktopTradePanel')
  ) {
    const previous = state.navLadder?.at(-2);
    state.screen = previous && previous !== 'trade' ? previous : 'collection';
    render();
    openDesktopTradePanel();
  }
  const tools = desktopToolElements().filter((el) => !el.matches('.leaving, .dialog-leaving'));
  const overlays = [
    ...document.querySelectorAll(
      'body > .overlay:not(.swipe-leaving, .dialog-leaving):not(.leaving)',
    ),
  ];
  const lastOverlay = overlays.at(-1);
  if (wide) syncDesktopLinks(lastOverlay);
  const topEntry = state.overlayStack.at(-1)?.id;
  document.querySelectorAll('[data-desktop-tool-layer]').forEach((host) => {
    if (!wide || !tools.some((el) => !el.matches('.overlay') && host.contains(el))) {
      host.style.removeProperty('z-index');
      delete host.dataset.desktopToolLayer;
    }
  });
  for (const el of tools) {
    el.dataset.panelSide = el.matches(
      '#advancedSearchScreen, #dlPanelBox, #menuPop, #binderRulesSheet',
    )
      ? 'right'
      : 'left';
    el.classList.toggle('desktop-tool-panel', wide);
    if (el.matches('.workspace-tool-overlay, #crOverlay')) {
      el.classList.toggle('workspace-panel-covered', el !== lastOverlay);
    }
    if (!el.matches('.overlay'))
      el.inert = wide && !!lastOverlay?.matches('.card-details-panel, .card-printing-panel');
    if (wide && !el.matches('.overlay')) {
      const host = el.closest('.app > main');
      if (host) {
        const front =
          ['advancedSearch', 'collectionFilters', 'spoilerFilters', 'inspirationFilters'].includes(
            topEntry,
          ) ||
          (el.id === 'dlPanelBox' && !state.overlayStack.length);
        // Let the outgoing card fade over the filters instead of cutting it off.
        const exiting = document.querySelector('.card-details-panel.dialog-leaving');
        // The scrollport extends under the title bar. Keep its header controls clickable.
        host.style.zIndex = front && !exiting ? '1' : 'auto';
        host.dataset.desktopToolLayer = '';
      }
    }
    if (!el._toolPanelHost?.isConnected) {
      const ownIndex = overlays.indexOf(el);
      const previous = ownIndex > 0 ? overlays[ownIndex - 1] : null;
      el._toolPanelHost =
        previous?._cardPanelHost ||
        previous?._toolPanelHost ||
        (previous && !previous.classList.contains('card-details-page')
          ? previous
          : document.querySelector('.app > main'));
    }
    const dialog = el.matches('[role="dialog"]') ? el : el.querySelector('[role="dialog"]');
    if (dialog) {
      if (wide) dialog.removeAttribute('aria-modal');
      else dialog.setAttribute('aria-modal', 'true');
    }
    const title = el.querySelector('.app-titlebar [data-app-home]');
    if (title) {
      title.disabled = wide;
      title.tabIndex = wide ? -1 : 0;
      if (el.matches('.workspace-tool-overlay, #crOverlay'))
        title.setAttribute('aria-hidden', String(wide));
    }
    if (el.id === 'binderRulesSheet') {
      const parent = document.querySelector('.app');
      if (parent) parent.inert = !wide;
    }
  }
  if (document.getElementById('advancedSearchScreen')) {
    document
      .querySelectorAll(
        '.app > .app-header, .app > .app-navigation, .app > main > :not(#advSlot):not(#spAdvSlot):not(#colAdvSlot):not(#bsAdvSlot)',
      )
      .forEach((el) => {
        el.inert = !wide;
      });
  }
  return wide
    ? tools.filter((el) => el === lastOverlay || (!lastOverlay && !el.matches('.overlay'))).at(-1)
    : null;
}

function tradeViewOpen() {
  return state.screen === 'trade' || !!document.getElementById('desktopTradePanel');
}

function openDesktopTradePanel() {
  if (reusableDialog('desktopTradePanel')) return;
  const trigger = document.activeElement;
  const el = document.createElement('div');
  el.id = 'desktopTradePanel';
  el.className = 'overlay desktop-trade-page';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Trade');
  document.body.appendChild(el);
  pushOverlay('trade-panel', () => {
    fadeDialog(el);
    syncCardPanelLayout();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  });
  renderTradeView();
}

function renderTradeView() {
  const el = document.getElementById('desktopTradePanel');
  if (!el) {
    render();
    return;
  }
  const scrollTop = el.querySelector('.tab-viewport')?.scrollTop || 0;
  el.innerHTML = `<div class="overlay-inner">${overlayCapHtml('Trade', `<button type="button" class="header-filter" id="desktopTradeBack" aria-label="Back to page">${ICONS.back}</button><button type="button" class="header-filter" id="tradeHistory" aria-label="Trade history">${ICONS.history}</button>`)}${tradePageHtml()}${overlayNavHtml()}</div>`;
  const page = el.querySelector('main');
  layoutPageViewport(page);
  enhanceSearchFields(el);
  wireOverlayNav(el);
  el.querySelector('#desktopTradeBack').onclick = closeTopOverlay;
  wireTradePage();
  el.querySelector('.tab-viewport')?.scrollTo(0, scrollTop);
  syncCardPanelLayout();
}

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented || state._localCsClose || state.openCSelect)
    return;
  const top = state.overlayStack.at(-1)?.id;
  if (
    [
      'trade-panel',
      'deckMenu',
      'pricehist',
      'advancedSearch',
      'collectionFilters',
      'spoilerFilters',
      'inspirationFilters',
      'life-panel',
      'draft-panel',
      'settings-panel',
      'formatrules-panel',
      'banlists-panel',
      'cr',
      'crrules',
      'crq',
    ].includes(top) &&
    desktopToolElements().some((el) => el.classList.contains('desktop-tool-panel'))
  ) {
    event.preventDefault();
    closeTopOverlay();
  }
});
