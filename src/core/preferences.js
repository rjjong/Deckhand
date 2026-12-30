// core / preferences

const LIFE_DICE_THEMES = {
  obsidian: { name: 'Obsidian', body: '#39295e', face: '#24183d', text: '#f3e7ff' },
  ivory: { name: 'Ivory', body: '#cbad78', face: '#f1dfba', text: '#2c1e19' },
  ember: { name: 'Ember', body: '#a43928', face: '#671d17', text: '#fff0d6' },
};

function normalizeLifeDiceTheme(value) {
  return typeof value === 'string' && Object.hasOwn(LIFE_DICE_THEMES, value) ? value : 'obsidian';
}

function normalizeScannerSettings(value = {}) {
  const number = (key, fallback, min, max) =>
    typeof value?.[key] === 'number' && Number.isFinite(value[key])
      ? Math.max(min, Math.min(max, value[key]))
      : fallback;
  return {
    scannerIgnoreSession: value?.scannerIgnoreSession === true,
    scannerNameCooldown: value?.scannerNameCooldown === true,
    scannerIdThreshold: number('scannerIdThreshold', 0.6, 0, 1),
    scannerCornerThreshold: number('scannerCornerThreshold', 0.02, 0, 1),
    scannerIntervalMs: Math.round(number('scannerIntervalMs', 200, 100, 10000)),
    scannerShowFramerate: value?.scannerShowFramerate === true,
    scannerLocalMatching: value?.scannerLocalMatching === true,
    scannerExcludeTheList: value?.scannerExcludeTheList !== false,
    scannerExcludePromoSets: value?.scannerExcludePromoSets !== false,
    scannerExcludedSets: Array.isArray(value?.scannerExcludedSets)
      ? [
          ...new Set(
            value.scannerExcludedSets
              .filter((code) => typeof code === 'string' && /^[a-z0-9]{2,12}$/i.test(code))
              .map((code) => code.toLowerCase()),
          ),
        ]
          .sort()
          .slice(0, 1000)
      : [],
  };
}

function deviceAppearanceDefaults() {
  const dark =
    typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia('(prefers-color-scheme: dark)').matches
      : true;
  return { theme: dark ? 'dark' : 'light', guild: dark ? 'rakdos' : 'azorius' };
}

function normalizeLifeTableDefaults(settings) {
  return Object.fromEntries(
    ['autoKill', 'admiralDamage', 'poison', 'salty']
      .filter((key) => typeof settings?.[key] === 'boolean')
      .map((key) => [key, settings[key]]),
  );
}

function applyLifeTableDefaults() {
  Object.assign(state.life.settings, state.lifeTableDefaults);
}

function legacyDeckSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(LS_PREFIX + 'settings:app'));
    return Object.fromEntries(
      LEGACY_DECK_HOUSE_RULES.filter((key) => typeof saved?.[key] === 'boolean').map((key) => [
        key,
        saved[key],
      ]),
    );
  } catch {
    return {};
  }
}

async function loadSettings() {
  Object.assign(state, deviceAppearanceDefaults());
  state.priceCache = loadPriceCache();
  state.collection = loadCollection();
  state.startupPage = 'home';
  state.lifeDiceTheme = 'obsidian';
  state.lifeTurnTimer = false;
  state.lifeTableDefaults = {};
  state.hideUpdateNotices = false;
  state.hideCollectionFolderPrices = false;
  Object.assign(state, normalizeScannerSettings());
  try {
    const raw = localStorage.getItem(LS_PREFIX + 'settings:app');
    if (raw) {
      const s = JSON.parse(raw);
      if (Object.hasOwn(s, 'scannerDebounceMs')) {
        delete s.scannerDebounceMs;
        localStorage.setItem(LS_PREFIX + 'settings:app', JSON.stringify(s));
      }
      if (s.theme === 'dark' || s.theme === 'light') state.theme = s.theme;
      if (s.guild && GUILDS.some((g) => g.k === s.guild)) state.guild = s.guild;
      // Upgrade the former default once per device; preserve custom intervals
      // and allow the user to choose 650 ms again after this upgrade.
      const timingKey = LS_PREFIX + 'scanner:timing-v2';
      if (!localStorage.getItem(timingKey)) {
        if (s.scannerIntervalMs === 650) {
          s.scannerIntervalMs = 200;
          localStorage.setItem(LS_PREFIX + 'settings:app', JSON.stringify(s));
        }
        localStorage.setItem(timingKey, '1');
      }
      if (STARTUP_PAGES.includes(s.startupPage)) state.startupPage = s.startupPage;
      state.lifeDiceTheme = normalizeLifeDiceTheme(s.lifeDiceTheme);
      state.lifeTurnTimer = s.lifeTurnTimer === true;
      state.lifeTableDefaults = normalizeLifeTableDefaults(s.lifeTableDefaults);
      state.hideUpdateNotices = s.hideUpdateNotices === true;
      state.hideCollectionFolderPrices = s.hideCollectionFolderPrices === true;
      Object.assign(state, normalizeScannerSettings(s));
    }
  } catch (e) {
    /* no settings saved yet */
  }
  if (state.life && !state.life.setupDone) applyLifeTableDefaults();
  applyTheme();
  if (state.lifeOpen) syncLifeTurnTimer();
}

async function persistSettings() {
  try {
    localStorage.setItem(
      LS_PREFIX + 'settings:app',
      JSON.stringify({
        theme: state.theme,
        guild: state.guild,
        startupPage: state.startupPage,
        lifeDiceTheme: normalizeLifeDiceTheme(state.lifeDiceTheme),
        lifeTurnTimer: state.lifeTurnTimer === true,
        lifeTableDefaults: state.lifeTableDefaults,
        hideUpdateNotices: state.hideUpdateNotices === true,
        hideCollectionFolderPrices: state.hideCollectionFolderPrices === true,
        ...legacyDeckSettings(),
        ...normalizeScannerSettings(state),
      }),
    );
  } catch (e) {
    console.error(e);
  }
}

function applyTheme() {
  const g = currentGuild();
  // Keep the selected black base even when the device supplied a light default.
  document.documentElement.setAttribute('data-theme', g.theme || state.theme);
  document.documentElement.setAttribute('data-mode', 'commander'); // the one palette; the attribute name is historic
  document.documentElement.setAttribute('data-main', g.main);
  document.documentElement.setAttribute('data-side', g.side);
  // The browser chrome follows the ink colour of the chosen guild.
  try {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', GUILD_SWATCH[g.main][0]);
  } catch (e) {}
  // The typing cursor wears the SECONDARY colour of the pairing, as a tint
  // that stands out on the fields (which are that colour's surface).
  const caret = CARET_BY_SIDE[g.side] || CARET_BY_SIDE.U;
  document.documentElement.style.setProperty('--caret', caret);
  // The count's red: the LIGHT red tint where it sits on a dark surface,
  // the deep red on a light one (a white main colour = a light page; a
  // white second colour = light tiles).
  document.documentElement.style.setProperty('--count-bad', g.main === 'W' ? '#B5484D' : '#F4B6A2');
  document.documentElement.style.setProperty(
    '--count-bad-tile',
    g.side === 'W' ? '#B5484D' : '#F4B6A2',
  );
  // The Android app draws the cursor's grab handle itself: tell it too.
  try {
    if (window.DeckhandNotify && typeof DeckhandNotify.setAccent === 'function')
      DeckhandNotify.setAccent(caret);
  } catch (e) {}
  document.title = brandTitle();
}

const CARET_BY_SIDE = { W: '#8A6A1E', U: '#A6D0EE', B: '#D6D1CA', R: '#F4B6A2', G: '#B4DAB4' };

function scheduleSave(deck, options) {
  reconcilePlayingOwnership(deck, { skipDeck: deck });
  recordDeckEdit(deck, options);
  deck._saveStatus = 'saving';
  updateSaveIndicator();
  clearTimeout(saveTimers[deck.id]);
  saveTimers[deck.id] = setTimeout(async () => {
    deck.updatedAt = Date.now();
    await persistDeck(deck);
    deck._saveStatus = 'saved';
    updateSaveIndicator();
  }, 550);
}

function updateSaveIndicator() {
  const el = document.getElementById('saveIndicator');
  const deck = getDeck(state.activeDeckId);
  if (!el || !deck) return;
  const saving = deck._saveStatus === 'saving';
  if (el) el.textContent = saving ? 'Saving…' : 'Saved';
  el.classList.toggle('saving', saving);
}
