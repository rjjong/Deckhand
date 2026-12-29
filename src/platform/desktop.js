// platform / desktop

/* ===== 1.26 PC: right-click card popup, shift-click, '/' and Ctrl+V ===== */
function pcFinePointer() {
  try {
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  } catch (e) {
    return false;
  }
}

function cardImgShape(el) {
  if (!el || el.tagName !== 'IMG') return false;
  const r = el.getBoundingClientRect();
  if (r.width < 24) return false;
  const q = r.height / r.width;
  return q > 1.3 && q < 1.45;
}

/* What a right-click lands on: a card picture (or a decklist text row). */
function ctxCardTarget(t) {
  if (!t || !t.closest) return null;
  if (t.closest('.overlay.cs-pop, #hoverPrevBox, .cd-hero, .life-grid-v2')) return null;
  const row = t.closest('[data-himg]');
  if (row) return row;
  let img = t.tagName === 'IMG' ? t : null;
  if (!img) {
    const tile = t.closest('.sr-tile, .sc-tile, .vg-card, .col-tile, .pair-cell');
    img = tile ? tile.querySelector('img') : null;
  }
  return img && cardImgShape(img) ? img : null;
}

function csPopTop() {
  const ovs = document.querySelectorAll('body > .overlay:not(.swipe-leaving, .dialog-leaving)');
  const top = ovs[ovs.length - 1];
  return top && top.classList.contains('cs-pop') ? top : null;
}

/* Close the popup at once (its history entry stays behind, inert -- the
   same as a nav-bar jump), so a new card can open in the same instant. */
function csPopCloseNow() {
  const pop = csPopTop();
  if (!pop) return false;
  const st = state.overlayStack;
  const top = st.length ? st[st.length - 1] : null;
  if (top && (top.id === 'cardInfo' || top.id === 'cardSheet')) {
    st.pop();
    try {
      top.closeFn();
    } catch (e) {}
  }
  if (pop.isConnected) pop.remove();
  return true;
}

function csPopApply(el) {
  const P = state._csPopAt;
  if (P && Date.now() - P.t < 1200) {
    state._csPopAt = null;
    el.classList.add('cs-pop');
    el._csPopXY = { x: P.x, y: P.y };
    if (!el._csPopWired) {
      el._csPopWired = true;
      // Legality and Rulings start folded; their heading opens them.
      el.addEventListener('click', (e) => {
        if (!el.classList.contains('cs-pop')) return;
        const h =
          e.target.closest && e.target.closest('main.card-detail > .detail-sec > .detail-h');
        if (!h) return;
        const sec = h.parentElement;
        if (sec.querySelector('#sheetOracle')) return;
        el.classList.toggle(sec.querySelector('#csRulings') ? 'rul-open' : 'leg-open');
      });
    }
  }
  if (el.classList.contains('cs-pop')) {
    requestAnimationFrame(() => csPopPlace(el));
    setTimeout(() => csPopPlace(el), 350);
  }
}

/* Beside the mouse: right of it when there is room, else left; it grows
   UPWARD from the pointer when there is more room above (bottom-up). */
function csPopPlace(el) {
  const P = el && el._csPopXY;
  if (!P || !el.isConnected || !el.classList.contains('cs-pop')) return;
  if (!el.querySelector(':scope > .cs-pop-x')) {
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'cs-pop-x desk-x';
    x.textContent = '✕';
    x.title = 'Close';
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      csPopCloseNow();
    });
    el.appendChild(x);
  }
  const vw = window.innerWidth,
    vh = window.innerHeight,
    pad = 8,
    gap = 14;
  const w = Math.min(460, vw - 2 * pad);
  let x = P.x + gap;
  if (x + w > vw - pad) x = P.x - gap - w;
  if (x < pad) x = Math.max(pad, Math.min(vw - w - pad, P.x - w / 2));
  const above = P.y - pad,
    below = vh - P.y - pad;
  el.style.width = w + 'px';
  el.style.left = Math.round(x) + 'px';
  el.style.right = 'auto';
  if (above >= below) {
    el.style.top = 'auto';
    el.style.bottom = Math.round(vh - P.y) + 'px';
    el.style.maxHeight = Math.round(Math.min(760, above)) + 'px';
  } else {
    el.style.bottom = 'auto';
    el.style.top = Math.round(P.y) + 'px';
    el.style.maxHeight = Math.round(Math.min(760, below)) + 'px';
  }
}

// Right mouse button on a card: no long-press timers, no native menu.
document.addEventListener(
  'pointerdown',
  (e) => {
    if (e.button !== 2 || e.pointerType !== 'mouse') return;
    if (ctxCardTarget(e.target)) e.stopPropagation();
  },
  true,
);

document.addEventListener(
  'mousedown',
  (e) => {
    if (e.button === 2 && ctxCardTarget(e.target)) e.stopPropagation();
  },
  true,
);

document.addEventListener(
  'contextmenu',
  (e) => {
    if (state._zoomEat && Date.now() - state._zoomEat < 700) {
      state._zoomEat = 0;
      e.preventDefault();
      e.stopPropagation();
      return;
    } // 1.45
    if (!pcFinePointer()) return;
    // Friend Wants handles its own menu with the current trade and spare copies.
    if (isDesk() && e.target.closest?.('.pg-friend-wants .want-tile')) return;
    const tile = e.target.closest?.('.sr-tile, .reco-admiral img, img[data-mpcard]');
    if (tile?.inspirationCard && cardPanelEnabled()) {
      e.preventDefault();
      e.stopPropagation();
      csPopCloseNow();
      openInspirationCardMenu(tile, e);
      return;
    }
    const deckCard = state.screen === 'decklist' && e.target.closest?.(':is(#decklistBox,#deckCommandZone) .vg-card[data-loc][data-idx]');
    const collectionCard = state.screen === 'collection' &&
      e.target.closest?.('.collection-page .col-tile:is([data-ci],[data-playing-ci],[data-wn])');
    const editable = deckCard || collectionCard;
    const tg = editable || ctxCardTarget(e.target);
    if (!tg) {
      if (csPopTop() && !e.target.closest('.overlay.cs-pop')) csPopCloseNow();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const scope = tg.closest('.overlay') || document.querySelector('.app > main') || document;
    // While cards are being multi-selected, a click toggles -- leave it be.
    if (
      scope.querySelector('.sr-tile.selected, .sc-tile.selected, .vg-card.dl-msel, .col-tile.csel')
    )
      return;
    csPopCloseNow();
    state._csPopAt = null;
    if (editable) return openCardContextMenu(editable, e);
    try {
      tg.click();
    } catch (err) {}
    setTimeout(() => {
      if (state._csPopAt && Date.now() - state._csPopAt.t >= 1100) state._csPopAt = null;
    }, 1250);
  },
  true,
);

// A left click on the page outside the popup closes it.
document.addEventListener(
  'pointerdown',
  (e) => {
    if (e.button !== 0) return;
    const pop = csPopTop();
    if (!pop) return;
    if (pop.contains(e.target)) return;
    // 1.45: menus and sheets the popup opened stay; anything else closes it --
    // the page AND the empty margins beside it
    if (
      e.target.closest &&
      e.target.closest(
        '.overlay, .deckpick-scrim, .menu-pop, #nselPop, .cselect-panel, #cardZoomBox, .toast, .modal-backdrop',
      )
    )
      return;
    csPopCloseNow();
  },
  true,
);

window.addEventListener('resize', () => {
  const p = csPopTop();
  if (p) csPopPlace(p);
});

/* Any page the menu opens (Similar cards, Recommendations, Change printing)
   replaces it: the menu closes instead of hanging over the new page. A
   desk dialog without a close button gets a cross. */
try {
  new MutationObserver((muts) => {
    muts.forEach((m) =>
      m.addedNodes.forEach((n) => {
        if (!n || n.nodeType !== 1) return;
        if (
          n.classList.contains('overlay') &&
          n.id !== 'printOverlay' &&
          !n.classList.contains('cs-pop') &&
          !n.classList.contains('swipe-leaving')
        ) {
          document.querySelectorAll('body > .overlay.cs-pop').forEach((pop) => {
            if (pop === n) return;
            const st = state.overlayStack;
            for (let i = st.length - 1; i >= 0; i--) {
              if (st[i].id === 'cardInfo' || st[i].id === 'cardSheet') {
                if (
                  i < st.length - 1 ||
                  !document.getElementById('cardSheetOverlay') ||
                  document.getElementById('cardSheetOverlay') === pop
                ) {
                  st.splice(i, 1);
                }
                break;
              }
            }
            pop.remove();
          });
        }
        addPickerClose(n);
      }),
    );
  }).observe(document.body, { childList: true });
} catch (e) {}

function addPickerClose(n) {
  try {
    if (
      !n.matches ||
      !n.matches('.deckpick-scrim, .modal-backdrop, #appointOverlay')
    )
      return;
    if (n.querySelector('.app-dialog, .dialog-close, .library-cover-close')) return;
    const cancel = n.querySelector('#cancelBtn, .dp-cancel');
    if (!cancel && !isDesk()) return;
    const sheet = n.querySelector('.deckpick, .modal-sheet, .appoint-sheet');
    if (
      !sheet ||
      sheet.querySelector(
        '.desk-x, .transfer-close, .life-popup-close, #appointClose, #cwClose, .appoint-head .icon-btn',
      )
    )
      return;
    addDialogClose(sheet, () => {
      if (cancel) cancel.click();
      else n.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
  } catch (e) {}
}

// Use the same callbacks as hold selection. A selection can span multiple
// groups, but must stay inside the current page or overlay.
function registerRangeTile(tile, toggle) {
  tile.dataset.rangeTile = '';
  tile._rangeToggle = toggle;
}

function inclusiveRange(items, anchor, target) {
  const a = items.indexOf(anchor),
    b = items.indexOf(target);
  return a < 0 || b < 0 ? [target] : items.slice(Math.min(a, b), Math.max(a, b) + 1);
}

(function shiftSelect() {
  const anchors = new WeakMap();
  const selected = (t) => t.matches('.selected,.dl-msel,.csel,[aria-pressed="true"]');
  const scopeOf = (tile) =>
    tile.closest('.overlay,main,dialog,[role=dialog],.scanner-log') || document.body;
  let press;
  document.addEventListener(
    'pointerdown',
    (event) => {
      press = null;
      if (event.pointerType !== 'mouse' || event.button !== 0 || !isDesk()) return;
      const tile = hit(event) || event.target.closest('.col-tile[data-ci]');
      // The tile's own hold handler toggles it first. Carry that change
      // across the gesture, even if the pointer revisits a card.
      if (tile) press = { tile, scope: scopeOf(tile), select: !selected(tile) };
    },
    true,
  );
  document.addEventListener(
    'dragstart',
    (event) => {
      if (press?.tile.contains(event.target)) event.preventDefault();
    },
    true,
  );
  document.addEventListener(
    'pointermove',
    (event) => {
      if (!press || !(event.buttons & 1) || event.pointerType !== 'mouse') return;
      const tile = hit(event) || event.target.closest('.col-tile[data-ci]');
      if (!tile || tile === press.tile || scopeOf(tile) !== press.scope) return;
      if (selected(press.tile) !== press.select) return;
      if (selected(tile) !== press.select) {
        if (tile._rangeToggle) tile._rangeToggle();
        else tile.closest('.collection-page')?._toggleCollectionCard?.(tile);
      }
      anchors.set(press.scope, tile);
    },
    true,
  );
  for (const type of ['pointerup', 'pointercancel', 'blur'])
    window.addEventListener(
      type,
      () => {
        press = null;
      },
      type !== 'blur',
    );
  function hit(event) {
    if (!isDesk() || (event.type !== 'pointermove' && event.button !== 0)) return;
    const tile = event.target.closest?.('[data-range-tile]');
    const button = event.target.closest?.('button:not(.vg-hit)');
    if (tile && (!button || button === tile)) return tile;
  }
  document.addEventListener(
    'mousedown',
    (e) => {
      if (e.shiftKey && (hit(e) || (isDesk() && e.target.closest?.('.col-tile[data-ci]'))))
        e.preventDefault();
    },
    true,
  );
  document.addEventListener(
    'click',
    (event) => {
      const tile = hit(event);
      if (!tile) return;
      const scope = scopeOf(tile);
      const previous = anchors.get(scope);
      anchors.set(scope, tile);
      if (!event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      const tiles = Array.from(scope.querySelectorAll('[data-range-tile]')).filter(
        (t) => t.getClientRects().length,
      );
      const anchor = previous && selected(previous) ? previous : tiles.find(selected);
      for (const t of inclusiveRange(tiles, anchor, tile))
        if (!selected(t)) t._rangeToggle();
    },
    true,
  );
})();

/* Keyboard: '/' jumps to the search field of the page (Search when the page
   has none). Typing in a field is left alone. */
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (
    t &&
    (t.tagName === 'INPUT' ||
      t.tagName === 'TEXTAREA' ||
      t.tagName === 'SELECT' ||
      t.isContentEditable)
  )
    return;
  const vis = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const ovs = document.querySelectorAll('body > .overlay:not(.swipe-leaving, .dialog-leaving)');
  const top = ovs[ovs.length - 1];
  let f = null;
  if (top) f = Array.from(top.querySelectorAll('input[type="text"], input:not([type])')).find(vis);
  else
    f = Array.from(
      document.querySelectorAll(
        '.app > main #searchName, .app > main .searchbar input, .app > main input.col-filter-input, .app > main input[type="text"], .app > main input:not([type])',
      ),
    ).find(vis);
  e.preventDefault();
  if (f) {
    f.focus();
    try {
      f.select();
    } catch (err) {}
    return;
  }
  if (top) return;
  try {
    switchPage('search');
  } catch (err) {}
  setTimeout(() => {
    const s2 = document.getElementById('searchName');
    if (s2) {
      s2.focus();
      try {
        s2.select();
      } catch (err) {}
    }
  }, 80);
});

/* Ctrl+V of a deck list anywhere outside a text field: the import sheet
   opens with the list already in it. */
function looksLikeDeckList(txt) {
  const lines = String(txt || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (lines.length < 4) return false;
  const qty = lines.filter((l) => /^\d{1,3}\s*x?\s+\S/i.test(l)).length;
  return qty >= 4 && qty / lines.length >= 0.6;
}

document.addEventListener('paste', (e) => {
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  let txt = '';
  try {
    txt = (e.clipboardData || window.clipboardData).getData('text') || '';
  } catch (err) {}
  if (!looksLikeDeckList(txt)) return;
  e.preventDefault();
  try {
    openPasteListSheet({ text: txt });
  } catch (err) {}
});

// Preview the printing beside the pointer in deck lists and comments.
(() => {
  const selector = '.deck-workspace :is(#decklistBox, #sharedDeckGroups) .vg-row .vg-hit[data-himg], .pg-chat .pg-card[data-himg]';
  let row = null;
  let box;
  let image;
  const hide = () => {
    if (box) box.hidden = true;
    row = null;
  };
  document.addEventListener('pointermove', (event) => {
    const target = event.target.closest?.(selector);
    if (!target?.dataset.himg || event.pointerType !== 'mouse' || !cardPanelEnabled()) {
      hide();
      return;
    }
    if (row === target) return;
    if (!box) {
      box = document.createElement('div');
      box.id = 'hoverPrevBox';
      box.setAttribute('aria-hidden', 'true');
      image = document.createElement('img');
      image.alt = '';
      box.append(image);
      document.body.append(box);
    }
    row = target;
    image.src = row.dataset.himg;
    box.hidden = false;
    const pad = 12;
    const gap = 18;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const right = event.clientX + gap;
    const left = right + width <= innerWidth - pad ? right : event.clientX - gap - width;
    box.style.left = `${Math.max(pad, left)}px`;
    box.style.top = `${Math.max(pad, Math.min(innerHeight - pad - height, event.clientY - height / 2))}px`;
  });
  document.addEventListener('pointerout', (event) => {
    if (row?.contains(event.target) && !row.contains(event.relatedTarget)) hide();
  });
  for (const event of ['pointerdown', 'keydown', 'scroll', 'resize']) {
    window.addEventListener(event, hide, { capture: true, passive: true });
  }
})();

// Keep the click-to-zoom fallback for layouts without the desktop details panel.
const cardZoom = (function () {
  let box = null,
    open = false;
  const hide = () => {
    if (box) box.style.display = 'none';
    open = false;
  };
  const ensure = () => {
    if (box) return box;
    box = document.createElement('div');
    box.id = 'cardZoomBox';
    box.innerHTML =
      '<img id="cardZoomImg" alt=""><button type="button" class="cz-x" aria-label="Close" title="Close">✕</button>';
    document.body.appendChild(box);
    box.querySelector('.cz-x').addEventListener('click', (e) => {
      e.stopPropagation();
      hide();
    });
    box.addEventListener('click', (e) => {
      e.stopPropagation();
      hide();
    });
    return box;
  };
  const show = (src, x, y) => {
    if (!src) return;
    ensure();
    const vw = window.innerWidth,
      vh = window.innerHeight,
      pad = 12,
      gap = 22;
    let h = Math.min(760, vh - 2 * pad),
      w = Math.round((h * 488) / 680);
    if (w > vw - 2 * pad) {
      w = vw - 2 * pad;
      h = Math.round((w * 680) / 488);
    }
    let left = x + gap;
    if (left + w > vw - pad) left = x - gap - w;
    if (left < pad) left = Math.max(pad, Math.round((vw - w) / 2));
    const top = Math.max(pad, Math.min(vh - h - pad, Math.round(y - h / 2)));
    const im = box.querySelector('img');
    if (im.getAttribute('src') !== src) im.setAttribute('src', src);
    box.style.cssText = `display:block;left:${left}px;top:${top}px;width:${w}px;height:${h}px;`;
    open = true;
  };
  document.addEventListener(
    'mousedown',
    (e) => {
      if (!open || (box && box.contains(e.target))) return;
      // 1.45: a click (left or right) on the card that is zoomed only closes it
      let tg = null;
      try {
        tg = ctxCardTarget(e.target);
      } catch (err) {}
      if (tg && tg === state._zoomTg) state._zoomEat = Date.now();
      hide();
    },
    true,
  );
  window.addEventListener(
    'wheel',
    () => {
      if (open) hide();
    },
    { passive: true, capture: true },
  );
  window.addEventListener('resize', () => {
    if (open) hide();
  });
  document.addEventListener(
    'keydown',
    (e) => {
      if (open && e.key === 'Escape') hide();
    },
    true,
  );
  return { show, hide, isOpen: () => open };
})();

// A plain left click on a card (desk, mouse): note where, and let the
// click run -- the card page it would open shows the big card instead.
document.addEventListener(
  'click',
  (e) => {
    if (state._zoomEat && Date.now() - state._zoomEat < 700) {
      state._zoomEat = 0;
      e.preventDefault();
      e.stopPropagation();
      return;
    } // 1.45
    if (!isDesk() || !pcFinePointer() || !e.isTrusted || e.button !== 0) return;
    if (cardPanelEnabled()) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const tg = ctxCardTarget(e.target);
    if (!tg) return;
    if (e.target.closest('[data-shared-card], button:not(.vg-hit), .sel-check, .dfc-flip, a')) return;
    const scope = tg.closest('.overlay') || document.querySelector('.app > main') || document;
    if (
      scope.querySelector('.sr-tile.selected, .sc-tile.selected, .vg-card.dl-msel, .col-tile.csel')
    )
      return;
    state._zoomAt = {
      x: e.clientX,
      y: e.clientY,
      t: Date.now(),
      src: tg.tagName === 'IMG' ? tg.currentSrc || tg.src : tg.getAttribute('data-himg'),
    };
    state._zoomTg = tg;
  },
  true,
);

function zoomTake(card) {
  const z = state._zoomAt;
  if (!z || Date.now() - z.t > 800) return false;
  state._zoomAt = null;
  let src = '';
  try {
    const iu =
      card &&
      (card.image_uris || (card.card_faces && card.card_faces[0] && card.card_faces[0].image_uris));
    src =
      (printPrefFor(card) && cardImageLarge(card)) ||
      (iu && (iu.large || iu.normal)) ||
      cardImageLarge(card) ||
      '';
  } catch (e) {}
  if (!src)
    src = String(z.src || '')
      .replace('/small/', '/large/')
      .replace('/normal/', '/large/');
  cardZoom.show(src, z.x, z.y);
  return true;
}

/* Any text input the user focuses gets the keyboard's 🔍 Enter key unless it
   opted for another hint — search is what Enter does in this app's fields. */
document.addEventListener('focusin', (e) => {
  const t = e.target;
  if (t && t.tagName === 'INPUT' && !t.hasAttribute('enterkeyhint')) {
    const ty = (t.getAttribute('type') || 'text').toLowerCase();
    if (ty === 'text' || ty === 'search') t.setAttribute('enterkeyhint', 'search');
  }
});

/* And when that 🔍 key is pressed, the keyboard should get out of the way:
   the search fires (every Enter handler runs first — this waits a tick),
   then the field lets go of focus, app-wide. Textareas keep Enter. */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const t = e.target;
  if (t && t.tagName === 'INPUT')
    setTimeout(() => {
      try {
        t.blur();
      } catch (_e) {}
    }, 0);
});
