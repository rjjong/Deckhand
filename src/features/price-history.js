// History pages show their shell before reading data or inspecting inventory.
function priceHistoryYield(afterPaint = false) {
  return new Promise((resolve) =>
    requestAnimationFrame(() => {
      if (afterPaint) requestAnimationFrame(() => setTimeout(resolve, 0));
      else setTimeout(resolve, 0);
    }),
  );
}

async function priceHistoryEach(items, visit, active) {
  let deadline = performance.now() + 8;
  for (let i = 0; i < items.length; i++) {
    if (!active()) return;
    visit(items[i]);
    if (i % 100 === 99 && performance.now() >= deadline) {
      await priceHistoryYield();
      deadline = performance.now() + 8;
    }
  }
}

function priceHistoryLoadingHtml() {
  return '<div id="phLoading" class="ph-loading" role="status"><div class="spinner" aria-hidden="true"></div><span>Loading history…</span></div>';
}

function openPriceHistory(card, key, options = {}) {
  const title = typeof card === 'string' ? card : card?.name || '';
  const printingKey = typeof card === 'object' && !key ? cardPriceHistoryKey(card) : null;
  if (printingKey) options = { ...options, priceCard: card };
  const subtitle = printingKey
    ? `${String(card.set || '').toUpperCase()}${card.collector_number != null ? ' #' + card.collector_number : ''} · ${printingKey.endsWith(':foil') ? 'Foil' : 'Nonfoil'} · Cardmarket trend per copy · 30 days`
    : '';
  card = { name: title, _k: key || printingKey || title };
  document.getElementById('phOverlay')?.historyClose();
  reusableDialog('phOverlay');
  const background = document.getElementById('root');
  const previousSuspension = background?.getAttribute('data-render-suspended');
  background?.setAttribute('data-render-suspended', 'price-history');
  const el = document.createElement('div');
  el.className = 'overlay dialog-fade';
  el.id = 'phOverlay';
  const collectionValue = card._k.startsWith('__col:') || card._k.startsWith('__col_filtered:');
  if (collectionValue) el.classList.add('collection-value-page');
  el.innerHTML = `<div class="overlay-inner">
    ${overlayCapHtml(title, `<button type="button" class="header-filter" id="phBack" aria-label="${collectionValue ? 'Back to collection' : 'Back to card details'}">${ICONS.back}</button>`, subtitle)}
    <main style="flex:1;overflow-y:auto;padding:16px 14px;" aria-busy="true">${priceHistoryLoadingHtml()}</main>
    ${overlayNavHtml()}
  </div>`;
  // The shared grid and font already fit this short page title. Avoid the
  // iterative text measurer forcing layout of the collection before paint.
  if (card.name === 'Collection Value') el.querySelector('.app-titlebar').dataset.titleFit = 'css';
  document.body.appendChild(el);
  wireOverlayNav(el);
  el.querySelector('#phBack')?.addEventListener('click', closeTopOverlay);
  syncDesktopToolPanels();
  el.historyClose = () => {
    fadeDialog(el);
    if (background?.getAttribute('data-render-suspended') === 'price-history') {
      if (previousSuspension == null) background.removeAttribute('data-render-suspended');
      else background.setAttribute('data-render-suspended', previousSuspension);
      requestAnimationFrame(() => {
        if (background.isConnected && !background.hasAttribute('data-render-suspended'))
          fitBrandTitle();
      });
    }
    syncCardPanelLayout();
  };
  pushOverlay('pricehist', el.historyClose);
  let generation = 0;
  const load = () => {
    const current = ++generation;
    const active = () => el.isConnected && !el.inert && generation === current;
    const main = el.querySelector('main');
    main.setAttribute('aria-busy', 'true');
    if (!main.querySelector('#phLoading')) {
      const region = main.querySelector('#phChart') || main;
      region.style.position = 'relative';
      region.insertAdjacentHTML(
        'beforeend',
        priceHistoryLoadingHtml().replace('class="ph-loading"', 'class="ph-loading ph-refresh"'),
      );
    }
    el.historyReady = renderPriceHistory(el, card, options, active).catch(() => {
      if (!active()) return;
      main.innerHTML =
        '<p role="alert">History could not be loaded.</p><button type="button" class="ghost-btn" id="phRetry">Try again</button>';
      main.setAttribute('aria-busy', 'false');
      main.querySelector('#phRetry').addEventListener('click', load);
    });
  };
  el.addEventListener('price-history-refresh', load);
  load();
  el.historyReady.then(() => {
    if (el.isConnected && card._k.startsWith('__col:')) void syncRun('collection-history');
  });
  return el;
}

async function renderPriceHistory(el, card, options, active) {
  await priceHistoryYield(true);
  if (!active()) return;
  const _key = card._k;
  if (options.priceCard) noteCardPrice(options.priceCard);
  let summary = '';
  if (options.collectionStats || options.recordItems) {
    let value = 0,
      quantity = 0;
    const items = options.collectionStats ? state.collection.items.slice() : options.recordItems();
    await priceHistoryEach(
      items,
      (item) => {
        if (isCollectionBasicLand(item)) return;
        value += (item.eur || 0) * (item.qty ?? 1);
        quantity += item.qty ?? 1;
      },
      active,
    );
    if (!active()) return;
    if (options.collectionStats) {
      recordCollectionTotal(value, quantity);
      summary = `<section class="collection-stats-summary" aria-label="Total collection">
        <div><span>Collection Value</span><strong>${fmtEur(value)}</strong></div>
        <div><span>Cards owned</span><strong>${quantity}</strong></div>
      </section>`;
    } else notePrice(_key, value, true, options.owned ? quantity : null);
  }
  let pts = priceHistOf(card._k);
  if (options.priceCard) {
    const cutoff = new Date(Date.now() - 29 * 86400000).toISOString().slice(0,10);
    const recorded = new Map(pts.filter(([day]) => day >= cutoff));
    const id = options.priceCard.id;
    if (id && /^[a-f0-9-]{36}$/i.test(id)) {
      try {
        const response = await fetch('/api/printing-history/' + id, {signal: AbortSignal.timeout(3000)});
        if (response.ok) for (const point of await response.json()) {
          const cents = _key.endsWith(':foil') ? point.foil : point.regular;
          if (cents > 0) recorded.set(point.day, cents / 100);
        }
      } catch { /* Offline devices still have their locally recorded prices. */ }
      if (!active()) return;
    }
    pts = [...recorded].sort(([a],[b]) => a.localeCompare(b));
  }
  const showCounts =
    (_key.startsWith('__col:') || _key.startsWith('__col_filtered:')) &&
    !isWantFolder(_key.startsWith('__col_filtered:') ? state.colFilter.binder : _key.slice(6));
  if (!active()) return;
  const hasMovers = _key.startsWith('__col:') && showCounts;
  el.querySelector('main').innerHTML =
    summary +
    (options.priceCard ? '<div class="panel-h">Recorded trend per copy</div>' : '') +
    '<div id="phGraph"></div>' +
    (options.priceCard ? '<section id="phMarket" class="ph-market"></section>' : '') +
    (hasMovers
      ? '<section id="phMovers" aria-busy="true"><div class="ph-movers-loading" role="status"><div class="spinner" aria-hidden="true"></div>Loading price changes…</div></section>'
      : '');
  el.querySelector('main').setAttribute('aria-busy', 'false');
  if (options.priceCard)
    void showMarketGuide(el.querySelector('#phMarket'), options.priceCard, _key.endsWith(':foil'));
  mountPriceGraph(el.querySelector('#phGraph'), pts, showCounts, el.classList.contains('collection-value-page'));
  if (hasMovers) {
    await priceHistoryYield(); // Paint the chart before inspecting the larger per-card price cache.
    if (!active()) return;
    let movers;
    try {
      movers = await priceHistoryMoversHtml(_key, active);
    } catch {
      movers = '<p class="hint">Price changes are unavailable right now.</p>';
    }
    if (!active()) return;
    const region = el.querySelector('#phMovers');
    region.innerHTML = movers;
    region.setAttribute('aria-busy', 'false');
    wirePriceHistoryMovers(el);
  }
}

async function showMarketGuide(section, card, foil) {
  let id = card.cardmarket_id;
  try {
    // Compact deck cards may only carry the set and collector number.
    if (!id && card.set && card.collector_number) {
      const response = await sfFetch(
        `${SF_BASE}/cards/${encodeURIComponent(card.set)}/${encodeURIComponent(card.collector_number)}`,
      );
      if (!response.ok) return;
      const full = await response.json();
      if (
        cardPriceHistoryKey({ ...full, _foilPick: foil }) !==
        cardPriceHistoryKey({ ...card, _foilPick: foil })
      )
        return;
      id = full.cardmarket_id;
    }
    if (!Number.isSafeInteger(id) || id < 1 || !section.isConnected) return;
    section.innerHTML = `<a class="tr-market" href="https://www.cardmarket.com/en/Magic/Products?idProduct=${id}" target="_blank" rel="noopener noreferrer">View price chart on Cardmarket ↗</a>`;
    const response = await fetch(`/api/cardmarket/${id}/${foil ? 'foil' : 'nonfoil'}`);
    if (!response.ok || !section.isConnected) return;
    const guide = await response.json();
    const rows = [1, 7, 30]
      .map((days) => [days, guide['avg' + days]])
      .filter(([, price]) => Number.isFinite(price) && price > 0);
    if (!rows.length && !guide.trend) return;
    const max = Math.max(...rows.map(([, price]) => price));
    section.insertAdjacentHTML(
      'afterbegin',
      `<div class="panel-h">Cardmarket · ${escapeHtml(guide.date)}</div>
      ${guide.trend ? `<p>Trend per copy <strong>${fmtEur(guide.trend)}</strong></p>` : ''}
      ${rows.length ? '<p class="hint">Average sale price per copy</p>' : ''}
      ${rows.map(([days, price]) => `<div class="ph-average"><span>${days} ${days === 1 ? 'day' : 'days'}</span><div><i style="width:${(100 * price) / max}%"></i></div><strong>${fmtEur(price)}</strong></div>`).join('')}`,
    );
  } catch {
    // The recorded chart and direct product link work without a guide response.
  }
}

function collectionPrintingKey(item) {
  if (!item.set || !item.cn) return null;
  return cardPriceHistoryKey({ set: item.set, collector_number: item.cn, _foilPick: !!item.foil });
}

async function priceHistoryMoversHtml(key, active) {
  const binder = key.slice(6);
  const seen = new Set();
  const deltas = [];
  await priceHistoryEach(
    state.collection.items,
    (item) => {
      if (isCollectionBasicLand(item) || (binder !== 'all' && item.binder !== binder)) return;
      const printing = collectionPrintingKey(item);
      if (!printing || seen.has(printing)) return;
      seen.add(printing);
      // Name-only history can switch between different editions or finishes.
      const history = priceHistOf(printing);
      if (history.length < 2) return;
      const [previous, latest] = history.slice(-2);
      const cents = Math.round(latest[1] * 100) - Math.round(previous[1] * 100);
      if (Number.isFinite(cents) && cents) deltas.push({ item, printing, cents, previous, latest });
    },
    active,
  );
  if (!active()) return '';
  deltas.sort((a, b) => b.cents - a.cents);
  const row = ({ item, printing, cents, previous, latest }) => {
    const label = `${item.set.toUpperCase()} #${item.cn} · ${item.foil ? 'Foil' : 'Nonfoil'}`;
    const amounts = `${fmtEur(previous[1])} → ${fmtEur(latest[1])}`;
    return `<button type="button" class="ph-mover" data-phcard="${encodeURIComponent(printing)}" data-binder="${encodeURIComponent(item.binder || '')}">
      <span>${escapeHtml(item.name)}<small>${escapeHtml(label)} · ${amounts}</small><small>${escapeHtml(previous[0])} → ${escapeHtml(latest[0])}</small></span>
      <span style="color:${cents > 0 ? 'var(--success-ink)' : 'var(--danger)'}">${cents > 0 ? '+' : '−'}${fmtEur(Math.abs(cents) / 100)}</span>
    </button>`;
  };
  const group = (title, items) =>
    items.length
      ? `<div class="panel-h">${title}</div><div class="ph-movers">${items.slice(0, 5).map(row).join('')}</div>`
      : '';
  return deltas.length
    ? `<div style="max-width:520px;margin:14px auto 0;">
    ${group(
      'Biggest risers',
      deltas.filter((x) => x.cents > 0),
    )}
    ${group('Biggest fallers', deltas.filter((x) => x.cents < 0).reverse())}
    </div>`
    : '<p class="hint" style="text-align:center;margin-top:12px;">No changes recorded yet.</p>';
}

function wirePriceHistoryMovers(el) {
  el.querySelectorAll('.ph-movers').forEach((box) => {
    const height = box.firstElementChild?.getBoundingClientRect().height;
    box.style.maxHeight = (height ? Math.round(height * 5) : 320) + 'px';
  });
  el.querySelectorAll('[data-phcard]').forEach((row) =>
    row.addEventListener('click', () => {
      const printing = decodeURIComponent(row.dataset.phcard);
      const binder = decodeURIComponent(row.dataset.binder);
      const idx = state.collection.items.findIndex(
        (item) => (item.binder || '') === binder && collectionPrintingKey(item) === printing,
      );
      if (idx >= 0) openCollectionCard(idx);
    }),
  );
}

function mountPriceGraph(root, points, showCounts, collection) {
  const total = points.length;
  if (!collection || total < 3) return drawPriceGraph(root, points, showCounts);
  root.innerHTML = `<div class="ph-plot" tabindex="0" role="group"
    aria-label="Collection chart. Use plus and minus to zoom and arrow keys to pan."></div>`;
  const plot = root.querySelector('.ph-plot');
  let size = total;
  let start = 0;
  function render() {
    plot.classList.toggle('zoomed', size < total);
    drawPriceGraph(plot, points.slice(start, start + size), showCounts);
  }
  // Measure only the data area, excluding the scale labels on both sides.
  function fraction(clientX) {
    const line = plot.querySelector('[data-series="value"]').getBoundingClientRect();
    return (clientX - line.left) / Math.max(1, line.width);
  }
  function showRange(count, anchor, position) {
    const next = Math.max(2, Math.min(total, Math.round(count)));
    const from = Math.max(0, Math.min(total - next, Math.round(anchor - position * (next - 1))));
    if (size === next && start === from) return;
    start = from;
    size = next;
    render();
  }
  function zoom(factor, position) {
    showRange(1 + (size - 1) * factor, start + position * (size - 1), position);
  }
  plot.addEventListener('keydown', (event) => {
    if (event.key === '+' || event.key === '=') zoom(0.5, 0.5);
    else if (event.key === '-') zoom(2, 0.5);
    else if (event.key === 'Home') showRange(total, 0, 0);
    else if (event.key === 'ArrowLeft') showRange(size, start - 1, 0);
    else if (event.key === 'ArrowRight') showRange(size, start + 1, 0);
    else return;
    event.preventDefault();
  });
  let wheel = 0, lastWheel = 0;
  plot.addEventListener('wheel', (event) => {
    if (!event.deltaY || !event.target.closest('#phChart')) return;
    event.preventDefault();
    if (event.timeStamp - lastWheel > 180 || Math.sign(wheel) !== Math.sign(event.deltaY)) wheel = 0;
    lastWheel = event.timeStamp;
    wheel += event.deltaY * (event.deltaMode ? 30 : event.ctrlKey ? 5 : 1);
    if (Math.abs(wheel) < 30) return;
    const step = Math.max(1, Math.round((size - 1) / 3)) * Math.sign(wheel);
    const position = Math.max(0, Math.min(1, fraction(event.clientX)));
    wheel = 0;
    showRange(size + step, start + position * (size - 1), position);
  }, { passive: false });

  // Capture on the stable parent so replacing the SVG cannot interrupt a drag.
  const pointers = new Map();
  let gesture;
  function measure() {
    const [a, b = a] = pointers.values();
    return {
      position: fraction((a.clientX + b.clientX) / 2),
      distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
    };
  }
  function begin() {
    const { position, distance } = measure();
    gesture = { anchor: start + position * (size - 1), distance, intervals: size - 1 };
  }
  plot.addEventListener('pointerdown', (event) => {
    if (!(event.buttons & 1) || !event.target.closest('#phChart') || pointers.size >= 2) return;
    plot.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, event);
    begin();
  });
  plot.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, event);
    const { position, distance } = measure();
    showRange(1 + gesture.intervals * gesture.distance / distance, gesture.anchor, position);
  });
  function end(event) {
    if (pointers.delete(event.pointerId) && pointers.size) begin();
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) plot.addEventListener(type, end);
  render();
}

function drawPriceGraph(root, pts, showCounts) {
  const collection = !!root.closest('.collection-value-page');
  // Dates on this page read day-month-year (26-8-2026), matching the app.
  const dmy = (iso) => {
    const p = String(iso).split('-');
    return p.length === 3 ? +p[2] + '-' + +p[1] + '-' + p[0] : iso;
  };
  const countOf = (point) => (Number.isInteger(point[2]) && point[2] >= 0 ? point[2] : null);
  const countPoints = showCounts ? pts.filter((p) => countOf(p) != null) : [];
  let body,
    chart = null;
  if (pts.length < 2) {
    body = `<div class="empty-note" style="padding:24px 12px;text-align:center;">${pts.length ? 'One daily point so far (' + dmy(pts[0][0]) + ' · €' + Number(pts[0][1]).toFixed(2) + (countPoints.length ? ' · ' + countOf(pts[0]) + ' cards owned' : '') + ').' : 'No history yet.'}<br>Recording runs daily as prices load — the line grows from here.</div>`;
  } else {
    const vs = pts.map((p) => p[1]);
    const lo = Math.min.apply(null, vs),
      hi = Math.max.apply(null, vs);
    const span = hi - lo || Math.max(0.05, hi * 0.1);
    const y0 = lo - span * 0.15,
      y1 = hi + span * 0.15;
    const W = 380,
      H = 210,
      Lp = 10 + Math.max(lo.toFixed(2).length, hi.toFixed(2).length) * 6 + 6,
      Rp = showCounts ? 54 : 12,
      Tp = 28,
      Bp = 28;
    const x = (i) => Lp + (W - Lp - Rp) * (i / (pts.length - 1));
    const y = (v) => Tp + (H - Tp - Bp) * (1 - (v - y0) / (y1 - y0));
    const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ');
    const counts = countPoints.map(countOf);
    const countLo = counts.length ? Math.min(...counts) : 0;
    const countHi = counts.length ? Math.max(...counts) : 0;
    const countSpan = countHi - countLo || Math.max(1, countHi * 0.1);
    const cy0 = countLo - countSpan * 0.15,
      cy1 = countHi + countSpan * 0.15;
    const countY = (v) => Tp + (H - Tp - Bp) * (1 - (v - cy0) / (cy1 - cy0));
    // Break the count line at unknown points rather than implying a past count.
    const countSegments = [];
    let segment = [];
    pts.forEach((p, i) => {
      if (showCounts && countOf(p) != null)
        segment.push(`${x(i).toFixed(1)},${countY(countOf(p)).toFixed(1)}`);
      else if (segment.length) {
        countSegments.push(segment);
        segment = [];
      }
    });
    if (segment.length) countSegments.push(segment);
    chart = {
      W,
      H,
      Tp,
      Bp,
      xs: pts.map((p, i) => x(i)),
      ys: pts.map((p) => y(p[1])),
      countYs: pts.map((p) => (showCounts && countOf(p) != null ? countY(countOf(p)) : null)),
    };
    const grid = collection ? `<g class="ph-grid" stroke="var(--ink-text)" stroke-opacity="0.13" stroke-width="0.7">
      ${[0, 0.25, 0.5, 0.75, 1].map(f => {
        const col = Lp + (W - Lp - Rp) * f;
        const row = hi === lo ? Tp + (H - Tp - Bp) * f : y(hi - (hi - lo) * f);
        return `<line x1="${Lp}" y1="${row}" x2="${W - Rp}" y2="${row}"/>
          <line x1="${col}" y1="${Tp}" x2="${col}" y2="${H - Bp}"/>`;
      }).join('')}
    </g>` : '';
    body = `${showCounts ? `<div class="ph-legend" aria-label="Chart legend"><span><i class="ph-value-key"></i>Collection value (€)</span><span><i class="ph-count-key"></i>Cards owned</span></div>` : ''}
    <div id="phChart" style="position:relative;max-width:520px;margin:0 auto;">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${showCounts ? 'Collection value and cards owned over time; value on the left scale, cards on the right' : 'Price history in euros'}" style="width:100%;display:block;">
      ${grid}
      <line id="phGuide" x1="0" x2="0" y1="${Tp}" y2="${H - Bp}" stroke="var(--sub-text)" stroke-width="0.8" stroke-dasharray="3 3" visibility="hidden"/>
      <polyline data-series="value" points="${line}" fill="none" stroke="var(--accent-ink)" stroke-width="2"/>
      ${countSegments
        .filter((s) => s.length > 1)
        .map(
          (s) =>
            `<polyline data-series="count" points="${s.join(' ')}" fill="none" stroke="var(--ink-text)" stroke-width="2" stroke-dasharray="5 4"/>`,
        )
        .join('')}
      ${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p[1]).toFixed(1)}" r="2.6" fill="var(--accent-ink)"/>`).join('')}
      ${pts.map((p, i) => (showCounts && countOf(p) != null ? `<circle data-series="count" cx="${x(i).toFixed(1)}" cy="${countY(countOf(p)).toFixed(1)}" r="3" fill="var(--pop-bg)" stroke="var(--ink-text)" stroke-width="1.5"/>` : '')).join('')}
      <text x="${Lp}" y="${H - 6}" fill="var(--sub-text)" font-size="9">${dmy(pts[0][0])}</text>
      <text x="${W - Rp}" y="${H - 6}" fill="var(--sub-text)" font-size="9" text-anchor="end">${dmy(pts[pts.length - 1][0])}</text>
      <text x="${Lp - 6}" y="${y(hi) + 3}" text-anchor="end" fill="var(--sub-text)" font-size="10">€${hi.toFixed(2)}</text>
      ${hi !== lo ? `<text x="${Lp - 6}" y="${y(lo) + 3}" text-anchor="end" fill="var(--sub-text)" font-size="10">€${lo.toFixed(2)}</text>` : ''}
      ${counts.length ? `<text x="${W - Rp + 6}" y="${countY(countHi) + 3}" fill="var(--sub-text)" font-size="10">${countHi}</text>${countLo !== countHi ? `<text x="${W - Rp + 6}" y="${countY(countLo) + 3}" fill="var(--sub-text)" font-size="10">${countLo}</text>` : ''}` : ''}
      <circle id="phDot" r="5" fill="var(--accent-ink)" stroke="var(--ink)" stroke-width="2" visibility="hidden"/>
      ${showCounts ? '<circle id="phCountDot" r="5" fill="var(--pop-bg)" stroke="var(--ink-text)" stroke-width="2" visibility="hidden"/>' : ''}
    </svg>
    <div id="phTip" style="position:absolute;display:none;pointer-events:none;background:var(--pop-bg);border:1.5px solid var(--pop-line);border-radius:8px;padding:5px 9px;font-size:13px;line-height:1.35;white-space:nowrap;box-shadow:0 6px 16px rgba(0,0,0,0.45);color:var(--ink-text);"></div>
    </div>
    <p class="hint" style="text-align:center;">${collection ? '' : pts.length + ' daily points · '}€${Number(pts[0][1]).toFixed(2)} → €${Number(pts[pts.length - 1][1]).toFixed(2)}${collection ? '' : '<br><span style="font-size:12px;">' + (cardPanelEnabled() ? 'Hover over the chart to see each day’s price.' : 'Tap the chart to read a day.') + '</span>'}</p>`;
  }
  root.innerHTML = body;
  // Tap or slide along the line: the nearest day lights up with its date
  // and price, Cardmarket-style. The last pick stays up after you let go.
  const box = chart && root.querySelector('#phChart');
  if (box) {
    const svg = box.querySelector('svg'),
      tip = box.querySelector('#phTip');
    const guide = box.querySelector('#phGuide'),
      dot = box.querySelector('#phDot'),
      countDot = box.querySelector('#phCountDot');
    const show = (clientX) => {
      const r = svg.getBoundingClientRect();
      if (!r.width) return;
      const vx = ((clientX - r.left) / r.width) * chart.W;
      let i = 0;
      chart.xs.forEach((xx, k) => {
        if (Math.abs(xx - vx) < Math.abs(chart.xs[i] - vx)) i = k;
      });
      const px = chart.xs[i],
        py = chart.ys[i];
      guide.setAttribute('x1', px);
      guide.setAttribute('x2', px);
      guide.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', px);
      dot.setAttribute('cy', py);
      dot.setAttribute('visibility', 'visible');
      if (countDot) {
        const countY = chart.countYs[i];
        countDot.setAttribute('visibility', countY == null ? 'hidden' : 'visible');
        if (countY != null) {
          countDot.setAttribute('cx', px);
          countDot.setAttribute('cy', countY);
        }
      }
      tip.innerHTML = `<b>${dmy(pts[i][0])}</b><br>€${Number(pts[i][1]).toFixed(2)}${showCounts ? '<br>Cards owned: ' + (countOf(pts[i]) ?? 'not recorded') : ''}`;
      tip.style.display = 'block';
      const fx = px / chart.W,
        fy = py / chart.H;
      tip.style.left = fx * 100 + '%';
      tip.style.top = fy * 100 + '%';
      const tx = fx < 0.18 ? '0%' : fx > 0.82 ? '-100%' : '-50%';
      tip.style.transform = `translate(${tx}, ${fy < 0.4 ? '14px' : 'calc(-100% - 14px)'})`;
    };
    box.addEventListener('pointerdown', (e) => {
      show(e.clientX);
    });
    box.addEventListener('pointermove', (e) => {
      if (e.buttons || e.pointerType === 'touch' || (!collection && e.pointerType === 'mouse')) show(e.clientX);
    });
  }
}
