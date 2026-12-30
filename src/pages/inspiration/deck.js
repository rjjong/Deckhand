// pages / inspiration / deck

/* ---------------- INSPIRATION PAGE ---------------- */

function inspirationPageHtml(d) {
  if (deckIsConstructed(d)) return deckMetaPageHtml(d);
  // Each deck's recommendations start clean: type and theme selections never
  // carry over from the previous deck's session.
  if (state._inspireSelFor !== d.id) {
    // Both menus start EMPTY — an auto-detected theme was too often wrong
    // and quietly skewed the whole page. The person picks; the app follows.
    state.inspireSel = { kindred: '', theme: '' };
    state._inspireSelFor = d.id;
  }
  if (!d.admiral) {
    return /* HTML */ `<main>
      <div class="deck-title-row" style="margin-bottom:6px;">
        <div class="tb-titles"><div class="t2">${escapeHtml(d.name)}</div></div>
      </div>
      <div class="need-deck">
        <div class="anchor">${modeGlyph()}</div>
        <p>
          Appoint a Commander for <strong>${escapeHtml(d.name)}</strong> first — recommendations are
          built from its color identity.
        </p>
      </div>
    </main>`;
  }
  return '<main><div id="inspireResults"></div></main>';
}

function deckRecommendationFiltersHtml() {
  return `<div class="browse-selects inspiration-filter-list deck-reco-filters">
    <section class="bs-row"><h2>Recommendation type</h2>
      <div id="inspGroup"></div>
    </section>
    <section class="bs-row"><h2>Color</h2><div id="inspColor" class="deck-color-select"></div></section>
    <section class="bs-row"><h2>Themes</h2><div id="inspTheme"></div></section>
  </div>`;
}

function recommendationDropdown(menu, id, choices, value, onPick) {
  menu._dismiss?.();
  const close = () => {
    if (state._localCsClose === close) state._localCsClose = null;
    menu._dismiss = null;
    draw(false);
  };
  function draw(open) {
    menu.innerHTML = cselectHtml(id, choices, value, choices[0].l, {
      open,
      search: id === 'deckThemes' && 'trigger',
    });
    wireCsSearchRows(menu);
    menu.querySelector('[data-cs]').onclick = (e) => {
      e.stopPropagation();
      if (open) return close();
      state._localCsClose?.();
      menu._dismiss = state._localCsClose = close;
      draw(true);
      csFitFilterPanels();
    };
    menu.querySelectorAll('[data-csopt]').forEach((option) => {
      option.onclick = (e) => {
        e.stopPropagation();
        value = option.dataset.val;
        close();
        onPick(value);
      };
    });
  }
  draw(false);
}
function fillInspThemes(d) {
  const menu = document.getElementById('inspTheme');
  if (!menu) return;
  const sel = state.inspireSel;
  const kinds = kindredNameSet();
  const choices = [
    { v: '', l: 'All themes' },
    ...inspEdhThemes(d).map((t) => {
      const kind = t.k || kinds.has(String(t.label || '').toLowerCase());
      return { v: t.slug, l: escapeHtml((kind ? 'Kindred · ' : '') + t.label), kind };
    }),
  ];
  recommendationDropdown(menu, 'deckThemes', choices, sel.theme || sel.kindred || '', (value) => {
    sel.kindred = sel.theme = sel.group = '';
    if (value) sel[choices.find((c) => c.v === value)?.kind ? 'kindred' : 'theme'] = value;
    loadInspiration(d);
  });
}

function wireDeckInspiration(d) {
  if (deckIsConstructed(d)) return loadDeckMeta(d);
  if (!d.admiral) return;
  const box = document.getElementById('inspireResults');
  box.selection = new Map();
  if (state.bsAdvOpen) {
    wireAdvancedPanel();
    fillInspThemes(d);
  }
  loadInspiration(d);
}

/* ---- Deck Inspiration on EDHREC's full commander data --------------------
   The same source as a commander's recommendations page: every section
   EDHREC lists (New Cards, High Synergy, Top Cards, Game Changers, the type
   lists …), up to 400 cards, minus what the deck already holds, inside the
   deck's own format rules. A Theme or Kindred pick swaps in that theme's
   EDHREC page. */
function inspLeaderKey(d) {
  return recoCacheKey(d.admiral, d.partner);
}

function inspEdhThemes(d) {
  if (!d || !d.admiral) return [];
  const k = inspLeaderKey(d);
  const hit = (state._inspEdh || {})[k] || (state._recoCache || {})[k];
  return ((hit && hit.themes) || (state._inspThemes || {})[k] || []).slice();
}

/* A deck's view of an EDHREC pool: its colours, its format (legality and
   ban list), no leaders, nothing already in the main deck or maybeboard. */
function inspEdhFilter(d, pool, okSet) {
  const inDeck = new Set(playingDeckCards(d).map((c) => edhNameKey(c.name)));
  return (pool || []).filter(
    (c) =>
      !inDeck.has(edhNameKey(c.name)) &&
      colorIdentityOkDeck(c, d) &&
      !isBanned(c, d) &&
      (!okSet || okSet.has(c.name)),
  );
}

async function inspResolveNames(names, onFirst) {
  const rank = new Map(names.map((n, i) => [n, i]));
  const byRank = (a, b) =>
    (rank.has(a.name) ? rank.get(a.name) : 9999) - (rank.has(b.name) ? rank.get(b.name) : 9999);
  const lf = edhNamesLocalFirst(names, rank); // 1.4: the phone first
  const proms = chunkArr(lf.ask, 30).map((ch) =>
    searchAndVerifyLegal(
      '(' + ch.map((n) => exactNameClause(n)).join(' or ') + ')',
      'name',
      ch.length,
    ).catch(() => ({ results: [] })),
  );
  const seen = new Set(),
    got = [];
  lf.cards.forEach((c) => {
    seen.add(c.name);
    got.push(c);
  });
  const absorb = (r) =>
    (r.results || []).forEach((c) => {
      if (!seen.has(c.name)) {
        seen.add(c.name);
        got.push(c);
      }
    });
  if (!proms.length) {
    const all = got.sort(byRank);
    if (onFirst)
      try {
        onFirst(all.slice());
      } catch (e) {}
    return all;
  }
  absorb(await proms[0]);
  if (onFirst)
    try {
      onFirst(got.slice().sort(byRank));
    } catch (e) {}
  (await Promise.all(proms.slice(1))).forEach(absorb);
  return got.sort(byRank);
}

/* The leader's main EDHREC page, resolved once per session (and shared by
   every deck with that leader). A second caller waits on the same job. */
function inspEdhMain(d) {
  const key = inspLeaderKey(d);
  state._inspEdh = state._inspEdh || {};
  state._inspJobs = state._inspJobs || {};
  state._inspThemes = state._inspThemes || {};
  if (state._inspEdh[key]) return Promise.resolve(state._inspEdh[key]);
  if (state._inspJobs[key]) return state._inspJobs[key];
  const admiral = d.admiral,
    partner = d.partner || null;
  const job = (async () => {
    try {
      const page = partner
        ? await edhrecPairPage(admiral, partner)
        : await edhrecCommanderPage(admiral);
      const names = (page.names || []).slice(0, 400);
      if (names.length < 20) return null;
      state._inspThemes[key] = page.themes || [];
      try {
        mergeEdhrecTags(page.themes || []);
      } catch (e) {}
      inspThemesArrived(key);
      const notLeader = (c) => c.name !== admiral.name && (!partner || c.name !== partner.name);
      const pool = (
        await inspResolveNames(names, (first) => {
          state._inspPartial = state._inspPartial || {};
          state._inspPartial[key] = {
            pool: first.filter(notLeader),
            themes: page.themes || [],
            sections: page.sections || [],
          };
          inspPaintIfCurrent(key, '');
        })
      ).filter(notLeader);
      if (pool.length < 10) return null;
      const entry = {
        pool,
        themes: page.themes || [],
        sections: page.sections || [],
        stats: page.stats || null,
      };
      state._inspEdh[key] = entry;
      return entry;
    } catch (e) {
      return null;
    } finally {
      delete state._inspJobs[key];
      if (state._inspPartial) delete state._inspPartial[key];
    }
  })();
  state._inspJobs[key] = job;
  return job;
}

async function inspEdhTheme(d, slug) {
  const key = inspLeaderKey(d) + '/' + slug;
  state._inspEdhTheme = state._inspEdhTheme || {};
  if (state._inspEdhTheme[key]) return state._inspEdhTheme[key];
  try {
    const tp = d.partner
      ? await edhrecPairThemePage(d.admiral, d.partner, slug)
      : await edhrecThemePage(d.admiral, slug);
    const names = (tp.names || []).slice(0, 400);
    if (names.length < 8) return null;
    const pool = (await inspResolveNames(names)).filter(
      (c) => c.name !== d.admiral.name && (!d.partner || c.name !== d.partner.name),
    );
    if (pool.length < 8) return null;
    return (state._inspEdhTheme[key] = {
      pool,
      sections: tp.sections || [],
      stats: tp.stats || null,
    });
  } catch (e) {
    return null;
  }
}

// Only update the dropdown when the themes arrive. Replacing the list loses scroll position.
function inspThemesArrived(key) {
  const d = getDeck(state.inspireDeckId);
  if (!isDeckInspirationActive() || !d || !d.admiral || inspLeaderKey(d) !== key) return;
  fillInspThemes(d);
}

function inspPaintIfCurrent(key, slug) {
  const d = getDeck(state.inspireDeckId);
  if (!isDeckInspirationActive() || !d || !d.admiral || inspLeaderKey(d) !== key) return;
  const cur = state.inspireSel.kindred || state.inspireSel.theme || '';
  if (cur !== slug) return;
  const part = state._inspPartial && state._inspPartial[key];
  if (!slug && part && !state._inspEdh[key]) {
    renderInspEdh(d, part, state._inspPartialPainted === key, true);
    state._inspPartialPainted = key; // the full list, when it lands, keeps the reader's place
  }
}

let _inspSeq = 0;

async function loadInspiration(d) {
  const box = document.getElementById('inspireResults');
  if (!box) return;
  const { kindred, theme } = state.inspireSel;
  const slug = kindred || theme || '';
  const seq = ++_inspSeq;
  state._inspRepaint = null;
  const current = () =>
    seq === _inspSeq && isDeckInspirationActive(d.id) && document.getElementById('inspireResults');
  const key = inspLeaderKey(d);
  state._inspPartialPainted = null;
  const ready = slug ? (state._inspEdhTheme || {})[key + '/' + slug] : (state._inspEdh || {})[key];
  if (!ready)
    box.innerHTML = /* HTML */ `<div class="status">
      <div class="spinner"></div>
      ${slug ? trS('Charting themed recommendations…') : 'Charting recommendations…'}
    </div>`;
  let entry = null;
  try {
    entry = ready || (slug ? await inspEdhTheme(d, slug) : await inspEdhMain(d));
  } catch (e) {}
  if (!current()) return;
  if (entry) {
    // Other formats than Commander: every card passes that format's own

    const fmt = deckFormat(d);
    let ok = null;
    if (fmt !== 'commander') {
      const b2 = document.getElementById('inspireResults');
      if (b2 && !ready)
        b2.innerHTML = /* HTML */ `<div class="status">
          <div class="spinner"></div>
          Checking ${fmtLabelOf(fmt)} legality…
        </div>`;
      try {
        ok = await filterCardsByFormat(entry.pool, fmt);
      } catch (e) {
        ok = null;
      }
      if (!current()) return;
    }
    renderInspEdh(d, entry, state._inspPartialPainted === key, false, ok);
    state._inspPartialPainted = null;
    return;
  }
  if (slug) {
    toast(trS('No themed play data for this leader.'));
    state.inspireSel = { kindred: '', theme: '' };
    repaintDeckInspiration();
    return;
  }
  // EDHREC unreachable: the colour-wide Scryfall list, as before, with a way back.
  loadInspirationScryfall(d);
}

// Preserve EDHREC's order and overlapping lists. An explicit sort reorders
// the cards within each list, without changing its membership.
function deckRecommendationGroups(pool, groups, sel, hasSections) {
  const desktop = cardPanelEnabled();
  const by = (desktop && sel.groupBy) || 'edhrec';
  const compare = desktop && sel.sort && _lsCmp(sel.sort, sel.direction, _LS_CARD);
  const filter = (cards) => {
    const matches = cards.filter(c => !sel.color || colorIdentityExact(c, sel.color.toLowerCase()));
    return compare ? matches.sort(compare) : matches;
  };
  if (by === 'edhrec' && hasSections) {
    return groups.filter(g => !sel.group || g.title === sel.group)
      .map(g => ({ label: escapeHtml(g.title), list: filter(g.cards) }))
      .filter(g => g.list.length);
  }
  const list = filter(sel.group ? groups.find(g => g.title === sel.group)?.cards || [] : pool);
  if (by === 'none' || by === 'edhrec') return [{ label: '', list }];
  return cardGroups(list, by).map(g => ({
    label: by === 'color' ? g.label : escapeHtml(g.label), list: g.list,
  }));
}

function renderInspEdh(d, entry, keepScroll, partial, okSet) {
  const box = document.getElementById('inspireResults');
  if (!box || !isDeckInspirationActive(d.id)) return;
  const sel = state.inspireSel;
  const pool = inspEdhFilter(d, entry.pool, okSet);
  const groups = edhGroupPool(pool, (entry.sections || []).map(section =>
    section.header === 'Top Cards' ? { ...section, header: 'Popular' } : section));
  if (document.getElementById('inspGroup')) paintRecommendationFilters(pool, groups, sel, partial);
  const sections = deckRecommendationGroups(pool, groups, sel, entry.sections?.length);
  const cards = [...new Set(sections.flatMap(g => g.list))];
  const visible = new Set(cards.map((c) => c.name));
  for (const name of box.selection.keys()) if (!visible.has(name)) box.selection.delete(name);
  const sc = pageScroller();
  const y = sc.scrollTop;
  const closed = box.closedGroups ||= new Set();
  const depths = new Map();
  // A refresh can run between a click and the browser's queued toggle event.
  for (const section of box.querySelectorAll('.deck-inspiration-category')) {
    const label = section.groupLabel;
    if (section.open) closed.delete(label);
    else closed.add(label);
    depths.set(label, section.querySelector('.sr-grid')?.childElementCount);
  }
  const initial = box.querySelector(':scope > .sr-grid')?.childElementCount;
  const refresh = () => {
    if (box.isConnected && state._inspRepaint === refresh)
      renderInspEdh(d, entry, true, partial, okSet);
  };
  state._inspRepaint = refresh;
  box.innerHTML = '';
  if (cards.length) {
    // Wire only the section that received more tiles. Selection is shared
    // across the sections, including cards that appear in more than one.
    const wire = section => () => wireRecommendationSelection(section, box.selection, cards, d, refresh);
    for (const { label, list } of sections) {
      if (!label) {
        pagedGrid(box, list, searchRowHtml, wire(box), { initial });
        continue;
      }
      const section = document.createElement('details');
      section.className = 'edh-sec deck-inspiration-category';
      section.innerHTML = `<summary>
        <h2 class="section-label search-group-heading">${label}</h2>
        <span class="inspiration-category-count">${list.length}</span>
        <span class="inspiration-category-chevron" aria-hidden="true">${ICONS.chevRight}</span>
      </summary><div class="inspiration-category-body"></div>`;
      const body = section.lastElementChild;
      wireCategorySummary(section);
      section.groupLabel = label;
      box.appendChild(section);
      const show = () => {
        if (section.isConnected && section.open && !body.firstElementChild)
          pagedGrid(body, list, searchRowHtml, wire(body), { pageSize: 10, initial: depths.get(label) });
      };
      section.open = !closed.has(label);
      if (section.open) show();
      section.ontoggle = show;
    }
  } else if (!partial)
    box.innerHTML = '<div class="empty-note">No new cards match these filters.</div>';
  if (partial)
    box.insertAdjacentHTML('beforeend', '<div class="status"><div class="spinner"></div></div>');
  if (entry.fallback) {
    box.insertAdjacentHTML(
      'beforeend',
      '<button class="ghost-btn" id="inspRetryEdh">Try EDHREC again</button>',
    );
    box.querySelector('#inspRetryEdh').onclick = () => loadInspiration(d);
  }
  paintRecommendationSelection();
  if (keepScroll) sc.scrollTop = y;
}

function inspireClause(d) {
  const sel = state.inspireSel;
  const parts = [];
  // A kindred is a THEME, not a type filter: the tribe itself OR any card
  // that names the tribe (lords, payoffs, tribal lands) — so the page keeps
  // all its categories instead of collapsing into one creature list.
  if (sel.kindred) parts.push(`(t:"${sel.kindred}" or o:"${sel.kindred}")`);
  const th = BROWSE_THEMES.find((c) => c.key === sel.theme);
  if (th) parts.push(th.clause);
  parts.push(idClauseForDeck(d));
  return parts.join(' ');
}

function inspireCacheKey(d) {
  return d.id + ':' + (state.inspireSel.kindred || '-') + ':' + (state.inspireSel.theme || '-');
}

async function loadInspirationScryfall(d) {
  const box = document.getElementById('inspireResults');
  const cacheKey = inspireCacheKey(d);
  if (state.inspireCache[cacheKey]) {
    renderInspireFromCache(cacheKey, d);
    return;
  }
  box.innerHTML = /* HTML */ `<div class="status"><div class="spinner"></div></div>`;
  const clause = inspireClause(d);
  // Fetch a larger pool than we display: when a card gets added to the deck
  // we filter it out and reveal the next one from this same pool instantly,
  // with no extra network round-trip.
  const { results, error } = await searchAndVerifyLegal(clause, 'edhrec', 100, {
    format: deckFormat(d),
  });
  if (!isDeckInspirationActive(d.id)) return;
  if (cacheKey !== inspireCacheKey(d)) return; // selection changed mid-flight
  if (error) {
    const b = document.getElementById('inspireResults');
    if (b)
      b.innerHTML = /* HTML */ `<div class="error-note">
        Couldn't reach Scryfall. Check your connection and try again.
      </div>`;
    return;
  }
  const filtered = results.filter(
    (c) => !isBanned(c, d) && !deckLeaders(d).some((L) => L.name === c.name),
  );
  state.inspireCache[cacheKey] = filtered;
  renderInspireFromCache(cacheKey, d);
}

function renderInspireFromCache(cacheKey, d, keepScroll) {
  const pool = state.inspireCache[cacheKey] || [];
  renderInspEdh(d, { pool, fallback: true }, keepScroll);
  if (inspEdhFilter(d, pool).length < 15 && !state.inspireRefilling?.[cacheKey])
    refillInspireCache(cacheKey, d);
}

async function refillInspireCache(cacheKey, d) {
  if (!state.inspireRefilling) state.inspireRefilling = {};
  state.inspireRefilling[cacheKey] = true;
  try {
    const clause = inspireClause(d);
    const { results, error } = await searchAndVerifyLegal(clause, 'edhrec', 180, {
      format: deckFormat(d),
    });
    if (!error) {
      const filtered = results.filter(
        (c) => !isBanned(c, d) && !deckLeaders(d).some((L) => L.name === c.name),
      );
      // A background refill must not discard usable suggestions or reset the
      // current section when the provider returns an empty or smaller pool.
      const inDeck = new Set(playingDeckCards(d).map((card) => card.name));
      const available = (cards) => cards.filter((card) => !inDeck.has(card.name)).length;
      if (available(filtered) <= available(state.inspireCache[cacheKey] || [])) return;
      state.inspireCache[cacheKey] = filtered;
      if (
        isDeckInspirationActive() &&
        state.inspireDeckId === d.id &&
        cacheKey === inspireCacheKey(d)
      ) {
        renderInspireFromCache(cacheKey, d, true);
      }
    }
  } finally {
    state.inspireRefilling[cacheKey] = false;
  }
}

const COLOR_COUNTS = [
  { key: '', label: 'Any number of colors', clause: '' },
  { key: '1', label: 'Monocolored', clause: 'c=1' },
  { key: '2', label: '2 colors', clause: 'c=2' },
  { key: '3', label: '3 colors', clause: 'c=3' },
  { key: '45', label: '4 & 5 colors', clause: 'c>=4' },
];

function paintRecommendationFilters(pool, groups, sel, partial) {
  const groupMenu = document.getElementById('inspGroup');
  const colorMenu = document.getElementById('inspColor');
  const colors = new Map([['', 'Any colors']]);
  const labels = Object.values(COLOR_COMBOS).flat();
  for (const card of pool) {
    const id = WUBRG_ORDER.filter((k) => card.color_identity?.includes(k)).join('') || 'C';
    if (!colors.has(id)) {
      const match = labels.find((c) => colorIdentityExact(card, c.key));
      colors.set(id, match?.label || id);
    }
  }
  if (sel.color && !colors.has(sel.color)) colors.set(sel.color, sel.color);
  const choices = Array.from(colors, ([v, l]) => ({ v, l, icons: v ? manaRowSvg(v, 16) : '' }));
  recommendationDropdown(colorMenu, 'deckIdentity', choices, sel.color || '', (value) => {
    sel.color = value;
    state._inspRepaint?.();
  });
  const types = [
    { v: '', l: 'All recommendations' },
    ...groups.map((g) => ({ v: g.title, l: escapeHtml(g.title) })),
  ];
  if (sel.group && !partial && !types.some((t) => t.v === sel.group))
    types.push({ v: sel.group, l: escapeHtml(sel.group) });
  recommendationDropdown(groupMenu, 'deckGroup', types, sel.group || '', (value) => {
    sel.group = value;
    state._inspRepaint?.();
  });
}
