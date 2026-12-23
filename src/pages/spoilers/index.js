// pages / spoilers / index

/* ---------- Spoilers page: every unreleased set with previews on Scryfall,
   shown as image grids — a normal app page with the standard top bar. ---------- */

function openAppointSearch(d, onPick) {
  document.getElementById('appointOverlay')?.remove();
  const label = fmtName(d);
  const glyph = fmtFolderGlyph(deckFormat(d), 15);
  const el = document.createElement('div');
  el.id = 'appointOverlay';
  el.classList.add('dialog-fade');
  el.innerHTML = /* HTML */ ` <div class="appoint-sheet">
    <div class="appoint-head">
      <span>${glyph} Appoint a ${escapeHtml(label)}</span
      ><button class="icon-btn" id="appointClose" style="flex:none;">${ICONS.close || '✕'}</button>
    </div>
    <div class="searchbar" style="margin:0 0 10px;">
      <input
        id="appointInput"
        placeholder="Search eligible ${escapeHtml(label)}s…"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
      />
    </div>
    <div id="appointResults" class="appoint-results">
      <div class="empty-note" style="padding:14px 4px;">
        Start typing to find a ${escapeHtml(label)}.
      </div>
    </div>
  </div>`;
  document.body.appendChild(el);
  pushOverlay('appoint', () => {
    fadeDialog(el);
  });
  // Tap outside the sheet closes; taps inside don't bubble out to close.
  el.addEventListener('click', (e) => {
    if (!e.target.closest('.appoint-sheet')) closeTopOverlay();
  });
  document.getElementById('appointClose').addEventListener('click', () => closeTopOverlay());
  const input = document.getElementById('appointInput');
  setTimeout(() => {
    try {
      input.focus();
    } catch (e) {}
  }, 40); // pop the keyboard
  let seq = 0,
    deb = null;
  const run = async () => {
    const q = input.value.trim();
    const mySeq = ++seq;
    const box = () => document.getElementById('appointResults');
    if (q.length < 2) {
      if (box())
        box().innerHTML = /* HTML */ `<div class="empty-note" style="padding:14px 4px;">
          Start typing to find a ${escapeHtml(label)}.
        </div>`;
      return;
    }
    if (box()) box().innerHTML = /* HTML */ `<div class="status"><div class="spinner"></div></div>`;
    // Who may lead is the deck's format's call: a legendary creature in the
    // commander family, an uncommon creature in Pauper Commander, a

    const fmt = deckFormat(d);
    const clause = leaderSearchClause(fmt) + ' ' + q;
    let results = [];
    try {
      const r = await searchAndVerifyLegal(clause, 'name', 40, {
        format: leaderSearchFmt(fmt),
        includeBanned: d.houseRules?.allowBannedDeckCards === true,
        includeIllegal: d.houseRules?.allowIllegalDeckCards === true,
      });
      results = r.results || [];
    } catch (e) {}
    if (mySeq !== seq) return; // superseded by a newer keystroke
    results = results.filter((c) =>
      leaderFitsFormat(c, fmt) && !deckBlockReason(c, d, { commander: true }),
    );
    if (!box()) return;
    if (!results.length) {
      box().innerHTML = /* HTML */ `<div class="empty-note" style="padding:14px 4px;">
        No eligible ${escapeHtml(label)} matches “${escapeHtml(q)}”.
      </div>`;
      return;
    }
    box().innerHTML = results
      .slice(0, 30)
      .map(
        (c, i) => `
      <button class="appoint-row" data-idx="${i}">
        <img loading="lazy" class="${wbClass(c)}" src="${cardImageMed(c) || cardImage(c)}" alt="">
        <div class="appoint-row-txt"><div class="ar-name">${escapeHtml(c.name)}</div><div class="ar-type">${escapeHtml(frontFace(c).type_line || '')}</div></div>
        <span class="ar-set">Set as ${escapeHtml(label)} ▸</span>
      </button>`,
      )
      .join('');
    box()
      .querySelectorAll('.appoint-row')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const c = results[+btn.dataset.idx];
          if (!c) return;
          if (onPick) {
            closeOverlayThen(() => onPick(c));
            return;
          }
          promoteToCommander(d, c);
          scheduleSave(d);
          closeTopOverlay();
          toast(`${c.name} appointed ${label} of ${d.name}.`);
          render();
        });
      });
  };
  input.addEventListener('input', () => {
    clearTimeout(deb);
    deb = setTimeout(run, 260);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      clearTimeout(deb);
      run();
    }
  });
}

function currentPreviewSets() {
  const today = new Date().toISOString().slice(0, 10);
  // Every upcoming paper set, straight from the live Scryfall catalogue,
  // so the page is never behind.
  const rawByCode = new Map((state.allSetsRaw || []).map((s) => [s.code, s]));
  const SKIP_TYPES = NO_CARDS_SET_TYPES;
  const map = new Map();
  Object.entries(autoSets.previewMeta || {}).forEach(([c, dte]) => {
    if (SKIP_TYPES.has((rawByCode.get(c) || {}).set_type)) return; // token sets carry no spoilers of their own
    if (dte > today) map.set(c, { code: c, name: autoSets.names[c] || c.toUpperCase(), date: dte });
  });
  (state.allSetsRaw || []).forEach((x) => {
    if (x.digital || !x.released_at || x.released_at <= today || map.has(x.code)) return;
    if (SKIP_TYPES.has(x.set_type)) return;
    map.set(x.code, { code: x.code, name: x.name, date: x.released_at });
  });
  return Array.from(map.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 24);
}

async function fetchWholeSet(code, fresh) {
  // Spoiler season moves hourly: cached previews go stale after 3 hours on
  // their own, every fetch bypasses the browser's HTTP cache, and cards come
  // NEWEST-FIRST (order=spoiled) — the same ordering as Scryfall's preview
  // page, so the latest reveal sits at the top instead of buried by number.
  state._spoilerCache = state._spoilerCache || {};
  const hit = state._spoilerCache[code];
  const MAXAGE = 3 * 3600 * 1000;
  if (!fresh && hit && Array.isArray(hit.cards) && Date.now() - hit.t < MAXAGE) return hit.cards;
  const out = [];
  // No game:paper here — preview cards often carry empty game flags until
  // release, and that filter was silently hiding entire spoiler seasons.
  let url = `${SF_BASE}/cards/search?unique=cards&order=spoiled&q=${encodeURIComponent('set:' + code)}`;
  for (let i = 0; i < 3 && url; i++) {
    try {
      const r = await sfFetch(url, 0, false, true);
      if (!r.ok) break;
      const d = await r.json();
      // Spoilers mean NEW cards: Scryfall marks anything with an earlier
      // printing as a reprint - those don't belong in the feed.
      (d.data || []).forEach((c) => {
        if (!c.reprint) out.push(c);
      });
      url = d.has_more ? d.next_page : null;
    } catch (e) {
      break;
    } // keep whatever pages arrived
  }
  if (!out.length && hit && Array.isArray(hit.cards)) return hit.cards; // network hiccup: keep showing what we had
  state._spoilerCache[code] = { t: Date.now(), cards: out };
  return out;
}

/* The spoiler advanced filter: the collection filter's exact semantics,
   applied to raw Scryfall card objects -- the FRONT FACE decides the type
   line and colors, same as the color buckets. No price row: preview cards
   have no market yet. */
function spFilterMatch(c) {
  const f = state.spFilter || {};
  const face = frontFace(c);
  if (f.type) {
    // Same semantics as the Search page's Card Type box: every word must
    // appear in the type line, commas and spaces both separate words.
    const tl = String(face.type_line || c.type_line || '').toLowerCase();
    const wants = f.type
      .toLowerCase()
      .replace(/"/g, '')
      .split(/[\s,]+/)
      .filter(Boolean);
    if (wants.length && !wants.every((w) => tl.includes(w))) return false;
  }
  const rsel = Object.keys(f.rarity || {}).filter((k) => f.rarity[k]);
  if (rsel.length && !rsel.includes(c.rarity)) return false;
  const csel = Object.keys(f.colors || {}).filter((k) => k !== 'C' && f.colors[k]);
  const wantC = !!(f.colors || {}).C;
  if (csel.length || wantC) {
    const cs = face.colors || c.colors || [];
    if (wantC && !csel.length) {
      if (cs.length) return false;
    } // C alone = colorless only
    else if (f.colorMode === 'exact') {
      if (!(cs.length === csel.length && csel.every((x) => cs.includes(x)))) return false;
    } else if (f.colorMode === 'atmost') {
      if (!cs.every((x) => csel.includes(x))) return false;
    } else {
      if (!csel.every((x) => cs.includes(x))) return false;
    } // 'all' -- must have all selected
  }
  return true;
}

function spFilterActive() {
  const f = state.spFilter || {};
  return !!(
    f.type ||
    Object.values(f.colors || {}).some(Boolean) ||
    Object.values(f.rarity || {}).some(Boolean)
  );
}

function resetSpoilerFilters() {
  state.spoilerSetFilter = null;
  state.spFilter = {
    type: '',
    colors: { W: false, U: false, B: false, R: false, G: false, C: false },
    colorMode: 'all',
    rarity: { common: false, uncommon: false, rare: false, mythic: false },
  };
}

/* True while the page still has to fetch the fresh set list. Until then
   "no sets are previewing" would be a guess, not a fact -- opening the page
   from a push showed exactly that wrong message for a moment. */
function spSetsPending() {
  return (
    !!state._spSetsLoading ||
    !state._spoilerAutoFresh ||
    Date.now() - state._spoilerAutoFresh > 3 * 3600 * 1000
  );
}

const spoilerGroups = {
  default: 'Default grouping',
  none: 'None',
  set: 'Set',
  type: 'Type',
  color: 'Color',
  rarity: 'Rarity',
};
const spoilerSorts = {
  default: 'Default order',
  name: 'Name',
  cmc: 'Mana value',
  number: 'Collector number',
  color: 'Color',
};
function spoilerToolsHtml() {
  const order = cardPanelEnabled()
    ? `<div class="page-order">
        ${headerOrderHtml('spSort', SORT_ICON, 'Sort', 'Default', 'Sort spoilers')}
        ${headerOrderHtml('spGroup', headerGroupIcon, 'Group', 'Default', 'Group spoilers')}
      </div>`
    : '';
  return `${order}
    <button class="header-filter" id="spAdvToggle" aria-label="Advanced spoiler filters" title="Advanced filters" aria-haspopup="dialog" aria-expanded="${state.spAdvOpen}">${ICONS.filter}</button>`;
}

function spoilersPageHtml() {
  const sets = currentPreviewSets();
  return /* HTML */ `<main id="spMainPage">
    ${
      sets.length
        ? `<div id="spBody"><div class="status"><div class="spinner"></div></div></div>`
        : spSetsPending()
          ? `<div class="status" style="margin-top:24px;"><div class="spinner"></div></div>`
          : `<div class="empty-note" style="margin-top:24px;">No sets are previewing right now.<br>Spoiler season returns in the weeks before each release.</div>`
    }
    <div id="spAdvSlot">${state.spAdvOpen ? advancedSearchScreenHtml() : ''}</div>
  </main>`;
}

function spoilerAdvancedPanelHtml() {
  const sets = currentPreviewSets();
  const active = state.spoilerSetFilter;
  const sf = state.spFilter;
  const colorOrder = ['W', 'U', 'B', 'R', 'G', 'C'];
  return /* HTML */ `<div class="adv-panel" id="spAdvBox">
    <div class="adv-row">
      <label>Type</label
      ><input
        id="spTypeText"
        class="col-filter-input"
        placeholder="e.g. Dragon, Equipment"
        value="${escapeHtml(sf.type)}"
      />
    </div>
    <div class="adv-row">
      <label>Colors</label>
      <div class="color-check-row">
        ${colorOrder.map((c) => `<label class="ccheck"><input type="checkbox" data-spcolor="${c}" ${sf.colors[c] ? 'checked' : ''}><span class="mana-check">${manaIconSvg(c, 26)}</span></label>`).join('')}
      </div>
      <div class="adv-sub" style="max-width:220px;">
        ${cselectHtml(
          'spCM',
          [
            { v: 'all', l: 'Must have all selected' },
            { v: 'exact', l: 'Exactly these colors' },
            { v: 'atmost', l: 'At most these colors' },
          ],
          sf.colorMode,
          'Match mode',
        )}
      </div>
    </div>
    <div class="adv-row">
      <label>Rarity</label>
      ${rarityFiltersHtml('sprarity', sf.rarity)}
    </div>
    ${
      sets.length
        ? `
      <div class="adv-row">
        <label id="spSetsLabel">Sets</label>
        <div class="sp-jump" role="group" aria-labelledby="spSetsLabel">
          ${sets
            .map(({ code, name }) => {
              const label = escapeHtml(name).replace(/"/g, '&quot;');
              return `<button type="button" class="sp-jump-btn" data-spjump="${code}"
              aria-pressed="${active === code}" aria-label="${label}" title="${label}">
              ${setIcoHtml(code, 'rare')}<span class="sp-jump-code">${escapeHtml(code.toUpperCase())}</span>
            </button>`;
            })
            .join('')}
        </div>
      </div>`
        : ''
    }
  </div>`;
}

/* Colour bucket for the single-set view: W, U, B, R, G, colourless,
   multicolour, lands — front face decides. */
function spoilerColorBucket(c) {
  const f = frontFace(c);
  if (/\bLand\b/.test(f.type_line || '')) return 7;
  const cols = f.colors || c.colors || [];
  if (cols.length === 0) return 5;
  if (cols.length > 1) return 6;
  return { W: 0, U: 1, B: 2, R: 3, G: 4 }[cols[0]] ?? 5;
}

/* The phone's spoiler push counts only cards you have NOT seen in the app:
   every card this page shows is reported to the app shell once (APK 4.0+). */
const _spReported = new Set();
let visibleSpoilers;

function reportSpoilersSeen(cards) {
  rememberDisplayedSpoilers(cards);
  try {
    if (!(window.DeckhandNotify && typeof DeckhandNotify.markSpoilersSeen === 'function')) return;
    const keys = [];
    (cards || []).forEach((c) => {
      if (!c || !c.id || !c.set) return;
      const k = String(c.set).toLowerCase() + ':' + c.id;
      if (!_spReported.has(k)) {
        _spReported.add(k);
        keys.push(k);
      }
    });
    if (keys.length) DeckhandNotify.markSpoilersSeen(keys.join(','));
  } catch (e) {}
}

function spoilerDateKey(c) {
  // Only a real preview date counts as a spoiler date. released_at is NOT a
  // substitute: for unreleased sets it lies in the future, so undated bulk
  // loads (reprint dumps, tokens) would hijack the top of the feed.
  return (c.preview && c.preview.previewed_at) || '';
}

const SPOILER_SKIP_LAYOUTS = new Set(['token', 'double_faced_token', 'emblem', 'art_series']);

function spoilerPlayable(c) {
  return !SPOILER_SKIP_LAYOUTS.has(c.layout);
}

function renderSpoilerBody(loaded, failed) {
  // Remember the latest streamed data: the advanced filter repaints from
  // here without restarting the whole page render.
  state._spLoaded = loaded;
  state._spFailed = failed;
  // Full repaints land while sets stream in. Rather than guessing how much
  // grew ABOVE the view, we hold on to a real card: the first tile in sight
  // keeps its exact place on screen across the rebuild. Name plus set
  // survives the rebuild, so the same tile can be found again.
  const _box0 = document.getElementById('spBody');
  let _anker = null,
    _voor = 0;
  // Keep the first visible card in place as more previews arrive.
  try {
    const viewport = _box0?.closest('.tab-viewport')?.getBoundingClientRect();
    for (const t of _box0 ? _box0.querySelectorAll('.sc-tile') : []) {
      const r = t.getBoundingClientRect();
      if (
        r.height > 0 &&
        r.bottom > (viewport?.top || 0) &&
        r.top < (viewport?.bottom || window.innerHeight)
      ) {
        _anker = (t.dataset.spn || '') + '\u0000' + (t.dataset.spset || '');
        _voor = r.top;
        break;
      }
    }
  } catch (e) {}
  try {
    return _renderSpoilerBodyCore(loaded, failed);
  } finally {
    if (_anker) {
      try {
        const b2 = document.getElementById('spBody');
        let weer = null;
        for (const t of b2 ? b2.querySelectorAll('.sc-tile') : []) {
          if ((t.dataset.spn || '') + '\u0000' + (t.dataset.spset || '') === _anker) {
            weer = t;
            break;
          }
        }
        if (weer) {
          const sc = scrollParentOf(weer) || pageScroller();
          const schuif = weer.getBoundingClientRect().top - _voor;
          if (Math.abs(schuif) > 0.5) sc.scrollTop += schuif;
        }
      } catch (e) {}
    }
  }
}

function _renderSpoilerBodyCore(loaded, failed) {
  const box = document.getElementById('spBody');
  if (!box) return;
  const sets = currentPreviewSets();
  const fmtDate = (d) => {
    try {
      return new Date(d + 'T00:00:00').toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
    } catch (e) {
      return d;
    }
  };
  const active =
    state.spoilerSetFilter && sets.some((x) => x.code === state.spoilerSetFilter)
      ? state.spoilerSetFilter
      : null;
  const tile = (c) =>
    `<div class="sc-tile" role="button" tabindex="0" data-spn="${escapeHtml(c.name)}" data-spset="${escapeHtml(c.set || '')}"><img loading="lazy" class="${wbClass(c)}" src="${cardImageMed(c)}" alt="${escapeHtml(c.name)}">${cardBadgesHtml(c)}</div>`;
  let cards = [],
    headHtml = '',
    footHtml = '',
    feedGroups = null;
  if (active) {
    const x = sets.find((s) => s.code === active);
    const got = loaded[active];
    if (got === undefined && !failed.has(active)) {
      box.innerHTML = /* HTML */ `<div class="status"><div class="spinner"></div></div>`;
      return;
    }
    const rawSet = (state.allSetsRaw || []).find((s) => s.code === active) || {};
    const playables = (got || []).filter(spoilerPlayable);
    const gotN = playables.length;
    // The honest denominator: Scryfall's printed_size is the set's announced
    // collector-number count (233 for The Hobbit). card_count is NOT it —
    // for preview sets that just equals what's spoiled. When printed_size
    // isn't known yet, the highest collector number seen is the best floor.
    const maxCN = playables.reduce((m, c) => {
      const n = parseInt(String(c.collector_number || '').replace(/\D/g, ''), 10);
      return !isNaN(n) && n > m ? n : m;
    }, 0);
    // Take the larger of Scryfall's announced size and the highest collector
    // number seen: printed_size can lag during preview season (HOB reported
    // its spoiled count), and a #206 in hand proves the set runs past 193.
    // The weekly sets catalog lags further still — so ask Scryfall's LIVE
    // set record once per session and repaint when it lands: printed_size
    // is the announced collector count, filled in as the season matures.
    state._setInfo = state._setInfo || {};
    const liveInfo = state._setInfo[active];
    if (!liveInfo && !(state._setInfoBusy && state._setInfoBusy[active])) {
      (state._setInfoBusy = state._setInfoBusy || {})[active] = true;
      (async () => {
        try {
          const res = await sfFetch(
            SF_BASE + '/sets/' + encodeURIComponent(active),
            0,
            false,
            false,
            true,
          );
          const j = await res.json();
          state._setInfo[active] = {
            printed_size: j.printed_size || 0,
            card_count: j.card_count || 0,
          };
        } catch (e) {
          state._setInfo[active] = { printed_size: 0, card_count: 0 };
        }
        if (state.screen === 'spoilers' && state.spoilerSetFilter === active) {
          try {
            renderSpoilerBody(loaded, failed);
          } catch (err) {}
        }
      })();
    }
    const setTotal = Math.max(
      rawSet.printed_size || 0,
      (liveInfo && liveInfo.printed_size) || 0,
      maxCN,
    );
    headHtml =
      `<div class="chip-label" style="margin:10px 0 4px;">${escapeHtml(x.name)} <span style="float:right;color:var(--sub-text-2);text-transform:none;font-weight:500;">releases ${fmtDate(x.date)}</span></div>` +
      (gotN
        ? `<p class="hint" style="margin:0 0 6px;">${
            setTotal > 0 && gotN >= setTotal
              ? `${gotN}/${setTotal} cards previewed — the whole set is out.`
              : setTotal > 0
                ? `${gotN}/${setTotal} cards previewed so far.`
                : `${gotN} cards previewed so far.`
          }</p>`
        : '');
    if (failed.has(active)) {
      box.innerHTML =
        headHtml +
        '<p class="hint">Couldn\'t reach the archive for this set — reopen this page to retry.</p>';
      return;
    }
    // Colour-sorted set view; collector number orders within each colour.
    const cn = (c) => {
      const n = parseInt(String(c.collector_number || '').replace(/\D/g, ''), 10);
      return isNaN(n) ? 1e9 : n;
    };
    cards = got
      .filter(spoilerPlayable)
      .filter(spFilterMatch)
      .sort((a, b) => spoilerColorBucket(a) - spoilerColorBucket(b) || cn(a) - cn(b));
    // The preview count already lives in headHtml, which now renders at the
    // FOOT of the set view — no separate footer copy needed.
  } else {
    // All sets, one feed, newest spoilers first. Scryfall often stops
    // filling previewed_at partway through a season; the old fix filed
    // undated top-of-feed cards under "today" — a MOVING target, so the
    // same cards re-labelled themselves with each new day (the "always the
    // current date" bug). The truth is pinned instead: the day this app
    // FIRST SAW a card is recorded once in a small registry and never
    // changes — the closest client-side stand-in for its real reveal date.
    // Cards with a genuine previewed_at always use that.
    const withKeys = [];
    const todayKey = new Date().toISOString().slice(0, 10);
    let seen = {};
    try {
      seen = JSON.parse(localStorage.getItem(LS_PREFIX + 'spoilerSeen') || '{}') || {};
    } catch (e) {
      seen = {};
    }
    let seenDirty = false;
    const liveIds = new Set();
    sets.forEach((x, si) => {
      const cs = (loaded[x.code] || []).filter(spoilerPlayable).filter(spFilterMatch);
      cs.forEach((c, ci) => {
        const own = spoilerDateKey(c);
        if (c.id) liveIds.add(c.id);
        if (!own && c.id && !seen[c.id]) {
          seen[c.id] = todayKey;
          seenDirty = true;
        }
        withKeys.push({ c, k: own || (c.id && seen[c.id]) || todayKey, si, ci });
      });
    });
    withKeys.sort((a, b) => (a.k < b.k ? 1 : a.k > b.k ? -1 : 0) || a.si - b.si || a.ci - b.ci);
    cards = withKeys.map((w) => w.c);
    // Shelves are per SET per day now: The Hobbit and Star Trek both
    // spoiling on the 5th get their own dividers, each named and dated.
    feedGroups = [];
    withKeys.forEach((w) => {
      const gk = (w.k || '') + '|' + (w.c.set || '');
      if (!feedGroups.length || feedGroups[feedGroups.length - 1].gk !== gk)
        feedGroups.push({ gk, k: w.k, set: w.c.set, cs: [] });
      feedGroups[feedGroups.length - 1].cs.push(w.c);
    });
    const pending = sets.filter((x) => loaded[x.code] === undefined && !failed.has(x.code)).length;
    // Housekeep the registry only once EVERYTHING is loaded — pruning
    // against a half-loaded feed would drop pins for late sets and re-mint
    // them "today", the very drift this registry exists to stop.
    if (!pending && !failed.size) {
      Object.keys(seen).forEach((id) => {
        if (!liveIds.has(id)) {
          delete seen[id];
          seenDirty = true;
        }
      });
    }
    if (seenDirty) {
      try {
        localStorage.setItem(LS_PREFIX + 'spoilerSeen', JSON.stringify(seen));
      } catch (e) {}
    }
    footHtml =
      (pending
        ? `<div class="status" style="margin:8px 0;"><div class="spinner"></div>More sets unfurling…</div>`
        : '') +
      (failed.size
        ? `<p class="hint" style="margin:6px 0 2px;">Couldn't reach ${failed.size} set${failed.size === 1 ? '' : 's'} — reopen this page to retry.</p>`
        : '');
    if (!cards.length && !pending) {
      box.innerHTML =
        '<p class="hint">' +
        (spFilterActive()
          ? 'Nothing matches these filters.'
          : 'Nothing spoiled yet — check back soon.') +
        '</p>';
      return;
    }
    if (!cards.length) {
      box.innerHTML = /* HTML */ `<div class="status"><div class="spinner"></div></div>`;
      return;
    }
  }
  if (active && !cards.length) {
    box.innerHTML =
      headHtml +
      '<p class="hint">' +
      (spFilterActive()
        ? 'Nothing matches these filters.'
        : 'Nothing spoiled yet — check back soon.') +
      '</p>';
    return;
  }
  const fmtDayHead = (d) => {
    try {
      return new Date(d + 'T00:00:00').toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      });
    } catch (e) {
      return d;
    }
  };
  const setNameOf = (code) => {
    const x = sets.find((s) => s.code === code);
    return x ? x.name : String(code || '').toUpperCase();
  };
  const group = state.spGroup || 'default';
  if (group === 'none') feedGroups = null;
  else if (group === 'set') {
    feedGroups = sets
      .map(({ code, name }) => ({
        label: escapeHtml(name),
        cs: cards.filter((c) => c.set === code),
      }))
      .filter((g) => g.cs.length);
  } else if (group !== 'default') {
    feedGroups = cardGroups(cards, group).map(({ label, list }) => ({ label, cs: list }));
  }
  const compare = {
    name: (a, b) => a.name.localeCompare(b.name),
    cmc: (a, b) => (a.cmc || 0) - (b.cmc || 0),
    number: (a, b) =>
      String(a.collector_number).localeCompare(String(b.collector_number), undefined, {
        numeric: true,
      }),
    color: (a, b) => spoilerColorBucket(a) - spoilerColorBucket(b),
  }[state.spSort];
  if (compare)
    for (const list of feedGroups ? feedGroups.map((g) => g.cs) : [cards])
      list.sort((a, b) => (state.spDirection === 'desc' ? -1 : 1) * compare(a, b));
  if (feedGroups) cards = feedGroups.flatMap((g) => g.cs);
  const shelf = (g) =>
    g.label
      ? g.label
      : `${g.set ? `<span class="sp-shelf-ico">${setIcoHtml(g.set, 'rare')}</span>${escapeHtml(setNameOf(g.set))} — ` : ''}${g.k ? fmtDayHead(g.k) : trS('Date to be announced')}`;
  const gridHtml = feedGroups
    ? `<div class="sp-feed">${feedGroups.map((g) => `<div class="sp-group"><div class="chip-label sp-shelf" style="margin:6px 0 12px;">${shelf(g)}</div><div class="sc-grid">${g.cs.map(tile).join('')}</div></div>`).join('')}${footHtml}</div>`
    : `<div class="sc-grid">${cards.map(tile).join('')}</div>${footHtml}`;
  // Set view: the shelf (set name, release date, preview count) sits at the
  // FOOT, under the cards — release dates live at the bottom everywhere now.
  box.innerHTML = active ? gridHtml + headHtml : headHtml + gridHtml;
  visibleSpoilers?.disconnect();
  if (spoilerNoticeSettings() || window.DeckhandNotify) {
    // A rendered tile far below the fold has not been viewed yet.
    const previewCards = new WeakMap();
    visibleSpoilers = new IntersectionObserver((entries, observer) => {
      const shown = [];
      for (const entry of entries) {
        if (!entry.isIntersecting || !entry.target.isConnected || entry.intersectionRatio < 0.25) continue;
        shown.push(previewCards.get(entry.target));
        observer.unobserve(entry.target);
      }
      if (shown.length) reportSpoilersSeen(shown);
    }, { threshold: 0.25 });
    box.querySelectorAll('.sc-tile').forEach((tile, index) => {
      if (!cards[index]) return;
      previewCards.set(tile, cards[index]);
      visibleSpoilers.observe(tile);
    });
  }
  // 1.19: long-press selects (gold tick), like Search and Inspiration; with a
  // selection, a tap adds or removes; the gold button adds them all.
  state.spSel = state.spSel || new Map();
  const cardOf = (b) =>
    cards.find((c) => c.name === b.dataset.spn && (c.set || '') === b.dataset.spset) ||
    cards.find((c) => c.name === b.dataset.spn);
  box.querySelectorAll('.sc-tile').forEach((b) => {
    if (!b.querySelector('.sel-check')) {
      const m = document.createElement('span');
      m.className = 'sel-check';
      m.textContent = '\u2713';
      b.appendChild(m);
    }
    b.classList.toggle('selected', state.spSel.has(b.dataset.spn));
    let lpT = null,
      fired = false;
    const toggle = () => {
      const c = cardOf(b);
      if (!c) return;
      if (state.spSel.has(c.name)) state.spSel.delete(c.name);
      else state.spSel.set(c.name, c);
      box.querySelectorAll('.sc-tile').forEach((t) => {
        if (t.dataset.spn === c.name) t.classList.toggle('selected', state.spSel.has(c.name));
      });
      paintSpPickFab();
    };
    registerRangeTile(b, toggle);
    b.addEventListener('pointerdown', () => {
      fired = false;
      clearTimeout(lpT);
      lpT = setTimeout(() => {
        fired = true;
        try {
          navigator.vibrate && navigator.vibrate(8);
        } catch (err) {}
        toggle();
      }, 480);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) =>
      b.addEventListener(ev, () => clearTimeout(lpT)),
    );
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      if (fired) {
        fired = false;
        return;
      }
      if (state.spSel.size) {
        toggle();
        return;
      }
      const card = cardOf(b);
      if (card) openCardInfo(card, { pool: cards });
    });
  });
  paintSpPickFab();
}

/* The Spoilers page's gold selection button: the count, and on a tap the
   same menu as elsewhere (Add to deck, Add to collection, Deselect all).
   position:fixed, so where it sits in the DOM does not move it; it stands
   above the fixed Advanced-filter bar. */
function paintSpPickFab() {
  const host = document.getElementById('spMainPage');
  if (!host) return;
  let f = document.getElementById('spPickFab');
  if (!f) {
    f = document.createElement('button');
    f.type = 'button';
    f.id = 'spPickFab';
    f.className = 'deck-fab reco-fab ov-pick-fab';
    f.hidden = true;
    host.appendChild(f);
    f.addEventListener('click', (e) => {
      e.stopPropagation();
      openCardPickMenu(f, Array.from(state.spSel.values()), spSelClear);
    });
  }
  paintCardPickButton(f, state.spSel?.size || 0);
}

function spSelClear() {
  if (state.spSel) state.spSel.clear();
  document
    .querySelectorAll('#spMainPage .sc-tile.selected')
    .forEach((t) => t.classList.remove('selected'));
  paintSpPickFab();
}

async function wireSpoilersPage() {
  document
    .getElementById('spAdvToggle')
    ?.addEventListener('click', () => openAdvancedSearch('spoilers'));
  if (state.spAdvOpen) wireAdvancedPanel();
  // First visit of the session: force a fresh pull so the page is never behind
  // Scryfall, without the user having to remember the refresh button.
  if (!state._spoilerAutoFresh || Date.now() - state._spoilerAutoFresh > 3 * 3600 * 1000) {
    state._spoilerAutoFresh = Date.now();
    state._spoilerCache = {};
    state._spSetsLoading = true;
    (async () => {
      try {
        await resolveLegalSets(true);
      } catch (e) {} // fresh /sets → allSetsRaw (Commander sees every new set)
      state._spSetsLoading = false; // the set list is what the page needs; draw it now
      if (state.screen === 'spoilers') render();
      try {
        await checkForNewSets(true);
      } catch (e) {} // refresh curated previewMeta (Commander's Standard list)
      if (state.screen === 'spoilers') render();
    })();
  }
  // Set-symbol buttons filter to one set (colour-sorted); tapping the active
  // one again clears back to the all-sets, newest-first feed.
  document.querySelectorAll('#spAdvBox [data-spjump]').forEach((b) => {
    // Long-press names the set (a brief toast) without activating the filter;
    // a normal tap toggles it.
    let lpTimer = null,
      lpFired = false;
    const arm = () => {
      lpFired = false;
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => {
        lpFired = true;
        toast(b.title || b.dataset.spjump.toUpperCase());
      }, 450);
    };
    const disarm = () => clearTimeout(lpTimer);
    b.addEventListener('pointerdown', arm);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => b.addEventListener(ev, disarm));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', (e) => {
      if (lpFired) {
        lpFired = false;
        e.preventDefault();
        return;
      }
      const code = b.dataset.spjump;
      state.spoilerSetFilter = state.spoilerSetFilter === code ? null : code;
      state.openCSelect = null;
      const top = document.getElementById('advancedSearchBody').scrollTop;
      render();
      document.getElementById('advancedSearchBody')?.scrollTo(0, top);
      document
        .querySelector(`#spAdvBox [data-spjump="${CSS.escape(code)}"]`)
        ?.focus({ preventScroll: true });
    });
  });
  const rBtn = document.getElementById('spRefreshBtn');
  if (rBtn && !rBtn.dataset.wired) {
    rBtn.dataset.wired = '1';
    rBtn.addEventListener('click', async () => {
      rBtn.disabled = true;
      rBtn.textContent = '⟳ Checking for new spoilers…';
      state.spoilerSetFilter = null; // the check always shows the full newest-first feed
      state._spoilerCache = {};
      state._spoilerFresh = true;
      try {
        await checkForNewSets(true);
      } catch (e) {}
      render(); // sets may have been added, purged, or reclassified
    });
  }
  // Advanced filter (collection-style, priceless). Checkbox and text
  // changes repaint the body from the remembered streamed data -- the
  // panel itself is untouched, so typing never loses focus.
  const spRepaint = () => {
    try {
      if (state._spLoaded) renderSpoilerBody(state._spLoaded, state._spFailed || new Set());
    } catch (e) {}
  };
  _csHandlers['spCM'] = (v) => {
    state.spFilter.colorMode = v;
    csRerender();
    spRepaint();
  };
  wireCSelects();
  document.querySelectorAll('[data-spcolor]').forEach((chk) =>
    chk.addEventListener('change', () => {
      state.spFilter.colors[chk.dataset.spcolor] = chk.checked;
      spRepaint();
    }),
  );
  document.querySelectorAll('[data-sprarity]').forEach((chk) =>
    chk.addEventListener('change', () => {
      state.spFilter.rarity[chk.dataset.sprarity] = chk.checked;
      spRepaint();
    }),
  );
  for (const [key, labels] of [
    ['spGroup', spoilerGroups],
    ['spSort', spoilerSorts],
  ]) {
    const button = document.getElementById(key);
    if (!button) continue;
    const sorting = key === 'spSort';
    const syncLabel = () => {
      const value = state[key] || 'default';
      const text = sorting && value !== 'default'
        ? labels[value] + ' · ' + (state.spDirection === 'desc' ? 'Desc' : 'Asc')
        : (sorting ? 'Sort' : 'Group') + ' · ' + (value === 'default' ? 'Default' : labels[value]);
      button.querySelector('span').textContent = text;
      button.setAttribute('aria-label', button.title + ': ' + text);
    };
    syncLabel();
    const choices = Object.entries(labels).flatMap(([k, label]) =>
      sorting && k !== 'default'
        ? [
            [k, 'asc', label + ' ↑'],
            [k, 'desc', label + ' ↓'],
          ]
        : [[k, 'asc', label]],
    );
    button.onclick = () =>
      openCardSortMenu(
        button,
        choices,
        state[key] || 'default',
        sorting ? state.spDirection || 'asc' : 'asc',
        (value, dir) => {
          state[key] = value;
          if (sorting) state.spDirection = dir;
          syncLabel();
          spRepaint();
          button.focus({ preventScroll: true });
          pageScroller().scrollTop = 0;
        },
      );
  }
  document.getElementById('spTypeText')?.addEventListener('input', (e) => {
    state.spFilter.type = e.target.value;
    spRepaint();
  });
  const freshPull = !!state._spoilerFresh;
  state._spoilerFresh = false;
  const loaded = {},
    failed = new Set();
  const myToken = (state._spoilerRunToken = (state._spoilerRunToken || 0) + 1);
  const sets = currentPreviewSets();
  // The filtered set loads first so a tap answers immediately; the rest
  // stream into the all-sets feed as they arrive.
  const order = state.spoilerSetFilter
    ? sets
        .slice()
        .sort(
          (a, b) =>
            (a.code === state.spoilerSetFilter ? -1 : 0) -
            (b.code === state.spoilerSetFilter ? -1 : 0),
        )
    : sets;
  for (const x of order) {
    let cards;
    try {
      cards = await fetchWholeSet(x.code, freshPull);
    } catch (e) {
      cards = null;
    } // one bad set must never strand the others
    if (state.screen !== 'spoilers' || myToken !== state._spoilerRunToken) return;
    if (cards === null) {
      failed.add(x.code);
    } else {
      loaded[x.code] = cards;
      if (cards.length > (autoSets.previewSeen[x.code] || 0)) {
        autoSets.previewSeen[x.code] = cards.length;
        saveAutoSets();
      }
    }
    renderSpoilerBody(loaded, failed);
  }
}

function syncTabsUI() {
  if (cardPanelEnabled()) return;
  document.querySelectorAll('.b-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.btab === state.builderTab);
    b.setAttribute('aria-selected', String(b.dataset.btab === state.builderTab));
    b.tabIndex = b.dataset.btab === state.builderTab ? 0 : -1;
  });
  document
    .querySelector('.builder-tabs')
    ?.style.setProperty('--deck-tab-index', DECK_TABS.indexOf(state.builderTab));
  document
    .getElementById('builderBody')
    ?.setAttribute('aria-labelledby', 'deckTab-' + state.builderTab);
}

async function duplicateDeck(d, name = d.name + ' (copy)') {
  const copy = JSON.parse(JSON.stringify(d));
  copy.id = uid();
  copy.name = normalizeDeckName(name);
  delete copy._saveStatus;
  copy.createdAt = Date.now();
  copy.creation = deckCreationSnapshot(copy);
  copy.updatedAt = Date.now();
  await persistDeck(copy);
  state.decksIndex.unshift(copy);
  toast('Deck duplicated.');
  render();
}

function renderBuilderBody(d) {
  cleanupDeckStacks();
  const box = document.getElementById('builderBody');
  if (!box) return;
  const search = document.querySelector('.deck-workspace #deckMeterRow.deck-inline-search');
  if (search && box.contains(search)) box.before(search);
  if (state.builderTab === 'comments' && groupSharing(d)) box.innerHTML='<section class="pg-comments"></section>';
  else if (state.builderTab === 'stats') box.innerHTML = statsTabHtml(d);
  else if (state.builderTab === 'inspiration') box.innerHTML = deckInspirationTabHtml(d);
  else {
    box.innerHTML = listTabHtml(d);
    if (search) box.querySelector('.mobile-overview')?.after(search);
  }
  wireBuilderBody(d);
}
