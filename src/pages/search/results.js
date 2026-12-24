// pages / search / results

/* ---- Sorting the results: popularity, price, mana value, salt ----------
   The sort button sits between the filter \u25BE and the \uD83D\uDD2E. Its drop-up names
   every order in plain words; the current one wears a \u2713. Results re-sort
   on the spot, and the next search keeps the order. */
const SORT_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><path d="M7 4v16M3.5 16.5 7 20l3.5-3.5"/><path d="M17 20V4M13.5 7.5 17 4l3.5 3.5"/></svg>';

function searchSortList(list) {
  return (list || []).slice().sort(_lsCmp(state.searchSort, state.searchSortDir, _LS_CARD));
}

function searchSortOptions() {
  // Drop-up, bottom-up: the most used order sits at the foot, by the thumb.
  return [
    ['name', 'asc', 'Name A \u2192 Z'],
    ['salt', 'asc', 'Salt: least salty first'],
    ['salt', 'desc', 'Salt: saltiest first'],
    ['cmc', 'desc', 'Mana value: high \u2192 low'],
    ['cmc', 'asc', 'Mana value: low \u2192 high'],
    ['eur', 'desc', 'Price: high \u2192 low'],
    ['eur', 'asc', 'Price: low \u2192 high'],
    ['edhrec', 'desc', 'Popularity: least played first'],
    ['edhrec', 'asc', 'Popularity: most played first'],
  ];
}

function openSearchSortMenu(anchor) {
  openCardSortMenu(
    anchor,
    searchSortOptions(),
    state.searchSort,
    state.searchSortDir,
    applySearchSort,
  );
}

function openCardSortMenu(anchor, options, key, direction, onPick) {
  openTileMenu(
    anchor,
    options.map(([k, dir, label]) => {
      const on = key === k && direction === dir;
      return {
        label:
          `<span style="display:inline-block;width:1.2em;">${on ? '\u2713' : ''}</span>` + label,
        fn: () => onPick(k, dir),
      };
    }),
  );
  // One line per order, the whole sheet just above the button.
  const pop = document.getElementById('tileMenuPop');
  if (pop) {
    pop.querySelectorAll('button').forEach((b) => {
      b.style.whiteSpace = 'nowrap';
    });
    const r = anchor.getBoundingClientRect();
    pop.style.top = Math.min(r.bottom + 6, window.innerHeight - 16 - pop.offsetHeight) + 'px';
    pop.style.left =
      Math.max(8, Math.min(r.right - pop.offsetWidth, window.innerWidth - 8 - pop.offsetWidth)) +
      'px';
    pop.scrollTop = 0;
  }
}

function applySearchSort(k, dir) {
  state.searchSort = k;
  state.searchSortDir = dir;
  const b = document.getElementById('srSortBtn');
  if (b?.classList.contains('deck-order')) updateHeaderSort(b, k, dir);
  else if (b) b.classList.toggle('active', k !== 'name');
  if (state.searchRan && (_searchMore || state.searching)) {
    runAdvancedSearch();
    return;
  }
  if (state.searchRan && (state.searchResults || []).length) {
    state.searchResults = searchSortList(state.searchResults);
    const box = document.getElementById('searchResultsBox');
    if (box) box.innerHTML = ''; // a fresh grid: the new best result at the foot
    renderSearchResultsBox();
    if (k === 'salt') loadSearchSalt();
  }
}

/* Salt scores come from EDHREC, card by card. The saltiest hundred arrive in
   one list; the rest of the leading results are looked up a few at a time
   (week-cached, so a second sort is instant). The grid re-sorts as they land. */
let _saltSeq = 0;

async function loadSearchSalt() {
  const seq = ++_saltSeq;
  const live = () => seq === _saltSeq && state.screen === 'search' && state.searchSort === 'salt';
  const list = state.searchResults || [];
  if (!list.length) return;
  try {
    if (!state._saltTop) {
      const data = await edhrecFetchJson('/pages/top/salt.json');
      const m = new Map();
      ((((data || {}).container || {}).json_dict || {}).cardlists || []).forEach((L) =>
        ((L && L.cardviews) || []).forEach((cv) => {
          let v = Number(cv && cv.salt);
          if (!isFinite(v)) {
            const mm = /([0-9]+(?:\.[0-9]+)?)/.exec(String((cv && (cv.label || cv.value)) || ''));
            v = mm ? Number(mm[1]) : NaN;
          }
          if (cv && cv.name && isFinite(v)) m.set(String(cv.name).toLowerCase(), v);
        }),
      );
      state._saltTop = m;
    }
  } catch (e) {}
  if (!live()) return;
  const top = state._saltTop || new Map();
  list.forEach((c) => {
    if (c._salt === undefined && top.has(String(c.name).toLowerCase()))
      c._salt = top.get(String(c.name).toLowerCase());
  });
  const todo = list.filter((c) => c._salt === undefined).slice(0, 60);
  const repaint = () => {
    if (!live()) return;
    state.searchResults = searchSortList(state.searchResults);
    const box = document.getElementById('searchResultsBox');
    if (box) box.innerHTML = '';
    renderSearchResultsBox();
  };
  repaint();
  if (!todo.length) return;
  toast('\uD83E\uDDC2 Fetching salt scores\u2026');
  let i = 0,
    done = 0;
  const worker = async () => {
    while (i < todo.length && live()) {
      const c = todo[i++];
      try {
        await edhrecSaltFor(c);
      } catch (e) {}
      if (++done % 12 === 0) repaint();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  repaint();
}

function renderSearchResultsBox() {
  const box = document.getElementById('searchResultsBox');
  if (!box) return;
  const d = state.searchPinnedDeckId ? getDeck(state.searchPinnedDeckId) : null;
  setCotdVisible(!state.searching && !state.searchRan);
  if (state.searching) {
    box.innerHTML = /* HTML */ `<div class="status"><div class="spinner"></div></div>`;
    if (state.searchSel) searchSelClear();
    return;
  }
  if (!state.searchRan) return;
  if (state.searchError === 'badquery') {
    box.innerHTML = /* HTML */ `<div class="error-note">
      One of the filters contains something Scryfall can't read — most often a stray quote (") or a
      symbol in Mana Cost. Clear or fix that filter and search again.
    </div>`;
    return;
  }
  if (state.searchError) {
    box.innerHTML = /* HTML */ `<div class="error-note">
      Scryfall couldn't be reached just now. Check your connection and try again — the search
      retries on its own, so this only appears after several failed attempts.
    </div>`;
    return;
  }
  // Deck-pinned searches show only cards that can actually join the deck;
  // without a deck, the chosen Format hides what is not legal there (1.5).
  // "Show everything" in the Advanced filter opens the door again --
  // filtered at render time, so flipping it needs no new Scryfall query.
  let srPool = searchVisiblePool(d);
  // Keep one paginated grid and use the same order for swiping through cards.
  const headings = new Map();
  if (cardPanelEnabled() && state.searchGroup && state.searchGroup !== 'none') {
    srPool = cardGroups(srPool, state.searchGroup).flatMap(({ label, list }) => {
      headings.set(
        list[0],
        `<h2 class="section-label search-group-heading">${state.searchGroup === 'color' ? label : escapeHtml(label)} · ${list.length}</h2>`,
      );
      return list;
    });
  }
  if (!srPool.length && _searchMore) {
    // All cards on the current page can be hidden by deck or price filters.
    box.innerHTML = '<div class="status"><div class="spinner"></div></div>';
    queueMicrotask(_searchMore);
    return;
  }
  if (!srPool.length) {
    box.innerHTML = /* HTML */ `<div class="empty-note">
      ${
        state.searchResults.length
          ? trS(
              'Every match is off-color or not legal here — turn on “Show everything” under Advanced filters to see them.',
            )
          : state.searchFormat && state.searchFormat !== 'any'
            ? `${'Nothing legal in ' + escapeHtml(fmtLabelOf(state.searchFormat)) + ' matches this search — the Format filter is set to ' + escapeHtml(fmtLabelOf(state.searchFormat)) + '.'}<button type="button" class="ghost-btn" id="srAllFmts" style="display:block;width:100%;margin-top:10px;">${trS('Search all formats')}</button>`
            : trS('No legal cards found for that search.')
      }
    </div>`;
    const _af = document.getElementById('srAllFmts');
    if (_af)
      _af.addEventListener('click', () => {
        state.searchFormat = '';
        render();
        runAdvancedSearch();
      });
    return;
  }
  // Rebuilding after an add used to restart at the first 20 tiles: the page
  // shrank, the browser clamped the scroll, and the view jumped somewhere
  // else. Re-render to the previous depth and put the scroll right back.
  const prevShown = box.querySelectorAll('.sr-tile').length;
  const scroller = box.closest('.tab-viewport') || window;
  const y =
    scroller === window
      ? pageScroller().scrollTop
      : scroller.scrollTop || Number(scroller.dataset.restoreScroll) || 0;
  box.innerHTML = '';
  const nextPage = _searchMore;
  const appendPage = () => {
    if (headings.size || box.querySelector('.sr-grid') !== grid) return false;
    const extended = searchVisiblePool(d);
    if (extended.length <= srPool.length || !srPool.every((c, i) => extended[i] === c))
      return false;
    srPool.push(...extended.slice(srPool.length));
    return true;
  };
  pagedGrid(
    box,
    srPool,
    (c) => (headings.get(c) || '') + searchRowHtml(c),
    // Live array, not the cumulative slice: a tile wires its tap handler
    // exactly once, so a slice frozen at chunk time gave early tiles a pool
    // that ended mid-list — swiping forward off the last card of a chunk
    // went nowhere. Every other grid already passes its live pool.
    () => {
      wireResultButtons(srPool, d, searchGridRefresh);
      wireSearchSelect(box, srPool);
    },
    { initial: prevShown, onEnd: nextPage && (() => nextPage(appendPage)) },
  );
  const grid = box.querySelector('.sr-grid');
  if (prevShown || y > 0) scroller.scrollTo(0, y);
  else {
    // Fresh results open at the top. Keep that position as images settle,
    // unless the user has already started scrolling.
    const _t0 = Date.now();
    scrollToPageFoot();
    const _reanchor = () => {
      if ((state._userScrollAt || 0) > _t0) return;
      scrollToPageFoot();
    };
    setTimeout(_reanchor, 250);
    setTimeout(_reanchor, 800);
  }
}

/* Sort for recommendation lists: color first (WUBRG, then multicolor, then
   colorless), mana value second, name third. */
function colorGroupOf(c) {
  const cols = frontFace(c).colors || c.colors || [];
  if (cols.length === 0) return 6;
  if (cols.length > 1) return 5;
  return { W: 0, U: 1, B: 2, R: 3, G: 4 }[cols[0]] ?? 6;
}

function searchRowHtml(c) {
  return /* HTML */ `<div class="sr-tile" data-name="${encodeURIComponent(c.name)}">
    <img
      class="${wbClass(c)}"
      src="${cardImageMed(c)}"
      data-preview="${cardImageLarge(c)}"
      data-wb="${wbClass(c) ? 1 : ''}"
      alt="${escapeHtml(c.name)}"
      loading="lazy"
    />${cardBadgesHtml(c)}${gcMarkHtml(c)}
  </div>`;
}
