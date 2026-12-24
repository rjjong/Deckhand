// ui / progressive-results

/* ---------------- PROGRESSIVE RESULTS ----------------
   Big result sets render 40 tiles at a time; scrolling near the bottom loads
   the next 40 (order preserved). Prices are fetched per revealed chunk, so a
   300-card result costs the same up front as a 40-card one. Small sets render
   in one go — no sentinel, no observer. */
function pagedGrid(box, items, tileHtml, afterChunk, opts) {
  opts = opts || {};
  // 20 per step: halves the images the phone must fetch and decode before the
  // first grid appears, without touching how many results exist — scrolling
  // streams the rest in just as before.
  const pageSize = opts.pageSize || 20;
  // A rebuild mid-scroll (e.g. refreshing badges after an add) can ask for
  // its previous depth back: the first chunk renders opts.initial tiles at
  // once, so the page keeps its height and the scroll position stays honest.
  let firstStep = Math.max(pageSize, opts.initial || 0);
  if (opts.prefixHtml) box.insertAdjacentHTML('beforeend', opts.prefixHtml);
  const grid = document.createElement('div');
  grid.className = opts.gridClass || 'sr-grid';
  box.appendChild(grid);
  let shown = 0,
    io = null,
    sentinel = null;
  const done = () => {
    if (io) {
      io.disconnect();
      io = null;
    }
    if (sentinel) {
      sentinel.remove();
      sentinel = null;
    }
  };
  const renderMore = () => {
    if (io && shown && !grid.isConnected) return done();
    if (shown >= items.length) {
      // Streaming mode: the array may still be growing in the background —
      // poll briefly instead of tearing down, so new arrivals keep flowing.
      if (opts.stream && !items._complete) {
        setTimeout(renderMore, 450);
        return;
      }
      if (opts.onEnd && sentinel) {
        // Keep mounted tiles (and their selection) when a page extends this list in order.
        io.unobserve(sentinel);
        opts.onEnd().then((extended) => {
          if (extended && grid.isConnected) renderMore();
          else done();
        });
      } else done();
      return;
    }
    const upto = Math.min(items.length, shown + firstStep);
    firstStep = pageSize;
    const chunk = items.slice(shown, upto);
    // Pin the reader: anchor on the grid's DOM-first tile (the visual FOOT
    // in wrap-reverse grids) and give back exactly the shift the new chunk
    // caused, into whichever ancestor actually scrolls. In normal grids the
    // anchor doesn't move and this is a no-op.
    const _sc = (() => {
      let n = grid.parentElement;
      while (n && n !== document.body) {
        let cs;
        try {
          cs = getComputedStyle(n);
        } catch (e) {
          break;
        }
        if (/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight) return n;
        n = n.parentElement;
      }
      return pageScroller();
    })();
    const _anchor = grid.firstElementChild;
    const _y0 = _anchor ? _anchor.getBoundingClientRect().top : null;
    grid.insertAdjacentHTML('beforeend', chunk.map((it, k) => tileHtml(it, shown + k)).join(''));
    if (_anchor && _y0 !== null) {
      const _dy = _anchor.getBoundingClientRect().top - _y0;
      if (_dy) _sc.scrollTop += _dy;
    }
    shown = upto;
    if (afterChunk) afterChunk(chunk, items.slice(0, shown));
    if (shown >= items.length && !opts.onEnd && (!opts.stream || items._complete)) done();
    else if (sentinel) {
      seatSentinel();
      // A wide grid can still fit the next page without crossing a threshold.
      io.unobserve(sentinel);
      io.observe(sentinel);
    }
  };
  const seatSentinel = () => {
    if (!sentinel) return;
    let rev = false;
    try {
      rev = getComputedStyle(grid).flexWrap === 'wrap-reverse';
    } catch (e) {}
    if (rev)
      box.insertBefore(sentinel, grid); // edge = visual top
    else box.appendChild(sentinel); // edge = visual bottom
  };
  if ((items.length > pageSize || opts.stream || opts.onEnd) && 'IntersectionObserver' in window) {
    sentinel = document.createElement('div');
    sentinel.style.cssText = 'height:1px;';
    io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) renderMore();
      },
      { rootMargin: '900px' },
    );
    renderMore();
    if (sentinel) {
      seatSentinel();
      io.observe(sentinel);
    }
  } else {
    while (shown < items.length) renderMore();
  }
}

function wireResultButtons(list, d, refreshFn, opts = {}) {
  const byName = new Map(list.map((card) => [card.name, card]));
  document.querySelectorAll('.sr-tile[data-name] > img[data-preview]:not([data-w])').forEach((img) => {
    const card = byName.get(decodeURIComponent(img.parentElement.dataset.name));
    if (!card) return;
    if (opts.onCardTap) img.parentElement.inspirationCard = card;
    img.dataset.w = '1';
    img.addEventListener('click', () => {
      if (opts.onCardTap) opts.onCardTap(card);
      else openCardInfo(card, { pool: list, refreshFn, deckId: d?.id });
    });
  });
  if (opts.onCardTap) {
    const page = document.querySelector('.inspiration-page');
    wireOverlayPick(page, page?.querySelector('#browseResults'));
  }
}

function wireSelectableTile(tile, selecting, toggle, open) {
  registerRangeTile(tile, toggle);
  const nestedButton = event => {
    const button = event.target.closest('button');
    return button && button !== tile && tile.contains(button);
  };
  let timer,
    held = false,
    start;
  const disarm = () => clearTimeout(timer);
  tile.addEventListener('pointerdown', (event) => {
    if (nestedButton(event) || (event.pointerType === 'mouse' && event.button !== 0))
      return;
    held = false;
    start = { x: event.clientX, y: event.clientY };
    timer = setTimeout(() => {
      held = true;
      toggle();
    }, 480);
  });
  tile.addEventListener('pointermove', (event) => {
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) disarm();
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((name) =>
    tile.addEventListener(name, disarm),
  );
  tile.addEventListener('contextmenu', (event) => event.preventDefault());
  tile.addEventListener('click', (event) => {
    if (nestedButton(event)) return;
    if (held) {
      held = false;
      event.preventDefault();
      return;
    }
    if (selecting()) toggle();
    else open();
  });
  tile.addEventListener('keydown', (event) => {
    if (event.target !== tile || ![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === ' ' || selecting()) toggle();
    else open();
  });
}
