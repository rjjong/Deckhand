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
    const detail = document.querySelector('#lifeDiceThemeRow .l2');
    if (detail) detail.textContent = LIFE_DICE_THEMES[state.lifeDiceTheme].name;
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
  lifeLog(coin ? `Coin flip: ${result}` : `Rolled a d${sides}: ${result}`);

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
      const trigger = table.querySelector('#mDice') || table.querySelector('#lifeCogBtn');
      trigger?.focus({ preventScroll: true });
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
