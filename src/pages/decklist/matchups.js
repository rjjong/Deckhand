// pages / decklist / matchups

/* ---- Matchups: a sideboard guide per 60-card deck -----------------------
   One plan per opposing deck: how they win, how we play it, what comes in
   and what goes out, loose notes. The record against that deck is read from
   the play log -- a logged game carries the opposing deck's name. */
function deckMatchups(d) {
  if (!Array.isArray(d.matchups)) d.matchups = [];
  return d.matchups;
}

function oppKey(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function matchupRecord(d, opp) {
  const k = oppKey(opp);
  let w = 0,
    l = 0;
  if (k)
    (d.playLog || []).forEach((g) => {
      if (oppKey(g.opp) === k) {
        if (g.res === 'W') w++;
        else l++;
      }
    });
  return { w, l, n: w + l };
}

function metaArchFor(d, name) {
  const F = metaFormat(deckFormat(d));
  if (!F) return null;
  const k = oppKey(name);
  return F.archetypes.find((a) => oppKey(a.name) === k) || null;
}

/* Suggestions for the opponent field: the deck's own plans first, then the
   format's meta decks, most played first; every typed word must match. */
function oppSuggestions(d, q, limit) {
  const toks = oppKey(q).split(' ').filter(Boolean);
  const seen = new Set(),
    out = [];
  const push = (name, plan) => {
    const k = oppKey(name);
    if (!k || seen.has(k) || !toks.every((t) => k.includes(t))) return;
    seen.add(k);
    out.push({ name, plan, a: metaArchFor(d, name) });
  };
  deckMatchups(d).forEach((m) => push(m.opp, true));
  const F = metaFormat(deckFormat(d));
  (F ? F.archetypes : []).forEach((a) => push(a.name, false));
  return out.slice(0, limit || 8);
}

// Chip rows wrap-reverse: the best suggestion sits bottom-left, next to the field.
function oppChipsHtml(list) {
  return list
    .map(
      (x) =>
        `<button type="button" class="opp-chip${x.plan ? ' plan' : ''}" data-opp="${escapeHtml(x.name)}">${x.a && x.a.colors ? manaRowSvg(x.a.colors, 11) : ''}<span>${escapeHtml(x.name)}</span>${x.a ? `<small>${Number(x.a.share || 0).toFixed(1)}%</small>` : ''}</button>`,
    )
    .join('');
}

function sbLineHtml(arr, sign) {
  return (arr || [])
    .filter((x) => x && x.n > 0)
    .map(
      (x) =>
        `<span class="mu-sb ${sign === '+' ? 'in' : 'out'}">${sign}${x.n} ${escapeHtml(x.name)}</span>`,
    )
    .join('');
}

function sbCount(arr) {
  return (arr || []).reduce((t, x) => t + (x.n || 0), 0);
}

function matchupPanelHtml(d) {
  const list = deckMatchups(d).map((m, i) => ({ m, i, a: metaArchFor(d, m.opp) }));
  // Bottom-up: .mu-list is column-reverse, so the most-played opposing deck
  // (first in the array) lands at the foot, right above the add button.
  list.sort(
    (x, y) => (y.a ? y.a.share : -1) - (x.a ? x.a.share : -1) || x.m.opp.localeCompare(y.m.opp),
  );
  const open = state._muOpen;
  const rows = list
    .map(({ m, i, a }) => {
      const r = matchupRecord(d, m.opp);
      const inN = sbCount(m.in),
        outN = sbCount(m.out);
      const txt = (h, v) =>
        v && v.trim()
          ? `<div class="mu-sec"><div class="mu-sec-h">${trS(h)}</div><div class="mu-txt">${escapeHtml(v.trim()).replace(/\n/g, '<br>')}</div></div>`
          : '';
      const sb =
        inN || outN
          ? `<div class="mu-sec"><div class="mu-sec-h">${trS('Sideboard')}</div><div class="mu-sbline">${sbLineHtml(m.in, '+')}${sbLineHtml(m.out, '−')}</div></div>`
          : '';
      const on = open === m.id;
      // Each row is column-reverse too: the head stays at the row's foot and
      // the plan unfolds ABOVE it.
      return /* HTML */ `<div class="mu-row${on ? ' open' : ''}" data-mu="${escapeHtml(m.id)}">
        <div class="mu-head">
          <span class="glog-res mu-rec ${r.n ? (r.w >= r.l ? 'w' : 'l') : 'none'}"
            >${r.n ? `${r.w}–${r.l}` : '—'}</span
          >
          <span class="mu-name"
            >${a && a.colors ? manaRowSvg(a.colors, 12) : ''}<b>${escapeHtml(m.opp)}</b>${a ? `<small>${Number(a.share || 0).toFixed(1)}%</small>` : ''}</span
          >
          ${inN || outN ? `<span class="mu-count">+${inN}/−${outN}</span>` : ''}
          <span class="mu-chev">${on ? '▴' : '▾'}</span>
        </div>
        <div class="mu-detail">
          ${txt('Their plan', m.theirs)}${txt('Our plan', m.ours)}${sb}${txt('Notes', m.notes)}
          <div class="mu-btns">
            <button type="button" class="ghost-btn" data-muedit="${i}">
              ${inlIco('edit')}${trS('Edit')}</button
            ><button type="button" class="ghost-btn danger-ghost" data-mudel="${i}">
              ${inlIco('trash')}${trS('Delete')}
            </button>
          </div>
        </div>
      </div>`;
    })
    .join('');
  const F = metaFormat(deckFormat(d));
  const quick = !list.length && F ? F.archetypes.slice(0, 6).map((a) => ({ name: a.name, a })) : [];
  return /* HTML */ `<div class="panel-card" id="muPanel">
    <div class="panel-h">${trS('Matchups — sideboard guide')}</div>
    ${list.length ? '' : `<p class="empty-note" style="padding:4px 0 8px;">${trS('One plan per opposing deck: how they win, how you play it, what comes in and what goes out. Games you log against that deck count toward the record.')}</p>`}
    ${quick.length ? `<div class="mu-quick-h">${trS('Most played right now — tap one to start its plan')}</div><div class="opp-chips" id="muQuick">${oppChipsHtml(quick)}</div>` : ''}
    <div class="mu-list">${rows}</div>
    <button class="primary-btn" id="muAddBtn" style="margin-top:8px;">
      ⊕ ${trS('New matchup plan')}
    </button>
  </div>`;
}

function rerenderMatchupPanel(d) {
  const p = document.getElementById('muPanel');
  if (!p) return;
  p.outerHTML = matchupPanelHtml(d);
  wireMatchupPanel(d);
}

function wireMatchupPanel(d) {
  const p = document.getElementById('muPanel');
  if (!p) return;
  p.querySelectorAll('.mu-head').forEach((h) =>
    h.addEventListener('click', () => {
      const row = h.closest('.mu-row');
      const id = row && row.dataset.mu;
      // The tapped head stays under the thumb; the plan grows above it.
      keepAnchored(
        h,
        () => {
          state._muOpen = state._muOpen === id ? null : id;
          p.querySelectorAll('.mu-row').forEach((r) => {
            const on = r.dataset.mu === state._muOpen;
            r.classList.toggle('open', on);
            const c = r.querySelector('.mu-chev');
            if (c) c.textContent = on ? '▴' : '▾';
          });
        },
        () => h,
      );
    }),
  );
  p.querySelectorAll('[data-muedit]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      openMatchupEditor(d, +b.dataset.muedit);
    }),
  );
  p.querySelectorAll('[data-mudel]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const i = +b.dataset.mudel;
      const m = deckMatchups(d)[i];
      if (!m) return;
      openInAppConfirm(
        `${trS('Delete the plan against')} ${m.opp}?`,
        (ok) => {
          if (!ok) return;
          deckMatchups(d).splice(i, 1);
          scheduleSave(d);
          rerenderMatchupPanel(d);
        },
        { danger: true, ok: trS('Delete') },
      );
    }),
  );
  document.getElementById('muAddBtn')?.addEventListener('click', () => openMatchupEditor(d, -1));
  p.querySelectorAll('#muQuick [data-opp]').forEach((b) =>
    b.addEventListener('click', () => openMatchupEditor(d, -1, b.dataset.opp)),
  );
  // The meta list may still be on its way; the quick picks follow it in.
  if (!metaFormat(deckFormat(d)))
    loadMetaData()
      .then(() => {
        if (metaFormat(deckFormat(d)) && document.getElementById('muPanel'))
          rerenderMatchupPanel(d);
      })
      .catch(() => {});
}

function openMatchupEditor(d, idx, presetOpp) {
  document.getElementById('muOverlay')?.remove();
  const src = idx >= 0 ? deckMatchups(d)[idx] : null;
  const local = {
    opp: src ? src.opp : presetOpp || '',
    theirs: src ? src.theirs || '' : '',
    ours: src ? src.ours || '' : '',
    notes: src ? src.notes || '' : '',
    in: new Map(((src && src.in) || []).map((x) => [x.name, x.n])),
    out: new Map(((src && src.out) || []).map((x) => [x.name, x.n])),
    pick: null,
  };
  const uniq = (list) => {
    const m = new Map();
    list.forEach((c) => m.set(c.name, (m.get(c.name) || 0) + 1));
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  };
  const sidePool = uniq(deckBoard(d, 'side')),
    mainPool = uniq(d.cards || []);
  const el = document.createElement('div');
  el.id = 'muOverlay';
  el.classList.add('dialog-fade', 'deckpick-scrim');
  el.onclick = event => { if (event.target === el) closeTopOverlay(); };
  wireAppDialogKeys(el, closeTopOverlay);
  document.body.appendChild(el);
  pushOverlay('matchup', () => {
    if (src && getDeck(d.id) === d && deckMatchups(d)[idx] === src) {
      sync();
      const current = planFields();
      if (current.opp && JSON.stringify(current) !== original) savePlan(current);
    }
    fadeDialog(el);
  });
  const asArr = (which) =>
    Array.from(local[which].entries())
      .filter(([, n]) => n > 0)
      .map(([name, n]) => ({ name, n }));
  const planFields = () => ({
    opp: local.opp.trim(),
    theirs: local.theirs.trim(),
    ours: local.ours.trim(),
    notes: local.notes.trim(),
    in: asArr('in'),
    out: asArr('out'),
  });
  const original = JSON.stringify(planFields());
  function savePlan(fields) {
    const plan = { ...fields, id: src ? src.id : uid(), t: Date.now() };
    const list = deckMatchups(d);
    const at = src ? idx : list.findIndex((m) => oppKey(m.opp) === oppKey(plan.opp));
    if (at >= 0) list[at] = plan;
    else list.push(plan);
    state._muOpen = plan.id;
    scheduleSave(d);
    setTimeout(() => {
      if (document.getElementById('deckLogBody')) rerenderMatchupPanel(d);
      else if (state.builderTab === 'list') renderBuilderBody(d);
    }, 60);
    toast(trS('Plan saved.'));
  }
  const tagsHtml = (which) => {
    const arr = asArr(which);
    return arr.length
      ? sbLineHtml(arr, which === 'in' ? '+' : '−')
      : `<span class="hint" style="margin:0;">${trS(which === 'in' ? 'Nothing comes in yet.' : 'Nothing goes out yet.')}</span>`;
  };
  // Bottom-up: the card list is column-reverse (A at its foot) and sits
  // ABOVE its row, because .mu-sbblock is column-reverse as well.
  const pickerHtml = (which) => {
    const pool = which === 'in' ? sidePool : mainPool;
    if (!pool.length)
      return `<div class="hint" style="margin:0;">${trS(which === 'in' ? 'The sideboard is empty — add cards to it first.' : 'The main deck is empty.')}</div>`;
    return `<div class="mu-pick">${pool
      .map(([name, max]) => {
        const n = local[which].get(name) || 0;
        return `<div class="mu-step${n ? ' on' : ''}" data-step="${which}" data-name="${escapeHtml(name)}" data-max="${max}"><span class="mu-step-nm">${escapeHtml(name)}</span><button type="button" class="icon-btn" data-dd="-1">−</button><b>${n}</b><button type="button" class="icon-btn" data-dd="1">+</button></div>`;
      })
      .join('')}</div>`;
  };
  const sbBlock = (which) => `<div class="mu-sbblock" data-sbb="${which}">
      <div class="mu-sbrow"><span class="glog-lbl">${trS(which === 'in' ? 'In' : 'Out')}</span><div class="mu-sbtags" data-tags="${which}">${tagsHtml(which)}</div><button type="button" class="ghost-btn mu-pickbtn" data-pickbtn="${which}">${local.pick === which ? '▾' : '▴'} ${trS('Pick')}</button></div>
      ${local.pick === which ? pickerHtml(which) : ''}
    </div>`;
  const sync = () => {
    local.opp = el.querySelector('#muOpp')?.value ?? local.opp;
    local.theirs = el.querySelector('#muTheirs')?.value ?? local.theirs;
    local.ours = el.querySelector('#muOurs')?.value ?? local.ours;
    local.notes = el.querySelector('#muNotes')?.value ?? local.notes;
  };
  const paintBal = () => {
    const b = el.querySelector('#muBal');
    if (!b) return;
    const i = sbCount(asArr('in')),
      o = sbCount(asArr('out'));
    b.innerHTML =
      i || o
        ? `+${i} / −${o}${i !== o ? ` <span class="bad">· ${trS('in and out differ')}</span>` : ''}`
        : '';
  };
  const paintChips = () => {
    const c = el.querySelector('#muOppChips');
    if (c) c.innerHTML = oppChipsHtml(oppSuggestions(d, local.opp, 8));
  };
  const draw = () => {
    el.innerHTML = /* HTML */ `<div class="glog-sheet" role="dialog" aria-modal="true" aria-label="Matchup plan">
      <div class="appoint-head">
        <span>⚔ ${trS(src ? 'Matchup plan' : 'New matchup plan')}</span
        ><button class="icon-btn" id="muClose" aria-label="Close matchup" style="flex:none;">✕</button>
      </div>
      <div class="glog-form">
        <div class="opp-chips" id="muOppChips">
          ${oppChipsHtml(oppSuggestions(d, local.opp, 8))}
        </div>
        <div class="glog-frow">
          <span class="glog-lbl">${trS('Opponent')}</span
          ><input
            id="muOpp"
            type="text"
            class="glog-num"
            maxlength="60"
            enterkeyhint="done"
            autocomplete="off"
            placeholder="${escapeHtml(trS('Their deck, e.g. Izzet Prowess'))}"
            value="${escapeHtml(local.opp)}"
          />
        </div>
        <textarea
          id="muTheirs"
          class="bulk-textarea mu-ta"
          placeholder="${escapeHtml(trS('Their plan — how they win, the cards to watch for'))}"
        >
${escapeHtml(local.theirs)}</textarea>
        <textarea
          id="muOurs"
          class="bulk-textarea mu-ta"
          placeholder="${escapeHtml(trS('Our plan — how to play it: mulligans, what to hold back, when to race'))}"
        >
${escapeHtml(local.ours)}</textarea>
        <div class="mu-sbh">${trS('Sideboard')} <span id="muBal"></span></div>
        ${sbBlock('in')}${sbBlock('out')}
        <textarea
          id="muNotes"
          class="bulk-textarea mu-ta"
          style="min-height:48px;"
          placeholder="${escapeHtml(trS('Notes — on the play vs on the draw, what they side in, …'))}"
        >
${escapeHtml(local.notes)}</textarea>
        ${src ? '' : '<button class="primary-btn" id="muSave">Create plan</button>'}
      </div>
    </div>`;
    wire();
    paintBal();
  };
  function wire() {
    el.querySelector('#muClose').addEventListener('click', () => history.back());
    const inp = el.querySelector('#muOpp');
    inp.addEventListener('input', () => {
      local.opp = inp.value;
      paintChips();
    });
    el.querySelector('#muOppChips').addEventListener('click', (e) => {
      const c = e.target.closest('[data-opp]');
      if (!c) return;
      local.opp = c.dataset.opp;
      inp.value = local.opp;
      paintChips();
    });
    el.querySelectorAll('[data-pickbtn]').forEach((b) =>
      b.addEventListener('click', () => {
        sync();
        const which = b.dataset.pickbtn;
        keepAnchored(
          b,
          () => {
            local.pick = local.pick === which ? null : which;
            draw();
          },
          () => el.querySelector(`[data-pickbtn="${which}"]`),
        );
      }),
    );
    el.querySelectorAll('[data-step] [data-dd]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const row = btn.closest('[data-step]');
        const which = row.dataset.step,
          name = row.dataset.name,
          max = +row.dataset.max || 1;
        const n = Math.max(0, Math.min(max, (local[which].get(name) || 0) + +btn.dataset.dd));
        local[which].set(name, n);
        row.querySelector('b').textContent = n;
        row.classList.toggle('on', n > 0);
        const t = el.querySelector(`[data-tags="${which}"]`);
        if (t) t.innerHTML = tagsHtml(which);
        paintBal();
      }),
    );
    el.querySelector('#muSave')?.addEventListener('click', () => {
      sync();
      const current = planFields();
      if (!current.opp) {
        toast(trS('Name the opposing deck first.'));
        el.querySelector('#muOpp')?.focus();
        return;
      }
      savePlan(current);
      history.back();
    });
  }
  draw();
  // Start at the sideboard.
  requestAnimationFrame(() => {
    const sh = el.querySelector('.glog-sheet');
    if (sh) sh.scrollTop = sh.scrollHeight;
  });
  if (!metaFormat(deckFormat(d)))
    loadMetaData()
      .then(paintChips)
      .catch(() => {});
}

function listTabHtml(d) {
  const command = deckCommandZoneHtml(d);
  return /* HTML */ `${deckListToolsHtml(d)}
    <section id="deckCommandZone" class="cat-group deck-command-zone" ${command ? '' : 'hidden'}>
      ${command}
    </section>
    <div id="dlPanelBox" class="${dlBoxClass()}">${dlPanelHtml(d)}</div>
    <div id="decklistBox">${categorizedListHtml(d)}</div>
    ${cardPanelEnabled() ? '<section id="desktopDeckStats" aria-label="Deck stats"></section>' : ''}
    ${cardPanelEnabled() && groupSharing(d)?'<section class="pg-comments"></section>':''}`;
}

const DECK_COPY_FILTERS = [
  [
    'collection',
    'Collection',
    [
      { v: 'owned', l: 'In collection' },
      { v: 'missing', l: 'Not in collection' },
    ],
  ],
  [
    'finish',
    'Finish',
    [
      { v: 'foil', l: 'Foil' },
      { v: 'nonfoil', l: 'Nonfoil' },
      { v: 'proxy', l: 'Proxy' },
    ],
  ],
];

function deckCopyFilter(d, f, locations) {
  if (!f || !DECK_COPY_FILTERS.some(([key]) => f[key])) return null;
  if (f.collection && d.virtual) locations ??= deckHighlightLocations(d, f.collection);
  const owned = f.collection && !locations ? playingOwnedCounts() : null;
  return (card) => {
    const finish = d.virtual || card.proxy ? 'proxy' : card._foilPick ? 'foil' : 'nonfoil';
    if (f.finish && f.finish !== finish) return false;
    if (locations) return locations.has(playingNameKey(card.name));
    if (owned) {
      // Basic lands are excluded from collection tracking.
      const inCollection = (owned.get(playingNameKey(card.name)) || 0) > 0;
      if ((f.collection === 'owned') !== inCollection) return false;
    }
    return true;
  };
}

// Build once for the whole deck. A single printing can have copies in both
// a binder and Playing, and several printings can share a location.
function deckHighlightLocations(deck, mode) {
  if (!deck.virtual || !mode) return null;
  const names = new Set(playingDeckCards(deck).map(card => playingNameKey(card.name)));
  const locations = new Map();
  if (mode === 'missing') {
    const owned = playingOwnedCounts();
    for (const name of names) if (!owned.get(name)) locations.set(name, new Set());
    return locations;
  }
  const playing = new Map(computePlaying().map(row => [row._collectionItem, row]));
  for (const item of collectionTrackedItems()) {
    const name = playingNameKey(item.name);
    if (!names.has(name)) continue;
    const used = playing.get(item);
    const spare = Number(item.qty ?? 1) > (used?.qty || 0);
    if (!spare && !(mode === 'owned' && used)) continue;
    if (!locations.has(name)) locations.set(name, new Set());
    const places = locations.get(name);
    if (spare) {
      const binder = item.binder && binderName(item.binder);
      places.add(binder ? 'Binder: ' + binder : item.binder ? 'All cards' : 'Unsorted');
    }
    if (mode === 'owned' && used) {
      for (const deckName of used.decks) places.add('Deck: ' + deckName);
    }
  }
  return locations;
}

const spareHighlightHelp = 'Spare cards have at least one copy in your collection that is not in Playing. Any printing counts.';

function deckHighlightActive(d) {
  return state.dlFilterOn && state.dlFilter?.highlight && (cardPanelEnabled() || d.virtual) &&
    (state.dlPanel === 'dsearch' || state.dlSearchOpen);
}

function activeDeckCopyFilter(d) {
  if (deckHighlightActive(d)) return null;
  return (state.dlPanel === 'dsearch' || state.dlSearchOpen) && state.dlFilterOn
    ? deckCopyFilter(d, state.dlFilter)
    : null;
}

/* Live deck filter: every field empty → null (no filtering). Missing card
   fields are backfilled from the local bulk index, tags from the global
   registry plus the Scryfall memberships — all offline. */
function _deckFilterPredicate(d, f, locations) {
  if (!f) return null;
  const matchesCopy = deckCopyFilter(d, f, locations);
  const productionCosts = f.colorMode === 'production'
    ? manaSymbolCounts(deckLeaders(d).concat(d.cards)).counts
    : null;
  const has = (v) => v != null && String(v).trim() !== '';
  if (!(
    has(f.name) ||
    has(f.text) ||
    has(f.type) ||
    has(f.tag) ||
    has(f.mvVal) ||
    f.curveOnly ||
    matchesCopy ||
    (f.ci && f.ci.length)
  ))
    return null;
  const ix = _bulkIdx;
  const low = (v) => String(v || '').toLowerCase();
  // Word-based matching like the Search page: every word must appear, in
  // any order — and text/type words must be COMPLETE words (plus their
  // s/es/ed/ing endings), so "car" no longer catches "card". Names keep
  // loose substring tokens: a half-typed name should still find its card.
  const toks = (v) => low(v).split(/\s+/).filter(Boolean);
  const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRe = (t) => new RegExp('\\b' + escRe(t) + '(s|es|ed|ing)?\\b');
  const nameQ = toks(f.name),
    textQ = toks(f.text).map(wordRe),
    typeQ = toks(f.type).map(wordRe),
    tagQ = low(f.tag);
  return (c) => {
    if (matchesCopy && !matchesCopy(c)) return false;
    const e = ix && ix.byName ? ix.byName.get(low(c.name)) : null;
    if (nameQ.length && !nameQ.every((t) => low(c.name).includes(t))) return false;
    if (typeQ.length) {
      const tl = low(c.type_line || (e && e.tl));
      if (!typeQ.every((re) => re.test(tl))) return false;
    }
    if (textQ.length) {
      const ot = low(
        c.oracle_text ||
          (c.card_faces && c.card_faces.map((x) => x.oracle_text || '').join(' ')) ||
          (e && e.ot) ||
          (e && e.f && e.f.map((x) => x.ot || '').join(' ')),
      );
      if (!textQ.every((re) => re.test(ot))) return false;
    }
    if (f.ci && f.ci.length) {
      if (f.colorMode === 'symbols' || f.colorMode === 'production') {
        const colors = f.colorMode === 'symbols' ? manaCostGroups(c) : statsManaSources(c, productionCosts);
        if (!f.ci.every((color) => colors.includes(color))) return false;
      } else {
        const raw =
          c.color_identity && c.color_identity.join ? c.color_identity.join('') : (e && e.ci) || '';
        const set = raw.toUpperCase();
        for (const col of f.ci) {
          if (col === 'C') {
            if (set !== '') return false;
          } else if (!set.includes(col)) return false;
        }
      }
    }
    if (f.curveOnly && !countsForCurve(c)) return false;
    if (has(f.mvVal)) {
      let mv = c.cmc != null ? c.cmc : e ? e.mv || 0 : null;
      if (mv == null) return false;
      if (f.curveOnly) mv = Math.round(mv);
      const v = +f.mvVal;
      const op = f.mvOp || '=';
      if (op === '<=' ? !(mv <= v) : op === '>=' ? !(mv >= v) : mv !== v) return false;
    }
    if (tagQ) {
      const user = customCardTags(d, c.name).map(low);
      if (f.userTagsOnly) return user.some((tag) => tag.includes(tagQ));
      const auto = (e?.o && ix.tagByOid?.get(e.o)) || oracleTagsFor(c);
      if (!user.some((t) => t.includes(tagQ)) && !auto.some((t) => low(t).includes(tagQ)))
        return false;
    }
    return true;
  };
}

function dlPanelHtml(d) {
  if (state.dlPanel === 'dsearch') {
    const f = state.dlFilter || (state.dlFilter = { ci: [] });
    // Row-for-row the Collection's Advanced filter: labels down the left,
    // fields on the right, the hand-drawn mana icons as checkboxes, and the
    // ≤/=/≥ choice as a page-style dropdown — one filter language app-wide.
    const colorMode = f.colorMode || 'identity';
    const colorOrder = ['W', 'U', 'B', 'R', 'G', 'C'].concat(
      colorMode === 'symbols' ? ['GEN'] : [],
    );
    const colorNames = {
      W: 'White',
      U: 'Blue',
      B: 'Black',
      R: 'Red',
      G: 'Green',
      C: 'Colorless',
      GEN: 'Generic',
    };
    // A stats link already narrows the deck. Keep that mode until the player changes it.
    if (cardPanelEnabled() || d.virtual) f.highlight ??= !state.dlFilterOn;
    return advancedFilterPanelHtml({
      deck: true,
      title: 'Deck filters',
      body: /* HTML */ `<div class="panel-card df-compact">
        ${cardPanelEnabled() || d.virtual ? `<label class="deck-curve-filter">
          <input type="checkbox" id="dfHighlight" ${f.highlight ? 'checked' : ''}>
          <span>Highlight matches instead of hiding other cards</span>
        </label>` : ''}
        ${d.virtual ? `<div class="adv-row">
          <label>Collection <span title="${spareHighlightHelp}">${infoBtnHtml(spareHighlightHelp)}</span></label>
          ${cselectHtml('df-collection', [
            { v:'spare', l:'Spare cards' },
            { v:'owned', l:'Owned cards' },
            { v:'missing', l:'Missing cards' },
            { v:'', l:'Disable' },
          ], f.collection || '', 'Disable')}
        </div>` : ''}
        ${cardPanelEnabled() ? `<div class="adv-row">
          <label for="dfName">Card name</label>
          <input id="dfName" class="col-filter-input" placeholder="Any name"
            value="${escapeHtml(f.name || '').replaceAll('"', '&quot;')}" autocomplete="off">
        </div>` : ''}
        ${DECK_COPY_FILTERS.filter(([key]) => !d.virtual || key !== 'collection').map(
          ([key, label, options]) => `
          <div class="adv-row">
            <label>${label}</label>
            ${cselectHtml('df-' + key, [{ v: '', l: 'Any' }, ...options], f[key] || '', 'Any')}
          </div>`,
        ).join('')}
        <div class="adv-row">
          <label>${trS('Oracle text')}</label
          ><input
            id="dfText"
            class="col-filter-input"
            placeholder="${trS('Any text, e.g. draw a card')}"
            value="${escapeHtml(f.text || '')}"
            autocomplete="off"
          />
        </div>
        <div class="adv-row">
          <label>Type</label
          ><input
            id="dfType"
            class="col-filter-input"
            placeholder="${trS('e.g. Dragon, Equipment')}"
            value="${escapeHtml(f.type || '')}"
            autocomplete="off"
          />
        </div>
        <div class="adv-row">
          <label>Color matching</label>
          ${cselectHtml(
            'dfColorMode',
            [
              { v: 'identity', l: 'Color identity' },
              { v: 'symbols', l: 'Mana symbols' },
              { v: 'production', l: 'Mana production' },
            ],
            colorMode,
            'Color identity',
          )}
        </div>
        <div class="adv-row">
          <label>${trS('Colors')}</label>
          <div class="color-check-row">
            ${colorOrder.map((c) => `<label class="ccheck"><input type="checkbox" data-dfci="${c}" aria-label="${colorNames[c]}" ${f.ci && f.ci.includes(c) ? 'checked' : ''}><span class="mana-check">${manaIconSvg(c, 26)}</span></label>`).join('')}
          </div>
        </div>
        <div class="adv-row">
          <label>${trS('Mana Value')}</label>
          <div style="display:flex;gap:8px;align-items:center;">
            <div style="flex:0 0 92px;">
              ${cselectHtml(
                'dfMvOp',
                [
                  { v: '<=', l: '≤' },
                  { v: '=', l: '=' },
                  { v: '>=', l: '≥' },
                ],
                f.mvOp || '<=',
                '≤',
              )}
            </div>
            <input
              id="dfMvVal"
              class="col-filter-input"
              type="number"
              inputmode="numeric"
              style="flex:1;"
              value="${escapeHtml(f.mvVal ?? '')}"
            />
          </div>
        </div>
        <div class="adv-row">
          <label>Tag</label>
          <div class="otag-wrap">
            <input
              id="dfTag"
              class="col-filter-input"
              placeholder="Tag…"
              value="${escapeHtml(f.tag || '')}"
              autocomplete="off"
            />
            <div id="dfTagPop" class="otag-pop" hidden></div>
          </div>
        </div>
        <label class="deck-curve-filter">
          <input type="checkbox" id="dfUserTagsOnly" ${f.userTagsOnly ? 'checked' : ''}>
          <span>User tags only</span>
        </label>
      </div>`,
    });
  }
  if (state.dlPanel === 'import' || state.dlPanel === 'import-cards') {
    const append = state.dlPanel === 'import-cards';
    const title = append ? 'Import cards' : 'Import deck';
    return /* HTML */ `<div class="panel-card transfer-dialog" role="dialog" aria-label="${title}">
      ${transferHeaderHtml(title, append ? `Add a card list or text file to ${d.name}. Existing cards are kept.` : 'Paste a deck list or load a text file. Importing replaces this deck.', '', 'dl-panel-x')}
      <div class="transfer-body">
        <label class="transfer-label" for="importText">Deck list</label>
        <textarea
          id="importText"
          class="bulk-textarea"
          placeholder="${leaderLineLabel(d)}: ${deckFormat(d) === 'commander' ? "Atraxa, Praetors' Voice" : 'Admiral Beckett Brass'}&#10;Sol Ring&#10;..."
        ></textarea>
        <input type="file" id="importFile" accept=".txt,.dec,text/plain" style="display:none;" />
        <button type="button" class="ghost-btn" id="importFileBtn">
          ${inlIco('file')}${trS('Load a .txt file')}
        </button>
        ${append ? playingProxyOptionHtml('importCardsProxy', false, undefined, !!d.virtual) : ''}
        <button
          type="button"
          class="primary-btn${append ? '' : ' transfer-danger'}"
          id="applyImportBtn"
        >
          ${append ? 'Add cards' : 'Replace deck'}
        </button>
        <div id="importReport" class="transfer-report" role="status"></div>
      </div>
    </div>`;
  }
  return '';
}

function openDeckExport(d) {
  if (reusableDialog('deckExportOverlay')) return;
  const dialog = mountDeckDialog(d, {
    id: 'deckExport',
    title: 'Export deck',
    closeId: 'deckExportClose',
    closeLabel: 'Close import/export',
  });
  const fmt = state.exportFmt;
  const text = buildExport(d, fmt);
  dialog.querySelector('.transfer-body').innerHTML = `
    <label class="transfer-label" id="exportFormatLabel" for="exportFormat"
      >Export format</label
    >
    <select class="deck-select" id="exportFormat">
      ${EXPORT_FORMATS.map(({ key, label }) => `<option value="${key}"${fmt === key ? ' selected' : ''}>${label}</option>`).join('')}
    </select>
    <label class="transfer-label" for="exportText">Deck list</label>
    <textarea class="bulk-textarea" id="exportText" readonly>${escapeHtml(text)}</textarea>
    <div class="transfer-actions deck-export-actions">
      <button type="button" class="ghost-btn" id="copyExport">${inlIco('copy')}Copy</button>
      <button type="button" class="primary-btn" id="downloadExport">
        ${inlIco('save')}Download
      </button>
    </div>`;
  const format = document.getElementById('exportFormat');
  const preview = document.getElementById('exportText');
  enhanceSelects(format.parentElement);
  const picker = format.nextElementSibling;
  picker.querySelector('.nsel-lbl').id = 'exportFormatValue';
  picker.setAttribute('aria-labelledby', 'exportFormatLabel exportFormatValue');
  format.addEventListener('change', () => {
    state.exportFmt = format.value;
    preview.value = buildExport(d, format.value);
    picker.focus({ preventScroll: true });
  });
  document.getElementById('copyExport').addEventListener('click', () => {
    navigator.clipboard
      ?.writeText(preview.value)
      .then(() => toast('Copied.'))
      .catch(() => toast('Select and copy manually.'));
  });
  document.getElementById('downloadExport').addEventListener('click', () => {
    downloadDeckExport(d, format.value);
  });
  dialog.querySelector('.transfer-close').focus({ preventScroll: true });
}

const EXPORT_FORMATS = [
  { key: 'moxfield', label: 'Moxfield' },
  { key: 'plain', label: 'Plain text' },
];

function buildExport(d, fmt) {
  const lines = [];
  const moxfield = fmt === 'moxfield';
  if (d.admiral) lines.push(moxfield ? `1 ${d.admiral.name} *CMDR*` : d.admiral.name);
  if (d.partner) lines.push(moxfield ? `1 ${d.partner.name} *CMDR*` : d.partner.name);
  const writeCards = (cards, alwaysCount) => {
    if (moxfield) {
      cards.forEach((card) => lines.push(`1 ${card.name}`));
      return;
    }
    const quantities = new Map();
    cards.forEach(({ name }) => quantities.set(name, (quantities.get(name) || 0) + 1));
    quantities.forEach((count, name) =>
      lines.push(count > 1 || alwaysCount ? `${count} ${name}` : name),
    );
  };
  const writeSection = (name, cards) => {
    if (!cards.length) return;
    lines.push('', moxfield ? `${name.toUpperCase()}:` : name);
    writeCards(cards, true);
  };
  writeCards(d.cards, deckIsConstructed(d));
  const companion = deckCompanion(d);
  for (const loc of ['side', 'maybe']) {
    writeSection(
      deckBoardName(loc),
      deckBoard(d, loc).filter((card) => card !== companion),
    );
  }
  if (companion) writeSection('Companion', [companion]);
  return lines.join('\n');
}

function downloadDeckExport(deck, format = 'plain') {
  const blob = new Blob([buildExport(deck, format)], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const name = (deck.name || '').replace(/[^\w\- ]+/g, '').trim() || 'deckhand-deck';
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function sortIdxs(idxs, cards, mode, descending = false) {
  if (mode === 'none') return idxs;
  if (mode?.includes('price')) {
    const direction = descending || mode.endsWith('-desc') ? -1 : 1;
    const price = card => printEur(card) ?? state.priceCache[card.name]?.v;
    return idxs.sort((a,b) => {
      const x = price(cards[a]), y = price(cards[b]);
      if (Number.isFinite(x) !== Number.isFinite(y)) return Number.isFinite(x) ? -1 : 1;
      return direction * (x-y) || cards[a].name.localeCompare(cards[b].name);
    });
  }
  const byNameOnly = mode === 'type-name' || mode === 'name';
  return idxs.sort((a, b) =>
    byNameOnly
      ? cards[a].name.localeCompare(cards[b].name)
      : (cards[a].cmc || 0) - (cards[b].cmc || 0) || cards[a].name.localeCompare(cards[b].name),
  );
}

function groupPriceLabel(cards) {
  const now = Date.now();
  let total = 0,
    complete = true;
  const seen = new Set();
  cards.forEach((c) => {
    if (seen.has(c.name)) return;
    seen.add(c.name);
    const hit = state.priceCache[c.name];
    if (hit && now - hit.t < PRICE_TTL) {
      if (typeof hit.v === 'number') total += hit.v;
    } else complete = false;
  });
  return complete ? fmtEur(total) : '';
}

function dlEmptyAddHtml(d) {
  return /* HTML */ `<div class="dl-empty-add">
    <button
      type="button"
      class="deck-fab dl-empty-plus"
      id="dlEmptyAdd"
      aria-label="${'Add cards'}"
      aria-haspopup="menu"
    >
      ＋
    </button>
    <div class="dl-empty-t">${'Add some cards'}</div>
    <div class="dl-empty-s">
      ${'Search, import or scan cards into'}
      <strong>${escapeHtml(d.name || '')}</strong>
    </div>
  </div>`;
}

/* Search, pinned to this deck: every card added there goes straight in. */
function openAddCardsFor(d) {
  if (!d) return;
  // Pin: every card added during *this* visit to Search goes straight into
  // this deck. The pin dissolves as soon as the user navigates elsewhere.
  state.searchPinnedDeckId = d.id;
  state._pinArm = true;
  state.searchFormat = deckFormat(d); // search pre-filters on this deck's format
  switchPage('search');
}

function deckGrouping() {
  if (cardPanelEnabled()) return state.desktopDeckOrder.group;
  if (state.sortMode === 'tags' || state.sortMode === 'userTags') return state.sortMode;
  return !state.sortMode || state.sortMode.startsWith('type-') ? 'type' : 'none';
}

function sortDeckIndices(indices, cards, mobileMode) {
  if (!cardPanelEnabled()) {
    const mode = state.sortMode?.startsWith('price-') ? state.sortMode : mobileMode;
    return sortIdxs(indices, cards, mode);
  }
  const { sort, direction } = state.desktopDeckOrder;
  if (sort === 'price') return sortIdxs(indices, cards, sort, direction === 'desc');
  const ordered = sortIdxs(indices, cards, sort);
  return direction === 'desc' ? ordered.reverse() : ordered;
}

function categorizedListHtml(d) {
  normalizeDeckBoards(d);
  // Highlight mode keeps every copy in its original category.
  const _fPred =
    !deckHighlightActive(d) && (state.dlPanel === 'dsearch' || state.dlSearchOpen) && state.dlFilterOn
      ? _deckFilterPredicate(d, state.dlFilter)
      : null;
  const _dlLive = !!_fPred;
  const _dlMatches = (c) =>
    c && (!_fPred || _fPred(c));
  const _dlMain = (idxs) => (!_dlLive ? idxs : idxs.filter((i) => _dlMatches(d.cards[i])));
  // The empty state and floating + share the same add-card choices.
  const _emptyAdd = !d.cards.length && !_dlLive ? dlEmptyAddHtml(d) : '';
  let html = _emptyAdd;

  const group = deckGrouping();
  if (group === 'tags' || group === 'userTags') {
    const groups = deckTagGroups(d, group);
    if (!groups.length) {
      html += `<div class="empty-note">No tags yet. Tap a card and use <strong>Tags</strong> to label it — then this view groups your deck by those tags.</div>`;
    }
    groups.forEach(([tag, idxs]) => {
      const sorted = _dlMain(sortDeckIndices(idxs.slice(), d.cards, 'cmc-name'));
      if (!sorted.length) return;
      const key = 'tag:' + tag;
      const collapsed = _dlLive ? false : !!state.collapsed[key];
      html += `<div class="cat-group">
        <div class="cat-head ${collapsed ? 'collapsed' : ''}" data-cat="${escapeHtml(key)}" data-select-cards="${sorted.map((i) => `main:${i}`).join(' ')}"><span class="t">${escapeHtml(tag)}</span><span class="cat-price">${groupPriceLabel(sorted.map((i) => d.cards[i]))}</span><span class="n">${sorted.length}</span><span class="car">▾</span></div>
        <div class="cat-body ${collapsed ? 'collapsed' : ''}">${dlGroupGridHtml(dedupeIdxs(sorted, d.cards), d.cards, 'main')}</div>
      </div>`;
    });
  } else if (group === 'type') {
    const byCat = {};
    catsFor(d).forEach((c) => (byCat[c] = []));
    d.cards.forEach((c, i) => byCat[categoryOf(c, d)].push(i));
    catsFor(d).forEach((cat) => {
      let idxs = byCat[cat];
      if (!idxs.length) return;
      idxs = _dlMain(sortDeckIndices(idxs, d.cards, state.sortMode));
      if (!idxs.length) return;
      const collapsed = _dlLive ? false : !!state.collapsed[cat];
      // The Lands header counts PURE lands; modal double-faced cards filed
      // under their nonland front add a note: 36 (40 incl. 4 mdfc).
      let nLabel = String(idxs.length);
      if (cat === 'Lands') {
        const mdfcN = d.cards.filter(isSpellLandMdfc).length;
        if (mdfcN) nLabel = `${idxs.length} (${idxs.length + mdfcN} incl. ${mdfcN} mdfc)`;
      }
      html += `<div class="cat-group">
        <div class="cat-head ${collapsed ? 'collapsed' : ''}" data-cat="${cat}" data-select-cards="${idxs.map((i) => `main:${i}`).join(' ')}"><span class="t">${cat}</span><span class="cat-price">${groupPriceLabel(idxs.map((i) => d.cards[i]))}</span><span class="n">${nLabel}</span><span class="car">▾</span></div>
        <div class="cat-body ${collapsed ? 'collapsed' : ''}">${dlGroupGridHtml(dedupeIdxs(idxs, d.cards), d.cards, 'main')}</div>
      </div>`;
    });
  } else if (d.cards.length) {
    const idxs = _dlMain(
      sortDeckIndices(
        d.cards.map((_, i) => i),
        d.cards,
        state.sortMode,
      ),
    );
    const collapsed = _dlLive ? false : !!state.collapsed['AllCards'];
    if (idxs.length)
      html += `<div class="cat-group">
      <div class="cat-head ${collapsed ? 'collapsed' : ''}" data-cat="AllCards" data-select-cards="${idxs.map((i) => `main:${i}`).join(' ')}"><span class="t">All Cards</span><span class="cat-price">${groupPriceLabel(idxs.map((i) => d.cards[i]))}</span><span class="n">${idxs.length}</span><span class="car">▾</span></div>
      <div class="cat-body ${collapsed ? 'collapsed' : ''}">${dlGroupGridHtml(dedupeIdxs(idxs, d.cards), d.cards, 'main')}</div>
    </div>`;
  }

  const companion = deckCompanion(d);
  for (const loc of ['side', 'maybe']) {
    const cards = deckBoard(d, loc);
    const name = deckBoardName(loc);
    const indices = cards
      .map((_, index) => index)
      .filter((index) => cards[index] !== companion && _dlMatches(cards[index]));
    if (!indices.length) continue;
    sortDeckIndices(indices, cards, 'name');
    state.collapsed[name] ??= loc === 'maybe';
    const collapsed = !_dlLive && state.collapsed[name];
    const icon = loc === 'side' ? ICONS.sideboard : ICONS.maybe;
    html += `<div class="cat-group" id="deck${name}Group">
      <div id="deck${name}Heading" tabindex="-1" class="cat-head ${collapsed ? 'collapsed' : ''}" data-cat="${name}" data-select-cards="${indices.map((index) => `${loc}:${index}`).join(' ')}"><span class="t deck-board-title"><span class="ib" aria-hidden="true">${icon}</span>${name}</span><span class="cat-price">${groupPriceLabel(indices.map((index) => cards[index]))}</span><span class="n">${indices.length}</span><span class="car">▾</span></div>
      <div class="cat-body ${collapsed ? 'collapsed' : ''}">${dlGroupGridHtml(dedupeIdxs(indices, cards), cards, loc)}</div>
    </div>`;
  }
  if (_dlLive && !html)
    html = `<div class="empty-note">${trS('No cards match')} ${trS('these filters')}.</div>`;
  return html;
}

/* The on-screen order of a deck's tiles, as raw array indices — the same
   branch logic the list tab renders with (tag groups / type groups / flat,
   duplicates collapsed). Card-sheet navigation walks THIS, so swipe and
   chevrons move by visual proximity, exactly as the grid reads. */
function displayOrderIdxs(d, loc) {
  if (loc === 'maybe' || loc === 'side') {
    const cards = deckBoard(d, loc);
    const indices = sortDeckIndices(
      cards.map((_, index) => index),
      cards,
      'name',
    );
    return dedupeIdxs(indices, cards).map((group) => group.i);
  }
  const out = [];
  const group = deckGrouping();
  if (group === 'tags' || group === 'userTags') {
    deckTagGroups(d, group).forEach(([, idxs]) => {
      dedupeIdxs(sortDeckIndices(idxs.slice(), d.cards, 'cmc-name'), d.cards).forEach((g) =>
        out.push(g.i),
      );
    });
  } else if (group === 'type') {
    const byCat = {};
    catsFor(d).forEach((c) => (byCat[c] = []));
    d.cards.forEach((c, i) => byCat[categoryOf(c, d)].push(i));
    catsFor(d).forEach((cat) => {
      const idxs = byCat[cat];
      if (!idxs.length) return;
      dedupeIdxs(sortDeckIndices(idxs, d.cards, state.sortMode), d.cards).forEach((g) =>
        out.push(g.i),
      );
    });
  } else {
    dedupeIdxs(
      sortDeckIndices(
        d.cards.map((_, i) => i),
        d.cards,
        state.sortMode,
      ),
      d.cards,
    ).forEach((g) => out.push(g.i));
  }
  return out;
}

function dedupeIdxs(idxs, arr) {
  // Collapse identical names into one tile carrying a quantity — basics and
  // any-number cards render Moxfield-style instead of as a wall of twins.
  const seen = new Map();
  const out = [];
  idxs.forEach((i) => {
    const n = arr[i].name + (arr[i].proxy ? '\u0000proxy' : '');
    if (seen.has(n)) {
      const group = out[seen.get(n)];
      group.qty++;
      group.indices.push(i);
    } else {
      seen.set(n, out.length);
      out.push({ i, qty: 1, indices: [i] });
    }
  });
  return out;
}

/* The deck's cards as tiles (default), Moxfield-style stacks, or a text
   list -- picked from the \u22EF menu, remembered on this phone. */
function dlView() {
  // 1.26: on a wide screen a deck without a stored choice opens as stacks in
  // columns, Moxfield-style; a phone keeps the tiles.
  let v = null;
  try {
    v = localStorage.getItem(LS_PREFIX + 'dlView');
  } catch (e) {}
  if (v === 'stack' || v === 'text' || v === 'grid') return v;
  try {
    if (window.matchMedia('(min-width: 1000px)').matches) return 'stack';
  } catch (e) {}
  return 'grid';
}

function setDlView(v) {
  try {
    localStorage.setItem(LS_PREFIX + 'dlView', v);
  } catch (e) {}
}

function dlGroupGridHtml(groups, arr, loc) {
  const v = dlView();
  // Stacks follow the same top-to-bottom sort order as the other views.
  // One card opens in place; the total stack height stays constant.
  if (v === 'stack')
    return /* HTML */ `<div class="visual-grid vg-stack">
      ${groups.map((g, index) => cardTileHtml(arr[g.i], g.i, loc, g.qty, index === 0, g.indices)).join('')}
    </div>`;
  if (v === 'text')
    return /* HTML */ `<div class="visual-grid vg-text">
      ${groups.map((g) => cardRowHtml(arr[g.i], g.i, loc, g.qty, g.indices)).join('')}
    </div>`;
  return /* HTML */ `<div class="visual-grid">
    ${groups.map((g) => cardTileHtml(arr[g.i], g.i, loc, g.qty, false, g.indices)).join('')}
  </div>`;
}

function costPipsHtml(card) {
  const raw = rawManaCost(card);
  if (!raw) return '';
  return (raw.match(/\x7b[^\x7d]+\x7d/g) || [])
    .map((t) => {
      const k = t.slice(1, -1).toUpperCase();
      if (/^[WUBRGC]$/.test(k)) return manaIconSvg(k, 16);
      const parts = k.split('/');
      if (parts.length === 2) return manaHybridSvg(parts[0], parts[1], 16);
      return manaGenericSvg(k, 16);
    })
    .join('');
}

/* Symbols the card-symbol set draws beyond the five colours, built from the
   same glyphs: a grey numbered pip (2, X, S), a hybrid pip split diagonally
   into its two colours (W/U, B/G, 2/W), and a Phyrexian pip (colour + \u03A6). */
function manaGenericSvg(k, px) {
  const t = escapeHtml(String(k));
  const fs = t.length > 1 ? 15 : 20;
  return `<svg class="mana-ic" width="${px}" height="${px}" viewBox="0 0 32 32" aria-label="${t}"><circle cx="16" cy="16" r="15" fill="#CFC9C2" stroke="rgba(0,0,0,0.35)" stroke-width="1.2"/><text x="16" y="16.5" text-anchor="middle" dominant-baseline="central" font-family="Inter, sans-serif" font-weight="800" font-size="${fs}" fill="#130c0e">${t}</text></svg>`;
}

function manaHybridSvg(a, b, px) {
  const bgOf = (x) => (MANA_GLYPHS[x] ? MANA_GLYPHS[x].bg : '#CFC9C2');
  if (b === 'P') {
    return `<svg class="mana-ic" width="${px}" height="${px}" viewBox="0 0 32 32" aria-label="${escapeHtml(a)}/P"><circle cx="16" cy="16" r="15" fill="${bgOf(a)}" stroke="rgba(0,0,0,0.35)" stroke-width="1.2"/><g fill="none" stroke="#130c0e" stroke-width="2.6"><ellipse cx="16" cy="16" rx="7" ry="5.6"/><path d="M16 7v18"/></g></svg>`;
  }
  const glyph = (x, cx) =>
    MANA_GLYPHS[x]
      ? `<g transform="translate(${cx} ${cx}) scale(0.4) translate(-16 -16)"><path fill="#130c0e" d="${MANA_GLYPHS[x].d}"/></g>`
      : `<text x="${cx}" y="${cx + 0.5}" text-anchor="middle" dominant-baseline="central" font-family="Inter, sans-serif" font-weight="800" font-size="12" fill="#130c0e">${escapeHtml(x)}</text>`;
  // The diagonal runs bottom-left to top-right: first colour top-left.
  return (
    `<svg class="mana-ic" width="${px}" height="${px}" viewBox="0 0 32 32" aria-label="${escapeHtml(a)}/${escapeHtml(b)}">` +
    `<path d="M5.4 26.6A15 15 0 0 1 26.6 5.4Z" fill="${bgOf(a)}"/><path d="M26.6 5.4A15 15 0 0 1 5.4 26.6Z" fill="${bgOf(b)}"/>` +
    `<circle cx="16" cy="16" r="15" fill="none" stroke="rgba(0,0,0,0.35)" stroke-width="1.2"/>` +
    glyph(a, 10.6) +
    glyph(b, 21.4) +
    `</svg>`
  );
}

function cardRowHtml(card, idx, loc, qty, indices = [idx]) {
  const hit = state.priceCache && state.priceCache[card.name];
  const pv = hit && typeof hit.v === 'number' ? fmtEur(hit.v) : '';
  return /* HTML */ `<div
    class="vg-card vg-row"
    data-idx="${idx}"
    data-loc="${loc}"
    data-select-cards="${indices.map((i) => `${loc}:${i}`).join(' ')}"
  >
    <button type="button" class="vg-hit" data-himg="${escapeHtml(cardImageMed(card))}">
      <span class="vr-q">${qty || 1}</span
      ><span class="vr-n">${escapeHtml(card.name)}</span
      >${card.proxy ? `<small class="deck-proxy-label" role="img" aria-label="Proxy" title="Proxy">${ICONS.proxy}</small>` : ''}<span class="vr-cost"
        >${costPipsHtml(card)}</span
      ><span class="vr-p">${pv}</span>
    </button>
  </div>`;
}

function cardTileHtml(card, idx, loc, qty, stackActive = false, indices = [idx]) {
  return /* HTML */ `<div
    class="vg-card${stackActive ? ' stack-active' : ''}"
    data-idx="${idx}"
    data-loc="${loc}"
    data-select-cards="${indices.map((i) => `${loc}:${i}`).join(' ')}"
  >
    <img
      class="${wbClass(card)}"
      src="${cardImageMed(card)}"
      alt="${escapeHtml(card.name)}"
    />${qty && qty > 1 ? `<span class="vg-qty">×${qty}</span>` : ''}${cardBadgesHtml(card)}${gcMarkHtml(card)}
  </div>`;
}
