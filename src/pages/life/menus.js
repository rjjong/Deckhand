// pages / life / menus

function lifePopupCloseHtml(id, label) {
  return /* HTML */ `<button
    type="button"
    class="life-popup-close"
    ${id ? `id="${id}"` : 'data-life-close'}
    aria-label="${escapeHtml(label || trS('Close'))}"
  >
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  </button>`;
}

function lifePopupHeadHtml(title, description) {
  return /* HTML */ `<div class="life-popup-head">
    <div>
      <span class="hub-eyebrow">${trS('Life tracker')}</span>
      <h2>${escapeHtml(title)}</h2>
      ${description ? `<p>${escapeHtml(description)}</p>` : ''}
    </div>
    ${lifePopupCloseHtml()}
  </div>`;
}

function lifeMenuPopHtml() {
  const option = (id, icon, label) =>
    `<button type="button" class="lm-opt" id="${id}"><span aria-hidden="true">${icon}</span><span>${escapeHtml(label)}</span></button>`;
  return /* HTML */ `<div class="life-radial" id="lifeMenuPop">
    ${option('mLifeSettings', ICONS.settings, trS('Settings'))}
    ${option('restartLifeBtn', ICONS.history, 'Restart')}
    ${option('lifeJudgeBtn', ICONS.gavel, 'Judge')} ${option('mDice', ICONS.dice, trS('Dice'))}
    ${option('mHistory', ICONS.list, trS('History'))}
  </div>`;
}

function placeLifeRadial() {
  const pop = document.getElementById('lifeMenuPop');
  const cog = document.getElementById('lifeCogBtn');
  if (!pop || !cog) return;
  const { left, top, width, height } = cog.getBoundingClientRect();
  const x = left + width / 2;
  const y = top + height / 2;
  const buttons = pop.querySelectorAll('.lm-opt');
  const halfWidth = buttons[0].offsetWidth / 2;
  const halfHeight = buttons[0].offsetHeight / 2;
  const step = (2 * Math.PI) / buttons.length;
  // Angle each pill slightly off the tangent to form a pinwheel.
  const tilt = Math.PI / 2 - step;
  const radius = width / 2 + halfWidth * Math.sin(tilt) + halfHeight * Math.cos(tilt) + 7;
  pop.style.left = `${x}px`;
  pop.style.top = `${y}px`;
  buttons.forEach((button, index) => {
    const angle = index * step - Math.PI / 2 - tilt;
    const tangent = angle + step;
    const rotation = tangent > Math.PI / 2 ? tangent - Math.PI : tangent;
    const sin = Math.abs(Math.sin(rotation));
    const cos = Math.abs(Math.cos(rotation));
    const extentX = halfWidth * cos + halfHeight * sin;
    const extentY = halfWidth * sin + halfHeight * cos;
    const targetX = Math.min(
      innerWidth - extentX - 8,
      Math.max(extentX + 8, x + Math.cos(angle) * radius),
    );
    const targetY = Math.min(
      innerHeight - extentY - 8,
      Math.max(extentY + 8, y + Math.sin(angle) * radius),
    );
    button.style.setProperty('--x', `${targetX - x}px`);
    button.style.setProperty('--y', `${targetY - y}px`);
    button.style.setProperty('--rotation', `${rotation}rad`);
    button.style.setProperty('--life-menu-order', index);
  });
}

function openLifePanel(id, key) {
  state.life.menuOpen = false;
  state.life[key] = true;
  renderLifeOverlay();
  pushOverlay(id, () => {
    state.life[key] = false;
    fadeDialog(document.querySelector('#lifeOverlay .life-popup'), () => {
      renderLifeOverlay();
      if (!closeLifeRoll) document.getElementById('lifeCogBtn')?.focus({ preventScroll: true });
    });
  });
}

/* The dice picker: one popup for every die and the coin. */
function dicePopHtml() {
  const d = (value, label, icon) =>
    `<button type="button" class="hub-card dice-opt" data-die="${value}"><span class="hub-icon" aria-hidden="true">${icon}</span><strong>${label}</strong></button>`;
  return /* HTML */ `<div id="diceShield"></div>
    <section
      id="dicePop"
      class="life-panel life-popup dialog-fade"
      role="dialog"
      aria-modal="true"
      aria-label="${trS('Dice')}"
    >
      ${lifePopupHeadHtml(trS('Dice'), 'Choose what to roll.')}
      <div class="dice-grid life-popup-body">
        ${[4, 6, 8, 10, 12, 20].map((n) => d(n, `D${n}`, lifeDieIcon(n))).join('')}${d('coin', trS('Coin'), ICONS.coin)}${d('high', 'Highest roll', folderIconSvg('bottle', 24))}
      </div>
    </section>`;
}

function closeLifePopup() {
  if (state.life.menuOpen) {
    closeLifeMenuOnce();
    return;
  }
  const top = state.overlayStack[state.overlayStack.length - 1];
  if (top && ['lifeDice', 'lifeHist', 'lifeSet'].includes(top.id)) closeTopOverlay();
  else {
    state.life.diceOpen = false;
    state.life.historyOpen = false;
    state.life.settingsOpen = false;
    renderLifeOverlay();
  }
}

function renderLifeOverlay() {
  let el = document.getElementById('lifeOverlay');
  if (!state.lifeOpen || !state.life.setupDone) {
    if (el) el.remove();
    return;
  }
  ensureLifePlayers();
  if (!el) {
    el = document.createElement('div');
    el.className = 'overlay';
    el.id = 'lifeOverlay';
  }
  document.body.appendChild(el); // (re)append — a reused overlay must rise above ones opened after it
  const popupOpen = state.life.historyOpen || state.life.settingsOpen || state.life.diceOpen;
  el.innerHTML = /* HTML */ `<div class="overlay-inner">
    <main>
      <div id="lifeSettingsPanel"></div>
      <div id="lifeGrid" ${popupOpen ? 'inert' : ''}></div>
    </main>
    <div id="lifeHistoryPanel"></div>
    <div
      id="lifeHub"
      ${popupOpen ? 'inert' : ''}
      ${state.life.menuOpen ? 'role="dialog" aria-modal="true" aria-label="Table menu"' : ''}
    >
      <button id="lifeCogBtn" type="button" aria-haspopup="dialog" aria-keyshortcuts="Shift+Enter">
        <img src="${DECKHAND_BADGE}" alt="" />
        <span class="life-turn-display" aria-hidden="true" hidden>
          <span id="lifeTurnTime">0:00</span>
          <span class="life-turn-number"></span>
        </span>
        <span class="life-hub-exit" aria-hidden="true">${ICONS.return}</span>
      </button>
      ${state.life.menuOpen ? `<div id="lifeMenuShield"></div>${lifeMenuPopHtml()}` : ''}
    </div>
    ${state.life.diceOpen ? dicePopHtml() : ''}
    ${state.life.settingsOpen ? '<div id="lifePanelShield"></div>' : ''}
  </div>`;
  if (state.life.menuOpen) {
    const openAction = (action) => {
      state.life.menuOpen = false;
      renderLifeOverlay();
      document.getElementById('lifeCogBtn')?.focus({ preventScroll: true });
      action();
    };
    document
      .getElementById('mHistory')
      .addEventListener('click', () => openLifePanel('lifeHist', 'historyOpen'));
    document
      .getElementById('mLifeSettings')
      .addEventListener('click', () => openLifePanel('lifeSet', 'settingsOpen'));
    document
      .getElementById('mDice')
      .addEventListener('click', () => openLifePanel('lifeDice', 'diceOpen'));
    document
      .getElementById('lifeJudgeBtn')
      .addEventListener('click', () =>
        openAction(() => openCROverlay('judge', { fromLife: true })),
      );
    document
      .getElementById('restartLifeBtn')
      .addEventListener('click', () => openAction(restartLife));
    document.getElementById('lifeMenuShield').addEventListener('click', closeLifeMenuOnce);
  }
  renderHistoryPanel();
  renderSettingsPanel();
  wireLifeCenterButton(el.querySelector('#lifeCogBtn'));
  renderLifeGrid();
  document.getElementById('lifePanelShield')?.addEventListener('click', closeLifePopup);
  document.getElementById('diceShield')?.addEventListener('click', closeLifePopup);
  el.querySelectorAll('[data-life-close]').forEach((b) =>
    b.addEventListener('click', closeLifePopup),
  );
  const popup =
    el.querySelector('#dicePop, #lifeHub[role="dialog"]') || el.querySelector('.life-popup');
  if (popup) {
    const stopKeys = wireAppDialogKeys(popup, closeLifePopup);
    if (popup.id === 'lifeHub') popup._stopMenuKeys = stopKeys;
    popup.querySelector('.life-popup-close, .lm-opt')?.focus({ preventScroll: true });
  }
  document.querySelectorAll('#dicePop .dice-opt').forEach((button) =>
    button.addEventListener('click', () => {
      const die = button.dataset.die;
      closeLifePopup();
      if (die === 'high') animatedHighRoll('high');
      else playLifeRoll(die === 'coin' ? 2 : Number(die));
    }),
  );
}

function renderSettingsPanel() {
  if (!state.life.settingsOpen) return;
  const box = document.getElementById('lifeSettingsPanel');
  box.innerHTML = lifeSettingsPanelHtml(trS('Settings'));
  wireLifeSettingsPanel(box);
}

function openLifeTrackerSettings(trigger) {
  const id = 'lifeTrackerSettingsSheet';
  if (reusableDialog(id)) return;
  const el = document.createElement('div');
  el.id = id;
  el.className = 'deckpick-scrim';
  el.innerHTML = lifeSettingsPanelHtml('Life Tracker Settings');
  wireLifeSettingsPanel(el, (key, value) => {
    state.lifeTableDefaults[key] = value;
    persistSettings();
    if (state.life.setupDone) lifeAutosave({ immediate: true });
  });
  const root = document.getElementById('root');
  root.inert = true;
  brSheetOpen(el, id, () => {
    root.inert = false;
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  });
  const close = () => brSheetClose(id);
  const button = el.querySelector('[data-life-close]');
  button.addEventListener('click', close);
  el.addEventListener('click', (event) => {
    if (event.target === el) close();
  });
  wireAppDialogKeys(el, close);
  button.focus({ preventScroll: true });
}

function lifeSettingsPanelHtml(title) {
  const S = state.life.settings;

  const rows = [
    ...(limited.table ? [] : [{
      key: 'turnTimer',
      label: 'Turn timer',
      sub: 'Time turns and hold the center button to pass',
      checked: lifeTableTimerEnabled(),
    }]),
    {
      key: 'autoKill',
      label: 'Auto-Kill',
      sub: lethalDmg()
        ? `Mark a player defeated at 0 life, 10 poison, or ${lethalDmg()} ${lifeLeaderWord()} damage`
        : 'Mark a player defeated at 0 life or 10 poison',
    },
    ...(lethalDmg()
      ? [
          {
            key: 'admiralDamage',
            label: `Track ${lifeLeaderWord()} Damage`,
            sub: `${lethalDmg()} from one ${lifeLeaderWord()} is lethal`,
          },
        ]
      : []),
    {
      key: 'poison',
      label: 'Track Poison',
      sub: '10 poison counters is lethal',
    },
  ];
  return /* HTML */ `<section
    class="life-panel life-popup dialog-fade"
    role="dialog"
    aria-modal="true"
    aria-label="${escapeHtml(title)}"
  >
    ${lifePopupHeadHtml(title, 'Make the table work for your game.')}
    <div class="hub-actions life-popup-body">
      ${rows.map((r) => `<div class="hub-card life-toggle"><div class="hub-copy"><strong>${escapeHtml(r.label)}</strong><small>${escapeHtml(r.sub)}</small></div><label class="toggle-switch"><input type="checkbox" aria-label="${escapeHtml(r.label)}" data-lset="${r.key}" ${(r.checked ?? S[r.key]) ? 'checked' : ''}><span class="track"></span><span class="knob"></span></label></div>`).join('')}
      ${canSetLifeBright() ? `<div class="hub-card life-bright"><div class="hub-copy"><strong>${'Brightness'} <b id="lifeBrightVal">${lifeBrightLabel(lifeBrightPct())}</b></strong><small>${'All the way left: your phone decides. Further: locked at that level while the life counter is open, and remembered.'}</small><input type="range" aria-label="${'Brightness'}" id="lifeBrightRange" min="0" max="100" step="5" value="${lifeBrightPct()}"></div></div>` : ''}
    </div>
  </section>`;
}

function wireLifeSettingsPanel(panel, onChange) {
  panel.querySelectorAll('[data-lset]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const { lset } = chk.dataset;
      if (lset === 'turnTimer') setLifeTurnTimerEnabled(chk.checked);
      else {
        state.life.settings[lset] = chk.checked;
        if (state.life.setupDone && ['autoKill', 'admiralDamage', 'poison'].includes(lset))
          ensureLifePlayers().forEach(checkDefeat);
        onChange?.(lset, chk.checked);
      }
    });
  });
  const br = panel.querySelector('#lifeBrightRange');
  br?.addEventListener('input', () => {
    let v = Math.max(0, Math.min(100, parseInt(br.value, 10) || 0));
    try {
      localStorage.setItem(LS_PREFIX + 'lifeBright', String(v));
    } catch (e) {}
    const lab = panel.querySelector('#lifeBrightVal');
    if (lab) lab.textContent = lifeBrightLabel(v);
    try {
      sendLifeBright(window.DeckhandNotify, v);
    } catch (e) {}
  });
}

/* In-app sheet for typing an exact life total (no ugly native prompt). */
function openSetLifePopup(idx) {
  const p = ensureLifePlayers()[idx];
  let el = reusableDialog('setLifePopup');
  if (!el) {
    el = document.createElement('div');
    el.className = 'deckpick-scrim';
    el.id = 'setLifePopup';
  }
  document.body.appendChild(el); // (re)append — a reused overlay must rise above ones opened after it
  el.style.alignItems = 'center';
  el.style.zIndex = 10020;
  el.innerHTML = /* HTML */ `<div
    class="deckpick app-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="setLifeTitle"
  >
    <span class="hub-icon dialog-icon" aria-hidden="true">${ICONS.heart}</span>
    <h2 id="setLifeTitle">${escapeHtml(p.name)}</h2>
    <label class="hub-footnote" for="setLifeInput">${'Set life total'}</label>
    <input id="setLifeInput" type="number" inputmode="numeric" value="${p.life}" />
    <div class="dialog-actions">
      <button type="button" class="dp-cancel dialog-secondary" id="setLifeCancel">
        ${trS('Cancel')}
      </button>
      <button type="button" class="primary-btn dialog-primary" id="setLifeOk">${'Set'}</button>
    </div>
  </div>`;
  const close = () => fadeDialog(el);
  const commit = () => {
    const target = parseInt(document.getElementById('setLifeInput').value, 10);
    if (isNaN(target)) {
      toast('Enter a number.');
      return;
    }
    close();
    const diff = target - p.life;
    if (diff !== 0) adjustLifeField(idx, 'life', diff);
  };
  document.getElementById('setLifeCancel').addEventListener('click', close);
  document.getElementById('setLifeOk').addEventListener('click', commit);
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });
  wireAppDialogKeys(el, close);
  const inp = document.getElementById('setLifeInput');
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commit();
  });
  setTimeout(() => {
    if (inp.isConnected) {
      inp.focus();
      inp.select();
    }
  }, 50);
}
