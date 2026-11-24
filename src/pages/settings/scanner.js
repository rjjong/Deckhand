// pages / settings / scanner

function scannerSettingsHtml() {
  return /* HTML */ ` <div class="settings-section">
    ${menuCardHtml('scannerSettingsRow', SCANNER_ICON, 'Card scanner', 'Recognition, scan speed and repeat detection')}
    <div id="scannerSettingsBody" class="menu-tool-body scanner-settings" hidden>
      ${scannerSettingsFieldsHtml()}
    </div>
  </div>`;
}

function scannerSettingsFieldsHtml(prefix = '') {
  const settings = normalizeScannerSettings(state);
  return /* HTML */ ` <label class="scanner-setting-field" for="${prefix}scannerIdThreshold">
      <span
        ><strong>ID threshold</strong
        ><small
          >Minimum match score, from 0 to 1. Higher values require a closer card match.</small
        ></span
      >
      <span class="scanner-setting-number"
        ><input
          id="${prefix}scannerIdThreshold"
          type="number"
          inputmode="decimal"
          min="0"
          max="1"
          step="any"
          value="${settings.scannerIdThreshold}"
      /></span>
    </label>
    <label class="scanner-setting-field" for="${prefix}scannerCornerThreshold">
      <span
        ><strong>Corner threshold</strong
        ><small
          >Minimum card detector confidence, from 0 to 1. Higher values require clearer
          corners.</small
        ></span
      >
      <span class="scanner-setting-number"
        ><input
          id="${prefix}scannerCornerThreshold"
          type="number"
          inputmode="decimal"
          min="0"
          max="1"
          step="any"
          value="${settings.scannerCornerThreshold}"
      /></span>
    </label>
    <label class="scanner-setting-field" for="${prefix}scannerIntervalMs">
      <span
        ><strong>Scan interval</strong
        ><small
          >Minimum time between scans, from 100 to 10,000 ms. Slower devices can take longer.</small
        ></span
      >
      <span class="scanner-setting-number"
        ><input
          id="${prefix}scannerIntervalMs"
          type="number"
          inputmode="numeric"
          min="100"
          max="10000"
          step="1"
          value="${settings.scannerIntervalMs}"
          aria-describedby="${prefix}scannerIntervalUnit"
        /><span id="${prefix}scannerIntervalUnit">milliseconds</span></span
      >
    </label>
    <label class="scanner-setting-toggle" for="${prefix}scannerShowFramerate">
      <span
        ><strong>Scan debugging</strong
        ><small>Show scan speed, processing times, acceleration and card match scores.</small></span
      >
      <input
        id="${prefix}scannerShowFramerate"
        type="checkbox"
        ${settings.scannerShowFramerate ? ' checked' : ''}
      />
    </label>
    <label class="scanner-setting-toggle" for="${prefix}scannerIgnoreSession">
      <span
        ><strong>Ignore previously scanned printings</strong
        ><small
          >Log each exact printing once per session. Other sets and artwork are scanned
          separately.</small
        ></span
      >
      <input
        id="${prefix}scannerIgnoreSession"
        type="checkbox"
        ${settings.scannerIgnoreSession ? ' checked' : ''}
      />
    </label>
    <label class="scanner-setting-toggle" for="${prefix}scannerLocalMatching">
      <span
        ><strong>Match cards locally</strong
        ><small
          >Downloads and caches the latest recognition catalog on this device, using additional
          storage. Card details and images may still need an internet connection.</small
        ></span
      >
      <input
        type="checkbox"
        id="${prefix}scannerLocalMatching"
        ${settings.scannerLocalMatching ? ' checked' : ''}
      />
    </label>
    <fieldset class="scanner-set-filters">
      <legend>Set filters</legend>
      <p class="scanner-settings-note">
        Excluded sets cannot be recognized in collection or deck scans. Similar artwork is matched
        against the remaining printings.
      </p>
      <label class="scanner-setting-toggle" for="${prefix}scannerExcludeTheList">
        <span
          ><strong>Exclude The List</strong
          ><small>Also excludes The List (Unfinity Foil Edition).</small></span
        >
        <input
          type="checkbox"
          id="${prefix}scannerExcludeTheList"
          ${settings.scannerExcludeTheList ? 'checked' : ''}
        />
      </label>
      <label class="scanner-setting-toggle" for="${prefix}scannerExcludePromoSets">
        <span
          ><strong>Exclude promo sets</strong
          ><small
            >Sets named Promo or Promos, such as Core Set 2020 Promos. Promo cards in regular sets
            remain available.</small
          ></span
        >
        <input
          type="checkbox"
          id="${prefix}scannerExcludePromoSets"
          ${settings.scannerExcludePromoSets ? 'checked' : ''}
        />
      </label>
      <label class="scanner-setting-field" for="${prefix}scannerSetSearch"
        ><strong>Exclude other sets</strong></label
      >
      <div class="scanner-set-search app-search-field">
        <input
          id="${prefix}scannerSetSearch"
          type="search"
          placeholder="Search set name or code…"
          aria-label="Search scanner sets"
          autocomplete="off"
        />
        <button type="button" id="${prefix}scannerSetAdd" aria-label="Exclude entered set code">
          ${ICONS.plus}
        </button>
      </div>
      <div
        id="${prefix}scannerSetSelected"
        class="scanner-set-selected"
        aria-label="Excluded scanner sets"
      ></div>
      <div id="${prefix}scannerSetResults" class="scanner-set-results" aria-live="polite"></div>
    </fieldset>
    <p class="scanner-settings-note">
      A card held in view is always logged once. Close and reopen the scanner to start a new
      scanning session.
      ${prefix ? 'Closing this window reloads the page if settings have changed.' : 'Settings apply the next time you open the scanner.'}
    </p>`;
}

function wireScannerSettings(root = document, prefix = '') {
  const field = (id) => root.querySelector('#' + prefix + id);
  field('scannerSettingsRow')?.addEventListener('click', () =>
    foldToggle(field('scannerSettingsBody'), null, field('scannerSettingsRow')),
  );
  for (const [id, key, scale] of [
    ['scannerIdThreshold', 'scannerIdThreshold', 1],
    ['scannerCornerThreshold', 'scannerCornerThreshold', 1],
    ['scannerIntervalMs', 'scannerIntervalMs', 1],
  ]) {
    const input = field(id);
    input?.addEventListener('change', () => {
      const settings = normalizeScannerSettings({ ...state, [key]: input.valueAsNumber * scale });
      Object.assign(state, settings);
      input.value = String(settings[key] / scale);
      persistSettings();
    });
  }
  for (const key of [
    'scannerShowFramerate',
    'scannerIgnoreSession',
    'scannerLocalMatching',
    'scannerExcludeTheList',
    'scannerExcludePromoSets',
  ])
    field(key)?.addEventListener('change', (event) => {
      state[key] = event.target.checked;
      persistSettings();
    });
  wireScannerSetFilters(root, prefix);
}

function wireScannerSetFilters(root, prefix) {
  const field = (id) => root.querySelector('#' + prefix + id);
  const input = field('scannerSetSearch'),
    selected = field('scannerSetSelected'),
    results = field('scannerSetResults');
  if (!input || !selected || !results) return;
  const sets = () => (state.allSetsRaw || []).filter((set) => !set.digital);
  const save = (code, remove = false) => {
    const codes = new Set(normalizeScannerSettings(state).scannerExcludedSets);
    if (remove) codes.delete(code);
    else if (codes.size < 1000) codes.add(code);
    state.scannerExcludedSets = [...codes].sort();
    persistSettings();
    renderSets();
  };
  function renderSets() {
    const codes = normalizeScannerSettings(state).scannerExcludedSets;
    selected.innerHTML = codes
      .map((code) => {
        const set = sets().find((set) => set.code === code);
        return `<button type="button" class="ghost-btn" data-remove-set="${code}" aria-label="Allow ${escapeHtml(set?.name || code.toUpperCase())}">${escapeHtml(set?.name || code.toUpperCase())} ${ICONS.close}</button>`;
      })
      .join('');
    const query = input.value.trim().toLowerCase();
    const matches = query
      ? sets()
          .filter((set) => (set.name + ' ' + set.code).toLowerCase().includes(query))
          .slice(0, 20)
      : [];
    results.innerHTML = matches
      .map(
        (set) =>
          `<label class="scanner-setting-toggle"><span>${escapeHtml(set.name)} <small>${escapeHtml(set.code.toUpperCase())}</small></span><input type="checkbox" data-exclude-set="${escapeHtml(set.code)}" aria-label="Exclude ${escapeHtml(set.name)}" ${codes.includes(set.code) ? 'checked' : ''}></label>`,
      )
      .join('');
    if (query && !matches.length)
      results.textContent = 'Enter a set code and press + to exclude it.';
  }
  selected.addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove-set]');
    if (button) save(button.dataset.removeSet, true);
  });
  results.addEventListener('change', (event) => {
    if (event.target.dataset.excludeSet)
      save(event.target.dataset.excludeSet, !event.target.checked);
  });
  const addCode = () => {
    const query = input.value.trim().toLowerCase();
    const set = sets().find((set) => set.name.toLowerCase() === query || set.code === query);
    const code = set?.code || query;
    if (!/^[a-z0-9]{2,12}$/.test(code)) {
      input.setCustomValidity('Choose a set or enter its set code.');
      input.reportValidity();
      return;
    }
    save(code);
    input.value = '';
    renderSets();
  };
  field('scannerSetAdd').onclick = addCode;
  input.addEventListener('input', () => {
    input.setCustomValidity('');
    renderSets();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addCode();
    }
  });
  input.addEventListener(
    'focus',
    () => {
      if (!state.setsResolved)
        resolveLegalSets().then(() => {
          if (input.isConnected) renderSets();
        });
    },
    { once: true },
  );
  renderSets();
}

function openScannerSettingsDialog(trigger, onChanged, onClosed) {
  if (document.getElementById('scannerSettingsDialog')) return;
  const original = JSON.stringify(normalizeScannerSettings(state));
  const el = document.createElement('div');
  el.id = 'scannerSettingsDialog';
  el.className = 'deckpick-scrim card-transfer-backdrop';
  const prefix = 'scannerQuick-';
  el.innerHTML = cardTransferDialogHtml(
    'Card scanner',
    '',
    `<div class="scanner-settings">${scannerSettingsFieldsHtml(prefix)}</div>`,
    '<button type="button" class="ghost-btn dialog-secondary" id="scannerSettingsDone">Done</button>',
  );
  const camera = document.getElementById('cardScannerCamera');
  const wasInert = camera?.inert;
  if (camera) camera.inert = true;
  document.body.appendChild(el);
  pushOverlay('scanner-settings', () => {
    if (el.contains(document.activeElement)) document.activeElement.blur();
    el.remove();
    if (camera?.isConnected) camera.inert = wasInert;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    onClosed?.();
    if (original !== JSON.stringify(normalizeScannerSettings(state))) {
      persistSettings().then(() => {
        if (camera?.isConnected && !camera.classList.contains('leaving')) onChanged?.();
      });
    }
  });
  wireScannerSettings(el, prefix);
  wireCardTransferDialog(el);
  el.querySelector('#scannerSettingsDone').onclick = closeTopOverlay;
}
