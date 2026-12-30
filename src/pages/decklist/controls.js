// Deck overview, display controls, and the full-screen deck actions menu.

function openDeckAddMenu(d, event) {
  event.stopPropagation();
  const anchor = event.currentTarget;
  if (state.builderTab === 'inspiration') return openRecommendationMenu(d, anchor);
  if (state._dlSel?.size) {
    openDeckSelectionMenu(d, anchor);
    return;
  }
  openFabMenu(
    [
      [
        'deckAddSearch',
        `<span class="ib">${ICONS.search}</span>Search cards`,
        () => openAddCardsFor(d),
      ],
      [
        'deckAddImport',
        `<span class="ib">${ICONS.imp}</span>Import cards`,
        () => toggleDlPanel(d, 'import-cards'),
      ],
      [
        'deckAddScan',
        `<span class="ib">${SCANNER_ICON}</span>Scan cards`,
        () => openCardScanner({ mode: 'deck', deckId: d.id }),
      ],
      ['deckLogGame', `<span class="ib">${ICONS.history}</span>Log a game`, () => openLogGameOverlay(d)],
      ...deckSetupAddActions(d),
    ],
    anchor,
  );
}

function openDeckSelectionMenu(d, anchor) {
  const slots = selectedDeckSlots(d);
  if (!slots.length) {
    dlSelClear();
    return;
  }
  const destinations = ['main', 'side', 'maybe'].filter(
    (to) =>
      (to !== 'side' || sideboardEnabled(d)) &&
      slots.some(({ loc }) => loc !== to && (to !== 'main' || !isCommandSlot(loc))),
  );
  const movesPartner =
    d.partner &&
    slots.some(({ loc }) => loc === 'admiral') &&
    !slots.some(({ loc }) => loc === 'partner');
  const remove = () => {
    const count = slots.length;
    openInAppConfirm(
      `Remove ${count} card${count === 1 ? '' : 's'} from the deck?${movesPartner ? ' The partner will leave the command zone.' : ''}`,
      (ok) => {
        if (ok) dlSelApply(d, 'del');
      },
      { title: 'Remove cards', danger: true, ok: 'Remove' },
    );
  };
  openFabMenu(
    [
      { label: ICONS.trash + 'Remove cards', fn: remove, danger: true },
      ...destinations.map((to) => ({
        label:
          (to === 'side' ? ICONS.sideboard : to === 'maybe' ? ICONS.maybe : ICONS.decks) +
          `Move to ${deckBoardName(to)}`,
        fn: () => dlSelApply(d, to),
      })),
      ...(selectedDeckProxyCopies(d).length
        ? [{ label: ICONS.proxy + 'Make proxies', fn: () => proxySelectedDeckCopies(d) }]
        : []),
      ...selectionWantActions(anchor, slots.map(slot => slot.card), dlSelClear),
      { label: ICONS.close + 'Deselect all', fn: dlSelClear },
    ],
    anchor,
    { label: 'Selected deck card actions', closeLabel: 'Close selection menu' },
  );
}

function deckSummaryPriceHtml(d) {
  const price = deckPriceFromCache(d);
  if (!price.total && !price.complete && (d.cards.length || deckLeaders(d).length))
    return 'Not priced yet';
  return fmtEur(price.total) + priceRingHtml(price.complete, state._pricingDeck === d.id);
}

function deckSummaryCount(d) {
  const count = d.cards.length + deckLeaders(d).length;
  if (d.unformatted) return String(count);
  return `${count} / ${deckTotal(d)}`;
}

// Recommendations belong in the UI only, never in the format verdict.
function deckLandAdvice(deck) {
  const { target, current, balanceChanges } = deckLandPlan(deck);
  const diff = target - current;
  if (Math.abs(diff) >= 4 || balanceChanges.length) {
    return {
      level: 'warn',
      landAdvice: true,
      text: [
        Math.abs(diff) >= 4 ? `Land Calculator recommends ${target} lands. You have ${current}. ${diff > 0 ? 'Add' : 'Remove'} ${Math.abs(diff)} lands.` : '',
        balanceChanges.length ? 'Check the color balance · ' + balanceChanges.join(' · ') : '',
      ].filter(Boolean).join(' '),
    };
  }
  return null;
}

function deckDisplayIssues(deck) {
  const issues = checkDeckLegality(deck);
  const advice = deckLandAdvice(deck);
  if (advice) issues.push(advice);
  return issues;
}

function onlyLandAdvice(issues) {
  return issues.length === 1 && issues[0].landAdvice === true;
}

function deckIssueMessage(issues) {
  return issues.length
    ? issues
        .map((issue) => {
          const label = issue.text || issue.label || '';
          return issue.cards?.length ? label + ': ' + issue.cards.join(', ') : label;
        })
        .join('\n')
    : 'No deck-building issues found.';
}

function deckActionsButtonHtml(deck) {
  const issues = deckDisplayIssues(deck);
  return `<button type="button" class="header-filter" id="menuBtn" aria-label="Deck actions" title="Deck actions" aria-expanded="${!!state.menuOpen}" ${issues.length ? 'aria-describedby="deckActionsWarning"' : ''}>
    <span id="deckActionsDots" aria-hidden="true" ${issues.length ? 'hidden' : ''}>${ICONS.dots}</span>
    <span id="deckActionsWarning" class="${onlyLandAdvice(issues) ? 'land-advice' : ''}" role="img" aria-label="Deck needs attention" ${issues.length ? '' : 'hidden'}>${ICONS.warn}</span>
  </button>`;
}

function deckCommandZoneHtml(d, options) {
  const constructed = deckIsConstructed(d);
  if (constructed && !deckCompanion(d)) return '';
  const cards = deckOverviewCardsHtml(d, options || { matches: activeDeckCopyFilter(d) });
  if (!cards) return '';
  const heading = constructed ? 'Companion' : leaderNoun(deckFormat(d), !!d.partner);
  const colors = d.admiral ? deckColorIdentity(d) : [];
  return `<header class="cat-head deck-command-header">
    <h2 class="t">${escapeHtml(heading)}</h2>
    ${options?.readOnly && d.admiral ? `<span class="pips-mini" role="group" aria-label="Deck color identity">${pipsHtml(colors.length ? colors : ['C'], 'sm')}</span>` : ''}
    ${deckFormat(d) === 'commander' && options?.readOnly ? deckBracketButtonHtml(d) : ''}
  </header><div class="deck-overview-leaders">${cards}</div>`;
}

function deckSetupAddActions(d) {
  const companion = deckCompanion(d);
  const actions = [];
  if (!deckIsConstructed(d)) {
    if (!d.admiral)
      actions.push({ label: ICONS.plus + 'Appoint commander', fn: () => openAppointSearch(d) });
    else if (!d.partner && pairAbility(d.admiral))
      actions.push({ label: ICONS.plus + 'Add partner commander', fn: () => openPartnerSearch(d) });
  }
  if (companion)
    actions.push({
      label: ICONS.minus + 'Remove companion',
      fn: () => {
        delete d.companion;
        scheduleSave(d);
        render();
      },
    });
  return actions;
}

const desktopDeckGroups = { type: 'Type', tags: 'Tags', userTags: 'User Tags', none: 'None' };
const desktopDeckSorts = { name: 'Name', cmc: 'Mana value', price: 'Price' };

function desktopDeckControlsHtml() {
  const { group, sort, direction } = state.desktopDeckOrder;
  return `<div class="deck-history-controls" role="group" aria-label="Deck edit history">
      ${['undo','redo'].map((action,i)=>`<button type="button" data-deck-step="${action}" disabled
        aria-label="${i?'Redo':'Undo'}" aria-keyshortcuts="Control+${i?'Y':'Z'}" title="${i?'Redo (Ctrl+Y)':'Undo (Ctrl+Z)'}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4L3 9L8 14M3 9H15A5.5 5.5 0 0 1 15 20H11"/></svg>
      </button>`).join('')}
    </div>${cardSizeSliderHtml()}
    ${headerOrderHtml('deckSortBtn', SORT_ICON, desktopDeckSorts[sort], direction === 'asc' ? 'Asc' : 'Desc', 'Sort deck cards by ' + desktopDeckSorts[sort])}
    ${headerOrderHtml('deckGroupBtn', headerGroupIcon, 'Group', desktopDeckGroups[group], 'Group deck cards')}`;
}

function deckViewModes() {
  const stack = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="m2 9 10-6 10 6-10 6zM2 14l10 6 10-6"/></svg>';
  return [
    ['stack', 'Stacks', stack],
    ['grid', 'Tiles', VIEW_ICONS.grid],
    ['text', 'List', VIEW_ICONS.text],
  ];
}

function deckViewSegmentsHtml(mode) {
  return `<div class="deck-view-segments" role="group" aria-label="Card display">
      ${deckViewModes().map(([key, label, icon]) =>
        `<button type="button" data-dlview="${key}" aria-label="${label}" title="${label}" aria-pressed="${mode === key}">${icon}</button>`,
      ).join('')}
    </div>`;
}

function wireDesktopDeckControls(row, d) {
  wireDeckEdits(row, d);
  const order = state.desktopDeckOrder;
  const update = (changes, selector) => {
    Object.assign(order, changes);
    refreshDecklistBox(d);
    document.querySelector(selector)?.focus({ preventScroll: true });
  };
  row.querySelector('#deckSortBtn').onclick = ({ currentTarget }) =>
    openCardSortMenu(
      currentTarget,
      Object.entries(desktopDeckSorts).flatMap(([key, label]) => [
        [key, 'asc', label + ' · Ascending'],
        [key, 'desc', label + ' · Descending'],
      ]),
      order.sort,
      order.direction,
      (sort, direction) => update({ sort, direction }, '#deckSortBtn'),
    );
  row.querySelector('#deckGroupBtn').onclick = ({ currentTarget }) =>
    openCardSortMenu(
      currentTarget,
      Object.entries(desktopDeckGroups).map(([key, label]) => [key, 'asc', label]),
      order.group,
      'asc',
      (group) => update({ group }, '#deckGroupBtn'),
    );
}

function deckViewPickerHtml(mode = dlView()) {
  const modes = deckViewModes();
  const current = modes.find(([key]) => key === mode);
  return /* HTML */ `<details class="deck-view-picker">
    <summary aria-haspopup="menu" aria-label="Card display: ${current[1]}">
      ${current[2]}<span class="deck-view-caret" aria-hidden="true">▾</span>
    </summary>
    <div class="deck-view-menu" role="menu" aria-label="Card display">
      ${modes.map(([key, label, icon]) => `<button type="button" role="menuitemradio" data-dlview="${key}" aria-label="${label}" title="${label}" aria-checked="${mode === key}">${icon}</button>`).join('')}
    </div>
  </details>`;
}

function deckBracketOptions(deck) {
  const estimate = estimatedCommanderBracket(deck);
  return `<option value="">Automatic · Bracket ${estimate}</option>
    ${[1, 2, 3, 4, 5].map((level) => `<option value="${level}" ${deck.bracket === level ? 'selected' : ''}>Bracket ${level}</option>`).join('')}`;
}

function deckBracketLevel(deck) {
  const level = Number(deck.bracket);
  return Number.isInteger(level) && level >= 1 && level <= 5 ? level : estimatedCommanderBracket(deck);
}

function deckBracketLabel(deck) {
  return 'Bracket ' + deckBracketLevel(deck);
}

function deckBracketButtonHtml(deck) {
  const level = deckBracketLevel(deck);
  return `<button type="button" class="bracket-details" data-bracket="${level}" aria-haspopup="dialog">Bracket ${level}</button>`;
}

function refreshBracketButton(button, deck) {
  const level = deckBracketLevel(deck);
  button.dataset.bracket = level;
  button.textContent = 'Bracket ' + level;
}

function wireBracketDetails(root, deck, readOnly = false) {
  wireComboDetails(root, deck);
  const button = root.querySelector('.bracket-details');
  if (!button) return;
  button.onclick = () => {
    if (reusableDialog('bracketSheet')) return;
    // Switching between desktop and mobile layouts replaces the banner.
    const trigger = () => button.isConnected ? button :
      !readOnly && deck.id === state.activeDeckId
        ? document.querySelector('#builderBody .bracket-details')
        : root.querySelector('.bracket-details');
    const { estimate, changers, fast, denial, turns, multipleTurns, pairs } = commanderBracketReport(deck);
    const ranges = [
      [2, 'Battlecruiser', '0', '0'],
      [3, 'Clash', '1–3', '0'],
      [4, 'High-Power', 'Up to 6', 'Up to 3'],
      [5, 'Unlimited', 'Any', 'Any'],
    ];
    const title = ranges.find(([level]) => level === estimate)[1];
    const group = (heading, cards, detail = '') => `<section class="bracket-group">
      <h3>${heading}<span>${cards.length}</span>${detail ? `<small>${detail}</small>` : ''}</h3>
      ${cards.length ? `<ul>${cards.map((card) =>
        `<li>${escapeHtml(card.name)}${fast.includes(card) ? '<small>Fast mana</small>' : ''}</li>`
      ).join('')}</ul>` : ''}
    </section>`;
    const reasons = [];
    if (denial.length) reasons.push('Mass land denial requires Bracket 5.');
    if (changers.length > 6) reasons.push('More than six Game Changers require Bracket 5.');
    if (fast.length > 3) reasons.push('More than three fast mana Game Changers require Bracket 5.');
    if (estimate === 4 && fast.length) reasons.push('Permanent fast mana starts at Bracket 4.');
    if (estimate === 4 && changers.length > 3) reasons.push('More than three Game Changers require at least Bracket 4.');
    if (pairs.length) reasons.push('Two-card combos suggest Bracket 4 or higher.');
    if (multipleTurns) reasons.push('Multiple extra turns suggest Bracket 4 or higher.');
    if (estimate === 3) reasons.push('Up to three Game Changers without permanent fast mana fit Bracket 3.');
    if (estimate === 2) reasons.push('No higher bracket conditions detected. Choose Bracket 1 manually for an Exhibition deck.');
    const el = document.createElement('div');
    el.id = 'bracketSheet';
    el.className = 'deckpick-scrim card-transfer-backdrop';
    el.innerHTML = `<section class="deckpick app-dialog transfer-dialog card-transfer-dialog bracket-dialog"
      role="dialog" aria-modal="true" aria-label="Estimated bracket ${estimate} · ${title}">
      <header class="transfer-heading">
        <span class="bracket-score" data-bracket="${estimate}">${estimate}</span>
        <div><p>Estimated bracket</p><h2 id="bracketTitle">${title}</h2></div>
        <button type="button" class="transfer-close card-transfer-close dialog-close" aria-label="Close bracket details">${ICONS.close}</button>
      </header>
      <div class="card-transfer-body" tabindex="0" role="region" aria-label="Bracket details">
        ${readOnly && deck.bracket ? `<p>The deck owner selected Bracket ${deckBracketLevel(deck)}.</p>` : ''}
        <p>${reasons.join(' ')}</p>
        ${group('Game Changers', changers, fast.length + ' fast mana')}
        ${denial.length ? group('Mass land denial', denial) : ''}
        ${turns.length ? group('Extra turns', turns) : ''}
        ${pairs.length ? group('Two-card combos', pairs.map(p => ({ name: p.cards.join(' + ') }))) : ''}
        <section class="bracket-limits">
          <h3>Bracket limits</h3>
          <table aria-label="Game Changer limits by bracket">
            <thead><tr><th scope="col">Bracket</th><th scope="col">Game Changers</th><th scope="col">Fast mana</th></tr></thead>
            <tbody>${ranges.map(([level, name, count, mana]) => `<tr${level === estimate ? ' aria-current="true"' : ''}>
              <td>${level} · ${name}</td><td>${count}</td><td>${mana}</td></tr>`).join('')}</tbody>
          </table>
          <p>Fast mana counts toward the Game Changer total. Multiple extra turns start at 4 and mass land denial at 5.</p>
        </section>
        <p>The estimate uses the command zone and main deck. Consider your game plan, combo requirements and deck speed.</p>
      </div>
      ${readOnly ? '' : `<footer class="card-transfer-actions">
        <label for="deckBracket">Deck bracket</label>
        <select id="deckBracket" data-nsel="native">${deckBracketOptions(deck)}</select>
      </footer>`}
    </section>`;
    brSheetOpen(el, 'bracket', () => trigger()?.focus({ preventScroll: true }));
    wireCardTransferDialog(el);
    if (!readOnly)
      el.querySelector('select').onchange = (e) => {
        if (e.target.value) deck.bracket = Number(e.target.value);
        else delete deck.bracket;
        const live = trigger();
        if (live) refreshBracketButton(live, deck);
        scheduleSave(deck);
      };
  };
}

function deckListToolsHtml(d) {
  return cardPanelEnabled() ? desktopDeckOverviewHtml(d) : mobileDeckOverviewHtml(d, dlView());
}

let deckEditorInertElements = [];

function syncDeckEditorModal() {
  for (const element of deckEditorInertElements) element.inert = false;
  deckEditorInertElements = [];
  const panel = document.querySelector('#dlPanelBox:is(.dl-cover, .dl-popup)');
  if (!panel || (cardPanelEnabled() && state.dlPanel === 'dsearch')) return;
  stopDeckTabMotion();
  // Keep the panel's ancestor chain active while disabling the editor and
  // navigation behind it. Preserve elements that were already inert.
  for (
    let branch = panel;
    branch && !branch.classList.contains('app');
    branch = branch.parentElement
  ) {
    for (const sibling of branch.parentElement.children) {
      if (sibling !== branch && !sibling.inert) {
        sibling.inert = true;
        deckEditorInertElements.push(sibling);
      }
    }
  }
}

function openDeckCardSortMenu(anchor, d) {
  openCardSortMenu(
    anchor,
    SORT_MODES.map(({ key, label }) => [key, 'asc', label]),
    state.sortMode,
    'asc',
    (mode) => {
      state.sortMode = mode;
      showDeckList(d);
      refreshDecklistBox(d);
    },
  );
}

function wireDeckViewPicker(d) {
  const dock = document.getElementById('deckViewDock');
  if (!dock) return;
  if (state.builderTab !== 'list') return dock.replaceChildren();
  const change = (mode) => {
    setDlView(mode);
    refreshDecklistBox(d);
  };
  if (cardPanelEnabled()) {
    dock.innerHTML = deckViewSegmentsHtml(dlView());
    const buttons = dock.querySelectorAll('[data-dlview]');
    for (const button of buttons) button.onclick = () => {
      change(button.dataset.dlview);
      for (const option of buttons) option.ariaPressed = String(option === button);
    };
  } else {
    dock.innerHTML = deckViewPickerHtml();
    wireDeckDisplayPicker(dock.querySelector('.deck-view-picker'), change);
  }
}

function positionDeckDisplayMenu(picker) {
  const menu = picker.querySelector('.deck-view-menu');
  const bounds = picker.querySelector('summary').getBoundingClientRect();
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(bounds.right - width, innerWidth - width - 8)) + 'px';
  menu.style.top = (bounds.bottom + height < innerHeight - 60
    ? bounds.bottom + 4 : Math.max(8, bounds.top - height - 4)) + 'px';
}

function wireDeckDisplayPicker(picker, changeMode) {
  if (!picker) return;
  const summary = picker.querySelector('summary');
  const options = [...picker.querySelectorAll('[data-dlview]')];
  picker.addEventListener('toggle', () => {
    if (!picker.open) return;
    stopDeckTabMotion();
    positionDeckDisplayMenu(picker);
  });
  options.forEach((button) =>
    button.addEventListener('click', () => {
      const mode = button.dataset.dlview;
      changeMode(mode);
      const template = document.createElement('template');
      template.innerHTML = deckViewPickerHtml(mode);
      const next = template.content.firstElementChild;
      picker.replaceWith(next);
      wireDeckDisplayPicker(next, changeMode);
      next.querySelector('summary').focus({ preventScroll: true });
    }),
  );
  picker.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      picker.open = false;
      summary.focus();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      picker.open = true;
      const index = options.indexOf(document.activeElement);
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? options.length - 1
            : index < 0
              ? 0
              : (index + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length;
      options[next]?.focus({ preventScroll: true });
    }
  });
  picker.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !picker.contains(event.relatedTarget)) picker.open = false;
  });
}

document.addEventListener('click', (event) => {
  const picker = document.querySelector('.deck-view-picker[open], .quick-search-options[open]');
  if (picker && !picker.contains(event.target)) picker.open = false;
});
document.addEventListener(
  'scroll',
  (event) => {
    const picker = document.querySelector('.deck-view-picker[open], .quick-search-options[open]');
    if (!picker || !event.target.contains?.(picker)) return;
    if (picker.closest('#sharedDeck')) positionDeckDisplayMenu(picker);
    else picker.open = false;
  },
  true,
);

function showDeckList(d) {
  if (state.builderTab === 'list') return;
  state.builderTab = 'list';
  state.dlPanel = null;
  renderBuilderBody(d);
  syncTabsUI();
}

function openDeckActions(d) {
  if (state.menuOpen) return;
  reusableDialog('menuPop');
  const root = document.createElement('div');
  root.id = 'menuPop';
  root.className = 'overlay deck-actions-page';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Deck actions');
  populateDeckActions(root, d);
  document.body.appendChild(root);
  state.menuOpen = true;
  document.getElementById('menuBtn')?.setAttribute('aria-expanded', 'true');
  pushOverlay('deckMenu', () => {
    state.menuOpen = false;
    fadeDialog(root);
    document.getElementById('menuBtn')?.setAttribute('aria-expanded', 'false');
    document.getElementById('menuBtn')?.focus({ preventScroll: true });
  });
  wireAppDialogKeys(root, closeTopOverlay);
  root.querySelector('#deckActionsClose').focus({ preventScroll: true });
}

function populateDeckActions(root, d) {
  const issues = deckDisplayIssues(d);
  const advice = issues.find(issue => issue.landAdvice);
  const landWarning = `<i id="landAdviceIcon" role="img" aria-label="Land count warning" ${advice ? `title="${advice.text}"` : 'hidden'}>${ICONS.warn}</i>`;
  const group = (title, items) =>
    `<section class="deck-menu-group"><h2>${title}</h2>${items.map(([id, icon, label, detail]) => menuCardHtml(id, icon, label, detail)).join('')}</section>`;
  root.innerHTML = /* HTML */ `<div class="overlay-inner">
    ${overlayCapHtml('Deck actions', `<button type="button" class="header-filter" id="deckActionsClose" aria-label="Back to deck">${ICONS.back}</button>`)}
    <div class="deck-actions-body tab-viewport">
      <main class="hub-page">
        <div class="deck-menu-intro">
          <span>${escapeHtml(fmtLabelOf(deckFormat(d)))}</span>
          <div class="deck-menu-heading">
            <h1>${escapeHtml(d.name || 'Untitled deck')}</h1>
            <button
              type="button"
              class="deck-menu-rename"
              id="renameDeckBtn"
              aria-label="Rename deck"
              title="Rename deck"
            >
              ${ICONS.edit}
            </button>
          </div>
          <p id="deckIssueText" class="${onlyLandAdvice(issues) ? 'land-advice' : ''}" role="status" ${issues.length ? '' : 'hidden'}>
            ${issues.length ? escapeHtml(deckIssueMessage(issues)) : ''}
          </p>
        </div>
        ${group('Deck building', [
          ['mPlaytest', ICONS.playTest, 'Play test', 'Try an opening hand and play out turns'],
          ['deckLands', LAND_ICON, 'Suggest basic lands' + landWarning, 'Calculate the mana base for this deck'],
        ])}
        ${group('Share & export', [
          ['mExport', ICONS.exp, 'Export deck', 'Copy or download your deck list'],
          ['mShare', ICONS.share, 'Share deck', 'Create a link to this deck'],
        ])}
        ${group('Deck settings', [
          ['mDeckArtwork', ICONS.image, 'Cover art', 'Choose a card for the banner'],
          ['mDeckSettings', ICONS.settings, 'Deck settings', 'House rules and sideboard'],
          ['mFormat', ICONS.shield, 'Format', fmtLabelOf(deckFormat(d))],
          [
            'mVirtual',
            d.virtual ? ICONS.decks : ICONS.virtualDeck,
            d.virtual ? 'Convert to normal deck' : 'Convert to virtual deck',
            d.virtual
              ? 'Choose spare copies from your collection'
              : 'Use proxies for every card',
          ],
        ])}
        <section class="deck-menu-group">
          ${menuCardHtml('printProxies', ICONS.proxy, 'Print proxies', 'Download a print-ready PDF of proxy cards')}
        </section>
        <section class="deck-menu-group deck-danger-group">
          ${menuCardHtml('mDelete', ICONS.trash, 'Delete deck', 'Permanently remove this deck')}
        </section>
      </main>
    </div>
    ${overlayNavHtml()}
  </div>`;
  wireOverlayNav(root);
  const action = (id, run) => {
    const button = root.querySelector('#' + id);
    if (!['deckActionsClose', 'printProxies'].includes(id) && !(id === 'mVirtual' && d.virtual))
      button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', run);
  };
  action('deckActionsClose', closeTopOverlay);
  action('mPlaytest', event => openPlaytest(d, event.currentTarget));
  action('mDeckArtwork', event => changeDeckBannerArt(d, event.currentTarget));
  action('mDeckSettings', (event) => openDeckSettings(d.id, event.currentTarget));
  action('renameDeckBtn', () => {
    openDeckNamePrompt('Rename this deck', d.name, (name) => {
      if (name === null) return;
      d.name = normalizeDeckName(name);
      scheduleSave(d);
      render();
      refreshDeckActions(d, 'renameDeckBtn');
    }, { saveOnDismiss: true });
    document.getElementById('inAppPrompt')?.classList.add('deck-rename');
  });
  action('deckLands', () => openLandCalculator(d));
  action('printProxies', () => printDeckProxies(d));
  action('mExport', () => openDeckExport(d));
  action('mFormat', () => openFormatPicker(d));
  action('mVirtual', () => {
    const convert = (virtual) => {
      if (!virtual && state.dlFilter?.collection === 'spare') {
        delete state.dlFilter.collection;
        state.dlFilterOn = !!_deckFilterPredicate(d, state.dlFilter);
      }
      setDeckVirtual(d, virtual);
      render();
      refreshDeckActions(d, 'mVirtual');
      toast(virtual ? 'Converted to a virtual deck.' : 'Converted to a normal deck.');
    };
    if (d.virtual) {
      openDeckConversion(d, () => convert(false));
      return;
    }
    openInAppConfirm(
      'Every card in this deck will become a proxy. Owned copies will be released from this deck and stay in your collection.',
      (ok) => {
        if (ok) convert(true);
      },
      { title: 'Convert to virtual deck?', ok: 'Convert to virtual', icon: 'virtualDeck' },
    );
  });
  action('mShare', () => shareDeck(d));
  action('mDelete', (event) => openModal('delete', { returnFocus: event.currentTarget }));
}

function refreshDeckActions(deck, focusId) {
  const root = activeDialog('menuPop');
  if (!root || !state.menuOpen || state.activeDeckId !== deck.id) return;
  const scroll = root.querySelector('.deck-actions-body').scrollTop;
  populateDeckActions(root, deck);
  root.querySelector('.deck-actions-body').scrollTop = scroll;
  root.querySelector('#' + focusId)?.focus({ preventScroll: true });
}

function popDeckMenu() {
  const stack = state.overlayStack;
  if (stack.at(-1)?.id === 'deckMenu') stack.pop();
  state.menuOpen = false;
  fadeDialog(document.getElementById('menuPop'));
  document.getElementById('menuBtn')?.setAttribute('aria-expanded', 'false');
}

function deckConversionChoices(deck, cards = playingDeckCards(deck)) {
  const slots = new Map();
  for (const card of cards) {
    if (isCollectionBasicLand(card)) continue;
    const key = playingNameKey(card.name);
    if (!slots.has(key)) slots.set(key, []);
    slots.get(key).push(card);
  }
  const used = new Map(computePlaying().map(row => [row._collectionItem,row.qty]));
  const choices = [];
  for (const item of collectionTrackedItems()) {
    const matches = slots.get(playingNameKey(item.name));
    const spare = Number(item.qty ?? 1) - (used.get(item) || 0);
    if (matches && spare > 0) choices.push({item, matches, spare, key:syncItemKey(item)});
  }
  return choices.sort((a,b) => a.item.name.localeCompare(b.item.name));
}

function openDeckConversion(deck, convert) {
  const choices = deckConversionChoices(deck);
  const el = document.createElement('div');
  el.className = 'deckpick-scrim';
  el.id = 'deckConversion';
  el.innerHTML = `<section class="deckpick" role="dialog" aria-modal="true" aria-labelledby="convertTitle">
    <h4 id="convertTitle">Convert to normal deck?</h4>
    <p class="dp-sub">${choices.length
      ? 'Choose spare copies to move into Playing. Other cards stay proxies.'
      : 'No spare copies found. Your cards will stay proxies.'}</p>
    <div class="deckpick-list">${choices.map(({item,spare},i) => {
      const location = item.binder ? brBinderName(item.binder) : 'Unsorted';
      const printing = [item.set?.toUpperCase(),item.cn && '#'+item.cn,item.foil && 'Foil',item.cond].filter(Boolean).join(' ');
      return `<div class="conversion-row">
        <img loading="lazy" src="${escapeHtml(item.img || '/icon-192.png')}" alt="">
        <div><strong>${escapeHtml(item.name)}</strong>
          <small>${escapeHtml(printing)}</small>
          <small>${escapeHtml(location)} · ${spare} available</small>
        </div>
        <button type="button" class="ghost-btn" data-minus="${i}" aria-label="Remove one ${escapeHtml(item.name)}">−</button>
        <output>0</output>
        <button type="button" class="ghost-btn" data-plus="${i}" aria-label="Add one ${escapeHtml(item.name)}">+</button>
      </div>`;
    }).join('')}</div>
    <div class="conversion-actions">
      ${choices.length ? '<button type="button" class="ghost-btn" data-all>Use available</button>' : ''}
      <button type="button" class="gold-btn" data-convert>Convert</button>
    </div>
  </section>`;
  const selected = choices.map(() => 0);
  const rows = [...el.querySelectorAll('.conversion-row')];
  const apply = el.querySelector('[data-convert]');
  function paint(all = false) {
    const remaining = new Map(choices.map(c => [c.matches,c.matches.length]));
    choices.forEach(({matches,spare},i) => {
      if (all) selected[i] = Math.min(remaining.get(matches), spare);
      remaining.set(matches, remaining.get(matches) - selected[i]);
    });
    rows.forEach((row,i) => {
      const {matches,spare} = choices[i];
      row.querySelector('output').value = selected[i];
      row.querySelector('[data-minus]').disabled = !selected[i];
      row.querySelector('[data-plus]').disabled = !remaining.get(matches) || selected[i] >= spare;
    });
    const total = selected.reduce((a,b) => a+b,0);
    apply.textContent = total ? 'Convert (' + total + ')' : 'Convert';
  }
  paint();
  brSheetOpen(el, 'deckConversion');
  addDialogClose(el.firstElementChild, closeTopOverlay);
  wireAppDialogKeys(el, closeTopOverlay);
  el.querySelector('.dialog-close').focus({ preventScroll: true });
  el.onclick = event => {
    const button = event.target.closest('button');
    if (event.target === el) return closeTopOverlay();
    if (!button || button.disabled) return;
    if (button.hasAttribute('data-all')) return paint(true);
    if (button !== apply) {
      if ('plus' in button.dataset) selected[button.dataset.plus]++;
      else selected[button.dataset.minus]--;
      return paint();
    }
    const current = getDeck(deck.id);
    const fresh = new Map(deckConversionChoices(deck).map(row => [row.key,row]));
    const moves = [];
    for (const [i,qty] of selected.entries()) {
      if (!qty) continue;
      const row = fresh.get(choices[i].key);
      if (!row || qty > row.spare || qty > row.matches.length || current !== deck || !deck.virtual)
        return toast('Available copies changed. Reopen the conversion dialog.');
      moves.push({item:row.item, slots:row.matches.splice(0,qty)});
    }
    if (current !== deck || !deck.virtual) return toast('Deck changed. Reopen Deck actions.');
    watchDeckStock(deck, moves.map(move => move.item));
    for (const {item,slots} of moves) {
      for (const slot of slots) assignOwnedPrinting(slot,item);
      collectionMoveCopies(item,slots.length,null);
    }
    closeTopOverlay();
    convert();
    if (moves.length) saveCollection();
  };
}
