// pages / menu / index

function menuPageHtml() {
  const reminder = menuNoticeHtml();
  return /* HTML */ `<main class="hub-page menu-page">
    ${deckhandBrandingHtml('menuModeLogo')}
    <div class="account-warning-slot">${accountWarningHtml()}</div>
    <div id="backupNoticeSlot" ${reminder ? '' : ' hidden'}>${reminder}</div>
    ${menuToolsHtml()}
    <section class="hub-actions menu-settings" aria-label="Install app">
      ${pwaInstallCardHtml()}
    </section>
  </main>`;
}

function wireMenuPage() {
  document.getElementById('tradeRow')?.addEventListener('click', () => switchPage('trade'));
  wireMenuNotice();
  document.getElementById('menuInstallApp')?.addEventListener('click', installPwa);
  document.getElementById('menuSettings')?.addEventListener('click', () => switchPage('settings'));
  const credits = document.getElementById('appFootNote');
  const cell = document.getElementById('appFootCell');
  if (credits && cell) {
    document.querySelector('.menu-page .menu-settings')?.after(credits);
    cell.remove();
  }
  wireMenuTools();
}
