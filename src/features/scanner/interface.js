// SPDX-License-Identifier: AGPL-3.0-or-later
// Camera controls and a separate, session-preserving scan history.
function scannerWireInterface(root, { signal, onVisibility }) {
  const stage = root.querySelector('.scanner-camera-stage');
  const panel = root.querySelector('#scannerHistoryPanel');
  const title = root.querySelector('#scannerCameraTitle');
  const back = root.querySelector('#scannerCameraBack');
  const originalTitle = title.textContent;
  const historyButton = root.querySelector('#scannerHistoryButton');
  const popup = root.querySelector('#scannerScanToast');
  const historyScroll = root.querySelector('.scanner-log-scroll');
  const wide = matchMedia('(min-width: 900px)');
  let historyOpen = false,
    popupTimer,
    suppressClickButton,
    suppressClickUntil = 0;
  const openHistory = () => {
    if (historyOpen || signal.aborted || root.inert) return;
    if (wide.matches) {
      (root.querySelector('#scannerSelectAll:not(:disabled)') || historyScroll).focus({
        preventScroll: true,
      });
      return;
    }
    historyOpen = true;
    root.dataset.historyOpen = 'true';
    stage.inert = true;
    panel.hidden = false;
    title.textContent = 'Scan history';
    back.setAttribute('aria-label', 'Back to camera');
    onVisibility(false);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      panel.animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }], {
        duration: 220,
        easing: 'ease-out',
      });
    pushOverlay('scanner-history', () => {
      historyOpen = false;
      root.dataset.historyOpen = 'false';
      panel.hidden = !wide.matches;
      stage.inert = false;
      title.textContent = originalTitle;
      back.setAttribute('aria-label', 'Close scanner');
      onVisibility(true);
      historyButton.focus({ preventScroll: true });
    });
    const select = root.querySelector('#scannerSelectAll');
    (select.disabled ? back : select).focus({ preventScroll: true });
  };
  function layout() {
    if (wide.matches && historyOpen) {
      const index = state.overlayStack.findIndex((entry) => entry.id === 'scanner-history');
      if (index !== -1) state.overlayStack.splice(index, 1)[0].closeFn();
    }
    root.classList.toggle('scanner-wide', wide.matches);
    panel.hidden = !wide.matches && !historyOpen;
    if (wide.matches) {
      panel.getAnimations().forEach((animation) => animation.cancel());
      stage.inert = false;
    }
  }
  wide.addEventListener('change', layout);
  layout();
  historyButton.onclick = openHistory;
  const topIs = (id) => !root.inert && !signal.aborted && state.overlayStack.at(-1)?.id === id;
  const canOpen = () => !wide.matches && !historyOpen && topIs('scanner');
  const canClose = () =>
    !wide.matches && historyOpen && topIs('scanner-history') && historyScroll.scrollTop <= 0;
  const closeHistory = () => {
    if (canClose()) closeTopOverlay();
  };
  function wireSwipe(element, direction, allowed, action, nativeTouch = false) {
    let pointerStart, touchStart;
    const begin = (point, target) =>
      allowed() &&
      !target.closest(
        '.scanner-floating-controls, .scanner-camera-health, .scanner-log-actions, .scanner-selection-count, input, select, textarea',
      )
        ? {
            x: point.clientX,
            y: point.clientY,
            at: performance.now(),
            button: target.closest('button'),
          }
        : null;
    const moved = (start, point) => {
      if (!start || !allowed()) return false;
      const dx = point.clientX - start.x,
        dy = (point.clientY - start.y) * direction;
      if (dy <= 65 || dy <= Math.abs(dx) * 1.4 || performance.now() - start.at >= 1200)
        return false;
      suppressClickUntil = performance.now() + 350;
      suppressClickButton = start.button;
      action();
      return true;
    };
    element.addEventListener(
      'pointerdown',
      (event) => {
        pointerStart = event.isPrimary ? begin(event, event.target) : null;
      },
      { signal },
    );
    element.addEventListener(
      'pointerup',
      (event) => {
        moved(pointerStart, event);
        pointerStart = null;
      },
      { signal },
    );
    element.addEventListener(
      'pointercancel',
      () => {
        pointerStart = null;
      },
      { signal },
    );
    if (nativeTouch) {
      // Native list scrolling cancels Pointer Events. Keep a passive touch
      // listener for a downward pull that begins at the very top of history.
      element.addEventListener(
        'touchstart',
        (event) => {
          touchStart = event.touches.length === 1 ? begin(event.touches[0], event.target) : null;
        },
        { passive: true, signal },
      );
      element.addEventListener(
        'touchmove',
        (event) => {
          if (event.touches.length !== 1) touchStart = null;
          else if (moved(touchStart, event.touches[0])) touchStart = pointerStart = null;
        },
        { passive: true, signal },
      );
      for (const name of ['touchend', 'touchcancel'])
        element.addEventListener(
          name,
          () => {
            touchStart = null;
          },
          { passive: true, signal },
        );
    }
  }
  wireSwipe(stage, -1, canOpen, openHistory);
  wireSwipe(panel, 1, canClose, closeHistory, true);
  root.addEventListener(
    'click',
    (event) => {
      if (
        suppressClickButton &&
        event.target.closest('button') === suppressClickButton &&
        performance.now() < suppressClickUntil
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    { capture: true, signal },
  );
  stage.addEventListener(
    'wheel',
    (event) => {
      if (canOpen() && event.deltaY > 45 && event.deltaY > Math.abs(event.deltaX)) openHistory();
    },
    { passive: true, signal },
  );
  panel.addEventListener(
    'wheel',
    (event) => {
      if (canClose() && event.deltaY < -45 && -event.deltaY > Math.abs(event.deltaX))
        closeHistory();
    },
    { passive: true, signal },
  );
  signal.addEventListener(
    'abort',
    () => {
      wide.removeEventListener('change', layout);
      clearTimeout(popupTimer);
      popup.querySelector('img').removeAttribute('src');
    },
    { once: true },
  );
  return {
    showScan(card, score) {
      if (signal.aborted) return;
      const image = popup.querySelector('img');
      const url = card.image_uris?.small || cardImageMed(card) || cardImage(card);
      if (url) {
        image.src = url;
        image.hidden = false;
      } else {
        image.removeAttribute('src');
        image.hidden = true;
      }
      popup.querySelector('strong').textContent = card.name;
      popup.querySelector('small').textContent = [
        card.set_name || card.set?.toUpperCase(),
        card.collector_number ? '#' + card.collector_number : '',
        scannerMatchScoreText(score),
      ]
        .filter(Boolean)
        .join(' · ');
      popup.hidden = false;
      clearTimeout(popupTimer);
      popupTimer = setTimeout(() => {
        popup.hidden = true;
        image.removeAttribute('src');
      }, 3000);
    },
  };
}
