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
        ? [{ label: ICONS.copy + 'Make proxies', fn: () => proxySelectedDeckCopies(d) }]
        : []),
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
  return `<button type="button" class="header-filter" id="menuBtn" aria-label="Deck actions" title="Deck actions" aria-haspopup="dialog" aria-expanded="${!!state.menuOpen}" ${issues.length ? 'aria-describedby="deckActionsWarning"' : ''}>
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
    ${deckFormat(d) === 'commander' ? `<button type="button" class="bracket-details" aria-haspopup="dialog">${deckBracketLabel(d)}</button>` : ''}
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
  actions.push({
    label: ICONS.plus + (companion ? 'Change companion' : 'Add companion'),
    fn: () => openAppointSearch(d, (card) => setDeckCompanion(d, card), { companion: true }),
  });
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
const desktopDeckSorts = { name: 'Name', cmc: 'Mana value' };

function desktopDeckControlsHtml() {
  const { group, sort, direction } = state.desktopDeckOrder;
  const mode = dlView();
  const stack =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 9 10-6 10 6-10 6zM2 14l10 6 10-6"/></svg>';
  const list =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="6" rx="1"/><rect x="3" y="14" width="18" height="6" rx="1"/></svg>';
  return `${cardSizeSliderHtml()}${headerOrderHtml('deckSortBtn', SORT_ICON, desktopDeckSorts[sort], direction === 'asc' ? 'Asc' : 'Desc', 'Sort deck cards by ' + desktopDeckSorts[sort])}
    ${headerOrderHtml('deckGroupBtn', headerGroupIcon, 'Group', desktopDeckGroups[group], 'Group deck cards')}
    <div class="deck-view-segments" role="group" aria-label="Card display">
      ${[
        ['stack', 'Stacks', stack],
        ['grid', 'Tiles', VIEW_ICONS.grid],
        ['text', 'List', list],
      ]
        .map(
          ([key, label, icon]) =>
            `<button type="button" data-dlview="${key}" aria-label="${label}" title="${label}" aria-pressed="${mode === key}">${icon}</button>`,
        )
        .join('')}
    </div>`;
}

function wireDesktopDeckControls(row, d) {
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
  row.querySelectorAll('[data-dlview]').forEach((button) => {
    button.onclick = () => {
      setDlView(button.dataset.dlview);
      update({}, '.deck-view-segments [aria-pressed="true"]');
    };
  });
}

function deckViewPickerHtml(mode = dlView()) {
  const modes = [
    ['grid', 'Tiles'],
    ['stack', 'Stacks'],
    ['text', 'List'],
  ];
  const current = modes.find(([key]) => key === mode);
  return /* HTML */ `<details class="deck-view-picker">
    <summary aria-haspopup="menu" aria-label="Card display: ${current[1]}">
      ${viewIco(current[0])}<span>${current[1]}</span
      ><span class="deck-view-caret" aria-hidden="true">▾</span>
    </summary>
    <div class="deck-view-menu" role="menu" aria-label="Card display">
      ${modes.map(([key, label]) => `<button type="button" role="menuitemradio" data-dlview="${key}" aria-checked="${mode === key}">${viewIco(key)}<span>${label}</span>${mode === key ? '<span aria-hidden="true">✓</span>' : ''}</button>`).join('')}
    </div>
  </details>`;
}

function deckBracketOptions(deck) {
  const estimate = estimatedCommanderBracket(deck);
  return `<option value="">Automatic · Bracket ${estimate}</option>
    ${[1, 2, 3, 4, 5].map((level) => `<option value="${level}" ${deck.bracket === level ? 'selected' : ''}>Bracket ${level}</option>`).join('')}`;
}

function deckBracketLabel(deck) {
  return 'Bracket ' + (deck.bracket || estimatedCommanderBracket(deck));
}

function wireBracketDetails(root, deck, readOnly = false) {
  const button = root.querySelector('.bracket-details');
  if (!button) return;
  button.onclick = () => {
    const cards = bracketGameChangers(deck);
    const estimate = estimatedCommanderBracket(deck);
    const ranges = [[2, 'None'], [3, '1–3'], [4, '4 or more']];
    const el = document.createElement('div');
    el.className = 'deckpick-scrim dialog-fade';
    el.innerHTML = `<div class="deckpick app-dialog bracket-dialog" role="dialog" aria-modal="true" aria-labelledby="bracketTitle">
      <h2 id="bracketTitle">Estimated bracket ${estimate}</h2>
      <section>
        <h3>${cards.length} Game Changer${cards.length === 1 ? '' : 's'}</h3>
        <p>Counted in the command zone and main deck.</p>
        ${cards.length ? `<ul>${cards.map(c => `<li>${escapeHtml(c.name)}</li>`).join('')}</ul>` : ''}
      </section>
      <table aria-label="How Deckhand estimates the bracket">
        <thead><tr><th scope="col">Game Changers</th><th scope="col">Bracket</th></tr></thead>
        <tbody>${ranges.map(([level, range]) => `<tr${level === estimate ? ' aria-current="true"' : ''}>
          <td>${range}</td><td>${level}</td></tr>`).join('')}</tbody>
      </table>
      <p>The estimate uses only Game Changers. Combos, deck speed and competitive intent can affect the actual bracket.</p>
      ${readOnly ? '' : `<label>Deck bracket<select id="deckBracket" data-nsel="native">${deckBracketOptions(deck)}</select></label>`}
      <button type="button" class="primary-btn">Done</button>
    </div>`;
    document.body.append(el);
    pushOverlay('bracket', () => {
      fadeDialog(el);
      button.focus({ preventScroll: true });
    });
    const close = () => closeTopOverlay();
    el.querySelector('button').onclick = close;
    el.onclick = (e) => {
      if (e.target === el) close();
    };
    wireAppDialogKeys(el, close);
    if (!readOnly)
      el.querySelector('select').onchange = (e) => {
        if (e.target.value) deck.bracket = Number(e.target.value);
        else delete deck.bracket;
        button.textContent = deckBracketLabel(deck);
        scheduleSave(deck);
      };
    el.querySelector('button').focus();
  };
}

function deckListToolsHtml(d, { readOnly = false, mode = dlView() } = {}) {
  const hint = deckIsConstructed(d)
    ? `${deckBoard(d, 'side').length} in sideboard`
    : 'Including commander';
  const mobile = !cardPanelEnabled();
  return /* HTML */ `<section
    class="deck-list-tools${mobile ? ' compact-summary' : ''}"
    aria-label="Deck summary"
  >
    ${mobile && deckFormat(d) !== 'commander' ? `<span id="deckFormatValue">${escapeHtml(fmtLabelOf(deckFormat(d)))}${d.virtual ? ' · Virtual' : ''}</span>` : '<h2 id="deckCardsHeading">Cards</h2>'}
    <div class="deck-toolbar-metrics">
      <span
        class="deck-toolbar-metric"
        id="capDeckCount"
        aria-label="Deck card count"
        title="${hint}"
      >
        <span class="deck-metric-label">Deck size</span
        ><strong id="deckCardCountValue">${deckSummaryCount(d)}</strong
        ><span class="sr-only" id="deckCountHint">${hint}</span>
      </span>
      <span class="deck-toolbar-metric" aria-label="Estimated deck value">
        <span class="deck-metric-label">Est. value</span
        ><strong id="deckPriceValue">${deckSummaryPriceHtml(d)}</strong>
      </span>
      ${
        !readOnly && cardPanelEnabled()
          ? `<span class="deck-toolbar-metric"><span class="deck-metric-label">Format</span><strong id="deckFormatValue">${escapeHtml(fmtLabelOf(deckFormat(d)))}${d.virtual ? ' · Virtual' : ''}</strong></span>`
          : deckViewPickerHtml(mode)
      }
    </div>
    <dl class="deck-cards-breakdown">${deckCardBreakdownHtml(d, { showProxies: !readOnly })}</dl>
  </section>`;
}

function deckCardBreakdownHtml(d, { showProxies = true } = {}) {
  const companion = deckCompanion(d);
  const counts = [['Main deck', d.cards.length]];
  if (!deckIsConstructed(d)) counts.push(['Command zone', deckLeaders(d).length]);
  const side = deckBoard(d, 'side');
  const maybe = deckBoard(d, 'maybe');
  if (sideboardEnabled(d) || side.length)
    counts.push(['Sideboard', side.length - Number(side.includes(companion))]);
  counts.push(['Maybeboard', maybe.length - Number(maybe.includes(companion))]);
  if (companion) counts.push(['Companion', 1]);
  if (showProxies)
    counts.push(['Proxies', playingDeckCards(d).filter((card) => card.proxy).length]);
  return counts
    .map(([label, quantity]) => `<div><dt>${escapeHtml(label)}</dt><dd>${quantity}</dd></div>`)
    .join('');
}

function deckEditorPanelHtml(title, content) {
  return /* HTML */ `<section
    class="deck-editor-screen"
    role="dialog"
    aria-modal="true"
    aria-label="${title}"
  >
    ${overlayCapHtml(title, `<button type="button" class="header-filter dl-panel-x" aria-label="Back to deck">${ICONS.back}</button>`)}
    <div class="deck-editor-body">${content}</div>
  </section>`;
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

function wireDeckListTools(d) {
  wireDeckViewPicker(d);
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
  wireDeckDisplayPicker(document.querySelector('.app .deck-view-picker'), (mode) => {
    setDlView(mode);
    refreshDecklistBox(d);
  });
}

function positionDeckDisplayMenu(picker) {
  const menu = picker.querySelector('.deck-view-menu');
  const bounds = picker.querySelector('summary').getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(bounds.right - 156, innerWidth - 164)) + 'px';
  menu.style.top =
    (bounds.bottom + 148 < innerHeight - 60 ? bounds.bottom + 4 : Math.max(8, bounds.top - 148)) +
    'px';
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
  const picker = document.querySelector('.deck-view-picker[open]');
  if (picker && !picker.contains(event.target)) picker.open = false;
});
document.addEventListener(
  'scroll',
  (event) => {
    const picker = document.querySelector('.deck-view-picker[open]');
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
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Deck actions');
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
          ['deckLands', LAND_ICON, 'Suggest basic lands' + landWarning, 'Calculate the mana base for this deck'],
          ...(cardPanelEnabled() ? [['mInspiration', ICONS.spark, 'Inspiration', 'Explore card suggestions for this deck']] : []),
        ])}
        ${group('History & notes', [
          ['deckLog', ICONS.history, 'Deck Log', 'Games and matchup plans'],
          [
            'deckDescription',
            ICONS.edit,
            'Deck description',
            'Add or edit the description included in shared decks',
          ],
          ['mVersions', ICONS.history || ICONS.save, 'Versions', 'Browse saved deck versions'],
        ])}
        ${group('Share & export', [
          ['mShare', ICONS.share, 'Share deck', 'Create a link to this deck'],
          ['mExport', ICONS.exp, 'Export deck', 'Copy or download your deck list'],
          ['printProxies', inlIco('printer'), 'Print proxies', 'Download a print-ready PDF of proxy cards'],
        ])}
        ${group('Deck settings', [
          ['mDeckSettings', ICONS.settings, 'Deck settings', 'House rules and sideboard'],
          ['mFormat', ICONS.shield, 'Change format', fmtLabelOf(deckFormat(d))],
          [
            'mVirtual',
            ICONS.decks,
            d.virtual ? 'Convert to normal deck' : 'Convert to virtual deck',
            d.virtual
              ? 'Keep existing proxies and allow owned copies'
              : 'Use proxies for every card',
          ],
        ])}
        <section class="deck-menu-group deck-danger-group">
          ${menuCardHtml('mDelete', ICONS.trash, 'Delete deck', 'Permanently remove this deck')}
        </section>
      </main>
    </div>
    ${overlayNavHtml()}
  </div>`;
  document.body.appendChild(root);
  state.menuOpen = true;
  document.getElementById('menuBtn')?.setAttribute('aria-expanded', 'true');
  pushOverlay('deckMenu', () => {
    state.menuOpen = false;
    fadeDialog(root);
    document.getElementById('menuBtn')?.setAttribute('aria-expanded', 'false');
    document.getElementById('menuBtn')?.focus({ preventScroll: true });
  });
  wireOverlayNav(root);
  root.querySelector('#deckActionsClose').addEventListener('click', closeTopOverlay);
  wireAppDialogKeys(root, closeTopOverlay);
  root.querySelector('#deckActionsClose').focus({ preventScroll: true });
  wireMenu(d);
}

function wireMenu(d) {
  document
    .getElementById('mInspiration')
    ?.addEventListener('click', () => closeOverlayThen(() => selectDeckTab(d, 'inspiration')));
  const action = (id, run) =>
    document.getElementById(id)?.addEventListener('click', () => {
      popDeckMenu();
      run();
    });
  document
    .getElementById('deckLog')
    ?.addEventListener('click', (event) => openDeckLog(d, event.currentTarget));
  document
    .getElementById('deckDescription')
    ?.addEventListener('click', (event) => openDeckDescription(d, event.currentTarget));
  const settings = document.getElementById('mDeckSettings');
  settings?.setAttribute('aria-haspopup', 'dialog');
  settings?.addEventListener('click', () => openDeckSettings(d.id, settings));
  action('renameDeckBtn', () => {
    openDeckNamePrompt('Rename this deck', d.name, (name) => {
      if (name === null) return;
      d.name = normalizeDeckName(name);
      scheduleSave(d);
      render();
    });
    document.getElementById('inAppPrompt')?.classList.add('deck-rename');
  });
  action('deckLands', () => openLandCalculator(d));
  action('printProxies', () => printDeckProxies(d));
  action('mExport', () => toggleDlPanel(d, 'export'));
  action('mFormat', () => openFormatPicker(d));
  action('mVirtual', () => {
    const convert = (virtual) => {
      setDeckVirtual(d, virtual);
      render();
      toast(virtual ? 'Converted to a virtual deck.' : 'Converted to a normal deck.');
    };
    if (d.virtual) {
      convert(false);
      return;
    }
    openInAppConfirm(
      'Every card in this deck will become a proxy. Owned copies will be released from this deck and stay in your collection.',
      (ok) => {
        if (ok) convert(true);
      },
      { title: 'Convert to virtual deck?', ok: 'Convert to virtual', icon: 'decks' },
    );
  });
  action('mVersions', () => openDeckVersions(d.id));
  action('mShare', () => shareDeck(d));
  action('mDelete', () => openModal('delete'));
}

function popDeckMenu() {
  const stack = state.overlayStack;
  if (stack.at(-1)?.id === 'deckMenu') stack.pop();
  state.menuOpen = false;
  fadeDialog(document.getElementById('menuPop'));
  document.getElementById('menuBtn')?.setAttribute('aria-expanded', 'false');
}
