// Old saves stored display strings. Recover the seat when its name still matches.
const LIFE_LEGACY_COUNTER_EVENT = new RegExp(
  `: (?:${LIFE_COUNTERS.concat(LIFE_MANA_COUNTERS)
    .map(({ name }) => name)
    .join('|')}) \\d+\\.$`,
);
const LIFE_LEGACY_ROLL_EVENT =
  /^(?:.*\brolled a d\d+:|coin (?:flip|toss):|high(?:est)? roll[ —:-])/i;

function lifeHistoryEvent(event, players) {
  if (typeof event !== 'string') {
    if (event?.type === 'dice')
      return event.label === 'Goes first' ? { ...event, type: 'first-player' } : null;
    return event?.type ? event : null;
  }
  if (!event || LIFE_LEGACY_COUNTER_EVENT.test(event) || LIFE_LEGACY_ROLL_EVENT.test(event))
    return null;
  const seat = (name) => players.findIndex((player) => player.name === name);
  const number = (text) => Number(text.replace('−', '-'));
  const score = event.match(/^(.*): (life|poison) ([+−-]\d+) → (-?\d+)$/);
  if (score && seat(score[1]) >= 0)
    return {
      type: score[2],
      player: seat(score[1]),
      delta: number(score[3]),
      total: number(score[4]),
    };
  const damage = event.match(/^(.*): cmdr dmg from (.*) ([+−-]\d+) → (\d+) · life → (-?\d+)$/);
  if (damage && seat(damage[1]) >= 0)
    return {
      type: 'damage',
      player: seat(damage[1]),
      from: seat(damage[2]),
      source: damage[2],
      delta: number(damage[3]),
      total: number(damage[4]),
      life: number(damage[5]),
    };
  const role = event.match(
    /^(?:👑 )?(.*) (became the monarch|is no longer the monarch|took the initiative|no longer has the initiative)\.$/,
  );
  if (role && seat(role[1]) >= 0)
    return {
      type: role[2].endsWith('monarch') ? 'monarch' : 'initiative',
      player: seat(role[1]),
      active: !role[2].includes('no longer'),
    };
  return { type: 'note', label: event };
}

function lifeHistoryEntry(event, players) {
  const { type, delta, total, life, active } = event;
  let label = String(event.label || 'Game event');
  let value = label;
  let details = event.detail ? [String(event.detail)] : [];
  const icons = {
    life: ICONS.heart,
    poison: phyrexianSvg(16),
    damage: cmdrDmgSvg(16),
    monarch: CROWN_SVG,
    initiative: INITIATIVE_SVG,
    dungeon: DUNGEON_SVG,
    'first-player': ICONS.spark,
    restart: ICONS.history,
    win: ICONS.spark,
    defeat: ICONS.grave,
    revive: ICONS.heart,
    note: ICONS.list,
  };
  const unit = { life: 'Life', poison: 'Poison', damage: `${lifeLeaderWord()} damage` }[type];
  if (typeof unit === 'string') {
    value = `${delta > 0 ? '+' : '−'}${Math.abs(delta)}`;
    label = `${value} ${unit.toLowerCase()}`;
    details = [`${unit} total ${total - delta} → ${total}`];
    if (type === 'damage') {
      const source = players[event.from]?.name || event.source;
      if (source) details.unshift(`From ${source}`);
      details.push(`Life total ${life + delta} → ${life}`);
    }
  } else if (type === 'monarch' || type === 'initiative') {
    value = active ? '+' : '−';
    label =
      type === 'monarch'
        ? active
          ? 'Became monarch'
          : 'Lost monarch'
        : active
          ? 'Took initiative'
          : 'Lost initiative';
  }

  const player = Number.isInteger(event.player) ? players[event.player]?.name : null;
  return {
    player,
    value,
    label,
    details,
    icon: Object.hasOwn(icons, type) ? icons[type] : ICONS.list,
  };
}

function openLifeHistoryDetail(entry, button) {
  const id = 'lifeHistoryDetail';
  if (reusableDialog(id)) return;
  const historyPanel = button.closest('.life-history-screen');
  const dialog = document.createElement('div');
  dialog.id = id;
  dialog.className = 'deckpick-scrim';
  const details = [entry.player, ...entry.details].filter(Boolean);
  dialog.innerHTML = /* HTML */ `<section
    class="deckpick app-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="lifeHistoryDetailTitle"
    ${details.length ? 'aria-describedby="lifeHistoryDetailDescription"' : ''}
  >
    <span class="hub-icon dialog-icon" aria-hidden="true">${entry.icon}</span>
    <h2 id="lifeHistoryDetailTitle">${escapeHtml(entry.label)}</h2>
    ${details.length ? `<div id="lifeHistoryDetailDescription">${details.map((line) => `<p>${escapeHtml(line)}</p>`).join('')}</div>` : ''}
  </section>`;
  const close = () => brSheetClose(id);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  wireAppDialogKeys(dialog, close);
  brSheetOpen(dialog, id, () => {
    historyPanel.inert = false;
    if (button.isConnected) button.focus({ preventScroll: true });
  });
  historyPanel.inert = true;
  dialog.querySelector('.dialog-close').focus({ preventScroll: true });
}

// Keep tap-level edits while this table is open. The visible log merges adjacent taps.
// A new or restored game gets its own history array and cannot undo into another game.
const tableEdits = new WeakMap();
function currentTableEdits() {
  const history = state.life.history;
  if (!tableEdits.has(history)) tableEdits.set(history, {undo:[],redo:[]});
  return tableEdits.get(history);
}
function captureTableEdit() {
  return {
    entries: state.life.history.slice(),
    winner: state.life._winLogged,
    seats: state.life.players.map(({life,poison,dmg,defeated,initiative,monarch,dg,dgDone}) =>
      ({life,poison,dmg:dmg.slice(),defeated,initiative,monarch,dg,dgDone:{...dgDone}})),
  };
}
function recordTableEdit() {
  const {undo,redo} = currentTableEdits();
  undo.push(captureTableEdit());
  if (undo.length > LIFE_HISTORY_LIMIT) undo.shift();
  redo.length = 0;
}
function stepTableEdit(action) {
  const edits = currentTableEdits();
  const saved = edits[action].pop();
  if (!saved || saved.seats.length !== state.life.players.length) return;
  edits[action==='undo'?'redo':'undo'].push(captureTableEdit());
  state.life.history.splice(0,state.life.history.length,...saved.entries);
  state.life._winLogged = saved.winner;
  saved.seats.forEach((seat,index) => {
    const player = state.life.players[index];
    Object.assign(player,seat);
    delete player._delta;
    delete player._pzDelta;
    delete player._dmgDelta;
  });
  const scroll = document.querySelector('.life-history-scroll');
  const left = scroll.scrollLeft;
  renderLifeOverlay();
  document.querySelector('.life-history-scroll').scrollLeft = left;
  document.querySelector('[data-history-step="'+action+'"]:enabled')?.focus({preventScroll:true});
}

function renderHistoryPanel() {
  if (!state.life.historyOpen) return;
  const players = ensureLifePlayers();
  const events = state.life.history
    .map((event) => lifeHistoryEvent(event, players))
    .filter(Boolean);
  const entries = events.map((event) => lifeHistoryEntry(event, players));
  const rows = entries.map(({ player, value, label, icon }, index) => {
    const accessibleLabel = escapeHtml([player, label].filter(Boolean).join(', ')).replaceAll(
      '"',
      '&quot;',
    );
    const entry = /* HTML */ `<button
      type="button"
      class="life-history-entry"
      data-history-entry="${index}"
      aria-label="${accessibleLabel}"
      aria-haspopup="dialog"
    >
      <span class="life-history-icon" aria-hidden="true">${icon}</span>
      <span class="life-history-value">${escapeHtml(value)}</span>
    </button>`;
    const cells = player
      ? players.map((_, seat) => `<td>${seat === events[index].player ? entry : ''}</td>`).join('')
      : `<td class="life-history-table-event" colspan="${players.length}">${entry}</td>`;
    return `<tr class="life-history-row">${cells}</tr>`;
  });
  const panel = document.getElementById('lifeHistoryPanel');
  panel.innerHTML = /* HTML */ `<section
    class="life-history-screen life-popup dialog-fade"
    role="dialog"
    aria-modal="true"
    aria-label="History"
  >
    <header class="life-history-heading">
      <button type="button" class="life-popup-close" data-life-close aria-label="Close history">
        ${ICONS.close}
      </button>
      <h2>History</h2>
      <div class="history-steps">
        ${['undo','redo'].map(action=>`<button type="button" aria-label="${action==='undo'?'Undo':'Redo'}"
          data-history-step="${action}" ${currentTableEdits()[action].length?'':'disabled'}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M8 4L3 9L8 14M3 9H15A5.5 5.5 0 0 1 15 20H11"/>
          </svg></button>`).join('')}
      </div>
    </header>
    <div class="life-history-scroll" tabindex="0" role="region" aria-label="Game timeline">
      <table
        class="life-history-table"
        aria-label="Game events, newest first"
        style="--history-table-width: ${Math.max(100, players.length * 24)}%"
      >
        <thead>
          <tr>
            ${players.map((player, index) => `<th scope="col"><span class="life-history-seat" style="--seat-color: ${PLAYER_COLORS[index % PLAYER_COLORS.length].base}"></span>${escapeHtml(player.name)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${rows.length ? rows.join('') : `<tr><td class="life-history-empty" colspan="${players.length}">No events yet.</td></tr>`}
        </tbody>
      </table>
    </div>
  </section>`;
  panel.querySelectorAll('[data-history-step]').forEach(button=>{
    button.onclick=()=>stepTableEdit(button.dataset.historyStep);
  });
  panel.querySelector('.life-history-table').addEventListener('click', (event) => {
    const button = event.target.closest('[data-history-entry]');
    if (button) openLifeHistoryDetail(entries[button.dataset.historyEntry], button);
  });
}
