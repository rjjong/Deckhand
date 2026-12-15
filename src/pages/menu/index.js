// pages / menu / index

function menuNoticesHtml() {
  const reminder = menuNoticeHtml();
  return `<div class="account-warning-slot">${accountWarningHtml()}</div>
    <div id="backupNoticeSlot" ${reminder ? '' : 'hidden'}>${reminder}</div>`;
}

function menuFooterHtml() {
  return `<section class="hub-actions menu-settings" aria-label="Install app">
      ${pwaInstallCardHtml()}
    </section>
    <p class="hint" id="appFootNote" style="text-align:center;line-height:1.45;font-size:11px;">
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
  document.getElementById('menuInstallApp')?.addEventListener('click', installPwa);
  const credits = document.getElementById('appFootNote');
  if (credits) wireTapHold(credits, () => {}, () => copyDiagnostics(), 900);
}

function menuPageHtml() {
  return /* HTML */ `<main class="hub-page menu-page">
    ${deckhandBrandingHtml('menuModeLogo')}
    ${menuNoticesHtml()}
    ${menuToolsHtml()}
    ${menuFooterHtml()}
  </main>`;
}

function wireMenuPage() {
  document.getElementById('landRow')?.addEventListener('click', () => openLandCalculator());
  document.getElementById('tradeRow')?.addEventListener('click', () => switchPage('trade'));
  document.getElementById('menuSettings')?.addEventListener('click', () => switchPage('settings'));
  wireMenuExtras();
  wireMenuTools();
}
