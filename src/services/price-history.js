// Card price breadcrumbs remain a local cache. Daily collection snapshots
// live separately so they can sync without transferring the card-price cache.
function printEur(card, foil = card?._foilPick) {
  if (!card) return null;
  const raw = card.prices
    ? foil === true
      ? card.prices.eur_foil
      : foil === false
        ? card.prices.eur
        : (card.prices.eur ?? card.prices.eur_foil)
    : card.eur;
  if (raw == null || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function cardPriceHistoryKey(card) {
  if (!card) return null;
  const printing =
    card.set && card.collector_number != null
      ? String(card.set).toLowerCase() +
        ':' +
        encodeURIComponent(String(card.collector_number).toLowerCase())
      : card.id
        ? 'id:' + card.id
        : null;
  if (!printing) return null;
  const foil =
    card._foilPick === true ||
    (card._foilPick == null && card.prices?.eur == null && card.prices?.eur_foil != null);
  return '__print:' + printing + ':' + (foil ? 'foil' : 'nonfoil');
}

function noteCardPrice(card, value = printEur(card)) {
  const key = cardPriceHistoryKey(card);
  if (key && value != null) notePrice(key, value, true);
}

let _phist = null,
  _phistT = null,
  _collectionTrends = null;

function loadPriceHistory() {
  if (_phist == null) {
    try {
      const value = JSON.parse(localStorage.getItem(LS_PREFIX + 'priceHist') || '{}');
      _phist = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      _phist = {};
    }
  }
  return _phist;
}

function collectionTrendHistory() {
  if (_collectionTrends != null) return _collectionTrends;
  let raw = null,
    source = null;
  try {
    raw = localStorage.getItem(LS_PREFIX + 'collectionTrends');
    if (raw != null) source = JSON.parse(raw);
  } catch {}
  const migrating = !source || typeof source !== 'object' || Array.isArray(source);
  if (migrating) {
    source = {};
    // Migrate existing daily points once. Canonical total points take priority
    // over the old All cards alias, including any already-recorded card counts.
    const entries = Object.entries(loadPriceHistory()).filter(([key]) => key.startsWith('__col:'));
    entries.sort(([a], [b]) => Number(b === '__col:__all__') - Number(a === '__col:__all__'));
    for (const [key, points] of entries) {
      if (!Array.isArray(points)) continue;
      const scope = key === '__col:__all__' ? '__col:all' : key;
      source[scope] = [
        ...new Map(
          [...(source[scope] || []), ...points]
            .filter(Array.isArray)
            .map((point) => [point[0], point]),
        ).values(),
      ];
    }
  }
  try {
    _collectionTrends = JSON.parse(
      syncRestoreStorage(
        'collectionTrends',
        syncProjectStorage('collectionTrends', JSON.stringify(source)),
      ),
    );
  } catch {
    _collectionTrends = {};
  }
  if (migrating) {
    const known = typeof syncMeta === 'function' ? new Set(Object.keys(syncMeta())) : null;
    saveCollectionTrends();
    // Imports have no original edit timestamps. Add missing cloud dates, but
    // let already-saved account snapshots (possibly with card counts) win.
    if (known) {
      for (const key of Object.keys(
        syncProjectStorage('collectionTrends', JSON.stringify(_collectionTrends)),
      ))
        if (!known.has(key)) syncMeta()[key] = { t: 0.5 };
      syncSaveMeta();
    }
  }
  return _collectionTrends;
}

function saveCollectionTrends(changedKey, changedPoint) {
  try {
    if (changedKey) {
      // Another tab may have saved a different day since this tab last read.
      // Apply only this edit to the latest persisted history.
      let fresh = null;
      try {
        fresh = JSON.parse(localStorage.getItem(LS_PREFIX + 'collectionTrends') || '{}');
      } catch {}
      if (fresh && typeof fresh === 'object' && !Array.isArray(fresh)) {
        const points = Array.isArray(fresh[changedKey]) ? fresh[changedKey] : [];
        fresh[changedKey] = [
          ...new Map(
            [...points, changedPoint].filter(Array.isArray).map((point) => [point[0], point]),
          ).values(),
        ].sort((a, b) => a[0].localeCompare(b[0]));
        _collectionTrends = fresh;
      }
    }
    const raw = JSON.stringify(_collectionTrends);
    if (raw !== localStorage.getItem(LS_PREFIX + 'collectionTrends'))
      localStorage.setItem(LS_PREFIX + 'collectionTrends', raw);
  } catch {
    /* The local collection still works if storage is full. */
  }
}

function priceHistOf(name) {
  const key = String(name).toLowerCase();
  if (key.startsWith('__col:')) return collectionTrendHistory()[key] || [];
  const points = loadPriceHistory()[key];
  return Array.isArray(points) ? points : [];
}

function flushPriceHistory() {
  clearTimeout(_phistT);
  _phistT = null;
  if (_phist == null) return;
  try {
    localStorage.setItem(LS_PREFIX + 'priceHist', JSON.stringify(_phist));
  } catch {}
}

function notePrice(name, value, allowZero = false, quantity = null) {
  if (!Number.isFinite(value) || !(value > 0 || (allowZero && value === 0))) return;
  const key = String(name).toLowerCase();
  const collection = key.startsWith('__col:');
  const history = collection ? collectionTrendHistory() : loadPriceHistory();
  const points = history[key] || (history[key] = []);
  const day = new Date().toISOString().slice(0, 10);
  const last = points[points.length - 1];
  const count = Number.isSafeInteger(quantity) && quantity >= 0 ? quantity : null;
  if (last && last[0] === day) {
    if (last[1] === value && (count == null || last[2] === count)) return;
    last[1] = value;
    if (count != null) last[2] = count;
  } else {
    points.push(count != null ? [day, value, count] : [day, value]);
    // Keep collection history across months and devices; only per-card and
    // transient filtered-price caches retain the old 30-point limit.
    if (!collection && points.length > 30) points.splice(0, points.length - 30);
  }
  if (collection) saveCollectionTrends(key, points[points.length - 1]);
  else {
    clearTimeout(_phistT);
    _phistT = setTimeout(flushPriceHistory, 2000);
  }
}

function refreshCollectionHistoryPage() {
  document.getElementById('phOverlay')?.dispatchEvent(new Event('price-history-refresh'));
}

if (typeof window !== 'undefined')
  window.addEventListener('storage', (event) => {
    if (event.key === LS_PREFIX + 'collectionTrends') {
      _collectionTrends = null;
      refreshCollectionHistoryPage();
    }
  });
