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
    ? `${String(card.set || '').toUpperCase()}${card.collector_number != null ? ' #' + card.collector_number : ''} · ${printingKey.endsWith(':foil') ? 'Foil' : 'Nonfoil'} · Cardmarket trend per copy`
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
    ${overlayCapHtml(title, collectionValue ? `<button type="button" class="header-filter" id="phBack" aria-label="Back to collection">${ICONS.back}</button>` : null, subtitle)}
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
  // Dates on this page read day-month-year (26-8-2026), matching the app.
  const dmy = (iso) => {
    const p = String(iso).split('-');
    return p.length === 3 ? +p[2] + '-' + +p[1] + '-' + p[0] : iso;
  };
  const pts = priceHistOf(card._k);
  const showCounts =
    (_key.startsWith('__col:') || _key.startsWith('__col_filtered:')) &&
    _key !== '__col:__wants__' &&
    !(_key.startsWith('__col_filtered:') && state.colFilter.binder === '__wants__');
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
      Lp = 62,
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
    body = `${showCounts ? `<div class="ph-legend" aria-label="Chart legend"><span><i class="ph-value-key"></i>Collection value (€)</span><span><i class="ph-count-key"></i>Cards owned</span></div>` : ''}
    <div id="phChart" style="position:relative;max-width:520px;margin:0 auto;touch-action:pan-y;">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${showCounts ? 'Collection value and cards owned over time; value on the left scale, cards on the right' : 'Price history in euros'}" style="width:100%;display:block;">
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
    <p class="hint" style="text-align:center;">${pts.length} daily points · €${Number(pts[0][1]).toFixed(2)} → €${Number(pts[pts.length - 1][1]).toFixed(2)}${showCounts && countPoints.length < pts.length ? `<br>Card counts ${countPoints.length ? 'recorded from ' + dmy(countPoints[0][0]) : 'will appear as new daily points are recorded'}.` : ''}<br><span style="font-size:12px;">Tap the chart to read a day.</span></p>`;
  }
  if (!active()) return;
  const hasMovers = _key.startsWith('__col:') && _key !== '__col:__wants__';
  el.querySelector('main').innerHTML =
    summary +
    body +
    (hasMovers
      ? '<section id="phMovers" aria-busy="true"><div class="ph-movers-loading" role="status"><div class="spinner" aria-hidden="true"></div>Loading price changes…</div></section>'
      : '');
  el.querySelector('main').setAttribute('aria-busy', 'false');
  // Tap or slide along the line: the nearest day lights up with its date
  // and price, Cardmarket-style. The last pick stays up after you let go.
  const box = chart && el.querySelector('#phChart');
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
      if (e.buttons || e.pointerType === 'touch') show(e.clientX);
    });
  }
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

async function priceHistoryMoversHtml(_key, active) {
  let movers = '';
  if (_key.startsWith('__col:')) {
    const b = _key.slice(6);
    if (b !== '__wants__') {
      const scope = state.collection.items;
      const seen = new Set();
      const deltas = [];
      await priceHistoryEach(
        scope,
        (it) => {
          if (isCollectionBasicLand(it) || (b !== 'all' && it.binder !== b)) return;
          const nm = String(it.name),
            kk = nm.toLowerCase();
          if (seen.has(kk)) return;
          seen.add(kk);
          const h = priceHistOf(nm);
          if (h.length >= 2) {
            const dlt = h[h.length - 1][1] - h[0][1];
            if (Math.abs(dlt) >= 0.01) deltas.push([nm, dlt]);
          }
        },
        active,
      );
      if (!active()) return;
      deltas.sort((a2, z2) => z2[1] - a2[1]);
      const up = deltas.filter((x) => x[1] > 0).slice(0, 20);
      const down = deltas
        .filter((x) => x[1] < 0)
        .slice(-20)
        .reverse();
      const row = (nm, dv) =>
        `<div data-phcard="${encodeURIComponent(nm)}" role="button" style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;font-size:13.5px;cursor:pointer;"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(nm)}</span><span style="font-family:'JetBrains Mono',monospace;color:${dv > 0 ? 'var(--success-ink)' : 'var(--danger)'};">${dv > 0 ? '+' : ''}€${dv.toFixed(2)}</span></div>`;
      movers =
        up.length || down.length
          ? `<div style="max-width:520px;margin:14px auto 0;">
            ${up.length ? `<div class="panel-h" style="margin:0 0 4px;">Biggest risers</div><div class="ph-movers">${up.map((x) => row(x[0], x[1])).join('')}</div>` : ''}
            ${down.length ? `<div class="panel-h" style="margin:10px 0 4px;">Biggest fallers</div><div class="ph-movers">${down.map((x) => row(x[0], x[1])).join('')}</div>` : ''}
          </div>`
          : `<p class="hint" style="text-align:center;margin-top:12px;">No card has two recorded days yet — movers appear as histories grow.</p>`;
    }
  }
  return movers;
}

function wirePriceHistoryMovers(el) {
  // Five rows in view, like before; the rest (up to 20) scroll inside.
  el.querySelectorAll('.ph-movers').forEach((box) => {
    const r0 = box.firstElementChild;
    const h = r0 ? r0.getBoundingClientRect().height : 0;
    box.style.maxHeight = (h > 0 ? Math.round(h * 5) : 160) + 'px';
  });
  // A riser or faller opens its card, the owned copy first (its printing).
  el.querySelectorAll('[data-phcard]').forEach((r) =>
    r.addEventListener('click', () => {
      let nm = '';
      try {
        nm = decodeURIComponent(r.dataset.phcard);
      } catch (e) {
        nm = r.dataset.phcard;
      }
      const idx = state.collection.items.findIndex((it) => it && it.name === nm);
      if (idx >= 0) openCollectionCard(idx);
      else
        sfFetch(`${SF_BASE}/cards/named?exact=${encodeURIComponent(nm)}`)
          .then((x) => (x.ok ? x.json() : null))
          .then((c) => {
            if (c) openCardInfo(c);
          })
          .catch(() => {});
    }),
  );
}
