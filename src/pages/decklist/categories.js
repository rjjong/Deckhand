// Capture the sticky edge before the group shrinks. Measure the next *section*
// afterwards: its heading may already be pinned with several rows above it.
function pinnedCategoryJump(heading) {
  const viewport = heading.closest('.tab-viewport, .pg-body');
  if (!viewport || !viewport.scrollTop) return;
  const style = getComputedStyle(heading);
  if (style.position !== 'sticky') return;
  const edge = viewport.getBoundingClientRect().top + viewport.clientTop +
    parseFloat(getComputedStyle(viewport).paddingTop) + parseFloat(style.top);
  if (heading.getBoundingClientRect().top > edge + 1) return;

  const group = heading.parentElement;
  // Packed lists and stacks advance down their own column. At the end,
  // keep the collapsed heading visible instead of jumping into Stats.
  const next = group.nextElementSibling;
  const target = next?.matches('.cat-group, .deck-format-group, .collection-card-group, .deck-inspiration-category, .pg-category')
    ? next : group;
  return () => {
    const top = target.getBoundingClientRect().top + target.clientTop +
      parseFloat(getComputedStyle(target).paddingTop);
    viewport.scrollTop += top - edge;
  };
}

// Shared decks and Inspiration use native details instead of toggle buttons.
function wireCategorySummary(section) {
  const heading = section.querySelector(':scope > summary');
  heading.addEventListener('click', (event) => {
    if (!section.open || event.defaultPrevented) return;
    const jump = pinnedCategoryJump(heading);
    if (!jump) return;
    event.preventDefault();
    section.open = false;
    jump();
  });
}

// Pack desktop stacks and lists into columns, placing short categories together.
// Column membership changes only on resize, never during card hover.
function wireDeckCategoryColumns(root = document.getElementById('decklistBox')) {
  const list = !!root?.querySelector('.vg-text');
  if (!isDesk() || (!list && !root?.querySelector('.vg-stack'))) return () => {};
  const groups = [...root.children].filter((node) => node.matches('.cat-group'));
  if (groups.length < 2) return () => {};
  let columns = [],
    lastSize = 0,
    lastWidth = 0,
    lastCount = 0;
  function layout() {
    const width = root.clientWidth;
    const size = cardPanelEnabled() ? desktopCardSize : 100;
    if (!width || (width === lastWidth && size === lastSize)) return;
    lastSize = size;
    lastWidth = width;
    const columnWidth = list ? 290 : (240 * size) / 100;
    const count = Math.min(
      list ? groups.length : 6,
      groups.length,
      Math.max(1, Math.floor((width + 18) / (columnWidth + 18))),
    );
    if (count === lastCount) return;
    lastCount = count;
    const weighted = groups
      .map((group, index) => ({
        group,
        index,
        // The full bottom card and heading occupy about eight visible strips.
        weight:
          group.matches('details:not([open])') || group.querySelector('.cat-body.collapsed')
            ? 2
            : (list ? 2 : 8) + group.querySelectorAll('.vg-card').length,
      }))
      .sort((a, b) => b.weight - a.weight || a.index - b.index);
    const next = Array.from({ length: count }, () => {
      const column = document.createElement('div');
      column.className = 'deck-stack-column';
      return { column, weight: 0, items: [] };
    });
    for (const item of weighted) {
      const target = next.reduce((best, candidate) =>
        candidate.weight < best.weight ? candidate : best,
      );
      target.items.push(item);
      target.weight += item.weight;
    }
    // Retain the familiar category order within and across packed columns.
    next.forEach((target) => target.items.sort((a, b) => a.index - b.index));
    next.sort((a, b) => a.items[0].index - b.items[0].index);
    next.forEach((target) => target.column.append(...target.items.map((item) => item.group)));
    columns.forEach((column) => column.remove());
    columns = next.map((item) => item.column);
    root.classList.add('deck-stack-columns');
    root.style.setProperty('--deck-category-columns', String(count));
    root.append(...columns);
  }
  layout();
  const observer = new ResizeObserver(layout);
  observer.observe(root);
  window.addEventListener('deckhandcardsize', layout);
  return () => {
    observer.disconnect();
    window.removeEventListener('deckhandcardsize', layout);
    for (const column of columns) {
      if (root.contains(column)) column.replaceWith(...column.children);
    }
    root.classList.remove('deck-stack-columns');
    root.style.removeProperty('--deck-category-columns');
  };
}
