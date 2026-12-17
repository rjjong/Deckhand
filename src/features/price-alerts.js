// features / price-alerts

// Price targets and reminder schedules belong to the current workspace.
const WANTS_NOTICE_KEY = LS_PREFIX + 'wantsNotifications';

function wantsNoticeSettings() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(WANTS_NOTICE_KEY));
  } catch {}
  return {
    enabled: saved?.enabled !== false,
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(saved?.time) ? saved.time : '09:00',
    days: Number.isInteger(saved?.days) && saved.days >= 1 && saved.days <= 365 ? saved.days : 1,
    last: Number.isInteger(saved?.last) ? saved.last : null,
    system: saved?.system === true,
  };
}

// Count local calendar days so a change of daylight saving time never moves a reminder.
function wantsNoticeDay(now) {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
}

function checkWantsNotice(now = new Date()) {
  if (!accountWorkspaceCurrent() || !state.homeLoaded) return;
  const settings = wantsNoticeSettings();
  if (!settings.enabled || (document.hidden && !settings.system)) return;
  const day = wantsNoticeDay(now);
  if (settings.last !== null && day - settings.last < settings.days) return;
  const missed = settings.last !== null && day - settings.last > settings.days;
  if (!missed && now.toTimeString().slice(0, 5) < settings.time) return;
  const watches = pwAll();
  if (!Object.keys(watches).length) return;
  const rows = computeWants().filter(row => Object.hasOwn(watches, row.name));
  const count = rows.reduce((sum, item) => sum + item.qty, 0);
  if (!count) return;
  const deals = rows.filter(row => pwHit(row.name));
  const body = `${count} ${count === 1 ? 'card' : 'cards'} on your Wants list.` +
    (deals.length ? ' At or below target: ' + deals.slice(0, 3).map(row => row.name).join(', ') +
      (deals.length > 3 ? ` and ${deals.length - 3} more` : '') : '');
  const system = settings.system && window.Notification?.permission === 'granted' &&
    navigator.serviceWorker?.controller;
  if (document.hidden && !system) return;
  localStorage.setItem(WANTS_NOTICE_KEY, JSON.stringify({ ...settings, last: day }));
  if (system) {
    navigator.serviceWorker.ready.then(reg => reg.showNotification('Deckhand · Wants', {
      body, tag: 'deckhand-wants', icon: './icon-192.png',
    })).catch(() => {
      if (!document.hidden) toast(body);
      else if (wantsNoticeSettings().last === day)
        localStorage.setItem(WANTS_NOTICE_KEY, JSON.stringify({ ...wantsNoticeSettings(), last: settings.last }));
    });
  } else toast(body);
  return body;
}

const PW_KEY = LS_PREFIX + 'priceWatch';

function pwAll() {
  if (!state._pw) {
    try {
      const o = JSON.parse(localStorage.getItem(PW_KEY) || '{}');
      state._pw = o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (e) {
      state._pw = {};
    }
  }
  return state._pw;
}

async function requestDeviceNotificationPermission() {
  try {
    if (!window.Notification) return false;
    const permission = Notification.permission === 'default'
      ? await Notification.requestPermission()
      : Notification.permission;
    return permission === 'granted';
  } catch {
    return false;
  }
}

function refreshWantsBells() {
  const enabled = wantsNoticeSettings().enabled;
  document.querySelectorAll('.want-tile[data-wn]').forEach(tile => {
    const image = tile.querySelector('.want-img');
    image.querySelector('[data-wantbell]')?.remove();
    if (enabled) image.insertAdjacentHTML('beforeend', pwPillHtml(tile.dataset.wn));
  });
}

function pwSave() {
  try {
    localStorage.setItem(PW_KEY, JSON.stringify(pwAll()));
  } catch (e) {}
  pwTellNative();
}

// A deck can still want another copy of a card already in the collection.
function pwActive() {
  const w = pwAll();
  if (!wantsNoticeSettings().enabled || !Object.keys(w).length) return [];
  return computeWants().map(row => row.name).filter(name => typeof w[name]?.max === 'number');
}

function pwTellNative() {
  try {
    const n = window.DeckhandNotify;
    if (n && typeof n.setPriceWatch === 'function') {
      const w = pwAll();
      n.setPriceWatch(JSON.stringify(pwActive().map((k) => ({ n: k, max: w[k].max }))));
    }
  } catch (e) {}
}

function pwNow(name) {
  try {
    const v = bulkEurFor(name);
    if (typeof v === 'number' && isFinite(v)) return v;
  } catch (e) {}
  const h = state.priceCache && state.priceCache[name];
  return h && typeof h.v === 'number' ? h.v : null;
}

function pwHit(name) {
  const w = pwAll()[name];
  if (!w) return false;
  const v = pwNow(name);
  return v != null && v <= w.max;
}

function pwEur(v) {
  return '€' + v.toFixed(2);
}

// The little pill on a Wants tile: a bell to set one, the limit once set,
// green with today's price when it is under.
function pwPillHtml(name) {
  const w = pwAll()[name];
  const nm = escapeHtml(name);
  if (!w)
    return /* HTML */ `<button
      type="button"
      class="want-bell"
      data-wantbell="${nm}"
      aria-label="${'Price alert'}"
    >
      ${ICONS.bell}
    </button>`;
  if (pwHit(name))
    return /* HTML */ `<button type="button" class="want-bell on hit" data-wantbell="${nm}">
      ${ICONS.bell}${pwEur(pwNow(name))}
    </button>`;
  return /* HTML */ `<button type="button" class="want-bell on" data-wantbell="${nm}">
    ${ICONS.bell}${pwEur(w.max)}
  </button>`;
}

function openPriceWatchSheet(name) {
  const w = pwAll()[name],
    now = pwNow(name);
  document.getElementById('pwSheet')?.remove();
  const start = w ? w.max : now != null ? Math.max(0.1, Math.floor(now * 0.8 * 10) / 10) : 5;
  const el = document.createElement('div');
  el.className = 'deckpick-scrim';
  el.id = 'pwSheet';
  el.style.zIndex = 205;
  el.style.alignItems = 'flex-end';
  // column-reverse sheet: Save at the foot.
  el.innerHTML = /* HTML */ `<div class="deckpick br-sheet pw-sheet">
    <div class="br-actions">
      <button type="button" class="primary-btn" id="pwSave">${'Save'}</button>
      ${w ? `<button type="button" class="ghost-btn" id="pwOff">${'Alert off'}</button>` : ''}
    </div>
    <div class="pw-hint">
      Deckhand checks the cheapest paper printing when you open the app. Scheduled Wants reminders also highlight cards at or below your target.
    </div>
    ${now != null ? `<div class="br-chips pw-chips">${[10, 20, 30].map((p) => `<button type="button" class="chip br-chip" data-pwpct="${p}">−${p}%</button>`).join('')}</div>` : ''}
    <label class="pw-row"
      ><span>${'Alert under'}</span><span class="pw-eur">€</span
      ><input
        id="pwMax"
        type="number"
        inputmode="decimal"
        min="0.01"
        step="0.01"
        value="${start.toFixed(2)}"
    /></label>
    <div class="br-title">
      <b>${inlIco('bell', 16)}${'Price alert'}</b
      ><span>${escapeHtml(name)}${now != null ? ` — ${'now'} ${pwEur(now)}` : ''}</span>
    </div>
  </div>`;
  let after = null;
  brSheetOpen(el, 'pwSheet', () => {
    if (after) {
      const f = after;
      after = null;
      setTimeout(f, 0);
    }
  });
  const close = () => brSheetClose('pwSheet');
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });
  el.querySelectorAll('[data-pwpct]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = Math.max(0.01, Math.round(now * (100 - +b.dataset.pwpct)) / 100);
      el.querySelector('#pwMax').value = v.toFixed(2);
    }),
  );
  el.querySelector('#pwSave').addEventListener('click', () => {
    const v = parseFloat(String(el.querySelector('#pwMax').value).replace(',', '.'));
    if (!(v > 0)) {
      toast('Enter a price.');
      return;
    }
    try {
      document.activeElement && document.activeElement.blur();
    } catch (e) {}
    const first = !Object.keys(pwAll()).length;
    if (first && wantsNoticeSettings().enabled && window.Notification?.permission === 'default') {
      // Keep the permission request in the Save gesture, before dismissing the sheet.
      requestDeviceNotificationPermission().then(granted => {
        if (!granted || !accountWorkspaceCurrent()) return;
        const settings = wantsNoticeSettings();
        if (settings.enabled && Object.keys(pwAll()).length)
          localStorage.setItem(WANTS_NOTICE_KEY, JSON.stringify({ ...settings, system: true }));
      });
    }
    pwAll()[name] = { max: Math.round(v * 100) / 100, t: Date.now() };
    pwSave();
    after = () => {
      render();
      toast(`Alert set: ${name} under ${pwEur(v)}.`);
    };
    close();
  });
  el.querySelector('#pwOff')?.addEventListener('click', () => {
    delete pwAll()[name];
    pwSave();
    after = () => render();
    close();
  });
}

/* When the app opens: wanted cards that dropped under their limit, told once
   until they climb back over it. */
function pwStartupCheck() {
  try {
    const w = pwAll(),
      hits = [];
    let changed = false;
    pwActive().forEach((n) => {
      const hit = pwHit(n);
      if (hit && !w[n].told) {
        hits.push(n);
        w[n].told = true;
        changed = true;
      }
      if (!hit && w[n].told) {
        w[n].told = false;
        changed = true;
      }
    });
    if (changed)
      try {
        localStorage.setItem(PW_KEY, JSON.stringify(w));
      } catch (e) {}
    pwTellNative();
    if (!hits.length) return;

    const list =
      hits
        .slice(0, 3)
        .map((n) => `${n} ${pwEur(pwNow(n))}`)
        .join(', ') + (hits.length > 3 ? ` and ${hits.length - 3} more` : '');
    toast(
      (hits.length === 1
        ? 'A wanted card is under your limit: '
        : `${hits.length} wanted cards are under your limit: `) + list,
    );
  } catch (e) {}
}
