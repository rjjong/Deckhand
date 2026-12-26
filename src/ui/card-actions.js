// ui / card-actions

/* ---- card action sheet: change printing / move to maybeboard / remove ---- */
/* A card saved inside a deck is stored slim -- no oracle text, no flavour --
   because 100 full cards per deck was megabytes of storage. Online the sheet
   fetches the rest; offline it did not, so the Oracle Text panel stayed
   empty. The phone's own database has every word of it, so take it there. */
function cardWithLocalText(card) {
  if (!card) return card;
  const hasText = !!card.oracle_text || (card.card_faces || []).some((f) => f.oracle_text);
  if (hasText) return card;
  let bc = null;
  try {
    if (_bulkIdx && _bulkIdx.byName)
      bc = _bulkIdx.byName.get(String(card.name || '').toLowerCase());
  } catch (e) {}
  if (!bc) {
    // Not loaded yet: fetch it and repaint the panel when it lands.
    if (!_bulkIdx && !_skIdxAsked) {
      _skIdxAsked = true;
      try {
        bulkIndexReady()
          .then(() => {
            try {
              repaintOracleBox();
              repaintSkeletons();
            } catch (e) {}
          })
          .catch(() => {});
      } catch (e) {}
    }
    return card;
  }
  const out = Object.assign({}, card);
  if (!out.oracle_text && bc.ot) out.oracle_text = bc.ot;
  if (!out.type_line && bc.tl) out.type_line = bc.tl;
  if (!out.mana_cost && bc.mc) out.mana_cost = bc.mc;
  if (out.power == null && bc.pw != null) out.power = bc.pw;
  if (out.toughness == null && bc.tg != null) out.toughness = bc.tg;
  if ((!out.card_faces || !out.card_faces.length) && bc.f && bc.f.length) {
    out.card_faces = bc.f.map((f) => ({
      name: f.name,
      mana_cost: f.mc || '',
      type_line: f.tl || '',
      oracle_text: f.ot || '',
      colors: (f.c || '').split('').filter(Boolean),
      power: f.pw,
      toughness: f.tg,
    }));
  }
  return out;
}

/* The open sheet's Oracle panel, redrawn once the database is in memory. */
function repaintOracleBox() {
  const box = document.getElementById('sheetOracle');
  if (!box || !box.dataset.cardname) return;
  let c = null;
  try {
    if (_bulkIdx && _bulkIdx.byName) c = _bulkIdx.byName.get(box.dataset.cardname.toLowerCase());
  } catch (e) {}
  if (!c) return;
  const full = bulkToCardish(c);
  if (full) box.innerHTML = oracleBlockHtml(full);
}

// Scryfall's symbol descriptions also define the keys in oracle-symbols.svg.
const oracleSymbolLabels = {
  "T": "tap this permanent",
  "Q": "untap this permanent",
  "E": "an energy counter",
  "P": "modal budget pawprint",
  "PW": "planeswalker",
  "CHAOS": "chaos",
  "A": "an acorn counter",
  "TK": "a ticket counter",
  "X": "X generic mana",
  "Y": "Y generic mana",
  "Z": "Z generic mana",
  "0": "zero mana",
  "½": "one-half generic mana",
  "1": "one generic mana",
  "2": "two generic mana",
  "3": "three generic mana",
  "4": "four generic mana",
  "5": "five generic mana",
  "6": "six generic mana",
  "7": "seven generic mana",
  "8": "eight generic mana",
  "9": "nine generic mana",
  "10": "ten generic mana",
  "11": "eleven generic mana",
  "12": "twelve generic mana",
  "13": "thirteen generic mana",
  "14": "fourteen generic mana",
  "15": "fifteen generic mana",
  "16": "sixteen generic mana",
  "17": "seventeen generic mana",
  "18": "eighteen generic mana",
  "19": "nineteen generic mana",
  "20": "twenty generic mana",
  "100": "one hundred generic mana",
  "1000000": "one million generic mana",
  "∞": "infinite generic mana",
  "W/U": "one white or blue mana",
  "W/B": "one white or black mana",
  "B/R": "one black or red mana",
  "B/G": "one black or green mana",
  "U/B": "one blue or black mana",
  "U/R": "one blue or red mana",
  "R/G": "one red or green mana",
  "R/W": "one red or white mana",
  "G/W": "one green or white mana",
  "G/U": "one green or blue mana",
  "B/G/P": "one black mana, one green mana, or 2 life",
  "B/R/P": "one black mana, one red mana, or 2 life",
  "G/U/P": "one green mana, one blue mana, or 2 life",
  "G/W/P": "one green mana, one white mana, or 2 life",
  "R/G/P": "one red mana, one green mana, or 2 life",
  "R/W/P": "one red mana, one white mana, or 2 life",
  "U/B/P": "one blue mana, one black mana, or 2 life",
  "U/R/P": "one blue mana, one red mana, or 2 life",
  "W/B/P": "one white mana, one black mana, or 2 life",
  "W/U/P": "one white mana, one blue mana, or 2 life",
  "C/W": "one colorless mana or one white mana",
  "C/U": "one colorless mana or one blue mana",
  "C/B": "one colorless mana or one black mana",
  "C/R": "one colorless mana or one red mana",
  "C/G": "one colorless mana or one green mana",
  "2/W": "two generic mana or one white mana",
  "2/U": "two generic mana or one blue mana",
  "2/B": "two generic mana or one black mana",
  "2/R": "two generic mana or one red mana",
  "2/G": "two generic mana or one green mana",
  "H": "one colored mana or two life",
  "W/P": "one white mana or two life",
  "U/P": "one blue mana or two life",
  "B/P": "one black mana or two life",
  "R/P": "one red mana or two life",
  "G/P": "one green mana or two life",
  "C/P": "one colorless mana or two life",
  "HW": "one-half white mana",
  "HR": "one-half red mana",
  "W": "one white mana",
  "U": "one blue mana",
  "B": "one black mana",
  "R": "one red mana",
  "G": "one green mana",
  "C": "one colorless mana",
  "S": "one snow mana",
  "L": "one mana from a legendary source",
  "D": "one potential land drop"
};

function oracleSymbolsHtml(text) {
  return escapeHtml(text).replace(/\{([A-Z0-9/½∞]+)\}/g, (token, key) => {
    if (!Object.hasOwn(oracleSymbolLabels, key)) return token;
    const label = escapeHtml(oracleSymbolLabels[key]);
    const id = key.replaceAll('/', '-');
    return `<svg class="oracle-symbol" role="img" aria-label="${label}"><title>${label}</title><use href="/assets/images/oracle-symbols.svg#pip-${id}"/></svg>`;
  });
}

function oracleBlockHtml(card) {
  card = cardWithLocalText(card);
  const faces = card.card_faces && card.card_faces.length ? card.card_faces : [card];
  return faces
    .map((f) => {
      const cost = f.mana_cost;
      const pt =
        f.power !== undefined && f.power !== null
          ? `${f.power}/${f.toughness}`
          : f.loyalty !== undefined && f.loyalty !== null
            ? `Loyalty ${f.loyalty}`
            : '';
      return /* HTML */ `<div class="oracle-face">
        <div class="oracle-head">
          <span class="oracle-name">${escapeHtml(f.name || card.name)}</span>
          ${cost ? `<span class="oracle-cost">${oracleSymbolsHtml(cost)}</span>` : ''}
        </div>
        <div class="oracle-type">${escapeHtml(f.type_line || '')}${pt ? ` · ${pt}` : ''}</div>
        ${f.oracle_text ? `<div class="oracle-text">${oracleSymbolsHtml(f.oracle_text)}</div>` : ''}
        ${f.flavor_text ? `<div class="oracle-flavor">${escapeHtml(f.flavor_text).replace(/\n/g, '<br>')}</div>` : ''}
      </div>`;
    })
    .join('');
}

function openCardActionSheet(d, card, loc, idx) {
  if (
    cancelPrintingForCard(() => {
      if (state.screen === 'decklist' && state.activeDeckId === d.id)
        openCardActionSheet(d, card, loc, idx);
    })
  )
    return;
  const panel = cardPanelEnabled();
  if (!panel && zoomTake(card)) return;
  if (panel) {
    state._zoomAt = null;
    state._csPopAt = null;
  }
  const trigger = document.activeElement;
  const close = () => {
    closeCardDetailsSurface();
    syncCardPanelLayout();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  };
  const top = state.overlayStack.at(-1);
  if (document.getElementById('cardSheetOverlay') && ['cardInfo', 'cardSheet'].includes(top?.id)) {
    top.id = 'cardSheet';
    top.closeFn = close;
  } else pushOverlay('cardSheet', close);
  renderCardSheet(d, card, loc, idx);
}

function cardDeckQuantityHtml(d, card, loc) {
  const leader = loc === 'admiral' || loc === 'partner';
  const count = leader ? 1 : copiesIn(deckBoard(d, loc), card.name);
  const label =
    loc === 'maybe' || loc === 'side' ? `In ${deckBoardName(loc).toLowerCase()}` : 'In deck';
  const limited = leader || !!deckBoardEntryError(d, card, loc);
  const remove = `<button type="button" id="csRemove" aria-label="Remove one from deck" title="Remove one from deck" ${count === 0 ? 'disabled' : ''}>${ICONS.minus}</button>`;
  const add = `<button type="button" id="csAddOne" aria-label="Add one to deck" title="Add one to deck" ${limited ? 'disabled' : ''}>${ICONS.plus}</button>`;
  return `<div class="deck-card-count" role="group" aria-label="${escapeHtml(label)}">
    ${remove}<strong data-deck-count aria-live="polite">${count}</strong>${add}
  </div>`;
}

function cardSheetRulesHtml(card) {
  return /* HTML */ ` <div class="detail-sec sel-text">
      <div class="detail-h">Oracle Text</div>
      <div id="sheetOracle" data-cardname="${escapeHtml(card.name || '')}">
        ${oracleBlockHtml(card)}
      </div>
    </div>
    <div class="detail-sec">
      <div class="detail-h">Legality</div>
      ${legalityBlockHtml(card)}
    </div>
    <div class="detail-sec sel-text">
      <div class="detail-h">Rulings</div>
      <div id="csRulings">
        <div class="status">
          <div class="spinner"></div>
          Loading rulings…
        </div>
      </div>
    </div>`;
}

function renderCardSheet(d, card, loc, idx, { scrollTop = null } = {}) {
  reconcilePlayingOwnership(d);
  _cardSheetGen++; // this render owns csPrice/csRulings from here on
  let el = reusableDialog('cardSheetOverlay');
  if (!el) {
    el = document.createElement('div');
    el.className = 'overlay card-details-page';
    el.id = 'cardSheetOverlay';
  }
  const opening = !el.isConnected;
  const panel = applyCardPanel(el, { kind: 'deck', deck: d, card, loc, idx });
  const focusedId = el.contains(document.activeElement) ? document.activeElement.id : '';
  el.classList.add('deck-card-overlay');
  el._collectionItem = null;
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
  const deckCopy = deckSelectionCard(d, loc, idx);
  el._playingDeckCopy = deckCopy;
  const reco = `<button class="ghost-btn" id="csReco"><span class="ib">${ICONS.reco}</span>Inspiration</button>`;
  const _sim = `<button class="ghost-btn" id="csSimilar" style="width:100%;"><span class="ib">${ICONS.similar}</span>${trS('Similar cards')}</button>`;
  const _shr = `<button class="ghost-btn" id="csShare" style="width:100%;"><span class="ib">${ICONS.share}</span>${trS('Share')}</button>`;
  const proxy =
    deckCopy && (d.virtual || !isCollectionBasicLand(deckCopy))
      ? `<label class="playing-proxy-option" for="csProxy">
          <input type="checkbox" id="csProxy"${deckCopy.proxy || d.virtual ? ' checked' : ''}${d.virtual ? ' aria-disabled="true"' : ''}>
          ${ICONS.proxy}<span>Proxy</span></label>`
      : '';
  let boardAction = '';
  const canCompanion = deckCopy && !isCommandSlot(loc) && companionEligible(deckCopy);
  const isCurrentCompanion = canCompanion && deckCompanion(d) === deckCopy;
  const companionAction = canCompanion
    ? `<button type="button" class="ghost-btn" id="csCompanion">${mIco('shield')}${isCurrentCompanion ? 'Remove companion' : 'Set as companion'}</button>`
    : '';
  let makeCommander = '';
  let addPartner = '';
  if (deckCopy && !isCommandSlot(loc)) {
    boardAction = ['main', 'side', 'maybe']
      .filter((to) => to !== loc && (to !== 'side' || sideboardEnabled(d)))
      .map((to) => {
        const id = { main: 'csToMain', side: 'csToSide', maybe: 'csToMaybe' }[to];
        const icon = to === 'side' ? ICONS.sideboard : to === 'maybe' ? ICONS.maybe : ICONS.decks;
        const label =
          to === 'main' ? 'Return to mainboard' : `Move to ${deckBoardName(to).toLowerCase()}`;
        return `<button class="ghost-btn" id="${id}" data-deck-move="${to}" type="button"><span class="ib">${icon}</span>${label}</button>`;
      })
      .join('');
    if (
      !deckIsConstructed(d) &&
      leaderFitsFormat(card, deckFormat(d)) &&
      !deckBlockReason(card, d, { commander: true })
    )
      makeCommander = `<button type="button" class="ghost-btn" id="csMakeCommander" style="width:100%;color:var(--ink-text);border-color:var(--scheme-accent);"><span class="ib" aria-hidden="true">${deckFormat(d) === 'commander' ? ICONS.shield : anchorSvg(18)}</span>Set as ${fmtName(d)}</button>`;
  } else if (deckCopy && loc === 'admiral' && !d.partner) {
    const ability = pairAbility(card);
    if (ability)
      addPartner = `<button class="ghost-btn" id="csAddPartner" style="width:100%;color:var(--ink-text);border-color:var(--scheme-accent);">＋ Add second ${fmtName(d)} (${escapeHtml(ability.label)})</button>`;
  }

  const image = cardImageLarge(card) || cardImageMed(card);
  const art = `<img class="${wbClass(card)}" src="${escapeHtml(image)}" id="dcImg"
    alt="${escapeHtml(card.name)}" draggable="false"
    style="width:100%;box-shadow:0 12px 30px rgba(0,0,0,0.4);cursor:pointer;">${dfcFlipHtml(card)}`;
  const neighbors = deckCardNeighbors(d, card, loc, idx);
  el.innerHTML = compactCardHtml(card, {
    art,
    quantity: cardDeckQuantityHtml(d, card, loc),
    options:
      (deckCopy ? boardAction + companionAction + makeCommander + (panel ? addPartner : '') : '') +
      addToWantsButton(card) +
      _shr +
      _sim +
      reco,
    summary: deckCollectionSummaryHtml(card, proxy + (deckCopy ? printingSwitchHtml('csChangePrinting') : '')),
    rules:
      cardSheetRulesHtml(card) +
      (addPartner && !panel
        ? `<div class="cs-actions-grid"><div class="card-editing-actions">${addPartner}</div></div>`
        : ''),
    neighbors,
    tagDeck: d,
    tagId: 'csTags',
    panel,
    backLabel: 'Back to deck',
  });
  wireCompactCard(el, neighbors, (slot) => renderCardSheet(d, slot.card, slot.loc, slot.idx), {
    opening,
  });
  if (scrollTop != null) el.querySelector('main').scrollTop = scrollTop;
  focusCompactCard(el, focusedId);
  wireCardDetailsNav(el, card);
  document
    .getElementById('dcImg')
    ?.addEventListener('click', () => showCardPreview(card, cardImageLarge(card)));
  wireCollectionCardLocations(el, card);
  el.querySelector('#csProxy')?.addEventListener('click', event => {
    if (!d.virtual) return;
    event.preventDefault();
    toast('This is a virtual deck. All cards must be proxies.');
  });
  el.querySelector('#csProxy')?.addEventListener('change', (event) => {
    if (d.virtual) return;
    setPlayingProxy(d, deckCopy, event.target.checked);
    renderCardSheet(d, deckCopy, loc, idx, { scrollTop: el.querySelector('main').scrollTop });
    refreshDecklistBox(d);
  });
  try {
    paintPendingArt();
  } catch (e) {}
  document
    .getElementById('csChangePrinting')
    ?.addEventListener('click', () => openPrintingPicker(d, card, loc, idx));
  document.getElementById('csSimilar')?.addEventListener('click', () => openCardReco(card, d, null, 'similar')); // 1.9: the deck's colours
  document.getElementById('csReco')?.addEventListener('click', () => openCardReco(card, d));
  wireAddToWants(el, card);
  el.querySelector('#csShare').addEventListener('click', () => {
    openTileMenu(el.querySelector('#deckCardOptions'), [
      { label: trS('Share image'), fn: () => shareCardImage(card) },
      { label: trS('Share link'), fn: () => shareCardLink(card) },
    ]);
  });
  wireCompactCardTags(el.querySelector('#csTags'), d, card);
  el.querySelectorAll('[data-deck-move]').forEach((button) => {
    button.addEventListener('click', () => {
      const to = button.dataset.deckMove;
      if (!moveDeckCardBetweenBoards(d, deckCopy, loc, idx, to)) return;
      scheduleSave(d);
      toast(`${card.name} moved to ${deckBoardName(to)}.`);
      closeTopOverlay();
      refreshDecklistBox(d);
    });
  });
  // Keep the sheet open and resolve a remaining copy after every edit. Indices
  // change when the final copy is removed or another card moves into its slot.
  const changeDeckQuantity = (delta) => {
    if (loc === 'admiral' || loc === 'partner') {
      if (delta > 0 || !deckCopy || d[loc] !== deckCopy) return;
      removePlayingDeckCopy(d, deckCopy, { loc });
      reconcilePartner(d);
      scheduleSave(d);
      refreshDecklistBox(d);
      // A partner may have taken the vacated command slot. Keep showing
      // the removed card, with its current main-deck count.
      renderCardSheet(d, card, 'main', d.cards.findIndex(c => c.name === card.name), {
        scrollTop: el.querySelector('main').scrollTop,
      });
      return;
    }
    const pool = deckBoard(d, loc);
    if (delta > 0) {
      if (deckBoardEntryError(d, card, loc)) return;
      const copy = playingDeckCopy(card);
      pool.push(copy);
      ensurePlayingOwnership(d, [copy]);
      logDeckChange(d, {
        type: loc === 'side' ? 'addSide' : loc === 'maybe' ? 'addMaybe' : 'add',
        name: card.name,
        card: copy,
      });
    } else {
      const target = pool.includes(deckCopy)
        ? pool.indexOf(deckCopy)
        : pool.findIndex((c) => c.name === card.name);
      if (target < 0) return;
      const [removed] = pool.splice(target, 1);
      logDeckChange(d, {
        type: loc === 'side' ? 'removeSide' : loc === 'maybe' ? 'removeMaybe' : 'remove',
        name: card.name,
        card: removed,
      });
    }
    scheduleSave(d);
    refreshDecklistBox(d);
    const remaining = pool.findIndex(
      (c) =>
        c.name === card.name && c.set === card.set && c.collector_number === card.collector_number,
    );
    const next = remaining >= 0 ? remaining : pool.findIndex((c) => c.name === card.name);
    renderCardSheet(d, next >= 0 ? pool[next] : card, loc, next, {
      scrollTop: el.querySelector('main').scrollTop,
    });
  };
  document.getElementById('csAddOne')?.addEventListener('click', () => changeDeckQuantity(1));
  document.getElementById('csRemove')?.addEventListener('click', () => changeDeckQuantity(-1));
  el.querySelector('#csCompanion')?.addEventListener('click', () => {
    closeOverlayThen(() => {
      if (!isCurrentCompanion) return setDeckCompanion(d, deckCopy);
      delete d.companion;
      scheduleSave(d);
      render();
    });
  });
  document.getElementById('csMakeCommander')?.addEventListener('click', () => {
    // Both the card list and command zone change, including partner eligibility.
    const arr = deckBoard(d, loc);
    if (deckCompanion(d) === deckCopy) delete d.companion;
    arr.splice(idx, 1);
    promoteToCommander(d, card);
    closeOverlayThen(() => render());
  });
  document.getElementById('csAddPartner')?.addEventListener('click', () => {
    closeOverlayThen(() => openPartnerSearch(d));
  });
  loadRulings(card);
  loadCardPrice(card);
}

/* Every render of a card sheet bumps this generation counter. Async loaders
   (price, rulings) capture the value when they start and drop their result if
   another card has taken the sheet in the meantime — with the serial Scryfall
   queue, several stale answers used to land one after another, each rewriting
   the CURRENT card's sections (flicker, and worse: another card's rulings). */
let _cardSheetGen = 0;

/* One printing, one price: when the card sheet has this printing's fresh
   price, the owned copies of that same printing take it too -- the tile and
   the sheet never disagree about the same card. */
function syncCollectionPrice(card, eur) {
  try {
    const items = collectionTrackedItems();
    if (!items || !card || !card.name) return;
    const set = String(card.set || '').toLowerCase(),
      cn = String(card.collector_number || '');
    if (!set || !cn) return;
    const foil =
      card._foilPick === true ||
      (card._foilPick == null && card.prices?.eur == null && card.prices?.eur_foil != null);
    let changed = false;
    items.forEach((it) => {
      if (it.name !== card.name || String(it.set || '').toLowerCase() !== set) return;
      if (String(it.cn || '') !== cn) return;
      if (!!it.foil !== foil) return;
      if (it.eur !== eur) {
        it.eur = eur;
        changed = true;
      }
    });
    if (changed) {
      saveCollection();
      if (state.screen === 'collection')
        setTimeout(() => {
          try {
            render();
          } catch (e) {}
        }, 0);
    }
  } catch (e) {}
}

async function loadCardPrice(card) {
  const gen = _cardSheetGen;
  const el = document.getElementById('csPrice');
  if (!el) return;
  // Salt loads independently so a slow price lookup cannot hold up its score.
  const saltRow = document.getElementById('csSaltRow');
  if (saltRow)
    edhrecSaltFor(card)
      .then((sv) => {
        if (gen !== _cardSheetGen || !saltRow.isConnected) return;
        if (sv == null || !Number.isFinite(Number(sv)) || Number(sv) < 0) {
          saltRow.title = trS('Salt score unavailable');
          return;
        }
        const score = Number(sv).toFixed(2);
        saltRow.querySelector('[data-saltseat]').textContent = score;
        saltRow.disabled = false;
        saltRow.title = trS('The 50 saltiest cards');
        saltRow.setAttribute('aria-label', `${trS('Salt score')}: ${score}`);
      })
      .catch(() => {});
  // The sheet shows ONE printing, so it prices THAT printing — the value
  // that travelled with the card object, fresh from Scryfall's daily
  // Cardmarket sync. The cheapest-printing lookup is only the fallback for
  // cards that arrived without price data — and then it fetches LIVE, its
  // 24h cache demoted to an offline safety net. (The cached cheapest used
  // to overrule everything: pick the €60 printing, sheet insists €56.88.)
  const own = printEur(card);
  const specific = own != null && !isNaN(own);
  if (specific && !card.proxy) syncCollectionPrice(card, own);
  const v = specific ? own : card.prices ? null : await cheapestEur(card, true, true);
  if (gen !== _cardSheetGen) return; // a different card owns the sheet now
  const live = document.getElementById('csPrice');
  if (!live) return; // sheet closed while fetching
  live.querySelector('[data-card-price]').textContent = fmtEur(v);
  live.title = specific
    ? 'This printing · Cardmarket trend'
    : 'Cheapest printing · Cardmarket trend';
  live.setAttribute('aria-label', `${trS('Price trend and history')}: ${fmtEur(v)}`);
}

const _rulingsCache = new Map();
// rulings_uri → rendered HTML, capped small
function rulingsHtmlFrom(rulings) {
  if (!rulings.length)
    return `<div class="empty-note" style="padding:10px 0;">No rulings have been published for this card.</div>`;
  return rulings
    .map(
      (r) =>
        `<div class="ruling"><div class="ruling-date">${escapeHtml(r.published_at || '')}</div><div class="ruling-text">${escapeHtml(r.comment || '')}</div></div>`,
    )
    .join('');
}

async function loadRulings(card) {
  const gen = _cardSheetGen;
  const box = document.getElementById('csRulings');
  if (!box) return;
  // Local-first: the weekly bulk rulings answer instantly and offline. If
  // the local database can't answer within a heartbeat (first build of the
  // in-memory index, or a card newer than the weekly file), the live
  // Scryfall path below takes over unchanged.
  try {
    const t0 = Date.now();
    let loc = await Promise.race([
      bulkRulingsFor(card),
      new Promise((r) => setTimeout(() => r('timeout'), 400)),
    ]);
    if (loc === 'timeout' && (_bulkLoadP || _bulkIdx)) {
      // The index exists but is still warming up (first build of the
      // session, sync day, or background throttling). A local answer that
      // is merely LATE always beats joining a possibly-jammed network
      // queue — wait it out fully; the placeholder is already showing.
      loc = await bulkRulingsFor(card);
      if (Array.isArray(loc) && Date.now() - t0 > 1500)
        sfJournal('rulings: local after ' + (Date.now() - t0) + 'ms (index warm-up)');
    }
    if (Array.isArray(loc)) {
      if (gen !== _cardSheetGen) return;
      const live = document.getElementById('csRulings');
      if (live)
        live.innerHTML = rulingsHtmlFrom(loc.map((x) => ({ published_at: x.d, comment: x.c })));
      return;
    }
  } catch (e) {}
  // Deck copies are slimmed and lose rulings_uri — but they keep their id,
  // so the rulings link is rebuilt from it. As a last resort (very old
  // saves without an id) the card is resolved by exact name.
  let uri = card.rulings_uri || (card.id ? `${SF_BASE}/cards/${card.id}/rulings` : null);
  if (!uri && card.name) {
    const hitN = _rulingsCache.get('name:' + card.name);
    if (hitN != null) {
      box.innerHTML = hitN;
      return;
    }
    try {
      const rn = await sfFetch(
        `${SF_BASE}/cards/named?exact=${encodeURIComponent(card.name)}`,
        0,
        false,
        false,
        true,
      );
      if (rn.ok) {
        uri = (await rn.json()).rulings_uri || null;
      }
    } catch (e) {}
    if (gen !== _cardSheetGen) return;
  }
  if (!uri) {
    box.innerHTML = /* HTML */ `<div class="empty-note" style="padding:10px 0;">
      No rulings available for this printing.
    </div>`;
    return;
  }
  const hit = _rulingsCache.get(uri);
  if (hit != null) {
    const live = document.getElementById('csRulings');
    if (live) live.innerHTML = hit;
    return;
  }
  try {
    const res = await sfFetch(uri, 0, false, false, true);
    if (!res.ok) throw new Error('status ' + res.status);
    const data = await res.json();
    const html = rulingsHtmlFrom(data.data || []);
    _rulingsCache.set(uri, html);
    if (!card.rulings_uri && !card.id && card.name) _rulingsCache.set('name:' + card.name, html);
    if (_rulingsCache.size > 60) _rulingsCache.delete(_rulingsCache.keys().next().value);
    if (gen !== _cardSheetGen) return; // a different card owns the sheet now
    const live = document.getElementById('csRulings');
    if (!live) return; // sheet was closed while we were fetching
    live.innerHTML = html;
  } catch (e) {
    console.error('rulings failed', e);
    if (gen !== _cardSheetGen) return;
    const live = document.getElementById('csRulings');
    if (live)
      live.innerHTML = /* HTML */ `<div class="empty-note" style="padding:10px 0;">
        Couldn't load rulings — check your connection.
      </div>`;
  }
}
