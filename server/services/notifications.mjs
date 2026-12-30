import { createHash } from 'node:crypto';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { spoilerSnapshot } from './spoilers.mjs';

const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Amsterdam',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});
const skip = new Set(['token', 'double_faced_token', 'emblem', 'art_series']);
const invalid = () => {
  throw Object.assign(new Error('invalid_subscription'), { status: 400 });
};

function subscriptionId(sub) {
  // The sender must only contact browser push services, never arbitrary client URLs.
  if (typeof sub?.endpoint !== 'string' || sub.endpoint.length > 2048) invalid();
  let url;
  try {
    url = new URL(sub.endpoint);
  } catch {
    invalid();
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    !/^(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/.test(
      url.hostname,
    ) ||
    typeof sub.keys?.p256dh !== 'string' ||
    typeof sub.keys?.auth !== 'string' ||
    !/^[\w-]{87}$/.test(sub.keys.p256dh) ||
    !/^[\w-]{22}$/.test(sub.keys?.auth)
  )
    invalid();
  return createHash('sha256')
    .update(sub.endpoint + ':' + sub.keys.auth)
    .digest('hex');
}

export function createNotifications(storage, scryfall, send = sendNotification) {
  const config = storage.store('push-config');
  const devices = storage.store('push-devices');
  const keys = (async () => {
    if (!(await config.get('vapid')))
      await config.setJSON('vapid', generateVAPIDKeys(), { onlyIfNew: true });
    return config.get('vapid');
  })();
  let busy,
    snapshot,
    nextTry = 0,
    finished;
  let adds = 0,
    windowStart = 0;
  const messages = {
    friends: 'You have a new friend request.',
    comments: 'New deck comment, reply or reaction.',
    trades: 'A friend requested a trade.',
    events: 'Limited event updated.',
  };
  async function social(recipient, kind, event) {
    if (!recipient || !Object.hasOwn(messages, kind)) return;
    const vapidDetails = { subject: 'https://mtgdeckhand.com', ...(await keys) };
    for (const { key } of (await devices.list()).blobs) {
      const device = await devices.get(key);
      if (device?.recipient !== recipient || !device.social?.includes(kind)) continue;
      if (kind === 'events' && !device.eventKinds?.includes(event?.eventKind)) continue;
      try {
        await send(device.sub, JSON.stringify({ kind, body: messages[kind], ...event }), {
          vapidDetails, TTL: 3600, topic: event?.eventCode || event?.token || event?.tradeId?.replaceAll('-','') || kind, timeout: 10000,
        });
      } catch (error) {
        if ([404,410].includes(error.statusCode)) await devices.delete(key);
      }
    }
  }
  async function register({ subscription, spoilers, wants, remove, social = [], eventKinds = [] }, recipient = null) {
    if (!Array.isArray(eventKinds) || eventKinds.length > 4 ||
      eventKinds.some(k => !['invite','start','round','result'].includes(k))) invalid();
    if (!Array.isArray(social) || social.length > Object.keys(messages).length || social.some(k => !recipient || typeof k !== 'string' || !Object.hasOwn(messages,k))) invalid();
    const id = subscriptionId(subscription);
    if (remove === true) return devices.delete(id);
    if (
      !Number.isSafeInteger(wants) ||
      wants < 0 ||
      wants > 1000000 ||
      (spoilers !== null &&
        (typeof spoilers?.session !== 'string' ||
          !/^[\w-]{1,64}$/.test(spoilers?.session) ||
          !Array.isArray(spoilers?.known) ||
          spoilers.known.length > 6000 ||
          spoilers.known.some((key) => typeof key !== 'string' || !/^[\w-]{1,64}$/.test(key))))
    )
      invalid();
    const old = await devices.get(id);
    if (!old) {
      if (Date.now() - windowStart > 60000) {
        adds = 0;
        windowStart = Date.now();
      }
      if (++adds > 60 || (await devices.list()).blobs.length >= 5000)
        throw Object.assign(new Error('push_limit'), { status: 429 });
    }
    const known = spoilers
      ? [
          ...new Set([...(old?.session === spoilers.session ? old.known : []), ...spoilers.known]),
        ].slice(-6000)
      : [];
    await devices.setJSON(id, {
      sub: {
        endpoint: subscription.endpoint,
        keys: { auth: subscription.keys.auth, p256dh: subscription.keys.p256dh },
      },
      wants, social, eventKinds, recipient,
      session: spoilers?.session || null,
      known,
      updated: Date.now(),
      wantsDay: old?.wantsDay,
      spoilersDay: old?.spoilersDay,
    });
  }

  async function run(now, day) {
    if ((await config.get('finished')) === day) {
      finished = day;
      return;
    }
    if (snapshot?.day !== day) snapshot = await config.get('snapshot');
    if (snapshot?.day !== day) {
      try {
        const cards = await spoilerSnapshot(scryfall, day);
        snapshot = { day, cards };
        await config.setJSON('snapshot', snapshot);
      } catch {
        console.warn('Daily spoiler feed unavailable. Retrying in five minutes.');
      }
    }
    const feed = new Map();
    if (snapshot?.day === day)
      for (const card of snapshot.cards)
        if (!skip.has(card.layout)) feed.set(card.oracle_id || card.id, card.name);
    let retry = snapshot?.day !== day;
    const vapidDetails = { subject: 'https://mtgdeckhand.com', ...(await keys) };
    for (const { key } of (await devices.list()).blobs) {
      for (const kind of ['wants', 'spoilers']) {
        const device = await devices.get(key);
        if (!device) break;
        if (now - device.updated > 90 * 86400000) {
          await devices.delete(key);
          break;
        }
        const field = kind + 'Day';
        if (device[field] === day) continue;
        let body,
          fresh = [];
        if (kind === 'wants') {
          if (!device.wants) continue;
          body =
            device.wants +
            (device.wants === 1 ? ' watched card' : ' watched cards') +
            ' on your Wants list.';
        } else {
          if (!device.session || !feed.size) continue;
          const known = new Set(device.known);
          fresh = [...feed.keys()].filter((id) => !known.has(id));
          if (!fresh.length) continue;
          body =
            fresh.length +
            (fresh.length === 1 ? ' new spoiler — ' : ' new spoilers — ') +
            fresh
              .slice(0, 3)
              .map((id) => feed.get(id))
              .join(', ') +
            (fresh.length > 3 ? ' and ' + (fresh.length - 3) + ' more' : '');
        }
        try {
          await send(device.sub, JSON.stringify({ kind, body }), {
            vapidDetails,
            TTL: 36000,
            timeout: 10000,
            topic: kind,
          });
        } catch (error) {
          if ([400, 404, 410].includes(error.statusCode)) {
            await devices.delete(key);
            break;
          }
          // Retry transient push outages for at most one hour.
          if (Number(clock.format(new Date(now)).split(' ')[1]) === 13) retry = true;
          continue;
        }
        // Merge views and preference changes made while delivery was in flight.
        const current = await devices.get(key);
        if (!current) break;
        current[field] = day;
        if (kind === 'spoilers' && current.session === device.session)
          current.known = [...new Set([...current.known, ...fresh])].slice(-6000);
        await devices.setJSON(key, current);
      }
    }
    if (!retry) {
      await config.setJSON('finished', day);
      finished = day;
    }
  }
  function tick(now = new Date()) {
    const [day, hour] = clock.format(now).split(' ');
    if (+hour < 13 || finished === day || +now < nextTry || busy) return busy;
    nextTry = +now + 300000;
    busy = run(+now, day).finally(() => {
      busy = null;
    });
    return busy;
  }
  return { register, social, tick, publicKey: async () => (await keys).publicKey, flush: () => busy };
}
