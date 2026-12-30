// Move content at the edge while native scrolling keeps its own geometry.
function installScrollBoundaryFeedback() {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const editing = 'textarea, select, input[type="range"], [contenteditable="true"]';
  const edgeItem =
    'button, a, h1, h2, h3, h4, h5, h6, .cat-group, .cat-head, .vg-card, .sr-tile, .sc-tile, .library-tile';
  let touch;
  let stretch;
  let pending;
  let wheelIdle;
  let frame = 0;

  function remaining(viewport, direction) {
    const limit = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    return direction < 0
      ? Math.max(0, viewport.scrollTop)
      : Math.max(0, limit - viewport.scrollTop);
  }

  function scrollOwner(target, direction) {
    if (target?.closest('html.desk .deck-workspace, html.desk #sharedDeck')) return null;
    if (target?.closest(editing + ', .app-navigation, .app-titlebar')) return null;
    let candidate = null;
    for (let el = target; el && el !== document.body; el = el.parentElement) {
      if (!el.clientHeight) continue;
      const style = getComputedStyle(el);
      if (!/auto|scroll|overlay/.test(style.overflowY)) continue;
      const containsScroll = /contain|none/.test(style.overscrollBehaviorY);
      if (el.scrollHeight > el.clientHeight + 1) {
        candidate ||= el;
        if (remaining(el, direction) > 1 || containsScroll) return el;
      } else if (el.matches('.tab-viewport')) {
        candidate ||= el;
      }
    }
    return candidate;
  }

  function edgeLayers(viewport, direction) {
    const { top, bottom, height } = viewport.getBoundingClientRect();
    if (!height) return [];
    const compression = Math.min(20 / height, 0.04);
    const anchor = direction < 0 ? bottom : top;
    const stickyTop = top + viewport.clientTop + (parseFloat(getComputedStyle(viewport).paddingTop) || 0);
    const layers = [];

    function visit(parent) {
      const children = parent.children;
      for (let i = 0; i < children.length; i++) {
        const child = children[direction < 0 ? i : children.length - 1 - i];
        const rect = child.getBoundingClientRect();
        // A display:contents row has no box, but its children participate in
        // the surrounding grid. Only skip the subtree if it really is hidden.
        if (!rect.height) {
          if (child.childElementCount && getComputedStyle(child).display === 'contents')
            visit(child);
          continue;
        }
        if (rect.bottom <= top || rect.top >= bottom) continue;
        const style = getComputedStyle(child);
        if (style.position === 'fixed') continue;
        // Category headings travel with their first row until actually pinned.
        if (style.position === 'sticky' &&
            (!child.matches('.section-label, .pg-toggle, .deck-inspiration-category > summary') ||
             rect.top <= stickyTop + (parseFloat(style.top) || 0) + 1)) continue;
        if (
          child.children.length &&
          !child.matches(edgeItem) &&
          (rect.top < top || rect.bottom > bottom || rect.height > height * 0.8)
        ) {
          // Large wrappers (such as the virtual collection grid) stay in place.
          // Keep framed deck categories and individual tiles intact even when partly clipped.
          visit(child);
          continue;
        }
        // Use one vertical mapping for all visible layers. Moving each tile
        // by a different distance without scaling it closes the gaps.
        const originY = rect.top + (parseFloat(style.transformOrigin.split(' ')[1]) || 0);
        const offset = (anchor - originY) * compression;
        layers.push({ child, offset });
      }
    }

    // Finish measuring before applying transforms. Otherwise each animation
    // invalidates layout while we are still reading the rest of the grid.
    visit(viewport);
    return layers.map(({ child, offset }) => {
      const animation = child.animate(
        [
          { translate: '0 0px', scale: '1 1' },
          { translate: `0 ${offset}px`, scale: `1 ${1 - compression}` },
        ],
        { duration: 100, fill: 'both', composite: 'add', id: 'scroll-edge-stretch' },
      );
      animation.pause();
      animation.currentTime = 0;
      return animation;
    });
  }

  // Docking a panel can change the grid and its anchor without a window resize.
  const layoutObserver = new ResizeObserver(() => {
    if (!stretch) return;
    const { viewport, width, height } = stretch;
    if (viewport.clientWidth !== width || viewport.clientHeight !== height) clearStretch();
  });

  function clearStretch() {
    layoutObserver.disconnect();
    // A replacement stretch must schedule its first frame with its own clock.
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    stretch?.layers.forEach((animation) => animation.cancel());
    stretch = null;
  }

  function paint(now) {
    frame = 0;
    if (!stretch) return;
    if (reducedMotion.matches || !stretch.viewport.isConnected) {
      clearStretch();
      return;
    }
    const { viewport, direction, target, progress, lastAt } = stretch;
    // A virtual list can replace the edge rows in the frame after native
    // scrolling hits the limit. Carry the same stretch over to the new rows.
    if (target && stretch.layers.some((animation) => !animation.effect.target.isConnected)) {
      stretch.layers.forEach((animation) => animation.cancel());
      stretch.layers = edgeLayers(viewport, direction);
    }
    const elapsed = Math.max(1, Math.min(32, now - lastAt));
    const next = progress + (target - progress) * (1 - Math.exp(-elapsed / (target ? 30 : 54)));
    stretch.lastAt = now;
    stretch.progress = Math.abs(next - target) < 0.007 ? target : next;
    if (!stretch.progress && !target) {
      clearStretch();
      return;
    }
    for (const animation of stretch.layers) animation.currentTime = stretch.progress * 100;
    if (stretch.progress !== target) frame = requestAnimationFrame(paint);
  }

  function settleStretch() {
    if (!stretch?.target) return;
    stretch.target = 0;
    if (!frame) {
      stretch.lastAt = performance.now();
      frame = requestAnimationFrame(paint);
    }
  }

  function releaseStretch(source) {
    if (pending?.source === source) pending = null;
    if (stretch?.source === source) settleStretch();
  }

  function pull(viewport, direction, distance, source) {
    if (
      reducedMotion.matches ||
      !viewport.isConnected ||
      !Number.isFinite(distance) ||
      distance <= 0
    )
      return;
    if (stretch?.viewport !== viewport || stretch.direction !== direction) {
      clearStretch();
      const layers = edgeLayers(viewport, direction);
      if (!layers.length) return;
      stretch = {
        viewport,
        direction,
        layers,
        progress: 0,
        target: 0,
        width: viewport.clientWidth,
        height: viewport.clientHeight,
      };
      layoutObserver.observe(viewport);
    }
    stretch.source = source;
    const current = Math.max(stretch.target, stretch.progress);
    stretch.target = current + (1 - current) * (1 - Math.exp(-distance / 36));
    if (!frame) {
      stretch.lastAt = performance.now();
      frame = requestAnimationFrame(paint);
    }
  }

  function intent(target, direction, distance, source) {
    if (reducedMotion.matches) return;
    const viewport = scrollOwner(target, direction);
    pending = null;
    const left = viewport ? remaining(viewport, direction) : Infinity;
    if (stretch && (stretch.viewport !== viewport || stretch.direction !== direction || left > 2))
      settleStretch();
    if (left <= 2) pull(viewport, direction, distance, source);
    else if (distance > left) pending = { viewport, direction, distance: distance - left, source };
  }

  document.addEventListener(
    'wheel',
    (event) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        Math.abs(event.deltaY) <= Math.abs(event.deltaX)
      )
        return;
      const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
      intent(event.target, Math.sign(event.deltaY), Math.abs(event.deltaY) * multiplier, 'wheel');
      clearTimeout(wheelIdle);
      wheelIdle = setTimeout(() => releaseStretch('wheel'), 210);
    },
    { passive: true },
  );

  function moveTouch(event) {
    if (!touch || event.defaultPrevented || event.touches.length !== 1) return;
    const point = event.touches[0];
    const dx = point.clientX - touch.x;
    const dy = point.clientY - touch.y;
    if (!touch.axis && Math.max(Math.abs(dx), Math.abs(dy)) >= 6)
      touch.axis = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
    if (touch.axis !== 'y') return;
    const delta = touch.lastY - point.clientY;
    touch.lastY = point.clientY;
    if (delta)
      intent(
        touch.path.find((el) => el.isConnected),
        Math.sign(delta),
        Math.abs(delta),
        'touch',
      );
  }

  function endTouch() {
    touch?.controller.abort();
    touch = null;
    releaseStretch('touch');
  }

  document.addEventListener(
    'touchstart',
    (event) => {
      endTouch();
      const point = event.touches.length === 1 && event.touches[0];
      if (!point || event.defaultPrevented) return;
      const path = event.composedPath().filter((el) => el instanceof Element);
      if (!path.length) return;
      const controller = new AbortController();
      touch = { path, x: point.clientX, y: point.clientY, lastY: point.clientY, controller };
      // Native touch events keep their original target even if a virtual row
      // is removed while the finger is down.
      for (const [type, handler] of [
        ['touchmove', moveTouch],
        ['touchend', endTouch],
        ['touchcancel', endTouch],
      ]) {
        path[0].addEventListener(
          type,
          (e) => {
            if (!path[0].isConnected) handler(e);
          },
          { passive: true, signal: controller.signal },
        );
      }
    },
    { passive: true },
  );
  document.addEventListener('touchmove', moveTouch, { passive: true });
  document.addEventListener('touchend', endTouch, { passive: true });
  document.addEventListener('touchcancel', endTouch, { passive: true });

  const keyDirection = { ArrowDown: 1, PageDown: 1, End: 1, ArrowUp: -1, PageUp: -1, Home: -1 };
  document.addEventListener('keydown', (event) => {
    const direction = keyDirection[event.key];
    if (
      !direction ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.target.closest?.('input, ' + editing)
    )
      return;
    const target =
      event.target === document.body
        ? document.elementFromPoint(innerWidth / 2, innerHeight / 2)
        : event.target;
    intent(target, direction, 32, 'keyboard');
  });
  document.addEventListener('keyup', (event) => {
    if (keyDirection[event.key]) releaseStretch('keyboard');
  });
  const reset = () => {
    endTouch();
    pending = null;
    clearStretch();
  };
  window.addEventListener('blur', reset);
  reducedMotion.addEventListener('change', reset);

  document.addEventListener(
    'scroll',
    (event) => {
      if (stretch?.viewport === event.target && remaining(event.target, stretch.direction) > 2)
        settleStretch();
      if (pending?.viewport === event.target && remaining(event.target, pending.direction) <= 2) {
        const { viewport, direction, distance, source } = pending;
        pending = null;
        pull(viewport, direction, distance, source);
      }
    },
    { capture: true, passive: true },
  );
}

installScrollBoundaryFeedback();
