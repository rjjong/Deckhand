// pages / settings / backup

function backupPayload() {
  // FULL backup: every piece of app data on this device -- decks, folders,
  // collection, settings, mode, learned catalogs -- as the complete set of

  // files stay readable by earlier versions.
  const ls = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (
        k &&
        k.indexOf(LS_PREFIX) === 0 &&
        k !== LS_PREFIX + 'syncState' &&
        k !== LS_PREFIX + 'syncMeta' &&
        k !== LS_PREFIX + 'workspaceReady' &&
        k !== LS_PREFIX + 'migrationNotice'
      )
        ls['admiral_app:' + k.slice(LS_PREFIX.length)] = localStorage.getItem(k);
    }
  } catch (e) {}
  // Decks live in IndexedDB: written into the same key layout, so the file
  // restores on this version and on older ones alike.
  (state.decksIndex || []).forEach((d) => {
    try {
      const c = {};
      Object.keys(d).forEach((k) => {
        if (k !== '_saveStatus') c[k] = d[k];
      });
      ls['admiral_app:deck:' + d.id] = JSON.stringify(slimDeckForSave(c));
    } catch (e) {}
  });
  ls['admiral_app:lastBackup'] = String(Date.now());
  return {
    app: 'deckhand',
    v: 2,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    decks: state.decksIndex.map((d) => {
      const c = {};
      Object.keys(d).forEach((k) => {
        if (k !== '_saveStatus') c[k] = d[k];
      });
      return c;
    }),
    folders: state.folders || [],
    globalTags: (state.globalTags = state.globalTags || loadGlobalTags()),
    ls,
  };
}

function bkN(n, one, many) {
  return n + ' ' + (n === 1 ? one : many);
}

function backupFileName(compressed) {
  return (
    'deckhand-backup-' + new Date().toISOString().slice(0, 10) + (compressed ? '.bak' : '.json')
  );
}

function backupStats() {
  const nDecks = (state.decksIndex || []).length;
  const nCards = ((state.collection && state.collection.items) || []).reduce(
    (a, it) => a + (it.qty || 1),
    0,
  );
  return { nDecks, nCards };
}

function backupMarkDone() {
  try {
    localStorage.setItem(LS_PREFIX + 'lastBackup', String(Date.now()));
    localStorage.removeItem(LS_PREFIX + 'backupSnooze');
  } catch (e) {}
  const l = document.getElementById('lastBackupLine');
  if (l) l.textContent = backupAgeLabel();
  paintBackupReminder();
}

function backupAgeLabel() {
  let last = 0;
  try {
    last = parseInt(localStorage.getItem(LS_PREFIX + 'lastBackup') || '0', 10);
  } catch (e) {}
  if (!last) return 'No backup made yet';
  const d = new Date(last),
    days = Math.floor((Date.now() - last) / 86400000);
  const when = d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return 'Last backup: ' + when + (days >= 1 ? ` (${days} d ago)` : '');
}

// Keep the portable JSON payload intact inside gzip. Never emit a compressed
// backup larger than the restore limit, even on a device with more memory.
const MAX_BACKUP_EXPANDED = 256 * 1024 * 1024;

async function backupFileBlob(json) {
  const plain = new Blob([json], { type: 'application/json' });
  if (plain.size > MAX_BACKUP_EXPANDED || !window.CompressionStream || !window.DecompressionStream)
    return plain;
  const stream = plain.stream().pipeThrough(new CompressionStream('gzip'));
  const compressed = await new Response(stream).blob();
  return compressed.slice(0, compressed.size, 'application/octet-stream');
}

async function backupDownload(event) {
  const button = event?.currentTarget;
  if (button) button.disabled = true;
  try {
    const st = backupStats();
    const blob = await backupFileBlob(JSON.stringify(backupPayload()));
    const compressed = blob.type !== 'application/json';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = backupFileName(compressed);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    backupMarkDone();
    toast(
      `${compressed ? 'Compressed' : 'JSON'} backup saved — ${bkN(st.nDecks, 'deck', 'decks')} and ${bkN(st.nCards, 'card', 'cards')} in one file.`,
    );
  } catch {
    toast('Could not create the backup. Please try again.');
  } finally {
    if (button) button.disabled = false;
  }
}

async function readBackupFile(file) {
  const header = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (header[0] !== 0x1f || header[1] !== 0x8b) return JSON.parse(await file.text());
  if (!window.DecompressionStream) throw new Error('unsupported_compression');
  let size = 0;
  const limit = new TransformStream({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > MAX_BACKUP_EXPANDED) throw new Error('backup_size');
      controller.enqueue(chunk);
    },
  });
  const stream = file.stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(limit);
  return new Response(stream).json();
}

async function restoreFromFile(file, beforeRestore) {
  let payload;
  try {
    payload = await readBackupFile(file);
  } catch (e) {
    toast(
      e.message === 'unsupported_compression'
        ? 'Open this compressed backup in a newer browser.'
        : e.message === 'backup_size'
          ? 'This backup expands beyond 256 MB. Extract it as gzip and restore the JSON file.'
          : 'Could not read the backup. Choose a valid Deckhand .bak or .json file.',
    );
    return;
  }
  if (payload && payload.ls && typeof payload.ls === 'object' && !Array.isArray(payload.ls)) {
    // Backup files use the original portable key layout, never an account's
    // local namespace or session credentials. Restore into the current space.
    const portable = {};
    for (const [key, value] of Object.entries(payload.ls)) {
      if (!key.startsWith('admiral_app:')) continue;
      const name = key.slice('admiral_app:'.length);
      if (['syncState', 'syncMeta', 'workspaceReady', 'migrationNotice'].includes(name)) continue;
      portable[LS_PREFIX + name] = value;
    }
    payload.ls = portable;
    // Full backup: replace this device's app data wholesale, then reboot the
    // app so every screen rebuilds from the restored storage.
    const keys = Object.keys(payload.ls).filter((k) => k.indexOf(LS_PREFIX) === 0);

    if (!keys.length) {
      toast('That backup file looks empty.');
      return;
    }
    const when = payload.exportedAt
      ? new Date(payload.exportedAt).toLocaleString('en-GB')
      : 'an unknown date';
    const nDecks = keys.filter((k) => k.indexOf(LS_PREFIX + 'deck:') === 0).length;
    let nCards = 0;
    try {
      const col = JSON.parse(payload.ls[LS_PREFIX + 'collection'] || 'null');
      nCards = ((col && col.items) || []).reduce((a, it) => a + (it.qty || 1), 0);
    } catch (e) {}
    const okFull = await new Promise((res) =>
      openInAppConfirm(
        `Full backup from ${when} — ${bkN(nDecks, 'deck', 'decks')} and ${bkN(nCards, 'card', 'cards')}, plus binders and settings.\n\nRestoring REPLACES everything currently in this app on this device.${ACCOUNT_OWNER ? ' Restored records will sync to your account; cloud-only records are retained.' : ''}`,
        res,
        { danger: true, ok: trS('Restore'), must: true },
      ),
    );
    if (!okFull) return;
    await beforeRestore?.();
    const deckKeys = keys.filter((key) => key.startsWith(LS_PREFIX + 'deck:'));
    const previousLink = syncState();
    _syncGeneration++;
    clearTimeout(_syncTimer);
    _syncController?.abort();
    state._syncSt = null;
    _syncQuiet++;
    try {
      await syncFlushDecks();
      const db = await deckDbOpen();
      if (!accountWorkspaceCurrent()) throw new Error('workspace');
      const restored = Object.fromEntries(
        keys
          .filter((key) => !db || !key.startsWith(LS_PREFIX + 'deck:'))
          .map((key) => [key, portable[key]]),
      );
      const values = {};
      for (const key of deckKeys) {
        const deck = JSON.parse(portable[key]);
        if (!deck || !Array.isArray(deck.cards)) throw new Error('invalid_backup');
        values[key.slice(LS_PREFIX.length)] = portable[key];
      }
      if (ACCOUNT_OWNER) {
        for (const source of SYNC_SOURCES)
          Object.assign(values, syncProjectStorage(source, portable[LS_PREFIX + source]));
        const restoredAt = Object.values(syncMeta()).reduce(
          (latest, entry) => Math.max(latest, (entry.t || 0) + 1),
          Math.max(Date.now(), _syncClock + 1),
        );
        const meta = Object.fromEntries(Object.keys(values).map((key) => [key, { t: restoredAt }]));
        restored[LS_PREFIX + 'workspaceReady'] = '1';
        restored[LS_PREFIX + 'syncMeta'] = JSON.stringify(meta);
        restored[LS_PREFIX + 'syncState'] = JSON.stringify({
          protocol: 2,
          accountId: ACCOUNT_OWNER,
          email: accountSession?.user?.email || '',
          rev: 0,
          sent: {},
          last: 0,
        });
      }
      // Snapshot the original bytes so rollback needs no extra quota. Replace
      // IndexedDB last, keeping its clear and all inserts in one transaction.
      const prior = new Map();
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(LS_PREFIX)) prior.set(key, nativeStorageGet.call(localStorage, key));
      }
      try {
        for (const key of prior.keys()) _lsDelRaw.call(localStorage, key);
        for (const [key, value] of Object.entries(restored))
          _lsSetRaw.call(localStorage, key, value);
        if (db)
          await replaceDeckStore(
            db,
            deckKeys.map((key) => [key, portable[key]]),
          );
      } catch (error) {
        for (const key of Object.keys(restored)) _lsDelRaw.call(localStorage, key);
        for (const [key, value] of prior) nativeStorageSet.call(localStorage, key, value);
        throw error;
      }
    } catch (e) {
      state._syncSt = previousLink;
      if (previousLink) syncSoon();
      toast(
        e.name === 'QuotaExceededError'
          ? 'Not enough browser storage. Keep your backup and try restoring in a fresh browser profile.'
          : 'Restore failed. Check the backup and try again.',
      );
      return;
    } finally {
      _syncQuiet--;
    }
    location.reload();
    return;
  }
  const decks = Array.isArray(payload) ? payload : payload?.decks;
  if (!Array.isArray(decks) || !decks.length) {
    toast('No decks found in that file.');
    return;
  }
  const importedFolders =
    !Array.isArray(payload) && Array.isArray(payload.folders) ? payload.folders : [];
  const valid = decks.filter((d) => d && typeof d.name === 'string' && Array.isArray(d.cards));
  if (!valid.length) {
    toast("That file doesn't look like a Deckhand backup.");
    return;
  }
  const replace = state.decksIndex.length
    ? await new Promise((res) =>
        openInAppConfirm(
          `Restore ${valid.length} deck${valid.length > 1 ? 's' : ''} from this file.`,
          res,
          { must: true, ok: trS('Replace all'), cancel: trS('Add alongside') },
        ),
      )
    : true;
  // Both labeled actions import data. Closing with X must leave the library intact.
  if (replace === null) return;
  await beforeRestore?.();
  if (!Array.isArray(payload) && payload.globalTags && typeof payload.globalTags === 'object') {
    const g = ensureGlobalTags();
    Object.entries(payload.globalTags).forEach(([name, list]) => {
      const cur = g[name] || (g[name] = []);
      (Array.isArray(list) ? list : []).forEach((t) => {
        if (t && !cur.some((x) => x.toLowerCase() === String(t).toLowerCase())) cur.push(String(t));
      });
    });
    saveGlobalTags();
  }
  if (replace) {
    await Promise.all(state.decksIndex.map((x) => deleteDeckStorage(x.id)));
    state.decksIndex = [];
    state.activeDeckId = state.searchDeckId = state.inspireDeckId = null;
    state.folders = importedFolders.slice();
    saveFolders();
  } else if (importedFolders.length) {
    const have = new Set((state.folders || []).map((f) => f.id));
    importedFolders.forEach((f) => {
      if (!have.has(f.id)) state.folders.push(f);
    });
    saveFolders();
  }
  const existingIds = new Set(state.decksIndex.map((d) => d.id));
  for (const d of valid) {
    const deck = Object.assign(
      { maybeboard: [], tags: {}, primer: '', admiral: null, createdAt: Date.now() },
      d,
    );
    if (!deck.id || existingIds.has(deck.id)) deck.id = uid(); // avoid clobbering a deck we already have
    existingIds.add(deck.id);
    deck.updatedAt = deck.updatedAt || Date.now();
    delete deck._saveStatus;
    state.decksIndex.push(deck);
    await persistDeck(deck);
  }
  state.decksIndex.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  toast(`Restored ${valid.length} deck${valid.length > 1 ? 's' : ''}.`);
  switchPage('decks');
}

function accountBackupHtml() {
  return /* HTML */ `<section class="account-backups" aria-labelledby="accountBackupTitle">
    <h3 id="accountBackupTitle">Backups</h3>
    <p id="lastBackupLine" role="status">${escapeHtml(backupAgeLabel())}</p>
    <div class="account-backup-actions">
      <button type="button" class="ghost-btn" id="bkSave" aria-label="Download backup">
        ${inlIco('save')}Download
      </button>
      <button type="button" class="ghost-btn" id="restoreBtn" aria-label="Restore backup">
        ${inlIco('restore')}Restore
      </button>
    </div>
    <input
      type="file"
      id="restoreFile"
      accept=".bak,.json,application/json,application/octet-stream,application/gzip,text/plain"
      hidden
    />
  </section>`;
}

function wireAccountBackup(dialog, beforeRestore) {
  const restoreFile = dialog.querySelector('#restoreFile');
  if (!restoreFile) return;
  dialog.querySelector('#bkSave').addEventListener('click', backupDownload);
  dialog.querySelector('#restoreBtn').addEventListener('click', () => restoreFile.click());
  restoreFile.addEventListener('change', () => {
    const file = restoreFile.files[0];
    restoreFile.value = '';
    if (file) restoreFromFile(file, beforeRestore);
  });
}

function wireMenuTools() {
  document.getElementById('diagCopy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(state._inspoDiag, null, 2) +
          '\n\n— App v' +
          APP_VERSION +
          ' — network journal (newest last) —\n' +
          (_sfLog.length ? _sfLog.join('\n') : '(empty)') +
          '\nQueue: hi=' +
          _sfQ.hi.length +
          ' lo=' +
          _sfQ.lo.length +
          ' working=' +
          _sfWorking +
          ' beatAge=' +
          (Date.now() - _sfBeat) +
          'ms',
      );
      toast(trS('Copied.'));
    } catch (e) {
      // Clipboard can be denied — the text is selectable right above as a fallback.
      toast(trS('Could not copy — select the text above instead.'));
    }
  });
  ensureCmdrBans(!((state.cmdrBans || {}).names || []).length);
  document.getElementById('apkUpdBtn')?.addEventListener('click', () => openApkUpdateSheet());
  document.getElementById('draftRow')?.addEventListener('click', () => switchPage('draft'));
  document.getElementById('crRow')?.addEventListener('click', openCROverlay);
  document.getElementById('fullRulesToggle')?.addEventListener('click', () => {
    state.settingsFullRulesOpen = !state.settingsFullRulesOpen;
    document.getElementById('fullRulesBody').innerHTML = state.settingsFullRulesOpen
      ? rulesTextHtml()
      : '';
    document.getElementById('fullRulesToggle').textContent =
      (state.settingsFullRulesOpen ? '▾' : '▸') + ' Read the full rules — every mechanic in detail';
  });
  document.querySelectorAll('.ban-item').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const name = decodeURIComponent(btn.dataset.name);
      btn.disabled = true;
      const orig = btn.textContent;
      btn.textContent = 'Loading…';
      try {
        const res = await sfFetch(SF_BASE + '/cards/named?fuzzy=' + encodeURIComponent(name));
        if (res.ok) {
          const card = await res.json();
          showPreview(cardImageLarge(card), card.border_color === 'white');
        } else toast("Couldn't find that card on Scryfall.");
      } catch (e) {
        toast("Couldn't reach Scryfall.");
      }
      btn.disabled = false;
      btn.textContent = orig;
    });
  });
  document.querySelectorAll('[data-expand]').forEach((row) => {
    row.addEventListener('click', () => {
      const key = row.dataset.expand === 'rules' ? 'settingsRulesOpen' : 'settingsBanOpen';
      state[key] = !state[key];
      document
        .getElementById(row.dataset.expand === 'rules' ? 'rulesBody' : 'banBody')
        .classList.toggle('collapsed');
      if (
        row.dataset.expand === 'banlist' &&
        (!state.cmdrBans || !state.cmdrBans.names || !state.cmdrBans.names.length)
      )
        ensureCmdrBans(true);
    });
  });
  document.getElementById('apkBtn')?.addEventListener('click', async () => {
    const note = document.getElementById('apkNote');
    if (note && note.textContent && /\u2026$/.test(note.textContent)) return; // already checking

    if (note) note.textContent = 'Checking the file is there\u2026';
    let ok = false,
      ct = '';
    try {
      const r = await fetch('./Deckhand.apk', { method: 'HEAD', cache: 'no-store' });
      ok = r.ok;
      ct = r.headers.get('content-type') || '';
    } catch (e) {}
    if (!ok || /text\/html/i.test(ct)) {
      if (note)
        note.textContent =
          '\u26a0 The APK is not on the site yet \u2014 put Deckhand.apk in the repo root.';
      return;
    }
    if (note)
      note.textContent =
        'Download started \u2014 open the file and allow \u201cunknown apps\u201d once.';
    const a = document.createElement('a');
    a.href = './Deckhand.apk';
    a.download = 'Deckhand.apk';
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
}
