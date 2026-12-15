// Keep the sorted collection in memory and render only nearby rows of large grids.
let collectionGridView;
let stopCollectionGrids;

function paintCollectionPrintingImage(item) {
  const index = collectionGridView?.itemIndex(item);
  if (index == null) return;
  for (const image of document.querySelectorAll(
    `.collection-page :is([data-ci="${index}"], [data-playing-ci="${index}"]) > img`,
  )) {
    image.src = item.img;
    image.classList.toggle('wb-card', item.border_color === 'white');
  }
}

function collectionGridTiles(items, tileHtml, virtualize) {
  const windowed = virtualize && items.length > 72;
  const grid = { items, tileHtml, windowed, start: 0, end: windowed ? 1 : items.length };
  collectionGridView.grids.push(grid);
  return windowed ? tileHtml(items[0]) : items.map(tileHtml).join('');
}

function wireCollectionGrids(page) {
  const view = collectionGridView;
  const viewport = page.querySelector('.tab-viewport');
  view.viewport = viewport;
  view.desktop = isDesk();
  const elements = page.querySelectorAll('.col-grid');
  view.grids.forEach((grid, index) => {
    grid.element = elements[index];
    if (grid.windowed) grid.element.dataset.colWindow = '';
  });
  if (!view.grids.some((grid) => grid.windowed)) return;

  let frame = 0;
  const onScroll = () => {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        updateCollectionGrids(view);
      });
  };
  const observer = new ResizeObserver(onScroll);
  observer.observe(viewport);
  window.addEventListener('deckhandcardsize', onScroll);
  viewport.addEventListener('scroll', onScroll, { passive: true });
  stopCollectionGrids = () => {
    observer.disconnect();
    window.removeEventListener('deckhandcardsize', onScroll);
    viewport.removeEventListener('scroll', onScroll);
    cancelAnimationFrame(frame);
    stopCollectionGrids = null;
  };
  updateCollectionGrids(view);
}

function measureCollectionGrid(grid) {
  const { element, items, tileHtml } = grid;
  // A real tile provides the breakpoint-specific width and subpixel row height.
  // Measuring the first row is enough: collection tile labels use single lines.
  if (!element.firstElementChild) {
    element.innerHTML = tileHtml(items[0]);
    grid.start = 0;
    grid.end = 1;
  }
  const tile = element.firstElementChild;
  const style = getComputedStyle(element);
  const rect = tile.getBoundingClientRect();
  const gap = parseFloat(style.columnGap) || 0;
  grid.width = element.clientWidth;
  grid.size = desktopCardSize;
  grid.columns = Math.max(
    1,
    Math.floor((element.getBoundingClientRect().width + gap + 0.05) / (rect.width + gap)),
  );
  // Preserve fractional layout heights across hundreds of rows.
  const border = getComputedStyle(tile);
  const height = parseFloat(border.height);
  const rowGap = parseFloat(style.rowGap) || 0;
  grid.step = height + rowGap;
  grid.height = Math.ceil(items.length / grid.columns) * grid.step - rowGap;
}

function updateCollectionGrids(view = collectionGridView) {
  if (!view?.viewport?.isConnected) return;
  const viewport = view.viewport;
  if (viewport.closest('[data-render-suspended]')) return;
  // Reflow can add hundreds of rows when a rail or side panel changes width.
  // Keep the end anchored if the user was there before updating spacer heights.
  const atEnd =
    viewport.scrollTop > 0 &&
    viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 2;
  // The browser may have already resized the mounted tiles by the time the
  // ResizeObserver runs. Remember the bottom from the previous layout too.
  const heldEnd = view.endScrollTop != null && viewport.scrollTop >= view.endScrollTop - 2;
  view.endScrollTop = atEnd ? viewport.scrollTop : null;
  let reflowed = false;
  const bounds = viewport.getBoundingClientRect();
  for (const grid of view.grids) {
    const { element, items, tileHtml } = grid;
    if (!grid.windowed || element.hidden || !element.clientWidth) continue;
    const resized = grid.width !== element.clientWidth || grid.size !== desktopCardSize;
    if (resized) {
      reflowed ||= grid.width != null;
      measureCollectionGrid(grid);
    }
    const { step, columns, height } = grid;
    if (!(step > 0)) continue;
    const offset = bounds.top - element.getBoundingClientRect().top;
    const rowCount = Math.ceil(items.length / columns);
    const overscan = Math.max(400, bounds.height * 0.6);
    const first = Math.min(rowCount, Math.max(0, Math.floor((offset - overscan) / step)));
    const last = Math.max(
      first,
      Math.min(rowCount, Math.ceil((offset + bounds.height + overscan) / step)),
    );
    const start = Math.min(first * columns, items.length);
    const end = Math.min(last * columns, items.length);
    if (!resized && start === grid.start && end === grid.end) continue;

    const html = (from, to) => items.slice(from, to).map(tileHtml).join('');
    if (end <= grid.start || start >= grid.end) {
      element.innerHTML = html(start, end);
    } else {
      for (let index = grid.start; index < start; index++) element.firstElementChild.remove();
      for (let index = grid.end; index > end; index--) element.lastElementChild.remove();
      if (start < grid.start) element.insertAdjacentHTML('afterbegin', html(start, grid.start));
      if (end > grid.end) element.insertAdjacentHTML('beforeend', html(grid.end, end));
    }
    grid.start = start;
    grid.end = end;
    const top = Math.min(height, first * step);
    const bottom = end === start ? height - top : Math.max(0, rowCount - last) * step;
    element.style.paddingBlock = `${top}px ${bottom}px`;
  }
  if (reflowed && (atEnd || heldEnd)) {
    viewport.scrollTop = viewport.scrollHeight;
    view.endScrollTop = viewport.scrollTop;
  }
}

function collectionGridIndices({ visible = false } = {}) {
  const view = collectionGridView;
  return view.grids.flatMap(({ items, element }) =>
    visible && element.closest('[hidden]') ? [] : items.map(view.itemIndex),
  );
}

function collectionGridLocation(index) {
  const view = collectionGridView;
  if (!view?.viewport?.isConnected) return null;
  for (const grid of view.grids) {
    const position = grid.items.findIndex((item) => view.itemIndex(item) === index);
    if (position >= 0) return { grid, position, viewport: view.viewport };
  }
  return null;
}

function revealCollectionGridCard(index) {
  const location = collectionGridLocation(index);
  if (!location) return null;
  const { grid, position, viewport } = location;
  if (grid.element.hidden) {
    document
      .querySelector(`.col-group-toggle[aria-controls="${CSS.escape(grid.element.id)}"]`)
      ?.click();
  }
  if (grid.windowed && (position < grid.start || position >= grid.end)) {
    updateCollectionGrids();
    const top = grid.element.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    const row = Math.floor(position / grid.columns);
    viewport.scrollTop += top + row * grid.step - (viewport.clientHeight - grid.step) / 2;
    updateCollectionGrids();
  }
  return grid.element.querySelector(`[data-ci="${index}"]`);
}
