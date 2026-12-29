// Per-workspace outbox. Never include a library record, exception message or URL.
let syncReportQueue;
let syncReportSending = false;
let syncReportRetryAt = 0;
const syncReportSent = new Map();
const syncStorageOrigins = new WeakMap();

// IndexedDB can reject with a stackless DOMException. Capture the read/write
// site while the async callers are still on the stack, keeping the error intact.
async function syncStorageOperation(task) {
  try {
    return await task;
  } catch (error) {
    if (error instanceof DOMException) syncStorageOrigins.set(error, new Error().stack);
    throw error;
  }
}

function syncReportStack(error) {
  function frames(stack) {
    const result = [];
    for (const raw of String(stack || '').split('\n').slice(0, 24)) {
      // Chrome and Firefox/Safari use different separators before the script URL.
      const m = raw.match(/^\s*(?:at (?:async )?)?([\w.$]{0,100})(?: \(|@)?https?:\/\/[^?#\s]*\/([\w.-]{1,80}\.m?js)(?:\?[^)\s]*)?:(\d{1,8}:\d{1,7})\)?$/);
      if (m) result.push((m[1] || 'anonymous') + ' (' + m[2] + ':' + m[3] + ')');
    }
    return result.slice(0, 16).join('\n');
  }
  return frames(error.stack) || frames(syncStorageOrigins.get(error)) || frames(new Error().stack);
}

function syncReportSave() {
  try {
    const key = LS_PREFIX + 'syncDiagnostics';
    if (syncReportQueue.length) nativeStorageSet.call(localStorage, key, JSON.stringify(syncReportQueue));
    else _lsDelRaw.call(localStorage, key);
  } catch { /* Still deliver directly when storage is full. */ }
}

async function syncReportDrain(linked) {
  const valid = () => ACCOUNT_OWNER && ACCOUNT_OWNER === linked.accountId &&
    accountSession?.user?.id === ACCOUNT_OWNER && accountSession.csrf && accountWorkspaceCurrent();
  if (syncReportSending || Date.now() < syncReportRetryAt || !valid() || navigator.onLine === false) return;
  syncReportSending = true;
  try {
    while (syncReportQueue.length && valid()) {
      const report = syncReportQueue[0];
      const response = await fetch('/api/sync-report', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: { 'content-type': 'application/json', 'x-csrf-token': accountSession.csrf },
        body: JSON.stringify(report), signal: AbortSignal.timeout(12000),
      });
      if (![202, 400, 413].includes(response.status)) throw new Error('deferred');
      syncReportQueue = syncReportQueue.filter(item => item !== report);
      syncReportSave();
    }
  } catch {
    syncReportRetryAt = Date.now() + 60000;
  } finally {
    syncReportSending = false;
  }
}

function syncReport(linked, error, stage, pending) {
  try {
    if (!syncReportQueue) {
      let saved;
      try { saved = JSON.parse(localStorage.getItem(LS_PREFIX + 'syncDiagnostics')); } catch {}
      syncReportQueue = Array.isArray(saved) ? saved.slice(-6) : [];
    }
    const now = Date.now();
    const active = syncReportQueue.filter(item => item?.at > now - 86400000 && item.at <= now);
    if (active.length !== syncReportQueue.length) {
      syncReportQueue = active;
      syncReportSave();
    }
    if (error) {
      const code = error.name === 'QuotaExceededError' ? 'local_quota' :
        error.name === 'AbortError' ? 'sync_timeout' : error.message;
      let reason = 'sync_failed';
      if (/^(local_quota|collection_storage|sync_timeout|sync_response|revision|change|size|pagination|server|store|request|code_not_found|csrf|signin_required)$/.test(code))
        reason = code;
      else if (/^Invalid (collection( card| history)?|binder|folders|settings|saved games?)$/.test(code))
        reason = code.toLowerCase().replaceAll(' ', '_');
      else if (error.name === 'TypeError' && ['probe','upload','download'].includes(stage))
        reason = 'network';
      else if (error.status >= 500) reason = 'server';
      else if (stage === 'persist' || stage === 'load') reason = 'local_storage';
      const report = {
        platform: 'web', version: APP_VERSION, operation: stage === 'probe' ? 'probe' : 'sync',
        stage, reason, pending, revision: linked.rev || 0, at: now,
        type: /^[\w.]{1,80}Error$/.test(error.name) ? error.name : 'Error',
        status: error.status || 0, trace: syncReportStack(error),
        ref: /^[0-9a-f-]{36}$/.test(error.ref) ? error.ref : undefined,
      };
      const key = [stage, reason, report.type, report.status].join('/');
      if (!(syncReportSent.get(key) > now - 3600000)) {
        syncReportSent.set(key, now);
        syncReportQueue.push(report);
        syncReportQueue = syncReportQueue.slice(-6);
        syncReportSave();
      }
    }
    if (syncReportQueue.length) void syncReportDrain(linked).catch(() => {});
  } catch { /* Diagnostics cannot block sync or replace the original error. */ }
}
