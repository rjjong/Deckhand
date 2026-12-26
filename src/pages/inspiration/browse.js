// pages / inspiration / browse

/* A 60-card deck's own Inspiration: the meta decks of its format that share
   the most cards with it -- what it is closest to, and what those lists
   play that it does not. */
function deckMetaPageHtml(d) {
  return /* HTML */ `<main>
    <p class="hint">
      ${trS('Meta decks closest to')} <strong>${escapeHtml(d.name)}</strong> —
      ${fmtLabelOf(deckFormat(d))}.
    </p>
    <div id="inspireResults"></div>
  </main>`;
}

async function loadDeckMeta(d) {
  const box = document.getElementById('inspireResults');
  if (!box) return;
  const fmt = deckFormat(d);
  if (!metaFormat(fmt))
    box.innerHTML = /* HTML */ `<div class="status"><div class="spinner"></div></div>`;
  await loadMetaData();
  const live = document.getElementById('inspireResults');
  if (!live || !isDeckInspirationActive(d.id)) return;
  const F = metaFormat(fmt);
  if (!F) {
    live.innerHTML = /* HTML */ `<div class="empty-note">
      ${trS('The metagame for this format arrives with the weekly update.')}
    </div>`;
    return;
  }
  const mine = new Set(playingDeckCards(d).map((c) => c.name));
  const scored = F.archetypes
    .map((a, i) => {
      const theirs = new Set((a.main || []).concat(a.side || []).map(([, n]) => n));
      let shared = 0;
      theirs.forEach((n) => {
        if (mine.has(n)) shared++;
      });
      return { a, i, shared, total: theirs.size };
    })
    .sort((x, y) => y.shared - x.shared || y.a.n - x.a.n);
  live.innerHTML = /* HTML */ `<div class="sr-grid">
    ${scored.map((x) => metaTileHtml(x.a, x.i, `${x.shared}/${x.total} ${trS('cards in common')}`)).join('')}
  </div>`;
  live.querySelectorAll('.meta-tile').forEach((t) =>
    t.addEventListener('click', () => {
      const a = F.archetypes[+t.dataset.meta];
      if (a) openMetaDeck(fmt, a);
    }),
  );
  hydrateMetaArt(live);
}

function browseFilterButtonHtml() {
  return /* HTML */ `<button
    type="button"
    class="header-filter"
    id="bsChev"
    aria-label="Advanced inspiration filters"
    title="${trS('Advanced filters')}"
    aria-haspopup="dialog"
    aria-expanded="${state.bsAdvOpen}"
  >
    ${ICONS.filter}
  </button>`;
}

function wireBrowseFilters() {
  document.getElementById('bsChev')?.addEventListener('click', () => openAdvancedSearch('browse'));
  document.querySelectorAll('#advancedSearchBody [data-ifwin]').forEach((button) =>
    button.addEventListener('click', () => {
      if (button.dataset.ifwin === _inspFeedWin) return;
      _inspCancelRetry();
      _inspRetryN = 0;
      sfDropQueuedFor('browse');
      _inspFeedWin = button.dataset.ifwin;
      render();
    }),
  );
  if (state.bsAdvOpen) {
    document.getElementById('advancedSearchBody')?.addEventListener('change', e => {
      if (e.target.hasAttribute('data-inspiration-color')) changeInspirationColor(e.target);
    });
    wireAdvancedPanel();
  }
}

function inspirationPeriodHtml() {
  return /* HTML */ `<section class="bs-row inspiration-period">
    <h2 id="inspirationPeriodLabel">Time period</h2>
    <div class="if-winrow" role="group" aria-labelledby="inspirationPeriodLabel">
      ${['week', 'month', 'year'].map((win) => `<button type="button" class="ghost-btn if-win${win === _inspFeedWin ? ' active' : ''}" data-ifwin="${win}" aria-pressed="${win === _inspFeedWin}">${win === 'week' ? 'Week' : win === 'month' ? 'Month' : _inspTab === 'trending' ? '2 Years' : 'Year'}</button>`).join('')}
    </div>
  </section>`;
}

function inspirationColorChecks(value = '') {
  return `<div class="color-check-row" role="group" aria-label="Color identity">
    ${COLOR_COMBOS[1].map(({key,label})=>`<label class="ccheck">
      <input type="checkbox" data-inspiration-color="${key}" aria-label="${label}" ${value.includes(key)?'checked':''}>
      <span class="mana-check">${manaIconSvg(key.toUpperCase(),26)}</span></label>`).join('')}
  </div>`;
}

function changeInspirationColor(input) {
  const decks = _inspTab === 'decks';
  const selected = new Set((decks ? publicDeckFilters.color : state.browseSel.combo) || '');
  const color = input.dataset.inspirationColor;
  if (input.checked) {
    if (color === 'c') selected.clear();
    else selected.delete('c');
    selected.add(color);
  } else selected.delete(color);
  const combo = Object.values(COLOR_COMBOS).flat().find(({key}) =>
    key.length === selected.size && [...key].every(c => selected.has(c)))?.key || '';
  if (decks) publicDeckFilters.color = combo;
  else {
    sfDropQueuedFor('browse');
    Object.assign(state.browseSel,{combo, count:combo ? (combo.length>=4 ? '45' : String(combo.length)) : '',group:''});
    state.browseTypal = null;
    if (_inspTab !== 'trending' && combo) ensureComboTagRanks(combo);
  }
  const list = input.closest('.browse-selects');
  const template = document.createElement('template');
  template.innerHTML = browseFiltersHtml();
  const fresh = template.content.firstElementChild;
  fresh.querySelector('.inspiration-period')?.replaceWith(list.querySelector('.inspiration-period'));
  list.replaceWith(fresh);
  wireCSelects(fresh);
  fresh.querySelector(`[data-inspiration-color="${color}"]`).focus({preventScroll:true});
}

function browseFiltersHtml() {
  if (_inspTab === 'decks') {
    return `<div class="browse-selects inspiration-filter-list">
      <section class="bs-row"><h2>Format</h2>
        ${cselectHtml('publicFormat',[{v:'',l:'All formats'},...FMT_ORDER.map(v=>({v,l:fmtLabelOf(v)}))],publicDeckFilters.format)}
      </section>
      <section class="bs-row"><h2>Color identity</h2>
        ${inspirationColorChecks(publicDeckFilters.color)}
      </section>
      <section class="bs-row"><h2>Date created</h2>
        ${cselectHtml('publicDate',[{v:'',l:'All dates'},{v:'month',l:'This month'},{v:'year',l:'This year'}],publicDeckFilters.date)}
      </section>
      <section class="bs-row"><h2>Deck completion</h2>
        ${cselectHtml('publicCompletion',[{v:'',l:'All decks'},{v:'complete',l:'Complete only'},{v:'incomplete',l:'Incomplete only'}],publicDeckFilters.completion)}
      </section>
    </div>`;
  }
  const sel = state.browseSel;
  const trending = _inspTab === 'trending';
  const sections = state.browseCache[browseKey()]?._sections;
  const groups = [{ v: '', l: 'Top Commanders' }];
  if (browseColorOnly())
    groups.push({ v: 'staples', l: 'Staples' }, { v: 'mana', l: 'Mana Staples' });
  if (sections) {
    if (sections.newCmd?.length) groups.push({ v: 'new', l: 'New Commanders' });
    for (const section of sections.cardSecs || [])
      if (section.list?.length) groups.push({ v: section.header, l: escapeHtml(section.header) });
  }
  return `<div class="browse-selects inspiration-filter-list">
    ${inspirationPeriodHtml()}
    <section class="bs-row">
      <h2>Color identity</h2>
      ${inspirationColorChecks(sel.combo)}
    </section>
    ${
      trending
        ? ''
        : `${groups.length > 1 ? `<section class="bs-row"><h2>Show</h2>${cselectHtml('bsGroup', groups, sel.group || '')}</section>` : ''}
    <section class="bs-row">
      <h2>Deck themes</h2>
      ${sel.tribe ? '' : cselectHtml('bsTheme', [{ v: '', l: 'Theme — none' }, ...browseThemeOptions().map(({ v, l }) => ({ v, l }))], sel.theme, 'Theme — none', { search: 'trigger' })}
      ${sel.theme ? '' : cselectHtml('bsTribe', [{ v: '', l: 'Kindred — none' }, ...browseKindredOptions().map((t) => ({ v: t.slug, l: t.label }))], sel.tribe || '', 'Kindred — none', { search: 'trigger' })}
    </section>`
    }
  </div>`;
}

function browsePageHtml() {
  const tabs = cardPanelEnabled() ? inspirationTabsHtml() : `<section class="deck-controls">${inspirationTabsHtml()}</section>`;
  if (_inspTab === 'decks') return `<main class="inspiration-page">${tabs}
    <div id="inspFeed" role="tabpanel" aria-labelledby="insp-decks">
      <div class="searchbar public-deck-order${cardPanelEnabled() ? ' page-searchbar' : ''}">
        <input id="publicDeckQuery" type="search" maxlength="200" value="${escapeHtml(publicDeckQuery)}"
          aria-label="Search public decks" placeholder="Deck, commander or username…" autocomplete="off">
        ${browseFilterButtonHtml()}
        ${cardPanelEnabled() ? '' : `<label class="public-sort-icon">
          ${SORT_ICON}
          <select aria-label="Sort public decks" data-nsel="native">
            <option value="newest">Newest first</option>
            <option value="likes">Most liked</option>
          </select>
        </label>`}
      </div>
      <div class="deck-grid"></div>
      <div data-more aria-live="polite"></div>
    </div>
    <div id="bsAdvSlot">${state.bsAdvOpen ? advancedSearchScreenHtml() : ''}</div>
  </main>`;
  return /* HTML */ ` <main class="inspiration-page">
    ${tabs}
    <div class="searchbar page-searchbar">
      <input
        id="bsName"
        enterkeyhint="search"
        placeholder="${trS('Card name...')}"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        value="${escapeHtml(state.browseNameQ || '')}"
      />
      ${browseFilterButtonHtml()}
    </div>
    <div id="bsAdvSlot">${state.bsAdvOpen ? advancedSearchScreenHtml() : ''}</div>
    <div class="browse-hero" id="inspFeed" role="tabpanel" aria-labelledby="insp-${_inspTab}"></div>
    <div id="bsNameResults"></div>
    <div id="browseResults"></div>
  </main>`;
}

const _inspFeed = { data: {} };
let _inspFeedWin = 'week';
const inspirationTabs = { commander: 'Commanders', trending: 'Trending', decks: 'Decks' };
const inspirationKeys = Object.keys(inspirationTabs);
let _inspTab = 'commander';
function adjacentInspirationTab(direction) {
  return inspirationKeys[inspirationKeys.indexOf(_inspTab) + direction];
}
let _inspObserver;
let _inspRetryT;
let _inspRetryN = 0;
const INSP_WIN_LABELS = { week: 'This week', month: 'This month', year: 'This year' };

function _inspCancelRetry() {
  clearTimeout(_inspRetryT);
  _inspObserver?.disconnect();
}

function inspirationTabsHtml() {
  return `<div class="builder-tabs inspiration-tabs" role="tablist" aria-label="Inspiration" style="--deck-tab-index:${inspirationKeys.indexOf(_inspTab)}">
    ${Object.entries(inspirationTabs)
      .map(
        ([key, title]) =>
          `<button type="button" class="b-tab ${key === _inspTab ? 'active' : ''}" id="insp-${key}" role="tab" data-insp-tab="${key}" aria-controls="inspFeed" aria-selected="${key === _inspTab}" tabindex="${key === _inspTab ? 0 : -1}">${title}</button>`,
      )
      .join('')}
  </div>`;
}

// EDHREC wraps the first ranking page in cardlists. Continuations contain
// cardviews directly. Keep the provider's order and follow its next link.
async function inspirationBatch(feed, trending) {
  if (!feed.names.length && feed.next) {
    const path = feed.next;
    const page = await edhrecFetchJson('/pages/' + path);
    const lists = page?.container?.json_dict?.cardlists || [page];
    const list = lists[0];
    if (!Array.isArray(list?.cardviews)) throw new Error('Ranking unavailable');
    feed.pages.add(path);
    feed.next =
      typeof list.more === 'string' &&
      list.more.startsWith(trending ? 'top/' : 'commanders/') &&
      /^(top|commanders)\/[a-z0-9-]+\.json$/i.test(list.more) &&
      !feed.pages.has(list.more)
        ? list.more
        : null;
    for (const row of feed.scoped ? lists.flatMap((l) => l.cardviews || []) : list.cardviews) {
      if (!_edhNameOk(row?.name) || feed.seen.has(row.name)) continue;
      if (trending && !feed.scoped && !(row.trend_zscore > 0)) continue;
      feed.seen.add(row.name);
      feed.names.push(row.name);
    }
  }
  const names = feed.names.slice(0, feed.scoped ? 75 : 36);
  if (!names.length) return [];
  const { cards: data, ask } = edhNamesLocalFirst(names);
  if (ask.length) {
    const response = await postWithTimeout(
      SF_BASE + '/cards/collection',
      { identifiers: ask.map((name) => ({ name })) },
      8000,
    );
    if (!response.ok) throw new Error('Card lookup failed');
    data.push(...(await response.json()).data);
  }
  const byName = new Map();
  for (const card of data) {
    if (
      card.legalities?.commander !== 'legal' ||
      (!feed.scoped && !colorSelectionAllows(card, feed.colors))
    )
      continue;
    byName.set(card.name, card);
    byName.set(card.name.split(' // ')[0], card);
  }
  feed.names.splice(0, names.length);
  const added = [];
  for (const name of names) {
    const card = byName.get(name) || byName.get(name.split(' // ')[0]);
    if (card && !feed.shown.has(card.name)) {
      feed.shown.add(card.name);
      added.push(card);
    }
  }
  return added;
}

function loadInspFeed() {
  const box = document.getElementById('inspFeed');
  if (!box || _inspTab === 'decks' || state.browseNameQ || (_inspTab === 'commander' && browseReady())) return;
  _inspCancelRetry();
  const win = _inspFeedWin;
  const trending = _inspTab === 'trending';
  const { count, combo } = state.browseSel;
  const key = _inspTab + '|' + win + (count ? '|' + count + combo : '');
  // EDHREC's top cards use blue, while commander pages use mono-blue.
  const slug = trending && EDHREC_COMBO_SLUGS[combo?.toLowerCase()]?.[0]?.replace(/^mono-/, '');
  // Color rankings use the unsuffixed URL for the full two-year window.
  const scoped = !!slug;
  const feed = (_inspFeed.data[key] ||= {
    scoped,
    colors: { count, combo },
    cards: [],
    names: [],
    seen: new Set(),
    shown: new Set(),
    pages: new Set(),
    next: scoped
      ? `top/${slug}/upgraded${win === 'year' ? '' : '/' + win}.json`
      : (trending ? 'top/' : 'commanders/') + win + '.json',
  });
  box.innerHTML = `<div class="edh-sec if-sec">
    <div class="section-label"><span data-iflab>${trending && win === 'year' ? 'Past two years' : INSP_WIN_LABELS[win]} · EDHREC</span></div>
    <div class="sr-grid" data-ifgrid></div>
    <div data-more></div>
  </div>`;
  const grid = box.querySelector('[data-ifgrid]');
  const more = box.querySelector('[data-more]');
  const current = () =>
    more.isConnected &&
    !state.browseNameQ &&
    state.screen === 'browse' &&
    trending === (_inspTab === 'trending') &&
    win === _inspFeedWin;
  let emptyBatches = 0;
  const paint = () => {
    const start = grid.childElementCount;
    grid.insertAdjacentHTML(
      'beforeend',
      feed.cards
        .slice(start)
        .map(
          (card, i) =>
            `<button type="button" class="sr-tile if-tile" data-ifi="${start + i}" title="${escapeHtml(card.name).replaceAll('"', '&quot;')}"><img class="${wbClass(card)}" src="${cardImageMed(card)}" alt="${escapeHtml(card.name).replaceAll('"', '&quot;')}" loading="lazy"></button>`,
        )
        .join(''),
    );
    for (let i = start; i < grid.children.length; i++) {
      grid.children[i].inspirationCard = feed.cards[i];
      grid.children[i].commanderResult = !trending;
    }
    wireOverlayPick(box.closest('.inspiration-page'), grid);
    if (!feed.next && !feed.names?.length) {
      more.textContent = feed.cards.length ? '' : 'No cards found for this period.';
      return;
    }
    more.textContent = '';
    if (emptyBatches >= (count ? 12 : 3) && !feed.names.length && feed.next) {
      more.textContent = 'No more matches in the latest rankings.';
      return;
    }
    observer.observe(more);
  };
  const load = async () => {
    if (!current() || more.hasAttribute('aria-busy')) return;
    observer.unobserve(more);
    more.setAttribute('aria-busy', 'true');
    more.innerHTML =
      '<div class="status" role="status" aria-label="Loading cards"><div class="spinner"></div></div>';
    try {
      // A render or quick tab change can reattach to an in-flight batch.
      feed.pending ||= inspirationBatch(feed, trending)
        .then((cards) => {
          feed.cards.push(...cards);
          return cards.length;
        })
        .finally(() => {
          feed.pending = null;
        });
      const added = await feed.pending;
      emptyBatches = added ? 0 : emptyBatches + 1;
      if (!current()) return;
      _inspRetryN = 0;
      paint();
    } catch {
      if (!current()) return;
      more.innerHTML =
        '<button type="button" class="ghost-btn edh-more">Could not load cards. Retry</button>';
      if (_inspRetryN < 3) _inspRetryT = setTimeout(load, [4000, 9000, 20000][_inspRetryN++]);
    } finally {
      more.removeAttribute('aria-busy');
    }
  };
  const observer = (_inspObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) load();
    },
    { root: box.closest('.tab-viewport'), rootMargin: '0px 0px 300px' },
  ));
  more.onclick = () => {
    clearTimeout(_inspRetryT);
    emptyBatches = 0;
    load();
  };
  grid.onclick = (event) => {
    const tile = event.target.closest('.if-tile');
    if (!tile) return;
    const card = feed.cards[Number(tile.dataset.ifi)];
    if (trending) openCardReco(card, null, combo);
    else maybePairThenReco(card);
  };
  if (feed.cards.length) paint();
  else load();
}

function inspirationViewActions(card, commanderResult, mobile = false) {
  const items = [];
  if (commanderResult || leaderFitsFormat(card, 'commander')) {
    items.push({
      label: (mobile ? ICONS.inspire : '') + trS('As commander'),
      fn: () => maybePairThenReco(card),
    });
  }
  items.push({
    label: (mobile ? ICONS.similar : '') + trS('Played with'),
    fn: () => openCardReco(card, null, state.browseSel?.combo),
  });
  return items;
}

function mobileInspirationActions(cards, clear, commanderResult = false) {
  if (cardPanelEnabled() || cards.length !== 1) return [];
  return inspirationViewActions(cards[0], commanderResult, true).map(({ label, fn }) => ({
    label,
    fn: () => {
      clear();
      fn();
    },
  }));
}

function openInspirationCardMenu(tile, event) {
  const card = tile.inspirationCard;
  const items = inspirationViewActions(card, tile.commanderResult);
  items.push(
    { label: 'Add to deck…', fn: () => openMultiDeckChooser([card]) },
    { label: 'Add to collection…', fn: () => openAddToCollection(card) },
  );
  openTileMenu(tile, items, event);
}

function maybePairThenReco(c) {
  if (!pairAbility(c)) {
    openCommanderReco(c);
    return;
  }
  const standin = {
    admiral: c,
    partner: null,
    format: 'commander',
    name: c.name,
  };
  openPartnerSearch(standin, (partner) => openCommanderReco(c, partner), {
    skippable: true,
    onSkip: () => openCommanderReco(c),
  });
}

function wireBrowsePage() {
  const trending = _inspTab === 'trending';
  const tabs = document.querySelector('.inspiration-tabs');
  const selectTab = (key) => {
    if (!key || key === _inspTab) return;
    _inspTab = key;
    _inspRetryN = 0;
    state.browseNameQ = '';
    closeNameSuggest();
    document.querySelector('.inspiration-page .tab-viewport').scrollTop = 0;
    render();
    document.getElementById('insp-' + key)?.focus({ preventScroll: true });
  };
  if (!cardPanelEnabled())
    wireTabSwipe(document.querySelector('.inspiration-page'), (direction) => {
      const key = adjacentInspirationTab(direction);
      if (!key) return;
      selectTab(key);
      animateTabContent(pageScroller(), direction);
    });
  tabs.onclick = (event) => {
    const button = event.target.closest('[data-insp-tab]');
    if (button) selectTab(button.dataset.inspTab);
  };
  tabs.onkeydown = (event) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      selectTab(event.key === 'Home' ? inspirationKeys[0] : event.key === 'End' ? inspirationKeys.at(-1)
        : adjacentInspirationTab(event.key === 'ArrowLeft' ? -1 : 1));
    }
  };
  wireBrowseFilters();
  if (_inspTab === 'decks') {
    for (const [id,key] of [['publicFormat','format'],['publicDate','date'],['publicCompletion','completion']]) {
      _csHandlers[id] = value => {
        publicDeckFilters[key] = value;
        csRerender();
      };
    }
    wireCSelects();
    state._crossLanded = false;
    wirePublicDecks();
    return;
  }
  if (!trending) ensureEdhrecTags();
  loadInspFeed();
  state._crossLanded = false; // landing classes were baked into this render
  let _bsSeq = 0;
  const runInspirationSearch = async () => {
    document.querySelector('.inspiration-page')?._pickClear?.();
    const q = (document.getElementById('bsName')?.value || '').trim();
    state.browseNameQ = q;
    const mySeq = ++_bsSeq;
    const box = () => document.getElementById('bsNameResults');
    if (!box()) return;
    const filtered = !trending && document.getElementById('browseResults');
    if (filtered) filtered.hidden = !!q;
    if (!q) {
      box().innerHTML = '';
      loadInspFeed();
      return;
    }
    _inspCancelRetry();
    box().innerHTML = /* HTML */ `<div class="status"><div class="spinner"></div></div>`;
    let results = [];
    const cardsOnly = trending || (state.browseSel.group && state.browseSel.group !== 'new');
    try {
      const r = await searchAndVerifyLegal(cardsOnly ? q : `is:commander ${q}`, 'name', 40, {
        format: 'commander',
      });
      results = (r.results || []).filter((card) => colorSelectionAllows(card));
    } catch (e) {}
    if (mySeq !== _bsSeq || !tabs.isConnected) return; // superseded by a newer search
    if (!cardsOnly)
      results = results.filter(
        (c) => !isBanned(c, 'commander') && leaderFitsFormat(c, 'commander'),
      );
    if (!box()) return;
    if (!results.length) {
      box().innerHTML = /* HTML */ `<div class="empty-note" style="margin:8px 0;">
        No ${cardsOnly ? 'card' : 'eligible Commander'} matches “${escapeHtml(q)}”.
      </div>`;
      return;
    }
    box().innerHTML = /* HTML */ `<div class="sr-grid">
      ${results
        .slice(0, 30)
        .map(
          (c, i) => `<div class="sr-tile ta-tile" data-i="${i}" role="button">
        <img class="${wbClass(c)}" src="${cardImageMed(c)}" alt="${escapeHtml(c.name)}" loading="lazy">${dfcFlipHtml(c)}
      </div>`,
        )
        .join('')}
    </div>`;
    box()
      .querySelectorAll('.ta-tile')
      .forEach((btn) => {
        const card = results[+btn.dataset.i];
        btn.inspirationCard = card;
        btn.commanderResult = !cardsOnly;
        btn.addEventListener('click', () =>
          cardsOnly ? openCardReco(card, null, state.browseSel.combo) : maybePairThenReco(card),
        );
      });
    wireOverlayPick(box().closest('.inspiration-page'), box());
  };
  document.getElementById('bsName')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runInspirationSearch();
    }
  });
  document.getElementById('bsName')?.addEventListener('input', (event) => {
    if (!event.target.value.trim() && state.browseNameQ) runInspirationSearch();
  });
  wireNameSuggest(
    document.getElementById('bsName'),
    trending || (state.browseSel.group && state.browseSel.group !== 'new')
      ? allCardNamesFor
      : leaderNamesFor,
    (name) => {
      const inp = document.getElementById('bsName');
      if (inp) inp.value = name;
      runInspirationSearch();
    },
  );
  if (state.browseNameQ) runInspirationSearch(); // restore results after a re-render
  if (!trending && state.browseSel && state.browseSel.combo)
    ensureComboTagRanks(state.browseSel.combo);
  _csHandlers.bsGroup = (v) => {
    state.browseSel.group = v;
    csRerender();
  };
  _csHandlers.bsTheme = (v) => {
    sfDropQueuedFor('browse');
    state.browseSel.theme = v;
    state.browseSel.group = '';
    if (v) state.browseSel.tribe = '';
    state.browseTypal = null;
    csRerender();
  };
  _csHandlers.bsTribe = (v) => {
    sfDropQueuedFor('browse');
    state.browseSel.tribe = v;
    state.browseSel.group = '';
    if (v) state.browseSel.theme = '';
    state.browseTypal = null;
    csRerender();
  };
  wireCSelects();
  if (!trending) loadBrowse();
}

const TYPAL_TRIBES = [
  'Angel',
  'Artificer',
  'Assassin',
  'Barbarian',
  'Bat',
  'Bear',
  'Beast',
  'Bird',
  'Boar',
  'Cat',
  'Centaur',
  'Cleric',
  'Construct',
  'Crab',
  'Cyclops',
  'Demon',
  'Devil',
  'Dinosaur',
  'Djinn',
  'Dog',
  'Dragon',
  'Drake',
  'Druid',
  'Dryad',
  'Dwarf',
  'Eldrazi',
  'Elemental',
  'Elephant',
  'Elf',
  'Faerie',
  'Fish',
  'Fox',
  'Frog',
  'Fungus',
  'Giant',
  'Gnome',
  'Goat',
  'Goblin',
  'God',
  'Golem',
  'Gorgon',
  'Griffin',
  'Horror',
  'Horse',
  'Human',
  'Hydra',
  'Illusion',
  'Imp',
  'Insect',
  'Kithkin',
  'Knight',
  'Kor',
  'Kraken',
  'Leviathan',
  'Lizard',
  'Merfolk',
  'Minotaur',
  'Monk',
  'Moonfolk',
  'Mouse',
  'Mutant',
  'Myr',
  'Naga',
  'Nightmare',
  'Ninja',
  'Octopus',
  'Ooze',
  'Orc',
  'Otter',
  'Ox',
  'Pegasus',
  'Phoenix',
  'Phyrexian',
  'Pirate',
  'Plant',
  'Praetor',
  'Rabbit',
  'Raccoon',
  'Rat',
  'Rhino',
  'Rogue',
  'Salamander',
  'Samurai',
  'Satyr',
  'Scarecrow',
  'Scorpion',
  'Scout',
  'Serpent',
  'Shaman',
  'Shapeshifter',
  'Shark',
  'Skeleton',
  'Sliver',
  'Slug',
  'Snail',
  'Snake',
  'Soldier',
  'Specter',
  'Sphinx',
  'Spider',
  'Spirit',
  'Squirrel',
  'Treefolk',
  'Troll',
  'Turtle',
  'Unicorn',
  'Vampire',
  'Viashino',
  'Wall',
  'Warlock',
  'Warrior',
  'Weird',
  'Werewolf',
  'Whale',
  'Wizard',
  'Wolf',
  'Wolverine',
  'Wurm',
  'Zombie',
];

/* One card never fronts two tribes: a popular Human Wizard used to rep both
   Human and Wizard. Each tribe takes its most-played leader NOT yet used in
   this gallery; only when every match is taken does it fall back to its
   true number one. Pure, for the Node battery (v2.51.585). */
function pickTypalReps(pool, tribes) {
  const items = [],
    used = new Set();
  tribes.forEach((tribe) => {
    const re = new RegExp('\\b' + tribe + '\\b', 'i');
    const matches = pool.filter((c) => re.test(frontFace(c).type_line || ''));
    if (!matches.length) return;
    const rep = matches.find((c) => !used.has(c.id || c.name)) || matches[0];
    used.add(rep.id || rep.name);
    items.push({ tribe, card: rep });
  });
  return items;
}

async function loadTypal(box, key, keepScroll) {
  const sel = state.browseSel;
  const colClause = browseColorClause() || '';
  if (state.browseTypal) {
    const tribe = state.browseTypal;
    const q = `t:legendary t:creature t:${tribe.toLowerCase()} ${colClause}`.trim();
    const { results, error } = await searchAndVerifyLegal(q, 'edhrec', 200, {
      format: 'commander',
    });
    if (state.browseSel.theme !== 'typal' || state.browseTypal !== tribe) return;
    const live = document.getElementById('browseResults');
    if (!live) return;
    if (error) {
      live.innerHTML = /* HTML */ `<div class="error-note">
        Couldn't reach Scryfall. Check your connection and try again.
      </div>`;
      return;
    }
    const pool = results
      .filter((c) => isLegendary(c) && hasPowerToughness(c) && isNonlandFront(c) && !isBanned(c))
      .slice(0, 200);
    const pinned = null; // 1.7: the loose Inspiration page has no tie to any deck
    // Bottom-up (§10a): the grid reads upward, so the caption and the way
    // back ride the FOOT, nearest the thumb — not ten screens up at the
    // head of a 200-tile list. Normal flow column: DOM-last = bottom.
    live.innerHTML = '';
    if (pool.length) {
      pagedGrid(
        live,
        pool,
        searchRowHtml,
        () => {
          wireResultButtons(pool, pinned, () => loadTypal(box, key, true), {
            onCardTap: (c) => openCommanderReco(c),
          });
        },
      );
    }
    live.insertAdjacentHTML(
      'beforeend',
      `${pool.length ? '' : `<div class="empty-note">No legal ${escapeHtml(tribe)} Commanders found${colClause ? ' in these colors' : ''}.</div>`}
      <p class="hint" style="margin:8px 0 4px;">${escapeHtml(tribe)} Commanders — most played first.</p>
      <button class="ghost-btn" id="typalBack" style="margin:0 0 4px;width:100%;">‹ All creature types</button>`,
    );
    document.getElementById('typalBack').addEventListener('click', () => {
      state.browseTypal = null;
      render();
    });
    return;
  }
  // Gallery view: bucket the top legendaries by creature type
  const idxKey = 'typal-index|' + colClause;
  state._typalIndex = state._typalIndex || {};
  let items = state._typalIndex[idxKey];
  if (!items) {
    const { results, error } = await searchAndVerifyLegal(
      `t:legendary t:creature ${colClause}`.trim(),
      'edhrec',
      600,
      { format: 'commander' },
    );
    if (state.browseSel.theme !== 'typal' || state.browseTypal) return;
    const live0 = document.getElementById('browseResults');
    if (!live0) return;
    if (error) {
      live0.innerHTML = /* HTML */ `<div class="error-note">
        Couldn't reach Scryfall. Check your connection and try again.
      </div>`;
      return;
    }
    const pool = results.filter(
      (c) => isLegendary(c) && hasPowerToughness(c) && isNonlandFront(c) && !isBanned(c),
    );
    items = pickTypalReps(pool, TYPAL_TRIBES);
    state._typalIndex[idxKey] = items;
  }
  const live = document.getElementById('browseResults');
  if (!live || state.browseSel.theme !== 'typal' || state.browseTypal) return;
  // Bottom-up (§10a): grid first, caption at the FOOT beneath it.
  live.innerHTML = /* HTML */ `<div class="sr-grid">
      ${items
        .map(
          (it) => `
      <div class="sr-tile typal-tile" data-tribe="${escapeHtml(it.tribe)}">
        <img loading="lazy" class="${wbClass(it.card)}" src="${cardImageMed(it.card)}" alt="${escapeHtml(it.card.name)}">${cardBadgesHtml(it.card)}
        <div class="typal-label">${escapeHtml(it.tribe)}</div>
      </div>`,
        )
        .join('')}
    </div>
    <p class="hint" style="margin:8px 0 0;">
      Creature types with a typal identity — each shown as its most-played Commander. Tap one to see
      all its Commanders.
    </p>`;
  live.querySelectorAll('.typal-tile').forEach((t) =>
    t.addEventListener('click', () => {
      state.browseTypal = t.dataset.tribe;
      render();
    }),
  );
}

async function loadBrowse() {
  const box = document.getElementById('browseResults');
  if (!box) return;
  if (!browseReady()) {
    box.innerHTML = '';
    return;
  }
  const key = browseKey();
  if (browseColorOnly() && state.browseSel.group) {
    box.innerHTML = '<div class="status"><div class="spinner"></div></div>';
    await loadColorStaples(key, state.browseSel.combo);
    if (box.isConnected && key === browseKey()) renderBrowseResults(key);
    return;
  }
  if (browseCommanderMode() && state.browseSel.combo) {
    loadLeaderPairs(
      key,
      state.browseSel.combo,
      !state.browseSel.tribe && state.browseSel.theme && state.browseSel.theme.indexOf('ed:') !== 0
        ? state.browseSel.theme
        : '',
    );
    const th = state.browseSel.theme;
    const tagSlug = state.browseSel.tribe
      ? state.browseSel.tribe
      : th && th !== 'typal'
        ? th.indexOf('ed:') === 0
          ? th.slice(3)
          : th
        : '';
    loadEdhrecDeckCounts(key, state.browseSel.combo, tagSlug);
  }
  // A cached EMPTY pool is a remembered failure, not an answer — treat it
  // as no cache at all, so the page reloads with its spinner instead of
  // rendering instant blankness for the rest of the session.
  const cachedPool = state.browseCache[key];
  if (cachedPool && (cachedPool.length || cachedPool._sections)) {
    renderBrowseResults(key);
    return;
  }
  if (cachedPool) delete state.browseCache[key];
  box.innerHTML = /* HTML */ `<div class="status"><div class="spinner"></div></div>`;
  const admiralMode = browseCommanderMode();
  const sel = state.browseSel;
  if (admiralMode && sel.theme === 'typal') {
    await loadTypal(box, key);
    return;
  }
  if (admiralMode && sel.tribe) {
    await loadEdhrecTypalBrowse(box, key, sel.tribe);
    return;
  }
  if (admiralMode && sel.theme && sel.theme.indexOf('ed:') === 0) {
    await loadEdhrecThemeBrowse(box, key, sel.theme.slice(3));
    return;
  }
  // Scryfall-native engine. Every theme maps to a bundle of Scryfall queries
  // (community function tags + oracle patterns); results sort by Scryfall's

  let filtered = null;
  const themeClause = sel.theme ? themeQueryClause(sel.theme, admiralMode) : '';
  const base = admiralMode
    ? 't:legendary t:creature'
    : (function () {
        const t = TYPE_CHIPS.find((c) => c.key === sel.type);
        return (t && t.clause) || '';
      })();
  const colClause = browseColorClause();
  const fullClause = [base, colClause, themeClause].filter(Boolean).join(' ');

  // ---- BLEND, fully parallel ----
  // The tag/text query and the curated-staples resolution launch TOGETHER, so
  // total wait ≈ the slower of the two, not their sum. Curated staples are
  // also cached per theme for the session — a colour change re-filters them
  // locally with zero requests.
  const curatedPromise =
    admiralMode && sel.theme
      ? (async () => {
          const names = CURATED_THEME_COMMANDERS[sel.theme] || [];
          if (!names.length) return [];
          state._curatedCache = state._curatedCache || {};
          if (!state._curatedCache[sel.theme]) {
            const ck = 'curated|' + sel.theme;
            state._curatedCache[sel.theme] = (async () => {
              const disk = await qdbGet(ck);
              if (disk && Date.now() - (disk.t || 0) < QCACHE_TTL && Array.isArray(disk.v))
                return disk.v;
              const cards = (await namesToLegalCards(names)).filter(
                (c) => isLegendary(c) && true && isNonlandFront(c),
              );
              if (cards.length) qdbSet(ck, cards);
              return cards;
            })();
          }
          return (await state._curatedCache[sel.theme]).filter((c) => !isBanned(c, 'commander'));
        })()
      : Promise.resolve([]);

  const [{ results, error }, curatedAll] = await Promise.all([
    searchAndVerifyLegal(fullClause, 'edhrec', 300, { format: 'commander' }),
    curatedPromise.catch(() => []),
  ]);
  if (key !== browseKey() || _inspTab !== 'commander' || !box.isConnected) return; // selection changed mid-flight
  let list = (results || []).filter((c) => !isBanned(c));
  if (admiralMode) list = list.filter((c) => isLegendary(c) && hasPowerToughness(c));

  const inColor = (curatedAll || []).filter((card) => colorSelectionAllows(card));
  if (inColor.length) {
    const seen = new Set(inColor.map((c) => c.name));
    list = inColor.concat(list.filter((c) => !seen.has(c.name)));
  }

  if (error && !list.length) {
    const l = document.getElementById('browseResults');
    if (l)
      l.innerHTML = /* HTML */ `<div class="error-note">
        Couldn't reach Scryfall. Check your connection and try again.
      </div>`;
    return;
  }
  filtered = list;
  filtered._complete = true;
  if (key !== browseKey()) return;
  state.browseCache[key] = filtered;
  renderBrowseResults(key);
}

/* Does the current color picker admit this card? Mirrors the query's color
   clause so curated seeds are held to the same standard. */
function colorSelectionAllows(card, sel = state.browseSel) {
  if (sel.combo) return colorIdentityExact(card, sel.combo);
  if (sel.count) {
    const n = (card.color_identity || []).length;
    if (sel.count === '45') return n >= 4;
    return n === parseInt(sel.count, 10);
  }
  return true; // any colors
}

function renderBrowseResults(key, keepScroll) {
  const box = document.getElementById('browseResults');
  if (!box) return;
  const pool = state.browseCache[key] || []; // live array — background waves keep growing it
  if (_inspTab !== 'commander' || key !== browseKey()) return;
  if (browseColorOnly() && state.browseSel.group) {
    const staples = state.browseCache[colorStaplesKey(key)];
    if (staples && !staples.then) renderBrowseGrid(box, key, staples[state.browseSel.group] || []);
    return;
  }
  if (pool._sections) {
    renderEdhrecSections(box, key, pool._sections);
    return;
  }
  const admiralMode = browseCommanderMode();
  const pairsApply = admiralMode && state.browseSel.combo;
  const pairs = pairsApply ? state.browseCache[pairsCacheKey(key)] : undefined;
  const pairsReady = Array.isArray(pairs);
  const pinned = null; // 1.7: the loose Inspiration page has no tie to any deck
  const wireOpts = {
    onCardTap: (c) =>
      admiralMode ? openCommanderReco(c) : openCardReco(c, null, state.browseSel.combo),
  };
  // Pairs status note — shown only while they can't be blended in yet.
  const pairNote = () => {
    if (!pairsApply) return;
    if (!pairsReady)
      box.insertAdjacentHTML(
        'beforeend',
        `<div class="status" style="margin:12px 0 10px;"><div class="spinner"></div></div>`,
      );
  };
  if (!pool.length && !(pairsReady && pairs.length)) {
    // While anything is still loading, hold the verdict: just the spinner.
    // The "nothing found" note only appears once the search truly finished.
    const stillLoading = !pool._complete || (pairsApply && !pairsReady);
    box.innerHTML = stillLoading
      ? `<div class="status" style="margin:12px 0 10px;"><div class="spinner"></div></div>`
      : `<div class="empty-note">No ${admiralMode ? 'single Commanders' : 'cards'} found for this combination — try loosening the theme or colors.</div>`;
    return;
  }
  const note =
    admiralMode && state.browseSel.theme
      ? `<p class="hint" style="margin:8px 0 0;">Commanders for this theme, most-played first.</p>`
      : '';
  const initial = box.querySelector('.sr-grid')?.childElementCount;
  box.innerHTML = '';
  // Two-commander pairs are treated like any other eligible commander: they
  // share one ranking with the singles. Order comes from EDHREC's own deck
  // counts for this colour combination whenever that page is available.
  if (pairsApply && pairsReady && pairs.length && pool._complete) {
    const edecksRaw = state.browseCache[edhrecDeckCountsKey(key)];
    const edecks = edecksRaw && typeof edecksRaw === 'object' ? edecksRaw : null;
    const merged = orderBrowseMerged(pool, pairs, edecks);
    const after = () => {
      wireResultButtons(pool, pinned, () => renderBrowseResults(key, true), wireOpts);
      wireMergedPairTiles(merged);
    };
    const mTile = (it, idx) => (it._pair ? pairTileHtml(it._pair, idx) : searchRowHtml(it));
    pagedGrid(box, merged, mTile, after, { initial });
    if (note) box.insertAdjacentHTML('beforeend', note);
    return;
  }
  const after = () => {
    wireResultButtons(pool, pinned, () => renderBrowseResults(key, true), wireOpts);
  };
  const streaming = !pool._complete;
  pagedGrid(box, pool, searchRowHtml, after, {
    initial,
    stream: streaming,
  });
  if (note) box.insertAdjacentHTML('beforeend', note);
  pairNote();
}

let publicDeckFilters = {};
let publicDeckSort = 'newest';
let publicDeckQuery = '';
function wirePublicDecks() {
  const box = document.getElementById('inspFeed');
  const grid = box.querySelector('.deck-grid');
  const sort = box.querySelector('.public-deck-order select');
  const sortButton = document.getElementById('publicDeckSortBtn');
  const input = document.getElementById('publicDeckQuery');
  const query = publicDeckQuery.trim();
  const filters = Object.entries(publicDeckFilters).filter(([,v])=>v);
  document.getElementById('bsChev').classList.toggle('active',filters.length>0);
  if (sortButton) {
    sortButton.onclick = () => openCardSortMenu(sortButton, [
      ['newest','desc','Newest first'], ['likes','desc','Most liked']
    ], publicDeckSort, 'desc', key => {
      publicDeckSort = key;
      const label = key === 'likes' ? 'Most liked' : 'Newest first';
      sortButton.querySelector('span').textContent = label;
      sortButton.setAttribute('aria-label', sortButton.title + ': ' + label);
      restart();
    });
  } else {
    sort.value = publicDeckSort;
    sort.parentElement.title = sort.selectedOptions[0].textContent;
    sort.parentElement.classList.toggle('active', publicDeckSort === 'likes');
    sort.onchange = () => { publicDeckSort = sort.value; restart(); };
  }
  const more = box.querySelector('[data-more]');
  let debounce;
  input.oninput = () => {
    publicDeckQuery = input.value;
    clearTimeout(debounce);
    debounce = setTimeout(restart, publicDeckQuery.trim() ? 230 : 0);
  };
  input.onkeydown = event => {
    if (event.key === 'Enter') { event.preventDefault(); input.blur(); restart(); }
  };
  function restart() {
    clearTimeout(debounce);
    if (!more.isConnected) return;
    observer.disconnect();
    grid.replaceChildren();
    const fresh = more.cloneNode(false);
    fresh.removeAttribute('aria-busy');
    more.replaceWith(fresh);
    wirePublicDecks();
    box.closest('.tab-viewport')?.scrollTo(0,0);
  }
  const seen = new Set();
  let cursor = '';
  let opening = null;
  const observer = (_inspObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) load();
    },
    { root: box.closest('.tab-viewport'), rootMargin: '0px 0px 300px' },
  ));

  async function open(deck, tile) {
    if (opening) return;
    opening = tile;
    tile.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch('/api/public-decks/' + encodeURIComponent(deck.id));
      if (!response.ok) {
        if (tile.isConnected && response.status === 404) {
          tile.remove();
          seen.delete(deck.id);
          if (!seen.size && !cursor) more.textContent = 'No public decks yet.';
          toast('This deck is no longer public.');
          return;
        }
        throw new Error('Unavailable');
      }
      const { payload } = await response.json();
      if (tile.isConnected && !state.overlayStack.length) openSharedDeck(payload, tile, null, deck.id.startsWith('mx-') ? null : deck);
    } catch {
      if (tile.isConnected) toast('Could not open this deck. Try again.');
    } finally {
      tile.removeAttribute('aria-busy');
      opening = null;
    }
  }

  async function load() {
    if (!more.isConnected || cursor === null || more.hasAttribute('aria-busy')) return;
    observer.unobserve(more);
    more.setAttribute('aria-busy', 'true');
    more.innerHTML =
      '<div class="status" role="status" aria-label="Loading decks"><div class="spinner"></div></div>';
    try {
      const params = new URLSearchParams();
      if (cursor) params.set('cursor', cursor);
      if (publicDeckSort === 'likes') params.set('sort','likes');
      for (const [key,value] of filters) params.set(key,value);
      if (query) params.set('q',query);
      const response = await fetch('/api/public-decks' + (params.size ? '?' + params : ''));
      if (!response.ok) throw new Error('Unavailable');
      const page = await response.json();
      if (!more.isConnected) return;
      for (const deck of page.decks) {
        if (seen.has(deck.id)) continue;
        seen.add(deck.id);
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'deck-tile library-tile public-deck';
        fillSharedDeckTile(
          tile,
          deck,
          (deck.id.startsWith('mx-') ? 'Moxfield · ' : '') + deck.author,
        );
        if (deck.likes != null) {
          const badge = document.createElement('span');
          badge.className = 'pg-like-total';
          badge.innerHTML = ICONS.heart + '<span>' + Number(deck.likes) + '</span>';
          badge.title = 'Likes';
          tile.querySelector('.deck-tile-title').append(badge);
        }
        tile.onclick = () => open(deck, tile);
        grid.append(tile);
      }
      cursor = page.next;
      more.textContent = !cursor && !seen.size ? (query || filters.length ? 'No matching public decks.' : 'No public decks yet.') : '';
      if (cursor) observer.observe(more);
    } catch {
      more.innerHTML =
        '<button type="button" class="ghost-btn edh-more">Could not load decks. Retry</button>';
      more.querySelector('button').onclick = load;
    } finally {
      more.removeAttribute('aria-busy');
    }
  }
  load();
}
