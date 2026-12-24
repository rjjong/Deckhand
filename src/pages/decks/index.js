// pages / decks / index

/* ---------------- HOME / MY DECKS ---------------- */

function deckPriceNames(d) {
  return [
    ...new Set(
      deckLeaders(d)
        .concat(d.cards || [])
        .map((card) => card.name),
    ),
  ];
}

function deckPriceFromCache(d, names = deckPriceNames(d)) {
  let total = 0;
  let complete = names.length > 0;
  let fresh = complete;
  const now = Date.now();
  for (const name of names) {
    const hit = state.priceCache[name];
    const age = now - hit?.t;
    // A card with no listed price is a known answer and contributes zero.
    if (age < SWR_SERVE && (Number.isFinite(hit.v) || hit.v === null)) {
      if (hit.v !== null) total += hit.v;
      if (age >= PRICE_TTL) fresh = false;
    } else {
      complete = false;
      fresh = false;
    }
  }
  return { total, complete, fresh };
}

function priceRingHtml(complete, busy) {
  if (complete) return '';
  const title = busy ? 'Fetching prices…' : 'Not complete yet';
  return /* HTML */ `<span class="price-ring${busy ? '' : ' idle'}" title="${title}"></span>`;
}

const savedDeckPrices = new Map();
let refreshingLibraryDeck;

function deckPriceStorageKey(id) {
  return LS_PREFIX + 'deckPrice:' + id;
}

function forgetLibraryDeckPrice(id) {
  savedDeckPrices.delete(id);
  try {
    localStorage.removeItem(deckPriceStorageKey(id));
  } catch {}
}

// A total belongs to the unique names it was calculated for. Save it separately
// from individual lookup entries so it survives expiry, partial results and reloads.
function libraryDeckPrice(d) {
  const names = deckPriceNames(d);
  const signature = JSON.stringify(names.sort());
  if (!savedDeckPrices.has(d.id)) {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(deckPriceStorageKey(d.id)));
    } catch {}
    savedDeckPrices.set(d.id, saved);
  }
  const saved = savedDeckPrices.get(d.id);
  const cached =
    saved?.signature === signature && Number.isFinite(saved.total) ? saved.total : null;
  if (refreshingLibraryDeck === d.id) return cached;
  const price = deckPriceFromCache(d, names);
  if (!price.complete || (!price.fresh && cached !== null)) return cached;
  if (cached !== price.total) {
    const entry = { signature, total: price.total };
    savedDeckPrices.set(d.id, entry);
    try {
      localStorage.setItem(deckPriceStorageKey(d.id), JSON.stringify(entry));
    } catch {}
  }
  return price.total;
}

function deckPriceLabel(d) {
  const total = libraryDeckPrice(d);
  return total > 0 ? fmtEur(total) : '';
}

function paintDeckPrice(d) {
  if (!d) return;
  const label = deckPriceLabel(d);
  document.querySelectorAll(`[data-deckprice="${CSS.escape(d.id)}"]`).forEach((el) => {
    el.textContent = label;
  });
  queueDeckPriceSort();
}

/* A chosen cover wins; otherwise show the commander or the first card. */
function deckCoverCard(d) {
  if (!d) return null;
  const cards = playingDeckCards(d);
  return cards.find((card) => card && card.name === d.cover) || cards.find(Boolean) || null;
}

/* Tiles or a Moxfield-style list, per page, remembered on this phone. */
function folderView(page) {
  if (page === 'decks') return 'tiles';
  try {
    return localStorage.getItem(LS_PREFIX + page + 'View') === 'list' ? 'list' : 'tiles';
  } catch (e) {
    return 'tiles';
  }
}

function setFolderView(page, v) {
  if (page === 'decks') v = 'tiles';
  try {
    localStorage.setItem(LS_PREFIX + page + 'View', v === 'list' ? 'list' : 'tiles');
  } catch (e) {}
}

/* View icons: tiles = four squares, stack = three bold bars, text / list =
   short bullets beside lines. */
const VIEW_ICONS = {
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="4" y="4" width="7" height="7" rx="1.2"/><rect x="13" y="4" width="7" height="7" rx="1.2"/><rect x="4" y="13" width="7" height="7" rx="1.2"/><rect x="13" y="13" width="7" height="7" rx="1.2"/></svg>',
  stack:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M4 6.5h16M4 12h16M4 17.5h16"/></svg>',
  text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="5" cy="6.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="5" cy="17.5" r="1.3" fill="currentColor" stroke="none"/><path d="M9.5 6.5H20M9.5 12H20M9.5 17.5h7"/></svg>',
};

function viewIco(k) {
  return `<span class="ib">${VIEW_ICONS[k]}</span>`;
}

function folderViewToggleLabel(page) {
  return folderView(page) === 'list'
    ? viewIco('grid') + trS('Tile view')
    : viewIco('text') + trS('List view');
}

function folderViewToggleHtml(page) {
  return /* HTML */ `<button type="button" class="folder-view-toggle" id="folderViewToggle">
    ${folderViewToggleLabel(page)}
  </button>`;
}

function wireFolderViewToggle(page) {
  document.getElementById('folderViewToggle')?.addEventListener('click', () => {
    setFolderView(page, folderView(page) === 'list' ? 'tiles' : 'list');
    render();
    document.getElementById('folderViewToggle')?.focus({ preventScroll: true });
  });
}

/* ---- Salt: EDHREC's per-card salt score, kept as a NUMBER per card name
   (never the whole EDHREC page -- that would fill the phone). The salt
   survey runs about once a year, so a score is good for 90 days; a card
   EDHREC doesn't know is asked again after a week. */
const SALT_KEY = LS_PREFIX + 'saltCache';

let _saltStore = null;

function saltStore() {
  if (!_saltStore) {
    try {
      _saltStore = JSON.parse(localStorage.getItem(SALT_KEY) || '{}') || {};
    } catch (e) {
      _saltStore = {};
    }
  }
  return _saltStore;
}

function saltStoreSave() {
  try {
    localStorage.setItem(SALT_KEY, JSON.stringify(saltStore()));
  } catch (e) {}
}

function _saltDay() {
  return Math.floor(Date.now() / 864e5);
}

function cardSaltKnown(name) {
  const r = saltStore()[name];
  if (!r) return undefined;
  const age = _saltDay() - r[0];
  if (r[1] < 0) return age > 7 ? undefined : null;
  return age > 90 ? undefined : r[1];
}

function cardSaltPut(name, v) {
  saltStore()[name] = [
    _saltDay(),
    typeof v === 'number' && isFinite(v) ? Math.round(v * 1000) / 1000 : -1,
  ];
}

// Land targets and format verdicts depend on the local card index. Wait
// for the first lookup, then use saved card data if the index is unavailable.
let deckWarningIndexChecked = false;
let deckWarningLoad = null;

function prepareDeckWarnings() {
  if (_bulkIdx || deckWarningIndexChecked || deckWarningLoad) return;
  if (!document.querySelector('.library-deck-warning')) return;
  deckWarningLoad = bulkIndexReady().catch(() => null).then(() => {
    deckWarningIndexChecked = true;
    deckWarningLoad = null;
    if (state.screen === 'decks') refreshDeckTileWarnings();
  });
}

function deckModifiedLabel(deck) {
  return relTime(Number(deck.updatedAt || deck.createdAt));
}

let deckTimeTimer;
function refreshDeckTimes() {
  if (state.screen !== 'decks') return;
  const decks = new Map(state.decksIndex.map((deck) => [deck.id, deck]));
  for (const tile of document.querySelectorAll('.deck-tile[data-id]')) {
    const deck = decks.get(tile.dataset.id);
    const time = tile.querySelector('.deck-modified');
    if (!deck || !time) continue;
    const label = deckModifiedLabel(deck);
    if (time.textContent !== label) time.textContent = label;
  }
  deckTimeTimer = setTimeout(refreshDeckTimes, 60000);
}

function deckTileHtml(d) {
  const isActive = state.activeDeckId === d.id;
  const format = deckFormat(d);
  const issues = _bulkIdx || deckWarningIndexChecked ? deckDisplayIssues(d) : [];
  const identity = deckDisplayColors(d);
  const bracket = format === 'commander' ? deckBracketLevel(d) : null;
  const sharing = deckSharingIcon(d.shareType);
  const virtual = d.virtual
    ? `<span class="library-virtual" role="img" aria-label="Virtual deck" title="Virtual deck">${ICONS.virtualDeck}</span>`
    : '';
  const warning = `<span
            class="library-deck-warning${onlyLandAdvice(issues) ? ' land-advice' : ''}"
            role="img"
            aria-label="Deck needs attention"
            ${issues.length ? `title="${escapeHtml(deckIssueMessage(issues)).replaceAll('"', '&quot;')}"` : 'hidden'}
            >${ICONS.warn}</span
          >`;
  return /* HTML */ `<div
    class="deck-tile library-tile${isActive ? ' active-marker' : ''}${d.fav ? ' deck-favorite' : ''}"
    data-id="${d.id}"
  >
    ${libraryTileArtHtml(deckCoverCard(d), d.coverArt, fmtFolderGlyph(format, 42))}
    ${deckTileBodyHtml(d.name || 'Untitled deck',
      fmtLabelOf(format) + (bracket ? ' · Bracket ' + bracket : ''),
      identity, `<span data-deckprice="${d.id}">${deckPriceLabel(d)}</span><span class="deck-modified">${deckModifiedLabel(d)}</span>`, sharing + virtual, warning, bracket)}
  </div>`;
}

function deckSharingIcon(value) {
  const visibility = ['friends','public'].includes(value) ? value : 'private';
  const symbol = visibility === 'public' ? ICONS.globe :
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${visibility === 'friends'
      ? '<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 5 0 0 1 14 0v2M16 4a4 4 0 0 1 0 8m2 3q4 1 4 6"/>'
      : '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>'}</svg>`;
  return `<span class="deck-sharing" role="img" aria-label="${visibility}" title="${visibility}">${symbol}</span>`;
}

function deckTileBodyHtml(name, format, identity, meta, badges = '', warning = '', bracket = null) {
  return `<div class="body library-tile-body">
      <div class="library-tile-heading">
        <div class="deck-tile-title"><div class="nm">${escapeHtml(name)}</div>${warning}</div>
        <div class="library-tile-format">
          <span class="tile-format-label">${escapeHtml(format)}</span>
          ${badges}
          ${bracket ? `<span class="tile-bracket" data-bracket="${Number(bracket)}" aria-label="Bracket ${Number(bracket)}">B${Number(bracket)}</span>` : ''}
        </div>
      </div>
      <div class="library-tile-details">
        <div class="edited">${meta}</div>
        ${identity ? `<div class="meta"><span class="pips-mini">${pipsHtml(identity, 'sm')}</span></div>` : ''}
      </div>
    </div>`;
}

function refreshDeckTileWarnings() {
  if (deckWarningLoad) return;
  const messages = new Map();
  for (const tile of document.querySelectorAll('.deck-tile[data-id]')) {
    const id = tile.dataset.id;
    const warning = tile.querySelector('.library-deck-warning');
    if (!warning) continue;
    if (!messages.has(id)) {
      const deck = getDeck(id);
      const issues = deck ? deckDisplayIssues(deck) : [];
      messages.set(id, {message: issues.length ? deckIssueMessage(issues) : '', advice: onlyLandAdvice(issues)});
    }
    const {message, advice} = messages.get(id);
    warning.classList.toggle('land-advice', advice);
    warning.hidden = !message;
    warning.title = message;
  }
}

// Name fallbacks cover common cards in compact imports that lack Oracle text
// and land locks whose effects are not expressed as a simple land wipe.
const BRACKET_LAND_DENIAL = new Set([
  'Armageddon', 'Ravages of War', 'Ruination', 'Sunder', 'Winter Orb', 'Static Orb',
  'Blood Moon', 'Magus of the Moon', 'Back to Basics', 'Harbinger of the Seas',
  'Stasis', 'Rising Waters', 'Hokori, Dust Drinker', 'Choke', 'Boil', 'Boiling Seas',
  'Tsunami', 'Flashfires', 'Acid Rain', 'Catastrophe', 'Cataclysm',
  'Fall of the Thran', 'Desolation Angel', 'Decree of Annihilation', 'Devastation',
  'Wildfire', 'Burning of Xinye', 'Destructive Force', 'Keldon Firebombers',
  'Obliterate', 'Jokulhaups', 'Apocalypse', 'Worldfire', 'Global Ruin', 'Impending Disaster',
  'Myojin of Infinite Rage', 'Realm Razer', 'Epicenter', 'Thoughts of Ruin', 'Tectonic Break',
]);
const BRACKET_EXTRA_TURNS = new Set([
  'Time Warp', 'Temporal Manipulation', 'Capture of Jingzhou', 'Temporal Mastery',
  'Temporal Trespass', 'Nexus of Fate', 'Beacon of Tomorrows', 'Walk the Aeons',
  "Alrund's Epiphany", "Karn's Temporal Sundering", 'Part the Waterveil', 'Savor the Moment',
  'Last Chance', 'Final Fortune', "Warrior's Oath", "Alchemist's Gambit", 'Notorious Throng',
  "Ugin's Nexus", 'Second Chance', 'Rise of the Eldrazi', 'Time Sieve', "Magistrate's Scepter", 'Sage of Hours',
  'Medomai the Ageless', 'Timestream Navigator', 'Wanderwine Prophets', 'Expropriate', 'Time Stretch',
]);

function bracketLandDenial(text) {
  if (!/lands\b/i.test(text)) return false;
  if (/nonbasic lands are (?:mountains|islands|swamps|forests|plains)|lands don['’]t untap during their controllers/i.test(text))
    return true;
  if (/each (?:player|opponent) sacrifices (?:four|five|all) lands/i.test(text)) return true;
  // Avoid self-only effects, graveyard returns and replacement lands.
  return /(?:destroy|exile|return) all (?:other |nonbasic |basic |tapped |untapped )?lands\b(?! you control| from)/i.test(text)
    && !/search .*librar.*land|return .*land.*to the battlefield/i.test(text);
}

function commanderBracketReport(deck) {
  const changers = [], fast = [], turns = [], denial = [];
  let multipleTurns = false;
  for (const card of [...deckLeaders(deck), ...(deck.cards || [])]) {
    if (!card?.name) continue;
    const name = gameChangerName(card);
    if (isGameChanger(card)) changers.push(card);
    if (PERMANENT_FAST_MANA.has(name)) fast.push(card);
    const tags = oracleTagsFor(card);
    const row = _bulkIdx?.byName?.get(card.name.toLowerCase());
    const text = oracleAllText(card).trim() || row?.ot || row?.f?.map((face) => face.ot).join('\n') || '';
    // A loyalty ultimate alone is weak evidence of a deck's intended game plan.
    const rules = text.replace(/^[−-]\d+:.*$/gm, '');
    if (card.name === 'Boom // Bust' || BRACKET_LAND_DENIAL.has(name) || tags.includes('mass-land-denial') || bracketLandDenial(rules))
      denial.push(card);

    const several = /(?:^|[.,:] |\byou |\btarget player )takes? (?:two|three|X) extra turns/im.test(rules);
    if (BRACKET_EXTRA_TURNS.has(name) || several ||
        /(?:^|[.,:] |\n|\byou |\btarget player )takes? an extra turn/im.test(rules) ||
        (!text && tags.includes('extra-turn'))) {
      turns.push(card);
      if (several || ['Time Stretch', 'Expropriate', 'Lighthouse Chronologist'].includes(name)) multipleTurns = true;
    }
  }
  multipleTurns ||= turns.length > 1;
  const estimate = denial.length || changers.length > 6 || fast.length > 3 ? 5
    : multipleTurns || fast.length || changers.length > 3 ? 4
    : changers.length ? 3 : 2;
  return { estimate, changers, fast, turns, multipleTurns, denial };
}

function estimatedCommanderBracket(deck) {
  return commanderBracketReport(deck).estimate;
}

function libraryDeckGroups(decks, mode) {
  if (mode === 'color') {
    const groups = new Map();
    const names = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };
    for (const deck of decks) {
      const colors = deckDisplayColors(deck);
      const key = 'color-' + (colors.join('') || 'C');
      if (!groups.has(key))
        groups.set(key, {
          format: key,
          label: colors.map((c) => names[c]).join(' / ') || 'Colorless',
          colors,
          decks: [],
          rank: colors.length
            ? colors.reduce((n, c) => n * 6 + WUBRG_ORDER.indexOf(c) + 1, 0)
            : Infinity,
        });
      groups.get(key).decks.push(deck);
    }
    return [...groups.values()].sort((a, b) => a.rank - b.rank);
  }
  const groups = [];
  for (const format of FMT_ORDER) {
    const members = decks.filter((deck) => deckFormat(deck) === format);
    if (!members.length) continue;
    if (mode === 'bracket' && format === 'commander') {
      const brackets = new Map();
      for (const deck of members) {
        const manual = [1, 2, 3, 4, 5].includes(deck.bracket);
        const level = manual ? deck.bracket : estimatedCommanderBracket(deck);
        if (!brackets.has(level))
          brackets.set(level, { format: 'bracket-' + level, label: 'Bracket ' + level, decks: [] });
        const group = brackets.get(level);
        group.decks.push(deck);
        if (!manual) group.estimated = true;
      }
      for (const level of [1, 2, 3, 4, 5])
        if (brackets.has(level)) groups.push(brackets.get(level));
    } else groups.push({ format, label: fmtLabelOf(format), decks: members });
  }
  return groups;
}

function deckFormatGroupsHtml(decks) {
  state.deckGroupCollapsed ||= {};
  const mode = cardPanelEnabled() ? state.deckLibraryGroup : 'format';
  if (mode === 'none')
    return `<div class="deck-grid deck-format-grid">${sortLibraryDecks(decks).map(deckTileHtml).join('')}</div>`;
  const groups = libraryDeckGroups(decks, mode);
  groups.unshift({
    format: 'favorites',
    label: 'Favorites',
    decks: decks.filter((deck) => deck.fav),
  });
  return groups
    .map(({ format, label, decks: members, colors, estimated }) => {
      const cards = sortLibraryDecks(members);
      if (!cards.length) return '';
      const key = encodeURIComponent(JSON.stringify([null, format]));
      const id = 'deckFormat-' + format;
      const collapsed = !!state.deckGroupCollapsed[key];
      return `<section class="deck-format-group" data-deckformat="${format}">
      <h2 class="section-label"><button type="button" class="col-group-toggle deck-group-toggle" data-deckgroup="${key}" aria-expanded="${!collapsed}" aria-controls="${id}">
        ${colors ? `<span class="pips-mini" aria-hidden="true">${pipsHtml(colors, 'sm')}</span>` : ''}<span class="col-group-name">${escapeHtml(label)}</span><span class="cg-n">· ${cards.length}</span>
        ${estimated ? '<span class="cg-n" title="Based on Game Changers. Set the bracket in Edit deck.">Includes estimates</span>' : ''}
        <svg class="col-group-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button></h2>
      <div class="deck-grid deck-format-grid" id="${id}"${collapsed ? ' hidden' : ''}>${cards.map(deckTileHtml).join('')}</div>
    </section>`;
    })
    .join('');
}

function wireDeckGroups() {
  document.querySelectorAll('[data-deckgroup]').forEach((button) =>
    button.addEventListener('click', () => {
      const collapsed = button.getAttribute('aria-expanded') === 'true';
      state.deckGroupCollapsed[button.dataset.deckgroup] = collapsed;
      button.setAttribute('aria-expanded', String(!collapsed));
      document.getElementById(button.getAttribute('aria-controls')).hidden = collapsed;
    }),
  );
}

function homeHtml() {
  const q = (state.deckFilter || '').trim().toLowerCase();
  const searching = !!q;
  const shownDecks = state.decksIndex.filter((deck) => {
    return (
      !q ||
      (deck.name || '').toLowerCase().includes(q) ||
      deckLeaders(deck).some((leader) => (leader.name || '').toLowerCase().includes(q))
    );
  });
  const choice = deckSortChoice();
  return /* HTML */ `<main class="decks-page">
    <div class="account-warning-slot">${accountWarningHtml()}</div>
    <div class="searchbar page-searchbar decks-searchbar">
      <input
        id="deckFilter"
        placeholder="Search decks..."
        value="${escapeHtml(state.deckFilter || '')}"
      />
      <button
        type="button"
        class="ghost-btn search-tool${choice.sort !== 'updated' || choice.sortDir !== 'desc' ? ' active' : ''}"
        id="deckSortBtn"
        aria-label="Sort decks"
        title="Sort decks"
        aria-haspopup="menu"
      >
        ${SORT_ICON}
      </button>
    </div>
    ${ACCOUNT_OWNER ? '<button class="ghost-btn" id="pgFolder">'+groupIcon+'Shared With Me</button>' : ''}
    <button class="deck-fab" id="deckFab" title="New">${ICONS.plus}</button>
    ${
      !state.homeLoaded
        ? '<div class="status"><div class="spinner"></div>Loading your decks…</div>'
        : shownDecks.length
          ? deckFormatGroupsHtml(shownDecks)
          : searching
            ? `<div class="empty-note">No decks match “${escapeHtml(state.deckFilter)}”.</div>`
            : `<div class="empty-home"><div class="seal lg">${formatSealSvg(false)}</div>
                <p>No decks yet. Start a new deck, pick its format and add your cards.</p>
                <button id="newDeckBtn2">New Deck</button></div>`
    }
  </main>`;
}

/* Gentle persistence guidance: a one-time note that decks live in this
   browser, and a recurring nudge to back up once the collection grows. */
function backupReminder() {
  if (
    ACCOUNT_OWNER &&
    accountSession?.user?.id === ACCOUNT_OWNER &&
    syncState()?.accountId === ACCOUNT_OWNER
  )
    return null;
  try {
    const last = parseInt(localStorage.getItem(LS_PREFIX + 'lastBackup') || '0', 10);
    const snooze = parseInt(localStorage.getItem(LS_PREFIX + 'backupSnooze') || '0', 10);
    const week = 7 * 24 * 3600 * 1000;
    const hasData =
      (state.decksIndex || []).length >= 1 || (state.collection?.items || []).length >= 10;
    return hasData && Date.now() - last > week && Date.now() - snooze > week ? { last } : null;
  } catch (e) {
    return null;
  }
}

function backupBadgeHtml() {
  return backupReminder()
    ? '<span class="menu-alert" role="status" aria-label="Backup recommended">!</span>'
    : '';
}

function updateBackupBadges() {
  const badge = backupBadgeHtml();
  document
    .querySelectorAll('[data-app-menu], .app > .app-navigation [data-rail-page="settings"]')
    .forEach((button) => {
      const existing = button.querySelector('.menu-alert');
      if (!badge) existing?.remove();
      else if (!existing) button.insertAdjacentHTML('beforeend', badge);
    });
}

function menuNoticeHtml() {
  try {
    const reminder = backupReminder();
    if (reminder) {
      const { last } = reminder;

      const days = last ? Math.floor((Date.now() - last) / 86400000) : 0;
      const msg = last
        ? `Your last backup is ${days} days old.`
        : 'You have no backup of your decks and collection yet.';
      return /* HTML */ `<div class="pin-pill" id="backupNote" style="align-items:center;">
        <span class="pp-txt" style="white-space:normal;line-height:1.5;"
          >${inlIco('save', 15)}${msg}</span
        >
        <button type="button" class="bk-now" id="backupNow">${'Back up'}</button>
        <button id="backupLater" aria-label="Snooze backup reminder" title="${'Later'}">✕</button>
      </div>`;
    }
  } catch (e) {}
  return '';
}

function wireMenuNotice() {
  document.getElementById('backupNoticeSlot')?.addEventListener('click', (event) => {
    if (event.target.closest('#backupNow')) openAccountSheet('backups');
    if (event.target.closest('#backupLater')) {
      try {
        localStorage.setItem(LS_PREFIX + 'backupSnooze', String(Date.now()));
      } catch (e) {}
      paintBackupReminder();
    }
  });
}

function paintBackupReminder() {
  updateBackupBadges();
  const slot = document.getElementById('backupNoticeSlot');
  if (!slot) return;
  const notice = menuNoticeHtml();
  if (!notice) slot.replaceChildren();
  else if (!slot.firstElementChild) slot.innerHTML = notice;
  slot.hidden = !notice;
}

// Keep a single sweep in the low-priority request lane. A rerender picks up
// the new list after the current deck completes, without starting it twice.
let deckPriceSweepTimer;
let deckPriceSweepRunning = false;
let deckPriceSweepRequested = false;

function scheduleDeckPriceSweep(delay = 400) {
  if (deckPriceSweepRunning) {
    deckPriceSweepRequested = true;
    return;
  }
  clearTimeout(deckPriceSweepTimer);
  deckPriceSweepTimer = setTimeout(sweepDeckPrices, delay);
}

async function sweepDeckPrices() {
  if (state.screen !== 'decks' || !state.homeLoaded) return;
  const hold = Math.max(state._priceHoldUntil || 0, sfCooldownUntil()) - Date.now();
  if (hold > 0 || state._pricingDeck) {
    scheduleDeckPriceSweep(Math.max(1000, hold));
    return;
  }
  const ids = new Set(
    [...document.querySelectorAll('[data-deckprice]')].map((e) => e.dataset.deckprice),
  );
  deckPriceSweepRunning = true;
  try {
    for (const id of ids) {
      if (state.screen !== 'decks' || deckPriceSweepRequested) break;
      if (state._priceHoldUntil > Date.now() || state._pricingDeck) {
        deckPriceSweepRequested = true;
        break;
      }
      const d = getDeck(id);
      if (!d || !deckPriceNames(d).length || deckPriceFromCache(d).fresh) continue;
      libraryDeckPrice(d); // preserve an existing complete estimate before refreshing
      refreshingLibraryDeck = id;
      try {
        const { refreshed } = await priceDeck(d, null, true);
        await refreshed;
      } catch {
        // A failed refresh leaves the previous complete total available.
      } finally {
        refreshingLibraryDeck = null;
      }
      paintDeckPrice(getDeck(id));
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  } finally {
    deckPriceSweepRunning = false;
    if (deckPriceSweepRequested) {
      deckPriceSweepRequested = false;
      if (state.screen === 'decks') scheduleDeckPriceSweep();
    }
  }
}

function wireHome() {
  clearTimeout(deckTimeTimer);
  // A pending edit may finish its debounced save just after leaving the deck.
  const pending = state.decksIndex.some((deck) => deck._saveStatus === 'saving');
  deckTimeTimer = setTimeout(refreshDeckTimes, pending ? 1000 : 60000);
  prepareDeckWarnings();
  wireLibraryTileImages();
  wireDeckGroups();
  document.getElementById('deckSortBtn')?.addEventListener('click', (event) => {
    event.stopPropagation();
    openDeckLibrarySortMenu(event.currentTarget);
  });
  scheduleDeckPriceSweep();
  document.getElementById('newDeckBtn2')?.addEventListener('click', () => openModal('newdeck'));
  document
    .querySelector('[data-opencollection]')
    ?.addEventListener('click', () => switchPage('collection'));
  document.getElementById('pgFolder')?.addEventListener('click',()=>openPlaygroup(true));
  const fab = document.getElementById('deckFab');
  if (fab) {
    fab.addEventListener('click', (e) => {
      e.stopPropagation();
      openFabMenu(
        [
          [
            'fabScanDeck',
            `<span class="ib">${SCANNER_ICON}</span>Scan deck`,
            () => openCardScanner({ mode: 'deck' }),
          ],
          ['fabNewDeck', '⚔ New deck', () => openModal('newdeck')],
          // One Import: the sheet takes a pasted list AND loads a .txt file.
          ['fabImportDeck', mIco('file') + trS('Import deck'), () => openPasteListSheet()],
        ],
        e.currentTarget,
      );
    });
  }
  document.querySelectorAll('.deck-tile[data-id]').forEach((t) =>
    wireLibraryTile(
      t,
      () => openDeckTileMenu(t.dataset.id, t),
      () => openDeck(t.dataset.id),
    ),
  );
  document.querySelectorAll('[data-menu]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      openDeckTileMenu(b.dataset.menu, b);
    }),
  );
  const f = document.getElementById('deckFilter');
  if (f) {
    f.addEventListener('input', () => {
      state.deckFilter = f.value;
      render();
      // Re-rendering replaces the input element, which would blur it and close
      // the phone keyboard mid-word. Hand focus straight back with the caret
      // at the end so typing continues uninterrupted.
      const nf = document.getElementById('deckFilter');
      if (nf) {
        nf.focus();
        const len = nf.value.length;
        try {
          nf.setSelectionRange(len, len);
        } catch (err) {}
      }
    });
  }
  if (!state.homeLoaded) loadDecksIndex().then(render);
}

function openDeckTileMenu(id, anchorEl) {
  const d = getDeck(id);
  if (!d) return;
  openTileMenu(anchorEl, [
    { label: mIco('edit') + 'Rename', fn: () => openDeckTileEdit(d, 'rename') },
    {
      label: mIco('favorite') + 'Favorite',
      pressed: !!d.fav,
      fn: () => {
        d.fav = !d.fav;
        persistDeck(d);
        render();
      },
    },
    { label: mIco('copy') + 'Duplicate', fn: () => openDeckTileEdit(d, 'duplicate') },
    { label: mIco('share') + 'Share', separator: true, fn: () => shareDeck(d) },
    ...(groupAccount() ? [{
      label: mIco('share') + 'Share type', fn: () => openDeckTileEdit(d, 'visibility'),
    }] : []),
    { label: mIco('swap') + 'Format', fn: () => openDeckTileEdit(d, 'format') },
    {
      label: mIco('trash') + 'Delete',
      danger: true,
      fn: () => {
        state.activeDeckId = d.id;
        openModal('delete');
      },
    },
  ]);
}

function openDeckTileEdit(deck, mode = 'format') {
  if (reusableDialog('deckTileEdit')) return;
  const trigger = document.activeElement;
  const dialog = document.createElement('div');
  dialog.id = 'deckTileEdit';
  dialog.className = 'deckpick-scrim card-transfer-backdrop';
  const format = deckFormat(deck);
  const duplicate = mode === 'duplicate';
  const title = { rename: 'Rename deck', duplicate: 'Duplicate deck', format: 'Format', visibility: 'Share type' }[mode];
  const fields = mode === 'visibility' ? visibilityHtml(deck.shareType || 'private') : mode === 'format'
    ? `<label for="deckTileFormat">Format</label>
      <select class="col-filter-input" id="deckTileFormat" data-nsel="native">${FMT_ORDER.map((key) => `<option value="${key}"${key === format ? ' selected' : ''}>${escapeHtml(fmtLabelOf(key))}</option>`).join('')}</select>
      <label for="deckTileBracket">Commander bracket</label>
      <select class="col-filter-input" id="deckTileBracket" data-nsel="native">
        ${deckBracketOptions(deck)}
      </select>`
    : `<label for="deckTileName">${duplicate ? 'New deck name' : 'Deck name'}</label>
      <input class="col-filter-input" id="deckTileName" maxlength="${MAX_DECK_NAME_LENGTH}" required>
      ${duplicate ? '' : '<label for="deckTileCover">Cover art</label><button class="ghost-btn" type="button" id="deckTileCover"></button>'}`;
  dialog.innerHTML = cardTransferDialogHtml(
    title,
    mode === 'rename' ? '' : deck.name,
    `<form id="deckTileEditForm" class="deck-tile-edit-fields">${fields}</form>`,
    `<button type="button" class="ghost-btn dialog-secondary" id="deckTileEditCancel">Cancel</button>
     <button type="submit" form="deckTileEditForm" class="primary-btn">${duplicate ? 'Duplicate' : 'Save'}</button>`,
  );
  brSheetOpen(dialog, 'deck-tile-edit', () => {
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  });
  wireCardTransferDialog(dialog);
  dialog.querySelector('#deckTileEditCancel').onclick = closeTopOverlay;
  const save = dialog.querySelector('button[type="submit"]');
  const name = dialog.querySelector('#deckTileName');
  if (name) {
    const suffix = ' (copy)';
    name.value = duplicate
      ? normalizeDeckName((deck.name || '').slice(0, MAX_DECK_NAME_LENGTH - suffix.length)) + suffix
      : deck.name || 'Untitled deck';
    name.oninput = () => {
      save.disabled = !name.value.trim();
    };
    name.focus();
    name.select();
  }
  const formatField = dialog.querySelector('#deckTileFormat');
  const bracket = dialog.querySelector('#deckTileBracket');
  if (formatField) {
    formatField.onchange = () => {
      bracket.hidden = dialog.querySelector('label[for="deckTileBracket"]').hidden =
        formatField.value !== 'commander';
    };
    formatField.onchange();
  }
  let cover = deck.coverArt;
  let coverChanged = false;
  const coverButton = dialog.querySelector('#deckTileCover');
  if (coverButton) {
    const paintCover = () => {
      const label = cover?.name || (!coverChanged && deck.cover) || 'Automatic';
      coverButton.textContent = label;
    };
    paintCover();
    coverButton.onclick = () => {
      dialog.inert = true;
      openLibraryCoverPicker({
        title: normalizeDeckName(name.value),
        cards: playingDeckCards(deck),
        selected: cover,
        refresh: false,
        onClose() {
          dialog.inert = false;
          coverButton.focus({ preventScroll: true });
        },
        onSelect(value) {
          cover = value;
          coverChanged = true;
          paintCover();
        },
      });
    };
  }
  dialog.querySelector('form').onsubmit = (event) => {
    event.preventDefault();
    if (save.disabled || (name && !name.value.trim())) return;
    save.disabled = true;
    const nextName = name && normalizeDeckName(name.value);
    closeOverlayThen(() => {
      if (duplicate) return duplicateDeck(deck, nextName);
      const visibility = dialog.querySelector('#deckShareType');
      if (visibility) deck.shareType = visibility.value;
      if (name) deck.name = nextName;
      if (formatField) {
        if (formatField.value === 'commander' && bracket.value) deck.bracket = Number(bracket.value);
        else delete deck.bracket;
        if (deckFormat(deck) !== formatField.value) return setDeckFormat(deck, formatField.value);
      }
      if (coverChanged) {
        if (cover) deck.coverArt = cover;
        else delete deck.coverArt;
        delete deck.cover;
      }
      deck.updatedAt = Date.now();
      persistDeck(deck);
      render();
    });
  };
}

function setDeckFormat(d, fmt) {
  if (!FMT_LABELS[fmt] || deckFormat(d) === fmt) return;
  normalizeDeckBoards(d);
  // Detach legacy format folders so they cannot override the new format.
  if (d.folderId && fmtAncestorOf(d.folderId)) d.folderId = null;
  d.format = fmt;
  d.updatedAt = Date.now();
  persistDeck(d);
  toast(`${escapeHtml(d.name)} is now a ${fmtLabelOf(fmt)} deck.`);
  render();
  if (state.screen === 'decklist') {
    try {
      refreshLegality(d);
      updateDeckMeter(d);
    } catch (e) {}
  }
}

function openFormatPicker(d) {
  const trigger = document.activeElement;
  let el = reusableDialog('formatPicker');
  if (!el) {
    el = document.createElement('div');
    el.className = 'deckpick-scrim';
    el.id = 'formatPicker';
  }
  brSheetOpen(el, 'formatPicker', () => {
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  });
  el.style.alignItems = 'center';
  const cur = deckFormat(d);
  el.innerHTML = /* HTML */ `<div
    class="deckpick"
    style="border-radius:16px;margin:auto;max-width:340px;"
  >
    <h4>Format of “${escapeHtml(d.name)}”</h4>
    <div class="deckpick-list" style="max-height:46vh;">
      ${FMT_ORDER.map((f) => `<button class="dp-row ${f === cur ? 'active' : ''}" data-setfmt="${f}"><span style="color:var(--ink-text);display:inline-flex;vertical-align:middle;margin-right:8px;">${fmtFolderGlyph(f, 20)}</span><span class="dp-txt" style="display:inline;">${fmtLabelOf(f)}${f === cur ? ' <span style="color:var(--sub-text);">· current</span>' : ''}</span></button>`).join('')}
    </div>
    <div style="display:flex;gap:8px;margin-top:10px;">
      <button class="dp-cancel" id="fmtpCancel" style="flex:1;margin:0;">Cancel</button>
    </div>
  </div>`;
  const close = () => brSheetClose('formatPicker');
  wireAppDialogKeys(el, close);
  el.querySelector('.dp-row.active')?.focus({ preventScroll: true });
  document.getElementById('fmtpCancel').addEventListener('click', close);
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });
  el.querySelectorAll('[data-setfmt]').forEach((b) =>
    b.addEventListener('click', () => {
      close();
      setDeckFormat(d, b.dataset.setfmt);
      refreshDeckActions(d, 'mFormat');
    }),
  );
}

function selFabLabel(n) {
  if (!n) return ICONS.plus;
  const t = String(n);
  return `<span class="fab-count${t.length > 2 ? ' long' : ''}">${t}</span>`;
}

/* A menu label's icon column: a line icon (<span class="ib">) stays as it
   is; a leading text glyph (⚔ ✎ ⧉ ↗ …) goes into the same 20px box, so
   every label in a menu starts at the same place. Translated first, whole. */
function menuLabel(h) {
  h = String(h == null ? '' : h);
  if (/^\s*</.test(h)) return h;
  const t = trS(h);
  const m = t.match(/^(\S{1,2})\s+([\s\S]+)$/);
  if (m && !/[A-Za-z0-9\u20AC\u00C0-\u024F]/.test(m[1]))
    return `<span class="ib ib-t">${m[1]}</span>${m[2]}`;
  return t;
}

function mIco(name) {
  return `<span class="ib">${ICONS[name] || ''}</span>`;
}

/* Lazy healing: decks saved before the live flags existed refresh a few
   cards per visit on the quiet lane — game_changer and current legalities
   flow in, and meaningful changes get said out loud. A week of normal use
   and every stored card carries live credentials. */
const _healedDecks = new Set();

async function healDeckCardFlags(d) {
  if (!d || _healedDecks.has(d.id)) return;
  _healedDecks.add(d.id);
  const stale = (d.cards || []).filter((c) => c && typeof c.game_changer !== 'boolean').slice(0, 6);
  if (!stale.length) return;
  let touched = false;
  for (const c of stale) {
    try {
      const res = await sfFetch(
        SF_BASE + '/cards/named?exact=' + encodeURIComponent(c.name),
        0,
        true,
      );
      if (!res || !res.ok) continue;
      const f = await res.json();
      const wasGC = isGameChanger(c); // the fallback list's verdict, pre-flag
      if (typeof f.game_changer === 'boolean') c.game_changer = f.game_changer;
      if (f.legalities) {
        const wasBanned = c.legalities && c.legalities.commander === 'banned';
        c.legalities = { commander: f.legalities.commander, standard: f.legalities.standard };
        if (!wasBanned && c.legalities.commander === 'banned')
          toast(`${c.name} is now banned in Commander.`);
      }
      if (typeof c.game_changer === 'boolean') {
        if (wasGC && !isGameChanger(c)) toast(`${c.name} is no longer a Game Changer.`);
        if (!wasGC && isGameChanger(c)) toast(`${c.name} is now a Game Changer.`);
      }
      touched = true;
    } catch (e) {}
  }
  if (touched) scheduleSave(d);
}

function openDeck(id, comments = false) {
  state.deckQuickAdd = null;
  state.activeDeckId = id;
  state.dockSet = 0; // the tools bar is home base — every visit starts there
  if (!state.searchDeckId) state.searchDeckId = id;
  if (!state.inspireDeckId) state.inspireDeckId = id;
  state.builderTab = comments === true && !cardPanelEnabled() ? 'comments' : 'list';
  state.dlPanel = null;
  switchPage('decklist');
  try {
    const d = getDeck(id);
    if (d)
      setTimeout(() => {
        healDeckCardFlags(d);
      }, 1200);
  } catch (e) {}
  bulkIndexReady().catch(() => null);
}

function openPasteListSheet(opts) {
  opts = opts || {};
  const trigger = document.activeElement;
  setTimeout(() => {
    document.getElementById('appointOverlay')?.remove();
    const el = document.createElement('div');
    el.id = 'appointOverlay';
    el.className = 'deck-import-overlay deckpick-scrim';
    el.innerHTML = /* HTML */ `<div
      class="appoint-sheet transfer-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Import deck"
    >
      ${transferHeaderHtml('Import deck', 'Create a deck from a card list or a text file.', 'appointClose')}
      <div class="transfer-body">
        <label class="transfer-label" for="pasteDeckName">Deck name</label>
        <input
          type="text"
          id="pasteDeckName"
          placeholder="Deck name"
          maxlength="${MAX_DECK_NAME_LENGTH}"
          autocomplete="off"
        />
        ${visibilityHtml()}
        <label class="transfer-label" for="pasteDeckText">Card list</label>
        <textarea
          id="pasteDeckText"
          class="bulk-textarea"
          placeholder="1 Card Name&#10;1 Another Card&#10;…"
          aria-describedby="pasteDeckHelp"
        ></textarea>
        <p class="transfer-help" id="pasteDeckHelp">
          Start with <code>${leaderLineLabel({ format: 'commander' })}: Card Name</code>
          to choose a commander, or choose one later in the deck.
        </p>
        <input type="file" id="pasteDeckFile" accept=".txt,.dec,text/plain" hidden />
        <button type="button" class="ghost-btn" id="pasteDeckFileBtn">
          ${inlIco('file')}${trS('Load a .txt file')}
        </button>
        <button type="button" class="primary-btn" id="pasteCreateBtn">Create deck</button>
      </div>
    </div>`;
    document.body.appendChild(el);
    pushOverlay('appoint', () => {
      fadeDialog(el);
      const target = trigger?.isConnected ? trigger : document.getElementById('deckFab');
      target?.focus({ preventScroll: true });
    });
    // 1.26: a list pasted with Ctrl+V arrives filled in
    if (opts.text) {
      const ta0 = document.getElementById('pasteDeckText');
      if (ta0) ta0.value = String(opts.text);
    }
    el.addEventListener('click', (e) => {
      if (!e.target.closest('.appoint-sheet')) closeTopOverlay();
    });
    document.getElementById('appointClose').addEventListener('click', () => closeTopOverlay());
    wireAppDialogKeys(el, () => closeTopOverlay());
    document
      .getElementById('pasteDeckFileBtn')
      ?.addEventListener('click', () => document.getElementById('pasteDeckFile')?.click());
    document.getElementById('pasteDeckFile')?.addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const text = await f.text();
        const ta = document.getElementById('pasteDeckText');
        if (ta) {
          ta.value = text;
          ta.scrollTop = 0;
        }
        const nmEl = document.getElementById('pasteDeckName');
        if (nmEl && !nmEl.value.trim()) nmEl.value = f.name.replace(/\.[^.]+$/, '');
        toast(`${f.name} ${trS('loaded — press Create deck when ready.')}`);
      } catch (err) {
        console.error(err);
        toast(trS('Could not read that file.'));
      }
      e.target.value = '';
    });
    document.getElementById('pasteCreateBtn').addEventListener('click', () => {
      const nm = (document.getElementById('pasteDeckName').value || '').trim() || 'Untitled deck';
      const listText = document.getElementById('pasteDeckText').value || '';
      const shareType = el.querySelector('#deckShareType')?.value || 'private';
      closeOverlayThen(() => {
        createNewDeck(nm, undefined, null, null, {shareType});
        const d = getDeck(state.activeDeckId);
        if (!d) return;
        if (!listText.trim()) {
          render();
          return;
        }
        state.dlPanel = 'import';
        renderBuilderBody(d);
        setTimeout(() => {
          const ta = document.getElementById('importText');
          if (ta) ta.value = listText;
          applyTextToDeck(d, listText, 'importReport');
        }, 60);
      });
    });
    // From "Import from file": the sheet opens with its file button marked,
    // and the person taps it -- the phone's file picker never pops up by itself.
    if (opts.pickFile) {
      const fb = document.getElementById('pasteDeckFileBtn');
      if (fb) fb.classList.add('fb-lead');
    } else
      setTimeout(() => {
        try {
          document.getElementById('pasteDeckName').focus();
        } catch (e) {}
      }, 40);
  }, 60);
}

function createNewDeck(
  name,
  fmt,
  cmd,
  partner,
  { open = true, persist = true, virtual = false, shareType = groupAccount() ? "friends" : "private" } = {},
) {
  const d = {
    id: uid(),
    shareType,
    name: normalizeDeckName(name),
    admiral: null,
    cards: [],
    maybeboard: [],
    sideboard: [],
    tags: {},
    primer: '',
    virtual,
    format: fmt || 'commander',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  if (cmd) d.admiral = playingDeckCopy(cmd);
  d.creation = deckCreationSnapshot(d);
  if (cmd && partner) {
    d.partner = playingDeckCopy(partner);
    logDeckChange(d, { type: 'add', name: partner.name, card: d.partner, slot: 'partner' });
  }
  state.decksIndex.unshift(d);
  ensurePlayingOwnership(d, deckLeaders(d));
  if (persist) persistDeck(d);
  if (open) openDeck(d.id);
  return d;
}
