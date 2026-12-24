// The card carousel and summary are shared by the overlay and the desktop panel.
function deckCardNeighbors(deck, card, loc, idx) {
  let slots = [];
  if (state.screen === 'decklist' && state.activeDeckId === deck.id) {
    const seen = new Set();
    for (const tile of document.querySelectorAll(
      '#deckCommandZone .vg-card, #decklistBox .vg-card',
    )) {
      if (tile.closest('.cat-body.collapsed')) continue;
      const key = `${tile.dataset.loc}:${tile.dataset.idx}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const location = tile.dataset.loc;
      const index = Number(tile.dataset.idx);
      const copy = deckSelectionCard(deck, location, index);
      if (copy) slots.push({ card: copy, loc: location, idx: index });
    }
  }
  const find = () => {
    const exact = slots.findIndex((slot) => slot.loc === loc && slot.idx === idx);
    return exact >= 0
      ? exact
      : slots.findIndex(
          (slot) =>
            slot.loc === loc && slot.card.name === card.name && !!slot.card.proxy === !!card.proxy,
        );
  };
  let position = find();
  if (position < 0 && !isCommandSlot(loc)) {
    slots = displayOrderIdxs(deck, loc).map((index) => ({
      card: deckSelectionCard(deck, loc, index),
      loc,
      idx: index,
    }));
    position = find();
  }
  return {
    previous: position > 0 ? slots[position - 1] : null,
    next: position >= 0 ? slots[position + 1] : null,
    previousBeyond: position > 1 ? slots[position - 2] : null,
    nextBeyond: position >= 0 ? slots[position + 2] : null,
  };
}

function compactCardTagLabel(deck, card) {
  return String(getCardTags(deck, card.name, card).length);
}

function compactCardHtml(
  card,
  {
    art,
    quantity,
    options,
    summary = '',
    addButton = '',
    rules,
    neighbors,
    collectionItem = null,
    readOnly = false,
    tagDeck = null,
    tagId = 'ciTags',
    panel = false,
    backLabel = 'Back to page',
  },
) {
  const preferred = !readOnly && !collectionItem && !card.pin ? _printPrefRec(card.name) : null;
  const foil = collectionItem?.foil ?? (!card.proxy &&
    (preferred?.f ?? card._foilPick ?? (card.foil && card.nonfoil === false)));
  const glare = foil ? foilGlareHtml(preferred?.id || card.id || card.name) : '';
  const peek = (slot, direction, label) => {
    if (!slot) return '';
    const url = slot.image ?? (cardImageLarge(slot.card) || cardImageMed(slot.card));
    const image = url ? `<img src="${escapeHtml(url)}" alt="" draggable="false">` : '';
    const position = (direction === 'previous' ? -1 : 1) * (label ? 1 : 2);
    return label && !panel
      ? `<button type="button" class="deck-card-peek ${direction}" data-card-position="${position}" data-card-step="${direction}" aria-label="${label}">${image}</button>`
      : `<div class="deck-card-peek ${direction}${label ? '' : ' deck-card-peek-beyond'}" data-card-position="${position}" aria-hidden="true">${image}</div>`;
  };
  const arrow = (direction, label) =>
    neighbors[direction]
      ? `<button type="button" class="deck-card-arrow ${direction}" data-card-step="${direction}" aria-label="${label}" title="${label}">${ICONS.chevRight}</button>`
      : '';
  const tags = compactCardTagLabel(tagDeck, card);
  const title = `<h1 id="deckCardName" class="sheet-title">${escapeHtml(card.name)}</h1>`;
  const number = card.collector_number || card.cn;
  const edition = [
    card.set_name || card.set?.toUpperCase(),
    number && '#' + number,
    foil && 'Foil',
  ]
    .filter(Boolean)
    .join(' · ');
  const subtitle = collectionItem ? [
    (collectionItem.set || card.set || '').toUpperCase(),
    (collectionItem.cn || card.collector_number) && '#' + (collectionItem.cn || card.collector_number),
    collectionItem.cond,
    collectionItem.foil && 'Foil',
  ].filter(Boolean).join(' · ') : edition;
  const heading = subtitle
    ? `<div class="collection-card-heading">${title}<div>${escapeHtml(subtitle)}</div></div>`
    : title;
  const optionsButton = `<button type="button" class="deck-card-options" id="deckCardOptions"
    aria-label="Card options" aria-expanded="false" aria-controls="deckCardMenu">${ICONS.dots}</button>`;
  const printing =
    panel && card.type_line
      ? `<div class="panel-printing">${escapeHtml(card.type_line || '')}</div>`
      : '';
  return /* HTML */ `${panel ? '' : '<div class="deck-card-shade" aria-hidden="true"></div>'}
    <div
      class="overlay-inner"
      ${panel ? '' : 'role="dialog" aria-modal="true" aria-labelledby="deckCardName"'}
      tabindex="-1"
    >
      ${
        panel
          ? `<header class="card-details-panel-heading">
        <button type="button" class="header-filter" id="cardPanelBack" aria-label="${backLabel}" title="${backLabel}">${ICONS.back}</button>
        ${heading}${optionsButton}
      </header>`
          : ''
      }
      <main class="card-detail deck-card-content">
        <div class="deck-card-overview">
          ${panel ? '' : '<div class="deck-card-backdrop-target" aria-hidden="true"></div>'}
          <div class="deck-card-stage">
            <div class="deck-card-track">
              ${peek(neighbors.previousBeyond, 'previous')}
              ${peek(neighbors.previous, 'previous', 'Previous card')}
              <div class="cd-hero" data-card-position="0">${art}${glare}</div>
              ${peek(neighbors.next, 'next', 'Next card')} ${peek(neighbors.nextBeyond, 'next')}
            </div>
            ${panel ? arrow('previous', 'Previous card') + arrow('next', 'Next card') : ''}
          </div>
          <section class="deck-card-summary" aria-label="Card overview">
            <div class="deck-card-heading">
              ${panel ? printing : optionsButton + heading}${addButton} ${quantity}
            </div>
            ${summary}
            <div class="deck-card-meta">
              <div class="deck-card-prices">${cardDetailsPriceHtml()}${cardDetailsSaltHtml()}</div>
              <button
                id="${tagId}"
                class="deck-card-tags"
                type="button"
                aria-label="Edit tags"
                title="Edit tags (${tags})"
              >
                ${ICONS.tag}<span>${escapeHtml(tags)}</span>
              </button>
            </div>
          </section>
        </div>
        <section class="deck-card-rules" aria-label="Card rules">${rules}</section>
      </main>
      ${panel ? '' : overlayNavHtml()}
      <div class="deck-card-menu" id="deckCardMenu" role="group" aria-label="Card actions" hidden>
        ${options}
      </div>
    </div>`;
}

function wireCompactCardMenu(inner, main, panel, menu) {
  const options = inner.querySelector(`[aria-controls="${menu.id}"]`);
  const close = (restoreFocus = false) => {
    if (menu.hidden) return;
    menu.hidden = true;
    options.setAttribute('aria-expanded', 'false');
    if (restoreFocus) options.focus({ preventScroll: true });
  };
  const position = () => {
    if (menu.hidden) return;
    const anchor = options.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    const body = main.getBoundingClientRect();
    const bounds = panel ? inner.getBoundingClientRect() : { top: 0, left: 0, right: innerWidth };
    const top = body.top + 8;
    const bottom = body.bottom - 8;
    const below = anchor.bottom + 6;
    const above = anchor.top - 6 - height;
    const menuTop = Math.max(
      top,
      Math.min(bottom - height, below + height <= bottom ? below : above),
    );
    const left = Math.max(bounds.left + 8, Math.min(bounds.right - width - 8, anchor.left));
    menu.style.top = `${menuTop - bounds.top}px`;
    menu.style.left = `${left - bounds.left}px`;
  };
  options.onclick = () => {
    if (!menu.hidden) return close();
    menu.hidden = false;
    position();
    options.setAttribute('aria-expanded', 'true');
    menu.querySelector('button:enabled')?.focus({ preventScroll: true });
  };
  inner.addEventListener('click', (event) => {
    if (options.contains(event.target)) return;
    if (!menu.contains(event.target)) close();
    else if (event.target.closest('button')) close(menu.contains(document.activeElement));
  });
  main.addEventListener('scroll', position, { passive: true });
  return () => {
    if (menu.hidden) return false;
    close(true);
    return true;
  };
}

function compactCardCarousel(track, reduced) {
  const cards = [...track.querySelectorAll('[data-card-position]')];
  const measure = () => {
    const style = getComputedStyle(track);
    const gap = parseFloat(style.getPropertyValue('--deck-card-gap'));
    const ratio = Number(style.getPropertyValue('--deck-card-step-ratio'));
    return {
      step: track.getBoundingClientRect().width * ratio + gap,
      sideScale: Number(style.getPropertyValue('--deck-card-side-scale')),
      sideOpacity: Number(style.getPropertyValue('--deck-card-side-opacity')),
    };
  };
  const position = (offset) => ({ transform: `translateX(${offset}px)` });
  const appearance = (card, offset, { step, sideScale, sideOpacity }) => {
    // Each card reaches full size at the center of the stage.
    const distance = Math.abs(Number(card.dataset.cardPosition) + offset / step);
    const focus = Math.max(0, 1 - distance);
    return {
      scale: sideScale + (1 - sideScale) * focus,
      opacity: sideOpacity + (1 - sideOpacity) * focus,
    };
  };
  const paint = (offset, metrics) => {
    Object.assign(track.style, position(offset));
    for (const card of cards) Object.assign(card.style, appearance(card, offset, metrics));
  };
  const reset = () => {
    track.style.transform = '';
    for (const card of cards) card.style.scale = card.style.opacity = '';
  };
  const animate = async (from, to, metrics) => {
    if (reduced) return;
    const timing = {
      duration: to ? 240 : 160,
      easing: 'cubic-bezier(.22,.73,.28,1)',
      fill: 'forwards',
    };
    const animations = [track.animate([position(from), position(to)], timing)];
    for (const card of cards)
      animations.push(
        card.animate([appearance(card, from, metrics), appearance(card, to, metrics)], timing),
      );
    await Promise.allSettled(animations.map((animation) => animation.finished));
    paint(to, metrics);
    for (const animation of animations) animation.cancel();
  };
  return { measure, paint, reset, animate };
}

function settleCompactCardHandoff(el, main, track, summary, reduced) {
  const handoff = el._compactCardHandoff;
  if (!handoff) return;
  delete el._compactCardHandoff;
  main.scrollTop = handoff.scrollTop;
  if (reduced) return;

  // The new summary can wrap or omit controls. Start with the geometry of
  // the incoming image, then ease into the space the new summary leaves.
  const from = handoff.card;
  const to = track.getBoundingClientRect();
  if (!from.width || !to.width || from.bottom <= main.getBoundingClientRect().top) return;
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const scale = from.width / to.width;
  const summaryOffset = handoff.summaryTop - summary.getBoundingClientRect().top;
  const timing = { duration: 190, easing: 'cubic-bezier(.22,.73,.28,1)' };
  const animations = [];
  if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(from.width - to.width)) > 0.5)
    animations.push(
      track.animate(
        [{ transform: `translate(${dx}px, ${dy}px) scale(${scale})` }, { transform: 'none' }],
        timing,
      ),
    );
  if (Math.abs(summaryOffset) > 0.5)
    animations.push(
      summary.animate(
        [{ transform: `translateY(${summaryOffset}px)` }, { transform: 'none' }],
        timing,
      ),
    );
  if (animations.length)
    return Promise.allSettled(animations.map((animation) => animation.finished));
}

function wireCompactCard(el, neighbors, onCard, { opening }) {
  const inner = el.querySelector('.overlay-inner');
  const main = inner.querySelector('main');
  const track = main.querySelector('.deck-card-track');
  const stage = track.parentElement;
  const summary = main.querySelector('.deck-card-summary');
  summary.querySelector('.card-collection-link')?.after(summary.querySelector('.deck-card-tags'));
  const shade = el.querySelector('.deck-card-shade');
  const panel = el.classList.contains('card-details-panel');
  const menus = Array.from(inner.querySelectorAll('.deck-card-menu'), (menu) =>
    wireCompactCardMenu(inner, main, panel, menu),
  );
  const closeMenu = () => menus.some((close) => close());
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let settling = settleCompactCardHandoff(el, main, track, summary, reduced);
  settling?.then(() => {
    settling = null;
  });
  const carousel = compactCardCarousel(track, reduced);
  let gesture = null;
  let moving = false;
  let verticalAnimation;
  let shadeAnimation;
  const translateY = (offset) => `translateY(${offset}px)`;
  const slideVertically = async (from, to) => {
    verticalAnimation?.cancel();
    main.style.transform = '';
    if (reduced) return;
    const animation = main.animate(
      [{ transform: translateY(from) }, { transform: translateY(to) }],
      { duration: 200, easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'forwards' },
    );
    verticalAnimation = animation;
    await animation.finished.catch(() => {});
    animation.cancel();
  };
  if (opening && !panel && !reduced) {
    main.inert = true;
    slideVertically(main.clientHeight, 0).then(() => {
      if (!moving) main.inert = false;
    });
    shadeAnimation = shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
  }
  const active = () =>
    main.isConnected && ['cardInfo', 'cardSheet'].includes(state.overlayStack.at(-1)?.id);
  const dismiss = async (offset = 0) => {
    if (moving || !active()) return;
    moving = true;
    closeMenu();
    document.getElementById('tileMenuPop')?.remove();
    if (!reduced) {
      const opacity = getComputedStyle(shade).opacity;
      const transform = getComputedStyle(main).transform;
      if (transform !== 'none') offset = new DOMMatrixReadOnly(transform).m42;
      shadeAnimation?.cancel();
      shade.animate([{ opacity }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    }
    await slideVertically(offset, main.clientHeight);
    if (active()) {
      main.style.visibility = 'hidden';
      el.dataset.dismissed = '';
      closeTopOverlay();
    }
  };
  const navigate = async (direction, offset = 0, metrics) => {
    if (moving || !active()) return;
    moving = true;
    closeMenu();
    const slot = neighbors[direction];
    let handoff;
    try {
      if (settling) await settling;
      if (!active()) return;
      metrics ||= carousel.measure();
      const destination = slot ? (direction === 'next' ? -metrics.step : metrics.step) : 0;
      await carousel.animate(offset, destination, metrics);
      if (slot && active()) {
        const incoming = track.querySelector(
          `[data-card-position="${direction === 'next' ? 1 : -1}"]`,
        );
        handoff = {
          card: incoming.getBoundingClientRect(),
          summaryTop: summary.getBoundingClientRect().top,
          scrollTop: main.scrollTop,
        };
        el._compactCardHandoff = handoff;
        await onCard(slot);
      }
    } finally {
      if (handoff && el._compactCardHandoff === handoff) delete el._compactCardHandoff;
      if (track.isConnected) carousel.reset();
      moving = false;
    }
  };
  stage.querySelectorAll('[data-card-step]').forEach((button) => {
    button.onclick = () => navigate(button.dataset.cardStep);
  });
  const escape = () => {
    const share = document.getElementById('tileMenuPop');
    if (share) {
      share.remove();
      return;
    }
    if (closeMenu()) return;
    if (panel) closeTopOverlay();
    else dismiss();
  };
  if (panel) {
    inner.querySelector('#cardPanelBack').onclick = closeTopOverlay;
    inner.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      escape();
    });
  } else {
    inner.querySelector('.deck-card-backdrop-target').onclick = () => dismiss();
    stage.addEventListener('click', (event) => {
      if (event.target === stage && event.clientY < track.getBoundingClientRect().top) dismiss();
    });
    wireAppDialogKeys(inner, escape);
  }

  // At the top, let the browser scroll farther into the sheet. A pull in
  // the other direction belongs to the overlay and follows the finger.
  const syncScrollEdge = () => main.classList.toggle('deck-card-at-top', main.scrollTop <= 1);
  if (!panel) {
    syncScrollEdge();
    main.addEventListener('scroll', syncScrollEdge, { passive: true });
  }

  const dragHorizontal = (drag, dx) => {
    const neighbor = dx < 0 ? neighbors.next : neighbors.previous;
    const { step } = drag.metrics;
    drag.offset = neighbor ? Math.max(-step, Math.min(step, dx)) : dx * 0.16;
    if (!reduced) carousel.paint(drag.offset, drag.metrics);
  };
  const finishHorizontal = ({ offset, metrics }, commit) => {
    const direction = commit && Math.abs(offset) >= 42 ? (offset < 0 ? 'next' : 'previous') : null;
    navigate(direction, offset, metrics);
  };

  main.addEventListener(
    'touchstart',
    (event) => {
      if (moving || settling) return;
      if (event.touches.length !== 1) {
        gesture = null;
        carousel.reset();
        main.style.transform = '';
        return;
      }
      if (
        event.target.closest('button, input, label') &&
        !event.target.closest('.deck-card-stage')
      )
        return;
      const touch = event.touches[0];
      gesture = {
        x: touch.clientX,
        y: touch.clientY,
        offset: 0,
        atTop: !panel && main.scrollTop <= 1,
      };
    },
    { passive: true },
  );
  main.addEventListener(
    'touchmove',
    (event) => {
      if (!gesture || event.touches.length !== 1) return;
      const dx = event.touches[0].clientX - gesture.x;
      const dy = event.touches[0].clientY - gesture.y;
      if (!gesture.axis && Math.max(Math.abs(dx), Math.abs(dy)) >= 8) {
        if (Math.abs(dx) > Math.abs(dy) * 1.2) {
          gesture.axis = 'X';
          gesture.metrics = carousel.measure();
        } else if (Math.abs(dy) > Math.abs(dx))
          gesture.axis = gesture.atTop && dy > 0 ? 'Y' : 'scroll';
      }
      if (!gesture.axis || gesture.axis === 'scroll') return;
      if (event.cancelable) event.preventDefault();
      if (gesture.axis === 'X') dragHorizontal(gesture, dx);
      else {
        gesture.offset = Math.max(0, dy);
        if (!reduced) main.style.transform = translateY(gesture.offset);
      }
    },
    { passive: false },
  );
  const release = (commit) => {
    const drag = gesture;
    gesture = null;
    if (!drag?.offset) return;
    if (drag.axis === 'X') finishHorizontal(drag, commit);
    else if (commit && drag.offset >= 64) dismiss(drag.offset);
    else slideVertically(drag.offset, 0);
  };
  main.addEventListener('touchend', () => release(true), { passive: true });
  main.addEventListener('touchcancel', () => release(false), { passive: true });
  if (panel)
    wireDesktopCardGestures(el, main, stage, {
      ready: () => active() && !moving && !settling,
      measure: carousel.measure,
      dragHorizontal,
      finishHorizontal,
      navigate,
    });
}

function wireDesktopCardGestures(
  el,
  main,
  stage,
  { ready, measure, dragHorizontal, finishHorizontal, navigate },
) {
  let drag = null;
  let suppressClick = false;
  stage.addEventListener('pointerdown', (event) => {
    suppressClick = false;
    if (
      event.pointerType !== 'mouse' ||
      event.button !== 0 ||
      !ready() ||
      !event.target.closest('.cd-hero') ||
      event.target.closest('button')
    )
      return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, offset: 0 };
  });
  stage.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.metrics) {
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return;
      drag.metrics = measure();
      stage.setPointerCapture(event.pointerId);
      stage.classList.add('is-dragging');
    }
    event.preventDefault();
    dragHorizontal(drag, dx);
  });
  const release = (event) => {
    if (drag?.id !== event.pointerId) return;
    const completed = drag;
    drag = null;
    if (!completed.metrics) return;
    stage.classList.remove('is-dragging');
    suppressClick = event.type === 'pointerup';
    finishHorizontal(completed, suppressClick);
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('lostpointercapture', release);
  stage.addEventListener('pointerleave', () => {
    if (!drag?.metrics) drag = null;
  });
  stage.addEventListener(
    'click',
    (event) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );

  let delta = 0;
  main.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey || !event.deltaX || Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.5)
        return;
      event.preventDefault();
      const now = performance.now();
      if (now - (el._cardWheelAt ?? -Infinity) > 250) {
        delta = 0;
        el._cardWheelLocked = false;
      }
      el._cardWheelAt = now;
      if (el._cardWheelLocked || !ready()) return;
      delta +=
        event.deltaX * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? main.clientWidth : 1);
      if (Math.abs(delta) < 70) return;
      el._cardWheelLocked = true;
      navigate(delta > 0 ? 'next' : 'previous');
      delta = 0;
    },
    { passive: false },
  );
}

document.addEventListener('keydown', (event) => {
  const direction = { ArrowRight: 'next', ArrowLeft: 'previous' }[event.key];
  if (
    !direction ||
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.target.closest?.('input, textarea, select, [contenteditable], .deck-card-menu')
  )
    return;
  if (
    !['cardInfo', 'cardSheet'].includes(state.overlayStack.at(-1)?.id) ||
    document.getElementById('tileMenuPop') ||
    document.getElementById('fabMenu')
  )
    return;
  const step = activeDialog('cardSheetOverlay')?.querySelector(`[data-card-step="${direction}"]`);
  if (!step) return;
  event.preventDefault();
  step.click();
});

function closeCardDetailsSurface() {
  const el = document.getElementById('cardSheetOverlay');
  if (activeFabMenu && el?.contains(activeFabMenu.anchor)) closeFabMenu({ immediate: true });
  if (el?.hasAttribute('data-dismissed')) el.remove();
  else fadeDialog(el);
}

window.addEventListener('oracle-tags-ready', () => {
  document.querySelectorAll('.deck-card-tags').forEach(button => button._refreshTags?.());
});

function wireCompactCardTags(button, deck, card) {
  const update = () => {
    if (!button.isConnected) return;
    const label = compactCardTagLabel(deck, card);
    button.querySelector('span').textContent = label;
    button.title = `Edit tags (${label})`;
  };
  button._refreshTags = update;
  if (!_bulkIdx) bulkIndexReady().then(update).catch(() => {});
  button.addEventListener('click', () => {
    openCardTagPopup(deck, card, button, update);
  });
}

function focusCompactCard(el, focusedId) {
  const previous = focusedId && el.querySelector(`#${CSS.escape(focusedId)}`);
  const focus =
    previous && !previous.disabled && previous.getClientRects().length
      ? previous
      : el.querySelector('.overlay-inner');
  focus.focus({ preventScroll: true });
}
