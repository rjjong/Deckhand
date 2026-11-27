// Optional deck-building rules, shared across devices through account settings.
function deckSettingsFieldsHtml() {
  return `<div id="deckSettingsBody" class="scanner-settings">
      <label class="scanner-setting-toggle" for="allowCommanderHybridColors">
        <span><strong>Allow hybrid mana</strong><small>For Commander decks, each two-color hybrid symbol may match either color in your commander's identity. For example, {W/U} works in white or blue decks. Other identity colors must still fit.</small></span>
        <input type="checkbox" id="allowCommanderHybridColors" ${state.allowCommanderHybridColors ? 'checked' : ''}>
      </label>
  </div>`;
}

function wireDeckSettings(dialog) {
  dialog.querySelector('#allowCommanderHybridColors').addEventListener('change', (event) => {
    state.allowCommanderHybridColors = event.target.checked;
    persistSettings();
  });
}
