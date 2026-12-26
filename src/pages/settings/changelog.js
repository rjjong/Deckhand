// pages / settings / changelog

function settingsChangelogEntries() {
  const major = String(APP_VERSION).split('.')[0];
  return changelogAll().filter((entry) => String(entry.v).split('.')[0] === major);
}

function settingsChangelogHtml() {
  return /* HTML */ `<div class="settings-section settings-changelog">
    ${menuCardHtml('settingsChangelogRow', ICONS.history, 'Version &amp; changelog', `Version ${escapeHtml(APP_VERSION)} · ${escapeHtml(changelogDate(APP_DATE))}`)}
  </div>`;
}

function openSettingsChangelog(event) {
  if (reusableDialog('settingsReleases')) return;
  const trigger = event.currentTarget;
  const page = document.createElement('section');
  page.id = 'settingsReleases';
  page.className = 'overlay';
  page.innerHTML = `<div class="overlay-inner">
    ${appTitlebarHtml('topbar', `<button type="button" class="header-filter" aria-label="Back to settings">${ICONS.back}</button>
      <h1 class="brand-txt">Version &amp; changelog</h1>`)}
    <main>${settingsChangelogFieldsHtml()}</main>
  </div>`;
  const behind = [...document.querySelectorAll('#root, body > .workspace-tool-overlay')].filter(el => !el.inert);
  behind.forEach(el => { el.inert = true; });
  brSheetOpen(page, 'settings-releases', () => {
    behind.forEach(el => { el.inert = false; });
    trigger.focus({ preventScroll: true });
  });
  wireSettingsChangelog(page);
  const back = page.querySelector('.header-filter');
  back.onclick = () => closeTopOverlay();
  back.focus({ preventScroll: true });
}

function settingsChangelogFieldsHtml() {
  return `<div id="settingsChangelogBody" class="settings-changelog">
    ${changelogListHtml(settingsChangelogEntries(), true)}
  </div>`;
}

function wireSettingsChangelog(dialog) {
  const setOpen = (button, open) => {
    button.nextElementSibling.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  dialog.querySelectorAll('[data-clv]').forEach((button, index) => {
    setOpen(button, index === 0);
    button.addEventListener('click', () => setOpen(button, button.nextElementSibling.hidden));
  });
}
