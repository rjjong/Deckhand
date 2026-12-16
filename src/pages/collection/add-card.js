// pages / collection / add-card

/* ---- Add to collection: printing, condition, amount, binder ---- */
function openCollectionCardSearch() {
  state.searchDeckId = null;
  state.searchPinnedDeckId = null;
  state._pinArm = false;
  switchPage('search');
}

/* Several cards into the collection at once (a multi-select's ＋ menu): one
   condition, one amount per card, one binder -- the single-card sheet's
   fields, each card keeping the printing it already shows. */
function openAddManyToCollection(cards, onDone) {
  cards = (cards || []).filter((card) => card && !isCollectionBasicLand(card));
  if (!cards.length) {
    toast('Basic lands are excluded from Collection and Wants.');
    return;
  }
  if (cards.length === 1) {
    openAddToCollection(cards[0]);
    if (onDone) onDone();
    return;
  }
  const n = cards.length;
  let el = reusableDialog('addCollOverlay');
  if (!el) {
    el = document.createElement('div');
    el.className = 'overlay card-transfer-backdrop';
    el.id = 'addCollOverlay';
  }
  document.body.appendChild(el);
  pushOverlay('addColl', () => fadeDialog(el));
  el.innerHTML = cardTransferDialogHtml(
    'Add to collection',
    `${n} cards`,
    /* HTML */ ` <div class="acm-fan">
        ${cards
          .slice(0, 5)
          .map((c) => `<img class="${wbClass(c)}" src="${cardImageMed(c)}" alt="">`)
          .join('')}
      </div>
      <div class="collection-add-fields">
        <div class="adv-row">
          <label for="acCond">Condition</label>
          <select id="acCond" class="col-select">
            ${COL_CONDS.map(([k, l]) => `<option value="${k}" ${k === 'NM' ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div class="adv-row">
          <span class="collection-field-label">Finish</span
          ><label class="ac-foil" for="acFoil"><input type="checkbox" id="acFoil" /> Foil</label>
        </div>
        <div class="adv-row">
          <label for="acQty">Amount each</label>
          <div class="action-row collection-add-quantity">
            <button type="button" class="ghost-btn" id="acQminus" aria-label="Decrease amount">
              ${ICONS.minus}
            </button>
            <input
              id="acQty"
              type="number"
              inputmode="numeric"
              min="1"
              value="1"
              class="col-filter-input"
            />
            <button type="button" class="ghost-btn" id="acQplus" aria-label="Increase amount">
              ${ICONS.plus}
            </button>
          </div>
        </div>
        <div class="adv-row">
          <label for="acBinder">Binder</label>
          <select id="acBinder" class="col-select">
            ${ruledBinders().length ? `<option value="__auto__" selected>✦ ${'Automatic (binder rules)'}</option>` : ''}
            <option value="">— No binder —</option>
            ${state.collection.binders.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('')}
            <option value="__wants__">🔖 Wants list</option>
            <option value="__new__">＋ New binder…</option>
          </select>
        </div>
      </div>`,
    /* HTML */ ` <button type="button" class="ghost-btn card-transfer-cancel" id="acCancel">
        Cancel
      </button>
      <button type="button" class="primary-btn" id="acAdd">Add to collection (${n})</button>`,
  );
  wireCardTransferDialog(el);
  document.getElementById('acQplus')?.addEventListener('click', () => {
    const q = document.getElementById('acQty');
    q.value = (+q.value || 1) + 1;
  });
  document.getElementById('acQminus')?.addEventListener('click', () => {
    const q = document.getElementById('acQty');
    q.value = Math.max(1, (+q.value || 1) - 1);
  });
  document.getElementById('acCancel')?.addEventListener('click', closeTopOverlay);
  document.getElementById('acAdd')?.addEventListener('click', () => {
    const chosen = document.getElementById('acBinder').value || null;
    if (chosen === '__new__') {
      openInAppPrompt('New binder name', 'Binder name', '', (name) => {
        if (!name || !name.trim()) return;
        const b = { id: 'bnd_' + Date.now().toString(36), name: name.trim() };
        state.collection.binders.push(b);
        finish(b.id);
      });
      return;
    }
    finish(chosen);
  });
  async function finish(binder0) {
    const cond = document.getElementById('acCond').value;
    const qty = Math.max(1, +document.getElementById('acQty').value || 1);
    const memo = {};
    const foil = !!document.getElementById('acFoil')?.checked;
    for (const card of cards) {
      const slim = colFoilSlim(slimForCollection(card), card, foil);
      if (binder0 === '__wants__') {
        state.collection.wantsExclude = state.collection.wantsExclude.filter(
          (x) => x !== slim.name,
        );
        if (!state.collection.wantsManual.some((w) => w.name === slim.name))
          state.collection.wantsManual.push(slim);
        continue;
      }
      const binder =
        binder0 === '__auto__' ? await routeBinder({ ...slim, cond, qty }, memo) : binder0;
      const same = state.collection.items.find(
        (x) =>
          x.name === slim.name &&
          x.set === slim.set &&
          x.cn === slim.cn &&
          x.cond === cond &&
          !!x.foil === !!slim.foil &&
          (x.binder || null) === (binder || null),
      );
      if (same) same.qty += qty;
      else state.collection.items.unshift({ ...slim, cond, qty, binder, addedAt: Date.now() });
      state.collection.wantsManual = state.collection.wantsManual.filter(
        (w) => w.name !== slim.name,
      );
    }
    const binder = binder0;
    saveCollection();
    toast(
      binder === '__wants__'
        ? `${n} cards added to your Wants list.`
        : `${n} cards added to your collection.`,
    );
    closeTopOverlay();
    if (onDone) onDone();
    if (state.screen === 'collection') render();
  }
}

/* Several cards into one deck, the same checks as a single add, one summary. */
function addCardsToDeckQuiet(d, cards, maybe = false) {
  let added = 0,
    skipped = 0;
  const copies = [];
  if (!maybe && !d.admiral && !deckIsConstructed(d)) {
    toast(`Appoint a ${fmtName(d)} for ${d.name} first.`);
    return 0;
  }
  cards.forEach((c) => {
    const blocked =
      deckBlockReason(c, d) ||
      (!maybe &&
        ((deckLeaders(d).some((L) => L.name === c.name) && !allowsDuplicates(c)) ||
          !colorIdentityOkDeck(c, d) ||
          atCopyLimit(d, c)));
    if (blocked) {
      skipped++;
      return;
    }
    const copy = playingDeckCopy(c);
    if (maybe) ensureMaybeboard(d).push(copy);
    else d.cards.push(copy);
    copies.push(copy);
    logDeckChange(d, { type: maybe ? 'addMaybe' : 'add', name: copy.name, card: copy });
    added++;
  });
  if (added) {
    ensurePlayingOwnership(d, copies);
    if (maybe) for (const card of copies) useOwnedPrinting(d, d.maybeboard, card);
    scheduleSave(d);
  }
  toast(
    `${added} added to ${d.name}${maybe ? "'s maybeboard" : ''}` +
      (skipped ? ` \u00B7 ${skipped} can't join it` : '') +
      '.',
  );
  return added;
}

function openMultiDeckChooser(cards, onDone, maybe = false) {
  let el = document.getElementById('deckPickPopup');
  if (!el) {
    el = document.createElement('div');
    el.className = 'deckpick-scrim';
    el.id = 'deckPickPopup';
  }
  document.body.appendChild(el);
  const n = cards.length;
  el.innerHTML = /* HTML */ `<div class="deckpick">
    <h4>Add ${n} card${n > 1 ? 's' : ''} to…</h4>
    ${playingProxyOptionHtml('multiDeckProxy')}
    <div class="deckpick-list">
      ${
        state.decksIndex
          .map(
            (d) => `<button class="dp-row" data-deck="${d.id}">
        <div class="dp-txt">${escapeHtml(d.name)}<div class="dp-meta">${d.cards.length} cards${d.admiral ? ` \u00B7 ${escapeHtml(d.admiral.name)}` : ''}${d.virtual ? ' · Proxies only' : ''}</div></div>
        ${dpPipsHtml(d)}
      </button>`,
          )
          .join('') || `<div class="empty-note">No decks yet.</div>`
      }
    </div>
    <button class="dp-cancel" id="dpCancel">Cancel</button>
  </div>`;
  const close = () => fadeDialog(el);
  document.getElementById('dpCancel').addEventListener('click', close);
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });
  el.querySelectorAll('.dp-row[data-deck]').forEach((row) =>
    row.addEventListener('click', () => {
      close();
      const d = getDeck(row.dataset.deck);
      const copies = cards.map((card) =>
        playingDeckCopy(card, el.querySelector('#multiDeckProxy').checked),
      );
      if (d && addCardsToDeckQuiet(d, copies, maybe) && onDone) onDone();
    }),
  );
}

/* ---- clearing a multi-select (back press, ✕, after an action) ---- */
function colSelClear() {
  state.colSel = null;
  document.querySelectorAll('.col-tile.csel').forEach((t) => t.classList.remove('csel'));
  document.querySelectorAll('.col-tile .csel-mark').forEach((m) => m.remove());
  document.getElementById('colSelFab')?.remove();
}

function searchSelClear() {
  state.searchSel = null;
  document
    .querySelectorAll('#searchResultsBox .sr-tile.selected')
    .forEach((t) => t.classList.remove('selected'));
  updateSearchSelFab();
}

function paintCardPickButton(button, count) {
  button.hidden = !count;
  button.innerHTML = selFabLabel(count);
  button.setAttribute('aria-label', count + ' selected · Add cards');
  button.setAttribute('aria-haspopup', 'dialog');
}

function openCardPickMenu(button, cards, clear, addToDeck) {
  if (!cards.length) return;
  const inspiration = button.closest('.inspiration-page, .inspiration-detail');
  const views = inspiration
    ? mobileInspirationActions(cards, clear, inspiration.querySelector('.sr-tile.selected')?.commanderResult)
    : [];
  openFabMenu(
    [
      { label: ICONS.close + trS('Deselect all'), fn: clear },
      {
        label: mIco('binder') + trS('Add to collection…'),
        fn: () => openAddManyToCollection(cards, clear),
      },
      {
        label: ICONS.plus + trS('Add to deck…'),
        fn: addToDeck || (() => openMultiDeckChooser(cards, clear)),
      },
      ...views,
    ],
    button,
    { label: 'Selected card actions' },
  );
}

// A page or overlay shares one selection across its progressively loaded grids.
function wireOverlayPick(el, box, pool, onOpen) {
  if (!el || !box) return;
  const sel = el._pick || (el._pick = new Map());
  let fab = el.querySelector('.ov-pick-fab');
  const paint = () => {
    const f = el.querySelector('.ov-pick-fab');
    if (!f) return;
    paintCardPickButton(f, sel.size);
  };
  const clear = () => {
    sel.clear();
    el.querySelectorAll('.sr-tile.selected').forEach((t) => t.classList.remove('selected'));
    paint();
  };
  el._pickClear = clear;
  if (!fab) {
    fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'deck-fab reco-fab ov-pick-fab';
    fab.hidden = true;
    el.appendChild(fab);
    fab.addEventListener('click', (e) => {
      e.stopPropagation();
      openCardPickMenu(fab, Array.from(sel.values()), clear);
    });
  }
  box.querySelectorAll('.sr-tile:not([data-pk])').forEach((tile) => {
    const name = tile.inspirationCard?.name || decodeURIComponent(tile.dataset.name);
    const card = tile.inspirationCard || pool?.find((x) => x.name === name);
    if (!card) return;
    tile.dataset.pk = '1';
    tile.classList.add('selectable');
    if (!tile.querySelector('.sel-check')) {
      const m = document.createElement('span');
      m.className = 'sel-check';
      m.textContent = '\u2713';
      tile.appendChild(m);
    }
    tile.classList.toggle('selected', sel.has(name));
    let lpT = null,
      fired = false;
    const toggle = () => {
      if (sel.has(name)) sel.delete(name);
      else sel.set(name, card);
      tile.classList.toggle('selected', sel.has(name));
      paint();
    };
    registerRangeTile(tile, toggle);
    tile.addEventListener('pointerdown', (e) => {
      const button = e.target.closest('button');
      if ((button && button !== tile) || (e.pointerType === 'mouse' && e.button !== 0)) return;
      fired = false;
      clearTimeout(lpT);
      lpT = setTimeout(() => {
        fired = true;
        try {
          navigator.vibrate && navigator.vibrate(8);
        } catch (err) {}
        toggle();
      }, 480);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) =>
      tile.addEventListener(ev, () => clearTimeout(lpT)),
    );
    tile.addEventListener('contextmenu', (e) => e.preventDefault());
    // capture: decide before the picture's own tap handler sees the click
    tile.addEventListener(
      'click',
      (e) => {
        if (fired) {
          fired = false;
          e.stopPropagation();
          e.preventDefault();
          return;
        }
        // 1.36: the + / − (and other tile buttons) do their own job
        if (e.target.closest && e.target.closest('button') && e.target.closest('button') !== tile)
          return;
        if (sel.size) {
          e.stopPropagation();
          e.preventDefault();
          toggle();
          return;
        }
        if (onOpen) {
          e.stopPropagation();
          onOpen(name);
        }
      },
      true,
    );
  });
  paint();
}

function recoSelClear() {
  const R = state.reco;
  if (!R || !R.selected) return;
  R.selected.clear();
  document
    .querySelectorAll('#recoOverlay .sr-tile.selected')
    .forEach((t) => t.classList.remove('selected'));
  const fb = document.getElementById('recoCreate');
  if (fb) paintCardPickButton(fb, 0);
}

/* One back press drops the multi-select on screen, before anything else
   moves. A page's selection waits while an overlay covers it. */
function clearSelectionOnBack() {
  const top = state.overlayStack[state.overlayStack.length - 1];
  if (top) {
    if (top.id === 'reco' && state.reco && state.reco.selected && state.reco.selected.size) {
      recoSelClear();
      return true;
    }
    if (top.id === 'similar' || top.id === 'cardReco' || top.id === 'reco') {
      const ov = document.getElementById(top.id + 'Overlay');
      if (ov && ov._pick && ov._pick.size) {
        ov._pickClear();
        return true;
      }
    }
    return false;
  }
  const browse = document.querySelector('.inspiration-page');
  if (browse?._pick?.size) {
    browse._pickClear();
    return true;
  }
  if (state.screen === 'decklist' && state._dlSel && state._dlSel.size) {
    dlSelClear();
    return true;
  }
  if (state.screen === 'collection' && state.colSel && state.colSel.size) {
    colSelClear();
    return true;
  }
  if (state.screen === 'collection' && state.wantSel?.size) {
    clearWantsSelection();
    return true;
  }
  if (state.screen === 'search' && state.searchSel && state.searchSel.size) {
    searchSelClear();
    return true;
  }
  if (state.screen === 'spoilers' && state.spSel && state.spSel.size) {
    spSelClear();
    return true;
  } // 1.19
  return false;
}

async function openAddToCollection(card) {
  if (isCollectionBasicLand(card)) {
    toast('Basic lands are excluded from Collection and Wants.');
    return;
  }
  let el = reusableDialog('addCollOverlay');
  if (!el) {
    el = document.createElement('div');
    el.className = 'overlay card-transfer-backdrop';
    el.id = 'addCollOverlay';
  }
  document.body.appendChild(el);
  pushOverlay('addColl', () => fadeDialog(el));
  el.innerHTML = cardTransferDialogHtml(
    'Add to collection',
    card.name,
    /* HTML */ ` <div class="card-transfer-preview">
        <img class="${wbClass(card)}" src="${cardImageMed(card)}" alt="${escapeHtml(card.name)}" />
      </div>
      ${collectionAddFieldsHtml(card)}`,
    /* HTML */ ` <button type="button" class="ghost-btn card-transfer-cancel" id="acCancel">
        Cancel
      </button>
      <button type="button" class="primary-btn" id="acAdd">Add to collection</button>`,
  );
  wireCardTransferDialog(el);
  el.querySelector('#acCancel').addEventListener('click', closeTopOverlay);
  await wireCollectionAddForm(el, card, {
    onAdded() {
      closeTopOverlay();
      if (state.screen === 'collection') render();
    },
  });
}
