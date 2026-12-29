import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';
import { isIP } from 'node:net';
import { hashPassword, MIN_PASSWORD_LENGTH, validPassword, verifyPassword } from '../passwords.mjs';
import { createMailer } from '../mail.mjs';
import { idOf } from './sync.mjs';

const hour = 3600000,
  day = 24 * hour;
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
const tokenValid = (token) => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 &&
    !email.startsWith('.') &&
    !email.includes('..') &&
    !email.includes('.@') &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?!-)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
      email,
    )
    ? email
    : null;
}
export function normalizeUsername(value) {
  if (value == null) return null;
  if (typeof value !== 'string') return undefined;
  const name = value.normalize('NFC').trim();
  if (!name) return null;
  if (name.length > 40 || /[@\p{Cc}\p{Cf}]/u.test(name)) return undefined;
  return name;
}

const publicUser = (user) => ({
  id: user.id,
  email: user.email,
  verified: !!user.verified_at,
  username: user.username,
  ...(user.google_sub && { googleLinked: true }),
});

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const productionClient = '444236078665-8iuhi8fa9qdbpb0tha67ktddrph6oqh0.apps.googleusercontent.com';

export function createAccountService({
  storage,
  env = {},
  mailer = createMailer(env),
  keys = googleKeys,
}) {
  const db = storage.accounts;
  let base;
  try {
    base = new URL(env.PUBLIC_URL || 'http://localhost:3000');
    if (
      base.protocol !== 'https:' &&
      !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
    )
      base = null;
    if (
      base &&
      (base.username || base.password || base.pathname !== '/' || base.search || base.hash)
    )
      base = null;
  } catch {
    base = null;
  }
  const secure = base?.protocol === 'https:';
  const cookieName = secure ? '__Host-deckhand_session' : 'deckhand_session';
  const ready = !!(mailer.ready && base);
  const clientId =
    env.GOOGLE_CLIENT_ID ?? (base?.origin === 'https://mtgdeckhand.com' ? productionClient : '');
  const challenges = new Map();
  const mobileCodes = new Map();
  const unlinkCodes = new Map();
  const pendingMail = new Set();
  const result = (status, json, headers) => ({ status, json, headers });
  const error = (status, code) => result(status, { ok: false, error: code });
  const cookie = (token, age = (30 * day) / 1000) =>
    `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
  const readCookie = (req, name = cookieName) => {
    const matches = String(req.headers.cookie || '')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.startsWith(name + '='));
    const value = matches.length === 1 ? matches[0].slice(name.length + 1) : '';
    return tokenValid(value) ? value : null;
  };
  const session = (req) => {
    const raw = readCookie(req);
    return raw ? db.session(tokenHash(raw), Date.now()) : null;
  };
  const csrfValid = (req, user) => {
    const value = req.headers['x-csrf-token'];
    return (
      typeof value === 'string' &&
      Buffer.byteLength(value) === Buffer.byteLength(user.csrf) &&
      timingSafeEqual(Buffer.from(value), Buffer.from(user.csrf))
    );
  };
  const limited = (key, max, window) => !db.limit(key, max, window, Date.now());
  const clientIp = (req) => {
    const peer = req.socket.remoteAddress || '';
    // Trust the tunnel's visitor header only on the internal Docker network.
    const internal = /^(?:::ffff:)?172\.(1[6-9]|2\d|3[01])\./.test(peer);
    const cf = req.headers['cf-connecting-ip'];
    return env.TRUST_CLOUDFLARE_PROXY === '1' && internal && typeof cf === 'string' && isIP(cf)
      ? cf
      : peer;
  };
  function signIn(req, user) {
    const raw = readCookie(req);
    if (raw) db.removeSession(tokenHash(raw));
    const token = randomBytes(32).toString('hex'),
      csrf = randomBytes(16).toString('hex');
    db.addSession(tokenHash(token), user.id, csrf, Date.now() + 30 * day);
    return result(200, { ok: true, user: publicUser(user), csrf }, { 'set-cookie': cookie(token) });
  }
  function sendLink(user, kind) {
    const token = randomBytes(32).toString('hex'),
      hash = tokenHash(token);
    db.addToken(hash, user.id, kind, Date.now() + (kind === 'reset' ? 30 * 60000 : day));
    const url = base.origin + '/#account-' + kind + '=' + token;
    const job = Promise.resolve()
      .then(() => mailer.send({ to: user.email, kind, url }))
      .catch(() => {
        db.removeToken(hash);
        console.warn('Account email delivery failed. Check the server email configuration.');
      })
      .finally(() => pendingMail.delete(job));
    pendingMail.add(job);
  }
  return {
    session,
    clientIp,
    authorize(req) {
      const user = session(req);
      if (!user) return { failure: error(401, 'signin_required') };
      if (!csrfValid(req, user)) return { failure: error(403, 'csrf') };
      if (!user.verified_at) return { failure: error(403, 'email_unverified') };
      return { user };
    },
    async flush() {
      await Promise.all([...pendingMail]);
    },
    async handle(req, body) {
      if (req.method === 'GET') {
        const user = session(req);
        return result(200, {
          ok: true,
          user: user ? publicUser(user) : null,
          csrf: user?.csrf || null,
          emailReady: ready,
          googleReady: !!clientId && req.headers.host === base?.host,
          minPassword: MIN_PASSWORD_LENGTH,
        });
      }
      const op = body?.op,
        ip = tokenHash(clientIp(req));
      if (limited('request:' + ip, 100, 15 * 60000)) return error(429, 'rate_limited');
      if (op === 'google-unlink') {
        if (!clientId || !base || req.headers.origin !== base.origin) return error(403, 'origin');
        if (!tokenValid(body.code)) return error(401, 'google_invalid');
        const key = tokenHash(body.code);
        const ticket = unlinkCodes.get(key);
        if (!ticket || ticket.expires <= Date.now()) return error(401, 'google_invalid');
        unlinkCodes.delete(key);
        return result(200, { ok: true, clientId, hint: ticket.sub });
      }
      if (op === 'google-redeem') {
        if (!tokenValid(body.code) || !tokenValid(body.verifier)) return error(401, 'google_invalid');
        const key = tokenHash(body.code);
        const ticket = mobileCodes.get(key);
        if (!ticket || ticket.expires <= Date.now() || tokenHash(body.verifier) !== ticket.challenge)
          return error(401, 'google_invalid');
        mobileCodes.delete(key);
        const user = db.byId(ticket.id);
        if (!user?.verified_at || user.google_sub !== ticket.sub) return error(401, 'google_invalid');
        return signIn(req, user);
      }
      if (['google-start', 'google-login', 'google-link', 'google-android'].includes(op)) {
        if (!clientId || !base || req.headers.origin !== base.origin) return error(403, 'origin');
        const name = cookieName + '_google';
        const now = Date.now();
        if (op === 'google-start') {
          if (limited('google:' + ip, 30, 15 * 60000)) return error(429, 'rate_limited');
          for (const [key, { expires }] of challenges) if (expires <= now) challenges.delete(key);
          if (challenges.size >= 10000) return error(503, 'busy');
          const raw = randomBytes(32).toString('hex');
          const nonce = tokenHash(raw);
          if (body.android != null && !tokenValid(body.android)) return error(400, 'request');
          challenges.set(nonce, { expires: now + 300000, android: body.android });
          return result(
            200,
            { ok: true, clientId, nonce },
            {
              'set-cookie': cookie(raw, 300).replace(cookieName, name),
            },
          );
        }
        const raw = readCookie(req, name);
        const nonce = raw && tokenHash(raw);
        const challenge = challenges.get(nonce);
        if (!(challenge?.expires > now) || typeof body.credential !== 'string' ||
            (op === 'google-android') !== !!challenge.android)
          return error(401, 'google_invalid');
        challenges.delete(nonce);
        let claims;
        try {
          ({ payload: claims } = await jwtVerify(body.credential, keys, {
            algorithms: ['RS256'],
            issuer: ['https://accounts.google.com', 'accounts.google.com'],
            audience: clientId,
            requiredClaims: ['sub', 'iat', 'exp', 'nonce'],
          }));
        } catch {
          return error(401, 'google_invalid');
        }
        const { sub, hd } = claims;
        const email = normalizeEmail(claims.email);
        if (
          claims.nonce !== nonce ||
          typeof sub !== 'string' ||
          !sub ||
          sub.length > 255 ||
          !email ||
          claims.email_verified !== true ||
          (claims.azp && claims.azp !== clientId)
        )
          return error(401, 'google_invalid');
        // Only use a photo supplied by the verified identity, never a URL from the form.
        const photo = typeof claims.picture === 'string' && claims.picture.length <= 2048 &&
          /^https:\/\/lh[0-9]+\.googleusercontent\.com\//i.test(claims.picture) ? claims.picture : null;
        if (op === 'google-link') {
          const auth = this.authorize(req);
          if (auth.failure) return auth.failure;
          if (auth.user.email !== email) return error(409, 'google_email');
          if (!db.linkGoogle(auth.user.id, sub)) return error(409, 'google_linked');
          db.saveGooglePicture(auth.user.id, sub, photo);
          return result(200, { ok: true, user: publicUser(db.byId(auth.user.id)) });
        }
        function finishGoogle(user) {
          db.saveGooglePicture(user.id, sub, photo);
          if (!challenge.android) return signIn(req, user);
          for (const [key, ticket] of mobileCodes)
            if (ticket.expires <= Date.now()) mobileCodes.delete(key);
          if (mobileCodes.size >= 10000) return error(503, 'busy');
          const code = randomBytes(32).toString('hex');
          mobileCodes.set(tokenHash(code), {
            challenge: challenge.android, id: user.id, sub, expires: Date.now() + 120000,
          });
          return result(200, { ok: true, code }, { 'cache-control': 'no-store' });
        }
        const existing = db.byGoogle(sub);
        if (existing) return finishGoogle(existing);
        if (db.byEmail(email)) return error(409, 'google_existing');
        // Third-party addresses need independent proof of current mailbox ownership.
        if (!email.endsWith('@gmail.com') && !hd) return error(403, 'google_verify');
        const username = normalizeUsername(claims.name) || normalizeUsername(body.username);
        if (!username) return error(400, 'username');
        if (limited('google-register:global', 40, day)) return error(429, 'rate_limited');
        const user = db.create(email, '', now, username, sub);
        return user ? finishGoogle(user) : error(409, 'google_existing');
      }
      if (['logout', 'delete-account', 'migrate', 'username', 'feedback'].includes(op)) {
        const auth = this.authorize(req);
        if (auth.failure) return auth.failure;
        if (op === 'feedback') {
          const { kind, title, message, version } = body;
          if (
            !['bug', 'feedback'].includes(kind) ||
            typeof title !== 'string' ||
            !title.trim() ||
            title.length > 120 ||
            /[\p{Cc}\u2028\u2029]/u.test(title) ||
            typeof message !== 'string' ||
            !message.trim() ||
            message.length > 2000 ||
            typeof version !== 'string' ||
            !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version)
          )
            return error(400, 'invalid_feedback');
          if (limited('feedback:' + auth.user.id, 10, hour)) return error(429, 'rate_limited');
          let image = null;
          if (body.image !== undefined) {
            const data = body.image;
            if (typeof data !== 'string' || data.length > 2 * 1024 * 1024 || !data.startsWith('/9j/'))
              return error(400, 'invalid_feedback_image');
            const buffer = Buffer.from(data, 'base64');
            if (buffer.toString('base64') !== data) return error(400, 'invalid_feedback_image');
            try {
              // Only forward re-encoded pixels. Discard metadata and any trailing data.
              image = await sharp(buffer, { limitInputPixels: 2048 * 2048, failOn: 'warning' })
                .rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
                .jpeg({ quality: 86 }).toBuffer();
            } catch {
              return error(400, 'invalid_feedback_image');
            }
          }
          const report = {
            image,
            kind,
            title: title.trim(),
            message: message.trim(),
            version,
            email: auth.user.email,
          };
          db.addFeedback(auth.user.id, report);
          try {
            await mailer.send({ kind: 'feedback', report });
            return result(201, { ok: true, emailed: true });
          } catch {
            console.warn('Feedback saved but email delivery failed.');
            return result(201, { ok: true, emailed: false });
          }
        }
        if (op === 'delete-account') {
          if (body.confirmation !== 'DELETE') return error(400, 'confirmation');
          if (!db.deleteAccount(auth.user.id)) return error(401, 'session');
          // The Android browser can withdraw Google consent without putting a user ID in the URL.
          const deleted = { ok: true };
          if (clientId && auth.user.google_sub) {
            const code = randomBytes(32).toString('hex');
            const key = tokenHash(code);
            unlinkCodes.set(key, { sub: auth.user.google_sub, expires: Date.now() + 120000 });
            setTimeout(() => unlinkCodes.delete(key), 120000).unref();
            deleted.unlinkCode = code;
          }
          return result(200, deleted, { 'set-cookie': cookie('', 0) });
        }
        if (op === 'logout') {
          const raw = readCookie(req);
          if (raw) db.removeSession(tokenHash(raw));
          return result(200, { ok: true }, { 'set-cookie': cookie('', 0) });
        }
        if (op === 'username') {
          const username = normalizeUsername(body.username);
          if (!username)
            return error(400, 'username');
          return result(200, {
            ok: true,
            user: publicUser(db.setUsername(auth.user.id, username)),
          });
        }
        const hash = idOf(body.code);
        if (!hash) return error(400, 'code');
        if (storage.sync.probe(hash) === null) {
          const legacy = await storage.store('deckhand-sync').get(hash);
          if (legacy?.keys) storage.sync.migrate(hash, legacy);
        }
        return db.claimLegacy(hash, auth.user.id)
          ? result(200, { ok: true })
          : error(400, 'legacy_unavailable');
      }
      if (op === 'verify' || op === 'reset') {
        if (!tokenValid(body.token)) return error(400, 'invalid_link');
        if (op === 'reset' && !validPassword(body.password)) return error(400, 'password');
        if (!db.token(tokenHash(body.token), op, Date.now())) return error(400, 'invalid_link');
        const password = op === 'reset' ? await hashPassword(body.password) : null;
        const ok = db.consumeToken(tokenHash(body.token), op, Date.now(), password);
        return ok
          ? result(200, { ok: true }, op === 'reset' ? { 'set-cookie': cookie('', 0) } : undefined)
          : error(400, 'invalid_link');
      }
      if (!['register', 'login', 'forgot', 'resend'].includes(op)) return error(400, 'op');
      const email = normalizeEmail(body.email);
      if (!email) return error(400, 'email');
      if (
        limited(
          'email:' + op + ':' + tokenHash(email),
          op === 'login' ? 10 : 3,
          op === 'login' ? 15 * 60000 : hour,
        )
      )
        return error(429, 'rate_limited');
      if (op === 'login') {
        if (limited('login:' + ip, 30, 15 * 60000) || limited('login:global', 300, hour))
          return error(429, 'rate_limited');
        if (typeof body.password !== 'string' || Buffer.byteLength(body.password) > 512)
          return error(400, 'password');
        const user = db.byEmail(email);
        if (!(await verifyPassword(body.password, user?.password_hash || undefined)) || !user)
          return error(401, 'credentials');
        if (!user.verified_at) return error(403, 'email_unverified');
        return signIn(req, user);
      }
      if (!ready) return error(503, 'email_not_configured');
      if (limited('mail:' + ip, 12, hour) || limited('mail:global', 80, day))
        return error(429, 'rate_limited');
      let user = db.byEmail(email);
      if (op === 'register') {
        const username = normalizeUsername(body.username);
        if (!username) return error(400, 'username');
        if (!validPassword(body.password)) return error(400, 'password');
        if (limited('register:global', 40, day)) return error(429, 'rate_limited');
        const hash = await hashPassword(body.password);
        if (!user) user = db.create(email, hash, Date.now(), username) || db.byEmail(email);
      }
      if (user && (op === 'forgot' || !user.verified_at))
        sendLink(user, op === 'forgot' ? 'reset' : 'verify');
      // Email is delivered asynchronously so SMTP/provider timing never reveals
      // whether an address is registered. Both cases return the same response.
      return result(202, {
        ok: true,
        message: 'If this email can receive a link, check your inbox and spam folder.',
      });
    },
  };
}
