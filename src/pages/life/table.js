// pages / life / table

function closeLifeMenuOnce() {
  if (!state.lifeOpen) {
    state.life.menuOpen = false;
    return;
  }
  if (state.life.menuOpen) {
    state.life.menuOpen = false;
    const menu = document.getElementById('lifeMenuPop');
    const shield = document.getElementById('lifeMenuShield');
    const center = document.getElementById('lifeCogBtn');
    const hub = document.getElementById('lifeHub');
    hub?._stopMenuKeys?.();
    for (const attr of ['role', 'aria-modal', 'aria-label']) hub?.removeAttribute(attr);
    paintLifeCenterButton();
    center?.focus({ preventScroll: true });
    menu?.classList.add('life-radial-closing');
    shield?.classList.add('life-menu-shield-closing');
    fadeDialog(menu, () => {
      menu?.remove();
      shield?.remove();
    });
  }
}

function wireLifeCenterButton(button) {
  const leaveTable = () => {
    dismissAllOverlays('life-panel');
    render();
  };
  const holdCenter = () => {
    if (limited.table) {
      limited.table.right = !limited.table.right;
      limitedLifeClock();
      return;
    }
    if (lifeTableTimerEnabled()) {
      passLifeTurn();
      return;
    }
    openInAppConfirm(
      'Your game is saved and can be resumed from the Life page.',
      (ok) => {
        if (ok) leaveTable();
      },
      { title: 'Leave Life Tracker?', ok: 'Leave', icon: 'return' },
    );
  };
  let timer;
  let ignoreClick = false;
  let start;
  const cancel = () => {
    clearTimeout(timer);
    start = null;
  };
  button.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    ignoreClick = false;
    if (state.life.menuOpen) return;
    start = event;
    button.setPointerCapture(event.pointerId);
    timer = setTimeout(() => {
      if (!button.isConnected) return;
      ignoreClick = true;
      holdCenter();
    }, 550);
  });
  button.addEventListener('pointermove', (event) => {
    if (
      start?.pointerId === event.pointerId &&
      Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 10
    ) {
      ignoreClick = true;
      cancel();
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    button.addEventListener(type, cancel);
  // Releasing a long press can synthesize a click on the newly exposed
  // backdrop above a short sheet, dismissing it before the user can respond.
  button.addEventListener('touchend', event => {
    if (ignoreClick && event.cancelable) event.preventDefault();
  }, { passive: false });
  button.addEventListener('contextmenu', (event) => event.preventDefault());
  button.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !event.shiftKey || event.repeat) return;
    event.preventDefault();
    if (state.life.menuOpen) leaveTable();
    else holdCenter();
  });
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    if (ignoreClick && event.detail) return;
    if (state.life.menuOpen) leaveTable();
    else {
      state.life.menuOpen = true;
      renderLifeOverlay();
    }
  });
}

/* 1.45 desk: measure the free strip of the top bar (between Back and the
   page buttons) so the page's name can sit in it. */
function deskCapFit() {
  if (!isDesk() || document.getElementById('root')?.hasAttribute('data-render-suspended')) return;
  const nav =
    document.querySelector('.app .brand-banner:not(.ov-nav)') ||
    document.querySelector('.brand-banner');
  if (!nav) return;
  const kids = Array.from(nav.children).filter((k) => k.getBoundingClientRect().width > 0);
  const sp = kids.findIndex((k) => k.classList.contains('spacer'));
  if (sp < 0) return;
  let L = 0,
    R = window.innerWidth;
  kids.slice(0, sp).forEach((k) => {
    L = Math.max(L, k.getBoundingClientRect().right);
  });
  kids.slice(sp + 1).forEach((k) => {
    R = Math.min(R, k.getBoundingClientRect().left);
  });
  const root = document.documentElement.style;
  root.setProperty('--capL', Math.round(L + 12) + 'px');
  root.setProperty('--capR', Math.round(window.innerWidth - R + 12) + 'px');
}

{
  let _cfT = 0;
  const go = () => {
    if (_cfT) return;
    _cfT = requestAnimationFrame(() => {
      _cfT = 0;
      try {
        deskCapFit();
      } catch (e) {}
    });
  };
  window.addEventListener('resize', go);
  try {
    new MutationObserver(go).observe(document.body, { childList: true });
  } catch (e) {}
  try {
    const a = document.querySelector('.app');
    if (a) new MutationObserver(go).observe(a, { childList: true });
  } catch (e) {}
  setTimeout(go, 300);
}

function phyrexianSvg(sz) {
  return `<svg viewBox="0 0 24 24" style="width:${sz || 18}px;height:${sz || 18}px;" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><ellipse cx="12" cy="12.5" rx="7.2" ry="6.4"/><line x1="12" y1="2.5" x2="12" y2="21.5"/></svg>`;
}

function cmdrDmgSvg(sz) {
  return `<svg viewBox="0 0 24 24" style="width:${sz || 18}px;height:${sz || 18}px;" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 4l11 11M19 4L8 15"/><path d="M13.5 17.5l5-5M5.5 12.5l5 5"/><path d="M16 15l4 4M8 15l-4 4"/></svg>`;
}

/* The pill on every life card: poison counters, and the highest commander
   damage this player has taken -- icon and number wear the colour of the
   card that dealt it. Follows the life-counter settings. */
function lifeBadgeHtml(p, idx) {
  const S = state.life.settings || {};
  let hi = 0,
    from = -1;
  (p.dmg || []).forEach((v, j) => {
    if (j !== idx && v > hi) {
      hi = v;
      from = j;
    } else if (j !== idx && v === hi) from = -1;
  });
  const col = from >= 0 ? PLAYER_COLORS[from % PLAYER_COLORS.length].base : '';
  const poison =
    S.poison !== false
      ? `<span class="lb-grp pz ${p.poison >= 10 ? 'danger' : ''}">${phyrexianSvg(19)}<b>${p.poison}</b></span>`
      : '';
  const cmd =
    S.admiralDamage !== false && lethalDmg() > 0
      ? `<span class="lb-grp cd ${hi ? 'hit' : ''} ${hi >= lethalDmg() ? 'danger' : ''}"${col ? ` style="--lbc:${col}"` : ''}>${cmdrDmgSvg(19)}<b>${hi}</b></span>`
      : '';
  return poison + cmd || '\u2620';
}

function ldeltaHtml(change, plusSide) {
  const side = plusSide ? 'plus' : 'minus';
  const now = Date.now();
  if (change?.turn !== (state.life.turnNum || 1) || (change.amount > 0) !== !!plusSide ||
      !Number.isFinite(change.at) || now < change.at || now - change.at >= LIFE_STREAK_MS)
    return `<span class="ldelta ${side}"></span>`;
  const text = (plusSide ? '+' : '−') + Math.abs(change.amount);
  return `<span class="ldelta ${side} show${change.fresh ? ' pop' : ''}"
    data-expires="${change.at + LIFE_STREAK_MS}">${text}</span>`;
}

// Expire only the labels. Rebuilding the table here interrupts other fingers,
// triggers autosaves and can restart a different seat's animation.
let lifeDeltaTimer;
function expireLifeDeltas() {
  clearTimeout(lifeDeltaTimer);
  const now = Date.now();
  let next = Infinity;
  for (const label of document.querySelectorAll('#lifeGrid .ldelta[data-expires]')) {
    const remaining = Number(label.dataset.expires) - now;
    if (remaining <= 0 || remaining > LIFE_STREAK_MS) {
      label.classList.remove('show', 'pop');
      label.textContent = '';
      delete label.dataset.expires;
    } else if (remaining <= 250) {
      label.classList.remove('show', 'pop');
      next = Math.min(next, remaining);
    } else next = Math.min(next, remaining - 250);
  }
  if (Number.isFinite(next)) lifeDeltaTimer = setTimeout(expireLifeDeltas, next);
}

function lifeRolesHtml(p) {
  if (!p.monarch && !p.initiative) return '';
  return `<div class="life-roles">
    ${p.monarch ? `<span class="life-role-icon lmonarch" role="img" aria-label="Monarch" title="Monarch">${CROWN_SVG}</span>` : ''}
    ${p.initiative ? `<span class="life-role-icon linitiative" role="img" aria-label="Initiative" title="Initiative">${INITIATIVE_SVG}</span>` : ''}
  </div>`;
}

function lifePlayerNameHtml(p, idx, editable = true) {
  if (editable && p.defeated)
    return `<div class="life-player-name is-out"><button type="button" class="pname-input revive-btn"
      data-idx="${idx}" title="Revive" aria-label="Revive ${escapeHtml(p.name).replaceAll('"', '&quot;')}">${escapeHtml(p.name)}</button></div>`;
  return `<div class="life-player-name${p.defeated ? ' is-out' : ''}">
    ${editable ? `<button type="button" class="pname-input" data-idx="${idx}" title="Hold to change name" aria-haspopup="dialog">${escapeHtml(p.name)}</button>` : `<span class="life-name-text">${escapeHtml(p.name)}</span>`}
  </div>`;
}

function lifeNameHistory() {
  const key = LS_PREFIX + 'lifePlayerNames';
  let entries = [];
  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify(entries));
    } catch {
      warnStorageOnce();
    }
  };
  const record = (name, time) => {
    name = name?.trim();
    if (!name || /^Player \d+$/i.test(name)) return;
    const existing = entries.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      existing.count++;
      existing.time = time;
      existing.name = name;
    } else entries.push({ name, count: 1, time });
  };
  let stored;
  try {
    stored = JSON.parse(localStorage.getItem(key));
  } catch {}
  if (Array.isArray(stored)) entries = stored;
  else {
    // Import saved tables once so removing a suggestion stays permanent.
    for (const game of lifeSavesAll().reverse())
      for (const player of game.d?.players || []) record(player.name, game.t || 0);
    save();
  }
  return {
    entries: entries.sort((a, b) => b.count - a.count || b.time - a.time),
    use(name) {
      const latest = entries.reduce((time, entry) => Math.max(time, entry.time), 0);
      record(name, Math.max(Date.now(), latest + 1));
      save();
    },
    forget(entry) {
      entries.splice(entries.indexOf(entry), 1);
      save();
    },
  };
}

function editLifeName(idx) {
  const player = ensureLifePlayers()[idx];
  const fallback = 'Player ' + (idx + 1);
  const history = lifeNameHistory();
  openInAppPrompt(
    'Player name',
    fallback,
    player.name === fallback ? '' : player.name,
    (value) => {
      if (value === null) return;
      player.name = value.trim() || fallback;
      history.use(player.name);
      lifeAutosave({ immediate: true });
      renderLifeGrid();
    },
    {
      saveOnDismiss: true,
      setup(input, finish) {
        input.autocomplete = 'off';
        const list = document.createElement('div');
        list.className = 'life-name-history';
        input.after(list);
        let query = '';
        const draw = () => {
          list.replaceChildren();
          for (const entry of history.entries) {
            if (!entry.name.toLowerCase().includes(query)) continue;
            const choose = document.createElement('button');
            choose.type = 'button';
            choose.textContent = entry.name;
            choose.onclick = () => finish(entry.name);
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.setAttribute('aria-label', 'Forget ' + entry.name);
            remove.innerHTML = ICONS.close;
            remove.onclick = () => {
              history.forget(entry);
              draw();
            };
            list.append(choose, remove);
          }
        };
        input.addEventListener('input', () => {
          query = input.value.trim().toLowerCase();
          draw();
        });
        draw();
      },
    },
  );
}

function wireLifeName(button) {
  let timer;
  const cancel = () => clearTimeout(timer);
  button.oncontextmenu = (event) => event.preventDefault();
  // A synthetic click on release would dismiss the newly opened prompt.
  button.addEventListener(
    'touchend',
    (event) => {
      if (event.cancelable) event.preventDefault();
    },
    { passive: false },
  );
  button.onpointerdown = (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    button.setPointerCapture(event.pointerId);
    const { clientX, clientY } = event;
    button.onpointermove = (move) => {
      if (Math.hypot(move.clientX - clientX, move.clientY - clientY) > 10) cancel();
    };
    timer = setTimeout(() => {
      if (button.isConnected) editLifeName(+button.dataset.idx);
    }, 550);
  };
  button.onpointerup = button.onpointercancel = button.onlostpointercapture = cancel;
  button.onclick = (event) => {
    event.stopPropagation();
    if (event.detail === 0) editLifeName(+button.dataset.idx);
  };
}

function lifePlayerFooterHtml(p, idx) {
  return `<div class="life-player-footer">
    <div class="life-role-corner">${lifeRolesHtml(p)}</div>
    <div class="life-leading-counters">${lifeCounterChipHtml(p, idx, 'commander')}</div>
    ${lifePlayerNameHtml(p, idx)}
    <div class="life-extra-counters" role="group" aria-label="${escapeHtml(p.name).replace(/"/g, '&quot;')} counters">${LIFE_VISIBLE_COUNTERS.filter(
      ({ id }) => id !== 'commander',
    )
      .map(({ id }) => lifeCounterChipHtml(p, idx, id))
      .join('')}</div>
  </div>`;
}

function lifeTapZoneHtml(side, attributes, label) {
  return `<button type="button" class="tap-zone ${side === 'minus' ? 'left' : 'right'}" ${attributes} aria-label="${escapeHtml(label).replaceAll('"', '&quot;')}"><span class="tap-glyph" aria-hidden="true">${side === 'minus' ? '−' : '+'}</span></button>`;
}

function lifeCardHtml(p, idx, count) {
  const rot = lifeLayout().rot[idx] ?? seatRotation(idx, count);
  const open = state.life.expandedIdx === idx;
  const col = PLAYER_COLORS[idx % PLAYER_COLORS.length];
  const players = ensureLifePlayers();
  const focus = state.life.expandedIdx;
  const style = `transform:translate(-50%,-50%) rotate(${rot}deg); background:linear-gradient(160deg, ${col.base}, ${col.dark});`;

  // Damage-entry mode: one player is tallying what they've taken, so every
  // *other* player's card becomes a tappable commander damage counter.
  if (focus !== null && !open) {
    if (!lethalDmg() || state.life.settings.admiralDamage === false) {
      return `<div class="life-cell">
        <div class="life-card-v2" data-idx="${idx}" data-rot="${rot}" style="${style}">
          <div class="dmg-overlay">
            <div class="life-player-footer">${lifePlayerNameHtml(p, idx, false)}</div>
          </div>
        </div>
      </div>`;
    }
    const fp = players[focus];
    const taken = (fp.dmg && fp.dmg[idx]) || 0;
    return /* HTML */ `<div class="life-cell">
      <div class="life-card-v2" data-idx="${idx}" data-rot="${rot}" style="${style}">
        <div
          class="dmg-overlay ${lethalDmg() && taken >= lethalDmg() ? 'lethal' : ''}"
          data-dmgfrom="${idx}"
        >
          <div class="life-player-footer">${lifePlayerNameHtml(p, idx, false)}</div>
          ${lifeTapZoneHtml('minus', 'data-dmgside="minus"', 'Remove commander damage')}
          ${lifeTapZoneHtml('plus', 'data-dmgside="plus"', 'Add commander damage')}
          <div class="lval-row">
            ${ldeltaHtml(fp._scoreChanges?.[idx])}
            <div class="dmg-ov-val">${cmdrDmgSvg(26)}${taken}</div>
            ${ldeltaHtml(fp._scoreChanges?.[idx], true)}
          </div>
        </div>
      </div>
    </div>`;
  }

  if (open) {
    // Same grammar as the life total: the left half of the card is minus,
    // the right half plus, a held finger walks by 10. Everything sits on the
    // centre line, clear of the corner cut for the cog.
    const S = state.life.settings || {};
    const pz = S.poison !== false;
    return /* HTML */ `<div class="life-cell">
      <div class="life-card-v2 focused" data-idx="${idx}" data-rot="${rot}" style="${style}">
        <div class="life-face front pz-face">
          ${
            pz
              ? `${lifeTapZoneHtml('minus', `data-poison="${idx}" data-side="minus"`, 'Remove poison')}
                 ${lifeTapZoneHtml('plus', `data-poison="${idx}" data-side="plus"`, 'Add poison')}`
              : ''
          }
          <div class="life-player-footer">${lifePlayerNameHtml(p, idx, false)}</div>
          ${
            pz
              ? `<div class="lval-row">${ldeltaHtml(p._scoreChanges?.poison)}<div class="lval2 pz-val ${p.poison >= 10 ? 'danger' : ''}" aria-label="Poison ${p.poison}">${phyrexianSvg(26)}${p.poison}</div>${ldeltaHtml(p._scoreChanges?.poison, true)}</div>`
              : lethalDmg() && S.admiralDamage !== false
                ? `<div class="pz-label" style="max-width:80%;white-space:normal;text-transform:none;">${trS('Tap another player to count the damage you took from them.')}</div>`
                : ''
          }
          ${lifeCounterPickerHtml(p, idx)}
          <div class="lf-extras">
            <div class="life-role-actions">
              <button
                type="button"
                class="lf-x${p.monarch ? ' on' : ''}"
                data-lmonarch="${idx}"
                title="Monarch"
                aria-label="Monarch"
                aria-pressed="${!!p.monarch}"
              >
                ${CROWN_SVG}<span>Monarch</span></button
              ><button
                type="button"
                class="lf-x${p.dg ? ' on' : ''}"
                data-ldungeon="${idx}"
                title="Dungeon"
                aria-label="Dungeon"
              >
                ${DUNGEON_SVG}<span>${p.dg ? escapeHtml(p.dg.room) : 'Dungeon'}</span>
              </button>
            </div>
            <button
              type="button"
              class="lf-x"
              data-lcounters="${idx}"
              aria-label="Player counters"
              title="Counters"
              aria-expanded="${state.life.counterPicker?.idx === idx}"
              aria-controls="lifeCounterPicker-${idx}"
            >
              <span class="life-hash" aria-hidden="true">#</span>
            </button>
            <button class="submenu-toggle done" data-idx="${idx}" aria-label="Done">
              <span>Done</span>
            </button>
          </div>
        </div>
      </div>
    </div>`;
  }

  // 1.48: everyone else is out -- this player won
  const _alive = players.filter((q) => !q.defeated);
  const won = players.length > 1 && !p.defeated && _alive.length === 1;
  return /* HTML */ `<div class="life-cell">
    <div
      class="life-card-v2${won ? ' winner' : ''}"
      data-idx="${idx}"
      data-rot="${rot}"
      style="${style}"
    >
      ${won ? `<div class="win-fx" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div><div class="win-banner">\u{1F3C6} ${'Winner!'}</div>` : ''}
      <div class="life-face front life-total-face ${p.defeated ? 'defeated' : ''}">
        ${lifeTapZoneHtml('minus', `data-idx="${idx}" data-side="minus"`, `Remove life from ${p.name}`)}
        ${lifeTapZoneHtml('plus', `data-idx="${idx}" data-side="plus"`, `Add life to ${p.name}`)}
        ${lifePlayerFooterHtml(p, idx)}
        ${p.dg ? `<div class="ldungeon">${DUNGEON_SVG}<span>${escapeHtml(p.dg.room)}</span></div>` : ''}
        <div class="lval-row">
          ${ldeltaHtml(p._scoreChanges?.life)}
          <button type="button" class="lval2" data-setlife="${idx}" title="Tap for options · Hold to set life">${p.life}</button>
          ${ldeltaHtml(p._scoreChanges?.life, true)}
        </div>
        <button
          class="submenu-toggle lbadge"
          data-idx="${idx}"
          title="More player options"
          aria-label="More options for ${escapeHtml(p.name).replaceAll('"', '&quot;')}"
        >
          ${lifeBadgeHtml(p, idx)}
        </button>
      </div>
    </div>
  </div>`;
}

/* Which corner/edge of each player rectangle gets a square cut out to make
   room for the central turn hub. Depends on where the seat sits relative to
   the middle of the table grid. */
function renderLifeGrid() {
  const box = document.getElementById('lifeGrid');
  if (!box) return;
  const previousOptions = box.querySelector('.life-card-v2.focused')?.dataset.idx;
  const counterScroll = new Map(
    Array.from(box.querySelectorAll('.life-card-v2')).map((card) => [
      card.dataset.idx,
      {
        counters: card.querySelector('.life-extra-counters')?.scrollLeft || 0,
        picker: card.querySelector('.life-counter-picker-scroll')?.scrollLeft || 0,
        pickerView: card.querySelector('.life-counter-picker')?.getAttribute('aria-label'),
      },
    ]),
  );
  const players = ensureLifePlayers();
  const lay = lifeLayout();
  const cols = lay.areas[0].split(' ').length;
  box.className = 'life-grid-v2';
  box.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  box.style.gridTemplateAreas = lay.areas.map((r) => `"${r}"`).join(' ');
  box.style.gridAutoRows = '';
  box.innerHTML = players.map((p, i) => lifeCardHtml(p, i, players.length)).join('');
  expireLifeDeltas();
  const focused = box.querySelector('.life-card-v2.focused');
  if (focused?.dataset.idx !== previousOptions) {
    const controls = focused
      ? focused.querySelector('.lf-extras')
      : box.querySelector(`.lbadge[data-idx="${previousOptions}"]`);
    controls?.classList.add('life-options-fade');
  }
  players.forEach((p) => {
    for (const change of Object.values(p._scoreChanges || {})) change.fresh = false;
  });
  Array.from(box.children).forEach((cell, i) => {
    cell.style.gridArea = 'abcdefgh'[i] || 'auto';
  });
  wireLifeGrid();
  layoutLifeCards();
  syncLifeTurnTimer();
  box.querySelectorAll('.life-card-v2').forEach((card) => {
    const saved = counterScroll.get(card.dataset.idx);
    const row = card.querySelector('.life-extra-counters');
    if (row) row.scrollLeft = saved?.counters || 0;
    const picker = card.querySelector('.life-counter-picker');
    if (picker && picker.getAttribute('aria-label') === saved?.pickerView)
      picker.querySelector('.life-counter-picker-scroll').scrollLeft = saved.picker;
  });
  requestAnimationFrame(layoutLifeCards);
  if (state.life.setupDone) lifeAutosave(); // 1.46
  {
    // 1.48: the win goes into the history once
    const alive = players.filter((q) => !q.defeated);
    const wid = players.length > 1 && alive.length === 1 ? players.indexOf(alive[0]) : -1;
    if (wid >= 0 && state.life._winLogged !== wid) {
      state.life._winLogged = wid;
      lifeLog({ type: 'win', player: wid, label: 'Won the game' });
      try {
        navigator.vibrate && navigator.vibrate([30, 60, 30]);
      } catch (e) {}
    }
    if (wid < 0) state.life._winLogged = null;
  }
}

/* 1.29: the logo sits where the most cards MEET -- a corner shared by four
   cards beats a T, and a T beats the bare middle -- nearest the middle of
   the table. Corner cuts leave every life total clear; a cut in the middle
   of a narrow card's edge ran into its number. */
function lifeHubPoint(grid) {
  const gr = grid.getBoundingClientRect();
  const cells = Array.from(grid.querySelectorAll(':scope > .life-cell')).map((c) =>
    c.getBoundingClientRect(),
  );
  const mid = { x: gr.left + gr.width / 2, y: gr.top + gr.height / 2 };
  if (cells.length < 3) return mid;
  const pts = [];
  cells.forEach((r, ci) => {
    [
      [r.left, r.top, -1, -1],
      [r.right, r.top, 1, -1],
      [r.left, r.bottom, -1, 1],
      [r.right, r.bottom, 1, 1],
    ].forEach(([x, y, sx, sy]) => {
      const px = x + sx * 5,
        py = y + sy * 5;
      if (px < gr.left + 12 || px > gr.right - 12 || py < gr.top + 12 || py > gr.bottom - 12)
        return; // the table's own rim
      let hit = pts.find((q) => Math.abs(q.x - px) < 18 && Math.abs(q.y - py) < 18);
      if (!hit) {
        hit = { x: px, y: py, cells: new Set() };
        pts.push(hit);
      }
      hit.cells.add(ci);
    });
  });
  if (!pts.length) return mid;
  pts.forEach((q) => {
    q.n = q.cells.size;
    q.d = Math.hypot(q.x - mid.x, q.y - mid.y);
  });
  pts.sort((a, b) => b.n - a.n || a.d - b.d);
  return { x: pts[0].x, y: pts[0].y };
}

function layoutLifeCards() {
  const grid = document.getElementById('lifeGrid');
  const gr = grid ? grid.getBoundingClientRect() : null;
  const hub = grid && gr ? lifeHubPoint(grid) : null;
  if (hub) {
    const cog = document.getElementById('lifeCogBtn');
    if (cog) {
      cog.style.left = Math.round(hub.x) + 'px';
      cog.style.top = Math.round(hub.y) + 'px';
    }
  }
  document.querySelectorAll('.life-cell').forEach((cell) => {
    const card = cell.querySelector('.life-card-v2');
    if (!card) return;
    const rot = +card.dataset.rot;
    const w = cell.clientWidth,
      h = cell.clientHeight;
    if (!w || !h) return;
    if (rot === 90 || rot === 270) {
      card.style.width = h + 'px';
      card.style.height = w + 'px';
    } else {
      card.style.width = w + 'px';
      card.style.height = h + 'px';
    }
    // Cut the corner (or mid-edge, when the cell straddles the centre line)
    // that faces the table's centre, making room for the cog. Cell-space
    // corner/edge indices (0 TL/top, 1 TR/right, 2 BR/bottom, 3 BL/left) are
    // mapped into CARD space by undoing the card's rotation: a corner at
    // index i shows at i + rot/90 after a clockwise rotation, so the local
    // index is (facing − rot/90) mod 4.
    if (gr) {
      const cr = cell.getBoundingClientRect();
      const gx = hub ? hub.x : gr.left + gr.width / 2,
        gy = hub ? hub.y : gr.top + gr.height / 2;
      const dx = cr.left + cr.width / 2 - gx;
      const dy = cr.top + cr.height / 2 - gy;
      const C = limited.table || lifeTableTimerEnabled() ? 80 : 70,
        D = limited.table || lifeTableTimerEnabled() ? 65 : 58;
      let clip = '';
      const steps = Math.round((((rot % 360) + 360) % 360) / 90) % 4;
      // 1.39: only a card that TOUCHES the cog gets a cut -- the nearest
      // point of the card to the table's centre must lie within reach of it.
      // (Rows away from the centre, in 5-8 player tables, stay whole.)
      const nx = Math.max(cr.left, Math.min(gx, cr.right)),
        ny = Math.max(cr.top, Math.min(gy, cr.bottom));
      const near = Math.hypot(nx - gx, ny - gy) < 36;
      // the centre runs through the card's width or height: a mid-edge notch
      const inX = gx > cr.left + 24 && gx < cr.right - 24,
        inY = gy > cr.top + 24 && gy < cr.bottom - 24;
      if (!near) {
        card._cutKind = '';
        card._cutIdx = -1;
      } else if (inX || inY) {
        // straddles the centre on one axis → notch the middle of the facing edge
        const edge = inX ? (dy > 0 ? 0 : 2) : dx > 0 ? 3 : 1; // facing edge in cell space
        const e = (edge - steps + 4) % 4;
        const notch = {
          0: `polygon(0 0, calc(50% - ${C}px) 0, 50% ${D}px, calc(50% + ${C}px) 0, 100% 0, 100% 100%, 0 100%)`,
          1: `polygon(0 0, 100% 0, 100% calc(50% - ${C}px), calc(100% - ${D}px) 50%, 100% calc(50% + ${C}px), 100% 100%, 0 100%)`,
          2: `polygon(0 0, 100% 0, 100% 100%, calc(50% + ${C}px) 100%, 50% calc(100% - ${D}px), calc(50% - ${C}px) 100%, 0 100%)`,
          3: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 calc(50% + ${C}px), ${D}px 50%, 0 calc(50% - ${C}px))`,
        };
        clip = notch[e];
        card._cutKind = 'edge';
        card._cutIdx = e;
      } else {
        const corner = dy < 0 ? (dx < 0 ? 2 : 3) : dx < 0 ? 1 : 0; // facing corner in cell space
        const k = (corner - steps + 4) % 4;
        const cut = {
          0: `polygon(${C}px 0, 100% 0, 100% 100%, 0 100%, 0 ${C}px)`,
          1: `polygon(0 0, calc(100% - ${C}px) 0, 100% ${C}px, 100% 100%, 0 100%)`,
          2: `polygon(0 0, 100% 0, 100% calc(100% - ${C}px), calc(100% - ${C}px) 100%, 0 100%)`,
          3: `polygon(0 0, 100% 0, 100% 100%, ${C}px 100%, 0 calc(100% - ${C}px))`,
        };
        clip = cut[k];
        card._cutKind = 'corner';
        card._cutIdx = k;
      }
      card.style.clipPath = clip;
      card.dataset.lifeCut = card._cutKind + '-' + card._cutIdx;
      card.classList.toggle('life-bottom-notch', card._cutKind === 'edge' && card._cutIdx === 2);
      card.classList.toggle(
        'life-bottom-corner',
        card._cutKind === 'corner' && [2, 3].includes(card._cutIdx),
      );
      // (The old trim bars along the cuts drew the dark diagonal strokes —
      //  retired: the cuts stay clean, no line of any kind.)
      card.querySelectorAll('.life-trim').forEach((t) => t.remove());
    }
  });
  paintLifeTurnRotation();
  if (state.life.menuOpen) placeLifeRadial();
}

window.addEventListener('resize', () => {
  if (state.lifeOpen) layoutLifeCards();
});

function wireTapHold(el, onTap, onHold, holdMs = 550, repeatMs = 0) {
  // A score change replaces the tapped element. Track the original pointer on
  // window until release, even when the new score has already been painted.
  let tracking = false;
  let suppressClick = false;
  const canScore = () => {
    const table = state.life;
    return state.lifeOpen && !document.hidden && !table.spinning && !closeLifeRoll &&
      !table.menuOpen && !table.historyOpen && !table.settingsOpen && !table.diceOpen;
  };
  el.addEventListener('pointerdown', (down) => {
    if (tracking || down.button !== 0 || (repeatMs && !canScore())) return;
    tracking = true;
    suppressClick = false;
    const table = state.life;
    const seats = table?.players;
    const focus = table?.expandedIdx;
    const turn = table?.turnNum;
    const overlay = state.overlayStack.at(-1);
    const stillScoring = () =>
      canScore() && state.life === table && table.players === seats &&
      table.expandedIdx === focus && table.turnNum === turn && state.overlayStack.at(-1) === overlay;
    const listeners = new AbortController();
    const options = { signal: listeners.signal, capture: true };
    const stop = (event) => {
      if (event?.pointerId != null && event.pointerId !== down.pointerId) return;
      clearTimeout(timer);
      listeners.abort();
      tracking = false;
      if (event?.type !== 'pointerup') suppressClick = true;
      // Only the primary finger is guaranteed a click. Count each released
      // pointer even if another player has already replaced the grid.
      if (repeatMs && !suppressClick) {
        suppressClick = true;
        if (stillScoring()) onTap();
      }
      // Touch browsers can deliver the synthetic click to a *new* score button.
      if (suppressClick && event?.type === 'pointerup' && down.pointerType === 'touch') {
        const cancel = (click) => {
          if (click.detail && Math.hypot(click.clientX-event.clientX, click.clientY-event.clientY)<12) {
            click.preventDefault();
            click.stopImmediatePropagation();
          }
        };
        window.addEventListener('click', cancel, {capture:true, once:true});
        setTimeout(() => window.removeEventListener('click', cancel, true), 100);
      }
    };
    const repeat = () => {
      if (repeatMs && !stillScoring()) return stop();
      suppressClick = true;
      onHold();
      navigator.vibrate?.(15);
      if (repeatMs) timer = setTimeout(repeat, repeatMs);
    };
    let timer = setTimeout(repeat, holdMs);
    window.addEventListener('pointermove', (event) => {
      if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 12) stop(event);
    }, options);
    window.addEventListener('blur', stop, { signal: listeners.signal });
    for (const type of ['pointerup', 'pointercancel', 'pagehide', 'visibilitychange'])
      window.addEventListener(type, stop, options);
  });
  el.addEventListener('click', event => {
    if (repeatMs ? !event.detail && canScore() : !event.detail || !suppressClick) onTap();
  });
  el.addEventListener('contextmenu', event => event.preventDefault());
}

function wireLifeGrid() {
  document.querySelectorAll('.lbtn').forEach((b) => {
    b.addEventListener('click', () =>
      adjustLifeField(
        +b.dataset.idx,
        b.dataset.field,
        +b.dataset.d,
        b.dataset.from !== undefined ? +b.dataset.from : undefined,
      ),
    );
  });
  document.querySelectorAll('.pname-input:not(.revive-btn)').forEach(wireLifeName);
  document.querySelectorAll('.lval2[data-setlife]').forEach((value) => {
    const idx = +value.dataset.setlife;
    let timer, held = false;
    const stop = () => clearTimeout(timer);
    value.onpointerdown = (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      held = false;
      value.setPointerCapture(event.pointerId);
      timer = setTimeout(() => {
        if (!value.isConnected) return;
        held = true;
        openSetLifePopup(idx);
      }, 550);
    };
    value.onpointerup = value.onpointercancel = value.onlostpointercapture = stop;
    value.onclick = (event) => {
      event.stopPropagation();
      if (held && event.detail) return;
      if (event.shiftKey) openSetLifePopup(idx);
      else value.closest('.life-total-face').querySelector('.lbadge').click();
    };
  });
  // Table roles and dungeons share the player's counter controls.
  document.querySelectorAll('[data-lmonarch]').forEach((b) => {
    ['pointerdown', 'touchstart'].forEach((ev) =>
      b.addEventListener(ev, (e) => e.stopPropagation(), { passive: true }),
    );
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      lifeSetMonarch(+b.dataset.lmonarch);
    });
  });
  document.querySelectorAll('[data-ldungeon]').forEach((b) => {
    ['pointerdown', 'touchstart'].forEach((ev) =>
      b.addEventListener(ev, (e) => e.stopPropagation(), { passive: true }),
    );
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      openLifeDungeon(+b.dataset.ldungeon);
    });
  });
  document.querySelectorAll('[data-lcounters]').forEach((button) => {
    ['pointerdown', 'touchstart'].forEach((event) =>
      button.addEventListener(event, (e) => e.stopPropagation(), { passive: true }),
    );
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      openLifeCounters(Number(button.dataset.lcounters));
    });
  });
  document.querySelectorAll('[data-life-counter]').forEach(wireLifeCounterChip);
  document
    .querySelectorAll('.life-extra-counters, .life-counter-picker-scroll')
    .forEach(wireLifeCounterStrip);
  document
    .querySelectorAll('.life-card-v2.focused')
    .forEach((card) => wireLifeCounterPicker(card, Number(card.dataset.idx)));
  document.querySelectorAll('.revive-btn').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = +b.dataset.idx;
      const p = ensureLifePlayers()[idx];
      recordTableEdit();
      p.defeated = false;
      lifeLog({ type: 'revive', player: idx, label: 'Revived' });
      renderLifeGrid();
    });
  });
  document.querySelectorAll('.submenu-toggle').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = +b.dataset.idx;
      if (state.life.expandedIdx === idx) {
        closeTopOverlay(); // Done — pops the damage-mode history entry
      } else {
        state.life.counterPicker = null;
        state.life.expandedIdx = idx;
        pushOverlay('lifeDamage', () => {
          state.life.counterPicker = null;
          state.life.expandedIdx = null;
          renderLifeGrid();
        });
        renderLifeGrid();
      }
    });
  });
  // Only the life zones carry data-idx. The damage-mode zones have their own
  // handler below; wiring them here too sent adjustLifeField a player index
  // of NaN ("Cannot read properties of undefined (reading 'life')").
  document.querySelectorAll('.tap-zone[data-idx]').forEach((zone) => {
    const idx = +zone.dataset.idx,
      side = zone.dataset.side;
    wireTapHold(
      zone,
      () => adjustLifeField(idx, 'life', side === 'minus' ? -1 : 1),
      () => adjustLifeField(idx, 'life', side === 'minus' ? -10 : 10),
      550,
      500,
    );
  });
  document.querySelectorAll('.tap-zone[data-poison]').forEach((zone) => {
    const idx = +zone.dataset.poison,
      sign = zone.dataset.side === 'minus' ? -1 : 1;
    wireTapHold(
      zone,
      () => adjustLifeField(idx, 'poison', sign),
      () => adjustLifeField(idx, 'poison', sign * 10),
      550,
      500,
    );
  });
  document.querySelectorAll('.dmg-overlay[data-dmgfrom]').forEach((ov) => {
    const from = +ov.dataset.dmgfrom;
    const focus = state.life.expandedIdx;
    if (focus === null) return;
    // Same grammar as the life total: minus zone left, plus zone right,
    // tap steps by 1, a held finger walks by 10.
    ov.querySelectorAll('.tap-zone').forEach((zone) => {
      const sign = zone.dataset.dmgside === 'minus' ? -1 : 1;
      wireTapHold(
        zone,
        () => adjustLifeField(focus, 'dmg', sign, from),
        () => adjustLifeField(focus, 'dmg', sign * 10, from),
        550,
        500,
      );
    });
  });
  document.querySelectorAll('.life-card-v2').forEach((card) => {
    card.addEventListener('contextmenu', (e) => e.preventDefault());
  });
}
