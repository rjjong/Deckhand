const TRADE_HISTORY_LIMIT = 100;

function normalizeTradePartnerName(value) {
  return String(value || '')
    .trim()
    .slice(0, 99)
    .replace(/[\uD800-\uDBFF]$/u, '')
    .trimEnd();
}

function tradeHistoryRecords(trade = loadTrade()) {
  return (Array.isArray(trade.history) ? trade.history : [])
    .filter(
      (entry) =>
        entry &&
        typeof entry.id === 'string' &&
        Number.isFinite(entry.at) &&
        Number.isFinite(new Date(entry.at).getTime()) &&
        Array.isArray(entry.a) &&
        Array.isArray(entry.b),
    )
    .slice()
    .sort((a, b) => b.at - a.at)
    .slice(0, TRADE_HISTORY_LIMIT);
}

function captureTradeHistory(trade) {
  const copy = (cards) => cards.map((card) => ({ ...card }));
  return {
    id: uid(),
    at: Date.now(),
    partnerName: normalizeTradePartnerName(trade.partnerName),
    a: copy(trade.a),
    b: copy(trade.b),
  };
}

function resetCurrentTrade() {
  const current = loadTrade();
  const blank = { ...current, a:[], b:[], partnerName:'', activeTab:0 };
  state.trade = { ...blank, ...selectTradeDraft(blank,0) };
}

function saveTradeHistory(previous, history) {
  state.trade = { ...previous, history };
  if (saveTrade()) return true;
  state.trade = previous;
  return false;
}

function clearTradeHistory() {
  return saveTradeHistory(loadTrade(), []);
}

function renameTradeHistoryEntry(id, partnerName) {
  const previous = loadTrade();
  const index = previous.history.findIndex((entry) => entry?.id === id);
  if (index < 0) return false;
  const history = previous.history.slice();
  history[index] = { ...history[index], partnerName: normalizeTradePartnerName(partnerName) };
  return saveTradeHistory(previous, history);
}

function removeTradeHistoryEntries(ids) {
  const previous = loadTrade();
  const history = previous.history.filter((entry) => !ids.has(entry?.id));
  return history.length === previous.history.length || saveTradeHistory(previous, history);
}

function completeTradeHistory(snapshot, original) {
  const current = loadTrade();
  const history = [
    { ...snapshot, at: Date.now() },
    ...tradeHistoryRecords(current).filter((entry) => entry.id !== snapshot.id),
  ].slice(0, TRADE_HISTORY_LIMIT);
  if (current === original) resetCurrentTrade();
  state.trade = { ...state.trade, history };
}

function tradeHistoryCardsHtml(cards,side) {
  return (
    cards
      .map(
        (card,index) => `<button type="button" class="trade-history-row" data-side="${side}" data-index="${index}">
    ${card.img ? `<img src="${escapeHtml(card.img)}" alt="" loading="lazy">` : ''}
    <span><strong>${escapeHtml(card.name)}</strong><small>${escapeHtml(String(card.set || '').toUpperCase())}${card.cn ? ' #' + escapeHtml(card.cn) : ''}${card.foil ? ' · Foil' : ''}</small></span>
    <span class="trade-history-quantity">×${Number(card.qty) || 1}</span>
    <span class="trade-history-value">${card.eur == null ? '—' : fmtEur(Number(card.eur) * (Number(card.qty) || 1))}</span>
  </button>`,
      )
      .join('') || '<p class="hint">No cards on this side.</p>'
  );
}

function tradeHistoryHtml() {
  const history = tradeHistoryRecords();
  return (
    history
      .map((entry) => {
        const received = tradeSideTotal(entry.a),
          given = tradeSideTotal(entry.b);
        const qty = (cards) => cards.reduce((sum, card) => sum + (Number(card.qty) || 1), 0);
        return `<details class="panel-card trade-history-entry" data-trade-id="${escapeHtml(entry.id).replaceAll('"', '&quot;')}">
      <summary class="hub-card" aria-keyshortcuts="Shift+Space"><span class="hub-icon" aria-hidden="true">${ICONS.history}</span>
        <span class="hub-copy">
          <span class="trade-history-name"><strong>${escapeHtml(entry.partnerName || 'Unnamed trader')}</strong><button type="button" class="trade-history-rename" aria-label="Rename trader" title="Rename trader">${ICONS.edit}</button></span>
          <time datetime="${new Date(entry.at).toISOString()}">${escapeHtml(new Date(entry.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}</time><small>${qty(entry.a)} received · ${qty(entry.b)} given</small>
        </span>
        <span class="hub-arrow" aria-hidden="true">⌄</span>
        <span class="trade-history-selected-mark" aria-hidden="true">✓</span>
      </summary>
      <div class="trade-history-details">
        <section><h2>Received <span>${fmtEur(received)}</span></h2>${tradeHistoryCardsHtml(entry.a,'a')}</section>
        <section><h2>Given <span>${fmtEur(given)}</span></h2>${tradeHistoryCardsHtml(entry.b,'b')}</section>
        <p class="trade-history-difference">${[...entry.a,...entry.b].some(c=>c.eur==null)
          ? 'Partial totals · Prices missing at confirmation'
          : `Difference <strong>${fmtEur(Math.abs(received - given))}</strong>`}</p>
      </div>
    </details>`;
      })
      .join('') ||
    `<section class="panel-card trade-history-empty">${toolPanelHeadingHtml(ICONS.history, 'No previous trades', 'Confirmed trades will appear here.')}</section>`
  );
}

function wireTradeHistoryActions(overlay) {
  const controller = new AbortController();
  const { signal } = controller;
  const selected = new Set();
  const remove = overlay.querySelector('#tradeHistoryRemove');
  const body = overlay.querySelector('.trade-history-body');
  const status = overlay.querySelector('.trade-history-selection-status');
  let hold;
  let pressed;
  let suppressClick;

  const cancelHold = () => {
    clearTimeout(hold);
    pressed = null;
  };
  const paintSelection = () => {
    const count = selected.size;
    remove.hidden = !count;
    overlay.classList.toggle('trade-history-selecting', !!count);
    remove.setAttribute('aria-label', `Remove ${count} selected trade${count === 1 ? '' : 's'}`);
    status.textContent = count ? `${count} selected` : '';
  };
  const toggleSelection = (row) => {
    if (!selected.delete(row)) selected.add(row);
    row.classList.toggle('selected', selected.has(row));
    paintSelection();
  };

  for (const row of body.querySelectorAll('.trade-history-entry'))
    registerRangeTile(row, () => toggleSelection(row));
  wireAppDialogKeys(overlay, () => {
    if (!selected.size) {
      closeTopOverlay();
      return;
    }
    const first = selected.values().next().value;
    for (const row of selected) row.classList.remove('selected');
    selected.clear();
    paintSelection();
    first.querySelector('summary').focus();
  });

  remove.addEventListener(
    'click',
    () => {
      const rows = [...selected];
      if (!rows.length) return;
      const ids = new Set(rows.map((row) => row.dataset.tradeId));
      const single = rows.length === 1;
      const name = rows[0].querySelector('.trade-history-name strong').textContent;
      remove.focus({ preventScroll: true });
      openInAppConfirm(
        single ? `Delete the saved trade with ${name}?` : `Delete ${rows.length} saved trades?`,
        (ok) => {
          if (!ok || !removeTradeHistoryEntries(ids)) return;
          const entries = [...body.querySelectorAll('.trade-history-entry')];
          const remaining = (row) => !ids.has(row.dataset.tradeId);
          const next =
            entries.slice(entries.indexOf(rows[0]) + 1).find(remaining) ||
            entries.findLast(remaining);
          rows.forEach((row) => row.remove());
          selected.clear();
          paintSelection();
          if (!next) body.insertAdjacentHTML('afterbegin', tradeHistoryHtml());
          (next?.querySelector('summary') || overlay.querySelector('#tradeHistoryBack')).focus();
        },
        { title: single ? 'Delete trade' : 'Delete trades', ok: 'Delete', danger: true },
      );
    },
    { signal },
  );

  overlay.addEventListener(
    'pointerdown',
    (event) => {
      cancelHold();
      suppressClick = null;
      const row = event.target.closest('.trade-history-entry');
      if (!row || event.button !== 0 || event.target.closest('button')) return;
      pressed = { id: event.pointerId, x: event.clientX, y: event.clientY };
      hold = setTimeout(() => {
        suppressClick = row;
        navigator.vibrate?.(8);
        toggleSelection(row);
      }, 480);
    },
    { signal },
  );
  overlay.addEventListener(
    'pointermove',
    (event) => {
      if (
        pressed?.id === event.pointerId &&
        Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 10
      )
        cancelHold();
    },
    { signal },
  );
  for (const type of ['pointerup', 'pointercancel'])
    window.addEventListener(type, cancelHold, { capture: true, signal });
  window.addEventListener(
    'click',
    (event) => {
      // Releasing a hold can emit a click on the same entry.
      if (event.detail === 0 || !suppressClick?.contains(event.target)) return;
      suppressClick = null;
      event.preventDefault();
      event.stopPropagation();
    },
    { capture: true, signal },
  );
  overlay.addEventListener(
    'contextmenu',
    (event) => {
      const row = event.target.closest('.trade-history-entry');
      if (!row || event.target.closest('button')) return;
      event.preventDefault();
      if (event.pointerType === 'touch') return;
      cancelHold();
      toggleSelection(row);
    },
    { signal },
  );
  overlay.addEventListener(
    'click',
    (event) => {
      const row = event.target.closest('.trade-history-entry');
      if (!row) return;
      const card = event.target.closest('.trade-history-row');
      if (card && !selected.size) {
        const entry = tradeHistoryRecords().find(t=>t.id===row.dataset.tradeId);
        const pool = entry?.[card.dataset.side]?.map(colSlimCard);
        const poolIdx = Number(card.dataset.index);
        if (pool?.[poolIdx]) openCardInfo(pool[poolIdx], {pool,poolIdx,readOnly:true});
        return;
      }
      const button = event.target.closest('.trade-history-rename');
      if (button) {
        event.preventDefault();
        const id = row.dataset.tradeId;
        const entry = tradeHistoryRecords().find((trade) => trade.id === id);
        if (!entry) return;
        button.focus({ preventScroll: true });
        openInAppPrompt(
          'Rename trader',
          'Name',
          entry.partnerName,
          (value) => {
            if (value === null || !renameTradeHistoryEntry(id, value)) return;
            row.querySelector('.trade-history-name strong').textContent =
              normalizeTradePartnerName(value) || 'Unnamed trader';
          },
          { maxLength: 99, saveOnDismiss: true },
        );
      } else if (selected.size) {
        event.preventDefault();
        toggleSelection(row);
      }
    },
    { signal },
  );
  overlay.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== ' ' || !event.shiftKey || event.repeat) return;
      if (!event.target.matches('.trade-history-entry > summary')) return;
      event.preventDefault();
      toggleSelection(event.target.parentElement);
    },
    { signal },
  );
  return () => {
    controller.abort();
    cancelHold();
  };
}

function openTradeHistory() {
  if (document.getElementById('tradeHistoryOverlay')) return;
  loadTrade();
  const trigger = document.activeElement;
  const el = document.createElement('div');
  el.id = 'tradeHistoryOverlay';
  el.className = 'overlay trade-history-page';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Trade history');
  el.innerHTML = `<div class="overlay-inner">
    ${overlayCapHtml('Trade history', `<button type="button" class="header-filter" id="tradeHistoryBack" aria-label="Close trade history">${ICONS.close}</button>`)}
    <div class="trade-history-content">
      <main class="hub-page trade-history-body">${tradeHistoryHtml()}<p class="hub-footnote">Your most recent ${TRADE_HISTORY_LIMIT} confirmed trades. Prices are saved at confirmation.</p></main>
      <button type="button" class="deck-fab" id="tradeHistoryRemove" aria-label="Remove selected trades" hidden>${ICONS.trash}</button>
      <span class="trade-history-selection-status" role="status"></span>
    </div>
    ${overlayNavHtml()}
  </div>`;
  document.body.appendChild(el);
  el.addEventListener('click', event => {
    if (event.target === el && cardPanelEnabled()) closeTopOverlay();
  });
  const closeActions = wireTradeHistoryActions(el);
  pushOverlay('trade-history', () => {
    closeActions();
    el.inert = true;
    const finish = () => {
      el.remove();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
    else {
      el.classList.add('leaving');
      setTimeout(finish, 240);
    }
  });
  wireOverlayNav(el);
  el.querySelector('#tradeHistoryBack').onclick = closeTopOverlay;
  el.querySelector('#tradeHistoryBack').focus({ preventScroll: true });
}
