let stopDeckStacks = null;
const DECK_STACK_FOCUS = 0.82;

function cleanupDeckStacks() {
  stopDeckStacks?.();
  stopDeckStacks = null;
}

function wireDeckStacks() {
  cleanupDeckStacks();
  const stopColumns = wireDeckCategoryColumns();
  const stopStacks = wireCardStacks(document.getElementById('decklistBox'), pageScroller());
  stopDeckStacks = () => {
    stopStacks?.();
    stopColumns();
  };
}

function wireCardStacks(root, viewport) {
  if (!root || !viewport) return;
  const stacks = [...root.querySelectorAll('.vg-stack')].filter((stack) => stack.children.length);
  if (!stacks.length) return;
  const hover = matchMedia('(hover: hover) and (pointer: fine)');
  const controller = new AbortController();
  let frame = 0;
  const groups = stacks.map((stack) => ({
    stack,
    cards: [...stack.children],
    width: 0,
    active: stack.querySelector('.stack-active') || stack.firstElementChild,
  }));

  function activate(group, card) {
    if (card === group.active) return;
    group.active?.classList.remove('stack-active');
    card?.classList.add('stack-active');
    group.active = card;
  }
  function keyboardCard(group) {
    const focused = document.activeElement;
    return group.stack.contains(focused) && focused.matches(':focus-visible')
      ? focused.closest('.vg-card')
      : null;
  }
  for (const group of groups) {
    group.stack.addEventListener(
      'pointerover',
      (event) => {
        if (!hover.matches || event.pointerType === 'touch') return;
        activate(group, event.target.closest('.vg-card') || keyboardCard(group));
      },
      { signal: controller.signal },
    );
    group.stack.addEventListener(
      'pointerleave',
      () => {
        if (hover.matches) activate(group, keyboardCard(group));
      },
      { signal: controller.signal },
    );
    group.stack.addEventListener(
      'focusin',
      () => {
        if (hover.matches && keyboardCard(group)) activate(group, keyboardCard(group));
      },
      { signal: controller.signal },
    );
    group.stack.addEventListener(
      'focusout',
      () => {
        queueMicrotask(() => {
          if (!controller.signal.aborted && hover.matches)
            activate(group, group.stack.querySelector('.vg-card:hover') || keyboardCard(group));
        });
      },
      { signal: controller.signal },
    );
  }

  function update() {
    frame = 0;
    if (hover.matches) return;
    const visible = viewport.getBoundingClientRect();
    for (const group of groups) {
      const bounds = group.stack.getBoundingClientRect();
      group.stack.classList.add('stack-ready');
      if (!bounds.width || bounds.bottom < visible.top || bounds.top > visible.bottom) continue;
      // Open the card nearest a comfortable reading position. Header strips
      // before it stay compact; strips after it move below the full card.
      const offset = Math.max(0, (visible.height - group.height) * DECK_STACK_FOCUS);
      const top = bounds.top - visible.top + viewport.scrollTop;
      const start = Math.max(0, top - offset);
      const end = Math.max(start, top + (group.cards.length - 1) * group.peek - offset);
      // When the stack starts above the reading point on the first screen,
      // spread its cards over the available scroll range instead of skipping
      // the first few cards. Later stacks use the ordinary header spacing.
      const progress =
        end > start ? Math.max(0, Math.min(1, (viewport.scrollTop - start) / (end - start))) : 0;
      const index = Math.round(progress * (group.cards.length - 1));
      const card = group.cards[index];
      if (card === group.active) continue;
      // Keep a transform control under the keyboard user's focus while flipping.
      if (
        group.active?.contains(document.activeElement) &&
        document.activeElement.matches(':focus-visible')
      )
        continue;
      activate(group, card);
    }
  }
  function schedule() {
    if (!hover.matches && !frame) frame = requestAnimationFrame(update);
  }
  function measure() {
    for (const group of groups) {
      const width = group.stack.clientWidth;
      if (!width || width === group.width) continue;
      group.width = width;
      group.height = (width * 88) / 63;
      // Match Android's art reveal and give the pointer a wider target.
      group.peek = Math.max(40, Math.min(66, width * 0.22));
      group.stack.style.setProperty('--stack-card-height', group.height + 'px');
      group.stack.style.setProperty('--stack-peek', group.peek + 'px');
    }
    // Give the final stack enough runway to reach the same reading position.
    const tail = Math.max(
      0,
      ...groups.map(
        (group) =>
          Math.max(0, viewport.clientHeight - (group.height || 0)) * (1 - DECK_STACK_FOCUS) + 16,
      ),
    );
    if (hover.matches) {
      viewport.style.removeProperty('--deck-stack-tail');
      for (const group of groups) group.stack.classList.add('stack-ready');
    } else viewport.style.setProperty('--deck-stack-tail', tail + 'px');
    schedule();
  }
  function changeMode() {
    viewport.removeEventListener('scroll', schedule);
    for (const group of groups) {
      group.stack.classList.toggle('stack-hover', hover.matches);
      group.cards.at(-1).classList.toggle('stack-base', hover.matches);
      if (hover.matches) activate(group, null);
      else if (!group.active) activate(group, group.cards[0]);
    }
    if (!hover.matches) viewport.addEventListener('scroll', schedule, { passive: true });
    measure();
  }
  const observer = new ResizeObserver(measure);
  stacks.forEach((stack) => observer.observe(stack));
  observer.observe(viewport);
  hover.addEventListener('change', changeMode);
  changeMode();
  return () => {
    controller.abort();
    hover.removeEventListener('change', changeMode);
    observer.disconnect();
    viewport.removeEventListener('scroll', schedule);
    cancelAnimationFrame(frame);
    viewport.style.removeProperty('--deck-stack-tail');
  };
}
