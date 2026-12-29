/* The browser bundle and Node server use the same sync record format. */
const LEGACY_DECK_HOUSE_RULES = [
  'allowCommanderHybridColors',
  'allowBannedDeckCards',
  'enableCommanderSideboards',
];
const DECK_HOUSE_RULES = [...LEGACY_DECK_HOUSE_RULES, 'allowIllegalDeckCards', 'suppressLandWarning'];

// Removing a list clears its general wants too. Another named list can
// still require the same card. Deck proxies are tracked independently.
function withoutWantList(want, id) {
  if (!want.listIds?.includes(id)) return want;
  const listIds = want.listIds.filter(item => item !== id);
  if (!listIds.length) return null;
  const next = { ...want, listIds, unlisted: false };
  if (want.listAddedAt) {
    next.listAddedAt = { ...want.listAddedAt };
    delete next.listAddedAt[id];
  }
  return next;
}

function normalizeDeckHouseRules(rules) {
  return Object.fromEntries(
    DECK_HOUSE_RULES.filter((key) => rules?.[key] === true).map((key) => [key, true]),
  );
}

// Shared decks include card changes only, never raw deck logs, reasons or undo data.
function sharedDeckChanges(entries) {
  if (!Array.isArray(entries)) return [];
  const types = ['add', 'remove', 'addMaybe', 'removeMaybe', 'addSide', 'removeSide',
    'moveBoard', 'toMaybe', 'toMain', 'admiral', 'admiralOff', 'companion', 'bulk'];
  return entries.filter(e => types.includes(e?.type) && Number.isSafeInteger(e.ts) &&
    e.ts > 0 && e.ts < 8640000000000000 && typeof (e.name || e.card?.name) === 'string')
    .sort((a,b) => b.ts - a.ts).slice(0, 30).map(e => {
      const printing = e.printing || e.card?.id;
      return {
        ts: e.ts, type: e.type, name: (e.name || e.card.name).slice(0, 240),
        ...(typeof printing === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(printing)
          ? { printing } : {}),
        ...(e.undone === true ? { undone: true } : {}),
        ...(['main','side','maybe'].includes(e.to) ? { to: e.to } : {}),
      };
    });
}

const SYNC_SCALARS = [
  'globalTags',
  'printPrefs',
  'printPrefsPlaced',
  'trade',
  'priceWatch',
  'draftNames',
  'budgetFloor',
  'lifeFmt',
  'decksView',
  'deckSort',
  'colView',
  'tileCovers',
  'dlView',
  'ptSmart',
];
const SYNC_SOURCES = [
  'collection',
  'collectionTrends',
  'folders',
  'settings:app',
  'lifeSaves',
  ...SYNC_SCALARS,
];
const SYNC_SETTING_FIELDS = [
  'theme',
  'guild',
  'startupPage',
  'lifeDiceTheme',
  'lifeTurnTimer',
  'lifeTableDefaults',
  'hideUpdateNotices',
  'hideCollectionFolderPrices',
  // Keep old account records readable so existing decks can inherit these once.
  ...LEGACY_DECK_HOUSE_RULES,
  'scannerIgnoreSession',
  'scannerNameCooldown',
  'scannerIdThreshold',
  'scannerCornerThreshold',
  'scannerIntervalMs',
  'scannerShowFramerate',
  'scannerLocalMatching',
  'scannerExcludeTheList',
  'scannerExcludePromoSets',
  'scannerExcludedSets',
];
// Older app versions may still submit this record in otherwise valid batches.
// Accept it for compatibility, but never project or restore it in current clients.
const SYNC_RETIRED_SETTING_FIELDS = ['scannerDebounceMs'];

function collectionTrendRecordKey(scope, day) {
  return 'collection-trend:' + day + ':' + encodeURIComponent(scope);
}

function collectionTrendRecordParts(key) {
  const match = /^collection-trend:(\d{4}-\d{2}-\d{2}):(.+)$/.exec(key);
  if (!match) return null;
  try {
    const scope = decodeURIComponent(match[2]);
    if (
      !/^__col:.+/.test(scope) ||
      scope.length > 1000 ||
      scope !== scope.toLowerCase() ||
      scope === '__col:__all__'
    )
      return null;
    if (collectionTrendRecordKey(scope, match[1]) !== key) return null;
    if (new Date(match[1]).toISOString().slice(0, 10) !== match[1]) return null;
    return { day: match[1], scope };
  } catch {
    return null;
  }
}

function syncItemKey(item) {
  return (
    'collection-item:' +
    encodeURIComponent(
      JSON.stringify([
        item.name,
        item.set || '',
        item.cn || '',
        !!item.foil,
        item.cond || '',
        item.binder || '',
      ]),
    )
  );
}

function syncRecordSource(key) {
  if (key.startsWith('collection-trend:'))
    return collectionTrendRecordParts(key) ? 'collectionTrends' : null;
  if (key.startsWith('deck:')) return 'decks';
  if (
    key.startsWith('collection-item:') ||
    key.startsWith('binder:') ||
    key.startsWith('want-list:') ||
    key.startsWith('want:') ||
    key.startsWith('want-exclude:')
  )
    return 'collection';
  if (key.startsWith('folder:')) return 'folders';
  if (
    key.startsWith('setting:') &&
    (SYNC_SETTING_FIELDS.includes(key.slice(8)) ||
      SYNC_RETIRED_SETTING_FIELDS.includes(key.slice(8)))
  )
    return 'settings:app';
  if (key.startsWith('saved-game:')) return 'lifeSaves';
  return SYNC_SCALARS.includes(key) ? key : null;
}

function syncRecordAllowed(key) {
  if (typeof key === 'string' && (key.startsWith('want:') || key.startsWith('want-exclude:'))) {
    try {
      decodeURIComponent(key.slice(key.indexOf(':') + 1));
    } catch {
      return false;
    }
  }
  return (
    typeof key === 'string' && key.length <= 4096 && !!syncRecordSource(key) && !key.endsWith(':')
  );
}

function syncProjectStorage(source, raw) {
  const out = Object.create(null);
  if (raw == null) return out;
  if (SYNC_SCALARS.includes(source)) {
    out[source] = String(raw);
    return out;
  }
  const value = JSON.parse(raw);
  if (source === 'collectionTrends') {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('Invalid collection history');
    for (const [scope, points] of Object.entries(value)) {
      if (!Array.isArray(points)) continue;
      for (const point of points) {
        if (!Array.isArray(point)) continue;
        const key = collectionTrendRecordKey(scope, point[0]);
        const serialized = JSON.stringify(point);
        if (syncRecordValid(key, serialized)) out[key] = serialized;
      }
    }
  } else if (source === 'collection') {
    if (!value || !Array.isArray(value.items) || !Array.isArray(value.binders))
      throw new Error('Invalid collection');
    for (const item of value.items) {
      if (!item || typeof item.name !== 'string') throw new Error('Invalid collection card');
      out[syncItemKey(item)] = JSON.stringify(item);
    }
    for (const binder of value.binders) {
      if (!binder || typeof binder.id !== 'string') throw new Error('Invalid binder');
      out['binder:' + binder.id] = JSON.stringify(binder);
    }
    for (const list of value.wantLists || [])
      out['want-list:' + list.id] = JSON.stringify(list);
    for (const item of value.wantsManual || [])
      out['want:' + encodeURIComponent(item.name)] = JSON.stringify(item);
    for (const name of value.wantsExclude || [])
      out['want-exclude:' + encodeURIComponent(name)] = '1';
  } else if (source === 'folders') {
    if (!Array.isArray(value)) throw new Error('Invalid folders');
    for (const folder of value) out['folder:' + folder.id] = JSON.stringify(folder);
  } else if (source === 'settings:app') {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('Invalid settings');
    for (const field of SYNC_SETTING_FIELDS)
      if (value[field] != null) out['setting:' + field] = JSON.stringify(value[field]);
  } else if (source === 'lifeSaves') {
    if (!Array.isArray(value)) throw new Error('Invalid saved games');
    for (const game of value) {
      if (!game || typeof game.id !== 'string' || !game.d || !Array.isArray(game.d.players))
        throw new Error('Invalid saved game');
      out['saved-game:' + game.id] = JSON.stringify(game);
    }
  }
  return out;
}

function syncRestoreStorage(source, records, previous) {
  if (SYNC_SCALARS.includes(source)) return records[source] ?? null;
  const entries = Object.entries(records).filter(([key]) => syncRecordSource(key) === source);
  if (source === 'collectionTrends') {
    const out = Object.create(null);
    for (const [key, raw] of entries) {
      if (!syncRecordValid(key, raw)) continue;
      const { scope } = collectionTrendRecordParts(key);
      (out[scope] ||= []).push(JSON.parse(raw));
    }
    for (const points of Object.values(out)) points.sort((a, b) => a[0].localeCompare(b[0]));
    return JSON.stringify(out);
  }
  if (source === 'settings:app') {
    const out = {};
    for (const [key, raw] of entries)
      if (SYNC_SETTING_FIELDS.includes(key.slice(8))) out[key.slice(8)] = JSON.parse(raw);
    return JSON.stringify(out);
  }
  if (source === 'folders') return JSON.stringify(entries.map(([, raw]) => JSON.parse(raw)));
  if (source === 'lifeSaves')
    return JSON.stringify(
      entries
        .map(([, raw]) => JSON.parse(raw))
        .sort((a, b) => (b.t || 0) - (a.t || 0) || a.id.localeCompare(b.id))
        .slice(0, 10),
    );
  const out = previous ? JSON.parse(previous) : {};
  out.items = [];
  out.binders = [];
  delete out.wantLists;
  out.wantsManual = [];
  out.wantsExclude = [];
  for (const [key, raw] of entries) {
    if (key.startsWith('collection-item:')) out.items.push(JSON.parse(raw));
    else if (key.startsWith('binder:')) out.binders.push(JSON.parse(raw));
    else if (key.startsWith('want-list:')) (out.wantLists ??= []).push(JSON.parse(raw));
    else if (key.startsWith('want:')) out.wantsManual.push(JSON.parse(raw));
    else if (key.startsWith('want-exclude:'))
      out.wantsExclude.push(decodeURIComponent(key.slice(13)));
  }
  return JSON.stringify(out);
}

// The active offer stays in a/b for older clients. Keep the remaining
// offers in display order, with only the active tab omitted.
function tradeOccupied(t) {
  return !!(t?.a?.length || t?.b?.length || t?.partnerName?.trim?.());
}

function selectTradeDraft(trade, index, name = '') {
  const drafts = [...(trade.drafts || [])];
  const active = Number.isInteger(trade.activeTab) && trade.activeTab >= 0 && trade.activeTab <= drafts.length
    ? trade.activeTab : 0;
  let activeTab = index;
  if (tradeOccupied(trade)) {
    const {a,b,partnerName = ''} = trade;
    drafts.splice(active, 0, {a,b,partnerName});
    if (index >= active) activeTab++;
  }
  if (index < 0) return {a:[], b:[], partnerName:name, activeTab:drafts.length, drafts};
  const [next] = drafts.splice(activeTab, 1);
  if (!next) return null;
  return {a:next.a, b:next.b, partnerName:next.partnerName || '', activeTab, drafts};
}

function syncRecordValid(key, raw) {
  if (!syncRecordAllowed(key) || typeof raw !== 'string') return false;
  if (SYNC_SCALARS.includes(key)) return true;
  try {
    const value = JSON.parse(raw);
    if (key.startsWith('collection-trend:')) {
      const parts = collectionTrendRecordParts(key);
      return (
        !!parts &&
        Array.isArray(value) &&
        (value.length === 2 || value.length === 3) &&
        value[0] === parts.day &&
        typeof value[1] === 'number' &&
        Number.isFinite(value[1]) &&
        value[1] >= 0 &&
        (value.length === 2 || (Number.isSafeInteger(value[2]) && value[2] >= 0))
      );
    }
    if (key === 'setting:scannerExcludedSets')
      return (
        Array.isArray(value) &&
        value.length <= 1000 &&
        value.every((code) => typeof code === 'string' && /^[a-z0-9]{2,12}$/.test(code))
      );
    if (key === 'setting:scannerDebounceMs')
      return Number.isInteger(value) && value >= 0 && value <= 60000;
    if (key === 'setting:scannerIdThreshold' || key === 'setting:scannerCornerThreshold')
      return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
    if (key === 'setting:scannerIntervalMs')
      return Number.isInteger(value) && value >= 100 && value <= 10000;
    // Older clients can still send the retired rotate preference.
    if (key === 'setting:lifeTableDefaults')
      return (
        value != null &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.entries(value).every(
          ([name, entry]) =>
            /^(autoKill|admiralDamage|poison|salty|rotate)$/.test(name) && typeof entry === 'boolean',
        )
      );
    if (
      key === 'setting:lifeTurnTimer' ||
      key === 'setting:hideUpdateNotices' ||
      key === 'setting:hideCollectionFolderPrices' ||
      key === 'setting:allowCommanderHybridColors' ||
      key === 'setting:allowBannedDeckCards' ||
      key === 'setting:enableCommanderSideboards' ||
      key === 'setting:scannerIgnoreSession' ||
      key === 'setting:scannerNameCooldown' ||
      key === 'setting:scannerShowFramerate' ||
      key === 'setting:scannerLocalMatching' ||
      key === 'setting:scannerExcludeTheList' ||
      key === 'setting:scannerExcludePromoSets'
    )
      return typeof value === 'boolean';
    if (key.startsWith('setting:')) return typeof value === 'string' && value.length <= 80;
    if (key.startsWith('want-exclude:')) return value === 1;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    if (key.startsWith('deck:'))
      return (
        value.id === key.slice(5) &&
        Array.isArray(value.cards) &&
        (value.sideboard == null || Array.isArray(value.sideboard)) &&
        (value.maybeboard == null || Array.isArray(value.maybeboard)) &&
        (value.houseRules == null ||
          (typeof value.houseRules === 'object' &&
            !Array.isArray(value.houseRules) &&
            Object.values(value.houseRules).every((rule) => typeof rule === 'boolean')))
      );
    if (key.startsWith('saved-game:'))
      return (
        value.id === key.slice(11) &&
        value.d &&
        Array.isArray(value.d.players) &&
        Number.isFinite(value.t)
      );
    if (key.startsWith('want-list:')) return value.id === key.slice(10) &&
      /^[a-zA-Z0-9_-]{1,80}$/.test(value.id) && typeof value.name === 'string' &&
      !!value.name.trim() && value.name.length <= 80 &&
      (value.shareType === undefined || ['friends', 'private'].includes(value.shareType));
    if (key.startsWith('binder:')) return value.id === key.slice(7);
    if (key.startsWith('folder:')) return value.id === key.slice(7);
    if (key.startsWith('collection-item:'))
      return typeof value.name === 'string' && syncItemKey(value) === key;
    if (key.startsWith('want:'))
      return typeof value.name === 'string' && 'want:' + encodeURIComponent(value.name) === key &&
        (value.listIds == null || (Array.isArray(value.listIds) &&
          value.listIds.every(id=>typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id))));
  } catch {}
  return false;
}

if (typeof module !== 'undefined' && module.exports)
  module.exports = {
    SYNC_SCALARS,
    SYNC_SOURCES,
    SYNC_SETTING_FIELDS,
    LEGACY_DECK_HOUSE_RULES,
    normalizeDeckHouseRules,
    withoutWantList,
    sharedDeckChanges,
    collectionTrendRecordKey,
    syncItemKey,
    syncRecordSource,
    syncRecordAllowed,
    syncProjectStorage,
    syncRestoreStorage,
    syncRecordValid,
    tradeOccupied,
    selectTradeDraft,
  };
