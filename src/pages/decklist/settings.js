function deckFavoriteHtml(id, checked = false) {
  return `<label class="playing-proxy-option deck-favorite-option" for="${id}">
    <input type="checkbox" id="${id}"${checked ? ' checked' : ''}>${ICONS.favorite}<span>Favorite</span>
  </label>`;
}

function openDeckSettings(deckId, trigger) {
  const deck = getDeck(deckId);
  if (!deck || reusableDialog('deckSettingsOverlay')) return;
  const dialog = mountDeckDialog(deck, {
    id: 'deckSettings',
    title: 'Deck settings',
    closeId: 'deckSettingsClose',
    closeLabel: 'Close deck settings',
    trigger,
  });
  const body = dialog.querySelector('.transfer-body');
  const toggle = (key, title, description) => `<label class="scanner-setting-toggle" for="${key}">
    <span><strong>${title}</strong><small id="${key}Help">${description}</small></span>
    <input type="checkbox" id="${key}" aria-label="${title}" aria-describedby="${key}Help" ${deck.houseRules?.[key] === true ? 'checked' : ''}>
  </label>`;
  const houseRules = [
    toggle(
      'allowBannedDeckCards',
      'Allow banned cards',
      'Allow cards on this format’s ban list. They will still appear in the deck’s warnings.',
    ),
    toggle(
      'allowIllegalDeckCards',
      'Allow cards outside the format',
      'Allow cards such as Far Out and other paper cards outside this format’s card pool.',
    ),
  ];
  if (!deckIsConstructed(deck)) {
    houseRules.push(
      toggle(
        'allowCommanderHybridColors',
        'Allow hybrid mana',
        'Each two-color hybrid symbol may match either color in your commanders’ identity. Other identity colors must still fit.',
      ),
    );
  }
  body.innerHTML = `<div id="deckSettingsBody" class="scanner-settings">
    ${visibilityHtml(deck.shareType || 'private')}
    ${deckFavoriteHtml('deckFavorite', deck.fav)}
    ${settingsGroupHtml('House rules', houseRules.join(''))}
    ${
      deckIsConstructed(deck)
        ? ''
        : settingsGroupHtml(
            'Sideboard',
            toggle(
              'enableCommanderSideboards',
              'Enable Commander sideboard',
              'Show a separate sideboard alongside the maybeboard. Turning this off keeps any cards already in the sideboard.',
            ),
          )
    }
    ${settingsGroupHtml('Deck notes', `<div class="deck-note-fields">
      ${cardPanelEnabled() ? '' : `<label>Description<textarea rows="3" data-note="description" placeholder="Change description">${escapeHtml(deck.description || '')}</textarea></label>`}
      <label>Primer<textarea rows="4" data-note="primer" placeholder="Strategy notes">${escapeHtml(deck.primer || '')}</textarea></label>
    </div>`)}
  </div>`;
  body.querySelectorAll('[data-note]').forEach((input) => {
    input.oninput = () => {
      deck[input.dataset.note] = input.value;
      scheduleSave(deck, { typing: input.dataset.note });
    };
  });
  body.addEventListener('change', (event) => {
    const current = getDeck(deckId);
    if (!current) return;
    const { id, checked, type, value } = event.target;
    if (id === 'deckShareType') current.shareType = value;
    else if (id === 'deckFavorite') current.fav = checked;
    else if (type === 'checkbox') current.houseRules = { ...current.houseRules, [id]: checked };
    else return;
    current.updatedAt = Date.now();
    recordDeckEdit(current);
    void persistDeck(current, { reconcile: false });
    if (id === 'deckShareType' || id === 'deckFavorite') render();
    else refreshDecklistBox(current);
  });
  dialog.querySelector('.transfer-close').focus({ preventScroll: true });
}
