// Desktop shortcuts share the page router and panel actions with the menu.
function desktopDestinations() {
  return [
    { k: 'home', l: 'News', i: ICONS.home, group: 'home' },
    ...primaryNavItems().map((item) => (item.k === 'life' ? { ...item, group: 'tools' } : item)),
    { k: 'spoilers', l: 'Spoilers', i: ICONS.spoilers, group: 'library' },
    ...(ACCOUNT_OWNER ? [{ k:'playgroup', l:'Playgroup', i:groupIcon, group:'library' }] : []),
    { k: 'limited', l: 'Events', i: limitedIcon(), group: 'tools' },
    { k: 'trade', l: 'Trade', i: ICONS.trade, group: 'tools' },
    { k: 'lands', l: 'Land Calculator', i: LAND_ICON, group: 'tools' },
    { k: 'draft', l: 'Draft tools', i: ICONS.draft, group: 'tools' },
    { k: 'judge', l: 'Ask AI Judge', i: ICONS.gavel, group: 'tools' },
    { k: 'formatrules', l: 'Format rules', i: ICONS.library, group: 'tools' },
    { k: 'banlists', l: 'Ban lists', i: ICONS.ban, group: 'tools' },
    { k: 'share-app', l: 'Share app', i: ICONS.share, group: 'tools' },
    { k: 'settings', l: 'Settings', i: ICONS.settings, group: 'preferences' },
  ];
}

function desktopNavGroup(group) {
  const links = desktopDestinations().filter((item) => item.group === group);
  return `<div class="desktop-only rail-${group}">
    ${group === 'tools' ? '<span class="rail-heading">Tools</span>' : ''}
    ${links.map(({ k, l, i }) => `<button type="button" class="banner-tab${state.screen === k ? ' active' : ''}" data-rail-page="${k}" title="${l}" aria-label="${k === 'life' || k === 'share-app' ? l : 'Open ' + l}"${state.screen === k ? ' aria-current="page"' : ''}>${k === 'playgroup' ? playgroupRailIcon() : i}<span class="tab-label">${l}</span>${k === 'settings' && cardPanelEnabled() ? backupBadgeHtml() : ''}</button>`).join('')}
  </div>`;
}

function canBrowseSimilarDecks(deck) {
  return deckFormat(deck) === 'commander' && !!deck.admiral?.name;
}

function desktopDeckNav(deck) {
  const shortcut = (key, label, icon, title) =>
    `<button type="button" class="banner-tab" data-rail-page="deck-${key}" title="${title}" aria-label="${title}">
      ${icon}<span class="tab-label">${label}</span></button>`;
  return `<div class="desktop-only rail-deck" role="group" aria-label="Deck">
    <span class="rail-heading">Deck</span>
    ${shortcut('lands', 'Land Calculator', LAND_ICON, 'Land Calculator for this deck')}
    ${shortcut('inspiration', 'Inspiration', ICONS.reco, 'Inspiration for this deck')}
    ${canBrowseSimilarDecks(deck) ? shortcut('similar', 'Similar Decks', ICONS.similar, 'Similar Decks') : ''}
  </div>`;
}

// Appointments and tab switches can update the deck without rebuilding navigation.
function syncDesktopDeckNav(deck) {
  let group = document.querySelector('.app > .app-navigation .rail-deck');
  if (!group || deck.id !== state.activeDeckId) return;
  if (!!group.querySelector('[data-rail-page="deck-similar"]') !== canBrowseSimilarDecks(deck)) {
    group.outerHTML = desktopDeckNav(deck);
    group = document.querySelector('.app > .app-navigation .rail-deck');
  }
  const link = group.querySelector('[data-rail-page="deck-inspiration"]');
  const active = state.builderTab === 'inspiration';
  link.classList.toggle('active', active);
  if (active) link.setAttribute('aria-current', 'true');
  else link.removeAttribute('aria-current');
}

function goDesktopDestination(key) {
  if (key === 'share-app') return shareDeckhandApp();
  if (key.startsWith('deck-')) {
    const deck = state.screen === 'decklist' && getDeck(state.activeDeckId);
    if (!deck) return;
    if (key === 'deck-lands') {
      if (activeDialog('lands-panel')?.dataset.deckId === deck.id) return dismissLeftPanels();
      return openLandCalculator(deck);
    }
    dismissAllOverlays();
    if (key === 'deck-inspiration') return selectDeckTab(deck, 'inspiration');
    if (key === 'deck-similar' && canBrowseSimilarDecks(deck))
      openCommanderReco(deck.admiral, deck.partner, 'decks');
    return;
  }
  // Rail tools share the left edge and leave the right panel in place.
  if (key === 'playgroup' || key === 'judge' || key === 'trade' || Object.hasOwn(workspacePanelPages, key)) {
    activatePanelSide('left');
    const current = document.querySelector('[data-rail-page][aria-expanded="true"]');
    if (current?.dataset.railPage === key) {
      closeTopOverlay();
      return;
    }
    dismissLeftPanels();
  }
  if (key === 'playgroup') {
    if (activeDialog('pgSheet')?.classList.contains('shared-with-me'))
      return closeOverlayThen(() => openPlaygroup());
    return openPlaygroup();
  }
  if (key === 'judge') openCROverlay();
  else switchPage(key, true);
}

function syncDesktopLinks(panel) {
  const active = panel?.dataset.deckId ? 'deck-lands' :
    { pgSheet: 'playgroup', desktopTradePanel: 'trade', crOverlay: 'judge' }[panel?.id] ||
    panel?.id?.replace(/-panel$/, '');
  const nav = document.querySelector('.app > .app-navigation');
  if (!nav || nav.dataset.railPanel === (active || '')) return;
  nav.dataset.railPanel = active || '';
  for (const button of nav.querySelectorAll('[data-rail-page]')) {
    const key = button.dataset.railPage;
    if (key === 'playgroup' || key === 'deck-lands' || key === 'trade' || key === 'judge' || Object.hasOwn(workspacePanelPages, key)) {
      const expanded = String(key === active);
      if (button.getAttribute('aria-expanded') !== expanded)
        button.setAttribute('aria-expanded', expanded);
    }
  }
}

function showDesktopJump() {
  if (
    !cardPanelEnabled() ||
    document.querySelector(
      'dialog[open], body > .overlay:not(#recoOverlay, #cardRecoOverlay, #sharedDeck, .desktop-tool-panel, .card-details-panel, .dialog-leaving)',
    )
  )
    return;
  const dialog = document.createElement('dialog');
  dialog.className = 'desktop-jump';
  dialog.setAttribute('aria-label', 'Quick navigation');
  dialog.innerHTML = `<form method="dialog">${ICONS.search}<input autofocus type="text" placeholder="Find a page, deck or binder…" aria-label="Find a page, deck or binder" autocomplete="off"><button type="button" title="Close" aria-label="Close quick navigation">${ICONS.close}</button></form><div class="jump-list"></div>`;
  const input = dialog.querySelector('input');
  const list = dialog.querySelector('.jump-list');
  const entries = [
    ...desktopDestinations().map(({ k, l, i }) => ({
      name: l,
      icon: i,
      type: 'Page',
      go: () => goDesktopDestination(k),
    })),
    ...state.decksIndex.map((deck) => ({
      name: deck.name || 'Untitled deck',
      icon: ICONS.decks,
      type: 'Deck',
      go: () => openDeck(deck.id),
    })),
    ...(state.collection?.binders || []).map((binder) => ({
      name: binder.name || 'Binder',
      icon: ICONS.binder,
      type: 'Binder',
      go: () => {
        switchPage('collection', true);
        openBinderIn(binder.id);
      },
    })),
  ];
  let results, index;
  function refresh() {
    const term = input.value.trim().toLowerCase();
    results = entries.filter((entry) => entry.name.toLowerCase().includes(term));
    index = 0;
    list.innerHTML =
      results
        .map(
          ({ name, icon, type }, i) =>
            `<button type="button" data-index="${i}" class="${i === 0 ? 'current' : ''}">${icon}<span>${escapeHtml(name)}</span><small>${type}</small></button>`,
        )
        .join('') || '<p>No matches</p>';
    limitedBadges(list);
    list.scrollTop = 0;
  }
  function choose(i) {
    if (!results[i]) return;
    dialog.close();
    results[i].go();
  }
  input.oninput = refresh;
  input.onkeydown = (e) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key) || !results.length) return;
    e.preventDefault();
    list.children[index].classList.remove('current');
    index = (index + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
    list.children[index].classList.add('current');
    list.children[index].scrollIntoView({ block: 'nearest' });
  };
  input.form.onsubmit = (e) => {
    e.preventDefault();
    choose(index);
  };
  dialog.querySelector('form button').onclick = () => dialog.close();
  list.onclick = (e) => choose(e.target.closest('button')?.dataset.index);
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };
  dialog.onkeydown = (e) => e.stopPropagation();
  dialog.onclose = () => dialog.remove();
  refresh();
  document.body.append(dialog);
  dialog.showModal();
}

document.addEventListener('click', (e) => {
  const link = e.target.closest?.('[data-rail-page]');
  if (link) goDesktopDestination(link.dataset.railPage);
  if (e.target.closest?.('[data-jump]')) showDesktopJump();
});
window.addEventListener(
  'keydown',
  (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !e.isComposing && !e.defaultPrevented &&
        ['z', 'y'].includes(e.key?.toLowerCase()) && cardPanelEnabled() &&
        state.screen === 'decklist' && state.builderTab === 'list' && !state.modal &&
        !e.target.isContentEditable && !e.target.closest?.('input, textarea, select, [role="textbox"]') &&
        state.overlayStack.every(entry => entry.id === 'cardSheet' || isLeftPanelEntry(entry)) &&
        !document.querySelector('dialog[open], [aria-modal="true"]:not(.dialog-leaving), #sharedDeck, #tileMenuPop')) {
      const step = e.key.toLowerCase() === 'z' ? 'undo' : 'redo';
      const button = document.querySelector(`#deckMeterRow [data-deck-step="${step}"]`);
      if (button && !button.disabled && !button.closest('[inert]') && button.getClientRects().length) {
        e.preventDefault();
        button.click();
      }
      return;
    }
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      !e.altKey &&
      e.key?.toLowerCase() === 'f' &&
      cardPanelEnabled()
    ) {
      const overlay = [
        ...document.querySelectorAll(
          'body > .overlay:not(.dialog-leaving, .desktop-tool-panel, .card-details-panel)',
        ),
      ].at(-1);
      const field = overlay
        ? overlay.querySelector('.app-titlebar .app-search-field input, #sharedList .deck-search-field input')
        : document.querySelector('.app-header .page-searchbar input:not([type="range"]), #deckQuickSearch');
      if (
        field?.getClientRects().length &&
        !field.closest('[inert]') &&
        !document.querySelector('dialog[open], [aria-modal="true"]:not(.dialog-leaving)')
      ) {
        e.preventDefault();
        if (field.id === 'deckQuickSearch' || field.closest('#sharedList'))
          field.scrollIntoView({ block: 'nearest' });
        field.focus({ preventScroll: true });
        field.select();
      }
      return;
    }
    if (
      (e.metaKey || e.ctrlKey) &&
      e.key?.toLowerCase() === 'k' &&
      cardPanelEnabled() &&
      document.querySelector('.jump-trigger') &&
      !document.querySelector('dialog[open], [aria-modal="true"]:not(.dialog-leaving)')
    ) {
      e.preventDefault();
      showDesktopJump();
    }
  },
  true,
);

function watchOverlayLayout(overlay, onLayout) {
  const media = matchMedia('(min-width: 1000px) and (hover: hover) and (pointer: fine)');
  const update = () => onLayout(media.matches);
  update();
  media.addEventListener('change', update);
  overlay._releaseSearch = () => media.removeEventListener('change', update);
}

// Preserve the input and its listeners when trade crosses the desktop breakpoint.
function dockOverlaySearch(overlay) {
  const field = overlay.querySelector('.trade-add-search');
  const header = overlay.querySelector('.app-titlebar');
  if (!header || !field) return;
  field.querySelector('input')?.setAttribute('aria-keyshortcuts', 'Control+F Meta+F');
  const slot = field.parentElement;
  watchOverlayLayout(overlay, desktop => {
    if (desktop) header.append(field);
    else slot.prepend(field);
  });
}

const headerOrderHtml = (id, icon, label, value, title) =>
  `<button type="button" id="${id}" class="deck-order" aria-haspopup="menu" aria-label="${title}: ${value}" title="${title}">
      ${icon}<span>${label ? label + ' · ' : ''}${value}</span><svg class="deck-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
    </button>`;
const headerGroupIcon =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h8M5 8v8m14-8v8M8 19h8"/><rect x="2" y="2" width="6" height="6" rx="1"/><rect x="16" y="2" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="16" y="16" width="6" height="6" rx="1"/></svg>';

function updateHeaderSort(button, sort, dir) {
  const label =
    {
      name: 'Name',
      added: 'Date added',
      updated: 'Modified',
      created: 'Created',
      price: 'Price',
      eur: 'Price',
      mv: 'Mana value',
      cmc: 'Mana value',
      salt: 'Salt',
      edhrec: 'Popularity',
    }[sort] || 'Name';
  const text = label + ' · ' + (dir === 'desc' ? 'Desc' : 'Asc');
  button.querySelector('span').textContent = text;
  button.setAttribute('aria-label', button.title + ': ' + text);
}

// Build the header before page handlers attach, retaining the existing sort actions.
function dockPageOrder(field) {
  if (field.classList.contains('public-deck-order')) {
    field.insertAdjacentHTML('beforebegin', `<div class="page-order">${headerOrderHtml(
      'publicDeckSortBtn', SORT_ICON, '', publicDeckSort === 'likes' ? 'Most liked' : 'Newest first', 'Sort public decks'
    )}</div>`);
    return;
  }
  const sort = field.querySelector('#deckSortBtn, #colSortBtn, #srSortBtn');
  if (!sort) return;
  const decks = sort.id === 'deckSortBtn';
  const collection = sort.id === 'colSortBtn';
  const choice = decks
    ? deckSortChoice()
    : collection
      ? collectionSortChoice()
      : { sort: state.searchSort, sortDir: state.searchSortDir, group: state.searchGroup };
  const group = decks ? state.deckLibraryGroup || 'format' : choice.group || 'none';
  const labels = {
    format: 'Format',
    bracket: 'Bracket',
    none: 'None',
    color: 'Color',
    type: 'Type',
    rarity: 'Rarity',
    finish: 'Finish',
  };
  const options = decks
    ? ['format', 'color', 'bracket', 'none']
    : BR_GROUPS.filter((key) => key !== 'finish' || collection);
  const title = sort.getAttribute('aria-label') || 'Sort results';
  const tools = document.createElement('div');
  tools.className = 'page-order';
  tools.innerHTML =
    headerOrderHtml(sort.id, SORT_ICON, '', '', title) +
    headerOrderHtml('pageGroupBtn', headerGroupIcon, 'Group', labels[group], 'Group by');
  updateHeaderSort(tools.firstElementChild, choice.sort, choice.sortDir);
  sort.remove();
  field.before(tools);
  const button = tools.lastElementChild;
  button.onclick = () =>
    openCardSortMenu(
      button,
      options.map((key) => [key, 'asc', key === 'none' ? 'No grouping' : labels[key]]),
      group,
      'asc',
      (key) => {
        if (collection) saveCollectionOrder({ group: key });
        else {
          if (decks) state.deckLibraryGroup = key;
          else state.searchGroup = key;
          render();
        }
        document.getElementById('pageGroupBtn')?.focus({ preventScroll: true });
      },
    );
}

// Keep desktop density local so a wide monitor doesn't change the phone layout.
const desktopCardSizeKey = 'deckhand:desktopCardSize';
let desktopCardSize = 100;
try {
  const saved = Number(localStorage.getItem(desktopCardSizeKey));
  if (saved >= 70 && saved <= 160 && saved % 5 === 0) desktopCardSize = saved;
} catch {}
document.documentElement.style.setProperty('--card-scale', desktopCardSize / 100);

function cardSizeSliderHtml() {
  return `<label class="card-size-slider" title="Card size">
    <input type="range" min="70" max="160" step="5" value="${desktopCardSize}"
      aria-label="Card size" aria-valuetext="${desktopCardSize}%">
  </label>`;
}

document.addEventListener('input', (event) => {
  const field = event.target;
  if (!field.matches('.card-size-slider input')) return;
  desktopCardSize = field.valueAsNumber;
  document.documentElement.style.setProperty('--card-scale', desktopCardSize / 100);
  for (const slider of document.querySelectorAll('.card-size-slider input')) {
    slider.value = field.value;
    slider.setAttribute('aria-valuetext', desktopCardSize + '%');
  }
  window.dispatchEvent(new Event('deckhandcardsize'));
});
document.addEventListener('change', (event) => {
  if (!event.target.matches('.card-size-slider input')) return;
  try {
    localStorage.setItem(desktopCardSizeKey, String(desktopCardSize));
  } catch {}
});
