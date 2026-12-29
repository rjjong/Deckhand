// ui / card-details

/* ---- read-only card info sheet ----
   Same details as the decklist card sheet (printing, price, Oracle text,
   rulings) for cards tapped anywhere outside a deck — search results, browse,
   inspiration. Offers an add button instead of deck-editing actions. */
function cardDetailsPriceHtml() {
  return /* HTML */ `<button
    type="button"
    class="card-details-metric"
    id="csPrice"
    aria-label="Price trend and history"
  >
    <span class="card-details-metric-label">${trS('Trend')}</span>
    <span class="cp-val" data-card-price>…</span>
  </button>`;
}

function cardDetailsSaltHtml() {
  return /* HTML */ `<button
    type="button"
    class="card-details-metric"
    id="csSaltRow"
    aria-label="Salt score"
    disabled
  >
    <span class="card-details-metric-label">${trS('Salt')}</span>
    <span class="cp-val" data-saltseat>—</span>
  </button>`;
}

function wireCardDetailsNav(el, card) {
  wireOverlayNav(el);
  el.querySelector('#csPrice')?.addEventListener('click', () => openPriceHistory(card));
  el.querySelector('#csSaltRow')?.addEventListener('click', openSaltiestOverlay);
}

function syncCardInfoCollectionPool(el, opts, collectionItem, card) {
  if (!opts.colItems) return;
  const inventory = new Set(state.collection.items);
  const live = opts.colItems.filter((item) => item === collectionItem || inventory.has(item));
  if (live.length === opts.colItems.length) return;
  openCardInfo(
    card,
    { ...opts, colItems: live, _replace: true, _ppApplied: true },
    {
      scrollTop: el.querySelector('main').scrollTop,
    },
  );
}

function openCardInfo(card, opts, { scrollTop = null } = {}) {
  if (!opts?._replace && cancelPrintingForCard(() => openCardInfo(card, opts))) return;
  if (!cardPanelEnabled() && !opts?._replace && zoomTake(card)) return;
  _cardSheetGen++; // this render owns csPrice/csRulings from here on
  opts = opts || {};
  // A remembered printing upgrades the sheet to that exact printing — art,
  // set line, and price all agree. The original shows while it loads; the
  // sheet re-renders in place when the preferred one arrives.
  // A collection copy is a physical printing — never "upgrade" it to the
  // remembered one; that made the sheet disagree with the binder tile.
  if (!opts._ppApplied && !opts.readOnly && opts.colIdx == null) {
    // A friend's list supplies a printing ID but no set, rules or price.
    // Load that printing without changing the viewer's saved preference.
    const pp = opts.friendWants ? {id:card.id,f:card._foilPick} : printPrefFor(card);
    if (pp) {
      opts._ppApplied = true;
      // Generation guard: if the person swipes on before this arrives, a late
      // resolve must not flash the old card back onto the sheet.
      const myGen = _cardSheetGen;
      const lookup = pp.id
        ? sfFetch(SF_BASE + '/cards/' + pp.id).then(r => r.ok ? r.json() : null)
        : wantCardFor(card.name);
      lookup.then((full) => {
          if (
            full &&
            full.name === card.name &&
            _cardSheetGen === myGen &&
            !(opts.friendWants && activeFabMenu) &&
            document.getElementById('cardSheetOverlay')
          ) {
            // Pref records from before prices rode along lack .p — tiles then
            // wore this printing's art with the canonical printing's price.
            // The full card is in hand right here: refresh the record once.
            if (!opts.friendWants && pp.p == null && !pp.f) setPrintPref(full);
            openCardInfo(
              { ...full, _foilPick: !!pp.f },
              Object.assign({}, opts, { _replace: true }),
            );
          }
        })
        .catch(() => {});
    }
  }
  const colIdx = opts.colIdx != null ? opts.colIdx : null;
  const collectionItem =
    colIdx != null ? opts.collectionItem || state.collection.items[colIdx] : null;
  if (collectionItem) opts.collectionItem = collectionItem;
  if (collectionItem) card = { ...card, _foilPick: !!collectionItem.foil };
  else if (!card.proxy && requiredPrintingFoil(card)) card = { ...card, _foilPick: true };
  if (!opts.colItems && Array.isArray(opts.colPool))
    opts.colItems = opts.colPool.map((index) => state.collection.items[index]).filter(Boolean);
  state._colSheetIdx = collectionItem ? state.collection.items.indexOf(collectionItem) : null;
  // A sheet already up AND on top is a double-fired tap or swipe replace:
  // reuse it in place. But a sheet buried under another overlay (a reco or
  // Similar-cards page opened FROM it) means this tap opens a genuinely NEW
  // sheet above that overlay — the old one steps aside under a private id,
  // its stack entry re-bound to its own element, so each back press closes
  // exactly one layer in order: new sheet, then the reco page, then the
  // original sheet.
  const _existingSheet = reusableDialog('cardSheetOverlay');
  const _topOv = state.overlayStack.length
    ? state.overlayStack[state.overlayStack.length - 1].id
    : null;
  const _sheetOnTop = _topOv === 'cardInfo' || _topOv === 'cardSheet';
  if (opts._replace && !_existingSheet) opts._replace = false;
  if (!opts._replace && _existingSheet && _sheetOnTop) opts._replace = true;
  if (!opts._replace && _existingSheet && !_sheetOnTop) {
    window._sheetBgSeq = (window._sheetBgSeq || 0) + 1;
    _existingSheet.id = 'cardSheetOverlay_bg' + window._sheetBgSeq;
    // Its inner ids go too — with two sheets stacked, getElementById found
    // the HIDDEN one first: the new sheet's rulings wrote into an invisible
    // element and its buttons wired themselves to the wrong sheet (the
    // exact cure stacked Similar pages already received).
    _existingSheet.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    const bgEl = _existingSheet;
    const oldEntry = state.overlayStack
      .slice()
      .reverse()
      .find((e) => e.id === 'cardInfo' || e.id === 'cardSheet');
    if (oldEntry)
      oldEntry.closeFn = () => {
        try {
          bgEl.remove();
        } catch (e) {}
      };
  }
  if (!opts._replace) {
    const trigger = document.activeElement;
    pushOverlay('cardInfo', () => {
      closeCardDetailsSurface();
      syncCardPanelLayout();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    });
  }
  let el = reusableDialog('cardSheetOverlay');
  if (!el) {
    el = document.createElement('div');
    el.className = 'overlay card-details-page';
    el.id = 'cardSheetOverlay';
  }
  const opening = !el.isConnected;
  const panel = applyCardPanel(el, { kind: 'info', card, opts });
  el._collectionItem = collectionItem;
  // Append new sheets only. Reappending a live sheet restarts its entrance
  // animation; background updates must also stay beneath pages opened later.
  {
    if (!el.isConnected) document.body.appendChild(el);
    el.classList.toggle(
      'sheet-over-overlay',
      Array.from(
        document.querySelectorAll('body > .overlay:not(.swipe-leaving, .dialog-leaving)'),
      ).some((o) => o !== el),
    );
  }
  // Keep the originating deck through printing changes and card navigation.
  if (!opts.deckId && state.screen === 'decklist' && state.builderTab === 'inspiration')
    opts.deckId = state.activeDeckId;
  const pinned = opts.friendWants ? null : opts.deckId
    ? getDeck(opts.deckId)
    : state.searchPinnedDeckId && state.screen !== 'browse'
      ? getDeck(state.searchPinnedDeckId)
      : null;
  // Offer removal only for a main-deck copy at the copy limit.
  const alreadyRecommended = () => pinned && isDeckInspirationActive(pinned.id) &&
    playingDeckCards(pinned).some(c => edhNameKey(c.name) === edhNameKey(card.name));
  const pinnedHasCard = () => !!pinned && atCopyLimit(pinned, card);
  const focusedId = el.contains(document.activeElement) ? document.activeElement.id : '';
  el.classList.add('deck-card-overlay');
  el._playingDeckCopy = null;
  const carousel = cardInfoCarousel(el, card, opts, collectionItem);
  const image = infoCardImage(card, colIdx != null || opts.readOnly || opts.friendWants);
  const art = `<img class="${wbClass(card)}" src="${escapeHtml(image)}" id="ciImg" alt="${escapeHtml(card.name)}"
    draggable="false" style="width:100%;box-shadow:0 12px 30px rgba(0,0,0,0.4);cursor:pointer;">${dfcFlipHtml(card)}`;
  const countInHeading = panel && collectionItem && !opts.readOnly && !isCollectionBasicLand(card);
  const printing = printingSwitchHtml(colIdx != null ? 'ciPrint2' : 'ciPrint');
  const quantity = opts.readOnly ? '' : opts.friendWants && isDesk()
    ? deckCollectionSummaryHtml(card, printing)
    : cardCollectionQuantityHtml(card, printing, countInHeading);
  const reco = `<button type="button" class="ghost-btn" id="ciReco"><span class="ib">${ICONS.reco}</span>Inspiration</button>`;
  const similar = `<button type="button" class="ghost-btn" id="ciSimilar"><span class="ib">${ICONS.similar}</span>Similar cards</button>`;
  const share = `<button type="button" class="ghost-btn" id="ciShare"><span class="ib">${ICONS.share}</span>Share</button>`;
  const move = collectionItem
    ? `<button type="button" class="ghost-btn" id="ciMove"><span class="ib">${ICONS.decks}</span>Move to…</button>`
    : '';
  const discovery =
    opts.friendWants || pinned ||
    state.screen === 'search' ||
    state.screen === 'browse' ||
    state.overlayStack.some(({ id }) => ['reco', 'cardReco', 'metaDeck'].includes(id));
  const addButton = colIdx != null || opts.readOnly ? '' :
    `<button type="button" class="card-add-circle" id="ciAdd" aria-label="Add to…" title="Add to…"
      aria-haspopup="dialog" aria-expanded="false" ${!discovery && isBanned(card) ? 'disabled' : ''}>${ICONS.plus}</button>`;
  const wants =
    opts.wantName && (wantListId(state.colFilter.binder) || !playingWantsRequired(opts.wantName))
      ? `<button type="button" class="ghost-btn" id="ciWantRm">Remove from ${wantListId(state.colFilter.binder) ? 'list' : 'Wants'}</button>`
      : '';
  const trade =
    !opts.readOnly && (collectionItem || opts.wantName)
      ? `<button type="button" class="ghost-btn" id="ciTrade"><span class="ib">${ICONS.trade}</span>Add to trade</button>`
      : '';
  const offer = opts.tradeItem;
  const tradeInfo = offer ? `<div class="trade-print-review"><span>${escapeHtml([
    offer.set?.toUpperCase(),offer.cn && '#'+offer.cn,offer.foil?'Foil':'Nonfoil'
  ].filter(Boolean).join(' · '))}</span>${opts.changeTrade ? printingSwitchHtml('ciOfferPrint') : ''}</div>` : '';
  const rules = cardSheetRulesHtml(card);
  if (activeFabMenu && el.contains(activeFabMenu.anchor)) closeFabMenu({ immediate: true });
  el.innerHTML = compactCardHtml(card, {
    collectionItem,
    readOnly: opts.readOnly,
    art,
    quantity: countInHeading ? quantity : '',
    summary: tradeInfo + (countInHeading ? '' : quantity) + (opts.wantName ? '<div class="want-trade-friends" hidden></div>' : ''),
    addButton,
    options: move + (!opts.readOnly && (!discovery || !addButton) ? addToWantsButton(card) : '') + trade + share + similar + reco + wants,
    rules,
    neighbors: carousel.neighbors,
    panel,
  });
  wireCompactCard(el, carousel.neighbors, carousel.open, { opening });
  el.querySelector('#ciOfferPrint')?.addEventListener('click',()=>closeOverlayThen(()=>opts.changeTrade(offer)));
  if (opts.wantName) wireWantFriends(el.querySelector('.want-trade-friends'),opts.wantName);
  if (scrollTop != null) el.querySelector('main').scrollTop = scrollTop;
  focusCompactCard(el, focusedId);
  wireCardDetailsNav(el, card);
  wireCollectionCardLocations(el, card);
  document.getElementById('ciImg').addEventListener('click', () => showCardPreview(card, image));
  wireCardCollectionQuantity(el, card, {
    item: collectionItem,
    onChange(delta) {
      if (opts.wantName && delta > 0) fulfillPlayingProxy(opts.wantName);
      if (collectionItem) state._colSheetIdx = state.collection.items.indexOf(collectionItem);
      syncCardInfoCollectionPool(el, opts, collectionItem, card);
    },
  });
  el.querySelector('#ciTrade')?.addEventListener('click', () => {
    const side = collectionItem ? 'b' : 'a';
    const item = collectionItem || {
      ...slimForCollection(card),
      eur: printEur(card),
      foil: !!card._foilPick,
      cardmarketUrl: tradeCardmarketUrl(card),
    };
    addInventoryToTrade(side, [{ item, qty: 1 }], () =>
      closeOverlayThen(() => switchPage('trade')),
    );
  });
  el.querySelector('#ciMove')?.addEventListener('click', () => {
    const scrollTop = el.querySelector('main').scrollTop;
    openCollectionCardMove(card, collectionItem, (survivor) => {
      if (!el.isConnected || el._collectionItem !== collectionItem) return;
      const inventory = new Set(state.collection.items);
      const colItems = (opts.colItems || [collectionItem]).filter((item) => inventory.has(item));
      if (!colItems.includes(survivor)) colItems.unshift(survivor);
      if (state.screen === 'collection') render();
      openCardInfo(
        { ...card, ...colSlimCard(survivor) },
        {
          ...opts,
          colIdx: state.collection.items.indexOf(survivor),
          collectionItem: survivor,
          colItems,
          _replace: true,
          _ppApplied: true,
        },
        { scrollTop },
      );
    });
  });
  try {
    paintPendingArt();
  } catch (e) {}
  // 1.9: outside a deck, recommendations are about the card itself -- no
  // "which deck?" question first
  document.getElementById('ciReco')?.addEventListener('click', () => openCardReco(card, null));
  document.getElementById('ciPrint2')?.addEventListener('click', () => {
    setTimeout(
      () =>
        openPrintingGrid(
          card,
          (chosen) => {
            const it = changeCollectionPrinting(collectionItem, chosen);
            if (!it) return;
            const colItems = opts.colItems?.map((item) => item === collectionItem ? it : item);
            toast(
              `Now showing the ${chosen.set_name}${chosen._foilPick ? ' ✨ foil' : ''} printing.`,
            );
            openCardInfo(chosen, {
              ...opts,
              colIdx: state.collection.items.indexOf(it),
              collectionItem: it,
              colItems,
              _replace: true,
              _ppApplied: true,
            });
          },
          {
            onCustom: (custom) => {
              // 1.18: your own image dresses THIS copy only
              const it = currentCollectionStack(collectionItem);
              if (!it) return;
              it.img = custom.image_uris.normal;
              saveCollection();
              state._colDirty = true;
            },
          },
        ),
      40,
    );
  });
  document
    .getElementById('ciPrint')
    ?.addEventListener('click', () => openPrintingBrowse(card, opts));
  document.getElementById('ciSimilar')?.addEventListener('click', () => openCardReco(card, null, null, 'similar'));
  el.querySelector('#ciShare').addEventListener('click', () => {
    openTileMenu(el.querySelector('#deckCardOptions'), [
      { label: trS('Share image'), fn: () => shareCardImage(card) },
      { label: trS('Share link'), fn: () => shareCardLink(card) },
    ]);
  });
  wireAddToWants(el, card);
  document.getElementById('ciWantRm')?.addEventListener('click', () => {
    const nm = opts.wantName;
    if (!wantListId(state.colFilter.binder) && playingWantsRequired(nm)) return;
    dismissWantedCards([nm]);
    toast(nm + ' removed from ' + wantFolderTitle(state.colFilter.binder) + '.');
    if (state.screen === 'collection') render();
    openCardInfo(card, { ...opts, wantName:null, _replace:true }, {
      scrollTop: el.querySelector('main')?.scrollTop,
    });
  });
  el.querySelector('#ciAdd')?.addEventListener('click', ({ currentTarget }) => {
    if (!discovery) return openDeckPickPopup(card, 'main', opts.refreshFn, null, true);
    const choices = [];
    const add = (icon, label, fn) =>
      choices.push({ label: mIco(icon) + escapeHtml(label), fn, disabled: !fn });
    const basic = isCollectionBasicLand(card);
    if (opts.friendWants?.spare.has(card.name))
      add('trade', opts.friendWants.tradeLabel, () => opts.friendWants.offer(card.name));
    if (!pinned) {
      const pick = (proxy) => openDeckPickPopup(card, 'main', opts.refreshFn, null, false, proxy);
      add('decks', 'Add to deck…', () => pick(false));
      add('proxy', 'Proxy to deck…', () => pick(true));
      if (companionEligible(card))
        add('shield', 'Set as companion…', () => openDeckPickPopup(card, 'companion', opts.refreshFn));
    } else {
      const refresh = () => {
        if (isDeckInspirationActive(pinned.id) && state._inspRepaint) state._inspRepaint();
        else opts.refreshFn?.(card);
      };
      const addCopy = (proxy) => {
        if (addCardToDeckValidated(pinned, playingDeckCopy(card, proxy))) refresh();
      };
      if (companionEligible(card) && pinned.companion !== card.name)
        add('shield', 'Set as companion', () => {
          setDeckCompanion(pinned, card);
          refresh();
        });
      const reason = deckBlockReason(card, pinned) || (alreadyRecommended() ? 'Already in deck' : '');
      if (reason) add('decks', reason);
      else if (pinnedHasCard()) {
        add('decks', 'Remove from ' + pinned.name, () => {
          const i = pinned.cards.findIndex((x) => x.name === card.name);
          if (i < 0) return;
          const [rm] = pinned.cards.splice(i, 1);
          logDeckChange(pinned, { type: 'remove', name: rm.name, card: rm });
          toast(`${rm.name} removed from ${pinned.name}.`);
          scheduleSave(pinned);
          refresh();
        });
      } else {
        if (!pinned.virtual) add('decks', 'Add to ' + pinned.name, () => addCopy(false));
        add('proxy', 'Proxy to ' + pinned.name, () => addCopy(true));
      }
    }
    if (pinned && state.screen === 'search' && state.searchPinnedDeckId === pinned.id) {
      if (state.decksIndex.some(d => d.id !== pinned.id))
        add('decks', 'Other decks…', () => openDeckPickPopup(card, 'other', opts.refreshFn));
    } else if (!basic) {
      add('collection', 'Add to collection…', () => openAddToCollection(card));
      add('heart', 'Add to Wants', () => chooseWantList(currentTarget, [slimForCollection(card, true)]));
    }
    openFabMenu(choices.reverse(), currentTarget, { startAtTop: true });
  });
  if (opts.readOnly) el.querySelector('#ciTags')?.remove();
  else wireCompactCardTags(el.querySelector('#ciTags'), null, card);
  loadRulings(card);
  loadCardPrice(card);
}

function infoCardImage(card, exactPrinting) {
  return exactPrinting
    ? cardImageLargeRaw(card) || cardImageMedRaw(card)
    : cardImageLarge(card) || cardImageMed(card);
}

function cardInfoCarousel(el, card, opts, collectionItem) {
  let slots = [];
  let position = -1;
  let open;
  const context = el._cardPanelContext;
  const active = () =>
    el.isConnected &&
    el._cardPanelContext === context &&
    ['cardInfo', 'cardSheet'].includes(state.overlayStack.at(-1)?.id);
  const display = (nextCard, extra) => {
    if (active()) openCardInfo(nextCard, { ...opts, ...extra, _replace: true, _ppApplied: false });
  };
  const pool = opts.pool;
  if (Array.isArray(pool)) {
    slots = pool.flatMap((entry, index) =>
      entry
        ? [
            {
              card: entry,
              index,
              image: infoCardImage(entry, opts.readOnly || opts.friendWants),
            },
          ]
        : [],
    );
    position = slots.findIndex(
      (slot) => slot.index === opts.poolIdx && slot.card.name === card.name,
    );
    if (position < 0)
      position = slots.findIndex(
        (slot) => slot.card === card || (card.id && slot.card.id === card.id),
      );
    if (position < 0) position = slots.findIndex((slot) => slot.card.name === card.name);
    open = (slot) => display(opts.friendWants ? cardWithLocalText(slot.card) : slot.card, { poolIdx: slot.index });
  } else if (Array.isArray(opts.tradeItems)) {
    slots = opts.tradeItems.map(item => ({ item, image: item.img || '' }));
    position = slots.findIndex(slot => slot.item === opts.tradeItem);
    open = slot => display(colSlimCard(slot.item), { tradeItem: slot.item });
  } else if (Array.isArray(opts.wantPool)) {
    slots = opts.wantPool.map((name) => {
      const cached = state._wantsSrc?.get(name);
      return { name, image: cached ? cardImageLarge(cached) || cardImageMed(cached) : '' };
    });
    position = slots.findIndex((slot) => slot.name === card.name);
    open = async (slot) => {
      const nextCard = await wantCardFor(slot.name);
      if (nextCard) display(nextCard, { wantName: slot.name });
    };
  } else if (Array.isArray(opts.colItems) && collectionItem) {
    const inventory = new Set(state.collection.items);
    slots = opts.colItems
      .filter((item) => item === collectionItem || inventory.has(item))
      .map((item) => ({ item, image: item.img || '' }));
    position = slots.findIndex((slot) => slot.item === collectionItem);
    open = (slot) => {
      const offset = slots.indexOf(slot);
      const direction = offset < position ? -1 : 1;
      const indices = new Map(state.collection.items.map((item, index) => [item, index]));
      for (let index = offset; index >= 0 && index < slots.length; index += direction) {
        const target = indices.get(slots[index].item);
        if (target != null)
          return openCollectionCard(
            target,
            slots.map((entry) => indices.get(entry.item)).filter((entry) => entry != null),
          );
      }
    };
  }
  const neighbor = (index, direction) => {
    if (index < 0) return -1;
    const name = slots[index]?.card?.name;
    let next = index + direction;
    while (name && slots[next]?.card?.name === name) next += direction;
    return slots[next] ? next : -1;
  };
  const previous = neighbor(position, -1);
  const next = neighbor(position, 1);
  return {
    neighbors: {
      previous: slots[previous],
      next: slots[next],
      previousBeyond: slots[neighbor(previous, -1)],
      nextBeyond: slots[neighbor(next, 1)],
    },
    open: (slot) => (slot && active() ? open(slot) : undefined),
  };
}

/* Printing chooser for the read-only card sheet: not tied to any deck — the
   chosen printing simply becomes THE card on the sheet, so Add to a deck and
   Collection carry that exact printing onward. */
function openPrintingBrowse(card, opts) {
  openPrintingGrid(card, (chosen) => {
    if (opts?.wantName) changeWantedPrinting(opts.wantName, chosen);
    else setPrintPref(chosen);
    toast(`Now showing the ${chosen.set_name}${chosen._foilPick ? ' ✨ foil' : ''} printing.`);
    openCardInfo(chosen, Object.assign({}, opts || {}, { _replace: true, _ppApplied: true }));
  });
}
