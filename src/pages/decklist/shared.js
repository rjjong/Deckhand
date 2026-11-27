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
    typeof name === 'string' && name.trim() ? resolved.get(norm(name)) || { name } : null;
  return {
    name: normalizeDeckName(typeof payload.n === 'string' ? payload.n : '', 'Shared deck'),
    format:
      typeof payload.f === 'string' && Object.hasOwn(FMT_SPEC, payload.f) ? payload.f : 'commander',
    admiral: find(payload.a),
    partner: find(payload.a2),
    companion: find(payload.cp)?.name || null,
    cards: payload.c.map(find),
    maybeboard: (payload.m || []).map(find),
    author: typeof payload.by === 'string' ? payload.by : '',
    description: typeof payload.ds === 'string' ? payload.ds : '',
    primer: typeof payload.p === 'string' ? payload.p : '',
  };
}

function sharedDeckGroupsHtml(deck, query, mode, renderCard) {
  const matches = (card) => norm(card.name).includes(query);
  const groups = new Map(catsFor(deck).map((category) => [category, []]));
  for (const card of deck.cards) {
    if (matches(card)) groups.get(categoryOf(card, deck)).push(card);
  }
  const companionIndex = deck.maybeboard.indexOf(deckCompanion(deck));
  const sideboard = deck.maybeboard.filter(
    (card, index) => index !== companionIndex && matches(card),
  );
  groups.set(sideName(deck), sideboard);
  const html = Array.from(groups, ([label, cards]) => {
    if (!cards.length) return '';
    const copies = new Map();
    for (const card of cards) {
      const key = norm(card.name);
      if (!copies.has(key)) copies.set(key, { card, qty: 0 });
      copies.get(key).qty++;
    }
    const tiles = [...copies.values()]
      .sort(
        (a, b) => (a.card.cmc || 0) - (b.card.cmc || 0) || a.card.name.localeCompare(b.card.name),
      )
      .map(({ card, qty }) => renderCard(card, qty, mode));
    return `<details class="shared-deck-group" open>
      <summary class="cat-head"><span class="t">${label}</span><span class="n">${cards.length}</span><span class="car" aria-hidden="true">▾</span></summary>
      <div class="shared-deck-grid ${mode === 'text' ? 'shared-deck-text' : `visual-grid${mode === 'stack' ? ' vg-stack' : ''}`}">${tiles.join('')}</div>
    </details>`;
  }).join('');
  return (
    html ||
    `<p class="empty-note">${query ? 'No cards match your search.' : 'There are no cards in the main deck or sideboard.'}</p>`
  );
}

function openSharedCollectionDialog(view, deck, incomplete) {
  const trigger = view.querySelector('#sharedDeckAdd');
  const dialog = document.createElement('div');
  dialog.id = 'sharedCollectionDialog';
  dialog.className = 'deckpick-scrim card-transfer-backdrop';
  dialog.innerHTML = cardTransferDialogHtml(
    'Add to collection',
    deck.name,
    `<p class="shared-collection-detail">Save a copy in your Decks. Proxies go to Wants. To use owned copies and add any missing cards to Playing, uncheck Use proxies.</p>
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
  proxy.addEventListener('change', () => {
    add.disabled = incomplete && !proxy.checked;
  });
  dialog.querySelector('#sharedCollectionCancel').addEventListener('click', closeTopOverlay);
  wireCardTransferDialog(dialog);
  add.addEventListener('click', async () => {
    if (saving || !accountWorkspaceCurrent()) return;
    saving = true;
    add.disabled = true;
    proxy.disabled = true;
    status.hidden = false;
    status.textContent = 'Saving deck…';
    try {
      if (!copy) {
        const makeCopy = (card) =>
          playingDeckCopy(card, proxy.checked && !isCollectionBasicLand(card));
        copy = {
          ...deck,
          id: uid(),
          admiral: deck.admiral ? makeCopy(deck.admiral) : null,
          partner: deck.partner ? makeCopy(deck.partner) : null,
          cards: deck.cards.map(makeCopy),
          maybeboard: deck.maybeboard.map(makeCopy),
          tags: {},
          folderId: null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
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

function openSharedDeck(payload) {
  const el = document.createElement('div');
  el.className = 'overlay';
  el.id = 'sharedDeck';
  const resolved = new Map();
  const exportDeck = sharedCardSnapshot(payload, resolved);
  let deck = exportDeck;
  const names = [
    ...new Map(
      deckLeaders(deck)
        .concat(deck.cards, deck.maybeboard)
        .map((card) => [norm(card.name), card.name]),
    ).values(),
  ];
  let watcher;
  let stopStacks;
  const app = document.getElementById('root');
  const wasInert = app.inert;
  app.inert = true;
  const close = () => {
    watcher?.destroy();
    stopStacks?.();
    el.remove();
    app.inert = wasInert;
    const url = new URL(location.href);
    url.searchParams.delete('deck');
    history.replaceState(history.state, '', url);
  };
  el.innerHTML = /* HTML */ `<div class="overlay-inner">
    ${overlayCapHtml(deck.name, `<button type="button" class="header-filter" id="sharedDeckBack" aria-label="Close shared deck">${ICONS.back}</button>`)}
    <main class="deck-workspace">
      <div id="sharedDeckOverview"></div>
      <div class="shared-deck-tools">
        <label class="app-search-field deck-search-field">
          <span class="deck-search-icon" aria-hidden="true">${ICONS.search}</span>
          <input
            type="search"
            enterkeyhint="search"
            aria-label="Search shared deck"
            placeholder="Search this deck…"
          />
        </label>
        <select class="col-filter-input shared-deck-view" aria-label="Deck view" data-nsel="native">
          <option value="grid">Tiles</option>
          <option value="stack">Stacks</option>
          <option value="text">Text</option>
        </select>
      </div>
      <div class="shared-deck-status" role="status"></div>
      <div id="sharedDeckGroups"></div>
    </main>
    ${overlayNavHtml()}
  </div>`;
  document.body.appendChild(el);
  pushOverlay('shared-deck', close, true);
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

  const overview = el.querySelector('#sharedDeckOverview');
  const groups = el.querySelector('#sharedDeckGroups');
  const search = el.querySelector('input');
  const view = el.querySelector('.shared-deck-view');
  const status = el.querySelector('.shared-deck-status');
  const targets = new Map();
  let tileId = 0;
  const renderCard = (card, qty = 1, mode = 'grid') => {
    const sources = sharedArtwork(card);
    const count = qty > 1 ? `<span class="vg-qty">×${qty}</span>` : '';
    const key = String(tileId++);
    if (sources.length) targets.set(key, { card, sources });
    if (mode === 'text') {
      const label = `<span class="shared-deck-text-qty">${qty}×</span><span>${escapeHtml(card.name)}</span>`;
      return sources.length
        ? `<button type="button" class="shared-deck-text-row" data-shared-card="${key}">${label}</button>`
        : `<div class="shared-deck-text-row">${label}</div>`;
    }
    const classes = `shared-deck-card${mode === 'stack' ? ' vg-card' : ''}`;
    if (!sources.length) {
      const skeleton = escapeHtml(cardSkeletonUri(card)).replaceAll('"', '&quot;');
      return `<div class="${classes} shared-deck-placeholder" style="background-image:${skeleton}"><span class="sr-only">${escapeHtml(card.name)}</span>${count}</div>`;
    }
    const src = escapeHtml(sources[0]).replaceAll('"', '&quot;');
    const alt = escapeHtml(card.name).replaceAll('"', '&quot;');
    return `<button type="button" class="${classes}" data-shared-card="${key}"><img loading="lazy" src="${src}" alt="${alt}">${count}</button>`;
  };
  const renderGroups = () => {
    stopStacks?.();
    for (const button of groups.querySelectorAll('[data-shared-card]'))
      targets.delete(button.dataset.sharedCard);
    groups.dataset.deckView = view.value;
    groups.innerHTML = sharedDeckGroupsHtml(deck, norm(search.value), view.value, renderCard);
    stopStacks = view.value === 'stack' ? wireCardStacks(groups, el.querySelector('main')) : null;
  };
  const renderDeck = () => {
    targets.clear();
    // Clear old tile IDs before replacing both sets of tiles.
    groups.replaceChildren();
    tileId = 0;
    const leaders = deckOverviewCardsHtml(deck, {
      readOnly: true,
      renderCard: (card) => renderCard(card),
    });
    overview.innerHTML = `<div class="deck-overview-layout">
      <section class="deck-overview ${leaders ? '' : 'deck-overview-constructed'}" aria-label="Deck overview">
        ${leaders ? `<div class="deck-overview-leaders">${leaders}</div>` : ''}
        <div class="deck-overview-info">
          <span class="deck-format">${ICONS.shield}${escapeHtml(fmtLabelOf(deckFormat(deck)))}</span>
          <span class="hint">${deck.author ? 'Shared by ' + escapeHtml(deck.author) + ' · ' : ''}Read-only deck</span>
          ${deck.description ? `<div class="dl-desc-text">${escapeHtml(deck.description).replaceAll('\n', '<br>')}</div>` : ''}
          <div class="shared-deck-actions">
            <button type="button" class="ghost-btn" id="sharedDeckSave" title="Download decklist (.txt)">${inlIco('save')}Save a copy</button>
            ${names.length ? `<button type="button" class="ghost-btn" id="sharedDeckAdd">${ICONS.binder}Add to collection</button>` : ''}
          </div>
        </div>
      </section>
      <section class="deck-list-tools" aria-label="Deck cards">
        <h2>Cards</h2>
        <div class="deck-toolbar-metrics"><span class="deck-toolbar-metric"><span class="deck-metric-label">Deck size</span><strong>${deckSummaryCount(deck)}</strong></span></div>
        <dl class="deck-cards-breakdown">${deckCardBreakdownHtml(deck, { showProxies: false })}</dl>
      </section>
    </div>
    ${deck.primer ? `<details class="panel-card shared-deck-primer"><summary>Deck primer</summary><p>${escapeHtml(deck.primer)}</p></details>` : ''}`;
    renderGroups();
  };

  const load = async () => {
    const add = el.querySelector('#sharedDeckAdd');
    if (add) add.disabled = true;
    status.textContent = 'Loading card images…';
    try {
      await resolveSharedCards(names, resolved);
    } catch (error) {
      console.error('Shared deck lookup failed', error);
    }
    if (!el.isConnected) return;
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
  search.addEventListener('input', renderGroups);
  view.addEventListener('change', renderGroups);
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
  el.addEventListener('click', (event) => {
    if (event.target.closest('#sharedDeckSave')) {
      downloadDeckExport(exportDeck);
      return;
    }
    if (event.target.closest('#sharedDeckAdd')) {
      const incomplete = playingDeckCards(exportDeck).some(
        (card) => !isCollectionBasicLand(card) && !resolved.has(norm(card.name)),
      );
      openSharedCollectionDialog(el, deck, incomplete);
      return;
    }
    const tile = event.target.closest('[data-shared-card]');
    const entry = targets.get(tile?.dataset.sharedCard);
    const image = tile?.querySelector('img');
    if (!entry || image?.classList.contains('art-missing')) return;
    const source = image?.currentSrc || image?.src || entry.sources[0];
    if (cardPanelEnabled()) {
      showCardPreview(entry.card, source, {
        quickClose: true,
        fallbackSources: entry.sources,
        alt: entry.card.name,
      });
      return;
    }
    const makeCard = ({ card, sources }, src) => ({
      ...card,
      image_uris: { ...card.image_uris, normal: src || sources[0] },
    });
    const entries = [...targets.values()];
    const pool = entries.map((candidate) => makeCard(candidate, candidate === entry ? source : null));
    const poolIdx = entries.indexOf(entry);
    openCardInfo(pool[poolIdx], { pool, poolIdx, readOnly: true });
  });
  renderDeck();
  appReady();
  load();
}
