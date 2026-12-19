// SPDX-License-Identifier: AGPL-3.0-or-later
// Live detections stay in the camera log; review opens only when requested.
const SCANNER_ICON =
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 8V4h4m8 0h4v4M4 16v4h4m8 0h4v-4M3 12h18"/><rect x="8" y="6" width="8" height="12" rx="1"/></svg>';

// Resume only the camera's destination after an explicit settings reload.
// Scans and photos are never written to storage by this handoff.
let scannerSettingsReloading = false;
async function scannerReloadPage({ mode, binder, deckId }) {
  if (scannerSettingsReloading) return;
  scannerSettingsReloading = true;
  try {
    // An added scan can still be inside the deck editor's save debounce.
    await Promise.all(
      state.decksIndex
        .filter((deck) => deck._saveStatus === 'saving')
        .map(async (deck) => {
          clearTimeout(saveTimers[deck.id]);
          deck.updatedAt = Date.now();
          await persistDeck(deck);
          deck._saveStatus = 'saved';
        }),
    );
  } catch {
    scannerSettingsReloading = false;
    toast('The scanner could not reload while saving your deck. Please try again.');
    return;
  }
  try {
    sessionStorage.setItem(
      'deckhand:scannerSettingsReload',
      JSON.stringify({ mode, binder, deckId, at: Date.now() }),
    );
  } catch {}
  location.reload();
}

function scannerTakeReloadTarget() {
  try {
    const key = 'deckhand:scannerSettingsReload';
    const raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    const target = JSON.parse(raw || 'null');
    if (
      !target ||
      !['collection', 'deck'].includes(target.mode) ||
      !Number.isFinite(target.at) ||
      Date.now() - target.at < 0 ||
      Date.now() - target.at > 60000
    )
      return null;
    return {
      mode: target.mode,
      binder: typeof target.binder === 'string' ? target.binder : null,
      deckId: typeof target.deckId === 'string' ? target.deckId : null,
    };
  } catch {
    return null;
  }
}

function openCardScanner({ mode = 'collection', binder = null, deckId = null } = {}) {
  if (document.getElementById('cardScannerCamera') || document.getElementById('cardScannerOverlay'))
    return;
  const claimedLeaders = new Map();
  const targetBinder =
    mode === 'collection' && state.collection.binders.some((b) => b.id === binder) ? binder : null;
  const addToDestination = scannerCreateDestinationRouter({ binder: targetBinder, claimedLeaders });
  openScannerCamera({
    mode,
    binder: targetBinder,
    deckId,
    onReview: openScannerReview,
    onAdd: (batch, options) =>
      mode === 'deck'
        ? openScannerDeckChooser(batch, { ...options, claimedLeaders, deckId })
        : addToDestination(batch, options),
    onClose() {
      if (['collection', 'decks', 'decklist'].includes(state.screen)) render();
    },
  });
}

function openScannerReview(result, card, trigger, options = {}) {
  if (reusableDialog('cardScannerOverlay')) return;
  const el = document.createElement('div');
  el.id = 'cardScannerOverlay';
  el.className = 'overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Review scanned card');
  const deckMode = options.mode === 'deck';
  const virtual = deckMode && !!getDeck(options.deckId)?.virtual;
  const debugging = options.debugging ?? state.scannerShowFramerate;
  const referenceUrl = cardImageMedRaw(card);
  el.innerHTML = `<div class="overlay-inner scanner-screen">
    ${overlayCapHtml('Review card', `<button type="button" class="header-filter" id="scannerClose" aria-label="Close scanner">${ICONS.close}</button>`)}
    <main class="scanner-body">
      <section class="scanner-intro">
        <p>${deckMode ? 'Review this scanned card before adding it to a deck.' : 'Review the printing and collection details before adding your card.'}</p>
      </section>
      <section class="scanner-result">
        <div class="scanner-review-images">${result.thumb ? `<figure><img class="scanner-review-capture" src="${escapeHtml(result.thumb)}" alt="Scanned card"><figcaption>Scanned</figcaption></figure>` : ''}<figure><button type="button" class="scanner-reference-button" aria-label="Change printing from reference image" aria-haspopup="dialog"><img class="scanner-review-reference" src="${escapeHtml(referenceUrl || '')}" alt="Scryfall card"></button><figcaption>Change printing</figcaption></figure></div>
        <div><span class="scanner-eyebrow">Match to review</span><h2>${escapeHtml(card.name)}</h2>
          <p>${escapeHtml(card.set_name || card.set?.toUpperCase() || '')}${card.collector_number ? ' · #' + escapeHtml(card.collector_number) : ''}</p>${debugging && Number.isFinite(result.score) ? `<small class="scanner-review-score">${scannerMatchScoreText(result.score)}</small>` : ''}
        </div>
      </section>
      <section class="scanner-collection" aria-label="${deckMode ? 'Deck card details' : 'Collection details'}">${collectionAddFieldsHtml(card, { binder: options.binder, deck: deckMode, virtual, scanner: true })}</section>
      <div class="scanner-credits"><span class="scanner-badge">Experimental</span>
        <p>Photos stay on your device. Recognition needs a connection. Powered by <a href="https://github.com/HanClinto/CollectorVision" target="_blank" rel="noopener">CollectorVision</a> · <a href="${SCANNER_ASSET_BASE}/NOTICE.txt" target="_blank" rel="noopener">Licenses &amp; source</a></p>
      </div>
    </main>
    <footer class="scanner-footer"><button type="button" class="primary-btn" id="${deckMode ? 'scannerReviewDeckAdd' : 'acAdd'}"${deckMode && options.added ? ' disabled' : ''}>${deckMode ? (options.added ? 'Added to deck' : 'Add to deck') : 'Add to collection'}</button></footer>
  </div>`;
  const camera = document.getElementById('cardScannerCamera');
  if (camera) camera.inert = true;
  document.body.appendChild(el);
  pushOverlay('scanner-review', () => {
    fadeDialog(el);
    if (camera?.isConnected) {
      camera.inert = false;
      const target = trigger?.isConnected
        ? trigger
        : camera.querySelector('#scannerSelectAll:not(:disabled)') ||
          camera.querySelector('#scannerCameraBack');
      target?.focus({ preventScroll: true });
    }
    options.onClose?.();
  });
  wireAppDialogKeys(el, closeTopOverlay);
  el.querySelector('#scannerClose').onclick = closeTopOverlay;
  wireCollectionAddForm(el, card, {
    deck: deckMode,
    submitId: deckMode ? 'scannerReviewDeckAdd' : 'acAdd',
    onSubmit: deckMode
      ? ({ printing, cond, qty, foil, proxy }) => {
          const batch = options.prepareAdd();
          options.onAdd(
            {
              ...batch,
              cards: Array.from({ length: qty }, () => ({ ...printing, _foilPick: foil })),
            },
            {
              returnFocus: el.querySelector('#scannerReviewDeckAdd'),
              collectionDetails: { cond, foil, proxy },
              onDone() {
                if (state.overlayStack.at(-1)?.id === 'scanner-review') closeTopOverlay();
              },
            },
          );
        }
      : options.binder || !options.onAdd
        ? undefined
        : ({ printing, cond, qty, foil }) => {
            const batch = options.prepareAdd();
            options.onAdd(
              {
                ...batch,
                cards: Array.from({ length: qty }, () => ({ ...printing, _foilPick: foil })),
              },
              {
                returnFocus: el.querySelector('#acAdd'),
                collectionDetails: { cond, foil },
                onDone() {
                  if (state.overlayStack.at(-1)?.id === 'scanner-review') closeTopOverlay();
                },
              },
            );
          },
    onAdded(added) {
      options.onAdded?.(added);
      closeTopOverlay();
      if (state.screen === 'collection') render();
    },
    setupPrinting(select) {
      wireScannerPrinting(el, card, select);
    },
  });
  el.querySelector('#scannerClose').focus({ preventScroll: true });
}

function wireScannerPrinting(root, detected, select) {
  const fields = root.querySelector('.collection-add-fields');
  fields.prepend(fields.querySelector('#acQty').closest('.adv-row'));
  const box = fields.querySelector('#acPdBox');
  box.innerHTML = `<button type="button" class="scanner-printing ghost-btn" aria-haspopup="dialog">
    <span></span>${inlIco('edit', 18)}
  </button>`;
  const trigger = box.querySelector('button');
  const reference = root.querySelector('.scanner-review-reference');
  const foil = fields.querySelector('#acFoil');
  const proxy = fields.querySelector('#acProxy');
  let current = detected;
  function paint(printing) {
    current = printing;
    select(printing);
    const set = printing.set?.toUpperCase() || '';
    const number = printing.collector_number ? ' · #' + printing.collector_number : '';
    const label = (printing.set_name || set) + number;
    trigger.querySelector('span').textContent =
      (set || printing.set_name || 'Change printing') + number;
    trigger.setAttribute('aria-label', 'Change printing, ' + label);
    root.querySelector('.scanner-result h2').textContent = printing.name;
    root.querySelector('.scanner-result p').textContent = label;
    const url = cardImageMedRaw(printing);
    reference.hidden = !url;
    if (url) reference.src = url;
    else reference.removeAttribute('src');
    updateFinish();
  }
  function updateFinish() {
    if (proxy?.checked) {
      foil.disabled = true;
      foil.checked = false;
      return;
    }
    const finishes = current.finishes || [];
    const onlyFoil = finishes.includes('foil') && !finishes.includes('nonfoil');
    foil.disabled = onlyFoil || (finishes.includes('nonfoil') && !finishes.includes('foil'));
    foil.checked = onlyFoil || (!foil.disabled && (current._foilPick ?? foil.checked));
  }
  proxy?.addEventListener('change', updateFinish);
  paint(detected);
  const open = (event) => {
    const source = event.currentTarget;
    root.inert = true;
    openPrintingGrid(detected, paint, {
      scannerCurrent: current,
      proxy: proxy?.checked,
      noCustom: true,
      zIndex: Number(getComputedStyle(root).zIndex) + 1,
      onClose() {
        root.inert = false;
        source.focus({ preventScroll: true });
      },
    });
  };
  trigger.onclick = open;
  root.querySelector('.scanner-reference-button').onclick = open;
}
