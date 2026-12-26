// pages / decklist / editing

/* ---- Redraw without the page moving under the thumb -------------------
   Replacing a list's markup changes its height, and in a bottom-anchored
   page that height change lands entirely above the viewport -- which reads
   as the page jumping to the top. Measure where the element the person
   touched sat, redraw, find it again, and give the scroll back exactly the
   difference. The tapped heading stays put; the list grows around it. */
function scrollParentOf(el) {
  let p = el && el.parentElement;
  while (p && p !== document.body) {
    // a floating Extras fold scrolls on its own, never the page behind it
    if (p.classList && p.classList.contains('xt-body') && p.closest('main.xt-tiles')) return p;
    const cs = getComputedStyle(p);
    if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 4) return p;
    p = p.parentElement;
  }
  return pageScroller();
}

function keepAnchored(anchorEl, redraw, findAgain) {
  let before = 0;
  try {
    before = anchorEl.getBoundingClientRect().top;
  } catch (e) {}
  redraw();
  let again = null;
  try {
    again = findAgain ? findAgain() : null;
  } catch (e) {}
  if (!again) return;
  // The scroller has to be found on the NEW element: a redraw that replaces
  // the markup leaves the old one detached, and correcting a detached node's
  // scrollTop moves nothing -- which is why the filter sheet kept jumping
  // while the pages that scroll as a whole behaved.
  const sc = scrollParentOf(again);
  if (!sc) return;
  const shift = again.getBoundingClientRect().top - before;
  if (Math.abs(shift) > 0.5) sc.scrollTop += shift;
}

function refreshDecklistBox(d) {
  const box = document.getElementById('decklistBox');
  const se = pageScroller();
  const fromTop = se.scrollTop;
  refreshDeckOverviewCards(d);
  if (box) {
    box.innerHTML = categorizedListHtml(d);
    wireDecklistInteractions(d, box);
    refreshDesktopDeckStats(d);
  }
  if (box && state.screen === 'decklist') {
    const want = fromTop;
    if (Math.abs(se.scrollTop - want) > 1) se.scrollTop = want;
  }
  updateDeckMeter(d);
}

// Companions keep their board index so the regular card actions work.
function deckOverviewCardsHtml(
  d,
  { readOnly = false, renderCard = cardTileHtml, matches = null } = {},
) {
  const constructed = deckIsConstructed(d);
  const companion = deckCompanion(d);
  const slots = [];
  const addCard = (card, index, location, label) => {
    if (matches && !matches(card)) return;
    const group = label === 'Companion' ? ' deck-companion-group' : '';
    const caption = `<div class="dl-leader-cat">${label}</div>`;
    slots.push(
      `<div class="leader-wrap${group}" role="group" aria-label="${label}">${renderCard(card, index, location)}${caption}</div>`,
    );
  };
  if (!constructed && d.admiral) {
    addCard(d.admiral, -1, 'admiral', 'Commander');
    if (d.partner) addCard(d.partner, -1, 'partner', 'Partner');
  }
  if (companion) {
    const side = deckBoard(d, 'side').includes(companion);
    const loc = side ? 'side' : 'maybe';
    addCard(companion, deckBoard(d, loc).indexOf(companion), loc, 'Companion');
  }
  const findCommander =
    !readOnly && !constructed && !d.admiral
      ? `<div class="dl-adm-empty" id="findCommanderBtn">${deckFormat(d) === 'commander' ? '⚔' : anchorSvg(26)}<br />No ${fmtName(d)} appointed.<br />Tap to find one.</div>`
      : '';
  if (!slots.length) return findCommander;
  return `<div class="leader-row visual-grid">${slots.join('')}</div>`;
}

function refreshDeckOverviewCards(d) {
  if (state.activeDeckId !== d.id) return;
  const zone = document.getElementById('deckCommandZone');
  if (!zone) return;
  const markup = deckCommandZoneHtml(d);
  if (zone._deckCardMarkup === markup) return;
  zone._deckCardMarkup = markup;
  zone.innerHTML = markup;
  zone.hidden = !markup;
  wireDecklistInteractions(d, zone);
}

function setPartner(d, c) {
  // A copy already sitting in the deck is the one promoted to the second seat.
  const dupIdx = d.cards.findIndex((x) => x.name === c.name);
  const existing = dupIdx >= 0 ? d.cards[dupIdx] : d.partner?.name === c.name ? d.partner : null;
  c = existing
    ? { ...c, proxy: !!existing.proxy, _playingOwned: existing._playingOwned }
    : playingDeckCopy(c);
  if (dupIdx >= 0) d.cards.splice(dupIdx, 1);
  d.partner = c;
  if (!existing) ensurePlayingOwnership(d, [c]);
  logDeckChange(d, { type: 'add', name: c.name, card: c, slot: 'partner' });
  state.inspireCache = {};
  scheduleSave(d);
  toast(`${c.name} joins ${d.admiral ? d.admiral.name : 'the deck'} in command.`);
}

/* Partner picker: opens pre-filled with every leader that can legally share
   command with the sitting one; typing narrows the list by name. */
function openPartnerSearch(d, onDone, opts) {
  opts = opts || {};
  if (!d.admiral || !pairAbility(d.admiral)) return;
  document.getElementById('appointOverlay')?.remove();
  const label = fmtName(d);
  const A = pairAbility(d.admiral);
  const el = document.createElement('div');
  el.id = 'appointOverlay';
  el.classList.add('dialog-fade');
  el.innerHTML = /* HTML */ ` <div class="appoint-sheet">
    <div class="appoint-head">
      <span
        >${deckFormat(d) === 'commander' ? '⚔' : anchorSvg(14)} Second ${escapeHtml(label)} —
        ${escapeHtml(A.label)}</span
      ><button class="icon-btn" id="appointClose" style="flex:none;">${ICONS.close || '✕'}</button>
    </div>
    <div class="searchbar" style="margin:0 0 10px;">
      <input
        id="appointInput"
        placeholder="Filter eligible pairings…"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
      />
    </div>
    ${opts.skippable ? `<button class="ghost-btn" id="pairSkipBtn" style="width:100%;margin:0 0 10px;">Continue without a second ${escapeHtml(label)} →</button>` : ''}
    <div id="appointResults" class="appoint-results">
      <div class="status">
        <div class="spinner"></div>
        Finding who can share command…
      </div>
    </div>
  </div>`;
  document.body.appendChild(el);
  pushOverlay('appoint', () => {
    fadeDialog(el);
  });
  el.addEventListener('click', (e) => {
    if (!e.target.closest('.appoint-sheet')) closeTopOverlay();
  });
  document.getElementById('appointClose').addEventListener('click', () => closeTopOverlay());
  document.getElementById('pairSkipBtn')?.addEventListener('click', () => {
    closeOverlayThen(() => {
      if (opts.onSkip) opts.onSkip();
    });
  });
  const input = document.getElementById('appointInput');
  let pool = null;
  const draw = () => {
    const box = document.getElementById('appointResults');
    if (!box) return;
    if (pool === null) {
      box.innerHTML = /* HTML */ `<div class="status">
        <div class="spinner"></div>
        Finding who can share command…
      </div>`;
      return;
    }
    const q = (input.value || '').trim().toLowerCase();
    const list = pool.filter((c) => !q || c.name.toLowerCase().includes(q)).slice(0, 40);
    if (!list.length) {
      box.innerHTML = /* HTML */ `<div class="empty-note" style="padding:14px 4px;">
        No eligible pairing${q ? ` matches “${escapeHtml(q)}”` : ' found'}.
      </div>`;
      return;
    }
    box.innerHTML = list
      .map(
        (c, i) => `
      <button class="appoint-row" data-idx="${i}">
        <img loading="lazy" class="${wbClass(c)}" src="${cardImageMed(c) || cardImage(c)}" alt="">
        <div class="appoint-row-txt"><div class="ar-name">${escapeHtml(c.name)}</div><div class="ar-type">${escapeHtml(frontFace(c).type_line || '')}</div></div>
        <span class="ar-set">Pair ▸</span>
      </button>`,
      )
      .join('');
    box.querySelectorAll('.appoint-row').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = list[+btn.dataset.idx];
        if (!c) return;
        if (onDone) {
          closeOverlayThen(() => onDone(c));
          return;
        }
        setPartner(d, c);
        closeTopOverlay();
        render();
      });
    });
  };
  (async () => {
    const clause = pairSearchClause(d.admiral);
    let results = [];
    if (clause) {
      try {
        const r = await searchAndVerifyLegal(clause, 'edhrec', 300, {
          format: leaderSearchFmt(deckFormat(d)),
          includeBanned: d.houseRules?.allowBannedDeckCards === true,
          includeIllegal: d.houseRules?.allowIllegalDeckCards === true,
        });
        results = r.results || [];
      } catch (e) {}
    }
    pool = results.filter((c) => partnerEligible(d, c));
    draw();
  })();
  input.addEventListener('input', draw);
}

// Use the same verdicts as Deck Actions, including house rules and live legality updates.
function paintDeckLegality(deck, issues, root) {
  if (!root) return;
  const invalid = new Set(issues.flatMap(issue =>
    issue.level === 'error' ? issue.affected || issue.cards || [] : []));
  const companion = deckCompanion(deck);
  for (const tile of root.querySelectorAll('.vg-card[data-loc][data-idx]')) {
    const { loc, idx } = tile.dataset;
    const card = deckSelectionCard(deck, loc, Number(idx));
    const included = card === companion || loc === 'main' || isCommandSlot(loc) ||
      (loc === 'side' && sideboardEnabled(deck));
    tile.classList.toggle('vg-illegal', included && invalid.has(card?.name));
  }
}

function wireDecklistInteractions(d, root = document) {
  if (root === document) syncDeckFilterControls(d);
  wireBracketDetails(root, d);
  root
    .querySelector('#dlEmptyAdd')
    ?.addEventListener('click', (event) => openDeckAddMenu(d, event));
  root.querySelector('#findCommanderBtn')?.addEventListener('click', () => {
    openAppointSearch(d);
  });
  root.querySelectorAll('.cat-head[data-cat]').forEach((h) => {
    let pending;
    let held = false;
    h.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0 || !h.dataset.selectCards) return;
      held = false;
      pending = setTimeout(() => {
        if (!h.isConnected) return;
        held = true;
        state._dlSel ||= new Set();
        for (const key of h.dataset.selectCards.split(' ')) state._dlSel.add(key);
        navigator.vibrate?.(8);
        paintDeckSelection();
      }, 480);
    });
    for (const event of ['pointerup', 'pointercancel', 'pointerleave'])
      h.addEventListener(event, () => clearTimeout(pending));
    h.addEventListener('contextmenu', (event) => event.preventDefault());
    h.addEventListener('click', () => {
      if (held) {
        held = false;
        return;
      }
      const key = h.dataset.cat;
      // The heading you tapped keeps its exact place on screen; the section
      // opens around it, upward, instead of the page jumping to the top.
      keepAnchored(
        h,
        () => {
          state.collapsed[key] = !state.collapsed[key];
          refreshDecklistBox(d);
        },
        () => {
          try {
            return document.querySelector('.cat-head[data-cat="' + CSS.escape(key) + '"]');
          } catch (e) {
            return null;
          }
        },
      );
    });
  });
  // LONG-PRESS a card = start multi-select; short taps then toggle more.
  root.querySelectorAll('.vg-card img, .vg-card .vg-hit').forEach((img) => {
    const parent = img.closest('[data-idx]');
    if (!parent) return;
    const idx = +parent.dataset.idx;
    const loc = parent.dataset.loc;
    const keys = parent.dataset.selectCards?.split(' ') || [`${loc}:${idx}`];
    let lpT = null,
      lpFired = false;
    const selectable = !!deckSelectionCard(d, loc, idx);
    if (selectable) {
      registerRangeTile(parent, () => dlSelToggle(keys));
      const arm = (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        lpFired = false;
        clearTimeout(lpT);
        lpT = setTimeout(() => {
          lpFired = true;
          try {
            navigator.vibrate && navigator.vibrate(8);
          } catch (err) {}
          dlSelToggle(keys);
        }, 480);
      };
      const disarm = () => clearTimeout(lpT);
      parent.addEventListener('pointerdown', arm);
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) =>
        parent.addEventListener(ev, disarm),
      );
      parent.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    img.addEventListener('click', () => {
      if (lpFired) {
        lpFired = false;
        return;
      }
      if (state._dlSel) {
        if (selectable) dlSelToggle(keys);
        return;
      }
      const card = deckSelectionCard(d, loc, idx);
      openCardActionSheet(d, card, loc, idx);
    });
    parent.classList.toggle('dl-msel', selectable && keys.every((key) => state._dlSel?.has(key)));
  });
  if (root === document || root.id === 'decklistBox') wireDeckStacks();
}

function paintDeckSelection() {
  const button = document.getElementById('dockAddCards');
  if (!button) return;
  if (state.builderTab === 'inspiration') return paintRecommendationSelection();
  const count = state._dlSel?.size || 0;
  for (const tile of document.querySelectorAll('.deck-workspace .vg-card[data-select-cards]')) {
    const keys = tile.dataset.selectCards?.split(' ') || [];
    tile.classList.toggle(
      'dl-msel',
      !!count && keys.length > 0 && keys.every((key) => state._dlSel.has(key)),
    );
  }
  const label = count
    ? `${count} selected card${count === 1 ? '' : 's'}`
    : 'Add cards to this deck';
  button.innerHTML = count ? selFabLabel(count) : ICONS.plus;
  button.setAttribute('aria-label', label);
  button.title = count ? label : 'Add cards';
}

function dlSelToggle(keys) {
  state._dlSel ||= new Set();
  const remove = keys.every((key) => state._dlSel.has(key));
  for (const key of keys) {
    if (remove) state._dlSel.delete(key);
    else state._dlSel.add(key);
  }
  if (!state._dlSel.size) state._dlSel = null;
  paintDeckSelection();
}

function dlSelClear() {
  state._dlSel = null;
  paintDeckSelection();
}

function isCommandSlot(loc) {
  return loc === 'admiral' || loc === 'partner';
}

function deckSelectionCard(d, loc, idx) {
  if (isCommandSlot(loc)) return d[loc];
  return deckBoard(d, loc)?.[idx] ?? null;
}

function selectedDeckSlots(d) {
  return Array.from(state._dlSel || [], (key) => {
    const [loc, index] = key.split(':');
    const idx = Number(index);
    return { loc, idx, card: deckSelectionCard(d, loc, idx) };
  }).filter(({ card }) => !!card);
}

function selectedDeckProxyCopies(d) {
  if (d.virtual) return [];
  return selectedDeckSlots(d)
    .map(({ card }) => card)
    .filter((card) => !isCollectionBasicLand(card) && (!card.proxy || card._playingMissing));
}

function proxySelectedDeckCopies(d) {
  const cards = selectedDeckProxyCopies(d);
  for (const card of cards) releaseDeckCopyAsProxy(card);
  state._dlSel = null;
  if (cards.length) scheduleSave(d);
  refreshDecklistBox(d);
}

function dlSelApply(d, mode) {
  const slots = selectedDeckSlots(d).filter(
    ({ loc }) => mode === 'del' || (loc !== mode && (mode !== 'main' || !isCommandSlot(loc))),
  );
  const companion = deckCompanion(d);
  let commandChanged = false;
  slots.sort((a, b) => b.idx - a.idx);
  for (const { loc, idx, card } of slots) {
    if (mode === 'del') {
      if (card === companion) delete d.companion;
      removePlayingDeckCopy(d, card, { loc, index: idx });
    } else if (!moveDeckCardBetweenBoards(d, card, loc, idx, mode)) continue;
    if (isCommandSlot(loc)) commandChanged = true;
  }
  if (commandChanged) {
    state.inspireCache = {};
    reconcilePartner(d);
  }
  state._dlSel = null;
  scheduleSave(d);
  render();
}

function updateDeckMeter(d) {
  const row = document.getElementById('deckMeterRow');
  if (row && (!row.querySelector('#deckQuickSearch') || state.builderTab !== 'list' || cardPanelEnabled())) {
    row.outerHTML = deckMeterHtml();
    wireMeterRow(d);
  }
  syncDeckFilterControls(d);
  paintDeckSelection();
  refreshLegality(d);
  refreshCapPrice();
}

function refreshLegality(d) {
  refreshCapDeckCount(d);
}

/* Keep overview counts and legality in sync with card edits. */
function refreshCapDeckCount(d) {
  if (state.screen !== 'decklist') return;
  const deck = d?.id === state.activeDeckId ? d : getDeck(state.activeDeckId);
  if (!deck) return;
  if (cardPanelEnabled()) syncDesktopDeckNav(deck);
  const colors = document.getElementById('deckTitleColors');
  if (colors) {
    const identity = deckDisplayColors(deck);
    if (!identity.length) identity.push('C');
    if (colors.dataset.identity !== identity.join('')) {
      colors.dataset.identity = identity.join('');
      colors.innerHTML = pipsHtml(identity, 'sm');
      fitBrandTitle();
    }
  }
  const bracket = document.querySelector('#builderBody .bracket-details');
  if (bracket) refreshBracketButton(bracket, deck);
  wireComboDetails(document.getElementById('builderBody'), deck);
  const format = document.getElementById('deckFormatValue');
  if (format)
    format.textContent = deckFormatSubtitle(deck);
  const value = document.getElementById('deckCardCountValue');
  if (value) value.textContent = deckSummaryCount(deck);
  const side = document.getElementById('quickSide');
  if (side) {
    side.hidden = !sideboardEnabled(deck);
    if (side.hidden && side.querySelector('input').checked)
      document.querySelector('.quick-search-options [value="main"]').checked = true;
  }
  const issues = deckDisplayIssues(deck);
  paintDeckLegality(deck, issues, document.getElementById('builderBody'));
  const hint = document.getElementById('deckCountHint');
  if (hint)
    hint.textContent = deckIsConstructed(deck)
      ? `${deckBoard(deck, 'side').length} in sideboard`
      : 'Including commander';
  const landIcon = document.getElementById('landAdviceIcon');
  if (landIcon) {
    const advice = issues.find(issue => issue.landAdvice);
    landIcon.hidden = !advice;
    landIcon.title = advice?.text || '';
  }
  const bannerWarning = document.getElementById('deckBannerWarning');
  if (bannerWarning) {
    bannerWarning.hidden = !issues.length;
    bannerWarning.classList.toggle('land-advice', onlyLandAdvice(issues));
    bannerWarning.title = deckIssueMessage(issues);
  }
  const warning = document.getElementById('deckActionsWarning');
  const dots = document.getElementById('deckActionsDots');
  if (warning && dots) {
    warning.classList.toggle('land-advice', onlyLandAdvice(issues));
    warning.hidden = !issues.length;
    dots.hidden = !!issues.length;
    const button = warning.closest('button');
    if (issues.length) button.setAttribute('aria-describedby', warning.id);
    else button.removeAttribute('aria-describedby');
  }
  const issue = document.getElementById('deckIssueText');
  if (issue) {
    issue.classList.toggle('land-advice', onlyLandAdvice(issues));
    issue.hidden = !issues.length;
    issue.textContent = issues.length ? deckIssueMessage(issues) : '';
  }
}

function wireMeterRow(d) {
  const row = document.getElementById('deckMeterRow');
  if (row?.querySelector('#deckGroupBtn')) wireDesktopDeckControls(row, d);
  else
    document.getElementById('deckSortBtn')?.addEventListener('click', (event) => {
      openDeckCardSortMenu(event.currentTarget, d);
    });
  if (row?.querySelector('#deckQuickSearch')) wireQuickAddControls(row, d);
}

function syncDeckFilterControls(deck) {
  const button = document.getElementById('dockFilterChev');
  if (!button) return;
  document.getElementById('dockSearchBtn').hidden = !state.dlFilterOn;
  button.classList.toggle('active', !!state.dlFilterOn);
  const locations = state.dlFilterOn && deckHighlightLocations(deck, state.dlFilter?.collection);
  const filtered = deckHighlightActive(deck) && _deckFilterPredicate(deck, state.dlFilter, locations);
  if (!locations && !filtered) {
    delete button.dataset.matches;
    document.querySelectorAll('.deck-workspace .deck-highlight').forEach(tile => tile.classList.remove('deck-highlight'));
    document.querySelectorAll('.deck-workspace .highlight-location').forEach(badge => badge.remove());
    return;
  }
  // One tile can contain multiple printings, and a card can appear under several tags.
  const hits = new Set();
  for (const tile of document.querySelectorAll('.deck-workspace .vg-card[data-select-cards]')) {
    let highlight = false;
    let label = '';
    for (const key of tile.dataset.selectCards.split(' ')) {
      const [loc, idx] = key.split(':');
      const card = deckSelectionCard(deck, loc, Number(idx));
      if (!card || (filtered && !filtered(card))) continue;
      if (locations) {
        const places = locations.get(playingNameKey(card.name));
        if (!places) continue;
        label = [...places].join(' · ');
      }
      highlight = true;
      hits.add(key);
    }
    tile.classList.toggle('deck-highlight', !!filtered && highlight);
    const current = tile.querySelector('.highlight-location');
    if (!label) current?.remove();
    else if (current?.textContent !== label) {
      const badge = current || document.createElement('span');
      badge.className = 'highlight-location';
      badge.textContent = badge.title = label;
      if (!current) (tile.querySelector('.vr-n') || tile).append(badge);
    }
  }
  if (filtered) button.dataset.matches = hits.size;
  else delete button.dataset.matches;
}

function wireDeckFilterControls(root, d) {
  root.querySelector('#dockSearchBtn').addEventListener('click', () => {
    closeNameSuggest();
    state.dlSearchOpen = false;
    state.dlFilter = { ci: [] };
    state.dlFilterOn = false;
    if (state.dlPanel === 'dsearch') toggleDlPanel(d, 'dsearch');
    refreshDecklistBox(d);
    document.getElementById('dockFilterChev')?.focus();
  });
  root.querySelector('#dockFilterChev').addEventListener('click', () => {
    document.activeElement?.blur?.();
    closeNameSuggest();
    expandDesktopDeckList();
    state.dlSearchOpen = true;
    toggleDlPanel(d, 'dsearch');
    document
      .getElementById('dockFilterChev')
      ?.setAttribute('aria-expanded', String(state.dlPanel === 'dsearch'));
  });
}
