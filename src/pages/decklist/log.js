function mountDeckDialog(d, { id, title, closeId, closeLabel, trigger = document.activeElement, onClose }) {
  const root = document.createElement('div');
  root.id = id + 'Overlay';
  root.className = 'deckpick-scrim deck-workspace deck-dialog-scrim';
  root.innerHTML = `<section class="deckpick transfer-dialog deck-dialog" role="dialog" aria-modal="true" aria-label="${title}">
    ${transferHeaderHtml(title, d.name || 'Untitled deck', closeId, '', closeLabel)}
    <div class="transfer-body"></div>
    <div class="deck-dialog-actions" hidden></div>
  </section>`;
  const parent = trigger?.closest('#menuPop, #logGameOverlay');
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
    onClose?.();
  });
  root.addEventListener('click', (event) => {
    if (event.target === root) closeTopOverlay();
  });
  root.querySelector('.transfer-close').addEventListener('click', closeTopOverlay);
  wireAppDialogKeys(root, closeTopOverlay);
  return root;
}

function gameAddButton(dialog, label, action) {
  const panel = dialog.querySelector('.deck-dialog');
  const fab = panel.querySelector('.game-add') || document.createElement('button');
  fab.type = 'button';
  fab.className = 'deck-fab game-add';
  fab.title = label;
  fab.setAttribute('aria-label', label);
  fab.innerHTML = ICONS.plus;
  fab.onclick = action;
  panel.append(fab);
  return fab;
}

function gameIsOneOnOne(deck) {
  return deckIsConstructed(deck) || deckFormat(deck) === 'duel';
}

// The form owns its participant list. Keep only the chosen names and IDs
// with this game, not the contents of anyone's shared library.
function gameParticipantsEditor(oneOnOne) {
  const box = document.createElement('section');
  box.className = 'glog-section game-players';
  const limit = oneOnOne ? 1 : 7;
  const players = [];
  let friends, winner, result, changed;
  const displayName = (friend) => friend.nickname ||
    (friend.name && friend.name !== friend.handle ? friend.name : 'Deckhand player');
  const available = () => friends.filter((f) => !players.some((p) => p.friend.handle === f.handle));
  const requests = new Map();
  function sharedDecks(friend) {
    if (!friend.remote || friend.publicOnly) return Promise.resolve(friend.decks || []);
    const { handle, requestId } = friend;
    if (!requests.has(handle)) {
      const request = groupCall('decks', { handle, requestId }).then((reply) => {
        if (reply.unsupported) throw Error('Sharing unavailable');
        return reply.decks || [];
      });
      requests.set(handle, request);
      request.catch(() => requests.delete(handle));
    }
    return requests.get(handle);
  }
  function button(parent, text, action, className = '') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.textContent = text;
    b.onclick = action;
    parent.append(b);
    return b;
  }
  function openPicker(trigger, player) {
    if (reusableDialog('gamePickerOverlay')) return;
    let visible;
    const dialog = mountDeckDialog({name: player ? displayName(player.friend) : 'Participants'}, {
      id: 'gamePicker', title: player ? 'Shared decks' : 'Add friend', trigger,
      closeId: 'gamePickerClose', closeLabel: 'Close picker',
      onClose() {
        visible?.disconnect();
        if (!player) return;
        changed();
        box.querySelectorAll('.game-player-deck')[players.indexOf(player)]?.focus({preventScroll:true});
      },
    });
    const body = dialog.querySelector('.transfer-body');
    const close = dialog.querySelector('.transfer-close');
    close.focus({preventScroll:true});
    function promptName(kind, save) {
      const guest = kind === 'player';
      const fab = dialog.querySelector('.game-add');
      dialog.inert = true;
      openInAppPrompt(guest ? 'Player name' : 'Deck name', 'Name', '', (value) => {
        dialog.inert = false;
        if (value?.trim()) save(value.trim());
        else fab.focus({preventScroll:true});
      }, {
        confirmLabel: 'Add ' + kind,
        maxLength: guest ? 60 : 99,
        setup(input) {
          const message = document.createElement('small');
          message.setAttribute('role','status');
          input.after(message);
          const submit = document.getElementById('iapOk');
          input.oninput = () => {
            const name = input.value.trim().toLowerCase();
            const duplicate = guest && players.some((p) => p.guest && p.friend.name.toLowerCase() === name);
            message.textContent = duplicate ? 'This player is already in the game.' : '';
            message.hidden = !duplicate;
            submit.disabled = !name || duplicate;
          };
          input.oninput();
        },
      });
    }
    function showDecks() {
      visible?.disconnect();
      dialog.querySelector('[role="dialog"]').setAttribute('aria-label', 'Shared decks');
      dialog.querySelector('h2').textContent = 'Shared decks';
      dialog.querySelector('.transfer-heading p').textContent = displayName(player.friend);
      body.classList.remove('pg-body');
      body.replaceChildren();
      body.scrollTop = 0;
      const select = (deck) => {
        player.deck = deck;
        closeTopOverlay();
      };
      const none = button(body, 'None of these', () => select(null), 'game-no-deck');
      gameAddButton(dialog, 'Enter deck name', () => promptName('deck', (name) => {
        select({id:'manual:' + uid(), name});
      }));
      const section = document.createElement('div');
      section.className = 'pg-category';
      section.innerHTML = '<div class="deck-grid"><small class="pg-deck-status" role="status">Loading shared decks…</small></div>';
      body.append(section);
      const grid = section.firstElementChild;
      const status = grid.firstElementChild;
      none.focus({preventScroll:true});
      sharedDecks(player.friend).then((decks) => {
        if (!grid.isConnected) return;
        if (!decks.length) {
          status.textContent = player.guest ? 'Tap + to enter a deck name.' : 'No shared decks yet. Tap + to enter a deck name.';
          return;
        }
        status.remove();
        for (const deck of decks) {
          const tile = button(grid, '', () => select(deck), 'deck-tile library-tile');
          fillSharedDeckTile(tile, deck);
          tile.setAttribute('aria-pressed', String(deck.id === player.deck?.id));
        }
      }, () => {
        status.textContent = 'Shared decks are temporarily unavailable.';
        button(status, 'Retry', showDecks);
      });
    }
    async function showFriends() {
      body.classList.add('pg-body');
      body.replaceChildren();
      gameAddButton(dialog, 'Enter name', () => promptName('player', (name) => {
        player = {guest:true, friend:{handle:'guest:' + uid(), name}};
        players.push(player);
        closeTopOverlay();
      }));
      const hint = 'Tap + to enter a player’s name.';
      if (!groupAccount()) {
        body.textContent = hint;
        return;
      }
      const roster = document.createElement('div');
      roster.className = 'pg-body';
      roster.textContent = 'Loading friends…';
      body.append(roster);
      try {
        friends ??= ((await groupCall('list')).friends || []).sort((a,b) => displayName(a).localeCompare(displayName(b)));
      } catch {
        roster.textContent = 'Couldn’t load friends.';
        button(roster, 'Retry', showFriends, 'game-no-deck');
        return;
      }
      if (!roster.isConnected) return;
      roster.textContent = available().length ? '' : hint;
      // Remote counts need a separate lookup. Only request visible rows and
      // share the in-flight response with the deck chooser.
      const remoteRows = new Map();
      const deckCount = (decks) => decks.length === 1 ? '1 shared deck' : decks.length + ' shared decks';
      visible = new IntersectionObserver((entries) => {
        for (const {target, isIntersecting} of entries) if (isIntersecting) {
          visible.unobserve(target);
          const count = target.querySelector('small');
          sharedDecks(remoteRows.get(target)).then(
            (decks) => { count.textContent = deckCount(decks); },
            () => { count.textContent = 'Shared decks unavailable'; },
          );
        }
      }, {root:body});
      for (const friend of available()) {
        const row = button(roster, '', () => {
          player = {friend};
          players.push(player);
          showDecks();
        }, 'pg-person');
        row.innerHTML = '<span class="pg-initial" aria-hidden="true"></span><span class="pg-person-text"><strong></strong><small>Loading shared decks…</small></span>';
        playerAvatar(row.firstElementChild, friend);
        row.querySelector('strong').textContent = displayName(friend);
        if (friend.remote && !friend.publicOnly) {
          remoteRows.set(row, friend);
          visible.observe(row);
        } else row.querySelector('small').textContent = deckCount(friend.decks || []);
      }
    }
    if (player) showDecks();
    else void showFriends();
  }
  function paint() {
    box.innerHTML = '<h3>Participants</h3>';
    for (const player of players) {
      const { friend, deck } = player;
      const name = displayName(friend);
      const row = document.createElement('div');
      row.className = 'game-player';
      const details = document.createElement('button');
      details.className = 'game-player-deck';
      details.type = 'button';
      details.setAttribute('aria-haspopup', 'dialog');
      details.onclick = () => openPicker(details, player);
      details.innerHTML = '<strong></strong><small></small>';
      details.firstElementChild.textContent = name;
      details.lastElementChild.textContent = deck?.name || (player.guest ? 'Guest · Choose deck' : 'Choose deck · Optional');
      row.append(details);
      if (result === 'L') {
        const win = button(row, 'Winner', () => {
          winner = winner === friend.handle ? null : friend.handle;
          paint();
        });
        win.setAttribute('aria-label', 'Winner · ' + name);
        win.setAttribute('aria-pressed', winner === friend.handle);
      }
      const remove = button(row, '', () => {
        if (winner === friend.handle) winner = null;
        players.splice(players.indexOf(player), 1);
        changed();
      });
      remove.innerHTML = ICONS.close;
      remove.setAttribute('aria-label', 'Remove ' + name);
      box.append(row);
    }
    if (players.length < limit) {
      const add = button(box, 'Add friend', () => openPicker(add));
      add.setAttribute('aria-haspopup', 'dialog');
    }
  }
  return {
    get count() { return players.length; },
    mount(slot, res, onChange) {
      result = res;
      changed = onChange;
      if (res !== 'L') winner = null;
      slot.replaceWith(box);
      paint();
    },
    save(entry) {
      if (!players.length) return;
      entry.participants = players.map(({friend, deck}) => ({
        handle: friend.handle, name: displayName(friend),
        ...(deck && {deckId: deck.id, deckName: deck.name}),
      }));
      if (winner && entry.res === 'L') entry.winner = winner;
      if (oneOnOne && !entry.opp && players[0].deck) entry.opp = players[0].deck.name.slice(0, 99);
    },
  };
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
  gameAddButton(dialog, 'Log a game', () => openLogGameOverlay(d)).id = 'logGameBtn';
  box.dataset.deckId = d.id;
  refreshDeckLog(d);
  dialog.querySelector('.transfer-close').focus({ preventScroll: true });
}

function refreshDeckLog(d) {
  const rate = document.querySelector('#deckWinRate strong');
  if (rate && state.activeDeckId === d.id) rate.textContent = deckWinRateLabel(d);
  const box = document.getElementById('deckLogBody');
  if (!box || box.dataset.deckId !== d.id) return false;
  box.innerHTML = deckLogHtml(d);
  wireDeckLog(d, box);
  return true;
}

function wireDeckLog(d, root) {
  if (!root) return;
  const find = (id) => root.querySelector('#' + id);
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
  const oneOnOne = gameIsOneOnOne(d);
  const log = (d.playLog || []).slice().reverse();
  const statHtml = st
    ? `<div class="glog-stats">
      <div class="glog-chip"><b>${st.games}</b>Games</div>
      <div class="glog-chip"><b>${st.wins}–${st.losses}</b>Win rate ${st.winrate}%</div>
      ${st.avgTurns !== null ? `<div class="glog-chip"><b>${st.avgTurns}</b>Avg turns</div>` : ''}
      ${st.avgDead !== null ? `<div class="glog-chip"><b>${st.avgDead}</b>Avg dead turns</div>` : ''}
      <div class="glog-chip"><b>${st.troublePct}%</b>Mana trouble</div>
      ${(() => {
        if (!oneOnOne) return '';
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
    : `<p class="empty-note" style="padding:8px 0 4px;">Log your first game to see this deck’s win rate.</p>`;
  const rows = log
    .map((g, i) => {
      const idx = d.playLog.length - 1 - i;
      const dt = new Date(g.t || Date.now());
      const bits = [];
      const players = Array.isArray(g.participants) ? g.participants.filter((p) => p?.name) : [];
      const describe = (p) => [p.name, p.deckName].filter(Boolean).join(' · ');
      const winner = g.res === 'L' && players.find((p) => p.handle === g.winner);
      if (winner) bits.push('Winner · ' + describe(winner));
      else if (g.opp) bits.push('vs ' + g.opp);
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
          ...players.map((p) => [p === winner ? 'Winner' : 'Participant', describe(p)]),
          [trS('Ended by'), g.by || '—'],
          ...(oneOnOne
            ? [
                ...(g.opp && g.opp !== players[0]?.deckName ? [[trS('Opponent'), g.opp]] : []),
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
    ${rows ? `<button class="ghost-btn" id="glogToggle" data-lbl="${'Games'} (${log.length})" style="width:100%;margin-top:8px;">${foldIcoHtml(state._glogOpen)} ${'Games'} (${log.length})</button><div class="glog-list" id="glogList"${state._glogOpen ? '' : ' style="display:none;"'}>${rows}</div>` : ''}
  </div>`;
  return `${playLogPanel}${deckIsConstructed(d) ? matchupPanelHtml(d) : ''}`;
}
