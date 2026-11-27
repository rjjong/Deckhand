// pages / settings / changelog

function settingsChangelogEntries() {
  const major = String(APP_VERSION).split('.')[0];
  return changelogAll().filter((entry) => String(entry.v).split('.')[0] === major);
}

function settingsChangelogHtml() {
  return /* HTML */ `<div class="settings-section settings-changelog">
    ${menuCardHtml('settingsChangelogRow', ICONS.list, 'Version &amp; changelog', `Version ${escapeHtml(APP_VERSION)} · ${escapeHtml(changelogDate(APP_DATE))}`)}
  </div>`;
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
