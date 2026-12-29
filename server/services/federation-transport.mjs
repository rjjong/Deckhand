import { createHash, createPrivateKey, createPublicKey, randomUUID } from 'node:crypto';
import { httpbis, createSigner, createVerifier } from 'http-message-signatures';

const base = '/federation/v1';
const local = 'https://mtgdeckhand.com';
const peer = 'https://deckhand.stefvandervelden.workers.dev';
const fields = ['@method', '@target-uri', 'content-type', 'content-digest'];
const params = ['created', 'expires', 'nonce', 'keyid', 'alg'];
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const digest = (body) => 'sha-256=:' + createHash('sha256').update(body).digest('base64') + ':';
const decode = (bytes) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
export function failure(status, retry = 0) {
  return Object.assign(new Error('Peer request failed'), { status, retry });
}
export const largeResponseLimit = 1024 * 1024;
async function bytes(stream, limit = 4096) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    if ((size += chunk.length) > limit) throw failure(400);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function signedPost(key, url, data, created = new Date()) {
  const body = JSON.stringify(data);
  const expires = new Date(created.getTime() + 60000);
  return httpbis.signMessage(
    { name: 'sig1', key, fields, params, paramValues: { created, expires, nonce: randomUUID() } },
    {
      method: 'POST',
      url,
      body,
      headers: { 'content-type': 'application/json', 'content-digest': digest(body) },
    },
  );
}

export function transport(env, fetchImpl, reserve) {
  if (!env.FEDERATION_SIGNING_KEY_B64 || !env.FEDERATION_PEER_KEY_B64) return null;
  const privateKey = createPrivateKey({
    key: Buffer.from(env.FEDERATION_SIGNING_KEY_B64, 'base64'),
    type: 'pkcs8',
    format: 'der',
  });
  const publicKey = createPublicKey({
    key: Buffer.from(env.FEDERATION_PEER_KEY_B64, 'base64'),
    type: 'spki',
    format: 'der',
  });
  const key = createSigner(privateKey, 'ed25519', 'mtgdeckhand-1');
  const verify = createVerifier(publicKey, 'ed25519');
  async function authenticate(req, limit = 4096) {
    const h = req.headers;
    if (
      h['content-type'] !== 'application/json' ||
      h['content-encoding'] ||
      !/^sig1=:[A-Za-z0-9+/]{86}==:$/.test(h.signature) ||
      !/^sig1=\("@method" "@target-uri" "content-type" "content-digest"\)(;[a-z]+=(?:"[a-z0-9-]+"|[0-9]+)){5}$/.test(
        h['signature-input'],
      )
    )
      throw failure(403);
    const body = await bytes(req.iterator({ destroyOnReturn: false }), limit);
    if (h['content-digest'] !== digest(body)) throw failure(403);
    let stamp;
    const valid = await httpbis
      .verifyMessage(
        {
          all: true,
          requiredFields: fields,
          requiredParams: params,
          keyLookup: async (p) => {
            if (
              p.keyid !== 'deckhand-1' ||
              p.alg !== 'ed25519' ||
              !uuid.test(p.nonce) ||
              !(p.created <= Date.now() && p.expires > Date.now() && p.expires - p.created <= 60000)
            )
              return null;
            stamp = p;
            return { id: p.keyid, algs: ['ed25519'], verify };
          },
        },
        { method: 'POST', url: local + req.url, headers: h, body },
      )
      .catch(() => false);
    if (
      valid !== true ||
      !stamp ||
      stamp.expires <= Date.now() ||
      !reserve(stamp.nonce, stamp.expires.getTime())
    )
      throw failure(403);
    return decode(body);
  }
  async function call(path, data) {
    const url = peer + base + path;
    const options = data ? await signedPost(key, url, data) : {};
    const deck = path === '/players/decks' || path === '/players/deck';
    // Older decks-v1 workers ignore this preference and keep their original response.
    if (deck && data) options.headers.prefer =
      path === '/players/decks' ? 'include="shareType"' : 'include="bracket"';
    if (['/players/trade','/players/trade-update','/players/trades','/players/wants'].includes(path))
      return request(url, options, largeResponseLimit, path==='/players/trade');
    return request(url, options, deck || ['/public/comment','/public/comments','/players/connections','/players/comments','/players/comment','/players/binders','/players/binder'].includes(path) ? largeResponseLimit : 4096);
  }
  async function request(url, options, limit, tradeConflict = false) {
    const response = await fetchImpl(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
    });
    if (tradeConflict && response.status===409) {
      let trade;
      try { trade=decode(await bytes(response.body,limit))?.trade; } catch { throw failure(502); }
      throw Object.assign(failure(409),{trade});
    }
    if (!response.ok) {
      await response.body?.cancel();
      const wait = response.headers.get('retry-after');
      throw failure(
        response.status,
        Math.min(86400000, Number.isFinite(+wait) ? +wait * 1000 : Date.parse(wait) - Date.now() || 0),
      );
    }
    try {
      return decode(await bytes(response.body, limit));
    } catch {
      throw failure(502);
    }
  }
  let discovery,
    until = 0;
  async function capabilities() {
    if (Date.now() >= until) {
      until = Date.now() + 60000;
      discovery = call('/info')
        .then((info) =>
          info?.version === 1 &&
          info.server === new URL(peer).hostname &&
          Array.isArray(info.capabilities)
            ? info.capabilities
            : null,
        )
        .catch(() => null)
        .then(features => {
          // A manual retry should rediscover the peer after a connection failure.
          if (!features) until = 0;
          return features;
        });
    }
    return discovery;
  }
  const supports = async capability => (await capabilities())?.includes(capability) ?? false;
  // The public catalogue is a separate, anonymous API. Never forward sessions
  // or signing headers, and never let a response choose the destination host.
  async function publicDecks(id, params) {
    if (!(await supports('decks-v1'))) throw failure(503);
    if (id && !/^[0-9a-f]{32}$/.test(id)) throw failure(404);
    const url = new URL(peer + '/api/public' + (id ? '/' + id : ''));
    if (params) url.search = new URLSearchParams(params).toString();
    return request(url.href, {}, largeResponseLimit);
  }
  return { authenticate, supports, capabilities, call, publicDecks };
}
