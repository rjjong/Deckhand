// ui / card-helpers

/* Perceived-wait reducer. Queue-psychology research (occupied time, the labor
   illusion, acknowledged waits) says busy waits feel shorter. Every spinner
   grows a short Magic quip beneath it, cycling every 2 seconds — no call sites
   change, re-renders reset the clock, and nothing shows in the first ~0.6s so
   instant loads never flash text. Each spinner starts at a randomised point in
   the list, so the lead quip varies and parallel spinners aren't in lockstep. */
const WAIT_QUIPS = [
  'Shuffling up…',
  'Untapping lands…',
  'Drawing seven…',
  'Mulligan to six…',
  'Keeping seven…',
  'Tapping mana…',
  'Floating mana…',
  'Holding priority…',
  'Respecting the stack…',
  'Missing triggers…',
  'Cracking fetches…',
  'Scrying deeply…',
  'Topdecking answers…',
  'Counting devotion…',
  'Proliferating patience…',
  'Cascading onward…',
  'Storm count rising…',
  'Declaring blockers…',
  'Paying ward costs…',
  'Dodging removal…',
  'Assessing threats…',
  'Politicking gently…',
  'Praying to topdeck…',
  'Sideboarding secretly…',
  'Reading the rulings…',
  'Consulting judges…',
  'Fetching basics…',
  'Exiling doubts…',
  'Flashing in…',
  'Going to combat…',
  'Passing the turn…',
  'Resolving triggers…',
  'Stacking triggers…',
  'Checking legalities…',
  'Counting lands…',
  'Curving out…',
  'Sculpting a hand…',
  'Digging for lands…',
  'Fixing mana…',
  'Ramping hard…',
  'Tutoring patiently…',
  'Milling ourselves…',
  'Flipping coins…',
  'Rolling a d20…',
  'Reading fine print…',
  'Triggering at upkeep…',
  'Swinging with everything…',
  'Bluffing the counterspell…',
];

setInterval(() => {
  document.querySelectorAll('.status').forEach((el) => {
    if (!el.querySelector('.spinner')) return; // static notes stay quiet
    if (!el.dataset.since) el.dataset.since = String(Date.now());
    const age = Date.now() - +el.dataset.since;
    let note = el.querySelector('.status-flavor');
    if (!note) {
      note = document.createElement('div');
      note.className = 'status-flavor';
      el.appendChild(note);
    }
    const off = +el.dataset.since % WAIT_QUIPS.length;
    const line = WAIT_QUIPS[(off + Math.floor(age / 2000)) % WAIT_QUIPS.length];
    if (note.textContent !== line) {
      note.textContent = line;
      note.style.animation = 'none';
      void note.offsetWidth;
      note.style.animation = '';
    }
  });
}, 250);

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  // Multi-line toasts (deck issues) get reading time proportional to length.
  const hold = Math.min(6500, 1700 + Math.max(0, String(msg).length - 40) * 30);
  clearTimeout(toast._h);
  toast._h = setTimeout(() => t.classList.remove('show'), hold);
}

function getDeck(id) {
  const d = state.decksIndex.find((d) => d.id === id) || null;
  if (d) normalizeDeckBoards(d);
  return d;
}

function ensureChangelog(d) {
  if (!d.changelog) d.changelog = [];
  return d.changelog;
}

function logDeckChange(d, entry) {
  entry.ts = Date.now();
  entry.undone = false;
  entry.id = uid();
  ensureChangelog(d).unshift(entry);
  if (d.changelog.length > 300) d.changelog.length = 300;
}

function histLabel(e) {
  // Verbs carry their own colour (added green, removed red, moved gold), and
  // board moves say "moved to" in words instead of an arrow.
  const quantity = e.members?.length > 1 ? `x${e.members.length} ` : '';
  const nm = quantity + escapeHtml(e.name || '');
  const A = '<b class="hv-add">Added</b>',
    R = '<b class="hv-rem">Removed</b>',
    M = '<b class="hv-mov">moved to</b>';
  switch (e.type) {
    case 'add':
      return { ico: '+', html: `${A} ${nm}` };
    case 'addMaybe':
      return { ico: '☆', html: `${A} · Maybe · ${nm}` };
    case 'addSide':
      return { ico: ICONS.sideboard, html: `${A} ${nm} to Sideboard` };
    case 'remove':
      return { ico: '−', html: `${R} ${nm}` };
    case 'removeMaybe':
      return { ico: '−', html: `${R} · Maybe · ${nm}` };
    case 'removeSide':
      return { ico: '−', html: `${R} ${nm} from Sideboard` };
    case 'moveBoard':
      return { ico: '⇢', html: `${nm} ${M} ${deckBoardName(e.to)}` };
    case 'toMaybe':
      return { ico: '⇢', html: `${nm} ${M} Maybeboard` };
    case 'toMain':
      return { ico: '⇠', html: `${nm} ${M} Main Deck` };
    case 'admiral':
      return { ico: anchorSvg(14), html: `${nm} appointed Commander` };
    case 'admiralOff':
      return { ico: anchorSvg(14), html: `${nm} relieved of command` };
    case 'created':
      return { ico: '', html: e.card
        ? `Deck created with ${escapeHtml(e.card.name)}`
        : `Deck created · ${nm} · ${escapeHtml(fmtLabelOf(e.format))}` };
    case 'companion':
      return { ico: '', html: `${nm} set as companion` };
    case 'bulk':
      // Android stores quantity changes as summaries, including older offline edits.
      return { ico: '✎', html: nm.replace(/^(Added|Removed) (\d+ × .+) (?:to |from |· )Maybeboard$/, '$1 · Maybe · $2') };
    default:
      return { ico: '•', html: nm || 'Change' };
  }
}

function histWhen(ts) {
  const when = new Date(ts);
  if (!Number.isFinite(when.getTime())) return '';
  const two = (n) => String(n).padStart(2, '0');
  return `${two(when.getDate())}/${two(when.getMonth() + 1)}/${when.getFullYear()}`;
}

function canUndo(e) {
  return (
    !e.undone &&
    !e.viaUndo &&
    [
      'add',
      'addMaybe',
      'addSide',
      'remove',
      'removeMaybe',
      'removeSide',
      'moveBoard',
      'toMaybe',
      'toMain',
      'admiral',
      'admiralOff',
    ].includes(e.type)
  );
}

function historyCopyKey(card) {
  return JSON.stringify([card.name, cardPriceHistoryKey(card), !!card.proxy]);
}

// A day's history is a view of the original journal. Keep the individual IDs
// for Undo and hide only complete round trips of the same copy within a day.
function historyRoute(entry) {
  switch (entry.type) {
    case 'add': return ['outside', entry.slot || 'main'];
    case 'remove': return [entry.slot || 'main', 'outside'];
    case 'addMaybe': return ['outside', 'maybe'];
    case 'removeMaybe': return ['maybe', 'outside'];
    case 'addSide': return ['outside', 'side'];
    case 'removeSide': return ['side', 'outside'];
    case 'toMaybe': return [entry.from || 'main', 'maybe'];
    case 'toMain': return [entry.from || 'maybe', 'main'];
    case 'moveBoard': return [entry.from, entry.to];
    case 'companion': return [entry.from || 'main', 'companion'];
    case 'admiral': return entry.prev ? null : ['outside', 'admiral'];
    case 'admiralOff': return ['admiral', 'outside'];
    default: return null;
  }
}

function dailyDeckChanges(entries) {
  const hidden = new Set();
  const byId = new Map(entries.map(e => [e.id, e]));
  for (const entry of entries) {
    if (entry.undoOf && byId.has(entry.undoOf)) {
      hidden.add(byId.get(entry.undoOf));
      hidden.add(entry);
    }
  }
  const paths = new Map();
  // Walk oldest first, keeping a separate path per copy. A return to any
  // earlier board cancels just that part of its path, even across three boards.
  for (const entry of entries.slice().reverse()) {
    if (hidden.has(entry)) continue;
    const route = historyRoute(entry);
    if (!route) continue;
    const from = entry.wasCompanion ? 'companion' : route[0];
    let to = route[1];
    const key = historyCopyKey(entry.card || entry);
    if (!paths.has(key)) paths.set(key, []);
    const copies = paths.get(key);
    // Earlier logs stored only the physical board of a companion. Recognize
    // its move to main followed by reappointment, even across an app update.
    if (to === 'companion' && from === 'main') {
      const prior = copies.findLast(p => p.at(-1).to === 'main')?.at(-1);
      if (prior && prior.entry.wasCompanion == null && ['maybe', 'side'].includes(prior.from))
        to = prior.from;
    }
    let path = copies.findLast(p => p.at(-1).to === from && p.some(step => step.from === to))
      || copies.findLast(p => p.at(-1).to === from);
    if (!path) {
      path = [];
      copies.push(path);
    }
    const back = path.findIndex(step => step.from === to);
    if (back === -1) path.push({ from, to, entry });
    else {
      for (const step of path.splice(back)) hidden.add(step.entry);
      hidden.add(entry);
      if (!path.length) copies.splice(copies.indexOf(path), 1);
    }
  }
  return entries.filter(entry => !hidden.has(entry));
}

// Combine only surviving transfers. Keep source records intact for Undo
// and reasons, including when a group spans several minutes.
function groupHistoryChanges(entries) {
  const rows = [];
  const groups = new Map();
  for (const entry of entries) {
    const route = historyRoute(entry);
    if (!route || route.some(isCommandSlot) || entry.type === 'companion') {
      rows.push(entry);
      continue;
    }
    const key = JSON.stringify([
      entry.type, route, historyCopyKey(entry.card || entry), !!entry.wasCompanion,
      entry.reason || '', !!entry.undone, !!entry.viaUndo,
    ]);
    if (!groups.has(key)) {
      const row = { ...entry, members: [] };
      groups.set(key, row);
      rows.push(row);
    }
    groups.get(key).members.push(entry);
  }
  return rows;
}

// Preserve the starting commander or title even after renames, format changes
// and commander swaps, independently of the rolling change log.
function deckCreationSnapshot(deck, commander = deck.admiral) {
  const card = commander && {
    name: commander.name,
    image_uris: { normal: cardImageMedRaw(commander) },
  };
  return { name: deck.name, format: deckFormat(deck), card: card || null };
}

function deckCreationTime(deck) {
  const value = Number(deck.createdAt);
  return Number.isFinite(value) ? value : Date.parse(deck.createdAt);
}

function originalDeckCreation(deck, entries) {
  if (deck.creation) return deck.creation;
  // Older versions logged the initial appointment during creation. A later
  // assignment (or today's commander) isn't evidence of the original leader.
  const created = deckCreationTime(deck);
  const first = entries.at(-1);
  const initial = first && first.ts >= created && first.ts - created < 1000 &&
    ((first.type === 'add' && first.slot === 'admiral') ||
      (first.type === 'admiral' && !first.prev));
  return deckCreationSnapshot(deck, initial ? first.card || null : null);
}

function deckHistoryDays(deck) {
  const entries = ensureChangelog(deck).filter(Boolean);
  const created = deckCreationTime(deck);
  if (created > 0) {
    const creation = originalDeckCreation(deck, entries);
    entries.push({ ...creation, type: 'created', ts: created });
  }
  const days = new Map();
  for (const entry of entries.sort((a, b) => b.ts - a.ts)) {
    const date = histWhen(entry.ts) || 'Unknown date';
    if (!days.has(date)) days.set(date, []);
    days.get(date).push(entry);
  }
  return Array.from(days, ([date, actions]) => ({ date, changes: groupHistoryChanges(dailyDeckChanges(actions)) }))
    .filter(day => day.changes.length);
}

function historyCopyIndex(board, entry) {
  if (!entry.card) return board.findIndex(card => card.name === entry.name);
  const exact = board.indexOf(entry.card);
  if (exact >= 0) return exact;
  const key = historyCopyKey(entry.card);
  return board.findIndex(card => card.name === entry.name && historyCopyKey(card) === key);
}

// Reverse the recorded transfer, validating the destination before removing
// anything. A saved history entry may refer to a copy no longer at that location.
function undoBoardTransfer(deck, entry) {
  const [destination, source] = historyRoute(entry);
  if (!destination || !source || source === destination) return 'Unknown deck location.';
  const from = deckBoard(deck, source);
  const to = deckBoard(deck, destination);
  if (!from && !isCommandSlot(source) && source !== 'outside') return 'Unknown deck location.';
  const index = from ? historyCopyIndex(from, entry) : -1;
  const card = from ? from[index] : isCommandSlot(source) ? deck[source] : entry.card;
  if (!card || card.name !== entry.name)
    return `${entry.name} is no longer available to undo this change.`;
  if (to) {
    const error = deckBoardEntryError(deck, card, destination, source);
    if (error) return error;
  } else if (isCommandSlot(destination)) {
    if (deck[destination]) return 'The command zone has changed since.';
    if (destination === 'partner' && (!deck.admiral || !canPair(deck.admiral, card)))
      return 'This card no longer pairs with your Commander.';
  } else if (destination !== 'outside') return 'Unknown deck location.';

  if (deckCompanion(deck) === card) delete deck.companion;
  if (from) from.splice(index, 1);
  else if (isCommandSlot(source)) deck[source] = null;
  if (to) to.push(card);
  else if (isCommandSlot(destination)) deck[destination] = card;
  if (isCommandSlot(source) || isCommandSlot(destination)) {
    reconcilePartner(deck);
    state.inspireCache = {};
  }
  return '';
}

function historyRowIds(button) {
  const members = button.closest('tr').dataset.members;
  return members ? JSON.parse(members) : [button.dataset.undo || button.dataset.historyReason];
}

function historyRowEntries(deck, ids) {
  const byId = new Map(ensureChangelog(deck).filter(Boolean).map(e => [String(e.id), e]));
  const entries = ids.map(key => byId.get(String(key)));
  return entries.every(Boolean) ? entries : [];
}

function undoDeckChange(d, ids) {
  const entries = historyRowEntries(d, Array.isArray(ids) ? ids : [ids]);
  if (!entries.length || !entries.every(canUndo)) return false;
  const [e] = entries;
  let ok = false,
    msg = '';
  switch (e.type) {
    default: {
      // Apply grouped Undo atomically. A missing copy or a deck limit
      // must leave all boards and journal entries as they were.
      const draft = entries.length === 1 ? d : {
        ...d, cards: d.cards.slice(), maybeboard: deckBoard(d, 'maybe').slice(),
        sideboard: deckBoard(d, 'side').slice(),
      };
      for (const entry of entries) {
        msg = undoBoardTransfer(draft, entry);
        if (msg) break;
      }
      if (msg) break;
      if (draft !== d) {
        d.cards = draft.cards;
        d.maybeboard = draft.maybeboard;
        d.sideboard = draft.sideboard;
        if (!draft.companion) delete d.companion;
      }
      ok = true;
      msg = `Undid change to ${e.name}.`;
      break;
    }
    case 'admiral': {
      if (!d.admiral || d.admiral.name !== e.name) {
        msg = 'The Commander has changed since.';
        break;
      }
      const demoted = d.admiral;
      d.admiral = e.prev || null;
      reconcilePartner(d);

      if (e.prevKept && e.prev) {
        const i = d.cards.findIndex((x) => x.name === e.prev.name);
        if (i >= 0) d.cards.splice(i, 1);
      }
      // And the demoted card returns to the main deck rather than vanishing.
      if (!d.cards.some((x) => x.name === demoted.name) || allowsDuplicates(demoted))
        d.cards.push(demoted);
      ok = true;
      msg = e.prev
        ? `${e.prev.name} reinstated as Commander (undo).`
        : 'Commander position vacated (undo).';
      break;
    }
    case 'admiralOff': {
      if (d.admiral) {
        msg = `${d.admiral.name} now holds command.`;
        break;
      }
      if (!e.card) {
        msg = 'Nothing stored to restore.';
        break;
      }
      d.admiral = e.card;
      ok = true;
      msg = `${e.name} reinstated as Commander (undo).`;
      break;
    }
  }
  if (ok) {
    for (const entry of entries) recordDeckUndo(d, entry);
    scheduleSave(d);
  }
  toast(msg);
  return ok;
}

function recordDeckUndo(d, e) {
  e.undone = true;
  // Keep an inverse in the journal so undoing a previous day's action
  // appears on the day the deck actually changed.
  const mirror = {
    add: () => ({ type: 'remove', name: e.name, card: e.card }),
    addMaybe: () => ({ type: 'removeMaybe', name: e.name, card: e.card }),
    addSide: () => ({ type: 'removeSide', name: e.name, card: e.card }),
    remove: () => ({ type: 'add', name: e.name, card: e.card }),
    removeMaybe: () => ({ type: 'addMaybe', name: e.name, card: e.card }),
    removeSide: () => ({ type: 'addSide', name: e.name, card: e.card }),
    moveBoard: () => ({ type: 'moveBoard', name: e.name, card: e.card, from: e.to, to: e.from }),
    toMaybe: () => ({ type: 'toMain', name: e.name, card: e.card }),
    toMain: () => ({ type: 'toMaybe', name: e.name, card: e.card }),
    admiral: () =>
      e.prev
        ? { type: 'admiral', name: e.prev.name, card: e.prev }
        : { type: 'admiralOff', name: e.name, card: e.card },
    admiralOff: () => ({ type: 'admiral', name: e.name, card: e.card }),
  }[e.type];
  if (mirror) {
    const m = mirror();
    if (e.slot) m.slot = e.slot;
    m.viaUndo = true;
    m.undoOf = e.id;
    logDeckChange(d, m);
  }
}

function histImageHtml(e) {
  const img = e.card ? cardImageMedRaw(e.card) || cardImageLarge(e.card) || cardImage(e.card) : '';
  const imageAttr = img ? escapeHtml(img).replace(/"/g, '&quot;') : '';
  const small = e.card?.image_uris?.small || e.card?.card_faces?.[0]?.image_uris?.small;
  const thumbnailAttr = small ? escapeHtml(small).replace(/"/g, '&quot;') : imageAttr;
  const thumbnail = img
    ? `<button type="button" class="hist-thumbnail" data-history-card="${escapeHtml(JSON.stringify(e.card)).replaceAll('"','&quot;')}" data-himg="${imageAttr}" aria-label="Preview ${escapeHtml(e.card.name || e.name).replace(/"/g, '&quot;')}"><img src="${thumbnailAttr}" alt="" width="42" height="59" loading="lazy" decoding="async"></button>`
    : '';
  return { img, imageAttr, thumbnail };
}

function historyClock(ts) {
  const when = new Date(ts);
  return Number.isFinite(when.getTime()) ? when.toTimeString().slice(0, 5) : '';
}

function histRowHtml(e, readOnly = false) {
  const { thumbnail } = histImageHtml(e);
  const l = histLabel(e);
  const classes = `hist-row ${e.undone ? 'undone' : ''}`;
  const status = e.undone ? 'Undone' : e.viaUndo ? 'Via Undo' : '';
  const latest = historyClock(e.ts);
  const earliest = historyClock(e.members?.at(-1)?.ts ?? e.ts);
  const time = earliest === latest ? latest : `${earliest}–${latest}`;
  const members = e.members?.length > 1
    ? ` data-members="${escapeHtml(JSON.stringify(e.members.map(item => item.id))).replaceAll('"', '&quot;')}"`
    : '';
  const key = e.type === 'created' ? 'created' : e.id;
  const label = key && !readOnly
    ? `<button type="button" class="ht-n card-link" title="Edit reason for change"
         data-history-reason="${escapeHtml(String(key)).replaceAll('"', '&quot;')}">${l.html}</button>`
    : `<span class="ht-n">${l.html}</span>`;
  const description = `<span class="hist-txt">
    ${label}
    <span class="ht-s">${[time, status].filter(Boolean).join(' · ')}</span>
    <span class="hist-reason">${escapeHtml(e.reason || '')}</span>
  </span>`;
  const undo = !readOnly && canUndo(e) && e.id
    ? `<button type="button" class="undo-btn" data-undo="${escapeHtml(String(e.id)).replaceAll('"', '&quot;')}">${trS('Undo')}</button>`
    : '';
  return `<tr class="${classes}"${members}><td>${thumbnail}</td><td>${description}</td><td>${undo}</td></tr>`;
}

function deckHistoryPanelHtml(deck, shared) {
  const days = deckHistoryDays(deck);
  const full = deckHistoryHtml(days, shared);
  const entries = days.flatMap(day => day.changes).slice(0, 4);
  if (!entries.length) return `<section class="panel-card stats-table stats-history" aria-label="Deck history">
    <div class="panel-h">${shared ? 'Recent changes' : 'Deck history'}</div>
    <div class="stats-scroll">${shared && !deck.changelog?.length ? '<div class="empty-note">No changes included in this shared deck.</div>' : full}</div>
  </section>`;
  const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  let previous;
  const recent = entries.map(entry => {
    const day = histWhen(entry.ts) ? date.format(new Date(entry.ts)) : 'Unknown date';
    const heading = day === previous ? '' : `<div class="recent-date">${day}</div>`;
    previous = day;
    const { thumbnail } = histImageHtml(entry);
    return `${heading}<div class="recent-change${entry.undone ? ' undone' : ''}">
      ${thumbnail}<span>${histLabel(entry).html}${entry.undone ? ' · Undone' : ''}</span>
      <time>${historyClock(entry.ts)}</time></div>`;
  }).join('');
  return `<section class="panel-card stats-table stats-history" aria-label="Deck history">
    <div class="panel-h">${shared ? 'Recent changes' : 'Deck history'}
      <button class="history-toggle" type="button" aria-expanded="false">Full history</button>
    </div>
    <div class="stats-scroll"><div class="history-preview">${recent}</div><div class="history-days">${full}</div></div>
  </section>`;
}

function deckHistoryHtml(days, readOnly = false) {
  if (!days.length) return '<div class="empty-note">No changes logged yet</div>';
  return days.map(({ date, changes }) => `<details class="hist-day" data-day="${date}">
    <summary><span>${date}</span><small>${changes.length} ${changes.length === 1 ? 'change' : 'changes'}</small>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </summary>
    <table aria-label="Deck changes on ${date}"><tbody>${changes.map(entry => histRowHtml(entry, readOnly)).join('')}</tbody></table>
  </details>`).join('');
}

function editHistoryReason(deck, button) {
  const key = button.dataset.historyReason;
  const entries = ensureChangelog(deck);
  const creation = key === 'created';
  const changes = creation
    ? [originalDeckCreation(deck, entries)]
    : historyRowEntries(deck, historyRowIds(button));
  const [entry] = changes;
  if (!entry) return;
  openInAppPrompt('Reason for change', 'Why did you make this change?', entry.reason || '', value => {
    if (value === null) return;
    const reason = value.trim();
    if (reason === (entry.reason || '')) return;
    if (creation) deck.creation = entry;
    for (const change of changes) {
      if (reason) change.reason = reason;
      else delete change.reason;
    }
    button.parentElement.querySelector('.hist-reason').textContent = entry.reason || '';
    scheduleSave(deck);
  }, { maxLength: 500, confirmLabel: 'Save', saveOnDismiss: true });
}

function wireHistImages(root, readOnly = false) {
  (root || document).querySelectorAll(':is(.hist-row, .recent-change) [data-himg]').forEach((n) => {
    if (n.dataset.w) return;
    n.dataset.w = '1';
    n.addEventListener('click', () => openCardInfo(JSON.parse(n.dataset.historyCard), { _ppApplied: true, readOnly }));
  });
}

function ensureMaybeboard(d) {
  return deckBoard(d, 'maybe');
}
