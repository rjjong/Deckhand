// pages / collection / index

/* ---------------- COLLECTION PAGE ---------------- */
function colMatch(it, codes) {
  if (isCollectionBasicLand(it)) return false;
  const f = state.colFilter;
  if (f.q && !it.name.toLowerCase().includes(f.q.toLowerCase())) return false;
  if (f.type) {
    // Same semantics as the Search page's Card Type box: every word must
    // appear in the type line, commas and spaces both separate words.
    const tl = (it.type_line || '').toLowerCase();
    const wants = f.type
      .toLowerCase()
      .replace(/"/g, '')
      .split(/[\s,]+/)
      .filter(Boolean);
    if (wants.length && !wants.every((w) => tl.includes(w))) return false;
  }
  if (f.set && it.set !== f.set) return false;
  const rsel = Object.keys(f.rarity || {}).filter((k) => f.rarity[k]);
  if (rsel.length && !rsel.includes(it.rarity)) return false;
  const csel = Object.keys(f.colors || {}).filter((k) => k !== 'C' && f.colors[k]);
  const wantC = !!(f.colors || {}).C;
  if (csel.length || wantC) {
    const cs = it.colors || [];
    if (wantC && !csel.length) {
      if (cs.length) return false;
    } // C alone = colorless only
    else if (f.colorMode === 'exact') {
      if (!(cs.length === csel.length && csel.every((c) => cs.includes(c)))) return false;
    } else if (f.colorMode === 'atmost') {
      if (!cs.every((c) => csel.includes(c))) return false;
    } else {
      if (!csel.every((c) => cs.includes(c))) return false;
    } // 'all' — must have all selected
  }
  if (f.eurMin > 0 && (it.eur || 0) < f.eurMin) return false;
  if (f.eurMax != null && (it.eur || 0) > f.eurMax) return false;
  const lf = colLegalFmt(f);
  if (lf) {
    codes = codes || new Set();
    if (!colItemLegalIn(it, lf, codes)) return false;
  }
  return true;
}

/* The collection's format filter speaks the Search page's language: pick a
   format, see what is legal in it. Old saved choices ('legal' / 'illegal',
   Commander-only) map onto it. */
function colLegalFmt(f) {
  const v = (f && f.legal) || '';
  if (v === 'legal') return 'commander';
  if (v === 'illegal') return '';
  return v;
}

function colItemLegalIn(it, fmt, codes) {
  if (fmt === 'commander') return collectionCardStatus(it, codes) === null;
  const v = fmtVerdict(
    { name: it.name, set: it.set, set_type: it.set_type, layout: it.layout },
    fmt,
  );
  if (v === 'unknown') {
    queueFmtLegality([it.name]);
    return true;
  } // judged as soon as the answer lands
  return v === 'legal' || v === 'restricted' || v === 'preview';
}

function colFilteredItems() {
  const f = state.colFilter;
  const codes = new Set();
  if (f.binder === '__playing__') return computePlaying().filter((item) => colMatch(item, codes));
  if (!f.binder && !colFilterActive()) return collectionUnsortedItems();
  return state.collection.items.filter(
    (it) => (!f.binder || f.binder === '__all__' || it.binder === f.binder) && colMatch(it, codes),
  );
}

function collectionSelectedRows() {
  const indices = new Map(state.collection.items.map((item, index) => [item, index]));
  return colFilteredItems()
    .filter((row) => state.colSel?.has(indices.get(row._collectionItem || row)))
    .map((row) => ({ item: row._collectionItem || row, qty: Number(row.qty ?? 1) || 0 }));
}

function collectionSelectedQuantity(view = collectionGridView) {
  return view.items.reduce(
    (sum, item) => sum + (state.colSel?.has(view.itemIndex(item)) ? Number(item.qty ?? 1) || 0 : 0),
    0,
  );
}

function colFilterActive() {
  const f = state.colFilter;
  return !!(
    f.q ||
    f.set ||
    f.type ||
    f.legal ||
    f.eurMin > 0 ||
    f.eurMax != null ||
    Object.values(f.colors || {}).some(Boolean) ||
    Object.values(f.rarity || {}).some(Boolean)
  );
}

function collectionValueItems() {
  const f = state.colFilter;
  if (isWantFolder(f.binder)) return computeWants(f.binder).filter((it) => colMatch(it));
  return !f.binder && !colFilterActive() ? collectionTrackedItems() : colFilteredItems();
}

function collectionTotalValue(items) {
  return collectionTrackedItems(items).reduce(
    (total, it) => total + (it.eur || 0) * (it.qty ?? 1),
    0,
  );
}

function collectionTotalQuantity(items = collectionTrackedItems()) {
  return collectionTrackedItems(items).reduce((total, it) => total + (it.qty ?? 1), 0);
}

function collectionValueKey() {
  const f = state.colFilter;
  // Filtered snapshots must not overwrite the whole collection's price history.
  return colFilterActive()
    ? '__col_filtered:' + JSON.stringify(f)
    : '__col:' + (!f.binder || f.binder === '__all__' ? 'all' : f.binder);
}

function collectionHeaderActionHtml() {
  const id = state.colFilter.binder;
  const action =
    isWantFolder(id)
      ? `<button type="button" id="wantsExport" class="header-filter" aria-label="Export to Cardmarket" title="Export to Cardmarket">${ICONS.copy}</button>`
      : id === '__all__'
      ? `<button type="button" id="collectionStatsBtn" class="header-filter" aria-label="Collection stats" title="Collection value & history">${ICONS.chart}</button>`
      : state.collection.binders.some((b) => b.id === id)
        ? `<button type="button" id="binderSettingsBtn" class="header-filter" aria-label="Edit binder settings" title="Binder settings">${ICONS.edit}</button>`
        : '';
  if (cardPanelEnabled()) return action;
  return (
    action +
    `<button type="button" id="tradeBtn" class="header-filter" aria-label="Trade calculator" title="Trade">${ICONS.trade}</button>`
  );
}

function openCollectionStats() {
  openPriceHistory('Collection Value', '__col:all', { collectionStats: true });
}

function recordCollectionTotal(value, quantity = collectionTotalQuantity()) {
  notePrice('__col:all', value, true, quantity);
}

function clearCollectionFilters(rerender = true) {
  state.colFilter = {
    ...state.colFilter,
    q: '',
    set: '',
    type: '',
    legal: '',
    colors: { W: false, U: false, B: false, R: false, G: false, C: false },
    colorMode: 'all',
    rarity: { common: false, uncommon: false, rare: false, mythic: false },
    eurMin: 0,
    eurMax: null,
  };
  if (rerender) csRerender();
}

function binderName(id) {
  if (id === '__playing__') return 'Playing';
  if (isWantFolder(id)) return wantFolderTitle(id);
  if (id === '__all__') return 'All cards';
  const b = state.collection.binders.find((x) => x.id === id);
  return b ? b.name : null;
}

function namedWantLists() {
  const lists = state.collection.wantLists;
  return Array.isArray(lists) ? lists.filter(list =>
    /^[a-zA-Z0-9_-]{1,80}$/.test(list?.id || '') && typeof list.name === 'string') : [];
}

function wantListId(folder) {
  return typeof folder === 'string' && folder.startsWith('want-list:') ? folder.slice(10) : '';
}

function isWantFolder(folder) {
  return folder === '__wants__' || folder === '__proxies__' || !!wantListId(folder);
}

function wantFolderTitle(folder) {
  if (folder === '__proxies__') return 'Proxies';
  return namedWantLists().find(list => list.id === wantListId(folder))?.name || 'All wants';
}

function editWantListName(list = null, onCreated) {
  openInAppPrompt(list ? 'Rename want list' : 'New want list', 'List name', list?.name || '', value => {
    const name = value?.trim();
    if (!name) return;
    if (['Proxies', 'All wants', ...namedWantLists().filter(other => other.id !== list?.id).map(other => other.name)]
        .some(other => other.toLowerCase() === name.toLowerCase())) {
      toast('A want list with that name already exists.');
      return;
    }
    if (list) {
      list.name = name;
      saveCollection();
      render();
      return;
    }
    const id = crypto.randomUUID();
    (state.collection.wantLists ??= []).push({ id, name, shareType: 'friends', createdAt: Date.now() });
    const folder = 'want-list:' + id;
    if (onCreated) return onCreated(folder);
    saveCollection();
    openBinderIn(folder);
  }, { maxLength: 80, confirmLabel: list ? 'Save' : 'Create', saveOnDismiss: !!list });
}

function wantListOptions() {
  return '<optgroup label="Wants"><option value="__wants__">All wants</option>' +
    namedWantLists().map(list => `<option value="want-list:${list.id}">${escapeHtml(list.name)}</option>`).join('') +
    '<option value="__new_want__">＋ New want list…</option></optgroup>';
}

function addManualWant(slim, folder = '__wants__') {
  if (isCollectionBasicLand(slim)) return;
  const key = playingNameKey(slim.name);
  const collection = state.collection;
  const id = wantListId(folder);
  if (id && !namedWantLists().some(list => list.id === id)) return;
  collection.wantsExclude = collection.wantsExclude.filter((name) => playingNameKey(name) !== key);
  const existing = collection.wantsManual.find((w) => playingNameKey(w.name) === key);
  const now = Date.now();
  const entry = existing || { ...slim, addedAt: now };
  // Older manual wants have no memberships and remain wanted independently.
  if (id) {
    if (!entry.listIds?.includes(id)) entry.listAddedAt = { ...entry.listAddedAt, [id]: now };
    entry.unlisted = !!(existing && (existing.unlisted || !existing.listIds?.length));
    entry.listIds = Array.from(new Set([...(entry.listIds || []), id]));
  } else if (entry.listIds?.length) entry.unlisted = true;
  if (slim.extraCopy || id) entry.extraCopy = true;
  if (!existing) collection.wantsManual.push(entry);
  return entry;
}

function openCollectionPicker(id, anchor, title, summary, rows, newLabel, choose, create) {
  if (reusableDialog(id)) return;
  const root = document.createElement('div');
  root.id = id;
  root.className = 'overlay card-transfer-backdrop destination-picker';
  root.innerHTML = cardTransferDialogHtml(title, summary, rows,
    `<button type="button" class="destination-row" data-create>${mIco('plus')}${escapeHtml(newLabel)}</button>`);
  brSheetOpen(root, id, () => {
    if (anchor?.isConnected) anchor.focus({ preventScroll: true });
  });
  const close = () => brSheetClose(id);
  wireCardTransferDialog(root, close);
  for (const button of root.querySelectorAll('[data-pick]'))
    button.onclick = () => { close(); choose(button.dataset.pick); };
  root.querySelector('[data-create]').onclick = () => create(value => {
    close();
    choose(value);
  });
}

function chooseWantList(anchor, cards, done) {
  if (!cards.length) return;
  const summary = cards.length === 1 ? cards[0].name : cards.length + ' cards';
  const targets = ['__wants__', ...namedWantLists().map(list => 'want-list:' + list.id)];
  const save = folder => {
    for (const { _wantOrder, decks, manual, ...card } of cards)
      addManualWant({ ...card, extraCopy: true }, folder);
    saveCollection();
    toast(summary + ' added to ' + wantFolderTitle(folder) + '.');
    done?.();
  };
  openCollectionPicker('wantListPicker', anchor, 'Add to Wants', summary,
    targets.map(folder => `<button type="button" class="destination-row" data-pick="${escapeHtml(folder).replace(/"/g, '&quot;')}">
      ${mIco('heart')}<span>${escapeHtml(wantFolderTitle(folder))}</span></button>`).join(''),
    'New want list', save, pick => editWantListName(null, pick));
}

function selectionWantActions(anchor, cards, done, label = 'Add to Wants') {
  const unique = new Map();
  for (const card of cards) {
    if (card && !isCollectionBasicLand(card)) unique.set(playingNameKey(card.name), card);
  }
  if (!unique.size) return [];
  return [{
    label: mIco('heart') + label,
    fn: () => chooseWantList(anchor, Array.from(unique.values(), card => slimForCollection(card, true)), done),
  }];
}

function addToWantsButton(card) {
  return isCollectionBasicLand(card) ? '' :
    `<button type="button" class="ghost-btn" id="cardAddWant">${mIco('heart')}Add to Wants</button>`;
}

function wireAddToWants(el, card) {
  el.querySelector('#cardAddWant')?.addEventListener('click', () =>
    chooseWantList(el.querySelector('#deckCardOptions'), [slimForCollection(card, true)]));
}

/* Wants includes missing deck copies and explicit proxies, even when another
   physical copy of that card is already owned. Manual additions remain supported. */
function computeWants(folder) {
  const listId = wantListId(folder);
  const owned = playingOwnedCounts();
  const excluded = new Set((state.collection.wantsExclude || []).map(playingNameKey));
  const map = new Map();
  const src = (state._wantsSrc = new Map());
  // Older proxy slots predate _wantedAt. Index each deck's journal only once.
  const journals = new Map();
  function wantedSince({card, deck}) {
    if (card._wantedAt) return card._wantedAt;
    if (!journals.has(deck)) {
      const dates = new Map();
      for (const change of deck.changelog || []) {
        if (change?.undone || !change?.ts) continue;
        if (!['add','addMaybe','addSide','admiral','partner'].includes(change.type) &&
            !(change.type === 'bulk' && change.name?.startsWith('Added '))) continue;
        const key = playingNameKey(change.card?.name || change.name || '');
        if (!dates.has(key)) dates.set(key, change.ts);
      }
      journals.set(deck, dates);
    }
    return journals.get(deck).get(playingNameKey(card.name)) || card.addedAt || deck.createdAt;
  }
  const take = (card, decks, qty, addedAt, manual = false) => {
    if (!card?.name || qty < 1 || isCollectionBasicLand(card)) return;
    const key = playingNameKey(card.name);
    // Deck proxies are always wanted; exclusions only apply to manual wants.
    if (manual && excluded.has(key)) return;
    if (!src.has(card.name) && (card.oracle_text != null || Array.isArray(card.card_faces)))
      src.set(card.name, card);
    const existing = map.get(key);
    if (existing) {
      existing.qty = Math.max(existing.qty, qty);
      existing.manual ||= manual;
      if (listId && manual || addedAt && (!existing.addedAt || addedAt < existing.addedAt))
        existing.addedAt = addedAt;
      for (const name of decks) if (!existing.decks.includes(name)) existing.decks.push(name);
      return;
    }
    const hit = state.priceCache[card.name];
    map.set(key, {
      name: card.name,
      img: card.img || cardImageMed(card),
      type_line: card.type_line || '',
      set: card.set || '',
      set_name: card.set_name || '',
      cn: String(card.cn || card.collector_number || ''),
      foil: !!(card.foil || card._foilPick),
      colors: card.colors || card.color_identity || [],
      rarity: card.rarity || '',
      border_color: card.border_color || '',
      qty,
      eur:
        card.eur != null
          ? card.eur
          : hit && typeof hit.v === 'number'
            ? hit.v
            : brItemEur({ name: card.name }),
      decks,
      manual,
      addedAt,
      _wantOrder: map.size,
    });
  };
  for (const [key, entry] of playingDeckDemand()) {
    const missing = folder === '__proxies__' ? 0 : Math.max(0, entry.physical.length - (owned.get(key) || 0));
    const proxies = entry.proxies.filter(({ card }) => !card._wantsDismissed);
    const sources = proxies.concat(missing ? entry.physical : []);
    const decks = Array.from(new Set(sources.map(({ deck }) => deck.name || 'Untitled deck')));
    const dates = sources.map(wantedSince).map(value => new Date(value).getTime()).filter(time => time > 0);
    take(sources[0]?.card || entry.card, decks, missing + proxies.length, dates.length ? Math.min(...dates) : null);
  }
  if (folder === '__proxies__') return Array.from(map.values());
  const members = new Set();
  for (const card of state.collection.wantsManual || []) {
    if (listId && card.listIds?.includes(listId)) members.add(playingNameKey(card.name));
    if (card.extraCopy || !(owned.get(playingNameKey(card.name)) > 0))
      take(card, [], card.qty || 1, (listId && card.listAddedAt?.[listId]) || card.addedAt, true);
  }
  return Array.from(map.values()).filter(card => !listId || members.has(playingNameKey(card.name)));
}

function collectionAdvancedPanelHtml() {
  const f = state.colFilter;
  const sets = Array.from(
    new Map(collectionTrackedItems().map((it) => [it.set, it.set_name || it.set])).entries(),
  ).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const setOpts = [{ v: '', l: 'All sets' }].concat(
    sets.map(([code, name]) => ({ v: code, l: escapeHtml(name || code || ''), icons: setIconHtml(code) })),
  );
  const colorOrder = ['W', 'U', 'B', 'R', 'G', 'C'];
  return /* HTML */ `<div class="adv-panel" id="colAdvBox">
    <div id="colAdvPanel" style="display:flex;flex-direction:column;">
      <div class="adv-row">
        <label>Name</label
        ><input
          id="colFq"
          class="col-filter-input"
          placeholder="Card name…"
          value="${escapeHtml(f.q)}"
        />
      </div>
      <div class="adv-row">
        <label>Set</label>${cselectHtml('colSet', setOpts, f.set, 'All sets', { search: 'trigger' })}
      </div>
      <div class="adv-row">
        <label>Type</label
        ><input
          id="colTypeText"
          class="col-filter-input"
          placeholder="e.g. Dragon, Equipment"
          value="${escapeHtml(f.type)}"
        />
      </div>
      <div class="adv-row">
        <label>Colors</label>
        <div class="color-check-row">
          ${colorOrder.map((c) => `<label class="ccheck"><input type="checkbox" data-colcolor="${c}" ${f.colors[c] ? 'checked' : ''}><span class="mana-check">${manaIconSvg(c, 26)}</span></label>`).join('')}
        </div>
        <div class="adv-sub" style="max-width:220px;">
          ${cselectHtml(
            'colCM',
            [
              { v: 'all', l: 'Must have all selected' },
              { v: 'exact', l: 'Exactly these colors' },
              { v: 'atmost', l: 'At most these colors' },
            ],
            f.colorMode,
            'Match mode',
          )}
        </div>
      </div>
      <div class="adv-row">
        <label>Rarity</label>
        ${rarityFiltersHtml('colrarity', f.rarity)}
      </div>
      <div class="adv-row">
        <label>${trS('Format')}</label
        >${cselectHtml('colLegal', [{ v: '', l: trS('All cards') }].concat(SEARCH_FORMATS.map(([v, l]) => ({ v, l }))), colLegalFmt(f), trS('All cards'))}
      </div>
      <div class="adv-row"><label>Price</label>${priceSliderHtml('colPr', f.eurMin, f.eurMax)}</div>
    </div>
  </div>`;
}

function wantsTileHtml(it, showAlerts, readOnly = false, friendWants = false) {
  if (!readOnly && it.decks?.length) it = { ...it, ..._printPrefs()['wants|' + it.name] };
  const name = escapeHtml(it.name).replace(/"/g, '&quot;');
  const qty = Number(it.qty) || 1;
  const badge = friendWants
    ? `<span class="pg-want-qty" aria-hidden="true">${ICONS.decks}${qty}</span>`
    : `<span class="vg-qty">×${qty}</span>`;
  const selected = !readOnly && state.wantSel?.has(playingNameKey(it.name));
  const tag = readOnly ? 'button' : 'div';
  const attrs = readOnly ? 'type="button"' : `data-wn="${name}" tabindex="0" role="group"`;
  const available = readOnly && it.available;
  const detail = readOnly ? (it.foil ? 'Foil' : '') :
    (it.eur != null ? `<span class="wi-eur">€${it.eur.toFixed(2)}</span>` : '') + wantInLabel(it);
  return `<${tag} class="sr-tile col-tile want-tile${selected ? ' csel' : ''}" ${attrs}
    aria-label="${name}${friendWants ? ', '+qty+' wanted'+(it.foil ? ', foil' : '') : ''}${selected ? ', selected' : ''}${available ? ', spare copy in your collection' : ''}">
    <div class="want-img">
      <img loading="lazy" decoding="async" class="${it.border_color === 'white' ? 'wb-card' : ''}" ${it.img ? `src="${escapeHtml(it.img)}"` : ''} alt="${name}">
      ${qty > 1 ? badge : ''}
      ${showAlerts ? pwPillHtml(it.name) : ''}
      ${available ? '<span class="pg-spare" aria-hidden="true">✓</span>' : ''}
    </div>
    ${friendWants ? '' : `<div class="col-tile-info"><div class="l1"${readOnly ? ` data-qty="${qty}"` : ''}>${name}</div>
      ${detail ? `<div class="l2 want-in">${detail}</div>` : ''}
    </div>`}
    ${selected ? '<span class="csel-mark">✓</span>' : ''}
  </${tag}>`;
}

function collectionPageHtml() {
  const f = state.colFilter;
  const wantsMode = isWantFolder(f.binder);
  const showAlerts = wantsMode && wantsNoticeSettings().enabled;
  const playingMode = f.binder === '__playing__';
  const _colLegalCodes = new Set();
  const items = wantsMode
    ? computeWants(f.binder).filter((it) => colMatch(it, _colLegalCodes))
    : colFilteredItems();
  if (wantsMode) pruneWantsSelection(items);
  else state.wantSel = null;
  const sortChoice = collectionSortChoice();
  const _idxOf = new Map(state.collection.items.map((x, i) => [x, i]));
  const itemIndex = (item) => _idxOf.get(item._collectionItem || item);
  collectionGridView = { grids: [], items, itemIndex };
  const showBinder = (!f.binder && colFilterActive()) || f.binder === '__all__';
  const binders = showBinder
    ? new Map(state.collection.binders.map((binder) => [binder.id, binder.name]))
    : null;
  const binderIcon = showBinder ? inlIco('binder', 13) : '';
  const valueItems = !f.binder && !colFilterActive() ? state.collection.items : items;
  const totalEur = collectionTotalValue(valueItems);
  recordCollectionTotal(
    valueItems === state.collection.items || (f.binder === '__all__' && !colFilterActive())
      ? totalEur
      : collectionTotalValue(state.collection.items),
  );
  if (!colFilterActive())
    notePrice(
      collectionValueKey(),
      totalEur,
      true,
      wantsMode ? null : collectionTotalQuantity(valueItems),
    );
  const warning = `<div class="account-warning-slot">${accountWarningHtml()}</div>`;
  return /* HTML */ `<main
    class="collection-page${wantsMode ? ' wants-page' : ''}${wantsMode && state.wantSel?.size ? ' wants-selecting' : ''}"
  >
    ${f.binder ? '' : warning}
    <div class="searchbar page-searchbar collection-searchbar${f.binder ? ' sticky-searchbar' : ''}">
      <input
        id="colSearchQ"
        enterkeyhint="search"
        placeholder="${playingMode ? 'Search Playing…' : f.binder && f.binder !== '__all__' && !isWantFolder(f.binder) ? trS('Search this binder…') : trS('Search collection…')}"
        value="${escapeHtml(f.q || '')}"
        autocomplete="off"
      /><button
        type="button"
        class="ghost-btn search-tool"
        id="colChev"
        aria-label="Advanced collection filters"
        title="${trS('Advanced filters')}"
        aria-haspopup="dialog"
        aria-expanded="${state.colAdvOpen}"
      >
        ${ICONS.filter}
      </button>
      <button
        type="button"
        id="colSortBtn"
        class="ghost-btn search-tool${sortChoice.sort !== 'name' || sortChoice.sortDir !== 'asc' ? ' active' : ''}"
        aria-label="Sort collection"
        title="Sort"
        style="padding:0 11px;flex:none;"
      >
        ${SORT_ICON}
      </button>
    </div>
    ${f.binder ? warning : ''}
    <div id="colAdvSlot">${state.colAdvOpen ? advancedSearchScreenHtml() : ''}</div>
    ${wantsMode ? '<span class="sr-only" id="wantSelectionCount" role="status"></span>' : ''}
    ${f.binder || colFilterActive() ? '' : collectionBindersGridHtml()}
    ${!f.binder && !colFilterActive() ? collectionSectionStart('Unsorted', 'Unsorted') : ''}
    ${f.binder ? `<button type="button" class="deck-fab" id="binderFab" aria-haspopup="dialog" title="${trS('Add cards to collection…')}">${ICONS.plus}</button>` : ''}
    ${
      items.length
        ? colGridsHtml(items, sortChoice, (rows) =>
            collectionGridTiles(
              rows,
              (it) => {
                const art = it._collectionItem || it;
                return wantsMode
                  ? wantsTileHtml(it, showAlerts)
                  : `
      <button class="sr-tile col-tile ${!playingMode && state.colSel && state.colSel.has(itemIndex(it)) ? 'csel' : ''}" ${playingMode ? 'data-playing-ci' : 'data-ci'}="${itemIndex(it)}">
        <img loading="lazy" decoding="async" class="${art.border_color === 'white' ? 'wb-card' : ''}" src="${art.img}" alt="${escapeHtml(it.name)}">${it.qty > 1 ? `<span class="vg-qty">×${it.qty}</span>` : ''}${it.foil ? foilGlareHtml(it.id || [it.name, it.set, it.cn].join('|')) : ''}${!playingMode && state.colSel && state.colSel.has(itemIndex(it)) ? '<span class="csel-mark">✓</span>' : ''}
        <div class="col-tile-info">
          <div class="l1">${escapeHtml(it.name)}</div>
          ${playingMode ? `<div class="l2 playing-decks">In ${escapeHtml(it.decks.join(', '))}</div>` : ''}
          ${showBinder ? `<div class="l2 col-bnd">${binderIcon}${escapeHtml(it.binder ? binders.get(it.binder) || trS('Binder') : trS('No binder'))}</div>` : ''}
          <div class="l2" style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${collectionAddedLabel(art)}</span>${it.eur != null ? `<span style="color:var(--ink-text);font-family:'JetBrains Mono',monospace;flex:none;">€${(it.eur * it.qty).toFixed(2)}</span>` : ''}</div>
        </div>
      </button>`;
              },
              !wantsMode,
            ),
          )
        : `<div class="empty-note" style="margin-top:20px;">${playingMode ? (colFilterActive() ? 'Nothing matches these filters.' : 'Owned cards used in your decks appear here. Proxies appear in Wants.') : wantsMode ? (colFilterActive() ? 'Nothing matches these filters.' : f.binder === '__proxies__' ? 'Deck proxies will appear here.' : 'Use + to add cards to this want list.') : !f.binder && !colFilterActive() ? 'Cards without a binder appear here.' : collectionTrackedItems().length ? 'Nothing matches these filters.' : 'Your collection is empty. Search above, or use "Add to collection" on any card in the app.'}</div>`
    }
    ${!f.binder && !colFilterActive() ? '</div></section>' : ''}
    ${
      state.colSel && state.colSel.size
        ? `<button class="deck-fab col-sel-fab" id="colSelFab" title="Selected cards">${selFabLabel(collectionSelectedQuantity())}</button>`
        : ''
    }
  </main>`;
}

/* Shared Scryfall art-crop helper, also used by Inspiration. */
function artCropFrom(img) {
  // Scryfall image paths swap format in-place: …/normal/… → …/art_crop/…
  return img ? String(img).replace('/normal/', '/art_crop/').replace('/large/', '/art_crop/') : img;
}

function wireCollectionPage() {
  const page = document.querySelector('.collection-page');
  wireCollectionGrids(page);
  wireLibraryTileImages();
  document.getElementById('colSortBtn')?.addEventListener('click', (event) => {
    event.stopPropagation();
    openCollectionSortMenu(event.currentTarget);
  });
  wireBinderGroups();
  requestAnimationFrame(() => requestAnimationFrame(fitColTileHeight));
  document.querySelectorAll('[data-brinfo]').forEach((btn) => {
    const stop = (e) => e.stopPropagation();
    btn.addEventListener('pointerdown', stop);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const b = state.collection.binders.find((x) => x.id === btn.dataset.brinfo);
      if (b) toast(binderRulesList(b));
    });
  });
  document.querySelectorAll('[data-binderopen]').forEach((t) => {
    const id = t.dataset.binderopen;
    wireLibraryTile(t, () => openBinderMenu(t, id), () => openBinderIn(id), !!wantListId(id));
  });
  document.getElementById('colBackBtn')?.addEventListener('click', () => history.back());
  document.getElementById('tradeBtn')?.addEventListener('click', () => switchPage('trade'));
  document.getElementById('wantsExport')?.addEventListener('click', openCardmarketExport);
  document.getElementById('collectionStatsBtn')?.addEventListener('click', openCollectionStats);
  document.getElementById('binderSettingsBtn')?.addEventListener('click', () => {
    const binder = state.collection.binders.find((b) => b.id === state.colFilter.binder);
    if (binder) openBinderRules(binder, false);
  });
  document.getElementById('binderFab')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const bid = state.colFilter.binder;
    if (isWantFolder(bid) && state.wantSel?.size) {
      openWantsSelectionMenu(e.currentTarget);
      return;
    }
    if (isWantFolder(bid)) {
      openFabMenu([
        ...(bid === '__proxies__' ? [] : [
          ['bfAddCard', mIco('search') + 'Add card', openCollectionCardSearch],
          ['bfImport', mIco('file') + 'Import cards', () => openCollectionImport(bid)],
        ]),
        ['bfCardmarket', ICONS.copy + 'Export to Cardmarket', openCardmarketExport],
      ], e.currentTarget);
      return;
    }
    if (bid === '__playing__') {
      openFabMenu(
        [
          [
            'bfScanCards',
            `<span class="ib">${SCANNER_ICON}</span>Scan deck`,
            () => openCardScanner({ mode: 'deck' }),
          ],
          [
            'bfAddCard',
            `<span class="ib">${ICONS.search}</span>Add card to deck`,
            () => switchPage('search'),
          ],
        ],
        e.currentTarget,
      );
      return;
    }
    openFabMenu(
      [
        [
          'bfScanCards',
          `<span class="ib">${SCANNER_ICON}</span>Scan cards`,
          () => openCardScanner({ binder: bid }),
        ],
        [
          'bfAddCard',
          `<span class="ib">${ICONS.search}</span>${trS('Add card')}`,
          openCollectionCardSearch,
        ],
        ['bfImport', mIco('file') + trS('Import'), () => openCollectionImport(bid)],
      ],
      e.currentTarget,
    );
  });
  document.getElementById('colFab')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openFabMenu(
      [
        ['fabScanCards', `<span class="ib">${SCANNER_ICON}</span>Scan cards`, openCardScanner],
        [
          'fabAddCard',
          `<span class="ib">${ICONS.search}</span>${trS('Add card')}`,
          openCollectionCardSearch,
        ],
        ['fabAddWantList', mIco('heart') + 'New want list', () => editWantListName()],
        [
          'fabAddBinder',
          `<span class="ib">${ICONS.collection}</span>${trS('New binder')}`,
          () => {
            promptNewBinder(nb => {
              if (nb) {
                state.collection.binders.push(nb);
                saveCollection();
                openBinderIn(nb.id);
                openBinderRules(nb, true);
              }
            });
          },
        ],
        ['fabImport', mIco('file') + trS('Import'), () => openCollectionImport()],
      ].concat(
        ruledBinders().length
          ? [['fabResort', '↻ ' + 'Re-sort binders', () => binderResort()]]
          : [],
      ),
      e.currentTarget,
    );
  });
  document
    .getElementById('colChev')
    ?.addEventListener('click', () => openAdvancedSearch('collection'));
  _csHandlers['colSet'] = (v) => {
    state.colFilter.set = v;
    csRerender();
  };
  _csHandlers['colCM'] = (v) => {
    state.colFilter.colorMode = v;
    csRerender();
  };
  _csHandlers['colLegal'] = (v) => {
    state.colFilter.legal = v;
    if (isConstructedFmt(v)) {
      try {
        ensureFmtBans(v);
      } catch (e) {}
    }
    csRerender();
  };
  wireCSelects();
  document.querySelectorAll('[data-colcolor]').forEach((chk) =>
    chk.addEventListener('change', () => {
      state.colFilter.colors[chk.dataset.colcolor] = chk.checked;
    }),
  );
  document.querySelectorAll('[data-colrarity]').forEach((chk) =>
    chk.addEventListener('change', () => {
      state.colFilter.rarity[chk.dataset.colrarity] = chk.checked;
    }),
  );
  wirePriceSlider('colPr', (mn, mx) => {
    state.colFilter.eurMin = mn;
    state.colFilter.eurMax = mx;
  });
  document.getElementById('colFq')?.addEventListener('input', (e) => {
    state.colFilter.q = e.target.value;
    const top = document.getElementById('colSearchQ');
    if (top) top.value = e.target.value;
  });
  document.getElementById('colTypeText')?.addEventListener('input', (e) => {
    state.colFilter.type = e.target.value;
  });
  if (state.colAdvOpen) wireAdvancedPanel();
  wireWantsSelection();
  // The top box searches WHAT YOU OWN — the whole collection, or just the
  // open binder (the filter chain already scopes by binder). Instant while
  // typing; adding cards moved to the ＋ button.
  {
    const colQ = document.getElementById('colSearchQ');
    let cqT = null;
    const applyColQ = () => {
      state.colFilter.q = colQ ? colQ.value : '';
      const y = pageScroller().scrollTop;
      render();
      pageScroller().scrollTo(0, y);
      const el = document.getElementById('colSearchQ');
      if (el) {
        el.focus();
        const v = el.value;
        el.value = '';
        el.value = v;
      }
    };
    colQ?.addEventListener('input', () => {
      clearTimeout(cqT);
      cqT = setTimeout(applyColQ, 300);
    });
    colQ?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        clearTimeout(cqT);
        applyColQ();
      }
    });
  }

  // Long-press selects a card; once anything is selected, every further tap
  // (long or short) toggles selection instead of opening the card. The last
  // deselection exits selection mode. Wants tiles keep their own handler.
  // Toggling mutates the DOM in place — a full re-render per tap made
  // selection visibly lag behind the finger.
  // The selection counts CARDS (quantities summed), matching the header's
  // "N cards" — a ×2 stack selected counts as 2, not 1.
  const view = collectionGridView;
  const colSelQty = () => collectionSelectedQuantity(view);
  const wireColSelFab = (fab) => {
    fab.addEventListener('click', (e) => {
      const anchor = e.currentTarget;
      if (!state.colSel || !state.colSel.size) return;
      openColSelMenu(anchor);
    });
  };
  const updateColSelFab = () => {
    let fab = document.getElementById('colSelFab');
    const n = state.colSel ? state.colSel.size : 0;
    if (!n) {
      fab?.remove();
      return;
    }
    if (!fab) {
      fab = document.createElement('button');
      fab.className = 'deck-fab col-sel-fab';
      fab.id = 'colSelFab';
      fab.title = 'Selected cards';
      (document.querySelector('main') || document.body).appendChild(fab);
      wireColSelFab(fab);
    }
    fab.innerHTML = selFabLabel(colSelQty());
  };
  const colToggleSel = (ci, tile) => {
    state.colRangeAnchor = ci;
    if (!state.colSel) state.colSel = new Set();
    const on = !state.colSel.has(ci);
    if (on) state.colSel.add(ci);
    else state.colSel.delete(ci);
    if (!state.colSel.size) state.colSel = null;
    if (tile) {
      tile.classList.toggle('csel', on);
      const mark = tile.querySelector('.csel-mark');
      if (on && !mark) {
        const m = document.createElement('span');
        m.className = 'csel-mark';
        m.textContent = '✓';
        tile.appendChild(m);
      }
      if (!on && mark) mark.remove();
    }
    updateColSelFab();
  };
  page._toggleCollectionCard = (tile) => colToggleSel(Number(tile.dataset.ci), tile);
  let longPress;
  let pressedTile;
  let selectedByHold;
  const stopPress = () => clearTimeout(longPress);
  page.addEventListener('pointerdown', (event) => {
    stopPress();
    selectedByHold = null;
    pressedTile = event.target.closest('[data-ci]');
    if (!pressedTile || event.button !== 0) return;
    const tile = pressedTile;
    longPress = setTimeout(() => {
      if (!tile.isConnected) return;
      selectedByHold = tile;
      try {
        navigator.vibrate?.(8);
      } catch (e) {}
      colToggleSel(Number(tile.dataset.ci), tile);
    }, 480);
  });
  page.addEventListener('pointerout', (event) => {
    if (pressedTile?.contains(event.target) && !pressedTile.contains(event.relatedTarget))
      stopPress();
  });
  page.addEventListener('pointerup', stopPress);
  page.addEventListener('pointercancel', stopPress);
  page.addEventListener('contextmenu', (event) => {
    if (event.target.closest('[data-ci]')) event.preventDefault();
  });
  page.addEventListener('click', (event) => {
    const tile = event.target.closest('[data-ci], [data-playing-ci]');
    if (!tile) return;
    if (selectedByHold === tile) {
      selectedByHold = null;
      event.preventDefault();
      return;
    }
    if (tile.dataset.ci != null && isDesk() && event.shiftKey) {
      const target = Number(tile.dataset.ci);
      const indices = collectionGridIndices({ visible: true });
      const selected = (state.colSel ||= new Set());
      const anchor = selected.has(state.colRangeAnchor)
        ? state.colRangeAnchor
        : selected.values().next().value;
      for (const i of inclusiveRange(indices, anchor, target)) selected.add(i);
      state.colRangeAnchor = target;
      render();
      return;
    }
    if (tile.dataset.ci != null && state.colSel?.size) {
      colToggleSel(Number(tile.dataset.ci), tile);
      return;
    }
    openCollectionCard(
      Number(tile.dataset.ci ?? tile.dataset.playingCi),
      collectionGridIndices({ visible: true }),
    );
  });
  const sf = document.getElementById('colSelFab');
  if (sf) wireColSelFab(sf);
  function openColSelMenu(anchor) {
    const n = colSelQty();
    const selectAll = {
      label: `<span class="ib">${ICONS.selectAll}</span>` + trS('Select all'),
      fn: () => {
        state.colSel = new Set(collectionGridIndices());
        const y = pageScroller().scrollTop;
        render();
        pageScroller().scrollTo(0, y);
      },
    };
    const binder = {
      label: mIco('binder') + trS('Add to binder…'),
      fn: () => {
        const selected = collectionSelectedRows();
        const locations = new Set(selected.map(({item}) => item.binder || ''));
        openBinderPicker(
          anchor, selected.length === 1 ? selected[0].item.name : n + ' cards',
          locations.size === 1 ? [...locations][0] : undefined,
          (bid) => {
            collectionSelectedRows().forEach(({ item, qty }) =>
              collectionMoveCopies(item, qty, bid),
            );
            state.colSel = null;
            saveCollection();
            toast(trS('Moved.'));
            render();
          },
        );
      },
    };
    const deck = {
      label: ICONS.decks + trS('Add to deck…'),
      fn: async () => {
        const selection = state.colSel;
        const cards = await Promise.all(collectionSelectedRows().map(async ({item}) => {
          const card = await bulkCardByName(item.name).catch(() => null);
          return {
            ...card, ...colSlimCard(item),
            type_line: card?.type_line || item.type_line,
            color_identity: card?.color_identity ?? item.colors,
            legalities: card?.legalities || { commander:item.legal_cmd, standard:item.legal_std },
          };
        }));
        if (state.colSel === selection && cards.length) openMultiDeckChooser(cards, colSelClear, false, true);
      },
    };
    const trade = {
      label: ICONS.trade + 'Add to trade',
      fn: () => {
        if (addInventoryToTrade('b', collectionSelectedRows())) colSelClear();
      },
    };
    const remove = {
      label: mIco('trash') + trS('Remove from collection'),
      danger: true,
      fn: () => {
        const q = 'Remove ' + n + ' card' + (n === 1 ? '' : 's') + ' from your collection?';
        openInAppConfirm(
          q,
          (ok) => {
            if (!ok) return;
            const removed = new Set();
            collectionSelectedRows().forEach(({ item, qty }) => {
              item.qty = Math.max(0, Number(item.qty ?? 1) - qty);
              if (!item.qty) removed.add(item);
            });
            state.collection.items = state.collection.items.filter(
              (item) => !removed.has(item),
            );
            state.colSel = null;
            saveCollection();
            render();
          },
          { danger: true, ok: trS('Delete') },
        );
      },
    };
    const deselect = {
      label: `<span class="ib">${ICONS.close}</span>` + trS('Deselect all'),
      fn: () => colSelClear(),
    };
    const wants = selectionWantActions(anchor, collectionSelectedRows().map(({item}) => colSlimCard(item)), colSelClear, 'Add to Wants…');
    // The speed dial renders from the + button upwards.
    openFabMenu(
      [remove, trade, ...wants, binder, deck, deselect, selectAll],
      anchor,
      { label: 'Selected cards', closeLabel: 'Close selection menu' },
    );
  }
}
