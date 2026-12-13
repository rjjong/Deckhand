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
        <button id="goDecklistBtn">Go to Decklist</button>
      </div>
    </main>`;
  }
  const sel = state.inspireSel;
  // The menus hold THIS leader's own EDHREC themes and kindreds (the same
  // list its recommendations page shows); one pick at a time, as on EDHREC.
  const themes = inspEdhThemes(d);
  const ks = kindredNameSet();
  const isKin = (t) => !!t.k || ks.has(String(t.label || '').toLowerCase());
  const kinList = themes.filter(isKin),
    thList = themes.filter((t) => !isKin(t));
  return /* HTML */ ` <main>
    <div class="browse-selects">
      ${sel.theme ? '' : `<div class="bs-row">${cselectHtml('inspKindred', [{ v: '', l: trS('Kindred — none'), gen: '🐾' }].concat(kinList.map((t) => ({ v: t.slug, l: escapeHtml(t.label), art: inspSlugArt(t.slug, d) }))), sel.kindred || '', trS('Kindred — none'), { search: true, tiles: true })}</div>`}
      ${sel.kindred ? '' : `<div class="bs-row">${cselectHtml('inspTheme', [{ v: '', l: trS('Theme — none'), gen: '📜' }].concat(thList.map((t) => ({ v: t.slug, l: escapeHtml(t.label), art: inspSlugArt(t.slug, d) }))), sel.theme || '', trS('Theme — none'), { search: true, tiles: true })}</div>`}
    </div>
    <div id="inspireResults"></div>
  </main>`;
}

function wireDeckInspiration(d) {
  document
    .getElementById('goDecklistBtn')
    ?.addEventListener('click', () => selectDeckTab(d, 'list'));
  if (deckIsConstructed(d)) {
    loadDeckMeta(d);
    return;
  }
  if (!d.admiral) return;
  // Drop-up tiles: pull every stored art into the sync ready-map before a
  // panel can open; the FIRST hydration repaints an already-open panel once
  // (scroll preserved by csRerender). Fresh keys fill in lazily per tile.
  hydrateTileArtReady().then((did) => {
    try {
      if (did && isDeckInspirationActive() && state.openCSelect) csRerender();
    } catch (e) {}
  });
  // EDHREC serves one theme page at a time: picking a Kindred clears the
  // Theme and the other way round.
  _csHandlers.inspKindred = (v) => {
    state.inspireSel = { kindred: v || '', theme: '' };
    state._inspShown = {};
    repaintDeckInspiration();
  };
  _csHandlers.inspTheme = (v) => {
    state.inspireSel = { kindred: '', theme: v || '' };
    state._inspShown = {};
    repaintDeckInspiration();
  };
  wireCSelects();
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
  const inDeck = new Set(
    d.cards
      .map((c) => c.name)
      .concat(
        deckBoard(d, 'side').map((c) => c.name),
        deckBoard(d, 'maybe').map((c) => c.name),
      )
      .concat(deckLeaders(d).map((c) => c.name)),
  );
  return (pool || []).filter(
    (c) =>
      !inDeck.has(c.name) &&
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

/* The menus were drawn before this leader's theme list was known: draw the
   page once more now that it is (the pool keeps loading underneath). */
function inspThemesArrived(key) {
  const d = getDeck(state.inspireDeckId);
  if (!isDeckInspirationActive() || !d || !d.admiral || inspLeaderKey(d) !== key) return;
  if (state.openCSelect) return;
  if (
    document.querySelector('#inspKindred, [data-cs="inspKindred"]') &&
    state._inspMenusFor === key
  )
    return;
  state._inspMenusFor = key;
  const y = pageScroller().scrollTop;
  repaintDeckInspiration();
  pageScroller().scrollTo(0, y);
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
    entry = slug ? await inspEdhTheme(d, slug) : await inspEdhMain(d);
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

/* The \u2630 of deck Inspiration rides just above the Theme / Kindred menus
   (in the gap under the explanation) and, once those scroll out of view,
   sinks to a spot just above the bottom navigation. */
let _inspJumpBound = false,
  _safeBottomPx = null;

function placeInspJump() {
  const row = document.querySelector('.app > main .edh-jump-row.insp-jump');
  if (!row) return;
  if (_safeBottomPx === null) {
    try {
      const pr = document.createElement('div');
      pr.style.cssText =
        'position:fixed;left:0;bottom:0;width:1px;height:env(safe-area-inset-bottom);visibility:hidden;pointer-events:none;';
      document.body.appendChild(pr);
      _safeBottomPx = pr.offsetHeight || 0;
      pr.remove();
    } catch (e) {
      _safeBottomPx = 0;
    }
  }
  const navH =
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 66;
  let min = navH + 14 + _safeBottomPx;
  // 1.30: a page with the sticky search bar above the nav (Inspiration):
  // the burger rests just above that bar, never on it.
  const sbar = document.querySelector('.app > main > .searchbar');
  if (sbar) {
    const r = sbar.getBoundingClientRect();
    if (r.height && r.top < window.innerHeight)
      min = Math.max(min, window.innerHeight - r.top + 10);
  }
  const sel = document.querySelector('.app > main > .browse-selects');
  let b = min;
  if (sel) {
    const top = sel.getBoundingClientRect().top;
    if (top > 0) b = Math.max(min, window.innerHeight - top + 5);
  }
  row.style.bottom = Math.round(b) + 'px';
}

function bindInspJump() {
  placeInspJump();
  if (_inspJumpBound) return;
  _inspJumpBound = true;
  let raf = 0;
  const go = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      placeInspJump();
    });
  };
  window.addEventListener('scroll', go, { passive: true, capture: true });
  window.addEventListener('resize', go);
}

function renderInspEdh(d, entry, keepScroll, partial, okSet) {
  const box = document.getElementById('inspireResults');
  if (!box) return;
  if (okSet) entry._ok = okSet;
  const pool = inspEdhFilter(d, entry.pool, entry._ok || null);
  const fromFoot = pageScroller().scrollTop;
  state._inspRepaint = () => renderInspEdh(d, entry, true, partial);
  if (!pool.length) {
    box.innerHTML = /* HTML */ `<div class="empty-note">
      ${trS('Nothing left to recommend here — every pick is already in your deck.')}
    </div>`;
    if (!keepScroll) scrollToPageFoot();
    return;
  }
  // Keep the order of EDHREC's recommendation sections.
  const groups = edhGroupPool(pool, entry.sections || []).map((g) => ({
    title: trS(g.title),
    cards: g.cards,
  }));
  const CAP = 10;
  state._inspShown = state._inspShown || {};
  const shownOf = (g) => Math.min(g.cards.length, state._inspShown[g.title] || CAP);
  const shown = [];
  // Still streaming in: a spinner at the TOP, where the rest will appear.
  box.innerHTML =
    (partial ? `<div class="status"><div class="spinner"></div></div>` : '') +
    groups
      .map((g, i) => {
        const n = shownOf(g);
        const cards = g.cards.slice(0, n);
        shown.push(...cards);
        const content = `${g.cards.length > n ? `<button class="ghost-btn edh-more" data-si="${i}" style="width:100%;margin:0 0 6px;">${trS('More')}</button>` : ''}<div class="sr-grid">${cards.map((c) => searchRowHtml(c, d)).join('')}</div>`;
        return deckInspirationCategoryHtml(d, g, i, content);
      })
      .join('') +
    `<div class="edh-jump-row insp-jump"><button class="icon-btn edh-jump" id="inspJump" title="${trS('Jump to section')}">☰</button></div>`;
  bindInspJump();
  wireDeckInspirationCategories(box);
  document.getElementById('inspJump')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const items = groups.map((g, i) => ({
      label: g.title,
      fn: () => {
        jumpToDeckInspirationCategory(box, i);
      },
    }));
    openTileMenu(e.currentTarget, items);
  });
  box.querySelectorAll('.edh-more').forEach((btn) =>
    btn.addEventListener('click', () => {
      const g = groups[+btn.dataset.si];
      if (!g) return;
      state._inspShown[g.title] = shownOf(g) + 10;
      renderInspEdh(d, entry, true, partial);
    }),
  );
  wireResultButtons(shown, d, () => renderInspEdh(d, entry, true, partial));
  loadTilePrices(shown);
  if (keepScroll) pageScroller().scrollTo(0, fromFoot);
  else scrollToPageFoot();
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

/* Grouping for the deck-Inspiration list, factored out so the Node battery
   can test it. Display typing happens HERE, not via primaryTypeOf: that
   helper skips Land entirely (and lowercases for its scoring callers),
   which filed every land under a lowercase "Others" at the page FOOT and
   broke the Lands pin. Titles are proper plurals; Lands pin to the very
   TOP (never the headline), the biggest section ends at the page foot. */
function inspireGroups(display) {
  const PLUR = {
    Planeswalker: 'Planeswalkers',
    Creature: 'Creatures',
    Instant: 'Instants',
    Sorcery: 'Sorceries',
    Enchantment: 'Enchantments',
    Artifact: 'Artifacts',
    Battle: 'Battles',
    Land: 'Lands',
    Other: 'Others',
  };
  const dispType = (c) => {
    const tl = frontFace(c).type_line || '';
    for (const t of [
      'Planeswalker',
      'Creature',
      'Instant',
      'Sorcery',
      'Enchantment',
      'Artifact',
      'Battle',
      'Land',
    ]) {
      if (tl.includes(t)) return t;
    }
    return 'Other';
  };
  const byType = new Map();
  display.forEach((c) => {
    const t = dispType(c);
    if (!byType.has(t)) byType.set(t, []);
    byType.get(t).push(c);
  });
  let groups = Array.from(byType.entries())
    .sort((a, b) => b[1].length - a[1].length)
    .map(([t, cards]) => ({ title: PLUR[t], cards }));
  // Bottom-up: the biggest type ends at the page FOOT where reading starts;
  // Lands pin to the very TOP -- they are never the headline.
  const landsG = groups.filter((g) => g.title === 'Lands');
  groups = groups.filter((g) => g.title !== 'Lands');
  groups.reverse();
  return landsG.concat(groups);
}

function renderInspireFromCache(cacheKey, d, keepScroll) {
  const box = document.getElementById('inspireResults');
  if (!box || !isDeckInspirationActive(d.id)) return;
  const pool = state.inspireCache[cacheKey] || [];
  const inDeck = new Set(playingDeckCards(d).map((c) => c.name));
  const remaining = pool.filter((c) => !inDeck.has(c.name));
  // EDHREC popularity IS the order — the pool arrived sorted that way;
  // the old colour re-sort buried the most-played picks mid-list.
  const display = remaining.slice(0, 60);
  // Running low on unused recommendations for this category? Quietly fetch a
  // bigger pool in the background so adding cards keeps surfacing new ones
  // instead of just shrinking the list.
  if (remaining.length < 15 && !(state.inspireRefilling && state.inspireRefilling[cacheKey])) {
    refillInspireCache(cacheKey, d);
  }
  if (!display.length) {
    box.innerHTML = /* HTML */ `<div class="empty-note">
      Nothing left to recommend here — you've already added the top picks for this category. Try
      another one.
    </div>`;
    if (!keepScroll) scrollToPageFoot();
    return;
  }
  const edhNote = `<div style="text-align:center;margin:10px 0 0;"><p class="hint" style="margin:0 0 6px;">${trS("EDHREC play data didn't load — showing the app's own synergy picks.")}</p><button class="ghost-btn" id="inspRetryEdh" style="width:100%;">↻ ${trS('Try EDHREC again')}</button></div>`;
  const groups = inspireGroups(display).reverse();
  box.innerHTML =
    groups
      .map((g, i) => {
        const content = `<div class="sr-grid">${g.cards.map((c) => searchRowHtml(c, d)).join('')}</div>`;
        return deckInspirationCategoryHtml(d, g, i, content);
      })
      .join('') +
    `<div class="edh-jump-row insp-jump"><button class="icon-btn edh-jump" id="inspJump" title="${trS('Jump to section')}">☰</button></div>` +
    edhNote;
  bindInspJump();
  wireDeckInspirationCategories(box);
  document.getElementById('inspJump')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openTileMenu(
      e.currentTarget,
      groups.map((g, i) => ({
        label: g.title,
        fn: () => {
          jumpToDeckInspirationCategory(box, i);
        },
      })),
    );
  });
  document.getElementById('inspRetryEdh')?.addEventListener('click', () => {
    loadInspiration(d);
  });
  wireResultButtons(display, d, () => renderInspireFromCache(cacheKey, d, true));
  loadTilePrices(display); // every tile, not just the first 36
  if (!keepScroll) scrollToPageFoot();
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
