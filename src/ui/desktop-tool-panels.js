// Desktop tools share the card panel's bounds and preserve their source page.
const workspacePanelPages = {
  life: { title: 'Life Tracker', wire: wireLifePage },
  lands: {
    title: 'Land Calculator',
    wire: (panel) => {
      const body = panel.querySelector('main');
      const deck = panel.dataset.deckId && getDeck(panel.dataset.deckId);
      if (!deck) return mountManualLandCalculator(body);
      panel.querySelector('[data-tool-back]').id = 'landClose';
      body._refreshLandTags = mountLandAdjustments(body, deck);
      const heading = document.createElement('strong');
      heading.textContent = deck.name;
      body.prepend(heading);
      if (!_bulkIdx) bulkIndexReady().catch(() => null);
    },
  },
  settings: { title: 'Settings', wire: wireSettingsPage },
  formatrules: { title: 'Format rules' },
  banlists: { title: 'Ban lists', wire: wireBanList },
};

// A panel may have its own back steps (printing, rules, etc.). Keep those
// steps together when interacting with the other edge of the workspace.
const leftPanelEntries = new Set([
  ...Object.keys(workspacePanelPages).map((page) => page + '-panel'),
  'trade-panel',
  'cr',
  'crrules',
  'crq',
]);
const rightPanelEntries = new Set([
  'pricehist',
  'cardSheet',
  'cardInfo',
  'printing',
  'deckMenu',
  'binderRulesSheet',
  'advancedSearch',
  'collectionFilters',
  'spoilerFilters',
  'inspirationFilters',
  'detailFilters',
]);
function isLeftPanelEntry(entry) {
  if (entry.id === 'playgroup') return !!document.querySelector('#pgSheet[data-playgroup-tool].desktop-tool-panel');
  return leftPanelEntries.has(entry.id);
}

function activatePanelSide(side) {
  const stack = state.overlayStack;
  if (!cardPanelEnabled() || stack.length < 2) return;
  let start = stack.length;
  while (
    start &&
    (isLeftPanelEntry(stack[start - 1]) || rightPanelEntries.has(stack[start - 1].id))
  )
    start--;
  const group = stack.slice(start);
  const active = (entry) => isLeftPanelEntry(entry) === (side === 'left');
  if (!group.length || active(group.at(-1)) || !group.some(active)) return;
  stack.splice(
    start,
    group.length,
    ...group.filter((entry) => !active(entry)),
    ...group.filter(active),
  );
}

// Back buttons use the same history path as Escape and the browser Back button.
document.addEventListener(
  'click',
  (event) => {
    if (!cardPanelEnabled()) return;
    const panel = event.target.closest(
      '.desktop-tool-panel, .card-details-panel, .card-printing-panel',
    );
    if (panel) activatePanelSide(panel.dataset.panelSide || 'right');
    else if (event.target.closest('.app > main, .app > .app-header')) activatePanelSide('right');
  },
  true,
);

function dismissLeftPanels() {
  activatePanelSide('left');
  while (state.overlayStack.length && isLeftPanelEntry(state.overlayStack.at(-1))) {
    state.overlayStack.pop().closeFn();
  }
}

function openWorkspacePanel(page, deckId = null) {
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
  if (deckId) el.dataset.deckId = deckId;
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
  wire?.(el);
  syncCardPanelLayout();
}

function desktopToolElements() {
  return [
    ...document.querySelectorAll(
      '#detailFilterScreen, #advancedSearchScreen, #menuPop.deck-actions-page, #binderRulesSheet, #phOverlay, #desktopTradePanel, .workspace-tool-overlay, #crOverlay:not(.cr-from-life)',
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
    pending.filter((page) => page !== 'menu').forEach((page) => openWorkspacePanel(page, page === 'lands' ? state.landDeckId : null));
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
  const playgroup = activeDialog('pgSheet');
  if (playgroup?.hasAttribute('data-playgroup-tool') && playgroup.classList.contains('workspace-tool-overlay') !== wide) {
    const content = playgroup.querySelector('.transfer-dialog');
    content.setAttribute('role', wide ? 'complementary' : 'region');
    playgroup.classList.toggle('workspace-tool-overlay', wide);
    if (!wide) {
      playgroup.classList.remove('desktop-tool-panel', 'workspace-panel-covered');
    }
  }
  const tools = desktopToolElements().filter((el) => !el.matches('.leaving, .dialog-leaving'));
  const overlays = [
    ...document.querySelectorAll(
      'body > .overlay:not(.swipe-leaving, .dialog-leaving):not(.leaving)',
    ),
  ].filter(el => !wide || !el.matches(
    '[id^="cardSheetOverlay_bg"], [id^="cardRecoBackground"], .card-details-panel:has(~ .inspiration-detail)',
  ));
  const lastOverlay = overlays.at(-1);
  const left = tools
    .filter((el) =>
      el.matches('.workspace-tool-overlay, #crOverlay, #desktopTradePanel'),
    )
    .at(-1);
  if (wide) syncDesktopLinks(left);
  const topEntry = state.overlayStack.findLast((entry) => !isLeftPanelEntry(entry))?.id;
  document.querySelectorAll('[data-desktop-tool-layer]').forEach((host) => {
    if (!wide || !tools.some((el) => !el.matches('.overlay') && host.contains(el))) {
      host.style.removeProperty('z-index');
      delete host.dataset.desktopToolLayer;
    }
  });
  for (const el of tools) {
    el.dataset.panelSide = el.matches(
      '#detailFilterScreen, #advancedSearchScreen, #dlPanelBox, #menuPop, #binderRulesSheet, #phOverlay',
    )
      ? 'right'
      : 'left';
    el.classList.toggle('desktop-tool-panel', wide);
    if (el.dataset.panelSide === 'left') {
      el.classList.toggle('workspace-panel-covered', el !== (wide ? left : lastOverlay));
    }
    if (!el.matches('.overlay'))
      el.inert =
        wide &&
        overlays.some(
          (panel) =>
            panel.matches('.card-details-panel, .card-printing-panel') &&
            (el.id !== 'detailFilterScreen' ||
              el.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING),
        );
    if (wide && !el.matches('.overlay')) {
      const host = el.closest('.app > main');
      if (host) {
        const front =
          ['advancedSearch', 'collectionFilters', 'spoilerFilters', 'inspirationFilters'].includes(
            topEntry,
          ) ||
          (el.id === 'dlPanelBox' && state.overlayStack.every(isLeftPanelEntry));
        // Let the outgoing card fade over the filters instead of cutting it off.
        const exiting = document.querySelector('.card-details-panel.dialog-leaving');
        // The scrollport extends under the title bar. Keep its header controls clickable.
        host.style.zIndex = front && !exiting ? '1' : 'auto';
        host.dataset.desktopToolLayer = '';
      }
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
  const right =
    wide &&
    (tools.some((el) => el.dataset.panelSide === 'right') ||
      overlays.some(el => el.matches('.card-details-panel, .card-printing-panel')));
  const main = document.querySelector('.app > main');
  if (main) {
    main.classList.toggle('card-panel-source', !!(wide && (left || right)));
    if (wide && (left || right)) main.dataset.cardPanelSide = right ? 'right' : 'left';
    else delete main.dataset.cardPanelSide;
  }
  document.documentElement.classList.toggle('dual-panels', !!(wide && left && right));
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
      'detailFilters',
      'playgroup',
      'life-panel',
      'settings-panel',
      'formatrules-panel',
      'banlists-panel',
      'lands-panel',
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
