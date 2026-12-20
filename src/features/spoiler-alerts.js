// Device permission and read history belong to the current browser workspace.
const SPOILER_NOTICE_KEY = LS_PREFIX + 'spoilerNotifications';
let spoilerRetryAt = 0;
let spoilerCheckSession = null;

function spoilerNoticeSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SPOILER_NOTICE_KEY));
    if (saved?.session && Array.isArray(saved.known)) return saved;
  } catch {}
  return null;
}

function spoilerNoticeId(card) {
  return card.oracle_id || card.id;
}

function saveSpoilerNotices(settings, known) {
  // Retain cards across temporary omissions and preview set rotations.
  settings.known = [...known].slice(-6000);
  localStorage.setItem(SPOILER_NOTICE_KEY, JSON.stringify(settings));
  queueDailyPush();
}

function rememberDisplayedSpoilers(cards) {
  const settings = spoilerNoticeSettings();
  if (!settings || !accountWorkspaceCurrent()) return;
  const known = new Set(settings.known);
  for (const card of cards) {
    const id = spoilerNoticeId(card);
    if (id) known.add(id);
  }
  if (known.size !== settings.known.length) {
    try {
      saveSpoilerNotices(settings, known);
    } catch {
      // Storage pressure must not prevent rendering the feed.
    }
  }
}

async function checkSpoilerNotices(now = new Date()) {
  const day = notificationDay(now);
  const config = spoilerNoticeSettings();
  if (
    !config ||
    !state.homeLoaded ||
    !accountWorkspaceCurrent() ||
    navigator.onLine === false ||
    spoilerCheckSession === config.session ||
    Date.now() < spoilerRetryAt ||
    (config.checked && (dailyPush.spoilers || day === null || config.day === day))
  )
    return;
  const system = window.Notification?.permission === 'granted' && navigator.serviceWorker;
  if (document.hidden && !system) return;
  spoilerCheckSession = config.session;
  spoilerRetryAt = Date.now() + 300000;
  try {
    const response = await fetch('/api/spoilers', { cache: 'no-store' });
    if (!response.ok) return;
    const { cards } = await response.json();
    if (!Array.isArray(cards)) return;
    const registration =
      system && (await navigator.serviceWorker.getRegistration().catch(() => null));
    // Re-read after the request so cards viewed meanwhile, an opt-out or a
    // check completed by another tab take effect before we notify.
    const current = spoilerNoticeSettings();
    if (current?.session !== config.session || !accountWorkspaceCurrent()) return;
    const known = new Set(current.known);
    const fresh = [];
    for (const card of cards) {
      const id = spoilerNoticeId(card);
      if (!id || card.reprint || !spoilerPlayable(card) || known.has(id)) continue;
      known.add(id);
      fresh.push(card.name);
    }
    const notify = current.checked && fresh.length;
    if (notify && document.hidden && !registration) return;
    // The first complete response is a silent baseline, including an empty one.
    current.checked = Date.now();
    current.day = day;
    spoilerRetryAt = 0;
    saveSpoilerNotices(current, known);
    if (!notify) return;
    state._spoilerAutoFresh = 0;
    const body =
      `${fresh.length} new ${fresh.length === 1 ? 'spoiler' : 'spoilers'} — ` +
      fresh.slice(0, 3).join(', ') +
      (fresh.length > 3 ? ` and ${fresh.length - 3} more` : '');
    if (registration) {
      try {
        await registration.showNotification('Deckhand · Spoilers', {
          body,
          tag: 'deckhand-spoilers',
          icon: './icon-192.png',
        });
        return;
      } catch {
        // Permission may have been revoked since the previous check.
      }
    }
    if (spoilerNoticeSettings()?.session !== config.session || !accountWorkspaceCurrent()) return;
    if (document.hidden) {
      // A background tab cannot display a toast if device delivery failed.
      const showOnReturn = () => {
        if (document.hidden) return;
        document.removeEventListener('visibilitychange', showOnReturn);
        if (spoilerNoticeSettings()?.session === config.session && accountWorkspaceCurrent())
          toast(body);
      };
      document.addEventListener('visibilitychange', showOnReturn);
    } else toast(body);
  } catch {
    // Keep the last complete snapshot and retry after connectivity returns.
  } finally {
    if (spoilerCheckSession === config.session) spoilerCheckSession = null;
  }
}

function spoilerNoticeFieldsHtml() {
  return `<label class="scanner-setting-toggle">
    <span>New spoilers</span>
    <input type="checkbox" id="spoilerNotifyEnabled" ${spoilerNoticeSettings() ? 'checked' : ''}>
  </label>
  <small role="status" id="spoilerNotifyStatus"></small>`;
}

function wireSpoilerNoticeSettings(dialog) {
  const toggle = dialog.querySelector('#spoilerNotifyEnabled');
  const status = dialog.querySelector('#spoilerNotifyStatus');
  const paint = () => {
    status.textContent = !toggle.checked
      ? ''
      : window.Notification?.permission !== 'granted' || !navigator.serviceWorker
        ? 'Spoilers will appear in Deckhand only.'
        : dailyPush.spoilers ? '' : 'Background alerts unavailable. Open Deckhand for updates.';
  };
  paint();
  if (toggle.checked) syncDailyPush().then(paint);
  toggle.onchange = async () => {
    try {
      if (!toggle.checked) {
        localStorage.removeItem(SPOILER_NOTICE_KEY);
        await syncDailyPush();
        paint();
        return;
      }
      saveSpoilerNotices({ session: uid(), checked: 0 }, new Set());
      const permission = navigator.serviceWorker && requestDeviceNotificationPermission();
      spoilerRetryAt = 0;
      await Promise.all([permission, checkSpoilerNotices()]);
      await syncDailyPush();
      paint();
    } catch {
      toggle.checked = !!spoilerNoticeSettings();
      status.textContent = 'Could not save your preference. Check browser storage and try again.';
    }
  };
}
