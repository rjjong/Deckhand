// Events share Android's API. A seat is identified by the current account or
// a random browser credential, never by the public invitation code.
const limited = {
  code: '',
  event: null,
  events: [],
  ready: false,
  busy: false,
  offset: Date.now() - performance.now(),
  online: true,
  loaded: false,
  timer: null,
  badgeTimer: null,
  tick: null,
  request: null,
  generation: 0,
  table: null,
  packs: new Map(),
  lastWarning: null,
};
const leText = (value) => escapeHtml(String(value ?? '')).replaceAll('"', '&quot;');
const leDone = (e) => ['done', 'cancelled'].includes(e.phase);
const leReturns = (e) =>
  leDone(e) &&
  e.players.some((p) => p.ghost && !p.returned && (p.archive?.length || p.photos?.length));
const leHost = (e) => !!e.me && e.host === e.me;
const leActive = (e) => !leDone(e) && e.phase !== 'lobby' && (leHost(e) || e.status === 'in');
const leRoster = (e) => e.players.filter((p) => p.status === 'in' && !p.dropped);
const leMe = (e) => e.players.find((p) => p.id === e.me);
const leName = (e, id) => leText(e.players.find((p) => p.id === id)?.name || 'Bye');
const leAtTable = (t, id) => (t.pod ? t.pod.includes(id) : t.a === id || t.b === id);
const leMatch = (e) => e.matches.at(-1)?.find((t) => leAtTable(t, e.me));
const lePods = (format) => ['commander', 'paupercommander', 'predh'].includes(format);
const leKind = (e) =>
  e.kind === 'constructed'
    ? `${e.mode === 'professional' ? 'Professional' : 'Casual'} · ${fmtLabelOf(e.format)}`
    : e.kind === 'draft'
      ? 'Booster Draft'
      : 'Sealed';
const leIcon = (s) => `<span class="le-icon" aria-hidden="true">${s}</span>`;
const leDate = (time) =>
  new Date(time).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const lePhase = (e) =>
  ({
    lobby:
      e.status === 'requested'
        ? 'Waiting for approval'
        : e.mode === 'casual'
          ? 'Scheduled'
          : 'Lobby',
    casual: 'Playing',
    seating: 'Seating',
    opening: e.kind === 'draft' ? `Open pack ${e.pack} of ${e.packs}` : 'Open your boosters',
    pick: `Pack ${e.pack} of ${e.packs}` + (e.pickTimer ? ' · Pick ' + e.pick : ''),
    review: 'Review pack ' + e.pack,
    build: 'Deck construction',
    round: `Round ${e.matches.length} of ${e.totalRounds}`,
    done: e.mode === 'casual' ? 'Finished' : 'Final standings',
    cancelled: 'Cancelled',
  })[e.phase];
const leButton = (action, label, style = '', disabled = false) =>
  `<button type="button" class="le-btn ${style}" data-le="${leText(action)}" ${disabled ? 'disabled' : ''}>${label}</button>`;
const leRow = (title, details = '', actions = '') =>
  `<div class="le-row"><div><strong>${title}</strong>${details ? `<small>${details}</small>` : ''}</div>${actions}</div>`;
const leSection = (title, content, expanded = true, key = title) =>
  `<details class="le-box" data-fold="${leText(key)}" ${expanded ? 'open' : ''}><summary>${title}</summary><div class="le-stack">${content}</div></details>`;
const leToggle = (key, title, on) =>
  `<label class="le-toggle"><span>${title}</span><input type="checkbox" name="${key}" role="switch" ${on ? 'checked' : ''}></label>`;
const leUuid = (id) =>
  typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
function limitedCode(input) {
  return (
    /^(?:https:\/\/mtgdeckhand\.com\/g\/draft-)?([A-HJ-NP-Z2-9]{8})$/i
      .exec(input?.trim() || '')?.[1]
      .toUpperCase() || ''
  );
}
function limitedGuestKey(create = false) {
  const name = 'deckhand-events-guest';
  // Reopen a seat created by the original lightweight guest page.
  const legacy = limited.code && localStorage.getItem('draft-guest-' + limited.code);
  const saved = localStorage.getItem(name);
  if (legacy && !saved) localStorage.setItem(name, legacy);
  let key = legacy || saved;
  if (!key && create) {
    key = crypto.randomUUID().replaceAll('-', '');
    localStorage.setItem(name, key);
  }
  return key;
}
// Keep the name out of request cookies. A reset cookie lets clearing cookies
// alone forget the prefill, even if the browser preserved local storage.
function limitedGuestName(name) {
  const key = 'deckhand-events-name';
  try {
    if (name) {
      localStorage.setItem(key, name);
      document.cookie =
        key +
        '=1; Path=/; Max-Age=34560000; SameSite=Lax' +
        (location.protocol === 'https:' ? '; Secure' : '');
    }
    if (document.cookie.split('; ').includes(key + '=1')) return localStorage.getItem(key) || '';
    localStorage.removeItem(key);
  } catch {
    /* Joining still works if remembering the name is disabled. */
  }
  return '';
}
async function limitedRequest(op, fields = {}, signal) {
  const guest = !groupAccount();
  const start = performance.now();
  const res = await fetch(guest ? '/api/events/guest' : '/api/events', {
    method: 'POST',
    cache: 'no-store',
    credentials: guest ? 'omit' : 'same-origin',
    headers: {
      'content-type': 'application/json',
      ...(guest
        ? { 'x-draft-guest': limitedGuestKey(true) }
        : { 'x-csrf-token': accountSession.csrf }),
    },
    body: JSON.stringify({ op, ...fields }),
    signal,
  });
  const result = await res.json();
  if (!res.ok)
    throw Object.assign(new Error(result.error || 'Event unavailable.'), { status: res.status });
  if (guest && op === 'join') limitedGuestName(fields.username);
  const end = performance.now();
  if (Number.isFinite(result.now) && (!limited.online || end - start < 2000))
    limited.offset = result.now - (start + end) / 2;
  limited.online = true;
  return result;
}
function limitedError(err) {
  return err.status
    ? err.message
    : 'Connection interrupted. Check the latest event before retrying.';
}
function limitedMenuCounts(events, now) {
  let active = 0, invited = 0, scheduled = 0, next = Infinity;
  for (const e of events) {
    if (leActive(e)) active++;
    else if (e.phase === 'lobby' && e.status === 'invited') invited++;
    // Unscheduled lobbies have their creation time as startAt.
    else if (e.phase === 'lobby' && (leHost(e) || e.status === 'in') && e.startAt > now) {
      scheduled++;
      next = Math.min(next, e.startAt);
    }
  }
  const label = (n, kind) => n ? `${n} ${kind}${n === 1 ? '' : 's'}` : '';
  return {
    count: active + invited, scheduled, next,
    countLabel: [label(active, 'active event'), label(invited, 'invitation')].filter(Boolean).join(', '),
    scheduledLabel: label(scheduled, 'scheduled event'),
  };
}
function limitedIcon() {
  return `<span class="pg-rail-icon le-menu-icon">${ICONS.draft}<span class="pg-badge" data-event-count role="img"></span></span>
    <span class="le-scheduled" data-scheduled-count role="img" hidden>${ICONS.bell}<b></b></span>`;
}
function limitedBadges(root = document) {
  const now = limited.offset + performance.now();
  const owner = groupAccount() ? ACCOUNT_OWNER : 'guest';
  const events = limited.owner === owner ? limited.events : [];
  const { count, scheduled, next, countLabel, scheduledLabel } = limitedMenuCounts(events, now);
  if (root === document) {
    clearTimeout(limited.badgeTimer);
    if (!document.hidden && Number.isFinite(next))
      limited.badgeTimer = setTimeout(limitedBadges, Math.min(2147483647, Math.ceil(next - now)));
    limitedStrip(events);
  }
  root.querySelectorAll('[data-event-count]').forEach((n) => {
    n.textContent = count || '';
    n.setAttribute('aria-label', countLabel);
  });
  root.querySelectorAll('[data-scheduled-count]').forEach((badge) => {
    badge.hidden = !scheduled;
    badge.querySelector('b').textContent = scheduled || '';
    badge.setAttribute('aria-label', scheduledLabel);
    badge.title = scheduledLabel;
    const button = badge.closest('button');
    if (button?.dataset.railPage === 'limited' || button?.id === 'limitedRow') {
      button.title = ['Events', scheduledLabel, countLabel].filter(Boolean).join(', ');
      button.setAttribute('aria-label', (button.dataset.railPage ? 'Open ' : '') + button.title);
    }
  });
}
function limitedStrip(events) {
  const current = state.screen !== 'limited' && events.find(leActive);
  const old = document.getElementById('leActive');
  if (!current) {
    old?.remove();
    return;
  }
  if (old?.dataset.version === current.id + ':' + current.rev) return;
  old?.remove();
  const app = document.querySelector('#root > .app');
  if (!app) return;
  const strip = document.createElement('button');
  strip.type = 'button';
  strip.id = 'leActive';
  strip.dataset.version = current.id + ':' + current.rev;
  strip.innerHTML =
    leIcon(ICONS.draft) +
    `<span>${leText(current.name)} · ${lePhase(current)}</span>` +
    (current.ends || current.remaining ? leClock(current, leMatch(current)?.extra) : '›');
  strip.onclick = () => limitedOpen(current.id);
  const rail = app.querySelector('[data-rail-page=limited]');
  if (rail && cardPanelEnabled()) rail.after(strip);
  else app.append(strip);
}
function limitedStart() {
  limited.ready = true;
  limitedSchedule(0);
  if (state.screen === 'limited' && limitedLink === 'join') limitedJoin();
}
function limitedSchedule(delay) {
  clearTimeout(limited.timer);
  if (!limited.ready || document.hidden || limited.busy) return;
  limited.timer = setTimeout(limitedPoll, delay);
}
function limitedForget() {
  limited.generation++;
  limited.request?.abort();
  limited.event = null;
  limited.error = '';
}
function limitedClearLink() {
  const url = new URL(location.href);
  if (!url.searchParams.has('event')) return;
  url.searchParams.delete('event');
  history.replaceState(history.state, '', url);
}
function leaveLimitedPage() {
  if (!limited.mounted) return;
  limited.mounted = false;
  limitedClearLink();
  limitedForget();
  limited.code = '';
  limitedSchedule(0);
  if (!state.lifeOpen) releaseWakeLock();
}
function limitedBack() {
  if (!limited.code) return false;
  limitedOpen('', true);
  return true;
}
function limitedOpen(code, back = false) {
  limitedClearLink();
  limitedForget();
  limited.code = code;
  if (code) {
    const url = new URL(location.href);
    url.searchParams.set('event', code);
    history.replaceState(history.state, '', url);
  }
  limited.event = limited.events.find((e) => e.id === code && !leDone(e)) || null;
  if (state.screen !== 'limited') switchPage('limited');
  else {
    limitedPaint(true);
    if (!back) pushHistory('limited');
    limitedSchedule(0);
  }
}
function limitedRemember(e) {
  limited.event = e;
  const list = limited.events.filter((item) => item.id !== e.id);
  if (!['visitor', 'declined'].includes(e.status)) list.unshift(e);
  limited.events = list;
  limitedBadges();
}
function limitedSetError(message) {
  const el = document.getElementById('leError');
  if (el) el.textContent = message;
}
async function limitedPoll() {
  if (limited.busy || document.hidden || !limited.ready) return;
  const code = limited.code;
  const active = state.screen === 'limited';
  limited.request?.abort();
  const controller = (limited.request = new AbortController());
  const owner = groupAccount() ? ACCOUNT_OWNER : 'guest';
  if (limited.owner !== owner) {
    limited.owner = owner;
    limited.event = null;
    limited.events = [];
    limited.loaded = false;
    limited.packs.clear();
    limited.resume = null;
    limitedBadges();
  }
  try {
    if (!groupAccount() && !code && !limitedGuestKey()) {
      if (!limited.loaded) {
        limited.loaded = true;
        limitedPaint();
      }
      return;
    }
    const result = await limitedRequest(
      code ? 'get' : 'list',
      code ? { id: code } : {},
      AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    );
    if (controller.signal.aborted || owner !== (groupAccount() ? ACCOUNT_OWNER : 'guest')) return;
    const before = limited.event;
    const signature = (list) => list.map((e) => e.id + ':' + e.rev).join();
    const changed =
      !limited.loaded ||
      !!limited.error ||
      (code
        ? !before || before.rev !== result.event.rev || before.me !== result.event.me
        : signature(limited.events) !== signature(result.events));
    limited.error = '';
    limited.loaded = true;
    if (code) limitedRemember(result.event);
    else {
      limited.events = result.events;
      limitedBadges();
    }
    if (changed)
      limitedPaint(
        before?.phase !== limited.event?.phase ||
          before?.matches.length !== limited.event?.matches.length,
      );
    else limitedSetError('');
    limitedTick();
  } catch (err) {
    if (controller.signal.aborted) return;
    if ([400, 403, 404].includes(err.status)) {
      limited.event = null;
      limited.events = limited.events.filter((row) => row.id !== code);
      limitedBadges();
      limited.error = 'Event unavailable. Check your invitation code.';
      limitedPaint();
    } else {
      limited.online = false;
      limitedSetError('Reconnecting… Timers may be out of date.');
    }
  } finally {
    if (!controller.signal.aborted) {
      const e = limited.event || limited.events.find(leActive);
      const wait = !limited.online
        ? 5500
        : limited.error
          ? 45000
          : e && (leDone(e) || e.status === 'visitor')
            ? 14000
            : e?.phase === 'pick' && e.pickTimer
              ? 950
              : e
                ? 2200
                : active
                  ? 6500
                  : 45000;
      const end = e?.ends && ['pick', 'review'].includes(e.phase) ? limitedLeft(e) : null;
      limitedSchedule(end == null ? wait : Math.max(450, Math.min(wait, end + 50)));
    }
  }
}
async function limitedAction(op, fields = {}, box = null) {
  if (limited.busy) return false;
  const generation = limited.generation;
  const before = limited.event;
  const error = box?.querySelector('[data-error]');
  if (error) error.textContent = '';
  limited.busy = true;
  clearTimeout(limited.timer);
  limited.request?.abort();
  const shell = box || document.getElementById('limitedBody');
  shell?.setAttribute('aria-busy', 'true');
  try {
    const {
      event: e,
      events,
      cleared,
    } = await limitedRequest(
      op,
      { id: limited.code, rev: before?.rev || 0, ...fields },
      AbortSignal.timeout(22000),
    );
    if (generation !== limited.generation) return false;
    limited.error = '';
    if (op === 'clear-history') {
      limited.events = events;
      limitedBadges();
      if (before && leDone(before) && !events.some((row) => row.id === before.id)) limitedBack();
      else limitedPaint();
      toast(cleared ? 'Event history cleared.' : 'No events to clear.');
    } else if (op === 'decline') {
      limited.events = limited.events.filter((row) => row.id !== limited.code);
      limitedBadges();
      limitedBack();
    } else {
      limited.code = e.id;
      limitedRemember(e);
      if (op === 'create') limited.created = e.id;
      limitedPaint(before?.phase !== e.phase || before?.matches.length !== e.matches.length);
    }
    return true;
  } catch (err) {
    if (generation !== limited.generation) return false;
    const msg = limitedError(err);
    if (error?.isConnected) error.textContent = msg;
    else {
      if (op === 'ghost') limitedPaint();
      toast(msg);
    }
    return false;
  } finally {
    shell?.removeAttribute('aria-busy');
    limited.busy = false;
    limitedSchedule(250);
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTimeout(limited.timer);
    clearTimeout(limited.badgeTimer);
    clearInterval(limited.tick);
    limited.tick = null;
  } else {
    limitedBadges();
    limitedTick();
    limitedSchedule(0);
  }
});
window.addEventListener('online', () => limitedSchedule(0));

function limitedCloseDialog(box) {
  if (
    box.isConnected &&
    !box.closest('.dialog-leaving') &&
    state.overlayStack.at(-1)?.id === 'limited-dialog'
  )
    closeTopOverlay();
}
function limitedDialog(title, html, close) {
  document.querySelector('.le-scrim.dialog-leaving')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'deckpick-scrim le-scrim';
  overlay.innerHTML = `<section class="le-dialog le-stack" role="dialog" aria-modal="true" aria-label="${leText(title)}">
    <header><h2>${leText(title)}</h2><button type="button" aria-label="Close" class="le-icon-btn">${ICONS.close}</button></header>
    <div data-error role="alert"></div>${html}</section>`;
  const box = overlay.firstElementChild;
  const trigger = document.activeElement;
  document.body.append(overlay);
  pushOverlay('limited-dialog', () => {
    close?.();
    if (limited.created && limited.code === limited.created && state.screen === 'limited') {
      const url = new URL(location.href);
      url.searchParams.set('event', limited.created);
      history.replaceState(history.state, '', url);
      limited.created = null;
    }
    trigger?.focus({ preventScroll: true });
    fadeDialog(overlay);
  });
  overlay.onclick = (e) => {
    if (e.target === overlay) closeTopOverlay();
  };
  box.querySelector('header button').onclick = closeTopOverlay;
  wireAppDialogKeys(overlay, closeTopOverlay);
  box.querySelector('header button').focus({ preventScroll: true });
  return box;
}
function limitedJoin() {
  const box = limitedDialog(
    'Join event',
    `<form class="le-stack">
    <label>Event code or link<input name="code" placeholder="8-character code" maxlength="100" autocapitalize="characters" spellcheck="false" required></label>
    <button class="le-btn primary" disabled>Open event</button></form>`,
  );
  const input = box.querySelector('input');
  input.oninput = () => {
    box.querySelector('form button').disabled = !limitedCode(input.value);
  };
  box.querySelector('form').onsubmit = (evt) => {
    evt.preventDefault();
    const code = limitedCode(input.value);
    if (!code) return;
    closeOverlayThen(() => limitedOpen(code));
  };
  input.focus();
}

function limitedDashboard() {
  const create = (kind, title, hint) => `<button class="le-create ${kind}" data-le="${kind}">
    <span class="le-illustration" aria-hidden="true"><i></i><i></i><i></i></span>
    <strong>${title}</strong><small>${hint}</small></button>`;
  const category = (label, filter, sort, open = true) => {
    const rows = limited.events.filter(filter);
    if (!rows.length) return '';
    if (sort) rows.sort((a, b) => a.startAt - b.startAt);
    return leSection(
      label + ' · ' + rows.length,
      rows
        .map(
          (e) => `<button class="le-event" data-le="open:${e.id}">
      ${leArtwork(e)}<span><strong>${leText(e.name)}</strong><small>${leKind(e)} · ${lePhase(e)}</small><small>${leDate(e.startAt)} · ${leText(e.organizer)}</small></span>
      ${leActive(e) && (e.ends || e.remaining) ? leClock(e, leMatch(e)?.extra) : '›'}</button>`,
        )
        .join(''),
      open,
      label,
    );
  };
  return `<div class="le-wrap le-stack le-dashboard">
    <div class="le-choices">${create('constructed', 'Constructed', 'Bring a deck for casual or professional play')}${create('draft', 'Booster Draft', 'Pick a card and pass the pack')}${create('sealed', 'Sealed', 'Build from your own boosters')}</div>
    ${leButton('join', '+ &nbsp; Join event', 'wide')}
    ${groupAccount() ? '' : '<p>Join an event with your name. Sign in to host.</p>'}
    ${!limited.loaded ? '<p role="status">Loading events…</p>' : ''}
    ${category('Invitations', (e) => e.status === 'invited')}
    ${category('Active events', leActive)}
    ${category('Upcoming events', (e) => e.phase === 'lobby' && e.status !== 'invited', true)}
    ${category('Cards to return', leReturns)}
    ${category('Event history', (e) => leDone(e) && !leReturns(e), false, false)}
  </div>`;
}
function limitedPageHtml() {
  return '<main class="limited-main"><div id="leError" role="status"></div><div id="limitedBody"></div></main>';
}
function limitedPaint(scroll = false) {
  const page = document.getElementById('limitedBody');
  if (!page || state.screen !== 'limited') return;
  const e = limited.event;
  const header = document.getElementById('brandTitle');
  header.innerHTML = `<span id="brandTitleInner">${leText(e?.name || 'Events')}</span>${e ? `<span class="search-deck-subtitle">${leKind(e)}</span>` : ''}`;
  const back = document.querySelector('#limitedBack');
  if (limited.code && !back) {
    header.insertAdjacentHTML(
      'beforebegin',
      '<button class="header-filter" id="limitedBack" aria-label="Back to Events">' +
        ICONS.back +
        '</button>',
    );
    document.getElementById('limitedBack').onclick = limitedBack;
  } else if (!limited.code) back?.remove();
  const folds = new Map(
    [...page.querySelectorAll('details[data-fold]')].map((f) => [f.dataset.fold, f.open]),
  );
  const input = page.querySelector('input[name=username]');
  const focused = input && document.activeElement === input;
  const ghost = page.querySelector('[name=acceptGhost]')?.checked;
  const y = page.parentElement.scrollTop;
  limitedSetError(
    limited.error || (!limited.online ? 'Reconnecting… Timers may be out of date.' : ''),
  );
  page.innerHTML = e
    ? limitedRoom(e)
    : limited.code
      ? `<div class="le-wrap le-stack">${limited.error ? leButton('retry', 'Retry') : 'Opening event…'}</div>`
      : limitedDashboard();
  const name = page.querySelector('input[name=username]');
  if (name) {
    name.value = input?.value ?? limitedGuestName();
    name.form.querySelector('button').disabled = !name.value.trim();
    if (focused) {
      name.focus({ preventScroll: true });
      name.setSelectionRange(input.selectionStart, input.selectionEnd);
    }
  }
  if (ghost && page.querySelector('[name=acceptGhost]'))
    page.querySelector('[name=acceptGhost]').checked = true;
  if (!scroll)
    page.querySelectorAll('details[data-fold]').forEach((f) => {
      if (folds.has(f.dataset.fold)) f.open = folds.get(f.dataset.fold);
    });
  page.parentElement.scrollTop = scroll ? 0 : y;
  if (e && leActive(e) && e.mode !== 'casual' && !document.hidden) acquireWakeLock();
  else if (!state.lifeOpen) releaseWakeLock();
  limitedTick();
}
function wireLimitedPage() {
  limited.mounted = true;
  document.getElementById('limitedPrefs').onclick = limitedPreferences;
  const page = document.getElementById('limitedBody');
  page.onclick = (ev) => {
    const action = ev.target.closest('[data-le]')?.dataset.le;
    if (!action || limited.busy) return;
    const [op, ...params] = action.split(':');
    if (op === 'open') return limitedOpen(params[0]);
    if (op === 'retry') {
      limited.error = '';
      return limitedSchedule(0);
    }
    if (op === 'join') return limitedJoin();
    if (['constructed', 'draft', 'sealed'].includes(op))
      return groupAccount() ? limitedSetup(op) : openAccountSheet();
    if (op === 'signin') return openAccountSheet();
    if (limited.event) limitedRoomAction(limited.event, op, ...params);
  };
  page.onchange = (ev) => {
    const e = limited.event;
    if (e && ev.target.name === 'ghost')
      limitedAction('ghost', { seat: e.me, ghost: ev.target.checked });
  };
  page.onsubmit = (event) => {
    event.preventDefault();
    const form = event.target;
    limitedAction('join', {
      username: form.elements.username?.value.trim(),
      bracket: limited.event?.bracket,
    });
  };
  page.oninput = (ev) => {
    if (ev.target.name === 'username')
      ev.target.form.querySelector('button').disabled = !ev.target.value.trim();
  };
  limitedPaint();
  limitedSchedule(0);
}

const limitedAlerts = {
  invite: 'Invitations',
  start: 'Event starting',
  round: 'Round and matchup',
  result: 'Result requests',
};
function limitedPref(key) {
  return localStorage.getItem('pg-notice:' + ACCOUNT_OWNER + ':' + key) !== '0';
}
function limitedNotices(notices) {
  if (!notices?.length || !groupAccount()) return;
  const key = 'le-last:' + ACCOUNT_OWNER;
  const last = Number(localStorage.getItem(key)) || 0;
  if (notices[0].stamp <= last) return;
  localStorage.setItem(key, String(notices[0].stamp));
  limitedSchedule(0);
  const recent = notices.find(
    (n) => n.stamp > Math.max(last, Date.now() - 120000) && limitedPref('le-' + n.kind),
  );
  if (!recent || !limitedPref('events')) return;
  toast(recent.body);
  if (state.screen === 'limited' && limited.code === recent.code) return;
  const open = document.createElement('button');
  open.className = 'pg-notice-link';
  open.textContent = 'Open';
  open.onclick = () => {
    open.remove();
    limitedOpen(recent.code);
  };
  document.getElementById('toast').append(open);
}
function limitedPreferences() {
  const keys = {
    ...(groupAccount()
      ? {
          events: 'Event notifications',
          ...Object.fromEntries(Object.entries(limitedAlerts).map(([k, v]) => ['le-' + k, v])),
        }
      : {}),
    'le-warnings': 'Timer warnings',
    'le-sound': 'Timer sounds',
    'le-vibrate': 'Vibrations',
  };
  const ask = groupAccount() && window.Notification?.permission === 'default';
  const box = limitedDialog(
    'Event preferences',
    Object.entries(keys)
      .map(([k, v]) => leToggle(k, v, limitedPref(k)))
      .join('') +
      (ask ? leButton('permission', 'Enable browser notifications') : '') +
      leButton(
        'clear-history',
        'Clear event history',
        'danger',
        !limited.code && !limited.events.some((e) => leDone(e) && !leReturns(e)),
      ),
  );
  box.querySelector('[data-le=clear-history]').onclick = () => {
    const owner = limited.owner;
    openInAppConfirm(
      'Remove completed and cancelled events from your history only? Other players and outstanding card returns are unaffected.',
      async (yes) => {
        if (
          yes &&
          owner === limited.owner &&
          box.isConnected &&
          (await limitedAction('clear-history', {}, box))
        )
          limitedCloseDialog(box);
      },
      { title: 'Clear event history?', ok: 'Clear history', icon: 'trash', danger: true },
    );
  };
  if (ask)
    box.querySelector('[data-le=permission]').onclick = async (ev) => {
      const btn = ev.currentTarget;
      const allowed = (await Notification.requestPermission()) === 'granted';
      if (allowed) {
        btn.remove();
        queueDailyPush();
      } else btn.textContent = 'Check browser permissions';
    };
  box.onchange = (ev) => {
    localStorage.setItem(
      'pg-notice:' + ACCOUNT_OWNER + ':' + ev.target.name,
      ev.target.checked ? '1' : '0',
    );
    queueDailyPush();
  };
}
