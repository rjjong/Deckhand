// ui / dialogs

function dialogLayer(el) {
  return getComputedStyle(el).getPropertyValue('--dialog-layer').trim();
}

function isDialogBackdrop(el) {
  return dialogLayer(el) === 'backdrop';
}

// A phone keyboard can shrink just the visual viewport, leaving fixed
// backdrops under it. Keep the scrim full size and inset its content.
function syncSheetViewport() {
  const view = window.visualViewport;
  const pan = view && view.scale === 1 ? Math.max(0, view.offsetTop) : 0;
  const keyboard = view && view.scale === 1 ? Math.max(0, innerHeight - view.height - pan) : 0;
  const style = document.documentElement.style;
  style.setProperty('--sheet-keyboard', keyboard + 'px');
  style.setProperty('--sheet-pan', pan + 'px');
  revealSheetField();
}

let sheetFocusFrame;
function revealSheetField() {
  cancelAnimationFrame(sheetFocusFrame);
  sheetFocusFrame = requestAnimationFrame(() => {
    const field = document.activeElement;
    if (!field?.matches('input, textarea, select, [contenteditable]') ||
        !['sheet', 'native'].includes(dialogLayer(field))) return;
    // Scroll only within this sheet so the page keeps its place.
    for (let box = field.parentElement; box; box = box.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight) {
        const input = field.getBoundingClientRect();
        const bounds = box.getBoundingClientRect();
        const above = input.top - bounds.top - (parseFloat(getComputedStyle(box).scrollPaddingTop) || 0) - 10;
        const below = input.bottom - bounds.bottom + 10;
        if (above < 0) box.scrollTop += above;
        else if (below > 0) box.scrollTop += below;
      }
      if (box.matches('dialog[open]') || isDialogBackdrop(box.parentElement)) break;
    }
  });
}
window.visualViewport?.addEventListener('resize', syncSheetViewport);
window.visualViewport?.addEventListener('scroll', syncSheetViewport);
document.addEventListener('focusin', revealSheetField);
syncSheetViewport();

// Use the very same dismiss callbacks as Back and the close icon. In
// particular, pulling down must never click the primary action of a prompt.
function startSheetDrag(event) {
  const touch = event.type === 'touchstart';
  if (touch ? event.touches.length !== 1 : event.pointerType !== 'mouse' || event.button !== 0) return;
  const target = event.target;
  if (!(target instanceof Element) || target.closest('input, textarea, select, [contenteditable], [role="slider"]')) return;
  let sheet = target;
  const layer = dialogLayer(sheet);
  if (layer !== 'sheet' && layer !== 'native') return;
  // Decide at the start. Reaching the top during a long scroll shouldn't
  // turn that scroll into a dismissal.
  while (sheet) {
    if (sheet.scrollTop > 1 && /auto|scroll/.test(getComputedStyle(sheet).overflowY)) return;
    if (sheet.matches('dialog[open]') || isDialogBackdrop(sheet.parentElement)) break;
    sheet = sheet.parentElement;
  }
  if (!sheet) return;
  const native = sheet.matches('dialog[open]');
  const root = native ? sheet : sheet.parentElement;
  if (root.inert || root.closest('.dialog-leaving')) return;
  const start = touch ? event.touches[0] : event;
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let pulled = 0;
  function finish(cancelled) {
    controller.abort();
    if (!sheet.classList.contains('sheet-dragging')) return;
    sheet.classList.remove('sheet-dragging');
    if (!touch) {
      // Pointer release normally also clicks the button beneath the cursor.
      const block = e => { e.preventDefault(); e.stopImmediatePropagation(); };
      document.addEventListener('click', block, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', block, true), 0);
    }
    function settle() {
      sheet.style.removeProperty('translate');
      if (sheet.isConnected && !sheet.closest('.dialog-leaving') &&
          !matchMedia('(prefers-reduced-motion: reduce)').matches)
        sheet.animate([{ translate: '0 ' + pulled + 'px' }, { translate: '0 0' }],
          { duration: 170, easing: 'ease-out' });
    }
    if (!cancelled && sheet.isConnected && pulled > Math.min(108, Math.max(52, sheet.offsetHeight * .17))) {
      const dismiss = root.dismissSheet || sheet.dismissSheet;
      if (native) sheet.close();
      else if (dismiss) dismiss();
      else root.click(); // Legacy scrims listen for a click outside the form.
      // History-backed sheets close on popstate. Keep the release position
      // until then, and spring back if validation kept the sheet open.
      if (!native && !root.inert) return setTimeout(settle, 100);
    }
    settle();
  }
  function move(e) {
    if (!sheet.isConnected || (touch && e.touches.length !== 1)) return finish(true);
    const point = touch ? e.touches[0] : e;
    const dx = Math.abs(point.clientX - start.clientX);
    const dy = point.clientY - start.clientY;
    if (!sheet.classList.contains('sheet-dragging')) {
      if (Math.max(dx, Math.abs(dy)) < 7) return;
      if (dy <= dx || !e.cancelable) return finish(true);
      sheet.classList.add('sheet-dragging');
    }
    if (e.cancelable) e.preventDefault();
    pulled = Math.max(0, dy);
    sheet.style.translate = '0 ' + pulled + 'px';
  }
  window.addEventListener(touch ? 'touchmove' : 'pointermove', move, { ...options, passive: false });
  window.addEventListener(touch ? 'touchend' : 'pointerup', () => finish(false), options);
  window.addEventListener(touch ? 'touchcancel' : 'pointercancel', () => finish(true), options);
  window.addEventListener('blur', () => finish(true), { signal: controller.signal });
}
document.addEventListener('touchstart', startSheetDrag, { capture: true, passive: true });
document.addEventListener('pointerdown', startSheetDrag, { capture: true, passive: true });

function fadeDialog(root, onClosed = () => root?.remove(), surface = root) {
  if (root?.classList.contains('dialog-leaving')) return;
  if (!surface?.isConnected || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    onClosed();
    return;
  }
  const opacity = getComputedStyle(surface).opacity;
  const sheet = isDialogBackdrop(surface) && surface.firstElementChild;
  const slide = sheet && sheet.animate(
    [{ translate: getComputedStyle(sheet).translate }, { translate: '0 100%' }],
    { duration: 205, easing: 'cubic-bezier(.36,0,.68,.44)', fill: 'forwards' },
  );
  root.classList.add('dialog-leaving');
  root.inert = true;
  root.setAttribute('aria-hidden', 'true');
  const panel = root.matches('.desktop-tool-panel, .card-details-panel, .card-printing-panel');
  const end = panel
    ? { opacity: 0, translate: root.dataset.panelSide === 'left' ? '-32px 0' : '32px 0' }
    : { opacity: 0 };
  const fade = surface.animate([{ opacity }, end], {
    duration: sheet ? 210 : panel ? 190 : 150,
    easing: panel ? 'cubic-bezier(.22,.61,.36,1)' : 'ease-out',
    fill: 'forwards',
  });
  const finish = () => {
    if (slide) slide.cancel();
    fade.cancel();
    onClosed();
  };
  fade.finished.then(finish, finish);
}

function activeDialog(id) {
  const root = document.getElementById(id);
  return root?.classList.contains('dialog-leaving') ? null : root;
}

function reusableDialog(id) {
  const root = document.getElementById(id);
  if (!root?.classList.contains('dialog-leaving')) return root;
  root.remove();
  return null;
}

function addDialogClose(sheet, close) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dialog-close';
  button.setAttribute('aria-label', trS('Close dialog'));
  button.innerHTML = ICONS.close;
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    close();
  });
  sheet.appendChild(button);
}

function wireAppDialogKeys(el, close, dismiss = close) {
  el.dismissSheet = dismiss;
  const sheet = el.querySelector(
    '.app-dialog:not(.transfer-dialog, .card-tags-sheet), .nd-sheet, .collection-move-picker',
  );
  if (sheet && !sheet.querySelector('.dialog-close')) addDialogClose(sheet, dismiss);
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== 'Tab' || el.classList.contains('desktop-tool-panel')) return;
    const controls = Array.from(
      el.querySelectorAll(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]',
      ),
    ).filter((n) => n.getClientRects().length);
    const first = controls[0],
      last = controls[controls.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  };
  el.addEventListener('keydown', onKey);
  return () => el.removeEventListener('keydown', onKey);
}

function openDeckNamePrompt(title, initial, onOk, options = {}) {
  openInAppPrompt(title, 'Deck name', normalizeDeckName(initial, ''), onOk, {
    ...options,
    requireName: true,
    maxLength: MAX_DECK_NAME_LENGTH,
  });
}

function openInAppPrompt(title, placeholder, initial, onOk, options = {}) {
  // Editing saves on dismissal. Creating something requires an explicit action.
  const trigger = document.activeElement;
  document.getElementById('inAppPrompt')?.remove();
  const el = document.createElement('div');
  el.className = 'deckpick-scrim';
  el.id = 'inAppPrompt';
  document.body.appendChild(el);
  el.style.alignItems = 'center';
  el.style.zIndex = 10020;
  el.innerHTML = /* HTML */ `<div
    class="deckpick app-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="iapTitle"
  >
    <span class="hub-icon dialog-icon" aria-hidden="true">${ICONS.edit || inlIco('edit', 24)}</span>
    <h2 id="iapTitle">${escapeHtml(trS(title))}</h2>
    ${options.multiline ? `<textarea id="iapInput" rows="4" aria-labelledby="iapTitle" placeholder="${escapeHtml(trS(placeholder || ''))}"></textarea>` : `<input
      id="iapInput"
      aria-labelledby="iapTitle"
      enterkeyhint="done"
      placeholder="${escapeHtml(trS(placeholder || ''))}"
      value="${escapeHtml(initial || '').replaceAll('"', '&quot;')}"
    />`}
    ${options.saveOnDismiss ? '' : `<div class="dialog-actions">
      <button type="button" class="primary-btn dialog-primary" id="iapOk">${escapeHtml(trS(options.confirmLabel || 'OK'))}</button>
    </div>`}
  </div>`;
  let settled = false;
  const finish = (v) => {
    if (settled) return;
    settled = true;
    fadeDialog(el);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    onOk(v);
  };
  const close = () => finish(null);
  const ok = () => {
    if (el.querySelector('#iapOk')?.disabled) return;
    const value = el.querySelector('#iapInput').value;
    finish(Number.isInteger(options.maxLength) ? value.slice(0, options.maxLength) : value);
  };
  el.querySelector('#iapOk')?.addEventListener('click', ok);
  const inp = document.getElementById('iapInput');
  if (options.multiline) inp.value = initial || '';
  const original = inp.value;
  const dismiss = () => {
    if (options.saveOnDismiss && inp.value !== original && (!options.requireName || inp.value.trim()) &&
        inp.checkValidity()) ok();
    else close();
  };
  el.addEventListener('click', (e) => {
    if (e.target === el) dismiss();
  });
  wireAppDialogKeys(el, dismiss);
  if (Number.isInteger(options.maxLength)) inp.maxLength = options.maxLength;
  options.setup?.(inp, finish);
  inp.addEventListener('keydown', (e) => {
    if (!options.multiline && e.key === 'Enter') {
      e.preventDefault();
      if (options.saveOnDismiss) dismiss();
      else ok();
    }
  });
  setTimeout(() => {
    if (inp.isConnected) {
      inp.focus();
      inp.select();
    }
  }, 50);
}

function openInAppConfirm(msg, onResult, o) {
  // o: { title, ok, cancel, danger, must, icon } — `must` disables
  // scrim-tap dismissal for choices where "outside" would be ambiguous.
  o = o || {};
  const trigger = document.activeElement;
  document.getElementById('inAppConfirm')?.remove();
  const el = document.createElement('div');
  el.className = 'deckpick-scrim';
  el.id = 'inAppConfirm';
  if (o.backDismisses) el.dataset.backDismisses = 'true';
  document.body.appendChild(el);
  el.style.alignItems = 'center';
  el.style.zIndex = 10020;
  const icon = ICONS[o.icon] || ICONS[o.danger ? 'trash' : 'shield'];
  el.innerHTML = /* HTML */ `<div
    class="deckpick app-dialog${o.danger ? ' dialog-danger' : ''}"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="iacTitle"
    aria-describedby="iacMessage"
  >
    <span class="hub-icon dialog-icon" aria-hidden="true">${icon}</span>
    <h2 id="iacTitle">${escapeHtml(o.title || o.ok || trS('Confirm'))}</h2>
    <p class="iac-msg" id="iacMessage">${escapeHtml(msg)}</p>
    <div class="dialog-actions">
      ${o.cancel && !o.notice ? `<button type="button" class="dialog-secondary" id="iacCancel">${escapeHtml(o.cancel)}</button>` : ''}
      <button type="button" class="primary-btn dialog-primary" id="iacOk">
        ${escapeHtml(o.ok || 'OK')}
      </button>
    </div>
  </div>`;
  let settled = false;
  const finish = (v) => {
    if (settled) return;
    settled = true;
    fadeDialog(el);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    onResult(v);
  };
  el.querySelector('#iacCancel')?.addEventListener('click', () => finish(false));
  document.getElementById('iacOk').addEventListener('click', () => finish(true));
  if (!o.must)
    el.addEventListener('click', (ev) => {
      if (ev.target === el) finish(false);
    });
  wireAppDialogKeys(
    el,
    () => {
      if (o.backDismisses) finish(null);
      else if (!o.must) finish(false);
    },
    () => finish(o.must ? null : false),
  );
  const first = o.notice ? el.querySelector('#iacOk') : el.querySelector('#iacCancel') || el.querySelector('.dialog-close');
  first.focus({ preventScroll: true });
}

function wireLibraryTile(t, onOpen, onTap, allowMouseHold = false) {
  let lpT = null,
    lpFired = false;
  const arm = (event) => {
    if (event.pointerType === 'mouse' && (event.button !== 0 || (!allowMouseHold && pcFinePointer()))) return;
    if (lpFired) {
      const menu = document.getElementById('tileMenuPop');
      if (menu?.holdTarget === t) delete menu.holdTarget;
    }
    lpFired = false;
    clearTimeout(lpT);
    lpT = setTimeout(() => {
      lpFired = true;
      try {
        navigator.vibrate && navigator.vibrate(8);
      } catch (err) {}
      onOpen(event);
      // The release can synthesize a click on the held row after the menu is visible.
      const menu = document.getElementById('tileMenuPop');
      if (menu) menu.holdTarget = t;
    }, 480);
  };
  const disarm = () => clearTimeout(lpT);
  t.addEventListener('pointerdown', arm);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => t.addEventListener(ev, disarm));
  t.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (pcFinePointer() && e.pointerType !== 'touch') {
      disarm();
      e.stopPropagation();
      onOpen(e);
    }
  });
  t.addEventListener('click', (e) => {
    if (lpFired) {
      lpFired = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onTap(e);
  });
}

function openTileMenu(anchorEl, items, pointer) {
  document.getElementById('tileMenuPop')?.remove();
  const pop = document.createElement('div');
  pop.className = 'menu-pop';
  pop.id = 'tileMenuPop';
  pop.innerHTML = items
    .map(
      (it, i) =>
        `${(it.separator || it.danger) && i > 0 ? '<hr>' : ''}<button data-i="${i}" ${it.pressed == null ? '' : `aria-pressed="${it.pressed}"`} ${it.danger ? 'class="danger"' : ''}>${menuLabel(it.label)}</button>`,
    )
    .join('');
  document.body.appendChild(pop);
  if (anchorEl.matches('.deck-tile[data-id]')) {
    pop.classList.add('deck-options');
    anchorEl.setAttribute('aria-expanded', 'true');
    // Back, navigation and outside clicks can all remove the popup directly.
    const observer = new MutationObserver(() => {
      if (pop.isConnected) return;
      observer.disconnect();
      if (document.getElementById('tileMenuPop')?.parentTile !== anchorEl)
        anchorEl.removeAttribute('aria-expanded');
    });
    pop.parentTile = anchorEl;
    observer.observe(document.body, { childList: true });
  }
  const r = pointer && (pointer.clientX || pointer.clientY)
    ? { left: pointer.clientX, top: pointer.clientY, bottom: pointer.clientY }
    : anchorEl.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = (viewport?.offsetLeft || 0) + 8;
  const right = left + (viewport?.width || window.innerWidth) - 16;
  const viewportTop = viewport?.offsetTop || 0;
  const viewportBottom = viewportTop + (viewport?.height || window.innerHeight);
  let top = viewportTop + 8,
    bottom = viewportBottom - 8;
  document.querySelectorAll('.app-titlebar, .app-navigation').forEach((bar) => {
    const rect = bar.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (
      bar.classList.contains('app-titlebar') &&
      rect.top <= viewportTop + 1 &&
      rect.bottom > viewportTop
    )
      top = Math.max(top, rect.bottom + 8);
    if (
      bar.classList.contains('app-navigation') &&
      !(cardPanelEnabled() && bar.closest('.app')) &&
      rect.bottom >= viewportBottom - 1 &&
      rect.top < viewportBottom
    )
      bottom = Math.min(bottom, rect.top - 8);
  });
  if (bottom - top < 44) {
    top = viewportTop + 8;
    bottom = viewportBottom - 8;
  }
  const availableHeight = Math.max(1, bottom - top);
  Object.assign(pop.style, {
    position: 'fixed',
    top: '0px',
    left: '0px',
    right: 'auto',
    width: 'max-content',
    minWidth: Math.min(170, right - left) + 'px',
    maxWidth: Math.max(1, right - left) + 'px',
    maxHeight: 'none',
  });
  // Measure the full menu before choosing its side. The limit belongs to the
  // viewport, not to the space below an anchor that may be near the bottom.
  const height = Math.min(pop.getBoundingClientRect().height, availableHeight);
  const below = Math.max(top, r.bottom + 4),
    above = Math.min(bottom, r.top - 4);
  const y = bottom - below >= height ? below : above - top >= height ? above - height : r.top;
  pop.style.maxHeight = availableHeight + 'px';
  pop.style.top = Math.max(top, Math.min(y, bottom - height)) + 'px';
  pop.scrollTop = 0;
  pop.style.left =
    Math.max(left, Math.min(r.left, right - pop.getBoundingClientRect().width)) + 'px';
  const overlay = anchorEl.closest('.deckpick-scrim');
  const overlayLevel = overlay ? Number(getComputedStyle(overlay).zIndex) || 0 : 0;
  pop.style.zIndex = Math.max(200, overlayLevel + 1);
  if (pointer) {
    pop.querySelector('button').focus({ preventScroll: true });
    pop.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      pop.remove();
      anchorEl.focus({ preventScroll: true });
    });
  }
  items.forEach((it, i) =>
    pop.querySelector(`[data-i="${i}"]`).addEventListener('click', () => {
      pop.remove();
      it.fn();
    }),
  );
  setTimeout(
    () =>
      document.addEventListener('click', function c(e) {
        if (!pop.contains(e.target)) {
          pop.remove();
          document.removeEventListener('click', c);
        }
      }),
    0,
  );
}
