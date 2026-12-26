// pages / menu / index

function menuNoticesHtml() {
  const reminder = menuNoticeHtml();
  return `<div class="account-warning-slot">${accountWarningHtml()}</div>
    <div id="backupNoticeSlot" ${reminder ? '' : 'hidden'}>${reminder}</div>`;
}

function menuDownloadHtml() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios ? '' : `<section class="hub-actions menu-download" aria-label="Android download">
      <a class="hub-card" href="/android/Deckhand.apk" download="Deckhand.apk" style="text-decoration:none">
        <span class="hub-icon">${ICONS.phone}</span>
        <span class="hub-copy"><strong>Download for Android</strong><small class="l2">ARM64 APK · <strong class="apk-recommended">Recommended</strong></small></span>
        <span class="hub-arrow" aria-hidden="true">↓</span>
      </a>
    </section>`;
}

function menuFooterHtml() {
  return `<p class="hint" id="appFootNote" style="text-align:center;line-height:1.45;font-size:11px;">
        Deckhand v${APP_VERSION} · ${'cards'}
        <a href="https://scryfall.com" target="_blank" rel="noopener" style="color:var(--ink-text);"
          >Scryfall</a
        >
        · ${'themes'}
        <a href="https://edhrec.com" target="_blank" rel="noopener" style="color:var(--ink-text);"
          >EDHREC</a
        >
        · ${'prices'} Cardmarket<br />Unofficial Fan Content under the Fan Content Policy. Not
        approved/endorsed by Wizards. © Wizards of the Coast LLC.
      </p>`;
}

function wireMenuExtras() {
  wireMenuNotice();
  const credits = document.getElementById('appFootNote');
  if (credits) wireTapHold(credits, () => {}, () => copyDiagnostics(), 900);
}

function menuPageHtml() {
  return /* HTML */ `<main class="hub-page menu-page">
    ${deckhandBrandingHtml('menuModeLogo')}
    ${menuDownloadHtml()}
    ${menuNoticesHtml()}
    ${menuToolsHtml()}
    ${menuFooterHtml()}
  </main>`;
}

function wireMenuPage() {
  document.getElementById('landRow')?.addEventListener('click', () => openLandCalculator());
  document.getElementById('pgRow')?.addEventListener('click', () => openPlaygroup());
  document.getElementById('tradeRow')?.addEventListener('click', () => switchPage('trade'));
  document.getElementById('menuSettings')?.addEventListener('click', () => switchPage('settings'));
  wireMenuExtras();
  wireMenuTools();
}
