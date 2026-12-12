// pages / home / index

/* ---------------- HOME / MY DECKS ---------------- */

/* ---------------- HOME (welcome page) ---------------- */

function homePageHtml() {
  return /* HTML */ ` <main class="home-page">
    <div class="home-sea"></div>
    ${deckhandBrandingHtml('homeModeLogo')}
    <div class="desktop-only home-recent"></div>
    <h2 class="desktop-only home-news-title">Latest news</h2>
    <div class="home-news" id="homeNews"><span class="l2">Loading news…</span></div>
  </main>`;
}

function deckhandBrandingHtml(logoId) {
  return /* HTML */ `<section class="home-branding" aria-label="Deckhand">
    <div class="home-hero-wrap">
      <div class="home-glow"></div>
      <span class="home-logo-clip"
        ><img class="home-logo" id="${logoId}" src="${DECKHAND_BADGE}" alt="Deckhand"
      /></span>
    </div>
    <div class="home-rule" aria-hidden="true">
      <span class="home-rule-line"></span><span class="home-rule-star">⚔</span
      ><span class="home-rule-line"></span>
    </div>
    <p class="home-kicker">Your deck builder for Commander &amp; beyond</p>
  </section>`;
}

function wireHomePage() {
  state._crossLanded = false; // landing animation classes were baked into this render; don't repeat
  document.getElementById('homeStartBtn')?.addEventListener('click', () => switchPage('browse'));
  document.getElementById('homeReadRules')?.addEventListener('click', () => {
    switchPage('formatrules');
  });
  const nb = document.getElementById('homeNews');
  if (nb) loadMtgNews(nb);
  const recent = document.querySelector('.home-recent');
  if (recent && state.decksIndex?.length) {
    const decks = sortLibraryDecks(state.decksIndex, { sort: 'updated', sortDir: 'desc' }).slice(
      0,
      4,
    );
    recent.innerHTML = `<h2>Recently edited</h2><div>${decks
      .map(
        (deck, i) => `<button type="button" data-recent="${i}">
      <span class="recent-cover">${libraryTileArtHtml(deckCoverCard(deck), deck.coverArt, ICONS.decks)}</span>
      <span><strong>${escapeHtml(deck.name || 'Untitled deck')}</strong><small>${escapeHtml(fmtLabelOf(deckFormat(deck)))}</small></span>
    </button>`,
      )
      .join('')}</div>`;
    recent
      .querySelectorAll('button')
      .forEach((button) => (button.onclick = () => openDeck(decks[button.dataset.recent].id)));
    wireLibraryTileImages();
  }
  const viewport = document.querySelector('.home-page .tab-viewport');
  const branding = document.querySelector('.home-branding');
  if (!viewport || !branding || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let frame = 0;
  const updateBranding = () => {
    frame = 0;
    const progress = Math.max(0, viewport.scrollTop);
    branding.style.setProperty('--home-brand-offset', `${-Math.min(progress * 0.25, 32)}px`);
    branding.style.opacity = String(Math.max(0, 1 - progress / 180));
  };
  viewport.addEventListener(
    'scroll',
    () => {
      if (!frame) frame = requestAnimationFrame(updateBranding);
    },
    { passive: true },
  );
  requestAnimationFrame(updateBranding);
}
