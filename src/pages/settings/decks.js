// Optional deck-building rules, shared across devices through account settings.
function deckSettingsHtml() {
  return `<div class="settings-section">
    ${menuCardHtml('deckSettingsRow', ICONS.decks, 'Deck building', 'Commander house rules')}
    <div id="deckSettingsBody" class="menu-tool-body scanner-settings" hidden>
      <label class="scanner-setting-toggle" for="allowCommanderHybridColors">
        <span><strong>Allow hybrid mana</strong><small>For Commander decks, each two-color hybrid symbol may match either color in your commander's identity. For example, {W/U} works in white or blue decks. Other identity colors must still fit.</small></span>
        <input type="checkbox" id="allowCommanderHybridColors" ${state.allowCommanderHybridColors ? 'checked' : ''}>
      </label>
    </div>
  </div>`;
}

function wireDeckSettings() {
  const row = document.getElementById('deckSettingsRow');
  const body = document.getElementById('deckSettingsBody');
  row?.addEventListener('click', () => foldToggle(body, null, row));
  document.getElementById('allowCommanderHybridColors')?.addEventListener('change', (event) => {
    state.allowCommanderHybridColors = event.target.checked;
    persistSettings();
  });
}
