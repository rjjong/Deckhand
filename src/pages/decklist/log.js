function mountDeckDialog(d, { id, title, closeId, closeLabel, trigger = document.activeElement }) {
  const root = document.createElement('div');
  root.id = id + 'Overlay';
  root.className = 'deckpick-scrim deck-workspace deck-dialog-scrim';
  root.innerHTML = `<section class="deckpick transfer-dialog deck-dialog" role="dialog" aria-modal="true" aria-label="${title}">
    ${transferHeaderHtml(title, d.name || 'Untitled deck', closeId, '', closeLabel)}
    <div class="transfer-body"></div>
    <div class="deck-dialog-actions" hidden></div>
  </section>`;
  const parent = trigger?.closest('#menuPop');
  const wasInert = parent?.inert;
  if (parent) parent.inert = true;
  document.body.appendChild(root);

  const viewport = window.visualViewport;
  const events = new AbortController();
  const fit = () => {
    if (!viewport) return;
    root.style.top = viewport.offsetTop + 'px';
    root.style.height = viewport.height + 'px';
  };
  fit();
  viewport?.addEventListener('resize', fit, { signal: events.signal });
  viewport?.addEventListener('scroll', fit, { signal: events.signal });
  pushOverlay(id, () => {
    events.abort();
    fadeDialog(root);
    if (parent?.isConnected) parent.inert = wasInert;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  });
  root.addEventListener('click', (event) => {
    if (event.target === root) closeTopOverlay();
  });
  root.querySelector('.transfer-close').addEventListener('click', closeTopOverlay);
  wireAppDialogKeys(root, closeTopOverlay);
  return root;
}

function openDeckLog(d, trigger) {
  if (reusableDialog('deckLogOverlay')) return;
  const dialog = mountDeckDialog(d, {
    id: 'deckLog',
    title: 'Deck Log',
    closeId: 'deckLogClose',
    closeLabel: 'Close Deck Log',
    trigger,
  });
  const box = dialog.querySelector('.transfer-body');
  box.classList.add('deck-log');
  box.id = 'deckLogBody';
  box.dataset.deckId = d.id;
  refreshDeckLog(d);
  dialog.querySelector('.transfer-close').focus({ preventScroll: true });
}

function refreshDeckLog(d) {
  const box = document.getElementById('deckLogBody');
  if (!box || box.dataset.deckId !== d.id) return false;
  box.innerHTML = deckLogHtml(d);
  wireDeckLog(d, box);
  return true;
}

function wireDeckLog(d, root) {
  if (!root) return;
  const find = (id) => root.querySelector('#' + id);
  find('logGameBtn')?.addEventListener('click', () => openLogGameOverlay(d));
  if (deckIsConstructed(d)) wireMatchupPanel(d);
  find('glogToggle')?.addEventListener('click', () => {
    state._glogOpen = !state._glogOpen;
    const l = find('glogList');
    if (l) l.style.display = state._glogOpen ? '' : 'none';
    const t = find('glogToggle');
    if (t) t.innerHTML = foldIcoHtml(state._glogOpen) + ' ' + escapeHtml(t.dataset.lbl || '');
  });
  root.querySelectorAll('.glog-row').forEach((r) =>
    r.addEventListener('click', (e) => {
      if (e.target.closest('.glog-del')) return; // deleting is not expanding
      r.classList.toggle('open');
    }),
  );
  root.querySelectorAll('[data-dellog]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = parseInt(b.dataset.dellog, 10);
      openInAppConfirm(
        trS('Delete this game from the log?'),
        (ok) => {
          if (!ok) return;
          d.playLog.splice(i, 1);
          scheduleSave(d);
          refreshDeckLog(d);
        },
        { danger: true, ok: trS('Delete') },
      );
    }),
  );
}

function deckLogHtml(d) {
  const st = logStatsFor(d);
  const log = (d.playLog || []).slice().reverse();
  const statHtml = st
    ? `<div class="glog-stats">
      <div class="glog-chip"><b>${st.games}</b>Games</div>
      <div class="glog-chip"><b>${st.wins}–${st.losses}</b>Winrate ${st.winrate}%</div>
      ${st.avgTurns !== null ? `<div class="glog-chip"><b>${st.avgTurns}</b>Avg turns</div>` : ''}
      ${st.avgDead !== null ? `<div class="glog-chip"><b>${st.avgDead}</b>Avg dead turns</div>` : ''}
      <div class="glog-chip"><b>${st.troublePct}%</b>Mana trouble</div>
      ${(() => {
        if (!deckIsConstructed(d)) return '';
        const pd = (k) => {
          const gs = (d.playLog || []).filter((g) => g.play === k);
          return gs.length
            ? Math.round((gs.filter((g) => g.res === 'W').length / gs.length) * 100) + '%'
            : null;
        };
        return ['play', 'draw']
          .map((k) =>
            pd(k)
              ? `<div class="glog-chip"><b>${pd(k)}</b>${k === 'play' ? 'On the play' : 'On the draw'}</div>`
              : '',
          )
          .join('');
      })()}
    </div>
    ${st.topMvp.length ? `<div class="glog-tally"><span class="glog-tally-h">Top performers</span>${st.topMvp.map(([n, c]) => `<span class="glog-tag">${escapeHtml(n)} ×${c}</span>`).join('')}</div>` : ''}
    ${st.topWeak.length ? `<div class="glog-tally"><span class="glog-tally-h">Cut candidates</span>${st.topWeak.map(([n, c]) => `<span class="glog-tag weak">${escapeHtml(n)} ×${c}</span>`).join('')}</div>` : ''}`
    : `<p class="empty-note" style="padding:8px 0 4px;">No games logged yet — every logged game sharpens the picture: winrate, dead turns, which cards earn their slot and which don't.</p>`;
  const rows = log
    .map((g, i) => {
      const idx = d.playLog.length - 1 - i;
      const dt = new Date(g.t || Date.now());
      const bits = [];
      if (g.opp) bits.push('vs ' + g.opp);
      if (g.play) bits.push(g.play === 'draw' ? 'draw' : 'play');
      if (g.by) bits.push(g.by);
      if (g.pod && !g.opp && !g.play) bits.push(g.pod + 'p');
      if (typeof g.turns === 'number') bits.push('T' + g.turns);
      if (g.mana === 'screw') bits.push('screw');
      else if (g.mana === 'flood') bits.push('flood');
      if (typeof g.dead === 'number' && g.dead > 0) bits.push(g.dead + ' dead');
      // Collapsed: one summary line. Tapping the row unfolds EVERY field the
      // log dialog offers — result, ending, pod, turns, mulligans, mana, dead
      // turns, MVP, weakest, notes — right here in place.
      const manaTxt =
        g.mana === 'screw' ? trS('Screwed') : g.mana === 'flood' ? trS('Flooded') : trS('Smooth');
      const det =
        [
          [trS('Result'), g.res === 'W' ? trS('Won') : trS('Lost')],
          [trS('Ended by'), g.by || '—'],
          ...(deckIsConstructed(d)
            ? [
                [trS('Opponent'), g.opp || '—'],
                [
                  trS('Start'),
                  g.play === 'draw' ? 'On the draw' : g.play === 'play' ? 'On the play' : '—',
                ],
              ]
            : [[trS('Pod size'), g.pod ? g.pod + 'p' : '—']]),
          [trS('Turns'), typeof g.turns === 'number' ? g.turns : '—'],
          [trS('Mulligans'), typeof g.mull === 'number' ? g.mull : '—'],
          [trS('Mana'), manaTxt],
          [trS('Dead turns'), typeof g.dead === 'number' ? g.dead : '—'],
          [trS('MVP card'), g.mvp || '—'],
          [trS('Weakest card'), g.weak || '—'],
        ]
          .map(([k, v]) => `<div><b>${escapeHtml(String(k))}:</b> ${escapeHtml(String(v))}</div>`)
          .join('') + (g.note ? `<div><b>${'Notes'}:</b> ${escapeHtml(g.note)}</div>` : '');
      return /* HTML */ `<div class="glog-row">
        <span class="glog-res ${g.res === 'W' ? 'w' : 'l'}">${g.res}</span>
        <div class="glog-mid">
          <div class="glog-line1">
            ${dt.getDate()}/${dt.getMonth() + 1} · ${bits.map(escapeHtml).join(' · ') || '—'}
          </div>
          <div class="glog-detail">${det}</div>
        </div>
        <button class="icon-btn glog-del" data-dellog="${idx}" title="Delete">✕</button>
      </div>`;
    })
    .join('');
  const playLogPanel = `<div class="panel-card"><div class="panel-h">Play Log</div>
    ${statHtml}
    <button class="primary-btn" id="logGameBtn" style="margin-top:6px;">⊕ Log a game</button>
    ${rows ? `<button class="ghost-btn" id="glogToggle" data-lbl="${'Games'} (${log.length})" style="width:100%;margin-top:8px;">${foldIcoHtml(state._glogOpen)} ${'Games'} (${log.length})</button><div class="glog-list" id="glogList"${state._glogOpen ? '' : ' style="display:none;"'}>${rows}</div>` : ''}
  </div>`;
  return `${playLogPanel}${deckIsConstructed(d) ? matchupPanelHtml(d) : ''}`;
}
