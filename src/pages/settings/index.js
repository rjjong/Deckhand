// pages / settings / index

function settingsPageHtml() {
  const desktop = cardPanelEnabled();
  return /* HTML */ `<main class="hub-page settings-page">
    <section class="hub-intro">
      <span class="hub-eyebrow">YOUR PREFERENCES</span>
      <h1>Make it yours.</h1>
      <p>Manage your account, backups, and app preferences.</p>
    </section>
    ${desktop ? menuDownloadHtml() + menuNoticesHtml() : ''} ${menuToolsHtml(true)} ${desktop ? menuFooterHtml() : ''}
  </main>`;
}

function wireSettingsPage() {
  if (cardPanelEnabled()) wireMenuExtras();
  wireSettingsCategory(
    'personalizationRow',
    'Personalization',
    () =>
      settingsGroupHtml('Startup page', startupSettingsFieldsHtml()) +
      settingsGroupHtml('Color scheme', colorSchemeSettingsFieldsHtml()),
    (dialog) => {
      wireStartupSettings(dialog);
      wireColorSchemeSettings(dialog);
    },
  );
  wireSettingsCategory(
    'scannerSettingsRow',
    'Card scanner',
    () =>
      `<div id="scannerSettingsBody" class="scanner-settings">${scannerSettingsFieldsHtml()}</div>`,
    wireScannerSettings,
  );
  wireSettingsCategory(
    'lifeTrackerSettingsRow',
    'Life Tracker',
    () =>
      settingsGroupHtml('Dice theme', lifeDiceThemeFieldsHtml()) +
      settingsGroupHtml('Turn timer', lifeTurnSettingsFieldsHtml()) +
      settingsGroupHtml(
        'History',
        menuCardHtml('clearLifeHistoryRow', ICONS.trash, 'Clear history', ''),
      ),
    (dialog) => {
      wireLifeDiceTheme(dialog);
      wireLifeTurnSettings(dialog);
      wireLifeHistorySettings(dialog);
    },
  );
  wireSettingsCategory(
    'collectionSettingsRow',
    'Collection',
    () =>
      settingsGroupHtml('Display', collectionSettingsFieldsHtml()) +
      settingsGroupHtml('Trade history', tradeHistorySettingsHtml()),
    (dialog) => {
      wireCollectionSettings(dialog);
      wireTradeHistorySettings(dialog);
    },
  );
  wireSettingsCategory(
    'notificationsRow',
    'Notifications',
    () =>
      `<div class="notice-options">
        <label class="scanner-setting-toggle">
          <span>App updates</span>
          <input type="checkbox" id="showUpdateNotices" ${state.hideUpdateNotices ? '' : 'checked'}>
        </label>
        <p>Daily at 13:00 · Amsterdam time</p>
        ${spoilerNoticeFieldsHtml()}
        ${groupAccount() ?
          (window.Notification?.permission === 'granted' ? '' : '<button type="button" class="ghost-btn" id="pgEnableDevice">Enable device notifications</button>') +
          Object.entries(playgroupNotices).map(([key,label]) =>
          `<label class="scanner-setting-toggle"><span>${label}</span>
          <input type="checkbox" data-pg-notice="${key}" ${enabledSocialNotices().includes(key)?'checked':''}></label>`).join('') : ''}
      </div>`,
    (dialog) => {
      dialog.querySelector('#showUpdateNotices').addEventListener('change', (event) => {
        state.hideUpdateNotices = !event.target.checked;
        persistSettings();
        if (state.hideUpdateNotices) document.getElementById('pwaUpdate')?.remove();
        else if (pwaUpdateBuild) showPwaUpdate();
      });
      wireSpoilerNoticeSettings(dialog);
      dialog.querySelector('#pgEnableDevice')?.addEventListener('click', async () => {
        if (!window.PushManager || !await requestDeviceNotificationPermission())
          return toast('Enable device notifications for Deckhand first.');
        await syncDailyPush();
        if (enabledSocialNotices().length && !registeredPayload)
          return toast('Could not register this device. Check your connection.');
        dialog.querySelector('#pgEnableDevice')?.remove();
      });
      dialog.querySelectorAll('[data-pg-notice]').forEach(input => {
        input.onchange = async () => {
          if (input.checked && (!window.PushManager || !await requestDeviceNotificationPermission())) {
            input.checked = false;
            return toast('Enable device notifications for Deckhand first.');
          }
          if (!groupAccount()) return;
          if (input.checked) dialog.querySelector('#pgEnableDevice')?.remove();
          localStorage.setItem('pg-notice:'+ACCOUNT_OWNER+':'+input.dataset.pgNotice,input.checked?'1':'0');
          await syncDailyPush();
          if (input.checked && !registeredPayload) toast('Could not register this device. Check your connection.');
        };
      });
    },
  );
  wireSettingsCategory('settingsFeedbackRow', 'Bug report & feedback', feedbackHtml, wireFeedback);
  document.getElementById('settingsChangelogRow')?.addEventListener('click', openSettingsChangelog);
}

function canSendFeedback() {
  return !!ACCOUNT_OWNER && accountSession?.user.id === ACCOUNT_OWNER && accountWorkspaceCurrent();
}

function feedbackHtml() {
  return `<form id="feedbackForm">
    <label for="feedbackKind">What would you like to send?</label>
    <select id="feedbackKind" name="kind">
      <option value="bug">Bug report</option>
      <option value="feedback">Feedback</option>
    </select>
    <label for="feedbackTitle">Title</label>
    <input id="feedbackTitle" name="title" type="text" required maxlength="120" placeholder="Brief summary" />
    <label for="feedbackMessage">Message</label>
    <textarea id="feedbackMessage" name="message" rows="4" required maxlength="2000"></textarea>
    <label for="feedbackImage">Screenshot or photo (optional)</label>
    <input id="feedbackImage" type="file" accept="image/*">
    <div id="feedbackPreview" hidden>
      <img alt="Attached image">
      <button type="button" class="ghost-btn">Remove image</button>
      <small>Check the image for private information before sending it to support.</small>
    </div>
    <small>Emailed to support@mtgdeckhand.com with your account email and app version ${escapeHtml(APP_VERSION)}. Leave out passwords and private information.</small>
    <div role="status"></div>
  </form>`;
}

function wireFeedback(dialog) {
  const form = dialog.querySelector('#feedbackForm');
  const status = form.querySelector('[role="status"]');
  const { kind, title, message } = form.elements;
  enhanceSelects(form);
  const kindButton = form.querySelector('.nsel-btn');
  const cancel = dialog.querySelector('.settings-category-done');
  cancel.textContent = 'Cancel';
  const send = document.createElement('button');
  send.type = 'submit';
  send.setAttribute('form', form.id);
  send.className = 'primary-btn dialog-primary';
  send.textContent = 'Send';
  cancel.after(send);
  const picker = form.querySelector('#feedbackImage');
  const preview = form.querySelector('#feedbackPreview');
  const image = preview.querySelector('img');
  function clearImage() {
    picker.value = '';
    image.removeAttribute('src');
    preview.hidden = true;
  }
  preview.querySelector('button').onclick = clearImage;
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return clearImage();
    picker.disabled = send.disabled = true;
    status.textContent = 'Preparing image…';
    preview.hidden = true;
    let bitmap;
    try {
      if (file.size > 25 * 1024 * 1024) throw Error();
      bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [.86, .7, .55]) {
        const url = canvas.toDataURL('image/jpeg', quality);
        if (url.startsWith('data:image/jpeg;base64,') && url.length <= 2097152 + 23) {
          image.src = url;
          preview.hidden = false;
          status.textContent = '';
          return;
        }
      }
      throw Error();
    } catch {
      clearImage();
      status.textContent = 'Could not attach this image. Try a smaller screenshot or photo.';
    } finally {
      bitmap?.close();
      picker.disabled = send.disabled = false;
    }
  };
  kind.onchange = () => {
    message.placeholder =
      kind.value === 'bug'
        ? 'What did you do, what happened, and what did you expect?'
        : 'What would you like to see improved?';
  };
  kind.onchange();
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (send.disabled) return;
    if (!title.value.trim()) {
      status.textContent = 'Enter a title first.';
      title.focus();
      return;
    }
    if (!message.value.trim()) {
      status.textContent = 'Enter a message first.';
      message.focus();
      return;
    }
    picker.disabled = preview.querySelector('button').disabled = true;
    send.disabled = kindButton.disabled = kind.disabled = title.disabled = message.disabled = true;
    status.textContent = 'Sending…';
    try {
      if (!canSendFeedback()) throw new Error('signin_required');
      const result = await accountCall({
        op: 'feedback',
        ...(!preview.hidden ? {image: image.src.split(',')[1]} : {}),
        title: title.value.trim(),
        kind: kind.value,
        message: message.value.trim(),
        version: APP_VERSION,
      });
      if (dialog.isConnected && !dialog.classList.contains('closing')) cancel.click();
      if (!result.emailed)
        return toast('Report saved on Deckhand, but the support email could not be sent.');
      toast(kind.value === 'bug' ? 'Bug report sent. Thank you!' : 'Feedback sent. Thank you!');
    } catch (error) {
      picker.disabled = preview.querySelector('button').disabled = false;
      send.disabled = kindButton.disabled = kind.disabled = title.disabled = message.disabled = false;
      status.textContent = ['signin_required', 'csrf', 'rate_limited'].includes(error.message)
        ? accountErrorMessage(error)
        : 'Could not send your message. Please try again.';
    }
  };
}

function settingsGroupHtml(title, fields) {
  return `<section class="settings-category-group"><h3>${escapeHtml(title)}</h3>${fields}</section>`;
}

function confirmSettingsClear(dialog, row, title, description, clear, ok = 'Clear history') {
  dialog.inert = true;
  openInAppConfirm(
    description,
    (ok) => {
      dialog.inert = false;
      if (ok) clear();
      const focus = row.disabled ? dialog.querySelector('.settings-category-done') : row;
      focus.focus({ preventScroll: true });
    },
    { title, ok, danger: true },
  );
}

function wireLifeHistorySettings(dialog) {
  const row = dialog.querySelector('#clearLifeHistoryRow');
  const paint = () => {
    row.disabled = !lifeHasHistory();
    row.querySelector('.l2').textContent = row.disabled
      ? 'No events recorded'
      : 'Clear events from your current and saved games';
  };
  paint();
  row.addEventListener('click', () => {
    confirmSettingsClear(
      dialog,
      row,
      'Clear Life Tracker history',
      'Clear the event history for your current and saved games? This keeps your game saves, scores, and counters.',
      () => {
        if (clearLifeHistory()) {
          paint();
          toast('Life Tracker history cleared.');
        }
      },
    );
  });
}

function wireSettingsCategory(id, title, fieldsHtml, wireFields) {
  const row = document.getElementById(id);
  row.setAttribute('aria-haspopup', 'dialog');
  row.addEventListener('click', () => {
    if (reusableDialog('settingsCategoryDialog')) return;
    const dialog = document.createElement('div');
    dialog.id = 'settingsCategoryDialog';
    dialog.className = 'deckpick-scrim card-transfer-backdrop';
    dialog.innerHTML = cardTransferDialogHtml(
      title,
      '',
      fieldsHtml(),
      '<button type="button" class="ghost-btn dialog-secondary settings-category-done">Done</button>',
    );
    const background = [
      ...document.querySelectorAll('#root, body > .workspace-tool-overlay'),
    ].filter((element) => !element.inert);
    background.forEach((element) => {
      element.inert = true;
    });
    brSheetOpen(dialog, 'settings-category', () => {
      background.forEach((element) => {
        element.inert = false;
      });
      (row.isConnected ? row : document.getElementById(id))?.focus({ preventScroll: true });
    });
    wireFields(dialog);
    dialog.querySelector('.settings-category-done').addEventListener('click', closeTopOverlay);
    wireCardTransferDialog(dialog);
  });
}

/* ---------------- SETTINGS PAGE ---------------- */

// Native bridge downloads, when available, use this installation's address.
const DECKHAND_SITE = new URL('./', location.href).href;

/* ---- The Android app keeps itself current ----
   APK_LATEST is the Deckhand.apk that sits next to this page on the site:
   raise it whenever a new APK goes into the repo. Inside an older app the
   page offers the update once (again after three days if put off): from APK
   4.3 the app downloads it and opens Android's installer itself; an older
   app hands the download to the browser. Android always asks the person to
   confirm, and the same signature means every deck and card stays. */
const APK_LATEST = '1.0';

/* The APK line restarted at 1.0 too (it was 3.0 ... 5.0). An app from the old
   line is always older than any app from the new one. */
function apkCmp(a, b) {
  const line = (v) => (+String(v || '0').split('.')[0] >= 3 ? 0 : 1);
  const la = line(a),
    lb = line(b);
  if (la !== lb) return la < lb ? -1 : 1;
  return apkVerCmp(a, b);
}

function apkVerCmp(a, b) {
  const x = String(a || '0')
      .split('.')
      .map(Number),
    y = String(b || '0')
      .split('.')
      .map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

// The installed Android app's version, or null in a plain browser. Apps from
// before 4.3 do not say it, so their features give them away.
function apkInstalled() {
  try {
    const n = window.DeckhandNotify;
    if (!n) return null;
    if (typeof n.appVersion === 'function') {
      const v = String(n.appVersion() || '');
      if (v) return v;
    }
    if (typeof n.setPriceWatch === 'function') return '4.2';
    if (window.DeckhandExport && typeof window.DeckhandExport.share === 'function') return '4.1';
    if (typeof n.markSpoilersSeen === 'function') return '4.0';
    return '3.0';
  } catch (e) {
    return null;
  }
}

function apkOutdated() {
  const v = apkInstalled();
  return !!(v && apkCmp(v, APK_LATEST) < 0);
}

function apkUpdateNow() {
  const url = DECKHAND_SITE + 'Deckhand.apk?v=' + APK_LATEST;
  const n = window.DeckhandNotify;
  if (n && typeof n.installUpdate === 'function') {
    n.installUpdate(url);
    return 'self';
  }
  // An older app: the page asks for the file, the app hands the download to
  // the browser, and the browser saves it -- tap it there to install.
  toast('Your browser downloads the new app. Tap the download, then Install.');
  try {
    location.href = url;
  } catch (e) {}
  return 'browser';
}

window.dhUpdateState = function (st) {
  const M = {
    downloading: 'Downloading the new app…',
    permission: 'Allow Deckhand to install apps, then come back.',
    installing: 'Confirm the install on Android\u2019s screen.',
    error: 'Download failed — try again later.',
  };
  if (M[st]) toast(M[st]);
};

function openApkUpdateSheet() {
  const cur = apkInstalled();
  if (!cur) return;
  document.getElementById('apkSheet')?.remove();
  const self = !!(
    window.DeckhandNotify && typeof window.DeckhandNotify.installUpdate === 'function'
  );
  const el = document.createElement('div');
  el.className = 'deckpick-scrim';
  el.id = 'apkSheet';
  el.style.zIndex = 215;
  el.style.alignItems = 'flex-end';
  // column-reverse sheet: Install at the foot, by the thumb.
  el.innerHTML = /* HTML */ `<div class="deckpick br-sheet apk-sheet">
    <div class="br-actions">
      <button type="button" class="primary-btn" id="apkNow">${'Install now'}</button>
      <button type="button" class="ghost-btn" id="apkLater">${'Later'}</button>
    </div>
    <div class="bk-hint">
      ${
        self
          ? 'The app downloads the new version and Android asks you to confirm.'
          : 'Your browser downloads the new version. Tap the download, then <b>Install</b>. Android may first ask whether the browser may install apps.'
      }
      ${' Your decks, collection and settings stay as they are.'}
    </div>
    <div class="br-title">
      <b>${inlIco('phone', 16)}${'New Android app'} — ${APK_LATEST}</b
      ><span
        >${`You have version ${escapeHtml(cur)}. New in ${APK_LATEST}: ${escapeHtml(((APK_NOTES[APK_LATEST] || {}).en || []).join(' · '))}.`}</span
      >
    </div>
  </div>`;
  let after = null;
  brSheetOpen(
    el,
    'apkSheet',
    () => {
      if (after) {
        const f = after;
        after = null;
        setTimeout(f, 0);
      }
    },
    true,
  );
  const close = () => brSheetClose('apkSheet');
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });
  el.querySelector('#apkLater').addEventListener('click', () => {
    try {
      localStorage.setItem(
        LS_PREFIX + 'apkSnooze',
        JSON.stringify({ v: APK_LATEST, t: Date.now() }),
      );
    } catch (e) {}
    close();
  });
  el.querySelector('#apkNow').addEventListener('click', () => {
    after = () => apkUpdateNow();
    close();
  });
}

// At start-up: once per new APK, again three days after "Later".
function apkUpdateCheck() {
  try {
    if (!apkOutdated()) return;
    let sz = null;
    try {
      sz = JSON.parse(localStorage.getItem(LS_PREFIX + 'apkSnooze') || 'null');
    } catch (e) {}
    if (sz && sz.v === APK_LATEST && Date.now() - (sz.t || 0) < 3 * 86400000) return;
    if (document.getElementById('inAppConfirm') || (state.overlayStack || []).length) return; // never on top of something
    openApkUpdateSheet();
  } catch (e) {}
}

function inAndroidApp() {
  try {
    return typeof window.DeckhandExport !== 'undefined';
  } catch (e) {
    return false;
  }
}

function ndFmtBtnHtml(f) {
  // The New! sits by the arrow, on the menu -- not by the chosen format's
  // name, where it would read as "Commander is new".
  return `${FMT_LABELS[f] || f} <span style="float:right;display:inline-flex;align-items:center;gap:2px;"><span style="opacity:0.6;margin-left:6px;">▾</span></span>`;
}

/* An icon inline with text: the app's line icons at text size, in the
   text's own ink -- never a coloured emoji. */
function inlIco(name, px) {
  return `<span class="inl-ico" style="--ii:${px || 15}px;">${ICONS[name] || ''}</span>`;
}

/* 1.36: a fold of an Extras tile floats over the tiles. One at a time; it
   sits above its tile when there is more room above, else below; a scrim
   behind it closes it on a tap (back closes it too, like every fold). The
   observer in wireSettingsPage calls this whenever a fold opens or shuts. */
function xtPlace(body) {
  const main = body.closest('main'),
    sec = body.parentElement;
  if (!main || !sec) return;
  // 1.37: every fold opens the same way -- a sheet over the tiles, its foot
  // just above the nav bar, as wide as the tiles, as tall as its content
  // (up to the title bar), with its tile's name on top.
  const l1 = sec.querySelector('.xt-tile .l1');
  if (l1) {
    const c = l1.cloneNode(true);
    c.querySelectorAll('.new-pill').forEach((x) => x.remove());
    body.dataset.xtTitle = c.textContent.replace(/\u00ad/g, '').trim();
  }
  let left = Infinity,
    right = -Infinity;
  main.querySelectorAll(':scope > .settings-section').forEach((x) => {
    const q = x.getBoundingClientRect();
    left = Math.min(left, q.left);
    right = Math.max(right, q.right);
  });
  const cap = document.querySelector('.page-cap'),
    nav = document.querySelector('.brand-banner');
  const topLim = cap ? Math.max(0, cap.getBoundingClientRect().bottom) : 0;
  const botLim = nav
    ? Math.min(window.innerHeight, nav.getBoundingClientRect().top)
    : window.innerHeight;
  const gap = 10;
  body.style.left = Math.round(left) + 'px';
  body.style.width = Math.round(right - left) + 'px';
  if (isDesk()) {
    body.style.top = Math.round(topLim + gap) + 'px';
    body.style.bottom = 'auto';
    body.style.maxHeight = Math.max(160, Math.round(window.innerHeight - topLim - 2 * gap)) + 'px';
    body.dataset.side = 'down';
    return;
  }
  body.style.top = 'auto';
  body.style.bottom = Math.round(window.innerHeight - botLim + gap) + 'px';
  body.style.maxHeight = Math.max(160, Math.round(botLim - topLim - 2 * gap)) + 'px';
  body.dataset.side = 'up';
}

function xtCloseAll() {
  document
    .querySelectorAll('main.xt-tiles > .settings-section > .xt-body:not([hidden])')
    .forEach((b) => foldSet(b, false));
}

function xtSync() {
  const main = document.querySelector('main.xt-tiles');
  if (!main) return;
  const open = Array.from(
    main.querySelectorAll(':scope > .settings-section > .xt-body:not([hidden])'),
  );
  if (open.length > 1) {
    let keep = null;
    for (let i = _folds.length - 1; i >= 0 && !keep; i--)
      if (open.indexOf(_folds[i].body) >= 0) keep = _folds[i].body;
    keep = keep || open[open.length - 1];
    open.forEach((b) => {
      if (b !== keep) foldSet(b, false);
    });
    return;
  }
  let scrim = main.querySelector(':scope > .xt-scrim');
  if (!open.length) {
    if (scrim) scrim.remove();
    return;
  }
  if (!scrim) {
    scrim = document.createElement('div');
    scrim.className = 'xt-scrim';
    scrim.addEventListener('click', (e) => {
      e.stopPropagation();
      xtCloseAll();
    });
    // position:fixed -- its place among the reversed tiles does not matter
    main.appendChild(scrim);
  }
  xtPlace(open[0]);
}

window.addEventListener('resize', () => {
  try {
    xtSync();
  } catch (e) {}
});

/* Extras: the folds that hold long reading (format rules, ban lists, About)
   open DOWNWARD and read top to bottom. Once open, the row moves up to sit
   just under the page title, so the text runs down the screen from there.
   1.36: a tile's fold floats instead -- nothing to move; inside a floating
   fold the fold itself scrolls the opened part to its top. */
function dropReveal(row) {
  if (row && row.classList && row.classList.contains('xt-tile')) return;
  const pop = row?.closest('main.xt-tiles .xt-body, .workspace-tool-overlay main');
  if (pop) {
    requestAnimationFrame(() => {
      try {
        pop.scrollTop += row.getBoundingClientRect().top - pop.getBoundingClientRect().top - 6;
      } catch (e) {}
    });
    return;
  }
  requestAnimationFrame(() => {
    try {
      const top = document.elementFromPoint(window.innerWidth / 2, 4);
      const bar =
        top && top.closest
          ? top.closest('header, .topbar, .page-cap, .app-top, [class*="cap"]')
          : null;
      const br = bar ? bar.getBoundingClientRect().bottom : 0;
      const off = (br > 20 && br < 200 ? br : 90) + 8;
      const r = row.getBoundingClientRect();
      pageScroller().scrollBy(0, r.top - off);
    } catch (err) {}
  });
}

const EXTRAS_FMT_ORDER = [
  'commander',
  'paupercommander',
  'duel',
  'predh',
  'standard',
  'pauper',
  'modern',
  'legacy',
  'vintage',
  'premodern',
];

function startupPageOptions() {
  return [{ k: 'home', l: 'Home', i: ICONS.home }].concat(
    primaryNavItems().map((item) => ({
      ...item,
      l: item.l,
    })),
    [{ k: 'scan-collection', l: 'Scan cards', i: SCANNER_ICON }],
  );
}

function personalizationSummary() {
  const startup = startupPageOptions().find((item) => item.k === state.startupPage);
  return `${startup?.l || 'Home'} on launch · ${currentGuild().n}`;
}

function startupSettingsFieldsHtml() {
  return /* HTML */ `<div id="startupBody">
    <p class="hint startup-hint">
      Choose which page opens when you launch the app. Scan cards opens collection scanning.
    </p>
    <div class="startup-options" role="group" aria-label="Startup page">
      ${startupPageOptions()
        .map(
          (item) =>
            `<label class="startup-option"><input type="radio" name="startupPage" value="${item.k}"${state.startupPage === item.k ? ' checked' : ''}><span class="startup-icon" aria-hidden="true">${item.i}</span><span>${item.l}</span></label>`,
        )
        .join('')}
    </div>
  </div>`;
}

function wireStartupSettings(dialog) {
  dialog.querySelectorAll('input[name="startupPage"]').forEach((input) => {
    input.addEventListener('change', () => {
      if (!input.checked || !STARTUP_PAGES.includes(input.value)) return;
      state.startupPage = input.value;
      persistSettings();
      document.querySelector('#personalizationRow .l2').textContent = personalizationSummary();
    });
  });
}

function colorSchemeSettingsFieldsHtml() {
  return `<div id="guildBody" class="guild-list">
    ${GUILDS.map((g) => `<button type="button" class="guild-opt ${g.k === state.guild ? 'sel' : ''}" data-guild="${g.k}" aria-pressed="${g.k === state.guild}"><span class="guild-swatch" style="--gm:${GUILD_SWATCH[g.main][0]};--gs:${GUILD_SWATCH[g.side][1]};"></span>${manaIconSvg(g.main, 16)}${manaIconSvg(g.side, 16)}<span>${g.n}</span></button>`).join('')}
  </div>`;
}

function wireColorSchemeSettings(dialog) {
  const options = dialog.querySelectorAll('[data-guild]');
  options.forEach((option) => {
    option.addEventListener('click', () => {
      state.guild = option.dataset.guild;
      applyTheme();
      persistSettings();
      options.forEach((button) => {
        const selected = button === option;
        button.classList.toggle('sel', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
      document.querySelector('#personalizationRow .l2').textContent = personalizationSummary();
    });
  });
}

async function shareDeckhandApp() {
  const url = 'https://mtgdeckhand.com/';
  if (navigator.share) {
    try {
      await navigator.share({ title:'Deckhand', url });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Deckhand link copied.');
  } catch {
    window.prompt('Copy the Deckhand link', url);
  }
}

function menuToolsHtml(preferences = false) {
  const hints = {
    pgRow: 'Friends, invitations and comments',
    tradeRow: 'Compare cards and confirm a trade',
    landRow: 'Calculate basic lands from mana symbols',
    limitedRow: 'Booster Draft, Sealed and prerelease events',
    draftRow: 'Seats, timers, pairings and standings',
    crRow: 'Look up rules and ask a question',
    fmtRulesRow: 'Read the rules for each format',
    banListsRow: 'Check banned and restricted cards',
    shareAppRow: 'Send a link to Deckhand',
  };
  const tile = (id, ico, title, extra) => menuCardHtml(id, ico, title, hints[id], extra);
  if (preferences)
    return /* HTML */ ` <section class="menu-tools hub-actions" aria-label="Preferences">
      <div class="settings-section">
        ${menuCardHtml('settingsAccount', ICONS.share, 'Account & Sync', escapeHtml(accountStatusLabel()))}
      </div>
      <div class="settings-section">
        ${menuCardHtml('personalizationRow', ICONS.brush, 'Personalization', personalizationSummary())}
      </div>
      <div class="settings-section">
        ${menuCardHtml('scannerSettingsRow', ICONS.camera, 'Card scanner', 'Recognition, scan speed and repeat detection')}
      </div>
      <div class="settings-section">
        ${menuCardHtml('lifeTrackerSettingsRow', ICONS.heart, 'Life Tracker', 'Dice theme, turn timer and history')}
      </div>
      <div class="settings-section">
        ${menuCardHtml('collectionSettingsRow', ICONS.binder, 'Collection', 'Binder and folder display, trade history')}
      </div>
      <div class="settings-section">
        ${menuCardHtml('notificationsRow', ICONS.bell, 'Notifications', 'App updates, spoilers and Playgroup activity')}
      </div>
      <div class="settings-section" id="settingsFeedback" ${canSendFeedback() ? '' : 'hidden'}>
        ${menuCardHtml('settingsFeedbackRow', ICONS.bug, 'Bug report &amp; feedback', 'Report a problem or suggest an improvement')}
      </div>
      ${settingsChangelogHtml()}
    </section>`;
  return /* HTML */ ` <section class="menu-tools hub-actions" aria-label="Tools">
    ${ACCOUNT_OWNER ? `<div class="settings-section">${tile('pgRow',groupIcon,'Playgroup'+groupBadge())}</div>` : ''}
    <div class="settings-section">${tile('limitedRow', limitedIcon(), 'Limited Events')}</div>
    <div class="settings-section">${tile('tradeRow', ICONS.trade, 'Trade')}</div>
    <div class="settings-section">${tile('landRow', LAND_ICON, 'Land Calculator')}</div>
    <div class="settings-section">${tile('draftRow', ICONS.draft, 'Draft tools')}</div>
    <div class="settings-section">${tile('crRow', ICONS.gavel, 'Ask AI judge')}</div>
    <div class="settings-section">${tile('fmtRulesRow', ICONS.library, 'Format rules')}</div>
    <div class="settings-section">${tile('banListsRow', ICONS.ban, 'Ban lists')}</div>
    <div class="settings-section">${tile('shareAppRow', ICONS.share, 'Share app')}</div>
  </section>`;
}

function commanderQuickRulesHtml() {
  return /* HTML */ `<div class="rules-text">
    <ul>
      <li><strong>A four-player format</strong> — free-for-all multiplayer is the default.</li>
      <li>
        <strong>Your Commander</strong> — a legendary creature. Every card in your deck must fit
        within its color identity.
      </li>
      <li>
        <strong>Exactly 100 cards</strong> including the Commander, singleton — except basic lands,
        which are unlimited.
      </li>
      <li>
        <strong>The Commander starts in the command zone</strong> — cast it from there for {2} more
        per previous cast, and it may return there instead of other zones.
      </li>
      <li>
        <strong>Start at 40 life.</strong> Free first mulligan is customary. 21 combat damage from
        one Commander defeats a player.
      </li>
      <li>
        <strong>Legality:</strong> Commander has a wide card pool — almost every standard
        black-bordered card is legal (joke sets like Unhinged aren't), minus the official Commander
        banned list (see the Banned tab — always current).
      </li>
    </ul>
  </div>`;
}

function commanderFullRulesHtml() {
  return /* HTML */ `<div class="rules-text">
    <p>
      <strong>Commander</strong> is a four-player multiplayer format: free-for-all games built
      around a legendary leader.
    </p>
    <p>
      <strong>Your Commander.</strong> A legendary creature. It begins the game in the command zone,
      and you may cast it from there — paying {2} more for each time it was previously cast from the
      command zone this game. If your Commander would leave the battlefield or change zones, you may
      return it to the command zone instead.
    </p>
    <p>
      <strong>Deckbuilding.</strong> Exactly 100 cards including your Commander. Apart from basic
      lands, no two cards may share a name. Every card's color identity — mana symbols in its cost
      and rules text — must fall within your Commander's color identity.
    </p>
    <p>
      <strong>Legality.</strong> Commander has a very wide card pool — almost every standard
      black-bordered card ever printed in paper is legal. Silver-bordered joke cards (Un-sets such
      as Unhinged) and playtest cards are not, and neither are the cards on the official Commander
      banned list — see the Banned List tab, which is fetched live and always current.
    </p>
    <p>
      <strong>Playing.</strong> Players begin at 40 life. The customary free first mulligan applies.
      All normal ways to win and lose apply — and in addition, a player who has been dealt 21 or
      more combat damage by the same Commander over the course of the game loses.
    </p>
    <p>
      <strong>The spirit of the format.</strong> Commander is a social format: talk with your table
      about power level before the game, and aim for games everyone enjoys.
    </p>
  </div>`;
}

function rulesTextHtml() {
  return commanderFullRulesHtml();
}
