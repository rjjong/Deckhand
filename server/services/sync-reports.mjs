import { randomUUID } from 'node:crypto';

const operations = new Set(('read sync probe create add edit rename duplicate cover delete import bulk ' +
  'moveCollection removeCollection tag want createWantList editWantList deleteWantList saveGame ' +
  'logGame clearLifeHistory trade').split(' '));
const stages = new Set('load persist prepare read probe upload download apply write scan review trade'.split(' '));
const reasons = new Set(('local_quota collection_storage local_storage sync_timeout network sync_response ' +
  'invalid_collection invalid_collection_card invalid_collection_history invalid_binder invalid_folders ' +
  'invalid_settings invalid_saved_game invalid_saved_games ' +
  'sync_failed conflict revision change size pagination server store request code_not_found csrf ' +
  'signin_required session basic playing proxy virtual commander printing duplicate format missing ' +
  'catalog refresh stock card target quantity invalid rejected').split(' '));
const identifier = /^[A-Za-z_$][\w.$]{0,100}$/;
const version = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const frame = /^[\w.$]{1,120} \([\w.-]{1,80}\.(?:m?js|kt|java):\d{1,8}(?::\d{1,7})?\)$/;
const integer = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
const operation = op => operations.has(op) ? op : 'sync';

// Never retain exception messages, paths, request bodies, record keys or URL parameters.
function serverFrames(error) {
  const frames = [];
  for (const line of String(error?.stack || '').split('\n').slice(1, 16)) {
    const m = line.match(/^\s*at (?:async )?(?:([\w.$]+) \()?.*\/([\w.-]+\.m?js:\d+:\d+)\)?$/);
    if (m) frames.push((m[1] || 'anonymous') + ' (' + m[2] + ')');
  }
  return frames.join('\n');
}

function clientDetails(input) {
  if (!input || !['android','web'].includes(input.platform) ||
      !stages.has(input.stage) || typeof input.version !== 'string' || !version.test(input.version) ||
      typeof input.trace !== 'string' || input.trace.length > 5000 ||
      !integer(input.status,599) || !integer(input.pending,10000000) ||
      !integer(input.revision,Number.MAX_SAFE_INTEGER) || !integer(input.at,8640000000000000)) return null;
  return {
    platform: input.platform, version: input.version, operation: operation(input.operation),
    stage: input.stage, reason: reasons.has(input.reason) ? input.reason : 'sync_failed',
    type: typeof input.type === 'string' && identifier.test(input.type) ? input.type : 'Error',
    status: input.status, pending: input.pending, revision: input.revision, at: input.at,
    frames: input.trace.split('\n').filter(line => frame.test(line)).slice(0,20).join('\n'),
  };
}

function compose(client, server) {
  const {platform, version, stage, at, type} = client;
  const op = server?.operation || client.operation;
  const reason = server?.reason || client.reason;
  const status = server?.status || client.status;
  const title = platform + ' · ' + op + ' · ' + reason;
  const lines = [
    'Automatic sync bug report', '',
    'Occurred (UTC)  ' + new Date(at).toISOString(),
    'Source  ' + platform + (version ? ' ' + version : ''),
    'Operation  ' + op + ' / ' + stage,
    'Reason  ' + reason + (status ? ' (HTTP ' + status + ')' : ''),
  ];
  if (platform !== 'server') lines.push(
    'Library revision  ' + client.revision, 'Pending changes  ' + client.pending,
    '', 'Client stack trace (' + type + ')', client.frames || 'No stack frames available');
  if (server?.frames) lines.push('', 'Server stack trace', server.frames);
  return { signature: [platform,op,reason,status,type].join('/'), title, message: lines.join('\n') };
}

export function createSyncReports({ db, owner, mailer, now = Date.now }) {
  // A stale write can succeed on retry. Only attach the trace if the client
  // actually needs review. The opaque reference is bound to the signed-in user.
  const recent = new Map();
  let delivery;
  const recipient = () => {
    const account = owner && db.byId(owner);
    return account?.verified_at && mailer.ready ? account.email : null;
  };
  function capture(res, user, op, status, error) {
    if (!owner || !user || res.headersSent) return;
    try {
      if (recent.size >= 256) recent.delete(recent.keys().next().value);
      const ref = randomUUID();
      recent.set(ref, { user: user.id, at: now(), operation: operation(op), status,
        reason: reasons.has(error.message) ? error.message : status >= 500 ? 'server' : null,
        frames: serverFrames(error) });
      res.setHeader('x-deckhand-sync-ref',ref);
    } catch { /* Reporting must never change the result of a sync. */ }
  }
  async function drain() {
    if (!owner) return;
    // Also cover unhandled server failures from older clients.
    for (const [ref, failure] of recent) {
      if (!failure.reported && failure.status >= 500 && now() - failure.at >= 30000) {
        if (!db.byId(failure.user)) { recent.delete(ref); continue; }
        db.queueSyncReport(failure.user, compose({platform:'server',stage:'request',at:failure.at,
          reason:'server',type:'Error'},failure),now());
        failure.reported = true;
      }
      if (now() - failure.at >= 300000) recent.delete(ref);
    }
    for (let report; (report = db.nextSyncReport(now()));) {
      const to = recipient();
      if (!to) return;
      try {
        await mailer.send({ kind: 'sync-report', to, report });
      } catch {
        db.finishSyncReport(report.id, now() + Math.min(3600000, 60000 * 2 ** report.attempts));
        continue;
      }
      db.finishSyncReport(report.id);
    }
  }
  function flush() {
    delivery ??= drain().catch(() => console.warn('Sync diagnostics delivery deferred.'))
      .finally(() => { delivery = null; });
    return delivery;
  }
  function submit(user, input) {
    const details = clientDetails(input);
    if (!details) return 400;
    if (!recipient()) return 503;
    const failure = recent.get(input.ref);
    const server = failure?.user === user.id && now() - failure.at < 300000 ? failure : null;
    if (server?.reported) return 202;
    const queued = db.queueSyncReport(user.id, compose(details,server),now());
    if (server) server.reported = true;
    if (queued) void flush();
    return 202;
  }
  return { capture, submit, flush };
}
