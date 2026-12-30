// pages / settings / scanner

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
          >Log each exact printing once per session.</small
        ></span
      >
      <input
        id="${prefix}scannerIgnoreSession"
        type="checkbox"
        ${settings.scannerIgnoreSession ? ' checked' : ''}
      />
    </label>
    <label class="scanner-setting-toggle" for="${prefix}scannerNameCooldown">
      <span><strong>Ignore the same card name for 500 ms</strong>
        <small>Includes different printings. Other cards scan immediately.</small></span>
      <input id="${prefix}scannerNameCooldown" type="checkbox"
        ${settings.scannerNameCooldown ? ' checked' : ''} />
    </label>
    <div class="scanner-setting-toggle scanner-local">
      <label for="${prefix}scannerLocalMatching"><strong>Match on this device</strong></label>
      <button type="button" class="scanner-refresh" id="${prefix}scannerCatalogRefresh"
        aria-label="Refresh recognition catalog" title="Refresh recognition catalog"
        ${settings.scannerLocalMatching ? '' : 'hidden'}>${ICONS.restart}</button>
      <input type="checkbox" id="${prefix}scannerLocalMatching"
        aria-describedby="${prefix}scannerCatalogHint"
        ${settings.scannerLocalMatching ? 'checked' : ''} />
      <small id="${prefix}scannerCatalogHint" role="status" ${settings.scannerLocalMatching ? '' : 'hidden'}>
        Downloads and caches the latest recognition catalog on this device. Card details and images
        may still need an internet connection.
      </small>
    </div>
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
      <div class="scanner-set-heading">
        <label for="${prefix}scannerSetSearch"><strong>Exclude other sets</strong></label>
        <button type="button" class="ghost-btn" id="${prefix}scannerSetChoose" aria-haspopup="dialog">
          ${ICONS.decks} Choose sets
        </button>
      </div>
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
    'scannerNameCooldown',
    'scannerLocalMatching',
    'scannerExcludeTheList',
    'scannerExcludePromoSets',
  ])
    field(key)?.addEventListener('change', (event) => {
      state[key] = event.target.checked;
      persistSettings();
    });
  const local = field('scannerLocalMatching');
  const refresh = field('scannerCatalogRefresh');
  const hint = field('scannerCatalogHint');
  local.addEventListener('change', () => {
    refresh.hidden = hint.hidden = !local.checked;
  });
  refresh.onclick = async () => {
    refresh.disabled = true;
    hint.textContent = 'Checking for catalog updates…';
    try {
      await scannerRefreshCatalog((ratio) => {
        hint.textContent = ratio
          ? 'Updating catalog… ' + Math.round(ratio * 100) + '%'
          : 'Updating catalog…';
      });
      hint.textContent = 'Catalog is up to date. New scans will use the latest catalog.';
    } catch {
      hint.textContent = 'Couldn’t update the catalog. Check your connection and try again.';
    } finally {
      refresh.disabled = false;
    }
  };
  wireScannerSetFilters(root, prefix);
}

function wireScannerSetFilters(root, prefix) {
  const field = (id) => root.querySelector('#' + prefix + id);
  const input = field('scannerSetSearch'),
    selected = field('scannerSetSelected'),
    results = field('scannerSetResults');
  if (!input || !selected || !results) return;
  const sets = () =>
    (state.allSetsRaw || []).filter((set) => !set.digital && /^[a-z0-9]{2,12}$/.test(set.code));
  const apply = (codes) => {
    state.scannerExcludedSets = [...codes].sort();
    persistSettings();
    renderSets();
  };
  const save = (code, remove = false) => {
    const codes = new Set(normalizeScannerSettings(state).scannerExcludedSets);
    if (remove) codes.delete(code);
    else if (codes.size < 1000) codes.add(code);
    apply(codes);
  };
  field('scannerSetChoose').onclick = (event) => {
    openScannerSetPicker(event.currentTarget, sets, apply);
  };
  function renderSets() {
    const codes = normalizeScannerSettings(state).scannerExcludedSets;
    const catalog = sets();
    const byCode = new Map(catalog.map((set) => [set.code, set]));
    selected.innerHTML = codes
      .map((code) => {
        const name = escapeHtml(byCode.get(code)?.name || code.toUpperCase()).replaceAll(
          '"',
          '&quot;',
        );
        return `<button type="button" class="ghost-btn" data-remove-set="${code}" aria-label="Allow ${name}">${name} ${ICONS.close}</button>`;
      })
      .join('');
    const query = input.value.trim().toLowerCase();
    const matches = query
      ? catalog
          .filter((set) => (set.name + ' ' + set.code).toLowerCase().includes(query))
          .slice(0, 20)
      : [];
    results.innerHTML = matches
      .map(
        (set) =>
          `<label class="scanner-setting-toggle"><span>${escapeHtml(set.name)} <small>${escapeHtml(set.code.toUpperCase())}</small></span><input type="checkbox" data-exclude-set="${escapeHtml(set.code)}" aria-label="Exclude ${escapeHtml(set.name).replaceAll('"', '&quot;')}" ${codes.includes(set.code) ? 'checked' : ''}></label>`,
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

function openScannerSetPicker(trigger, getSets, apply) {
  if (reusableDialog('scannerSetPicker')) return;
  const initial = normalizeScannerSettings(state).scannerExcludedSets;
  const selected = new Set(initial);
  const el = document.createElement('div');
  el.id = 'scannerSetPicker';
  el.className = 'deckpick-scrim card-transfer-backdrop';
  el.innerHTML = cardTransferDialogHtml(
    'Exclude sets',
    '',
    `<label class="app-search-field scanner-set-query">${ICONS.search}
       <input type="search" aria-label="Search set name or code" placeholder="Search set name or code" autocomplete="off" />
     </label>
     <div class="scanner-set-summary" role="status"><span></span><span></span></div>
     <div class="scanner-set-list" role="group" aria-label="Sets to exclude"></div>`,
    `<button class="ghost-btn" type="button" data-cancel>Cancel</button>
     <button class="primary-btn" type="button" data-apply disabled>Apply</button>`,
  );
  const parent = trigger.closest('.deckpick-scrim');
  if (parent) parent.inert = true;
  brSheetOpen(el, 'scanner-set-picker', () => {
    if (parent) parent.inert = false;
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  });
  wireCardTransferDialog(el);
  const search = el.querySelector('input');
  const list = el.querySelector('.scanner-set-list');
  const [selection, count] = el.querySelectorAll('.scanner-set-summary span');
  const confirm = el.querySelector('[data-apply]');
  el.querySelector('[data-cancel]').onclick = closeTopOverlay;
  confirm.onclick = () => {
    apply(selected);
    closeTopOverlay();
  };
  function updateSelection() {
    selection.textContent = selected.size >= 1000 ? '1,000 set limit' : selected.size + ' selected';
    confirm.disabled =
      initial.length === selected.size && initial.every((code) => selected.has(code));
    if (selected.size >= 999) {
      for (const input of list.querySelectorAll('input')) {
        input.disabled = selected.size >= 1000 && !input.checked;
      }
    }
  }
  list.onchange = ({ target }) => {
    if (target.checked) selected.add(target.value);
    else selected.delete(target.value);
    updateSelection();
  };
  let sets = [];
  function filter() {
    const term = search.value.trim().toLowerCase();
    let matches = 0;
    sets.forEach((set, index) => {
      const match = set.code.includes(term) || set.name.toLowerCase().includes(term);
      list.children[index].hidden = !match;
      if (match) matches++;
    });
    count.textContent = matches === 1 ? '1 set' : matches + ' sets';
    list.querySelector('p').hidden = matches !== 0;
    list.scrollTop = 0;
  }
  async function load() {
    search.disabled = true;
    list.innerHTML = '<p>Loading sets…</p>';
    if (!getSets().length) await resolveLegalSets(true);
    if (!el.isConnected) return;
    sets = getSets().sort((a, b) => a.name.localeCompare(b.name));
    if (!sets.length) {
      list.innerHTML =
        '<p>Couldn’t load sets.</p><button class="ghost-btn" type="button">Retry</button>';
      list.querySelector('button').onclick = load;
      return;
    }
    search.disabled = false;
    search.oninput = filter;
    list.innerHTML =
      sets
        .map(
          ({ name, code }) =>
            `<label>
         <span class="scanner-set-symbol" aria-hidden="true">${setIcoHtml(code)}</span>
         <span>${escapeHtml(name)}<small>${code.toUpperCase()}</small></span>
         <input type="checkbox" value="${code}" ${selected.has(code) ? 'checked' : ''} />
       </label>`,
        )
        .join('') + '<p>No sets found</p>';
    updateSelection();
    filter();
  }
  load();
}

function openScannerSettingsDialog(trigger, onChanged, onClosed) {
  if (reusableDialog('scannerSettingsDialog')) return;
  const original = JSON.stringify(normalizeScannerSettings(state));
  const el = document.createElement('div');
  el.id = 'scannerSettingsDialog';
  el.className = 'deckpick-scrim card-transfer-backdrop';
  const prefix = 'scannerQuick-';
  el.innerHTML = cardTransferDialogHtml(
    'Card scanner',
    '',
    `<div class="scanner-settings">${scannerSettingsFieldsHtml(prefix)}</div>`,
  );
  const camera = document.getElementById('cardScannerCamera');
  const wasInert = camera?.inert;
  if (camera) camera.inert = true;
  document.body.appendChild(el);
  pushOverlay('scanner-settings', () => {
    if (el.contains(document.activeElement)) document.activeElement.blur();
    fadeDialog(el);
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
}
