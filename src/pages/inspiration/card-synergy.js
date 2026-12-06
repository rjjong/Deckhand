// pages / inspiration / card-synergy

/* ---------------- CARD SYNERGY ("played with") ----------------
   The ✦ button on any card opens an EDHREC-style view: the card on top, and
   below it the most-played legal cards that share its themes and fit its
   colors. Themes are detected from the card's own text against our theme
   catalog (lifegain, tutors-adjacent draw, protection, and so on), then
   Scryfall ranks the matches by EDHREC play data. */
function themeMatchesCard(theme, card) {
  const faces = card.card_faces && card.card_faces.length ? card.card_faces : [card];
  const text = faces
    .map((f) => (f.oracle_text || '') + ' ' + (f.type_line || ''))
    .join(' ')
    .toLowerCase();
  const kwSet = new Set((card.keywords || []).map((k) => k.toLowerCase()));
  const quoted = Array.from(theme.clause.matchAll(/o:"([^"]+)"/g)).map((m) =>
    m[1].toLowerCase().replace(/\'/g, "'"),
  );
  const kws = Array.from(theme.clause.matchAll(/kw:(\w+)/g)).map((m) => m[1].toLowerCase());
  const types = Array.from(theme.clause.matchAll(/t:(\w+)/g)).map((m) => m[1].toLowerCase());
  return (
    quoted.some((q) => text.includes(q)) ||
    kws.some((k) => kwSet.has(k) || text.includes(k)) ||
    types.some((t) => text.includes(t))
  );
}

function detectCardThemes(card) {
  return BROWSE_THEMES.filter((t) => themeMatchesCard(t, card)).slice(0, 4);
}

function openCardReco(card, forDeck, comboKey) {
  // 1.8: recommendations for the CARD itself; 1.9: opened from a deck's card
  // sheet they stay inside that deck's colour identity -- only its colours,
  // nothing else of the deck. Adding goes through the pick button.
  comboKey = null;
  if (forDeck && !deckLeaders(forDeck).length) forDeck = null;
  const combo = comboKey
    ? Object.values(COLOR_COMBOS)
        .flat()
        .find((c) => c.key === comboKey) || null
    : null;
  let el = document.getElementById('cardRecoOverlay');
  if (!el) {
    el = document.createElement('div');
    el.className = 'overlay';
    el.id = 'cardRecoOverlay';
  }
  document.body.appendChild(el); // (re)append — a reused overlay must rise above ones opened after it
  pushOverlay('cardReco', () => {
    document.getElementById('cardRecoOverlay')?.remove();
  });
  const themes = detectCardThemes(card);

  const scope = combo
    ? `within ${combo.label} colors`
    : forDeck && forDeck.admiral
      ? `within ${forDeck.admiral.name}'s colors`
      : 'any colors';
  // The real app navigation at the foot, back button included -- like every
  // other sub-page. The old top bar's second line now sits under the card.
  el.innerHTML = /* HTML */ `<div class="overlay-inner">
    ${overlayCapHtml('Played with ' + card.name)}
    <main>
      <div class="tag-focus-row" id="crTagRow" hidden></div>
      <div class="reco-admiral">
        <img
          class="${wbClass(card)}"
          src="${cardImageLarge(card)}"
          id="crImg"
          alt="${escapeHtml(card.name)}"
        />
        <div class="ra-nm">${escapeHtml(card.name)}</div>
        <div class="ra-sub">${escapeHtml(frontFace(card).type_line || '')}</div>
        ${deckColorNoteHtml(forDeck)}
      </div>
      <div id="crBody">
        <div class="status"><div class="spinner"></div></div>
      </div>
    </main>
    ${overlayNavHtml()}
  </div>`;
  wireOverlayNav(el);
  document
    .getElementById('crImg')
    .addEventListener('click', () => showCardPreview(card, cardImageLarge(card)));
  loadCardReco(card, themes, forDeck || null, comboKey || null);
}

async function loadCardReco(card, themes, forDeck, comboKey) {
  // Synergy from Scryfall: we read the card's OWN function tags (what it does)
  // and find other cards that share those roles/themes, ranked by EDHREC
  // popularity via order:edhrec. The chosen colors set the ceiling — the
  // picked combination (id<=) or, from older paths, a deck's identity.
  const idClause = comboKey
    ? comboKey === 'c'
      ? 'id=c'
      : 'id<=' + comboKey
    : forDeck && forDeck.admiral
      ? idClauseForDeck(forDeck)
      : '';
  // 1) detect this card's function tags
  const tagMap = await detectOtagsForCards([card]);
  const cardTags = tagMap[card.name] || [];
  // 1.25: the tag focus drop-up under the card
  {
    const ov = document.getElementById('cardRecoOverlay');
    if (ov) ov._crCtx = { idClause, pool: (ov._crCtx && ov._crCtx.pool) || null };
    tagFocusRowFill('crTagRow', 'crTagSel', cardTags, (t) => {
      if (t) cardRecoFocus(card, forDeck, comboKey, t);
      else loadCardReco(card, themes, forDeck, comboKey);
    });
  }
  const themeParts = themes && themes.length ? themes.map((t) => t.clause) : [];
  // 2) build a synergy clause: shares a tag OR shares a theme pattern
  const signalParts = cardTags.map((t) => 'otag:' + t).concat(themeParts);
  let pool = [];
  if (signalParts.length) {
    const clause = ['(' + signalParts.join(' or ') + ')', idClause].filter(Boolean).join(' ');
    const { results } = await searchAndVerifyLegal(clause, 'edhrec', 200);
    pool = (results || []).filter((c) => !isBanned(c) && c.name !== card.name);
  }
  // 3) fallback: colour-matched format staples by popularity
  if (pool.length < 6) {
    const { results, error } = await searchAndVerifyLegal(idClause, 'edhrec', 200);
    const errBox = document.getElementById('crBody');
    if (!errBox) return;
    if (error && !pool.length) {
      errBox.innerHTML = /* HTML */ `<div class="error-note">
        Couldn't reach Scryfall. Check your connection and try again.
      </div>`;
      return;
    }
    const seen = new Set(pool.map((c) => c.name));
    (results || [])
      .filter((c) => !isBanned(c) && c.name !== card.name && !seen.has(c.name))
      .forEach((c) => pool.push(c));
  }
  pool = pool.slice(0, 150);
  // EDHREC's own page for this card: its card lists (not the commander
  // lists) become the sections, in the colours this page is limited to.
  let edhSecs = [];
  try {
    const data = await edhrecFetchJson('/pages/cards/' + edhrecSlug(card.name) + '.json');
    edhSecs = edhrecSectionsFrom(data).filter((x) => !/commander/i.test(x.header));
  } catch (e) {}
  if (edhSecs.length && edhSecs.reduce((n, x) => n + x.names.length, 0) >= 12) {
    const idSet = comboKey
      ? new Set(comboKey === 'c' ? [] : comboKey.toUpperCase().split(''))
      : forDeck && forDeck.admiral
        ? new Set(deckLeaders(forDeck).flatMap((x) => x.color_identity || []))
        : null;
    const keepE = (c) =>
      !isBanned(c) &&
      c.name !== card.name &&
      (!idSet || (c.color_identity || []).every((x) => idSet.has(x)));
    const all = [];
    const seenN = new Set();
    edhSecs.forEach((x) =>
      x.names.forEach((n) => {
        if (!seenN.has(n)) {
          seenN.add(n);
          all.push(n);
        }
      }),
    );
    try {
      const got = await resolveEdhrecNames(all.slice(0, 300), keepE);
      if (got.length >= 6) pool = got;
      else edhSecs = [];
    } catch (e) {
      edhSecs = [];
    }
  } else edhSecs = [];
  const box = document.getElementById('crBody');
  if (!box) return; // overlay closed meanwhile
  {
    const ov = document.getElementById('cardRecoOverlay');
    if (ov && ov._crCtx) ov._crCtx.pool = pool;
  }
  if (document.getElementById('crTagSel')?.value) return; // 1.25: a tag focus took over meanwhile
  if (!pool.length) {
    box.innerHTML = /* HTML */ `<div class="empty-note">
      No recommendations found for this card.
    </div>`;
    return;
  }
  const roleTxt = cardTags.length
    ? ` — sharing its role${cardTags.length > 1 ? 's' : ''} (${cardTags.slice(0, 3).map(escapeHtml).join(', ')})`
    : '';
  box.innerHTML = /* HTML */ `<p class="hint" style="margin:0 0 4px;text-align:center;">
    Cards that play well with ${escapeHtml(card.name)}${edhSecs.length ? '' : roleTxt}, most-played
    first.
  </p>`;
  const groups = edhGroupPool(pool, edhSecs).map((g) => ({ title: trS(g.title), cards: g.cards }));
  const rewire = () => {
    const t = document.getElementById('crTagSel')?.value;
    if (t) cardRecoFocus(card, forDeck, comboKey, t);
    else loadCardReco(card, themes, forDeck, comboKey);
  };
  const crEl = box.closest('.overlay');
  if (groups.length < 2) {
    pagedGrid(
      box,
      pool,
      (c) => searchRowHtml(c, forDeck || null),
      (chunk) => {
        wireResultButtons(pool, forDeck || null, rewire);
        wireOverlayPick(crEl, box, pool);
        loadTilePrices(chunk);
      },
    );
    return;
  }
  // Keep EDHREC's section order and put each heading above its cards.
  const CAP = 12;
  const secHtml = (g, i) =>
    `<div class="edh-sec" data-csec="${i}"><div class="section-label" style="margin-top:14px;">${escapeHtml(g.title)}</div>${g.cards.length > CAP ? `<button class="ghost-btn edh-more" data-csec="${i}" style="width:100%;margin:0 0 6px;">${trS('More')}</button>` : ''}<div class="sr-grid" data-csg="${i}">${g.cards
      .slice(0, CAP)
      .map((c) => searchRowHtml(c, forDeck || null))
      .join('')}</div></div>`;
  box.insertAdjacentHTML(
    'beforeend',
    groups.map(secHtml).join('') +
      `<div class="edh-jump-row insp-jump"><button class="icon-btn edh-jump" id="crJump" title="${trS('Jump to section')}">☰</button></div>`,
  );
  wireResultButtons(pool, forDeck || null, rewire);
  wireOverlayPick(crEl, box, pool); // 1.8
  loadTilePrices(groups.flatMap((g) => g.cards.slice(0, CAP))); // every shown tile (bottom-up: the first section is drawn last)
  box.querySelectorAll('.edh-more[data-csec]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const g = groups[+btn.dataset.csec];
      const gr = box.querySelector(`.sr-grid[data-csg="${btn.dataset.csec}"]`);
      if (!g || !gr) return;
      const have = gr.children.length,
        next = Math.min(g.cards.length, have + CAP);
      gr.insertAdjacentHTML(
        'beforeend',
        g.cards
          .slice(have, next)
          .map((c) => searchRowHtml(c, forDeck || null))
          .join(''),
      );
      wireResultButtons(pool, forDeck || null, rewire);
      wireOverlayPick(crEl, box, pool);
      loadTilePrices(g.cards.slice(have, next));
      if (next >= g.cards.length) btn.remove();
    }),
  );
  document.getElementById('crJump')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openTileMenu(
      e.currentTarget,
      groups.map((g, i) => ({
        label: g.title,
        fn: () => {
          box
            .querySelector(`.edh-sec[data-csec="${i}"]`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
      })),
    );
  });
}

/* 1.25: Recommendations focused on ONE of the card's function tags: cards
   played with it that do that job first, then the most-played cards with
   that function, in the same colours. */
async function cardRecoFocus(card, forDeck, comboKey, tag) {
  const ov = document.getElementById('cardRecoOverlay');
  const box = document.getElementById('crBody');
  if (!ov || !box) return;
  const ctx = ov._crCtx || {};
  box.innerHTML = '<div class="status"><div class="spinner"></div></div>';
  const first = (ctx.pool || []).filter((c) => {
    try {
      const l = localTagSetSync(c);
      return !!(l && l.has(tag));
    } catch (e) {
      return false;
    }
  });
  let rest = [];
  try {
    const { results } = await searchAndVerifyLegal(
      ['otag:' + tag, ctx.idClause || ''].filter(Boolean).join(' '),
      'edhrec',
      120,
    );
    rest = (results || []).filter((c) => !isBanned(c) && c.name !== card.name);
  } catch (e) {}
  if ((document.getElementById('crTagSel')?.value || '') !== tag) return; // another pick meanwhile
  const b2 = document.getElementById('crBody');
  if (!b2) return;
  const seen = new Set(),
    pool = [];
  first.concat(rest).forEach((c) => {
    if (c && !seen.has(c.name)) {
      seen.add(c.name);
      pool.push(c);
    }
  });

  if (!pool.length) {
    b2.innerHTML = /* HTML */ `<div class="empty-note">
      ${'No cards found for this function.'}
    </div>`;
    return;
  }
  b2.innerHTML = /* HTML */ `<p class="hint" style="margin:0 0 4px;text-align:center;">
    ${'Focused on'}
    <b>${escapeHtml(otagLabel(tag))}</b
    >${first.length ? ' — cards played with ' + escapeHtml(card.name) + ' first' : ''}.
  </p>`;
  const crEl = b2.closest('.overlay');
  const rewire = () => cardRecoFocus(card, forDeck, comboKey, tag);
  pagedGrid(
    b2,
    pool,
    (c) => searchRowHtml(c, forDeck || null),
    (chunk) => {
      wireResultButtons(pool, forDeck || null, rewire);
      wireOverlayPick(crEl, b2, pool);
      loadTilePrices(chunk);
    },
  );
}

function primaryTypeOf(card) {
  const tl = frontFace(card).type_line || '';
  for (const t of [
    'Planeswalker',
    'Creature',
    'Instant',
    'Sorcery',
    'Enchantment',
    'Artifact',
    'Battle',
  ]) {
    if (tl.includes(t)) return t.toLowerCase();
  }
  return '';
}

/* The euro a card's TILE will actually display: remembered printing first,
   then the shown printing's own price, then the cheap cache. One ladder,
   shared by every price gate, so no cap can ever disagree with the screen. */
function shownEurOf(x) {
  try {
    const pp = printPrefFor(x);
    if (pp && pp.p != null && isFinite(pp.p)) return pp.p;
  } catch (e) {}
  const e = printEur(x);
  if (e != null) return e;
  const hit = state.priceCache && x && state.priceCache[x.name];
  if (hit && typeof hit.v === 'number' && isFinite(hit.v)) return hit.v;
  return null;
}

/* The Stef-approved full tag catalog (~170): the weekly Action gathers
   memberships for ALL of these; the picker's catalog shelf, the ⚙
   recommendations and Similar Cards use the stored tags.
   Dead slugs cost one weekly request and self-report as "→ 0 cards". */
const BUDGET_OTAGS = [
  'removal',
  'creature-removal',
  'artifact-removal',
  'enchantment-removal',
  'planeswalker-removal',
  'spot-removal',
  'boardwipe',
  'edict',
  'bounce',
  'tuck',
  'bite',
  'burn',
  'counterspell',
  'threaten',
  'sacrifice-outlet',
  'stifle',
  'ramp',
  'mana-rock',
  'mana-dork',
  'ritual',
  'land-ramp',
  'mana-doubler',
  'mana-sink',
  'untapper',
  'lands-matter',
  'cheat-into-play',
  'draw',
  'cantrip',
  'card-advantage',
  'wheel',
  'impulse',
  'rummage',
  'tutor',
  'peek',
  'draw-engine',
  'mill',
  'self-mill',
  'discard',
  'reanimate',
  'recursion',
  'regrowth',
  'graveyard-hate',
  'token-doubler',
  'anthem',
  'overrun',
  'counters-matter',
  'counter-doubler',
  'protection',
  'fog',
  'prevent-damage',
  'lifegain',
  'tax',
  'hatebear',
  'silence',
  'rule-of-law',
  'pillowfort',
  'damage-doubler',
  'extra-combat',
  'extra-attack',
  'evasion',
  'unblockable',
  'lure',
  'attack-trigger',
  'combat-trick',
  'blink',
  'flicker',
  'clone',
  'copy-spell',
  'copy-permanent',
  'copy-trigger',
  'death-trigger',
  'cast-trigger',
  'group-hug',
  'group-slug',
  'voting',
  'donate',
  'extra-turn',
  'removal-exile',
  'removal-fight',
  'removal-sacrifice',
  'removal-toughness',
  'removal-land',
  'removal-permanent',
  'mass-land-denial',
  'mass-shrink',
  'theft',
  'theft-permanent',
  'repeatable-token-generator',
  'repeatable-creature-tokens',
  'repeatable-artifact-tokens',
  'repeatable-treasures',
  'repeatable-clues',
  'repeatable-food',
  'repeatable-blood',
  'repeatable-gold',
  'affinity-for-tokens',
  'creates-token-of-a-card',
  'counter-fuel',
  'counter-fuel-pt',
  'counter-fuel-any',
  'counter-fuel-energy',
  'counter-fuel-loyalty',
  'tutor-creature',
  'tutor-artifact',
  'tutor-land',
  'tutor-enchantment',
  'tutor-instant',
  'tutor-sorcery',
  'tutor-planeswalker',
  'tutor-battle',
  'tutor-legendary',
  'tutor-color',
  'gives-flying',
  'gives-haste',
  'gives-trample',
  'gives-deathtouch',
  'gives-lifelink',
  'gives-menace',
  'gives-hexproof',
  'gives-indestructible',
  'gives-first-strike',
  'gives-double-strike',
  'gives-vigilance',
  'gives-flash',
  'gives-evasion',
  'gives-unblockable',
  'gives-protection',
  'gives-reach',
  'repeatable-draw',
  'repeatable-card-advantage',
  'repeatable-impulse',
  'repeatable-loot',
  'repeatable-rummage',
  'draw-matters',
  'draw-to-seven',
  'discard-outlet',
  'discard-symmetrical',
  'discard-matters',
  'brainstorm',
  'mana-fix',
  'mana-filter',
  'mana-increaser',
  'mana-producer',
  'mana-storage',
  'utility-land',
  'cost-reducer',
  'cost-reducer-instant-sorcery',
  'cost-reducer-creature',
  'cost-reducer-artifact',
  'free-cast-another',
  'extra-land',
  'extra-untap',
  'extra-combat-phase',
  'extra-draw-step',
  'mana-value-matters',
  'mass-reanimation',
  'reanimate-creature',
  'reanimate-from-any',
  'leaving-graveyard-matters',
  'castable-from-graveyard',
  'sacrifice-matters',
  'opponent-sacrifices',
  'opponent-sacrifice-matters',
  'mutual-sacrifice',
  'free-sacrifice-outlet',
  'repeatable-sacrifice-outlet',
  'opponent-loses-life',
  'life-loss-matters',
  'lifegain-matters',
  'opponent-lifegain',
  'cards-in-exile-matter',
  'castable-from-exile',
  'storm-like',
  'storm-count-matters',
  'magecraft',
  'landfall',
  'land-count-matters',
  'hand-size-matters',
  'monarch-matters',
  'sacrifice-outlet-creature',
  'sacrifice-outlet-artifact',
  'alternate-win-condition',
  'lose-trigger',
  'prevents-win-loss',
];

/* Live probing (cards newer than the weekly file) stays on the core 17 —
   probing 170 tags per unknown card would resurrect the convoy tenfold. */
const CORE_OTAGS = [
  'removal',
  'boardwipe',
  'counterspell',
  'ramp',
  'tutor',
  'burn',
  'lifegain',
  'mill',
  'discard',
  'draw',
  'reanimate',
  'protection',
  'sacrifice-outlet',
  'graveyard-hate',
  'peek',
];
// the living probe core — dead slugs earn no requests
/* 1.25 Tag focus: a drop-up under the card on Similar cards and on a card's
   Recommendations, listing the card's own function tags. Picking one makes
   the page suggest cards for that one job. */
function otagLabel(t) {
  return (
    BUDGET_TAG_LABELS[t] ||
    String(t)
      .replace(/-/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
  );
}

function tagFocusRowFill(rowId, selId, tags, onPick) {
  const row = document.getElementById(rowId);
  if (!row) return;
  if (!tags || !tags.length) {
    row.hidden = true;
    row.innerHTML = '';
    return;
  }

  const cur = document.getElementById(selId)?.value || '';
  row.innerHTML = /* HTML */ `<span class="tf-lbl">${'Focus'}</span
    ><select id="${selId}">
      <option value="">${'All functions'}</option>
      ${tags
        .map(
          (t) =>
            `<option value="${escapeHtml(t)}"${t === cur ? ' selected' : ''}>${escapeHtml(otagLabel(t))}</option>`,
        )
        .join('')}
    </select>`;
  row.hidden = false;
  row.querySelector('select').addEventListener('change', (e) => onPick(e.target.value || ''));
}

const BUDGET_TAG_LABELS = {
  removal: 'Removal',
  boardwipe: 'Board Wipe',
  counterspell: 'Counterspell',
  ramp: 'Ramp',
  tutor: 'Tutor',
  burn: 'Burn',
  lifegain: 'Lifegain',
  mill: 'Mill',
  discard: 'Discard',
  draw: 'Card Draw',
  reanimate: 'Reanimation',
  protection: 'Protection',
  'token-generator': 'Tokens',
  'sacrifice-outlet': 'Sac Outlet',
  'graveyard-hate': 'Grave Hate',
  redirect: 'Redirect',
  peek: 'Peek',
};

/* Oracle tags are near-static (Tagger curates functions, not prices), so the
   per-card tag map persists for a week. It's a few kilobytes of names and
   short strings — parsed lazily on first use, written debounced, invisible to
   boot time and to every other feature. */
const OTAG_TTL = 7 * 24 * 3600 * 1000;

let _otagSaveT = null;

function loadOtagCache() {
  if (state._otagCache) return state._otagCache;
  let m = {};
  try {
    const raw = JSON.parse(localStorage.getItem(LS_PREFIX + 'otags') || 'null');
    if (raw && raw.t && Date.now() - raw.t < OTAG_TTL && raw.map) m = raw.map;
  } catch (e) {}
  return (state._otagCache = m);
}

function saveOtagCache() {
  clearTimeout(_otagSaveT);
  _otagSaveT = setTimeout(() => {
    try {
      localStorage.setItem(
        LS_PREFIX + 'otags',
        JSON.stringify({ t: Date.now(), map: state._otagCache || {} }),
      );
    } catch (e) {}
  }, 500);
}

async function detectOtagsForCards(cards, bg) {
  const cache = loadOtagCache();
  const byName = {};
  cards.forEach((c) => {
    byName[c.name] = cache[c.name] ? cache[c.name].slice() : [];
  });
  let need = cards.filter((c) => !cache[c.name]);
  if (!need.length) return byName;
  // Local-first: the weekly tags file answers instantly for every card it
  // knows — the probe convoy below only rides for cards newer than the
  // file (or until the file first syncs).
  try {
    const ix = await bulkIndexReady();
    if (ix && ix.tagByOid) {
      const still = [];
      for (const c of need) {
        const t = _localTagsDecide(ix, c);
        if (Array.isArray(t)) {
          byName[c.name] = t.slice();
          cache[c.name] = t.slice();
        } else still.push(c);
      }
      if (still.length !== need.length) saveOtagCache();
      need = still;
      if (!need.length) return byName;
    }
  } catch (e) {}
  // Chunked so the query URL stays well inside Scryfall's length limit even
  // when a deck has many pricey cards.
  const groups = chunkArr(need, 22);
  for (const group of groups) {
    const nameClause = '(' + group.map((c) => exactNameClause(c.name)).join(' or ') + ')';
    await runLimited(
      CORE_OTAGS,
      async (tag) => {
        try {
          const res = await sfFetch(
            `${SF_BASE}/cards/search?unique=cards&q=${encodeURIComponent(nameClause + ' otag:' + tag)}`,
            0,
            !!bg,
          );
          if (!res.ok) return; // 404 = none of them carry this tag
          const data = await res.json();
          (data.data || []).forEach((hit) => {
            if (byName[hit.name]) byName[hit.name].push(tag);
          });
        } catch (e) {}
      },
      4,
    );
  }
  need.forEach((c) => {
    cache[c.name] = (byName[c.name] || []).slice();
  });
  saveOtagCache();
  return byName;
}
