function lifeTurnSettingsFieldsHtml() {
  return `<div class="scanner-settings">
    <label class="scanner-setting-toggle" for="lifeTurnTimerEnabled">
      <span><strong>Enable turn timer</strong><small>Hold the center button to pass the turn.</small></span>
      <input type="checkbox" id="lifeTurnTimerEnabled" ${state.lifeTurnTimer ? 'checked' : ''}>
    </label>
  </div>`;
}

function wireLifeTurnSettings(dialog) {
  dialog.querySelector('#lifeTurnTimerEnabled').addEventListener('change', (event) => {
    setLifeTurnTimerEnabled(event.target.checked);
  });
}

function setLifeTurnTimerEnabled(enabled) {
  state.lifeTurnTimer = enabled;
  delete state.life.settings.turnTimer;
  persistSettings();
  syncLifeTurnTimer();
  if (state.lifeOpen && state.life.setupDone) lifeAutosave();
}

function lifeActivePlayer() {
  const { setupDone, turnIdx, players } = state.life;
  return setupDone && Number.isInteger(turnIdx) ? players?.[turnIdx] : null;
}

function passLifeTurn() {
  const table = state.life;
  if (!lifeTableTimerEnabled() || !table.setupDone || table.spinning || document.hidden) return;
  // Follow the right edge down and the left edge up. A seat spanning both
  // columns appears just once, including at the short ends of a table.
  const rows = lifeLayout().areas.map((row) => row.split(' '));
  const seats = [
    ...new Set([...rows.map((row) => row.at(-1)), ...rows.map((row) => row[0]).reverse()]),
  ].map((seat) => 'abcdefgh'.indexOf(seat));
  const current = seats.indexOf(table.turnIdx);
  const next = seats
    .slice(current + 1)
    .concat(seats.slice(0, Math.max(current, 0)))
    .find((seat) => table.players[seat] && !table.players[seat].defeated);
  if (next == null) return;
  setLifeTurn(next);
  if (current >= 0) table.turnNum++;
  else table.startIdx = next;
  if (table.players.some((player) => player._scoreChanges)) renderLifeGrid();
  syncLifeTurnTimer();
  lifeAutosave();
}

function paintLifeTurnTime() {
  const clock = document.getElementById('lifeTurnTime');
  if (!clock) return;
  if (limited.table) return limitedLifeClock();
  const seconds = Math.floor(lifeTurnElapsedMs() / 1000);
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  if (clock.textContent !== time) clock.textContent = time;
}

function paintLifeCenterButton() {
  const center = document.getElementById('lifeCogBtn');
  if (!center) return;
  const menuOpen = state.life.menuOpen;
  const timed = lifeTableTimerEnabled();
  const active = timed ? lifeActivePlayer() : null;
  const title = menuOpen
    ? 'Leave Life Tracker'
    : timed
      ? 'Menu · hold to pass the turn'
      : 'Menu · hold to leave';
  center.title = title;
  center.setAttribute('aria-label', menuOpen ? title : 'Menu');
  center.setAttribute('aria-expanded', String(menuOpen));
  if (menuOpen) center.removeAttribute('aria-description');
  else if (active) center.setAttribute('aria-description', `${active.name} is active. ${title}.`);
  else center.setAttribute('aria-description', title);
  center.querySelector('.life-turn-display').hidden = !timed;
  if (limited.table) return limitedLifeClock();
  paintLifeTurnRotation();
  center.querySelector('.life-turn-number').textContent = `Turn ${state.life.turnNum || 1}`;
}

function paintLifeTurnRotation() {
  if (!lifeTableTimerEnabled() || !lifeActivePlayer()) return;
  const center = document.getElementById('lifeCogBtn');
  if (!center) return;
  const { turnIdx } = state.life;
  let angle = lifeLayout().turnAngles?.[turnIdx];
  if (angle == null) {
    const seat = document.querySelector(
      `#lifeGrid .life-card-v2[data-idx="${turnIdx}"]`,
    )?.parentElement;
    if (!seat) return;
    const button = center.getBoundingClientRect();
    const panel = seat.getBoundingClientRect();
    const dx = panel.left + panel.width / 2 - (button.left + button.width / 2);
    const dy = panel.top + panel.height / 2 - (button.top + button.height / 2);
    // The timer is upright for a player below it. Aim its lower edge at the seat.
    angle = Math.atan2(-dx, dy) * (180 / Math.PI);
  }
  const previous = parseFloat(center.style.getPropertyValue('--life-turn-rotation')) || 0;
  const delta = ((((angle - previous) % 360) + 540) % 360) - 180;
  center.style.setProperty('--life-turn-rotation', `${previous + delta}deg`);
}

let lifeTurnTick = null;

function syncLifeTurnTimer() {
  const table = state.life;
  const active = state.lifeOpen && !document.hidden && lifeTableTimerEnabled() && lifeActivePlayer();
  if (active) {
    if (table.turnStartedAt == null) table.turnStartedAt = Date.now();
    lifeTurnTick ??= setInterval(paintLifeTurnTime, 250);
  } else {
    table.turnElapsedMs = lifeTurnElapsedMs(table);
    table.turnStartedAt = null;
    clearInterval(lifeTurnTick);
    lifeTurnTick = null;
  }
  document.querySelectorAll('#lifeGrid .life-card-v2').forEach((card) => {
    card.classList.toggle('active-turn', !!active && Number(card.dataset.idx) === table.turnIdx);
  });
  paintLifeCenterButton();
  paintLifeTurnTime();
}
