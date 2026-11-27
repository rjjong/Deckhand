function collectionSettingsFieldsHtml() {
  return `<div id="collectionSettingsBody" class="scanner-settings">
      <label class="scanner-setting-toggle" for="hideCollectionFolderPrices">
        <span><strong>Hide binder and folder prices</strong><small>Show card counts without total values on collection tiles.</small></span>
        <input type="checkbox" id="hideCollectionFolderPrices" ${state.hideCollectionFolderPrices ? 'checked' : ''}>
      </label>
  </div>`;
}

function wireCollectionSettings(dialog) {
  dialog.querySelector('#hideCollectionFolderPrices').addEventListener('change', (event) => {
    state.hideCollectionFolderPrices = event.target.checked;
    persistSettings();
  });
}
