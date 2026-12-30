// Use the server's calendar for the local fallback, including daylight saving.
const notificationClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Amsterdam',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});
function notificationDay(date) {
  const [day, hour] = notificationClock.format(date).split(' ');
  return Number(hour) >= 13 ? Date.parse(day) / 86400000 : null;
}

let pushTimer,
  pushStopped = false,
  pushQueue = Promise.resolve();
let dailyPush = { spoilers: false, wants: false };
let registeredPayload = '';
function queueDailyPush() {
  if (!registeredPayload && window.Notification?.permission !== 'granted') return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(syncDailyPush, 400);
}

const playgroupNotices = {
  friends: 'Friend requests',
  comments: 'Deck comments, replies and reactions',
  trades: 'Trade requests',
  events: 'Limited events',
};
function enabledSocialNotices() {
  if (!groupAccount()) return [];
  return Object.keys(playgroupNotices).filter(k => localStorage.getItem('pg-notice:'+ACCOUNT_OWNER+':'+k) !== '0');
}
async function postDailyPush(payload) {
  const personal = JSON.parse(payload).social?.length;
  const response = await fetch('/api/notifications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(personal ? {'x-csrf-token':accountSession.csrf} : {}) },
    body: payload,
    cache: 'no-store',
    credentials: personal ? 'same-origin' : 'omit',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('Push registration failed');
}

async function removeDailyPush(sub) {
  registeredPayload = '';
  dailyPush = { spoilers: false, wants: false };
  if (!sub) return;
  await Promise.allSettled([
    postDailyPush(JSON.stringify({ subscription: sub, remove: true })),
    sub.unsubscribe(),
  ]);
}

async function detachDailyPush() {
  pushStopped = true;
  clearTimeout(pushTimer);
  await pushQueue;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await removeDailyPush(await reg?.pushManager?.getSubscription());
  } catch {}
}

function syncDailyPush() {
  pushQueue = pushQueue
    .then(async () => {
      if (
        pushStopped ||
        !state.homeLoaded ||
        !accountWorkspaceCurrent() ||
        !navigator.serviceWorker ||
        !window.PushManager ||
        !navigator.onLine
      )
        return;
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg?.active || !reg.pushManager) return;
      let subscription = await reg.pushManager.getSubscription();
      const settings = wantsNoticeSettings();
      const allowed = window.Notification?.permission === 'granted';
      const preview = allowed && spoilerNoticeSettings();
      const spoilers = preview?.checked ? { session: preview.session, known: preview.known } : null;
      const wants =
        allowed && settings.enabled && settings.system && Object.keys(pwAll()).length
          ? watchedWants().reduce((sum, row) => sum + row.qty, 0)
          : 0;
      const social = allowed ? enabledSocialNotices() : [];
      if (!wants && !spoilers && !social.length) {
        if (preview && !preview.checked) return;
        return removeDailyPush(subscription);
      }
      if (!registeredPayload || !subscription) {
        const response = await fetch('/api/notifications', {
          cache: 'no-store',
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error('Push service unavailable');
        const { publicKey } = await response.json();
        const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
          c.charCodeAt(0),
        );
        if (subscription) {
          const previous = new Uint8Array(subscription.options.applicationServerKey);
          if (previous.length !== key.length || key.some((v, i) => previous[i] !== v)) {
            await removeDailyPush(subscription);
            subscription = null;
          }
        }
        subscription ||= await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        });
      }
      const eventKinds = social.includes('events') ? Object.keys(limitedAlerts).filter(k=>limitedPref('le-'+k)) : [];
      const payload = JSON.stringify({ subscription, wants, spoilers, ...(social.length ? {social,eventKinds} : {}) });
      if (payload !== registeredPayload) {
        await postDailyPush(payload);
        registeredPayload = payload;
      }
      dailyPush = { spoilers: !!spoilers, wants: !!wants };
    })
    .catch(() => {
      registeredPayload = '';
    });
  return pushQueue;
}
