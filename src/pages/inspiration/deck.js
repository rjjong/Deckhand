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
      <select id="inspGroup" data-nsel="native" aria-label="Recommendation type"><option value="">All recommendations</option></select>
    </section>
    <section class="bs-row"><h2>Color</h2><div id="inspColor" class="deck-color-select"></div></section>
    <section class="bs-row"><h2>Themes</h2><select id="inspTheme" data-nsel="native" aria-label="Deck themes"></select></section>
  </div>`;
}

function fillInspThemes(d) {
  const menu = document.getElementById('inspTheme');
  if (!menu) return;
  const sel = state.inspireSel;
  const kinds = kindredNameSet();
  menu.replaceChildren(new Option('All themes', ''));
  for (const t of inspEdhThemes(d)) {
    const kind = t.k || kinds.has(String(t.label || '').toLowerCase());
    const option = new Option((kind ? 'Kindred · ' : '') + t.label, t.slug);
    option.dataset.type = kind ? 'kindred' : 'theme';
    menu.add(option);
  }
  menu.value = sel.theme || sel.kindred || '';
}

function wireDeckInspiration(d) {
  if (deckIsConstructed(d)) return loadDeckMeta(d);
  if (!d.admiral) return;
  const box = document.getElementById('inspireResults');
  box.selection = new Map();
  if (state.bsAdvOpen) {
    wireAdvancedPanel();
    fillInspThemes(d);
    const sel = state.inspireSel;
    document.getElementById('inspGroup').onchange = (event) => {
      sel.group = event.target.value;
      state._inspRepaint?.();
    };
    document.getElementById('inspTheme').onchange = (event) => {
      sel.kindred = sel.theme = sel.group = '';
      if (event.target.value)
        sel[event.target.selectedOptions[0].dataset.type] = event.target.value;
      loadInspiration(d);
    };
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

function renderInspEdh(d, entry, keepScroll, partial, okSet) {
  const box = document.getElementById('inspireResults');
  if (!box || !isDeckInspirationActive(d.id)) return;
  const sel = state.inspireSel;
  const pool = inspEdhFilter(d, entry.pool, okSet);
  const groups = edhGroupPool(pool, entry.sections || []);
  if (document.getElementById('inspGroup')) paintRecommendationFilters(pool, groups, sel, partial);
  const group = groups.find((g) => g.title === sel.group);
  let cards = (sel.group ? group?.cards || [] : pool).filter(
    (c) => !sel.color || colorIdentityExact(c, sel.color.toLowerCase()),
  );
  const headings = new Map();
  if (cardPanelEnabled()) {
    if (sel.sort) cards.sort(_lsCmp(sel.sort, sel.direction, _LS_CARD));
    if (sel.groupBy && sel.groupBy !== 'none') {
      cards = cardGroups(cards, sel.groupBy).flatMap(({ label, list }) => {
        headings.set(
          list[0],
          `<h2 class="section-label search-group-heading">${sel.groupBy === 'color' ? label : escapeHtml(label)} · ${list.length}</h2>`,
        );
        return list;
      });
    }
  }
  const visible = new Set(cards.map((c) => c.name));
  for (const name of box.selection.keys()) if (!visible.has(name)) box.selection.delete(name);
  const sc = pageScroller();
  const y = sc.scrollTop;
  const initial = box.querySelectorAll('.sr-tile').length;
  const refresh = () => {
    if (box.isConnected && state._inspRepaint === refresh)
      renderInspEdh(d, entry, true, partial, okSet);
  };
  state._inspRepaint = refresh;
  box.innerHTML = '';
  if (cards.length) {
    pagedGrid(
      box,
      cards,
      (c) => (headings.get(c) || '') + searchRowHtml(c, d, { noAdd: true }),
      (chunk) => {
        wireRecommendationSelection(box, cards, d, refresh);
        loadTilePrices(chunk);
      },
      { initial },
    );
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
  if (!cards.length) paintRecommendationSelection();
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
  colorMenu._dismiss?.();
  const closeColors = () => {
    if (state._localCsClose === closeColors) state._localCsClose = null;
    colorMenu._dismiss = null;
    drawColors(false);
  };
  const drawColors = (open = false) => {
    colorMenu.innerHTML = cselectHtml('deckIdentity', choices, sel.color || '', 'Any colors', {
      open,
    });
    colorMenu.querySelector('[data-cs]').onclick = (e) => {
      e.stopPropagation();
      if (open) return closeColors();
      colorMenu._dismiss = closeColors;
      state._localCsClose = closeColors;
      drawColors(true);
      csFitBrowsePanel();
    };
    colorMenu.querySelectorAll('[data-csopt]').forEach((option) => {
      option.onclick = (event) => {
        event.stopPropagation();
        state._localCsClose = null;
        sel.color = option.dataset.val;
        state._inspRepaint?.();
      };
    });
  };
  drawColors();
  groupMenu.replaceChildren(
    new Option('All recommendations', ''),
    ...groups.map((g) => new Option(g.title, g.title)),
  );
  groupMenu.value = sel.group || '';
  const group = groups.find((g) => g.title === sel.group);
  if (!group && sel.group && !partial) {
    groupMenu.add(new Option(sel.group, sel.group));
    groupMenu.value = sel.group;
  }
}
