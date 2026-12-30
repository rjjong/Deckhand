// Account-bound sync with this app's server. SQLite is the shared source; the
// browser remains usable offline. Each deck, collection row, preference,
// folder and saved game is a separate last-change-wins record.
const SYNC_KEYS = new Set(SYNC_SOURCES);
const SYNC_URL = '/api/sync';
const nativeStorageGet = Storage.prototype.getItem;
const nativeStorageSet = Storage.prototype.setItem;
function _lsSetRaw(key, value) {
  const local = this === window.localStorage;
  const stored = local ? packWorkspaceJSON(key, value) : value;
  try {
    nativeStorageSet.call(this, key, stored);
  } catch (error) {
    // Prefer the active account's library and sync markers over rebuildable
    // price lookups. Keep price history, other workspaces and backups intact.
    if (
      !local ||
      error.name !== 'QuotaExceededError' ||
      typeof key !== 'string' ||
      !key.startsWith(LS_PREFIX)
    )
      throw error;
    const source = key.slice(LS_PREFIX.length);
    if (
      !SYNC_KEYS.has(source) &&
      !['syncState', 'syncMeta'].includes(source) &&
      !source.startsWith('deck:')
    )
      throw error;
    _lsDelRaw.call(this, LS_PREFIX + 'prices');
    _lsDelRaw.call(this, LS_PREFIX + 'syncDiagnostics');
    for (let i = this.length - 1; i >= 0; i--) {
      const cached = this.key(i);
      if (cached?.startsWith(LS_PREFIX + 'deckPrice:')) _lsDelRaw.call(this, cached);
    }
    nativeStorageSet.call(this, key, stored);
  }
}
const _lsDelRaw = Storage.prototype.removeItem;
let _syncQuiet = 0,
  _syncTimer = null,
  _syncBusy = false,
  _syncGeneration = 0;
let _syncController = null,
  _syncClock = 0,
  _syncSessionRefreshAt = 0;

function syncState() {
  if (state._syncSt === undefined) {
    try {
      state._syncSt = JSON.parse(localStorage.getItem(LS_PREFIX + 'syncState') || 'null');
    } catch {
      state._syncSt = null;
    }
  }
  return state._syncSt || null;
}

function syncSaveState() {
  _lsSetRaw.call(localStorage, LS_PREFIX + 'syncState', JSON.stringify(state._syncSt || null));
  syncPaintStatus();
}

function syncPaintStatus() {
  paintAccountWarnings();
  paintBackupReminder();
  const issue = document.getElementById('accountSyncIssue');
  if (issue) issue.textContent = syncIssueLabel();
  syncPaintLast();
}

function syncPaintLast() {
  const last = document.getElementById('syncLastLine');
  if (last) last.textContent = syncLastLabel();
}

function syncMeta() {
  if (!state._syncMeta) {
    try {
      state._syncMeta = JSON.parse(localStorage.getItem(LS_PREFIX + 'syncMeta') || '{}');
    } catch {
      state._syncMeta = {};
    }
  }
  return state._syncMeta;
}

function syncSaveMeta() {
  // Merge writes from another tab before storing, and flush immediately so
  // closing the app cannot lose an offline edit's change marker.
  let fresh = {};
  try {
    fresh = JSON.parse(localStorage.getItem(LS_PREFIX + 'syncMeta') || '{}');
  } catch {}
  const meta = syncMeta();
  for (const [key, value] of Object.entries(fresh))
    if (syncRecordAllowed(key) && value.t > (meta[key]?.t || 0)) meta[key] = value;
  _lsSetRaw.call(localStorage, LS_PREFIX + 'syncMeta', JSON.stringify(meta));
}

function syncNoteChanges(changes) {
  if (_syncQuiet || !changes.length) return;
  const meta = syncMeta();
  _syncClock = Math.max(
    Date.now(),
    _syncClock + 1,
    ...changes.map(([key]) => (meta[key]?.t || 0) + 1),
  );
  for (const [key, deleted] of changes)
    if (syncRecordAllowed(key)) meta[key] = deleted ? { t: _syncClock, d: 1 } : { t: _syncClock };
  syncSaveMeta();
  if (syncState()) syncSoon();
}

function syncTouchDeck(id, deleted) {
  if (id) syncNoteChanges([['deck:' + id, deleted]]);
}

function syncTrackStorage(source, before, after) {
  if (_syncQuiet || !SYNC_KEYS.has(source) || before === after) return;
  let old, next;
  try {
    next = syncProjectStorage(source, after);
  } catch {
    // Let the normal loader recover malformed local data; never upload it.
    return;
  }
  try {
    old = syncProjectStorage(source, before);
  } catch {
    old = Object.create(null);
  }
  const rotatingGames =
    source === 'lifeSaves' &&
    Object.keys(next).length >= 10 &&
    Object.keys(next).some((key) => !Object.hasOwn(old, key));
  const changes = [];
  for (const key of new Set([...Object.keys(old), ...Object.keys(next)])) {
    if (old[key] === next[key]) continue;
    // The Life page keeps the ten most recent games locally. Evicting an
    // older game from that view must not erase another device's save.
    if (rotatingGames && !Object.hasOwn(next, key)) continue;
    changes.push([key, !Object.hasOwn(next, key)]);
  }
  syncNoteChanges(changes);
}

try {
  Storage.prototype.getItem = function (key) {
    const value = nativeStorageGet.call(this, key);
    if (
      this === window.localStorage &&
      key === collectionKey &&
      value?.startsWith(collectionMarker)
    )
      return readCollectionSnapshot(value);
    return this === window.localStorage && workspaceJSON.test(key)
      ? unpackWorkspaceJSON(value)
      : value;
  };
  Storage.prototype.setItem = function (key, value) {
    const tracked =
      this === window.localStorage &&
      typeof key === 'string' &&
      key.startsWith(LS_PREFIX) &&
      SYNC_KEYS.has(key.slice(LS_PREFIX.length));
    const before = tracked ? this.getItem(key) : null;
    _lsSetRaw.call(this, key, value);
    if (tracked) syncTrackStorage(key.slice(LS_PREFIX.length), before, String(value));
  };
  Storage.prototype.removeItem = function (key) {
    const tracked =
      this === window.localStorage &&
      typeof key === 'string' &&
      key.startsWith(LS_PREFIX) &&
      SYNC_KEYS.has(key.slice(LS_PREFIX.length));
    const before = tracked ? this.getItem(key) : null;
    _lsDelRaw.call(this, key);
    if (tracked) syncTrackStorage(key.slice(LS_PREFIX.length), before, null);
  };
} catch {}

function syncSoon(ms = 300) {
  clearTimeout(_syncTimer);
  _syncTimer = setTimeout(() => syncRun('change'), ms);
}

function syncRetryWait(ms, signal) {
  return new Promise((resolve, reject) => {
    function abort() {
      clearTimeout(timer);
      reject(signal.reason || new DOMException('Aborted', 'AbortError'));
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

function syncResponseValid(result, body) {
  const recordMap = (value) => value && typeof value === 'object' && !Array.isArray(value);
  if (
    result?.ok !== true ||
    result.protocol !== 2 ||
    !Number.isSafeInteger(result.rev) ||
    result.rev < 0
  )
    return false;
  if (body.op === 'probe') return true;
  if (body.after && result.rev !== body.after.until) return false;
  if (result.rev < (body.since || 0) || !recordMap(result.changes) || !recordMap(result.current))
    return false;
  const next = result.more;
  return (
    next === null ||
    (recordMap(next) &&
      Number.isSafeInteger(next.r) &&
      next.r >= (body.since || 0) &&
      next.r <= result.rev &&
      next.until === result.rev &&
      typeof next.k === 'string')
  );
}

async function syncExchange(body, request) {
  const response = await fetch(SYNC_URL, request);
  const failure = (message, name = 'Error') =>
    Object.assign(new Error(message), {
      name,
      status: response.status,
      ref: response.headers.get('x-deckhand-sync-ref'),
      retryAfter: response.headers.has('retry-after'),
    });
  if (response.type === 'opaqueredirect') {
    void _netCheckServer();
    throw failure('signin_required');
  }
  let result;
  try {
    result = await response.json();
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    if (response.status === 401) {
      void _netCheckServer();
      throw failure('signin_required');
    }
    if (!response.ok) throw failure('http ' + response.status);
    // Keep diagnostics useful without retaining an unexpected page or parser message.
    const html = response.headers.get('content-type')?.includes('text/html');
    throw failure('sync_response', html ? 'SyncHtmlError' : error.name);
  }
  if (!response.ok || (result?.ok === false && result.error))
    throw failure(result?.error || 'http ' + response.status);
  // Never acknowledge an upload or advance the cursor on a partial reply.
  if (!syncResponseValid(result, body)) throw failure('sync_response', 'SyncProtocolError');
  return result;
}

async function syncCall(body, _unused, signal) {
  // SQLite resolves records by timestamp. Replay the very same parcel even if
  // the server committed it before the connection dropped. A later edit keeps
  // its own newer timestamp and is picked up by the next run.
  const owner = accountSession?.user?.id;
  const csrf = accountSession?.csrf;
  const generation = _syncGeneration;
  const delays = [650, 2000];
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timeout = setTimeout(abort, 30000);
  try {
    const request = {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrf || '',
        accept: 'application/json',
        'x-requested-with': 'XMLHttpRequest',
      },
      credentials: 'same-origin',
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
      redirect: 'manual',
    };
    for (let attempt = 0; ; attempt++) {
      try {
        return await syncExchange(body, request);
      } catch (error) {
        const transient =
          [502, 503, 504].includes(error.status) ||
          (error.status === 200 && error.message === 'sync_response') ||
          (!error.status && error.name === 'TypeError');
        if (
          !transient ||
          error.retryAfter ||
          attempt >= delays.length ||
          controller.signal.aborted ||
          navigator.onLine === false
        )
          throw error;
        await syncRetryWait(delays[attempt] + Math.random() * 200, controller.signal);
        if (
          generation !== _syncGeneration ||
          accountSession?.user?.id !== owner ||
          accountSession?.csrf !== csrf ||
          !accountWorkspaceCurrent()
        )
          throw new Error('cancelled');
        if (navigator.onLine === false) throw error;
      }
    }
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

function syncSnapshot(decks = state.decksIndex) {
  const out = Object.create(null);
  for (const deck of decks || []) {
    const clean = { ...deck };
    delete clean._saveStatus;
    out['deck:' + deck.id] = JSON.stringify(slimDeckForSave(clean));
  }
  for (const source of SYNC_SOURCES) {
    let raw = localStorage.getItem(LS_PREFIX + source);
    if (source === 'settings:app' && raw == null)
      raw = JSON.stringify({
        theme: state.theme,
        guild: state.guild,
        startupPage: state.startupPage,
        lifeDiceTheme: normalizeLifeDiceTheme(state.lifeDiceTheme),
        lifeTurnTimer: state.lifeTurnTimer === true,
        lifeTableDefaults: state.lifeTableDefaults,
        hideUpdateNotices: state.hideUpdateNotices === true,
        hideCollectionFolderPrices: state.hideCollectionFolderPrices === true,
        ...normalizeScannerSettings(state),
      });
    Object.assign(out, syncProjectStorage(source, raw));
  }
  return out;
}

async function syncReadSnapshot() {
  collectionTrendHistory(); // Upgrade this device's existing local history before seeding/uploading.
  let persisted;
  // A local save may finish while IndexedDB is returning an older read.
  // Retry in that case so each value travels with its own change marker.
  for (;;) {
    while (deckStorageJobs.size) await Promise.all([...deckStorageJobs.values()]);
    const before = JSON.stringify(
      Object.entries(syncMeta()).filter(([key]) => key.startsWith('deck:')),
    );
    persisted = await deckDbAll();
    await flushCollection();
    const after = JSON.stringify(
      Object.entries(syncMeta()).filter(([key]) => key.startsWith('deck:')),
    );
    if (!deckStorageJobs.size && !collectionJob && before === after) break;
  }
  // IndexedDB is authoritative, so skip serializing the in-memory decks.
  const snapshot = syncSnapshot([]);
  for (const [key, raw] of Object.entries(persisted || {})) {
    const name = key.startsWith(LS_PREFIX) ? key.slice(LS_PREFIX.length) : key;
    if (name.startsWith('deck:'))
      snapshot[name] = typeof raw === 'string' ? raw : JSON.stringify(raw);
  }
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(LS_PREFIX + 'deck:') && snapshot[key.slice(LS_PREFIX.length)] == null)
      snapshot[key.slice(LS_PREFIX.length)] = localStorage.getItem(key);
  }
  return { values: snapshot, meta: JSON.parse(JSON.stringify(syncMeta())) };
}

function syncValueOf(key) {
  return syncSnapshot()[key] ?? null;
}

function syncPending(snapshot = syncSnapshot(), metadata = syncMeta()) {
  const linked = syncState(),
    out = Object.create(null);
  if (!linked) return out;
  for (const [key, meta] of Object.entries(metadata)) {
    if (!syncRecordAllowed(key) || !(meta.t > (linked.sent?.[key] || 0))) continue;
    // A saved game may have aged out of the device's ten-game view.
    if (key.startsWith('saved-game:') && !meta.d && snapshot[key] == null) continue;
    out[key] =
      meta.d || snapshot[key] == null ? { t: meta.t, del: 1 } : { t: meta.t, v: snapshot[key] };
  }
  return out;
}

// Recheck only the change markers after an upload. Avoid serializing the
// library again just to find out whether another edit arrived mid-request.
function syncHasPending(linked) {
  let games;
  for (const [key, meta] of Object.entries(syncMeta())) {
    if (!syncRecordAllowed(key) || !(meta.t > (linked.sent?.[key] || 0))) continue;
    if (key.startsWith('saved-game:') && !meta.d) {
      // Old games may already have aged out of the local ten-game list.
      const source = syncRecordSource(key);
      games ??= syncProjectStorage(source, localStorage.getItem(LS_PREFIX + source));
      if (games[key] == null) continue;
    }
    return true;
  }
  return false;
}

function syncSeed(t, snapshot = syncSnapshot()) {
  const meta = syncMeta();
  for (const key of Object.keys(snapshot))
    if (syncRecordAllowed(key) && !meta[key]) meta[key] = { t };
  syncSaveMeta();
}

function syncSessionValid(linked, generation) {
  if (syncState() !== linked || generation !== _syncGeneration) throw new Error('cancelled');
}

async function syncApply(changes, linked = syncState(), generation = _syncGeneration) {
  if (!linked) return 0;
  const meta = syncMeta();
  let applied = 0;
  const rest = {};
  for (const [key, change] of Object.entries(changes || {})) {
    if (
      !syncRecordAllowed(key) ||
      !change ||
      !Number.isFinite(change.t) ||
      (!change.del && !syncRecordValid(key, change.v))
    )
      continue;
    syncSessionValid(linked, generation);
    if ((meta[key]?.t || 0) > change.t) continue;
    if (!key.startsWith('deck:')) {
      rest[key] = change;
      continue;
    }
    const id = key.slice(5);
    await syncFlushDeck(id);
    syncSessionValid(linked, generation);
    if ((meta[key]?.t || 0) > change.t) continue;
    const index = state.decksIndex.findIndex((deck) => deck.id === id);
    const deck = index >= 0 ? state.decksIndex[index] : null;
    const value = change.del ? null : JSON.parse(change.v);
    if (value) value.name = normalizeDeckName(value.name);
    const clean = deck ? { ...deck } : null;
    if (clean) delete clean._saveStatus;
    const identical = !change.del && clean && JSON.stringify(slimDeckForSave(clean)) === change.v;
    if (!identical) {
      if (deck && !change.del) await dvNoteDeck(deck, 'presync');
      syncSessionValid(linked, generation);
      if ((meta[key]?.t || 0) > change.t) continue;
      if (change.del) {
        await deckDbDelete(LS_PREFIX + key);
        _lsDelRaw.call(localStorage, LS_PREFIX + key);
        await syncFlushDeck(id);
        syncSessionValid(linked, generation);
        if ((meta[key]?.t || 0) > change.t) {
          const latest = state.decksIndex.find((item) => item.id === id);
          if (latest) await persistDeck(latest);
          continue;
        }
        const currentIndex = state.decksIndex.findIndex((item) => item.id === id);
        if (currentIndex >= 0) state.decksIndex.splice(currentIndex, 1);
        if (state.activeDeckId === id) state.activeDeckId = null;
      } else {
        const serialized = JSON.stringify(value);
        if (!(await deckDbPutMany([[LS_PREFIX + key, serialized]])))
          _lsSetRaw.call(localStorage, LS_PREFIX + key, serialized);
        await syncFlushDeck(id);
        syncSessionValid(linked, generation);
        if ((meta[key]?.t || 0) > change.t) {
          const latest = state.decksIndex.find((item) => item.id === id);
          if (latest) await persistDeck(latest);
          else await deckDbDelete(LS_PREFIX + key);
          continue;
        }
        const currentIndex = state.decksIndex.findIndex((item) => item.id === id);
        if (currentIndex >= 0) state.decksIndex[currentIndex] = value;
        else state.decksIndex.push(value);
      }
      applied++;
    }
    meta[key] = change.del ? { t: change.t, d: 1 } : { t: change.t };
    linked.sent[key] = change.t;
  }
  // Re-read after asynchronous deck writes so an edit made while they were
  // saving is considered before applying collection/settings/game records.
  await flushCollection();
  syncSessionValid(linked, generation);
  const snapshot = Object.keys(rest).length ? syncSnapshot([]) : {},
    sources = new Set();
  for (const [key, change] of Object.entries(rest)) {
    syncSessionValid(linked, generation);
    if ((meta[key]?.t || 0) > change.t) continue;
    const value = change.del ? undefined : change.v;
    if (snapshot[key] !== value) {
      if (change.del) delete snapshot[key];
      else snapshot[key] = value;
      sources.add(syncRecordSource(key));
      applied++;
    }
  }
  if (sources.has('collection')) {
    const value = syncRestoreStorage('collection', snapshot, localStorage.getItem(collectionKey));
    const edit = collectionEdit;
    const clock = _syncClock;
    await commitCollection(value, {
      validate() {
        syncSessionValid(linked, generation);
        if (edit !== collectionEdit || clock !== _syncClock) throw new Error('collection_changed');
      },
    });
    syncSessionValid(linked, generation);
    if (edit !== collectionEdit) throw new Error('collection_changed');
    state.collection = loadCollection();
  }
  for (const source of sources) {
    if (source === 'collection') continue;
    const value = syncRestoreStorage(source, snapshot, localStorage.getItem(LS_PREFIX + source));
    if (value == null) _lsDelRaw.call(localStorage, LS_PREFIX + source);
    else _lsSetRaw.call(localStorage, LS_PREFIX + source, value);
  }
  for (const [key, change] of Object.entries(rest)) {
    if ((meta[key]?.t || 0) > change.t) continue;
    meta[key] = change.del ? { t: change.t, d: 1 } : { t: change.t };
    linked.sent[key] = change.t;
  }
  if (sources.has('collectionTrends')) {
    _collectionTrends = null;
    refreshCollectionHistoryPage();
  }
  if (sources.has('folders')) state.folders = loadFolders();
  if (sources.has('globalTags')) state.globalTags = loadGlobalTags();
  if (sources.has('printPrefs')) state._printPrefs = null;
  if (sources.has('trade')) {
    state.trade = null;
    loadTrade();
  }
  if (sources.has('priceWatch')) state._pw = null;
  if (sources.has('settings:app')) {
    await loadSettings();
  }
  state._ownedSet = null;
  state.decksIndex.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  reconcilePlayingOwnership();
  syncSaveMeta();
  if (applied && typeof queueDailyPush === 'function') queueDailyPush();
  return applied;
}

async function syncFlushDeck(id) {
  await waitForDeckStorage(id);
  const deck = state.decksIndex.find((item) => item.id === id);
  if (deck?._saveStatus === 'saving') {
    clearTimeout(saveTimers[id]);
    await persistDeck(deck);
    deck._saveStatus = 'saved';
  }
}

async function syncFlushDecks() {
  for (const deck of state.decksIndex || []) await syncFlushDeck(deck.id);
}

async function syncRun(why = 'manual') {
  const linked = syncState(),
    generation = _syncGeneration;
  if (
    !linked?.accountId ||
    linked.accountId !== ACCOUNT_OWNER ||
    accountSession?.user?.id !== linked.accountId ||
    !accountSession.csrf ||
    !accountWorkspaceCurrent() ||
    _syncBusy ||
    !state.homeLoaded ||
    navigator.onLine === false
  )
    return null;
  clearTimeout(_syncTimer);
  _syncBusy = true;
  syncPaintLast();
  _syncController = new AbortController();
  syncReport(linked);
  let stage = 'persist', pendingCount = 0;
  let applied = 0;
  try {
    await syncFlushDecks();
    stage = 'prepare';
    const captured = await syncReadSnapshot();
    const snapshot = captured.values;
    syncSessionValid(linked, generation);
    if (linked.protocol !== 2) {
      const old = syncMeta();
      state._syncMeta = {};
      // Restart the revision stream after upgrading older local record metadata.
      for (const key of Object.keys(snapshot))
        state._syncMeta[key] = { t: old[key]?.t || old[syncRecordSource(key)]?.t || 1 };
      for (const [key, entry] of Object.entries(old))
        if (syncRecordAllowed(key) && entry.d) state._syncMeta[key] = entry;
      _lsSetRaw.call(localStorage, LS_PREFIX + 'syncMeta', JSON.stringify(state._syncMeta));
      linked.protocol = 2;
      linked.rev = 0;
      linked.sent = {};
      captured.meta = JSON.parse(JSON.stringify(syncMeta()));
    }
    if (linked.collectionTrendsVersion !== 1) {
      // Older clients skipped this record type while still advancing their
      // revision cursor. Re-read cloud-only dates once after upgrading.
      linked.rev = 0;
      linked.collectionTrendsVersion = 1;
    }
    const pending = syncPending(snapshot, captured.meta);
    pendingCount = Object.keys(pending).length;
    if (!pendingCount) {
      stage = 'probe';
      const probe = await syncCall({ op: 'probe' }, null, _syncController.signal);
      syncSessionValid(linked, generation);
      stage = 'apply';
      if (probe.rev === linked.rev) {
        const migrated = await migrateLegacyDeckHouseRules();
        syncSessionValid(linked, generation);
        linked.last = Date.now();
        linked.err = null;
        syncSaveState();
        if (syncHasPending(linked)) syncSoon();
        if (migrated && !state.overlayStack.length) render();
        return migrated;
      }
    }
    stage = 'prepare';
    const parcels = [];
    let parcel = {},
      bytes = 0;
    for (const [key, value] of Object.entries(pending)) {
      const length = new TextEncoder().encode(JSON.stringify(value)).length + key.length;
      if (bytes && bytes + length > 3_000_000) {
        parcels.push(parcel);
        parcel = {};
        bytes = 0;
      }
      parcel[key] = value;
      bytes += length;
    }
    parcels.push(parcel);
    const since = linked.rev || 0;
    let response;
    for (const changes of parcels) {
      stage = pendingCount ? 'upload' : 'download';
      response = await syncCall({ op: 'sync', since, changes }, null, _syncController.signal);
      syncSessionValid(linked, generation);
      stage = 'apply';
      applied += await syncApply({ ...response.changes, ...response.current }, linked, generation);
      for (const [key, value] of Object.entries(changes))
        linked.sent[key] = Math.max(linked.sent[key] || 0, value.t);
      syncSaveState();
    }
    let pages = 0;
    while (response.more) {
      stage = 'download';
      if (++pages > 100) throw new Error('pagination');
      response = await syncCall(
        { op: 'sync', since, after: response.more },
        null,
        _syncController.signal,
      );
      syncSessionValid(linked, generation);
      stage = 'apply';
      applied += await syncApply(response.changes, linked, generation);
      syncSaveState();
    }
    // Older deck and settings records can arrive on different pages.
    applied += await migrateLegacyDeckHouseRules();
    syncSessionValid(linked, generation);
    linked.rev = response.rev;
    linked.last = Date.now();
    linked.err = null;
    syncSaveState();
    if (
      applied &&
      !state.overlayStack.length &&
      !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)
    )
      render();
    if (syncHasPending(linked)) syncSoon();
    return applied;
  } catch (error) {
    if (
      generation === _syncGeneration &&
      syncState() === linked &&
      !_syncController?.signal.aborted &&
      error.message !== 'cancelled'
    ) {
      if (error.message === 'collection_changed') {
        syncSoon(500);
        return null;
      }
      linked.err =
        error.name === 'AbortError'
          ? 'sync_timeout'
          : error.name === 'QuotaExceededError'
            ? 'local_quota'
            : error.message || 'sync_failed';
      try {
        syncSaveState();
      } catch (storageError) {
        // A full browser store can also prevent persisting the error itself.
        if (storageError.name === 'QuotaExceededError') linked.err = 'local_quota';
        syncPaintStatus();
      }
      syncReport(linked, error, stage, pendingCount);
      if (
        ['signin_required', 'csrf'].includes(error.message) &&
        Date.now() - _syncSessionRefreshAt > 60000
      ) {
        _syncSessionRefreshAt = Date.now();
        setTimeout(
          () =>
            accountRefresh().then(() => {
              if (accountSession?.user?.id === linked.accountId) syncSoon(500);
            }),
          0,
        );
      }
    }
    return null;
  } finally {
    _syncBusy = false;
    syncPaintLast();
    _syncController = null;
    reconcilePlayingOwnership();
    refreshCardCollectionQuantities();
  }
}

function syncIssueLabel() {
  const linked = syncState();
  if (!linked?.err) return '';
  if (linked.err === 'signin_required' || linked.err === 'csrf')
    return 'Sign in again to resume cloud saving. Local changes are kept.';
  if (['change', 'size', 'revision'].includes(linked.err))
    return accountErrorMessage({ message: linked.err });
  if (linked.err === 'collection_storage')
    return 'Could not open the saved collection. Keep this tab open and make a backup.';
  if (linked.err === 'local_quota' || /exceeded the quota/i.test(linked.err))
    return 'This browser is out of space for Deckhand. Make a backup before freeing space. Do not clear site data.';
  if (linked.err === 'sync_timeout')
    return 'Cloud saving timed out. Deckhand will retry automatically.';
  if (linked.err === 'store' || linked.err === 'server')
    return 'Sync could not connect to cloud storage. Deckhand will retry automatically.';
  if (linked.err === 'sync_response' || /^http [0-9]{3}$/.test(linked.err))
    return (
      'Unexpected cloud response' +
      (linked.err === 'sync_response' ? '' : ' (' + linked.err + ')') +
      '. Deckhand will retry automatically.'
    );
  if (
    [
      'Invalid collection',
      'Invalid collection card',
      'Invalid collection history',
      'Invalid binder',
      'Invalid folders',
      'Invalid settings',
      'Invalid saved games',
      'Invalid saved game',
    ].includes(linked.err)
  )
    return linked.err + ' in browser storage. Save a backup before making changes.';
  return 'Sync could not connect. Your local changes are kept for retry.';
}

function syncLastLabel() {
  if (_syncBusy && syncState()) return 'Syncing…';
  const last = syncState()?.last;
  return last ? 'Last synced: ' + new Date(last).toLocaleString('en-GB') : 'Not synced yet';
}

function syncUnlink() {
  _syncGeneration++;
  clearTimeout(_syncTimer);
  _syncController?.abort();
  state._syncSt = null;
  _lsDelRaw.call(localStorage, LS_PREFIX + 'syncState');
  syncPaintStatus();
}

async function syncStart() {
  await accountRefresh();
  limitedStart();
  if ((groupInvite || commentAlertToken || requestedTrade) && !accountSession && !accountIncomingLink)
    openAccountSheet('login', null, !!groupInvite);
  void refreshPlaygroup();
  if (accountSession?.user?.id === ACCOUNT_OWNER) {
    await accountBindSync();
    return syncRun('start');
  }
}
setInterval(() => {
  if (document.visibilityState === 'visible' && syncState()) syncRun('tick');
}, 30000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && syncState()) syncSoon(500);
});
window.addEventListener('online', () => {
  if (syncState()) syncSoon(500);
});
window.addEventListener('storage', (event) => {
  if (event.key === LS_PREFIX + 'syncMeta') {
    let incoming = {};
    try {
      incoming = JSON.parse(unpackWorkspaceJSON(event.newValue) || '{}');
    } catch {}
    const meta = syncMeta();
    for (const [key, entry] of Object.entries(incoming || {}))
      if (syncRecordAllowed(key) && entry.t > (meta[key]?.t || 0)) meta[key] = entry;
    if (syncState()) syncSoon(1000);
  }
  if (event.key === LS_PREFIX + 'syncState') {
    let linked = null;
    try {
      linked = JSON.parse(unpackWorkspaceJSON(event.newValue) || 'null');
    } catch {}
    if ((linked?.accountId || null) !== (syncState()?.accountId || null)) {
      _syncGeneration++;
      _syncController?.abort();
      state._syncSt = linked;
      state._syncMeta = null;
      syncPaintStatus();
      if (linked) syncSoon(1000);
    }
  }
});

function openSyncSheet() {
  openAccountSheet();
}
