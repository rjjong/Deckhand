function leRounds(e, main, side, controls) {
  const host = leHost(e),
    round = e.matches.at(-1),
    mine = leMatch(e);
  const score = (s) =>
    s.winner
      ? s.winner === 'draw'
        ? 'Draw'
        : 'Winner · ' + leName(e, s.winner)
      : s.a + '–' + s.b + (s.d ? ' · ' + s.d + ' drawn' : '');
  const label = (t) =>
    t.pod
      ? t.pod.map((id) => leName(e, id)).join(' · ') + (t.result ? '<br>' + score(t.result) : '')
      : leName(e, t.a) + ' ' + (t.result ? score(t.result) : 'vs') + ' ' + leName(e, t.b);
  function actions(t) {
    if (!t.b) return '';
    const canConfirm = t.proposed && (host || t.proposed.by !== e.me);
    return `${t.proposed ? `<small>${leName(e, t.proposed.by)} proposed ${score(t.proposed)}</small>` : ''}
      <div class="le-buttons">${canConfirm ? leButton('confirm:' + t.id, 'Confirm result', 'primary') : ''}
      ${host || !t.result ? leButton('score:' + t.id, t.result ? 'Override' : t.proposed ? 'Edit score' : 'Enter result') : ''}</div>`;
  }
  if (e.phase === 'round') {
    const final = e.matches.length >= e.totalRounds || leRoster(e).length < 2;
    const ready = round.every((t) => t.result);
    main.push(`<section class="le-box le-focus"><h2>${lePhase(e)}</h2>${leClock(e, mine?.extra)}${controls}
      ${
        mine
          ? mine.b
            ? `<small>Table ${round.indexOf(mine) + 1}</small><h2>${label(mine)}</h2>
      ${mine.result ? '' : leButton('life:' + mine.id, leIcon(ICONS.heart) + ' Life Tracker', 'primary wide')}
      ${actions(mine)}`
            : '<p>You have a bye this round.</p>'
          : leMe(e)?.dropped
            ? '<p>You dropped from the remaining rounds.</p>'
            : ''
      }</section>`);
    if (host) {
      main.push(
        leButton(
          final ? 'finish' : 'round',
          final ? 'Finish event' : 'Start round ' + (e.matches.length + 1),
          'primary wide',
          !ready,
        ),
      );
      if (!final && ready) main.push(leButton('finish', 'Finish early'));
    }
    const swappable =
      e.kind !== 'constructed' &&
      round.filter((t) => !t.b || (!t.result && !t.proposed)).length > 1;
    side.push(
      leSection(
        'Tables · ' + round.filter((t) => t.result).length + ' / ' + round.length,
        round
          .map(
            (t, i) => `
      <div class="le-table-row le-stack"><small>Table ${i + 1}${t.extra ? ' · +' + t.extra / 60000 + ' min' : ''}</small>
      <strong>${label(t)}</strong>${host && mine !== t ? actions(t) : ''}
      ${host && t.b && !t.result ? `<div class="le-buttons">${leButton('extend:' + t.id, '+5 min')}${leClock(e, t.extra)}</div>` : ''}
      </div>`,
          )
          .join('') + (host && swappable ? leButton('swap', 'Swap players') : ''),
        host || !mine,
        'tables',
      ),
    );
  }
  if (e.standings.length) {
    const rows = e.standings
      .map(
        ({ id, w, l, d, pts }, i) => `<details data-fold="player-${id}"><summary class="le-rank">
      <strong>${i + 1} · ${leName(e, id)}${id === e.me ? ' <em>· You</em>' : ''}</strong>
      <span>${w}–${l}–${d}</span><b>${pts} pts</b></summary>
      ${e.matches
        .map((r, j) => {
          const t = r.find((t) => leAtTable(t, id));
          return t ? `<small>Round ${j + 1} · ${label(t)}</small>` : '';
        })
        .join('')}</details>`,
      )
      .join('');
    main.push(leSection(leDone(e) ? 'Final standings' : 'Standings', rows, true));
  }
  const history = leDone(e) ? e.matches : e.matches.slice(0, -1);
  if (history.length)
    side.push(
      leSection(
        'Match history',
        history
          .map(
            (r, i) =>
              `<h3>Round ${i + 1}</h3>` +
              r
                .map((t) =>
                  leRow(
                    label(t),
                    '',
                    t.b && host && !leDone(e) ? leButton('score:' + t.id, 'Override') : '',
                  ),
                )
                .join(''),
          )
          .reverse()
          .join(''),
        leDone(e),
      ),
    );
}
function limitedScore(e, t) {
  const score = t.proposed || t.result || { a: 0, b: 0, d: 0 };
  const max = (e.bestOf + 1) / 2;
  const field = (k, title, n) =>
    `<label class="le-number">${title}<input type="number" name="${k}" required value="${score[k]}" min="0" max="${n}"></label>`;
  const fields = t.pod
    ? `<label>Winner<select name="winner" data-nsel required>
    <option value="">Choose a result</option>
    ${[...t.pod, 'draw'].map((id) => `<option value="${id}" ${score.winner === id ? 'selected' : ''}>${id === 'draw' ? 'Draw' : leName(e, id)}</option>`).join('')}
    </select></label>`
    : `<small>Best of ${e.bestOf} · Games won</small>${field('a', leName(e, t.a), max)}${field('b', leName(e, t.b), max)}${field('d', 'Draws', 9)}`;
  const box = limitedDialog(
    t.result ? 'Override result' : 'Match result',
    `<form class="le-stack">
    ${fields}
    <button class="le-btn primary">${leHost(e) ? 'Record result' : 'Submit result'}</button></form>`,
  );
  box.querySelector('form').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements;
    const data = {
      match: t.id,
      rev: e.rev,
      ...(t.pod ? { winner: f.winner.value } : { a: +f.a.value, b: +f.b.value, d: +f.d.value }),
    };
    if (!t.pod && Math.min(data.a, data.b) >= max) {
      box.querySelector('[data-error]').textContent = 'Both players cannot win the match.';
      return;
    }
    if (await limitedAction('score', data, box)) limitedCloseDialog(box);
  };
}
function limitedSwap(e) {
  const options = e.matches
    .at(-1)
    .map((t, i) =>
      t.b && (t.result || t.proposed)
        ? ''
        : [t.a, t.b]
            .filter(Boolean)
            .map((id) => `<option value="${id}">Table ${i + 1} · ${leName(e, id)}</option>`)
            .join(''),
    )
    .join('');
  const box = limitedDialog(
    'Swap players',
    `<form class="le-stack">${['First', 'Second']
      .map(
        (title, i) => `<label>${title} player<select data-nsel name="p${i}" required>
    <option value="">Choose player</option>${options}</select></label>`,
      )
      .join('')}<button class="le-btn primary">Swap seats</button></form>`,
  );
  box.querySelector('form').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target.elements;
    if (await limitedAction('swap', { first: f.p0.value, second: f.p1.value, rev: e.rev }, box))
      limitedCloseDialog(box);
  };
}

// The organizer controls one deadline. Use monotonic time between samples so
// a device clock change can't move a pick or a round.
function limitedLeft(e, extra = 0) {
  return Math.max(0, (e.remaining || e.ends - limited.offset - performance.now()) + extra);
}
function limitedTime(ms) {
  const n = Math.ceil(ms / 1000);
  return [Math.floor(n / 60), n % 60].map((v) => String(v).padStart(2, '0')).join(':');
}
function leClock(e, extra = 0) {
  return `<time data-clock="${e.id}" data-extra="${extra}">${limitedTime(limitedLeft(e, extra))}${e.remaining ? ' ⏸' : ''}</time>`;
}
function limitedTick() {
  if (document.hidden) return;
  const clocks = document.querySelectorAll('time[data-clock]');
  const active = limited.event || limited.events.find((e) => leActive(e));
  if (!clocks.length && !limited.table && !active?.ends) {
    clearInterval(limited.tick);
    limited.tick = null;
    return;
  }
  limited.tick ??= setInterval(limitedTick, 200);
  for (const time of clocks) {
    const e = limited.events.find((e) => e.id === time.dataset.clock);
    if (!e) continue;
    const left = limitedLeft(e, +time.dataset.extra);
    const value = (left ? limitedTime(left) : 'Time called') + (e.remaining ? ' ⏸' : '');
    if (time.textContent !== value) time.textContent = value;
    time.classList.toggle('low', !e.remaining && left <= (e.phase === 'pick' ? 5000 : 60000));
  }
  if (limited.table) limitedLifeClock();
  if (!active?.ends) return;
  const extra = leMatch(active)?.extra || 0;
  const mark = active.id + '-' + active.ends + '-' + extra;
  const left = limitedLeft(active, extra),
    prev = limited.lastWarning;
  limited.lastWarning = { mark, left };
  if (!prev || prev.mark !== mark || !prev.left) return;
  const minute = ['round', 'build'].includes(active.phase) && prev.left > 60000 && left <= 60000;
  if ((left && !minute) || !limitedPref('le-warnings')) return;
  const duration = minute ? 120 : active.phase === 'pick' ? 70 : 400;
  if (limitedPref('le-vibrate')) navigator.vibrate?.(duration);
  if (limitedPref('le-sound') && limited.audio?.state === 'running') {
    const ctx = limited.audio,
      osc = ctx.createOscillator(),
      gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration / 1000);
    osc.frequency.value = minute ? 660 : 880;
    osc.start();
    osc.stop(ctx.currentTime + duration / 1000);
  }
}
document.addEventListener(
  'pointerdown',
  () => {
    if (state.screen !== 'limited' || !window.AudioContext || !limitedPref('le-sound')) return;
    try {
      limited.audio ??= new AudioContext();
      if (limited.audio.state === 'suspended') limited.audio.resume().catch(() => {});
    } catch {}
  },
  { passive: true },
);

function limitedLife(e, t) {
  if (!t?.b || leMatch(e)?.id !== t.id || state.lifeOpen) return;
  const seats = t.pod || [t.a, t.b];
  const names = [...seats.filter((id) => id !== e.me), e.me].map(
    (id) => e.players.find((p) => p.id === id).name,
  );
  if (state.life.setupDone) lifeAutosave({ immediate: true });
  limited.table = { id: t.id, original: state.life, right: false };
  state.life =
    limited.resume?.id === t.id
      ? limited.resume.game
      : {
          count: names.length,
          layout: LIFE_LAYOUTS.find((l) => l.count === names.length).id,
          format:
            e.format === 'predh'
              ? 'commander'
              : LIFE_FMTS.includes(e.format)
                ? e.format
                : 'constructed',
          players: null,
          _keepNames: names,
          history: [],
          turnNum: 1,
          turnIdx: null,
          startIdx: null,
          setupDone: true,
          turnElapsedMs: 0,
          turnStartedAt: null,
          expandedIdx: null,
          settings: { ...state.life.settings, turnTimer: false },
        };
  ensureLifePlayers();
  openLifeOverlay();
}
function limitedLifeClock() {
  const center = document.getElementById('lifeCogBtn');
  if (!center || !limited.table) return;
  const e = limited.event,
    t = e && leMatch(e);
  const valid = e?.phase === 'round' && t?.id === limited.table.id;
  const left = valid ? limitedLeft(e, t.extra) : 0;
  const label = valid ? (e.remaining ? 'Paused' : 'Round ' + e.matches.length) : 'Ended';
  center.classList.add('le-life-clock');
  center.title = state.life.menuOpen ? 'Leave Life Tracker' : 'Menu · hold to rotate timer';
  center.style.setProperty('--life-turn-rotation', limited.table.right ? '-90deg' : '90deg');
  center.querySelector('.life-turn-display').hidden = false;
  const time = center.querySelector('#lifeTurnTime');
  const value = limitedTime(left);
  if (time.textContent !== value) time.textContent = value;
  const phase = center.querySelector('.life-turn-number');
  if (phase.textContent !== label) phase.textContent = label;
  center.setAttribute('aria-description', label + ' · ' + value + ' · ' + center.title);
}
function limitedLeaveLife() {
  if (!limited.table) return;
  limited.resume = { id: limited.table.id, game: state.life };
  state.life = limited.table.original;
  limited.table = null;
  if (state.screen === 'limited') limitedPaint();
}
