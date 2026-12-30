// app / start

// Warm recognition after the first page loads. The camera opens on demand or
// when collection scanning is the explicitly selected startup page.
scheduleScannerWarmup();

setTimeout(() => {
  try {
    preloadCotd();
  } catch (e) {}
}, 4000);

// Safety: the shell may never be left holding an icon over a working app.
// Later than it was -- the point is to lose to the real signal, not beat it.
setTimeout(appReady, initialDeckShare ? 6000 : 5000);

setTimeout(() => {
  try {
    if (!localStorage.getItem(LS_PREFIX + 'slimmed1')) {
      compactAllDecks(null); // shrink legacy fat saves once
      localStorage.setItem(LS_PREFIX + 'slimmed1', '1');
    }
  } catch (e) {}
}, 2500);

qdbPrune();

// Meta-deck covers can use existing artwork. Inspiration filters need no images.
setTimeout(() => hydrateTileArtReady().catch(() => {}), 1500);

resolveLegalSets()
  .then(() => checkForNewSets())
  .catch(() => {});

initialSettings.then(async () => {
  await loadDecksIndex();
  if (state.screen === 'decks') render();
  syncStart();
  if (initialSharedList) {
    openSharedDeck(initialSharedList);
    return;
  }
  if (initialDeckShare) {
    checkShareLink(initialDeckShare);
    return;
  }
  setTimeout(appReady, 1500);
  if (initialLimited) return;
  if (!groupInvite) maybeShowChangelog();
  if (scannerReloadTarget && !accountIncomingLink && !groupInvite) {
    if (scannerReloadTarget.mode === 'deck' && getDeck(scannerReloadTarget.deckId))
      openDeck(scannerReloadTarget.deckId);
    openCardScanner(scannerReloadTarget);
  }
}, () => { /* The startup view reports collection read failures. */ });
