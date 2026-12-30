function dockInspirationTabs(el) {
  const tabs = el.querySelector('.detail-tabs');
  if (cardPanelEnabled()) el.querySelector('.card-size-slider').before(tabs);
  else el.querySelector('.app-titlebar').after(tabs);
}

matchMedia('(min-width: 1000px) and (hover: hover) and (pointer: fine)').addEventListener(
  'change',
  () => {
    document.querySelectorAll('.inspiration-detail').forEach(dockInspirationTabs);
  },
);

// Both recommendation pages keep their tab and filter state on the overlay.
// Card details can sit above either page without replacing its scroll container.
function mountInspirationDetail(el, model) {
  el.detail?.coverObserver?.disconnect();
  el._pickClear?.();
  const { card, partner, commander } = model;
  const title = commander
    ? [card.name, partner?.name].filter(Boolean).join(' & ')
    : 'Played with ' + card.name;
  const tabs = ['Recommended', 'Similar'];
  if (commander) tabs.push('Decks');
  const colors = new Set([...(card.color_identity || []), ...(partner?.color_identity || [])]);
  const art = (c, id) =>
    `<img id="${id}" class="${wbClass(c)}" src="${cardImageLarge(c)}" alt="${escapeHtml(c.name)}">`;
  const tools = `<button type="button" class="header-filter reco-back" data-ovnav="back" aria-label="Back to Inspiration">${ICONS.back}</button>
    ${cardSizeSliderHtml()}
    <button type="button" class="header-filter detail-filter" aria-label="Advanced filters" aria-haspopup="dialog" aria-expanded="false">${ICONS.filter}</button>`;
  el.classList.add('inspiration-detail');
  el.innerHTML = `<div class="overlay-inner">
    ${overlayCapHtml(title, tools)}
    <div class="builder-tabs inspiration-tabs detail-tabs" role="tablist" aria-label="${escapeHtml(title)}" style="--tab-count:${tabs.length};--deck-tab-index:0">
      ${tabs.map((name, i) => `<button type="button" role="tab" class="b-tab ${i ? '' : 'active'}" aria-selected="${!i}" aria-controls="${el.id}-tab-${i}" tabindex="${i ? -1 : 0}">${name}</button>`).join('')}
    </div>
    <main>
      <aside class="reco-admiral">
        <div class="reco-heading">${partner ? 'Commanders' : commander ? 'Commander' : 'Card'}<span>${pipsHtml([...colors], 'sm')}</span></div>
        ${partner ? `<div class="reco-pair-grid">${art(card, 'recoAdmImg')}${art(partner, 'recoAdmImg2')}</div>` : art(card, commander ? 'recoAdmImg' : 'crImg')}
        ${model.deck ? deckColorNoteHtml(model.deck) : ''}
      </aside>
      <div class="detail-body">
        ${tabs
          .map(
            (
              name,
              i,
            ) => `<section id="${el.id}-tab-${i}" role="tabpanel" aria-label="${name}" ${i ? 'hidden' : ''}>
          <div ${i ? '' : `id="${commander ? 'recoBody' : 'playedWithBody'}"`}><div class="status"><div class="spinner"></div></div></div>
        </section>`,
          )
          .join('')}
      </div>
    </main>${overlayNavHtml()}</div>`;
  dockInspirationTabs(el);
  wireOverlayNav(el);
  const buttons = [...el.querySelectorAll('.detail-tabs button')];
  const panels = [...el.querySelectorAll('[role=tabpanel]')];
  const main = el.querySelector('main');
  const view = (el.detail = {
    ...model,
    el,
    panels,
    filters: {},
    tab: 0,
    closed: new Set(),
    shown: new Map(),
    scroll: [],
  });
  const select = (index, focus) => {
    if (!buttons[index] || index === view.tab) return;
    el._pickClear?.();
    if (view.commander) recoSelClear();
    view.scroll[view.tab] = main.scrollTop;
    view.deckRequest?.abort();
    view.tab = index;
    buttons.forEach((b, i) => {
      b.classList.toggle('active', i === index);
      b.setAttribute('aria-selected', String(i === index));
      b.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
    el.querySelector('.detail-tabs').style.setProperty('--deck-tab-index', index);
    if (focus) buttons[index].focus({ preventScroll: true });
    if (index) loadDetailTab(view, index);
    else if (view.loadRecommended) {
      view.loadRecommended();
      delete view.loadRecommended;
    }
    main.scrollTop = view.scroll[index] || 0;
  };
  buttons.forEach((b, i) => {
    b.onclick = () => select(i, true);
    b.onkeydown = (e) => {
      const count = tabs.length;
      const next = {
        ArrowLeft: (i + count - 1) % count,
        ArrowRight: (i + 1) % count,
        Home: 0,
        End: count - 1,
      }[e.key];
      if (next != null) {
        e.preventDefault();
        select(next, true);
      }
    };
  });
  wireTabSwipe(main, (direction) => {
    if (!cardPanelEnabled()) select(view.tab + direction, false);
  });
  el.querySelector('.detail-filter').onclick = () => openDetailFilters(view);
  el.querySelectorAll('.reco-admiral img').forEach((img, i) => {
    img.inspirationCard = i ? partner : card;
    img.commanderResult = !!view.commander;
    img.onclick = () => openCardInfo(img.inspirationCard, { pool: view.cards || [card] });
  });
  view.selectTab = select;
  return view;
}

function detailGroups(view, cards, sections) {
  const box = view.panels[0].firstElementChild;
  view.cards = cards;
  if (!cards.length) {
    box.innerHTML = '<p class="empty-note">No recommendations match these filters.</p>';
    return;
  }
  const groups = edhGroupPool(cards, sections);
  if (!groups.length) groups.push({ title: 'Recommendations', cards });
  box.innerHTML = groups
    .map(({ title, cards }, i) => {
      const id = view.el.id + '-group-' + i;
      const collapsed = view.closed.has(title);
      return `<section class="edh-sec deck-format-group">
      <h2 class="section-label"><button type="button" class="col-group-toggle deck-group-toggle" aria-expanded="${!collapsed}" aria-controls="${id}">
        <span class="col-group-name">${escapeHtml(title)}</span><span class="cg-n">· ${cards.length}</span>
        <svg class="col-group-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </button></h2>
      <div id="${id}" ${collapsed ? 'hidden' : ''}><div class="sr-grid"></div><button class="ghost-btn edh-more" type="button">Show more</button></div>
    </section>`;
    })
    .join('');
  const wire = (grid) => {
    if (!view.commander) {
      wireOverlayPick(view.el, grid, cards, (name) =>
        openCardInfo(
          cards.find((c) => c.name === name),
          { pool: cards, deckId: view.deck?.id },
        ),
      );
      return;
    }
    const R = view.commander;
    grid.querySelectorAll('.sr-tile:not([data-range-tile])').forEach((tile) => {
      const name = decodeURIComponent(tile.dataset.name);
      const toggle = () => {
        if (R.selected.has(name)) R.selected.delete(name);
        else R.selected.add(name);
        box
          .querySelectorAll('.sr-tile')
          .forEach((t) =>
            t.classList.toggle('selected', R.selected.has(decodeURIComponent(t.dataset.name))),
          );
        paintCardPickButton(view.el.querySelector('#recoCreate'), R.selected.size);
      };
      tile.classList.add('selectable');
      tile.classList.toggle('selected', R.selected.has(name));
      tile.insertAdjacentHTML('beforeend', '<span class="sel-check">✓</span>');
      wireSelectableTile(
        tile,
        () => R.selected.size,
        toggle,
        () =>
          openCardInfo(
            cards.find((c) => c.name === name),
            { pool: cards },
          ),
      );
    });
  };
  box.querySelectorAll('.edh-sec').forEach((section, i) => {
    const group = groups[i],
      button = section.querySelector('.deck-group-toggle'),
      grid = section.querySelector('.sr-grid'),
      more = section.querySelector('.edh-more');
    button.onclick = () => {
      const closed = (grid.parentElement.hidden = !grid.parentElement.hidden);
      button.setAttribute('aria-expanded', String(!closed));
      if (closed) view.closed.add(group.title);
      else view.closed.delete(group.title);
    };
    const append = (end) => {
      const start = grid.children.length;
      grid.insertAdjacentHTML('beforeend', group.cards.slice(start, end).map(searchRowHtml).join(''));
      for (let j = start; j < grid.children.length; j++)
        grid.children[j].inspirationCard = group.cards[j];
      more.hidden = grid.children.length >= group.cards.length;
      wire(grid);
    };
    more.onclick = () => {
      const end = grid.children.length + 12;
      view.shown.set(group.title, end);
      append(end);
    };
    append(view.shown.get(group.title) || 12);
  });
}

async function detailSource(view) {
  if (view.source) return view.source;
  const leader = edhrecSlug(view.card.name);
  const partner = view.partner && edhrecSlug(view.partner.name);
  const slugs = partner ? [leader + '-' + partner, partner + '-' + leader] : [leader];
  for (const slug of slugs) {
    const data = await edhrecFetchJson(
      '/pages/' + (view.commander ? 'commanders' : 'cards') + '/' + slug + '.json',
    );
    if (!data) continue;
    view.slug = slug;
    view.source = data;
    view.leaders = edhrecSectionsFrom(data)
      .filter((s) => /commander/i.test(s.header))
      .reverse()
      .flatMap((s) => s.names);
    view.leaders = [...new Set(view.leaders)];
    return data;
  }
  return null;
}

function detailFailure(box, retry) {
  box.innerHTML =
    '<div class="empty-note">Could not load these results. Try different filters or <button class="ghost-btn" type="button">Retry</button></div>';
  box.querySelector('button').onclick = retry;
}

function paintDetailCards(view) {
  const pool = view.filtered?.pool || view.pool || [];
  const filters = view.filters;
  const cards = pool.filter(
    (c) =>
      colorSelectionAllows(c, filters) &&
      (!filters.role || view.filtered?.roleMatched || localTagSetSync(c)?.has(filters.role)),
  );
  if (view.commander) view.commander.visibleCards = cards;
  detailGroups(view, cards, view.filtered?.sections || view.sections || []);
  if (view.filtered?.leader) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'In decks led by ' + view.filtered.leader;
    view.panels[0].firstElementChild.prepend(p);
  }
}

async function detailQuery(view, tab) {
  const f = view.filters;
  if (!view.commander || view.partner) await detailSource(view);
  const leader = view.commander ? '' : f.leader || view.leaders?.[0];
  const slug = view.commander
    ? view.slug || (!view.partner && edhrecSlug(view.card.name))
    : leader && edhrecSlug(leader);
  if (!slug) throw new Error('Missing commander');
  const params = new URLSearchParams({ leader: slug, tab });
  for (const key of ['bracket', 'budget', 'theme']) if (f[key]) params.set(key, f[key]);
  if (!view.commander) params.append('in', view.card.name.split(' // ')[0]);
  if (f.name) params.append(f.mode || 'in', f.name);
  const response = await fetch('/api/inspiration?' + params);
  if (!response.ok) throw new Error('Unavailable');
  return { ...(await response.json()), leader };
}

async function applyDetailFilters(view, filters) {
  view.deckRequest?.abort();
  view.filters = filters;
  const { el, commander: R } = view;
  if (R) {
    recoSelClear();
    R._seedTheme = null;
  }
  el._pickClear?.();
  const box = view.panels[0].firstElementChild;
  view.shown.clear();
  view.scroll = [];
  view.panels.slice(1).forEach((panel) => delete panel.dataset.loaded);
  el.querySelector('main').scrollTop = 0;
  el.querySelector('.detail-filter').classList.toggle(
    'active',
    Object.keys(filters).some((k) => k !== 'mode' && filters[k]),
  );
  if (view.tab) loadDetailTab(view, view.tab);
  view.filtered = null;
  view.pending = false;
  if (!(
    filters.theme ||
    filters.budget ||
    filters.bracket ||
    filters.name ||
    filters.leader ||
    filters.role
  )) {
    if (R?.activeThemeSlug) {
      R.activeThemeSlug = null;
      R.pool = R._mainPool || R.pool;
      view.pool = R.pool;
      view.sections = R.sections;
      recoPaintCap();
    }
    if (R) renderRecoBody();
    else if (view.pool) paintDetailCards(view);
    return;
  }
  view.pending = true;
  box.innerHTML = '<div class="status"><div class="spinner"></div>Loading recommendations…</div>';
  try {
    let result;
    if (
      filters.role &&
      !filters.theme &&
      !filters.name &&
      !filters.bracket &&
      !filters.leader &&
      !filters.budget
    ) {
      const { results } = await searchAndVerifyLegal('otag:' + filters.role, 'edhrec', 150);
      result = { pool: results || [], sections: [], roleMatched: true };
    } else {
      const data = await detailQuery(view, 'cards');
      const names = [...new Set(data.sections.flatMap((s) => s.names))];
      result = { ...data, pool: await namesToLegalCards(names) };
    }
    if (view.filters !== filters || !el.isConnected || el.detail !== view) return;
    const restricted = view.comboKey
      ? new Set(view.comboKey.toUpperCase())
      : view.deck
        ? new Set(deckLeaders(view.deck).flatMap((c) => c.color_identity || []))
        : null;
    result.pool = result.pool.filter(
      (c) =>
        c.name !== view.card.name &&
        c.name !== view.partner?.name &&
        !isBanned(c, R?.format || 'commander') &&
        (!restricted || (c.color_identity || []).every((k) => restricted.has(k))),
    );
    view.filtered = result;
    if (R) {
      R.activeThemeSlug = filters.theme || null;
      recoPaintCap();
    }
    paintDetailCards(view);
  } catch {
    if (view.filters === filters)
      detailFailure(box, () => applyDetailFilters(view, { ...filters }));
  } finally {
    if (view.filters === filters) view.pending = false;
  }
}

function inspirationDeckTile(view, deck, index) {
  const title = deck.tags?.join(' · ') || view.card.name + ' #' + (index + 1);
  const bracket = view.filters.bracket || deck.bracket;
  const format = 'Commander' + (bracket ? ' · Bracket ' + bracket : '');
  const meta = [deck.savedate, deck.price != null && '$' + deck.price].filter(Boolean).join(' · ');
  return `<button type="button" class="deck-tile library-tile" data-deck-preview="${deck.urlhash}">
    ${libraryTileArtHtml(null, null, fmtFolderGlyph('commander', 42))}
    ${deckTileBodyHtml(title, format, null, escapeHtml(meta))}
    <span class="spinner" hidden></span></button>`;
}

function inspirationDeckSnapshot(button) {
  if (!button.snapshot) {
    button.snapshot = fetch('/api/inspiration?' + new URLSearchParams({ deck: button.dataset.deckPreview }))
      .then(async response => {
        if (!response.ok) throw new Error('Deck unavailable');
        const payload = await response.json();
        if (!payload.a || !Array.isArray(payload.c) || !payload.c.length) throw new Error('Missing cards');
        return payload;
      }).catch(error => {
        delete button.snapshot;
        throw error;
      });
  }
  return button.snapshot;
}

async function paintInspirationCover(view, button) {
  const { c } = await inspirationDeckSnapshot(button);
  if (!button.isConnected) return;
  const name = c[Math.floor(Math.random() * c.length)];
  let card = view.cards?.find(item => item.name === name) || namesFromLocalDb([name]).get(name);
  if (!libraryCardArt(card)) {
    const resolved = new Map();
    await resolveSharedCards([name], resolved);
    card = resolved.get(norm(name));
  }
  if (!button.isConnected || !libraryCardArt(card)) return;
  const img = new Image();
  img.className = 'library-tile-art';
  img.alt = '';
  img.onerror = () => img.remove();
  img.src = libraryCardArt(card);
  button.querySelector('.library-tile-placeholder').after(img);
}

// The list endpoint omits card names. Only request decks that are in view,
// with a small concurrency limit, and share each request with the Open action.
function wireInspirationDeckTiles(view, panel) {
  view.coverObserver?.disconnect();
  const queue = new Set();
  let active = 0;
  const drain = () => {
    while (active < 3 && queue.size && panel.isConnected && !panel.hidden) {
      const [button] = queue;
      queue.delete(button);
      observer.unobserve(button);
      if (!button.isConnected) continue;
      active++;
      paintInspirationCover(view, button).catch(() => {
        // Keep the Decks placeholder when artwork is unavailable.
      }).finally(() => {
        active--;
        drain();
      });
    }
  };
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) queue.add(entry.target);
      else queue.delete(entry.target);
    }
    drain();
  });
  view.coverObserver = observer;
  for (const button of panel.querySelectorAll('[data-deck-preview]')) {
    button.onclick = () => openInspirationDeck(view, button);
    observer.observe(button);
  }
}

async function openInspirationDeck(view, button) {
  if (state.overlayStack.at(-1)?.id === 'detailFilters')
    return closeOverlayThen(() => {
      if (button.isConnected) openInspirationDeck(view, button);
    });
  if (button.hasAttribute('aria-busy')) return;
  view.deckRequest?.abort();
  const request = (view.deckRequest = new AbortController());
  const icon = button.querySelector('.spinner');
  button.setAttribute('aria-busy', 'true');
  icon.hidden = false;
  try {
    const payload = await inspirationDeckSnapshot(button);
    if (!request.signal.aborted && button.isConnected && state.overlayStack.at(-1)?.id === 'reco')
      openSharedDeck(payload, button);
  } catch {
    if (!request.signal.aborted && button.isConnected)
      toast('Could not load this EDHREC deck. Select it to try again.');
  } finally {
    button.removeAttribute('aria-busy');
    icon.hidden = true;
    if (view.deckRequest === request) view.deckRequest = null;
  }
}

async function loadDetailTab(view, index) {
  const panel = view.panels[index],
    f = view.filters;
  if (panel.dataset.loaded) return;
  panel.dataset.loaded = '1';
  panel.innerHTML = '<div class="status"><div class="spinner"></div></div>';
  try {
    if (view.commander && index === 2) {
      const { decks } = await detailQuery(view, 'decks');
      if (f !== view.filters) return;
      const rows = decks.filter((d) => /^[\w-]+$/.test(d.urlhash));
      panel.innerHTML = `<h2 class="section-label">Recent decks · EDHREC</h2>
      <div class="detail-decks deck-grid deck-format-grid">${
        rows.map((d,i) => inspirationDeckTile(view,d,i)).join('') ||
          '<p class="empty-note">No decks match these filters.</p>'
      }</div>`;
      wireInspirationDeckTiles(view, panel);
    } else {
      const source = await detailSource(view);
      if (!source) throw new Error('Unavailable');
      const identity = view.deck && deckColorIdentity(view.deck);
      const cards = (await namesToLegalCards(source.similar || [])).filter(
        (c) => colorSelectionAllows(c, f) &&
          (!identity || (c.color_identity || []).every(k => identity.includes(k))),
      );
      if (f !== view.filters) return;
      panel.innerHTML = cards.length
        ? `<div class="sr-grid">${cards.map(searchRowHtml).join('')}</div>`
        : source.similar?.length
          ? '<p class="empty-note">No similar cards match this color identity.</p>'
          : '<p class="empty-note">EDHREC has no similar cards for this card.</p>';
      panel.querySelectorAll('.sr-tile').forEach((tile, i) => {
        tile.inspirationCard = cards[i];
        tile.onclick = () => openCardInfo(cards[i], { pool: cards });
      });
      wireOverlayPick(view.el, panel);
    }
  } catch {
    if (f !== view.filters) return;
    delete panel.dataset.loaded;
    detailFailure(panel, () => loadDetailTab(view, index));
  }
}

function openDetailFilters(view) {
  const button = view.el.querySelector('.detail-filter');
  const top = state.overlayStack.at(-1)?.id;
  if (top === 'detailFilters') return closeTopOverlay();
  if (cardPanelEnabled() && ['cardInfo', 'cardSheet'].includes(top)) {
    closeOverlayThen(() => {
      if (view.el.isConnected && !activeDialog('detailFilterScreen')) openDetailFilters(view);
    });
    return;
  }
  if (reusableDialog('detailFilterScreen')) return;
  const body = `<div class="inspiration-filter-list">
    <div class="browse-selects inspiration-filter-list"></div>
    <section class="bs-row detail-contents"><h2>Deck contents</h2>
      <div class="if-winrow"><button type="button" class="ghost-btn if-win" data-mode="in">With card</button>
      <button type="button" class="ghost-btn if-win" data-mode="out">Without card</button></div>
      <div class="searchbar"><input type="text" placeholder="Card name…" aria-label="Card name" autocomplete="off"></div>
    </section></div>
    <p class="hint">Colors narrow card results. Deck filters apply to recommendations${view.commander ? ' and decks' : ''}.</p>`;
  document.body.insertAdjacentHTML('beforeend', advancedFilterPanelHtml({
    title: 'Inspiration filters',
    browse: true,
    detail: true,
    body,
  }));
  const root = document.getElementById('detailFilterScreen');
  button.setAttribute('aria-expanded', 'true');
  const fields = root.querySelector('.browse-selects'),
    input = root.querySelector('input');
  let draft = { ...view.filters },
    open = '';
  input.value = draft.name || '';
  wireNameSuggest(input, allCardNamesFor, (name) => {
    input.value = name;
  });
  let themes = view.commander?.themes || view.themes || [];
  const draw = () => {
    const choice = (key, values, placeholder, search = false) =>
      cselectHtml(
        'detail-' + key,
        [{ v: '', l: placeholder }, ...values],
        (key === 'kindred' ? draft.theme : draft[key]) || '',
        placeholder,
        { search: search && 'trigger', open: open === key },
      );
    const options = (list) => list.map(([v, l]) => ({ v, l: escapeHtml(l) }));
    const combos = COLOR_COMBOS[draft.count];
    const kin = kindredNameSet();
    const isKin = (t) => !!t.k || kin.has(t.label.toLowerCase());
    const themeOptions = (items) => options(items.map((t) => [t.slug, t.label]));
    const active = themes.find((t) => t.slug === draft.theme);
    fields.innerHTML = `
    ${view.commander ? '' : `<section class="bs-row"><h2>Commander</h2>${choice('leader', options((view.leaders || []).map((n) => [n, n])), 'Top commander for deck filters', true)}</section>`}
    <section class="bs-row"><h2>Color identity</h2>
      ${choice('count', options(COLOR_COUNTS.filter((c) => c.key).map((c) => [c.key, c.label])), 'Any colors')}
      ${
        combos
          ? choice(
              'combo',
              sortCombosByPlay(combos).map((c) => ({
                v: c.key,
                l: c.label,
                icons: manaRowSvg(c.key, 18),
              })),
              'Any combination',
            )
          : ''
      }
    </section>
    <section class="bs-row"><h2>Deck themes</h2>
      ${active && isKin(active) ? '' : choice('theme', themeOptions(themes.filter((t) => !isKin(t))), 'Theme — none', true)}
      ${active && !isKin(active) ? '' : choice('kindred', themeOptions(themes.filter(isKin)), 'Kindred — none', true)}
      ${view.roles?.length ? choice('role', options(view.roles.map((t) => [t, otagLabel(t)])), 'All functions', true) : ''}
    </section>
    <section class="bs-row"><h2>Bracket</h2>
      ${choice('bracket', options(['Exhibition', 'Core', 'Upgraded', 'Optimized', 'cEDH'].map((n, i) => [String(i + 1), i + 1 + ' · ' + n])), 'Any bracket')}
    </section>
    <section class="bs-row"><h2>Budget</h2>
      ${choice(
        'budget',
        options([
          ['budget', 'Budget'],
          ['expensive', 'Expensive'],
        ]),
        'Any budget',
      )}
    </section>`;
    root
      .querySelectorAll('[data-mode]')
      .forEach((b) =>
        b.setAttribute('aria-pressed', String((draft.mode || 'in') === b.dataset.mode)),
      );
    enhanceSearchFields(root);
    wireCsSearchRows(fields);
    if (open) csFitFilterPanels();
  };
  root.addEventListener('click', (event) => {
    if (open && !event.target.closest('.cselect')) {
      open = '';
      draw();
    }
  });
  fields.onclick = (e) => {
    const b = e.target.closest('[data-cs],[data-csopt]');
    if (!b) return;
    e.stopPropagation();
    const key = (b.dataset.cs || b.dataset.csopt).slice(7);
    if (b.dataset.cs) open = open === key ? '' : key;
    else {
      draft[key === 'kindred' ? 'theme' : key] = b.dataset.val;
      if (key === 'count') draft.combo = '';
      if (key === 'leader') {
        themes = [];
        draft.theme = '';
        loadThemes();
      }
      open = '';
    }
    draw();
  };
  async function loadThemes() {
    const leader = draft.leader || view.leaders?.[0];
    const source = view.commander
      ? await detailSource(view)
      : leader
        ? await edhrecFetchJson('/pages/commanders/' + edhrecSlug(leader) + '.json')
        : null;
    if (!root.isConnected || (!view.commander && leader !== (draft.leader || view.leaders?.[0])))
      return;
    const available = edhrecThemesFrom(source);
    themes = available;
    if (!open) draw();
  }
  root.querySelectorAll('[data-mode]').forEach(
    (b) =>
      (b.onclick = () => {
        draft.mode = b.dataset.mode;
        open = '';
        draw();
        input.focus();
      }),
  );
  const close = () => {
    closeNameSuggest();
    closeTopOverlay();
  };
  pushOverlay('detailFilters', () => {
    closeNameSuggest();
    draft.name = input.value.trim();
    button.setAttribute('aria-expanded', 'false');
    fadeDialog(root, () => {
      root.remove();
      if (!button.isConnected || view.el.classList.contains('dialog-leaving')) return;
      button.focus({ preventScroll: true });
      const keys = new Set([...Object.keys(view.filters), ...Object.keys(draft)]);
      if ([...keys].some(key => (draft[key] || '') !== (view.filters[key] || '')))
        applyDetailFilters(view, draft);
    });
  });
  wireFilterDismiss(root, close);
  root.querySelector('#detailFilterClose').onclick = close;
  root.querySelector('#detailFilterReset').onclick = () => {
    draft = {};
    open = '';
    input.value = '';
    draw();
    if (!view.commander) loadThemes();
  };
  wireAppDialogKeys(root, close);
  draw();
  enterAdvancedFilterPanel(root);
  if (!view.commander) {
    detailSource(view).then(loadThemes);
    detectOtagsForCards([view.card]).then((tags) => {
      view.roles = tags[view.card.name] || [];
      if (root.isConnected && !open) draw();
    });
  } else if (!themes.length) loadThemes();
}
