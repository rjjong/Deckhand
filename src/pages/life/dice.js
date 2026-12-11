const LIFE_DIE_SHAPES = {
  4: '<path d="M12 2.5 2.5 19.5h19L12 2.5Zm0 0v13m-9.5 4 9.5-4 9.5 4"/>',
  6: '<path d="M12 2.5 21 7.5v9l-9 5-9-5v-9l9-5Zm-9 5 9 5 9-5m-9 5v9"/>',
  8: '<path d="M12 2.5 21.5 12 12 21.5 2.5 12 12 2.5Zm0 0v19M2.5 12l9.5 3 9.5-3"/>',
  10: '<path d="M12 2.5 21.5 11 19 15l-7 6.5L5 15l-2.5-4L12 2.5Zm0 0-5 8.5 5 3 5-3-5-8.5ZM2.5 11H7m10 0h4.5M5 15l7-1 7 1m-7-1v7.5"/>',
  12: '<path d="M7 3h10l4.5 5.5V15L17 21H7l-4.5-6V8.5L7 3Zm5 3.5 5.5 4-2 6.5h-7l-2-6.5 5.5-4ZM7 3l5 3.5L17 3m.5 7.5 4-2M15.5 17l1.5 4m-8.5-4L7 21m-.5-10.5-4-2"/>',
  20: '<path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7L12 2.5Zm0 3.5 6 10H6l6-10Zm0-3.5V6M3.5 7 12 6l8.5 1M3.5 17 6 16l6 5.5 6-5.5 2.5 1"/>',
};

function lifeDieIcon(sides) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LIFE_DIE_SHAPES[sides]}</svg>`;
}

function lifeDiceThemeFieldsHtml() {
  return `<div class="startup-options" role="group" aria-label="Dice theme">
    ${Object.entries(LIFE_DICE_THEMES)
      .map(
        ([id, theme]) => `
      <label class="startup-option">
        <input type="radio" name="lifeDiceTheme" value="${id}" ${state.lifeDiceTheme === id ? 'checked' : ''}>
        <span class="life-dice-sample" style="--die-body:${theme.body};--die-face:${theme.face};--die-text:${theme.text}" aria-hidden="true">6</span>
        <span>${theme.name}</span>
      </label>`,
      )
      .join('')}
  </div>`;
}

function wireLifeDiceTheme(dialog) {
  dialog.addEventListener('change', (event) => {
    const input = event.target;
    if (input.name !== 'lifeDiceTheme' || !input.checked) return;
    state.lifeDiceTheme = normalizeLifeDiceTheme(input.value);
    persistSettings();
  });
}

let closeLifeRoll = null;
let lifeRollModule;

function playLifeRoll(sides) {
  const table = document.getElementById('lifeOverlay');
  if (!table || closeLifeRoll || state.life.spinning) return;
  const value = 1 + Math.floor(Math.random() * sides);
  const coin = sides === 2;
  const title = coin ? 'Coin toss' : `D${sides}`;
  const result = coin ? (value === 1 ? 'Heads' : 'Tails') : String(value);

  const layer = document.createElement('section');
  layer.id = 'lifeRollOverlay';
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-label', title);
  layer.innerHTML = `<div class="life-roll-stage" aria-hidden="true"></div>
    <button class="life-roll-close icon-btn" type="button" aria-label="Skip animation">${ICONS.close}</button>
    <div class="life-roll-status" role="status">${coin ? 'Tossing coin…' : `Rolling D${sides}…`}</div>
    <button class="life-roll-result" id="diceResultPop" type="button" hidden>
      <span>${title}</span><strong>${result}</strong>
      ${sides === 10 && value === 10 ? '<small>0 on the die</small>' : ''}
    </button>`;
  table.inert = true;
  table.classList.add('rolling-die');
  document.body.appendChild(layer);

  const closeButton = layer.querySelector('.life-roll-close');
  const announcement = layer.querySelector('.life-roll-status');
  const resultButton = layer.querySelector('.life-roll-result');
  let scene;
  let settled = false;
  let timer;
  const close = () => {
    clearTimeout(timer);
    scene?.destroy();
    layer.remove();
    table.inert = false;
    table.classList.remove('rolling-die');
    closeLifeRoll = null;
    if (state.lifeOpen) {
      table.querySelector('#lifeCogBtn')?.focus({ preventScroll: true });
    }
  };
  closeLifeRoll = close;
  const finish = (keepScene = false) => {
    if (closeLifeRoll !== close || settled) return;
    settled = true;
    clearTimeout(timer);
    if (!keepScene) {
      scene?.destroy();
      scene = null;
    }
    layer.classList.add('roll-settled');
    announcement.textContent = `${title}, ${result}`;
    resultButton.hidden = false;
    closeButton.setAttribute('aria-label', 'Close result');
    timer = setTimeout(close, 3000);
  };
  const dismiss = () => (settled ? close() : finish());
  closeButton.addEventListener('click', dismiss);
  layer.addEventListener('click', (event) => {
    if (event.target === layer) dismiss();
  });
  resultButton.addEventListener('click', close);
  wireAppDialogKeys(layer, dismiss);
  closeButton.focus({ preventScroll: true });

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finish();
    return;
  }
  timer = setTimeout(finish, 7500);
  lifeRollModule ||= import('/assets/life-dice.mjs?v=' + DECKHAND_BUILD).catch((error) => {
    lifeRollModule = null;
    throw error;
  });
  lifeRollModule
    .then(({ createLifeRollScene }) => {
      if (settled || closeLifeRoll !== close) return;
      scene = createLifeRollScene(layer.querySelector('.life-roll-stage'), {
        sides,
        value,
        theme: LIFE_DICE_THEMES[state.lifeDiceTheme],
      });
      return scene.finished.then(() => finish(true));
    })
    .catch(() => finish());
}
