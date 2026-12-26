// Desktop shortcuts operate on the clicked slot or inventory stack, never a
// previously opened card sheet or a different copy at the same index.
function openCardContextMenu(tile, event) {
  const actions = [];
  const screen = state.screen;
  const folder = state.colFilter?.binder;
  const deckId = state.activeDeckId;
  const current = () =>
    state.screen === screen &&
    (screen === 'collection' ? state.colFilter?.binder === folder : state.activeDeckId === deckId);
  function run(action) {
    if (!current()) return;
    if (cardPanelEnabled()) {
      activatePanelSide('right');
      if (
        ['cardInfo', 'cardSheet', 'printing', 'pricehist'].includes(state.overlayStack.at(-1)?.id)
      )
        return closeOverlayThen(() => run(action));
    }
    action();
  }
  const add = (icon, label, fn) =>
    actions.push({
      label: mIco(icon) + label,
      fn: () => run(fn),
      danger: icon === 'trash',
    });

  if (screen === 'decklist') {
    const deck = getDeck(deckId);
    const loc = tile.dataset.loc;
    const index = Number(tile.dataset.idx);
    const card = deck && deckSelectionCard(deck, loc, index);
    if (!card) return;
    const live = () =>
      current() && getDeck(deckId) === deck && deckSelectionCard(deck, loc, index) === card;
    const edit = (icon, label, action) =>
      add(icon, label, () => {
        if (!live()) return toast('This card has changed. Choose it again.');
        action();
      });
    if (deck.virtual || !isCollectionBasicLand(card)) {
      edit('proxy', card.proxy || deck.virtual ? 'Replace proxy' : 'Make proxy', () => {
        if (deck.virtual) return toast('This is a virtual deck. All cards must be proxies.');
        if (card.proxy) {
          const choices = deckConversionChoices(deck, [card]);
          if (choices.length) return chooseProxyReplacement(deck, card, choices, live);
        }
        setPlayingProxy(deck, card, !card.proxy);
        refreshDecklistBox(deck);
      });
    }
    edit('swap', 'Change printing', () => openPrintingPicker(deck, card, loc, index, true));
    edit('tag', 'Change tags', () => openCardTagPopup(deck, card, tile));
    const maybe = loc === 'maybe';
    edit(maybe ? 'decks' : 'maybe', maybe ? 'Return to mainboard' : 'Move to maybeboard', () => {
      if (!moveDeckCardBetweenBoards(deck, card, loc, index, maybe ? 'main' : 'maybe')) return;
      if (isCommandSlot(loc)) reconcilePartner(deck);
      scheduleSave(deck);
      refreshDecklistBox(deck);
    });
    edit('trash', 'Remove from deck', () => {
      // Playing is computed from owned copies. Removing only the deck slot
      // releases the physical copy and leaves proxies out of the collection.
      removePlayingDeckCopy(deck, card, { loc, index });
      if (isCommandSlot(loc)) reconcilePartner(deck);
      scheduleSave(deck);
      refreshDecklistBox(deck);
    });
  } else if (tile.hasAttribute('data-wn')) {
    const name = tile.dataset.wn;
    const withCard = async (fn) => {
      const card = await wantCardFor(name);
      if (!current()) return;
      if (!card) return toast('Card not found.');
      fn(card);
    };
    add('decks', 'Add to deck', () => withCard((card) => openDeckPickPopup(card, 'want', render)));
    add('collection', 'Add to collection', () => wantGotIt(name, true));
    add('swap', 'Change printing', () =>
      withCard((card) =>
        openPrintingGrid(
          card,
          (chosen) => {
            if (current()) changeWantedPrinting(name, chosen);
          },
          { fromMenu: true, noCustom: true },
        ),
      ),
    );
    const named = wantListId(folder);
    add('trash', named ? 'Remove from list' : 'Remove from Wants', () => {
      dismissWantedCards([name]);
      render();
    });
  } else {
    const item = state.collection.items[Number(tile.dataset.ci ?? tile.dataset.playingCi)];
    if (!item) return;
    const move = (type) => {
      const live = currentCollectionStack(item);
      if (live) openCollectionCardMove(colSlimCard(live), live, () => render(), type);
    };
    add('decks', 'Add to deck', () => move('deck'));
    add('binder', 'Move to binder', () => move('binder'));
    add('swap', 'Change printing', () =>
      openPrintingGrid(colSlimCard(item), (chosen) => changeCollectionPrinting(item, chosen), {
        fromMenu: true,
        noCustom: true,
      }),
    );
    add('trash', 'Remove from collection', () => {
      const live = currentCollectionStack(item);
      if (!live) return;
      const used = computePlaying().find((row) => row._collectionItem === live)?.qty || 0;
      const note =
        used >= (live.qty ?? 1) ? ' This copy is in Playing. A deck may need a proxy.' : '';
      openInAppConfirm(
        'Remove one copy of ' + live.name + ' from your collection?' + note,
        (ok) => {
          if (!ok || !current() || !state.collection.items.includes(live)) return;
          if ((live.qty ?? 1) > 1) live.qty--;
          else state.collection.items.splice(state.collection.items.indexOf(live), 1);
          saveCollection();
          render();
        },
        { danger: true, ok: 'Remove' },
      );
    });
  }
  openTileMenu(tile, actions, event);
}

function chooseProxyReplacement(deck, card, choices, live) {
  const el = document.createElement('div');
  el.className = 'deckpick-scrim';
  el.id = 'proxyReplacement';
  el.innerHTML = `<section class="deckpick" role="dialog" aria-modal="true" aria-labelledby="proxyReplaceTitle">
    <h4 id="proxyReplaceTitle">Use a collection copy?</h4>
    <p class="dp-sub">Choose a copy of ${escapeHtml(card.name)} to move into Playing.</p>
    <div class="deckpick-list">${choices
      .map(({ item, spare }, i) => {
        const place = item.binder ? brBinderName(item.binder) : 'Unsorted';
        const print = [
          item.set?.toUpperCase(),
          item.cn && '#' + item.cn,
          item.foil && 'Foil',
          item.cond,
        ]
          .filter(Boolean)
          .join(' ');
        return `<button class="dp-row" data-copy="${i}">${mIco('binder')}<span class="dp-txt">${escapeHtml(place)}
        <span class="dp-meta">${escapeHtml(print)} · ${spare} available</span></span></button>`;
      })
      .join('')}</div>
    <button class="dp-cancel">Cancel</button>
  </section>`;
  brSheetOpen(el, el.id);
  wireAppDialogKeys(el, closeTopOverlay);
  el.querySelector('.dp-row').focus();
  el.onclick = (event) => {
    if (event.target === el || event.target.closest('.dp-cancel')) return closeTopOverlay();
    const button = event.target.closest('[data-copy]');
    if (!button) return;
    const key = choices[button.dataset.copy].key;
    const row =
      live() &&
      !deck.virtual &&
      card.proxy &&
      deckConversionChoices(deck, [card]).find((choice) => choice.key === key);
    closeTopOverlay();
    if (!row) return toast('Available copies changed. Choose the card again.');
    assignOwnedPrinting(card, row.item);
    collectionMoveCopies(row.item, 1, null);
    saveCollection();
    scheduleSave(deck);
    refreshDecklistBox(deck);
  };
}
