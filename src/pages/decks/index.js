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
      fmtLabelOf(format) + (format === 'commander' ? ' · ' + deckBracketLabel(d) : ''),
      identity, `<span data-deckprice="${d.id}">${deckPriceLabel(d)}</span><span class="deck-modified">${deckModifiedLabel(d)}</span>`, virtual + warning)}
  </div>`;
}

function deckTileBodyHtml(name, format, identity, meta, warning = '') {
  return `<div class="body library-tile-body">
      <div class="library-tile-heading">
        <div class="nm">${escapeHtml(name)}</div>
        <div class="library-tile-format">
          ${escapeHtml(format)}
          ${warning}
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

function folderSummary(f) {
  const deckN = countFolderDecks(f.id);
  const subN = childFolders(f.id).length;
  const bits = [];
  if (deckN) bits.push(deckN + ' deck' + (deckN > 1 ? 's' : ''));
  if (subN) bits.push(subN + ' folder' + (subN > 1 ? 's' : ''));
  return bits.join(' · ') || 'Empty';
}

function folderTileHtml(f) {
  const card = folderCoverDecks(f.id).map(deckCoverCard).find(Boolean);
  return /* HTML */ `<div class="folder-tile library-tile" data-folder="${f.id}">
    ${libraryTileArtHtml(card, f.coverArt, folderIconSvg(f.icon, 48, folderIsNaval(f)))}
    <div class="library-tile-body">
      <div class="library-tile-heading">
        <div class="folder-name">${escapeHtml(f.name)}</div>
        <div class="folder-sub">${folderSummary(f)}</div>
      </div>
    </div>
  </div>`;
}

function countFolderDecks(folderId) {
  // decks directly in this folder + all descendant folders, every format.
  let ids = [folderId],
    total = 0;
  while (ids.length) {
    const cur = ids.pop();
    total += decksInFolderMode(cur).length;
    childFolders(cur).forEach((c) => ids.push(c.id));
  }
  return total;
}

function deckLibraryFolders(nav) {
  return nav
    ? childFolders(nav)
    : (state.folders || []).filter((folder) => !folder.parentId || isFmtFolder(folder.parentId));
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

function deckFormatGroupsHtml(decks, nav) {
  state.deckGroupCollapsed ||= {};
  const mode = cardPanelEnabled() ? state.deckLibraryGroup : 'format';
  if (mode === 'none')
    return `<div class="deck-grid deck-format-grid">${sortLibraryDecks(decks).map(deckTileHtml).join('')}</div>`;
  const groups = libraryDeckGroups(decks, mode);
  if (!nav)
    groups.unshift({
      format: 'favorites',
      label: 'Favorites',
      decks: decks.filter((deck) => deck.fav),
    });
  return groups
    .map(({ format, label, decks: members, colors, estimated }) => {
      const cards = sortLibraryDecks(members);
      if (!cards.length) return '';
      const key = encodeURIComponent(JSON.stringify([nav || null, format]));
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
  // Virtual format folders from older history entries now lead to the overview.
  if (isFmtFolder(state.folderNav)) state.folderNav = null;
  const nav = state.folderNav || null;
  const q = (state.deckFilter || '').trim().toLowerCase();
  const searching = !!q;
  const shownDecks = state.decksIndex.filter((deck) => {
    if (!searching && nav && deck.folderId !== nav) return false;
    return (
      !q ||
      (deck.name || '').toLowerCase().includes(q) ||
      deckLeaders(deck).some((leader) => (leader.name || '').toLowerCase().includes(q))
    );
  });
  const folders = searching ? [] : deckLibraryFolders(nav);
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
    <button class="deck-fab" id="deckFab" title="New">${ICONS.plus}</button>
    ${
      !state.homeLoaded
        ? '<div class="status"><div class="spinner"></div>Loading your decks…</div>'
        : `${folders.length ? `<div class="section-label">Folders</div><div class="deck-grid">${folders.map(folderTileHtml).join('')}</div>` : ''}
         ${
           shownDecks.length
             ? deckFormatGroupsHtml(shownDecks, nav)
             : searching
               ? `<div class="empty-note">No decks match “${escapeHtml(state.deckFilter)}”.</div>`
               : nav
                 ? '<div class="empty-note">This folder is empty.</div>'
                 : !folders.length
                   ? '<div class="empty-home"><div class="seal lg">' +
                     formatSealSvg(false) +
                     '</div><p>No decks yet. Start a new deck, pick its format and add your cards.</p><button id="newDeckBtn2">New Deck</button></div>'
                   : ''
         }`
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
          [
            'fabNewFolder',
            `<span class="ib">${ICONS.decks}</span>New folder`,
            () => openNewFolderPrompt(state.folderNav || null),
          ],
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
  document.querySelectorAll('.folder-tile').forEach((t) => {
    if (!t.dataset.folder) return; // only true deck folders — binder tiles keep their own wiring
    wireLibraryTile(
      t,
      () => openFolderMenu(t.dataset.folder, t),
      () => navToFolder(t.dataset.folder),
    );
  });
  document.querySelectorAll('[data-menu]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      openDeckTileMenu(b.dataset.menu, b);
    }),
  );
  document.querySelectorAll('[data-foldermenu]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      openFolderMenu(b.dataset.foldermenu, b);
    }),
  );
  document.querySelectorAll('[data-gofolder]').forEach((b) =>
    b.addEventListener('click', () => {
      navToFolder(b.dataset.gofolder === 'root' ? null : b.dataset.gofolder);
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

function navToFolder(id) {
  state.folderNav = isFmtFolder(id) ? null : id || null;
  // Push a history entry tagged with this folder so the hardware back button
  // steps up the folder tree before leaving My Decks.
  try {
    history.pushState({ screen: 'decks', folder: state.folderNav }, '', '#decks');
  } catch (e) {}
  render();
  scrollToPageFoot();
}

function openNewFolderPrompt(parentId) {
  openInAppPrompt('New folder', 'Folder name', '', (name) => {
    if (name && name.trim()) {
      createFolder(name.trim(), parentId || null);
      render();
    }
  });
}

function openDeckTileMenu(id, anchorEl) {
  const d = getDeck(id);
  if (!d) return;
  openTileMenu(anchorEl, [
    { label: mIco('edit') + 'Rename', fn: () => openDeckTileEdit(d, 'rename') },
    { label: mIco('folder') + 'Move to…', fn: () => openFolderPicker(d) },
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
    { label: mIco('swap') + 'Change format', fn: () => openDeckTileEdit(d, 'format') },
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
  const title = { rename: 'Rename deck', duplicate: 'Duplicate deck', format: 'Change format' }[mode];
  const fields = mode === 'format'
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

function openFolderMenu(id, anchorEl) {
  if (isFmtFolder(id)) {
    openTileMenu(anchorEl, [
      { label: mIco('image') + 'Cover art…', fn: () => openFolderCoverPicker(id) },
    ]);
    return;
  }
  const f = (state.folders || []).find((x) => x.id === id);
  if (!f) return;
  openTileMenu(anchorEl, [
    { label: mIco('folder') + trS('Move to…'), fn: () => openFolderPicker(f, { folder: true }) },
    {
      label: mIco('edit') + trS('Rename'),
      fn: () =>
        openInAppPrompt('Rename folder', 'Folder name', f.name, (v) => {
          if (v && v.trim()) {
            f.name = v.trim();
            saveFolders();
            render();
          }
        }),
    },
    {
      label: mIco('image') + 'Cover art…',
      fn: () => openFolderCoverPicker(f.id),
    },
    { label: mIco('folderPlus') + trS('New subfolder'), fn: () => openNewFolderPrompt(f.id) },
    {
      label: mIco('trash') + trS('Delete folder'),
      danger: true,
      fn: () => {
        openModal('deleteFolder', { folderId: f.id });
      },
    },
  ]);
}

function openFolderIconPicker(f) {
  let el = document.getElementById('iconPicker');
  if (!el) {
    el = document.createElement('div');
    el.className = 'deckpick-scrim';
    el.id = 'iconPicker';
  }
  brSheetOpen(el, 'iconPicker'); // back closes it (and it rises above anything opened before)
  el.style.alignItems = 'center';
  el.innerHTML = /* HTML */ `<div
    class="deckpick"
    style="border-radius:16px;margin:auto;max-width:340px;"
  >
    <h4>Folder icon</h4>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:6px 0 12px;">
      ${FOLDER_ICONS.map((ic) => `<button class="icon-choice ${f.icon === ic ? 'sel' : ''}" data-ic="${ic}" style="display:flex;align-items:center;justify-content:center;padding:12px 0;background:var(--ink-2);border:1px solid ${f.icon === ic ? 'var(--scheme-accent)' : 'var(--line)'};border-radius:10px;color:var(--ink-text);">${folderIconSvg(ic, 32, folderIsNaval(f))}</button>`).join('')}
    </div>
    <button class="dp-cancel" id="icCancel" style="margin:0;">Close</button>
  </div>`;
  const close = () => brSheetClose('iconPicker');
  document.getElementById('icCancel').addEventListener('click', close);
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });
  el.querySelectorAll('[data-ic]').forEach((b) =>
    b.addEventListener('click', () => {
      f.icon = b.dataset.ic;
      saveFolders();
      close();
      render();
    }),
  );
}

/* Cascading folder picker: start at the top level, tap a folder to descend
   (its subfolders then appear), tap "Move here" to commit at the current
   level. Handles duplicate names across branches because you navigate the
   tree rather than pick from one flat list. */
/* Format picker: relabel a deck's format. The deck stays where it is if
   user-placed; an unfiled deck simply re-files under the new format. */
function setDeckFormat(d, fmt) {
  if (!FMT_LABELS[fmt] || deckFormat(d) === fmt) return;
  normalizeDeckBoards(d);
  // The folder decides the rules, so a new format means a new home: out of
  // the old format's folder, into the new format's own folder.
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

function openFolderPicker(d, opts) {
  state._fpDeck = d;
  state._fpIsFolder = !!(opts && opts.folder); // moving a FOLDER, not a deck
  state._fpNav = null; // current level being shown
  renderFolderPicker();
}

function folderDescendantIds(id) {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    (state.folders || []).forEach((f) => {
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    });
  }
  return out;
}

/* Moving uses custom folders. Format is edited separately from organisation. */
function renderFolderPicker() {
  const d = state._fpDeck;
  if (!d) return;
  let el = reusableDialog('folderPicker');
  if (!el) {
    el = document.createElement('div');
    el.className = 'deckpick-scrim card-transfer-backdrop';
    el.id = 'folderPicker';
    brSheetOpen(el, 'folderPicker', () => {
      state._fpDeck = null;
    });
  }
  const nav = state._fpNav;
  const mvFolder = state._fpIsFolder;
  const banned = mvFolder ? folderDescendantIds(d.id) : new Set();
  const here = deckLibraryFolders(nav).filter((folder) => !banned.has(folder.id));
  const path = [{ id: 'root', name: 'Decks' }, ...folderPath(nav)];
  const curName = path.at(-1).name;
  const crumb = path.map((folder, i) => {
    const name = escapeHtml(folder.name);
    if (i === path.length - 1) return `<strong aria-current="location">${name}</strong>`;
    return `<button type="button" class="fp-crumb" data-fp="${encodeURIComponent(folder.id)}">${name}</button>`;
  }).join('<span class="fc-sep" aria-hidden="true">›</span>');
  const rows = here.map((folder) => `
    <button type="button" class="hub-card" data-fpinto="${encodeURIComponent(folder.id)}">
      <span class="hub-icon" aria-hidden="true">${ICONS.folder}</span>
      <span class="hub-copy"><strong>${escapeHtml(folder.name)}</strong><small>${folderSummary(folder)}</small></span>
      <span class="hub-arrow" aria-hidden="true">›</span>
    </button>`).join('');
  const current = (mvFolder ? d.parentId : d.folderId) || null;
  el.innerHTML = cardTransferDialogHtml(
    'Move to…',
    d.name,
    `<nav class="fp-crumbs" aria-label="Destination folder">${crumb}</nav>
     ${rows}
     <button type="button" class="hub-card" id="fpNewSub">
       <span class="hub-icon" aria-hidden="true">${ICONS.folderPlus}</span>
       <span class="hub-copy"><strong>New folder</strong></span>
     </button>`,
    `<button type="button" class="ghost-btn dialog-secondary" id="fpCancel">Cancel</button>
     <button type="button" class="primary-btn" id="fpHere" ${nav === current ? 'disabled' : ''}>Move here</button>`,
  );
  const close = () => brSheetClose('folderPicker');
  wireCardTransferDialog(el, close);
  el.querySelector('#fpCancel').onclick = close;
  el.querySelectorAll('[data-fpinto]').forEach((b) =>
    b.addEventListener('click', () => {
      state._fpNav = decodeURIComponent(b.dataset.fpinto);
      renderFolderPicker();
    }),
  );
  el.querySelectorAll('[data-fp]').forEach((b) =>
    b.addEventListener('click', () => {
      state._fpNav = b.dataset.fp === 'root' ? null : decodeURIComponent(b.dataset.fp);
      renderFolderPicker();
    }),
  );
  document.getElementById('fpNewSub').addEventListener('click', () => {
    openInAppPrompt('New folder', 'Folder name', '', (name) => {
      if (name && name.trim()) {
        const f = createFolder(name.trim(), state._fpNav || null);
        state._fpNav = f.id;
        renderFolderPicker();
      }
    });
  });
  document.getElementById('fpHere').addEventListener('click', () => {
    const dest = state._fpNav || null;
    if (mvFolder) {
      state.decksIndex.forEach(normalizeDeckBoards);
      d.parentId = dest; // a format folder id is a legal parent for a FOLDER
      saveFolders();
      (state.decksIndex || []).forEach((x) => {
        const was = x.format;
        if (deckFormat(x) !== was) persistDeck(x);
      });
      close();
      toast(`Moved to ${curName}.`);
      render();
      return;
    }
    normalizeDeckBoards(d);
    if (isFmtFolder(dest)) {
      // Into an auto folder: unfile the deck and give it that folder's format.
      const fmt = fmtOfFolder(dest);
      d.folderId = null;
      close();
      if (deckFormat(d) !== fmt) setDeckFormat(d, fmt);
      else {
        persistDeck(d);
        toast(`Moved to ${fmtLabelOf(fmt)}.`);
        render();
      }
      return;
    }
    const _was = deckFormat(d);
    d.folderId = dest;
    const _now = deckFormat(d); // the folder's format takes over
    persistDeck(d);
    const where = dest ? folderPath(dest).slice(-1)[0].name : 'Decks';
    close();
    if (_now !== _was)
      setTimeout(() => {
        try {
          toast(`${d.name}: ${fmtLabelOf(_now)}`);
        } catch (e) {}
      }, 1200);
    toast(`Moved to ${where}.`);
    render();
  });
}

/* Lightweight anchored popup menu for tile ⋯ buttons. */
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

function openDeck(id) {
  state.deckQuickAdd = null;
  state.activeDeckId = id;
  state.dockSet = 0; // the tools bar is home base — every visit starts there
  if (!state.searchDeckId) state.searchDeckId = id;
  if (!state.inspireDeckId) state.inspireDeckId = id;
  state.builderTab = 'list';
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
      closeOverlayThen(() => {
        createNewDeck(nm);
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
  { open = true, persist = true, virtual = false } = {},
) {
  // Born where you stand: creating a deck while inside a folder files it there.
  const homeFolder =
    state.screen === 'decks' && !isFmtFolder(state.folderNav) ? state.folderNav || null : null;
  const d = {
    id: uid(),
    name: normalizeDeckName(name),
    admiral: null,
    cards: [],
    maybeboard: [],
    sideboard: [],
    tags: {},
    primer: '',
    virtual,
    format: fmt || fmtAncestorOf(state.screen === 'decks' ? state.folderNav : null) || 'commander',
    folderId: homeFolder,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  if (cmd) {
    d.admiral = playingDeckCopy(cmd);
    logDeckChange(d, { type: 'add', name: cmd.name, card: d.admiral, slot: 'admiral' });
  }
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
