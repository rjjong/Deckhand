// Artwork from the API may be under the front face of a double-faced card.
function sharedArtwork(card) {
  const uris = [card.image_uris, card.card_faces?.[0]?.image_uris].flatMap((image) =>
    image ? [image.normal, image.large, image.small, image.png] : [],
  );
  return [...new Set(uris.filter(Boolean))];
}

function sharedCardNames(card) {
  return [card.name, ...(card.card_faces || []).map((face) => face.name)].map(norm);
}

// Scryfall's collection endpoint accepts face names for split and double-faced cards.
function sharedLookupName(name) {
  return name.split(/\s*\/\/\s*/, 1)[0].trim();
}

async function resolveSharedCards(names, resolved) {
  const pending = names.filter((name) => !sharedArtwork(resolved.get(norm(name)) || {}).length);
  if (!pending.length) return;
  let timeout;
  let waiting = true;
  const fetchCards = async () => {
    const settled = await Promise.allSettled(
      chunkArr(pending, 70).map(async (chunk) => {
        const result = await sfPost(
          SF_BASE + '/cards/collection',
          { identifiers: chunk.map((name) => ({ name: sharedLookupName(name) })) },
          7000,
        );
        if (!result.ok) return [];
        const { data = [] } = await result.json();
        if (!waiting) return [];
        for (const card of data) resolved.set(norm(card.name), card);
        for (const card of data)
          for (const key of sharedCardNames(card)) {
            if (!resolved.has(key)) resolved.set(key, card);
          }
        return chunk;
      }),
    );
    if (!waiting) return;
    const misses = settled
      .flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
      .filter((name) => !sharedArtwork(resolved.get(norm(name)) || {}).length);
    // The exact-name endpoint can find cards that the collection batch skips.
    // Keep the fallback small when an entire set or batch is unavailable.
    if (misses.length <= 8)
      await runLimited(
        misses,
        async (name) => {
          if (!waiting) return;
          try {
            const result = await sfFetch(
              SF_BASE + '/cards/named?exact=' + encodeURIComponent(sharedLookupName(name)),
              0,
              false,
              true,
            );
            if (!result.ok) return;
            const card = await result.json();
            const key = norm(name);
            if (waiting && sharedCardNames(card).includes(key)) resolved.set(key, card);
          } catch (error) {}
        },
        2,
      );
  };
  try {
    await Promise.race([
      fetchCards(),
      new Promise((resolve) => {
        timeout = setTimeout(resolve, 16000);
      }),
    ]);
  } finally {
    waiting = false;
    clearTimeout(timeout);
  }
  for (const name of pending) {
    const key = norm(name);
    if (sharedArtwork(resolved.get(key) || {}).length) continue;
    const local = bulkToCardish(_bulkIdx?.byName?.get(name.toLowerCase()));
    if (local) resolved.set(key, local);
  }
}

function sharedCardSnapshot(payload, resolved) {
  const find = (name) =>
    typeof name === 'string' && name.trim() ? { ...(resolved.get(norm(name)) || { name }) } : null;
  return {
    name: normalizeDeckName(typeof payload.n === 'string' ? payload.n : '', 'Shared deck'),
    // Use constructed boards for a list without a leader. It has no format
    // verdict or size target until the person importing it chooses a format.
    ...(payload.f === '' ? { format:CONSTRUCTED_FMTS[0], unformatted:true } : {
      format:typeof payload.f === 'string' && Object.hasOwn(FMT_SPEC, payload.f) ? payload.f : 'commander',
    }),
    admiral: find(payload.a),
    partner: find(payload.a2),
    companion: find(payload.cp)?.name || null,
    cards: payload.c.map(find),
    changelog: sharedDeckChanges(payload.journal).map(entry => {
      const name = entry.type === 'bulk' ? entry.name.split(' × ').at(-1).split(' · ')[0]
        .replace(/ (to|from) (Sideboard|Maybeboard|Commander|Companion)$/, '') : entry.name;
      const card = resolved.get(norm(name));
      // Removed cards no longer have a slot in the shared list. Use the
      // validated printing in the journal to keep its original artwork.
      const id = entry.printing;
      if (id && id !== card?.id) {
        const path = `front/${id[0]}/${id[1]}/${id}.jpg`;
        const normal = 'https://cards.scryfall.io/normal/' + path;
        return { ...entry, card: { id, name, image_uris: { normal, small: 'https://cards.scryfall.io/small/' + path } } };
      }
      return card ? { ...entry, card } : entry;
    }),
    maybeboard: (payload.m || []).map(find),
    sideboard: payload.s?.map(find),
    houseRules: normalizeDeckHouseRules(payload.houseRules),
    author: typeof payload.by === 'string' ? payload.by : '',
    description: typeof payload.ds === 'string' ? payload.ds : '',
    cover: typeof payload.cover === 'string' ? payload.cover : null,
    bracket: Number.isInteger(payload.bracket) && payload.bracket >= 1 && payload.bracket <= 5
      ? payload.bracket : undefined,
    primer: typeof payload.p === 'string' ? payload.p : '',
  };
}

function sharedDeckGroupsHtml(deck, query, mode, sort, renderCard, descending = false, filter = null) {
  const matches = (card) => norm(card.name).includes(query) && (!filter || filter(card));
  const grouped = sort.startsWith('type-');
  const categories = grouped ? catsFor(deck) : ['All Cards'];
  const groups = new Map(categories.map((category) => [category, []]));
  for (const card of deck.cards) {
    if (matches(card)) groups.get(grouped ? categoryOf(card, deck) : 'All Cards').push(card);
  }
  const companion = deckCompanion(deck);
  for (const loc of ['side', 'maybe']) {
    const cards = deckBoard(deck, loc);
    const companionIndex = cards.indexOf(companion);
    groups.set(
      deckBoardName(loc),
      cards.filter((card, index) => index !== companionIndex && matches(card)),
    );
  }
  const html = Array.from(groups, ([label, cards]) => {
    if (!cards.length) return '';
    const copies = new Map();
    for (const card of cards) {
      const key = norm(card.name);
      if (!copies.has(key)) copies.set(key, { card, qty: 0 });
      copies.get(key).qty++;
    }
    const entries = [...copies.values()];
    const order = sortIdxs(
      entries.map((_, index) => index),
      entries.map(({ card }) => card),
      sort, descending,
    );
    if (descending && !sort.includes('price')) order.reverse();
    const tiles = order.map((index) => {
      const { card, qty } = entries[index];
      return renderCard(card, qty, mode);
    });
    return `<details class="cat-group shared-deck-group" open>
      <summary class="cat-head"><span class="t deck-board-title">${label === 'Sideboard' || label === 'Maybeboard' ? `<span class="ib" aria-hidden="true">${label === 'Sideboard' ? ICONS.sideboard : ICONS.maybe}</span>` : ''}${label}</span><span class="cat-price">${groupPriceLabel(cards)}</span><span class="n">${cards.length}</span><span class="car" aria-hidden="true">▾</span></summary>
      <div class="cat-body"><div class="shared-deck-grid visual-grid${mode === 'text' ? ' vg-text' : mode === 'stack' ? ' vg-stack' : ''}">${tiles.join('')}</div></div>
    </details>`;
  }).join('');
  return (
    html ||
    `<p class="empty-note">${query ? 'No cards match your search.' : 'This deck has no cards.'}</p>`
  );
}

function openSharedCollectionDialog(view, deck, incomplete) {
  const trigger = view.querySelector('#sharedDeckActions');
  const dialog = document.createElement('div');
  dialog.id = 'sharedCollectionDialog';
  dialog.className = 'deckpick-scrim card-transfer-backdrop';
  dialog.innerHTML = cardTransferDialogHtml(
    'Add to collection',
    deck.name,
    `<p class="shared-collection-detail">Save a copy in your Decks. Proxies go to Wants. To use owned copies and add any missing cards to Playing, uncheck Use proxies.</p>
    ${deck.unformatted ? `<label class="transfer-label" for="sharedImportFormat">Format</label>
      <select class="col-filter-input" id="sharedImportFormat" data-nsel="native">
        <option value="" selected disabled>Choose a format</option>
        ${FMT_ORDER.map(key => `<option value="${key}">${escapeHtml(fmtLabelOf(key))}</option>`).join('')}
      </select>` : ''}
    ${playingProxyOptionHtml('sharedCollectionProxy', true, 'Use proxies')}
    ${incomplete ? '<p class="shared-collection-detail">Some card details are unavailable. You can add them as proxies.</p>' : ''}
    <p id="sharedCollectionStatus" role="status" hidden></p>`,
    '<button type="button" class="ghost-btn dialog-secondary" id="sharedCollectionCancel">Cancel</button><button type="button" class="primary-btn" id="sharedCollectionAdd">Add to collection</button>',
  );
  view.inert = true;
  brSheetOpen(dialog, 'shared-collection', () => {
    view.inert = false;
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  });
  const proxy = dialog.querySelector('#sharedCollectionProxy');
  const add = dialog.querySelector('#sharedCollectionAdd');
  const status = dialog.querySelector('#sharedCollectionStatus');
  let copy = null;
  let saving = false;
  state.overlayStack.at(-1).beforeClose = () => !saving;
  const format = dialog.querySelector('#sharedImportFormat');
  const updateAdd = () => {
    add.disabled = (incomplete && !proxy.checked) || format?.value === '';
  };
  proxy.addEventListener('change', updateAdd);
  format?.addEventListener('change', updateAdd);
  updateAdd();
  dialog.querySelector('#sharedCollectionCancel').addEventListener('click', closeTopOverlay);
  wireCardTransferDialog(dialog);
  add.addEventListener('click', async () => {
    if (saving || !accountWorkspaceCurrent()) return;
    saving = true;
    add.disabled = true;
    proxy.disabled = true;
    if (format) format.disabled = true;
    status.hidden = false;
    status.textContent = 'Saving deck…';
    try {
      if (!copy) {
        const makeCopy = (card) =>
          playingDeckCopy(card, proxy.checked && !isCollectionBasicLand(card));
        copy = {
          ...deck,
          format: format?.value || deck.format,
          id: uid(),
          admiral: deck.admiral ? makeCopy(deck.admiral) : null,
          partner: deck.partner ? makeCopy(deck.partner) : null,
          cards: deck.cards.map(makeCopy),
          maybeboard: deck.maybeboard.map(makeCopy),
          sideboard: deckBoard(deck, 'side').map(makeCopy),
          tags: {},
          folderId: null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        delete copy.unformatted;
        copy.creation = deckCreationSnapshot(copy);
      }
      // Make the deck durable before writing inventory for it. Reconciliation
      // would mark missing owned cards as proxies before the inventory is filed.
      if (!state.decksIndex.includes(copy)) {
        if (!(await persistDeck(copy, { reconcile: false }))) throw new Error('storage');
        state.decksIndex.unshift(copy);
      }
      ensurePlayingOwnership(copy, playingDeckCards(copy));
      if (!proxy.checked && !(await persistDeck(copy))) throw new Error('storage');
      saving = false;
      if (dialog.isConnected) closeTopOverlay();
      toast(
        proxy.checked
          ? 'Deck saved. Proxies added to Wants.'
          : 'Deck saved. Cards added to Playing.',
      );
    } catch (error) {
      console.error('Could not save shared deck', error);
      saving = false;
      add.disabled = false;
      status.textContent = 'Could not save the deck. Try again.';
    }
  });
}

// The viewer checks the format independently of the owner's deck settings.
// Keep land recommendations and incomplete catalog checks out of the warning.
function sharedDeckLegality(deck) {
  const constructed = deckIsConstructed(deck);
  const missing = new Set(playingDeckCards(deck).filter(c => !c.type_line).map(c => c.name));
  // The list shares names, not printings. A name lookup may return an
  // MTGO printing (e.g. Dance of the Dead) of a legal paper card. Ignore
  // that printing flag only for this check, with positive format evidence.
  const format = deckFormat(deck);
  const byName = card => card?.digital && ['legal', 'restricted'].includes(card.legalities?.[format])
    ? { ...card, digital: false } : card;
  const standard = {
    ...deck, houseRules: {},
    admiral: byName(deck.admiral), partner: byName(deck.partner),
    cards: deck.cards.map(byName),
    sideboard: deckBoard(deck, 'side').map(byName),
    maybeboard: deckBoard(deck, 'maybe').map(byName),
  };
  const issues = checkDeckLegality(standard).filter(issue =>
    issue.level === 'error' && !issue.affected?.some(name => missing.has(name))
  );
  const rules = deck.houseRules || {};
  const labels = [];
  const message = issue => deckIssueMessage([issue]);
  const violations = new Set(issues.map(message)), allowed = new Set();
  for (const [key,label] of [
    ['allowBannedDeckCards','banned cards'],
    ['allowIllegalDeckCards','cards outside the format'],
    ['allowCommanderHybridColors','matching hybrid mana'],
  ]) {
    if (!rules[key] || !violations.size) continue;
    const relaxed = { ...standard, houseRules: { [key]: true } };
    const remaining = new Set(checkDeckLegality(relaxed).filter(i => i.level === 'error').map(message));
    const waived = [...violations].filter(issue => !remaining.has(issue));
    if (waived.length) labels.push(label);
    for (const issue of waived) {
      violations.delete(issue);
      allowed.add(issue);
    }
  }
  if (!constructed) {
    const companion = deckCompanion(deck);
    const side = deckBoard(deck,'side').filter(c => c !== companion);
    if (side.length) {
      if (rules.enableCommanderSideboards) labels.push('a Commander sideboard');
      const list = rules.enableCommanderSideboards ? allowed : violations;
      list.add('Commander does not allow a sideboard · ' + side.map(c => c.name).join(', '));
    }
  }
  if (!violations.size && !allowed.size) return null;
  return {
    detail:[...violations].join('\n'),
    exception:allowed.size ? 'House rules allow ' + labels.join(', ') + '.' : '',
    waived:[...allowed].join('\n')
  };
}

function showSharedLegality(panel, deck) {
  const report = sharedDeckLegality(deck);
  if (!report) return;
  const warning = document.createElement('button');
  warning.type = 'button';
  warning.className = 'deck-banner-warning';
  warning.innerHTML = ICONS.warn;
  warning.title = 'View format violations';
  warning.setAttribute('aria-label', warning.title);
  warning.setAttribute('aria-haspopup', 'dialog');
  panel.querySelector('.deck-banner-facts').append(warning);
  warning.onclick = () => {
    const view = panel.closest('#sharedDeck');
    const dialog = document.createElement('div');
    dialog.id = 'sharedViolations';
    dialog.className = 'deckpick-scrim card-transfer-backdrop';
    const list = text => '<ul>' + text.split('\n').map(issue =>
      '<li>' + escapeHtml(issue) + '</li>').join('') + '</ul>';
    const details = report.detail ? list(report.detail) : '';
    const exceptions = report.waived
      ? '<strong>Allowed by the owner’s house rules</strong><span>' +
        escapeHtml(report.exception) + '</span>' + list(report.waived) : '';
    dialog.innerHTML = cardTransferDialogHtml('Format violations', deck.name, details + exceptions,
      '<button type="button" class="primary-btn">Done</button>');
    view.inert = true;
    brSheetOpen(dialog, 'shared-violations', () => {
      view.inert = false;
      if (warning.isConnected) warning.focus({ preventScroll: true });
    });
    dialog.querySelector('.primary-btn').onclick = closeTopOverlay;
    wireCardTransferDialog(dialog);
  };
}

function openSharedDeck(payload, trigger = null, target = null, publication = null, shareCode = null) {
  const peerPublic = publication?.id?.startsWith('stef-');
  const sourceId = publication?.id || (payload.creator && storedDeckCode.test(shareCode) ? shareCode : null)
    || (target?.deck?.startsWith('public:') ? target.deck.slice(7) : null);
  const creatorHandle = target?.handle;
  const originDeck = target?.deck;
  if (target?.requestId && !payload.federatedComments) target = null;
  if (publication && groupAccount() && !target) target = {deck:'public:' + publication.id};
  const source = trigger?.closest('.inspiration-detail, .shared-with-me, .inspiration-page');
  if (source) source.inert = true;
  const el = document.createElement('div');
  el.className = 'overlay';
  el.id = 'sharedDeck';
  const resolved = new Map();
  const exportDeck = sharedCardSnapshot(payload, resolved);
  let deck = exportDeck;
  const names = [
    ...new Map(playingDeckCards(deck).map((card) => [norm(card.name), card.name])).values(),
  ];
  let watcher;
  let stopLayout;
  let mode = dlView();
  let sort = SORT_MODES[0].key;
  let direction = 'asc';
  let exportingProxies = false;
  let loading = true;
  const app = document.getElementById('root');
  const wasInert = app.inert;
  const close = () => {
    el._releaseSearch?.();
    watcher?.destroy();
    stopLayout?.();
    const menu = document.querySelector('#tileMenuPop[data-shared-deck-sort]');
    menu?.remove();
    if (activeFabMenu?.anchor === selectionButton)
      closeFabMenu({ immediate: true });
    el.remove();
    app.inert = wasInert;
    if (source) {
      source.inert = false;
      trigger.focus({ preventScroll: true });
      return;
    }
    const url = new URL(location.href);
    url.searchParams.delete('deck');
    history.replaceState(history.state, '', url);
  };
  const subtitle = [deck.unformatted ? 'Format unspecified' : deckFormatSubtitle(deck),deck.author].filter(Boolean).join(' · ');
  el.innerHTML = /* HTML */ `<div class="overlay-inner deck-workspace">
    ${overlayCapHtml(deck.name,
      `<button type="button" class="header-filter" id="sharedDeckActions" aria-label="Shared deck actions" aria-haspopup="dialog">${ICONS.dots}</button>`,
      subtitle, {
        inlineSubtitle: true,
        leading: '<button type="button" class="header-filter" id="sharedDeckBack" aria-label="Close shared deck"></button>',
      })}
    <div class="deck-controls">
      <div class="builder-tabs" role="tablist" aria-label="Deck pages" style="--tab-count:${target?3:2}">
        <button class="b-tab active" role="tab" aria-selected="true" aria-controls="sharedList" aria-label="Decklist" title="Decklist">${ICONS.decks}</button>
        <button class="b-tab" role="tab" aria-selected="false" tabindex="-1" aria-controls="sharedStats" aria-label="Stats" title="Stats">${ICONS.chart}</button>
        ${target?`<button class="b-tab" role="tab" aria-selected="false" tabindex="-1" aria-controls="sharedComments" aria-label="Comments" title="Comments">${ICONS.comments}</button>`:''}
      </div>
    </div>
    <main class="tab-viewport">
      <div class="shared-deck-status" role="status"></div>
      <div id="sharedList">
        <div class="deck-inline-search">
          ${deckListToggleHtml(true)}
          <div class="app-search-field deck-search-field">
            <span class="deck-search-icon" aria-hidden="true">${ICONS.search}</span>
            <input
              type="search"
              enterkeyhint="search"
              aria-label="Search shared deck"
              aria-keyshortcuts="Control+F Meta+F"
              placeholder="Search this deck…"
            />
            <button type="button" class="deck-sort" id="sharedDeckSort" aria-label="Sort shared deck">
              ${SORT_ICON}
            </button>
          </div>
        </div>
        <button type="button" class="ghost-btn" id="sharedClearFilter" hidden>Clear stats filter</button>
        <div id="sharedDeckCards"></div>
        <div id="sharedLayout" class="shared-layout">
          <section id="sharedCommandZone" class="cat-group deck-command-zone" hidden></section>
          <div id="sharedDeckGroups"></div>
        </div>
      </div>
      <div id="sharedStats" hidden></div>
      ${target?'<section class="pg-comments" id="sharedComments" hidden></section>':''}
    </main>
    <button type="button" class="deck-fab" id="sharedSelection" hidden></button>
    ${overlayNavHtml()}
  </div>`;
  document.body.appendChild(el);
  const main = el.querySelector('main');
  const tabs = el.querySelector('.builder-tabs');
  const buttons = [...tabs.querySelectorAll('[role=tab]')];
  const panels = buttons.map(button => el.querySelector('#' + button.getAttribute('aria-controls')));
  const stats = panels[1];
  const selectionButton = el.querySelector('#sharedSelection');
  const selected = new Map();
  const scroll = [0, 0, 0];
  let pageIndex = target?.comment ? 2 : 0;
  let wide = false;
  const showPage = (index, focus = false) => {
    if (!buttons[index]) return;
    if (wide) index = 0;
    scroll[pageIndex] = main.scrollTop;
    pageIndex = index;
    tabs.style.setProperty('--deck-tab-index', index);
    buttons.forEach((button, i) => {
      button.classList.toggle('active', index === i);
      button.tabIndex = index === i ? 0 : -1;
      button.setAttribute('aria-selected', String(index === i));
      panels[i].hidden = !wide && i !== index;
      if (wide) panels[i].removeAttribute('role');
      else panels[i].setAttribute('role', 'tabpanel');
    });
    selectionButton.hidden = !selected.size || index !== 0;
    if(target && (wide || index===2))wireGroupComments(panels[2],target);
    if (focus) buttons[index].focus({preventScroll:true});
    main.scrollTop = scroll[index];
  };
  buttons.forEach((button, i) => {
    button.onclick = () => showPage(i);
    button.onkeydown = event => {
      const index = { ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:buttons.length-1 }[event.key];
      if (index == null) return;
      event.preventDefault();
      showPage(index, true);
    };
  });
  wireTabSwipe(main, direction => {
    if (!wide) showPage(pageIndex + direction);
  });
  pushOverlay('shared-deck', close, !source);
  try {
    if (typeof CloseWatcher !== 'undefined') {
      watcher = new CloseWatcher();
      watcher.onclose = () => {
        if (state.overlayStack.at(-1)?.id === 'shared-deck') closeTopOverlay();
      };
    }
  } catch (error) {}
  wireOverlayNav(el);
  el.querySelector('#sharedDeckBack').addEventListener('click', closeTopOverlay);

  const cardsPanel = el.querySelector('#sharedDeckCards');
  const commandZone = el.querySelector('#sharedCommandZone');
  const groups = el.querySelector('#sharedDeckGroups');
  const search = el.querySelector('input[type="search"]');
  const toolbar = el.querySelector('.deck-inline-search');
  const toggle = el.querySelector('#sharedListToggle');
  const layout = el.querySelector('#sharedLayout');
  const expandList = () => {
    toggle.ariaExpanded = 'true';
    layout.hidden = false;
  };
  toggle.onclick = () => {
    if (layout.hidden) {
      expandList();
      renderGroups();
    } else {
      layout.hidden = true;
      toggle.ariaExpanded = 'false';
    }
  };
  const saveOptions = el.querySelector('#sharedDeckActions');
  const status = el.querySelector('.shared-deck-status');
  let statsFilter = null;
  const clearFilter = el.querySelector('#sharedClearFilter');
  const applyStats = filter => {
    statsFilter = _deckFilterPredicate(deck, filter);
    clearFilter.hidden = !statsFilter;
    search.value = '';
    showPage(0);
    expandList();
    renderGroups();
    main.scrollTop = 0;
  };
  clearFilter.onclick = () => applyStats(null);
  const targets = new Map();
  function paintSelection() {
    paintCardPickButton(selectionButton, selected.size);
    if (pageIndex !== 0) selectionButton.hidden = true;
    for (const tile of layout.querySelectorAll('[data-shared-card]')) {
      const entry = targets.get(tile.dataset.sharedCard);
      const picked = !!entry && selected.has(norm(entry.card.name));
      tile.setAttribute('aria-pressed', String(picked));
      tile.closest('.vg-card').classList.toggle('dl-msel', picked);
    }
  }
  function wireSharedCards(container) {
    for (const tile of container.querySelectorAll('[data-shared-card]')) {
      const { card } = targets.get(tile.dataset.sharedCard);
      const key = norm(card.name);
      wireSelectableTile(tile, () => selected.size > 0, () => {
        if (selected.has(key)) selected.delete(key);
        else selected.set(key, card);
        paintSelection();
      }, () => openSharedCard(tile));
    }
  }
  selectionButton.onclick = () => openCardPickMenu(selectionButton, [...selected.values()], () => {
    selected.clear();
    paintSelection();
  }, null, { binderLabel: 'Add to binder…', wantLabel: 'Add to want list' });
  let tileId = 0;
  const renderCard = (card, qty = 1, mode = 'grid') => {
    const sources = sharedArtwork(card);
    const count = qty > 1 ? `<span class="vg-qty">×${qty}</span>` : '';
    const key = String(tileId++);
    if (sources.length) targets.set(key, { card, sources });
    if (mode === 'text') {
      const preview = card.image_uris?.large || card.card_faces?.[0]?.image_uris?.large || sources[0];
      return `<div class="vg-card vg-row"><button type="button" class="vg-hit"
        ${sources.length ? `data-shared-card="${key}" data-himg="${escapeHtml(preview).replaceAll('"', '&quot;')}"` : 'disabled'}>
        <span class="vr-q">${qty}</span><span class="vr-n">${escapeHtml(card.name)}</span>
        <span class="vr-cost">${costPipsHtml(card)}</span>
      </button></div>`;
    }
    const classes = 'shared-deck-card vg-card';
    if (!sources.length) {
      const skeleton = escapeHtml(cardSkeletonUri(card)).replaceAll('"', '&quot;');
      return `<div class="${classes} shared-deck-placeholder" style="background-image:${skeleton}"><span class="sr-only">${escapeHtml(card.name)}</span>${count}</div>`;
    }
    const src = escapeHtml(sources[0]).replaceAll('"', '&quot;');
    const alt = escapeHtml(card.name).replaceAll('"', '&quot;');
    return `<button type="button" class="${classes}" data-shared-card="${key}"><img loading="lazy" src="${src}" alt="${alt}">${count}</button>`;
  };
  const renderGroups = () => {
    if (loading) return;
    stopLayout?.();
    for (const button of groups.querySelectorAll('[data-shared-card]'))
      targets.delete(button.dataset.sharedCard);
    groups.innerHTML = sharedDeckGroupsHtml(
      deck,
      norm(search.value),
      mode,
      sort,
      renderCard,
      direction === 'desc',
      statsFilter,
    );
    wireSharedCards(groups);
    paintSelection();
    if (mode === 'stack' || mode === 'text') {
      const stopColumns = wireDeckCategoryColumns(groups);
      const stopStacks = wireCardStacks(groups, el.querySelector('main'));
      stopLayout = () => {
        stopStacks?.();
        stopColumns();
      };
    } else stopLayout = null;
  };
  const changeMode = value => {
    mode = value;
    for (const button of order.querySelectorAll('[data-dlview]'))
      button.ariaPressed = String(button.dataset.dlview === mode);
    expandList();
    renderGroups();
  };
  const like = !peerPublic && !target?.requestId && (target || publication) ? deckLikeButton(
    publication ? {publicId:publication.id} : {handle:target.handle,deck:target.deck},
    publication?.likes, count => {
      if (publication) {
        publication.likes = count;
        const badge = trigger?.querySelector('.pg-like-total span');
        if (badge) badge.textContent = String(count);
      }
    }) : null;
  const renderSummary = () => {
    el.querySelector('.ov-title').innerHTML = `<span class="app-title-text deck-shared-name">${escapeHtml(deck.name)}</span>${deckTitleColorsHtml(deck, true, loading)}`;
    el.querySelector('.deck-title-subtitle').innerHTML = `<span class="deck-shared-format">${escapeHtml(subtitle)}</span>${deckTitleCountHtml(deck, true)}`;
    cardsPanel.classList.toggle('deck-overview-banner', wide);
    cardsPanel.innerHTML = wide
      ? deckBannerHtml(deck, { readOnly: true, loading })
      : mobileDeckOverviewHtml(deck, mode, true);
    if (!loading && !deck.unformatted) showSharedLegality(cardsPanel,deck);
    if (like) cardsPanel.querySelector('.deck-description-row').append(like);
    if (storedDeckCode.test(shareCode))
      cardsPanel.querySelector('.deck-banner-footer, .deck-banner-facts').insertAdjacentHTML('beforeend', peerShareLink(shareCode));
    const image = cardsPanel.querySelector('.deck-banner-image');
    image.onerror = () => { image.hidden = true; };
    refreshDeckBannerArt(deck, image);
    wireBracketDetails(cardsPanel, deck, true);
    if (!wide) wireDeckDisplayPicker(cardsPanel.querySelector('.deck-view-picker'), changeMode);
  };
  const renderDeck = () => {
    renderSummary();
    // Name-only snapshots have no types or artwork. Wait for the lookup
    // before laying out categories, stacks and the command zone.
    if (loading) return;
    targets.clear();
    // Clear old tile IDs before replacing both sets of tiles.
    groups.replaceChildren();
    tileId = 0;
    const leaders = deckCommandZoneHtml(deck, {
      readOnly: true,
      renderCard: (card) => renderCard(card),
    });
    commandZone.innerHTML = leaders;
    wireSharedCards(commandZone);
    wireBracketDetails(commandZone, deck, true);
    commandZone.hidden = !leaders;
    renderGroups();
    renderDeckStatsSection(stats, deck, applyStats);
    enhanceSelects(stats);
  };

  const load = async () => {
    loading = true;
    status.innerHTML = '<span class="spinner" aria-hidden="true"></span>Loading card images…';
    try {
      await resolveSharedCards(names, resolved);
    } catch (error) {
      console.error('Shared deck lookup failed', error);
    }
    if (!el.isConnected) return;
    loading = false;
    deck = sharedCardSnapshot(payload, resolved);
    renderDeck();
    const missing = names.filter(
      (name) => !sharedArtwork(resolved.get(norm(name)) || {}).length,
    ).length;
    status.textContent = missing
      ? `Couldn’t load details for ${missing} ${missing === 1 ? 'card' : 'cards'}. Their names are still listed.`
      : '';
    if (missing) {
      status.insertAdjacentHTML(
        'beforeend',
        '<button type="button" class="ghost-btn">Retry</button>',
      );
      status.querySelector('button').addEventListener('click', load);
    }
  };
  search.addEventListener('input', () => {
    expandList();
    statsFilter = null;
    clearFilter.hidden = true;
    renderGroups();
  });
  const order = document.createElement('div');
  order.className = 'page-order';
  el.querySelector('.app-titlebar').append(order);
  const refreshOrder = () => {
    const grouped = sort.startsWith('type-');
    const key = sort.includes('price') ? 'price' : sort.includes('cmc') ? 'cmc' : 'name';
    order.innerHTML =
      headerOrderHtml(
        'sharedOrder',
        SORT_ICON,
        desktopDeckSorts[key],
        direction === 'asc' ? 'Asc' : 'Desc',
        'Sort shared deck',
      ) +
      headerOrderHtml(
        'sharedGroup',
        headerGroupIcon,
        'Group',
        grouped ? 'Type' : 'None',
        'Group shared deck',
      );
    const apply = (type, field, dir) => {
      sort = (type ? 'type-' : '') + (field === 'cmc' ? 'cmc-name' : field);
      direction = dir;
      refreshOrder();
      renderGroups();
    };
    const [sortControl, groupControl] = order.children;
    order.insertAdjacentHTML('afterbegin', cardSizeSliderHtml());
    order.insertAdjacentHTML('beforeend', deckViewSegmentsHtml(mode));
    for (const button of order.querySelectorAll('[data-dlview]'))
      button.onclick = () => changeMode(button.dataset.dlview);
    sortControl.onclick = () => {
      openCardSortMenu(
        sortControl,
        [
          ['name', 'asc', 'Name A → Z'],
          ['name', 'desc', 'Name Z → A'],
          ['cmc', 'asc', 'Mana value: low → high'],
          ['cmc', 'desc', 'Mana value: high → low'],
          ['price', 'asc', 'Price · Ascending'],
          ['price', 'desc', 'Price · Descending'],
        ],
        key,
        direction,
        (field, dir) => apply(grouped, field, dir),
      );
      document.getElementById('tileMenuPop').dataset.sharedDeckSort = '';
    };
    groupControl.onclick = () => {
      openCardSortMenu(
        groupControl,
        [
          ['type', 'asc', 'Type'],
          ['none', 'asc', 'No grouping'],
        ],
        grouped ? 'type' : 'none',
        'asc',
        (value) => apply(value === 'type', key, direction),
      );
      document.getElementById('tileMenuPop').dataset.sharedDeckSort = '';
    };
  };
  refreshOrder();
  const sortButton = el.querySelector('#sharedDeckSort');
  sortButton.addEventListener('click', () => {
    openCardSortMenu(
      sortButton,
      SORT_MODES.filter(({ key }) => key !== 'tags' && key !== 'userTags').map(({ key, label }) => [key, 'asc', label]),
      sort,
      'asc',
      (key) => {
        sort = key;
        direction = key === 'price-desc' ? 'desc' : 'asc';
        refreshOrder();
        sortButton.classList.toggle('active', key !== SORT_MODES[0].key);
        renderGroups();
      },
    );
    const menu = document.getElementById('tileMenuPop');
    menu.dataset.sharedDeckSort = '';
  });
  saveOptions.addEventListener('click', () => {
    const actions = [];
    if (deck.cards.length) actions.push({
      label: mIco('playTest') + 'Play test',
      fn: () => openPlaytest(deck, saveOptions),
    });
    if (sourceId || creatorHandle) actions.push({
      label: groupIcon + 'View profile',
      fn: () => openPlaygroup(false, '', false, null, {
        sourceId, handle:creatorHandle,
        open(next, thread, published) {
          // Leave only one shared-deck viewer in the document.
          closeOverlayThen(() => {
            if (!el.isConnected || (published && published.id === sourceId) ||
              (thread && thread.handle === creatorHandle && thread.deck === originDeck)) return;
            closeOverlayThen(() => openSharedDeck(next, trigger, thread, published));
          });
        },
      }),
    });
    if (names.length) actions.push({
      label: mIco('imp') + 'Import deck',
      fn: () => {
        if (loading) return toast('Still loading the deck. Try again in a moment.');
        const incomplete = playingDeckCards(exportDeck).some(
          (card) => !isCollectionBasicLand(card) && !resolved.has(norm(card.name)),
        );
        openSharedCollectionDialog(el, deck, incomplete);
      },
    });
    actions.push({
      label: mIco('copy') + 'Copy deck list',
      fn: async () => {
        try {
          await navigator.clipboard.writeText(buildExport(exportDeck, 'plain'));
          toast('Deck list copied.');
        } catch {
          toast('Couldn’t copy the deck list. Choose Save a copy to download it.');
        }
      },
    }, {
      label: mIco('save') + 'Save a copy',
      fn: () => downloadDeckExport(exportDeck),
      separator: true,
    });
    if (!loading && names.length) actions.push({
      label: mIco('proxy') + 'Proxy deck',
      fn: async () => {
        if (exportingProxies) return;
        exportingProxies = true;
        toast('Preparing proxy PDF…');
        try {
          const companion = deckCompanion(deck);
          const side = deckBoard(deck, 'side');
          const extra =
            companion && !side.includes(companion) ? side.concat(companion) : side;
          const cards = deckLeaders(deck).concat(deck.cards, extra);
          if (!cards.length) {
            toast('There are no cards to print.');
            return;
          }
          const missing = await downloadProxyPdf(deck.name, cards, sharedArtwork);
          if (missing)
            toast(
              `Artwork unavailable for ${missing} ${missing === 1 ? 'copy' : 'copies'}. The PDF includes named placeholders.`,
            );
        } catch (error) {
          console.error('Proxy PDF export failed', error);
          toast('Couldn’t create the proxy PDF. Please try again.');
        } finally {
          exportingProxies = false;
        }
      },
    });
    openTileMenu(saveOptions, actions);
    const menu = document.getElementById('tileMenuPop');
    menu.dataset.sharedDeckSort = '';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', 'Shared deck actions');
  });
  el.addEventListener(
    'error',
    (event) => {
      const image = event.target;
      if (!(image instanceof HTMLImageElement)) return;
      const tile = image.closest('[data-shared-card]');
      const entry = targets.get(tile?.dataset.sharedCard);
      if (!entry) return;
      const next = Number(image.dataset.artIndex || 0) + 1;
      image.dataset.artIndex = String(next);
      if (entry.sources[next]) {
        image.classList.remove('art-missing', 'art-pending');
        delete image.dataset.artsrc;
        image.src = entry.sources[next];
      } else {
        image.style.setProperty('--sk', cardSkeletonUri(entry.card));
        image.classList.add('art-missing');
      }
    },
    true,
  );
  function openSharedCard(tile) {
    const entry = targets.get(tile?.dataset.sharedCard);
    const image = tile?.querySelector('img');
    if (!entry) return;
    const source = tile.dataset.himg || image?.currentSrc || image?.src || entry.sources[0];
    const makeCard = ({ card, sources }, src) => ({
      ...card,
      image_uris: { ...card.image_uris, normal: src || sources[0] },
    });
    const entries = [...targets.values()];
    const pool = entries.map((candidate) =>
      makeCard(candidate, candidate === entry ? source : null),
    );
    const poolIdx = entries.indexOf(entry);
    openCardInfo(pool[poolIdx], { pool, poolIdx, readOnly: true });
  }
  watchOverlayLayout(el, desktop => {
    wide = desktop;
    app.inert = wasInert || !desktop;
    el.querySelector('#sharedDeckBack').innerHTML = desktop ? ICONS.back : ICONS.close;
    toolbar.classList.toggle('deck-banner-tools', desktop);
    if (desktop) toolbar.before(cardsPanel, status);
    else {
      expandList();
      toolbar.before(cardsPanel, status);
    }
    showPage(pageIndex);
    renderSummary();
  });
  appReady();
  load();
}
