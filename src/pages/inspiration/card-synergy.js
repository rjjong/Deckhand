// pages / inspiration / card-synergy

// Played With uses the card's EDHREC lists. If these are unavailable,
// rank cards that share its themes or functions by EDHREC popularity.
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

function openCardReco(card, forDeck, comboKey, initialTab = 'recommended') {
  // 1.8: recommendations for the CARD itself; 1.9: opened from a deck's card
  // sheet they stay inside that deck's colour identity -- only its colours,
  // nothing else of the deck. Adding goes through the pick button.
  if (forDeck && !deckLeaders(forDeck).length) forDeck = null;
  // A result's card details can start another lookup. Keep the prior page
  // mounted so Back restores its filters, selection and scroll position.
  const current = document.getElementById('cardRecoOverlay');
  const reuse = current && state.overlayStack.at(-1)?.id === 'cardReco';
  const el = reuse ? current : document.createElement('div');
  const previousScroll = current?.querySelector('main')?.scrollTop;
  if (current && !reuse) {
    current.id = 'cardRecoBackground' + state.overlayStack.length;
    current.inert = true;
  }
  el.className = 'overlay';
  el.id = 'cardRecoOverlay';
  document.body.appendChild(el);
  if (!reuse) pushOverlay('cardReco', () => {
    el.remove();
    if (current) {
      current.id = 'cardRecoOverlay';
      current.inert = false;
      current.querySelector('main').scrollTop = previousScroll;
    }
  });
  const view = mountInspirationDetail(el, { card, deck: forDeck, comboKey });
  const load = () =>
    loadPlayedWith(view).catch(() => {
      if (el.detail === view && !view.filtered && !view.pending)
        detailFailure(view.panels[0].firstElementChild, load);
    });
  if (initialTab === 'similar') {
    view.loadRecommended = load;
    view.selectTab(1);
  } else load();
}

async function loadPlayedWith(view) {
  const { card, deck, comboKey, el } = view;
  const data = await detailSource(view);
  if (!el.isConnected || el.detail !== view) return;
  const id = comboKey
    ? new Set(comboKey === 'c' ? [] : comboKey.toUpperCase())
    : deck
      ? new Set(deckLeaders(deck).flatMap((c) => c.color_identity || []))
      : null;
  const keep = (c) =>
    c.name !== card.name &&
    !isBanned(c) &&
    (!id || (c.color_identity || []).every((k) => id.has(k)));
  const sections = edhrecSectionsFrom(data).filter((x) => !/commander/i.test(x.header));
  let pool = [];
  if (sections.length) {
    const names = [...new Set(sections.flatMap((s) => s.names))];
    pool = (await namesToLegalCards(names)).filter(keep);
  }
  if (!pool.length) {
    const tags = await detectOtagsForCards([card]);
    const clauses = (tags[card.name] || [])
      .map((t) => 'otag:' + t)
      .concat(detectCardThemes(card).map((t) => t.clause));
    const identity = comboKey
      ? comboKey === 'c'
        ? 'id=c'
        : 'id<=' + comboKey
      : deck
        ? idClauseForDeck(deck)
        : '';
    const query = [clauses.length ? '(' + clauses.join(' or ') + ')' : '', identity]
      .filter(Boolean)
      .join(' ');
    const result = await searchAndVerifyLegal(query, 'edhrec', 200);
    pool = (result.results || []).filter(keep);
    if (!pool.length && clauses.length)
      pool = ((await searchAndVerifyLegal(identity, 'edhrec', 200)).results || []).filter(keep);
  }
  if (!el.isConnected || el.detail !== view) return;
  view.pool = pool;
  view.sections = sections;
  if (!view.filtered && !view.pending) paintDetailCards(view);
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

/* Price filters use the preferred printing, shown printing, then cached price. */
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

// Keep old cached labels as a fallback until the first catalog sync.
const OTAG_TTL = 7 * 24 * 3600 * 1000;


function loadOtagCache() {
  if (state._otagCache) return state._otagCache;
  let m = {};
  try {
    const raw = JSON.parse(localStorage.getItem(LS_PREFIX + 'otags') || 'null');
    if (raw && raw.t && Date.now() - raw.t < OTAG_TTL && raw.map) m = raw.map;
  } catch (e) {}
  return (state._otagCache = m);
}

async function detectOtagsForCards(cards) {
  if (!_bulkIdx) await bulkIndexReady().catch(() => null);
  return Object.fromEntries(cards.map(card => [card.name, oracleTagsFor(card)]));
}
