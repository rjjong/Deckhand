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
      scheduleSave(deck);
    };
  });
  body.addEventListener('change', (event) => {
    if(event.target.id==='deckShareType'){
      const current=getDeck(deckId);
      if(!current)return;
      current.shareType=event.target.value;
      current.updatedAt=Date.now();
      void persistDeck(current,{reconcile:false});
      render();
      return;
    }
    if (event.target.type !== 'checkbox') return;
    const current = getDeck(deckId);
    if (!current) return;
    const { id, checked } = event.target;
    current.houseRules = { ...current.houseRules, [id]: checked };
    current.updatedAt = Date.now();
    void persistDeck(current, { reconcile: false });
    refreshDecklistBox(current);
  });
  dialog.querySelector('.transfer-close').focus({ preventScroll: true });
}
