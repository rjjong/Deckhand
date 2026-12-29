// Only accept coarse screen identifiers. Never store search terms, deck names or a history.
export const screens = new Map(Object.entries({
    search:'Searching cards', edit:'Editing a deck', decks:'Browsing decks',
    collection:'Browsing collection', inspiration:'Looking for inspiration',
    trade:'Trading cards', scan:'Scanning cards', life:'Playing a game', news:'Reading news',
    group:'Visiting Playgroup', browse:'Browsing Deckhand',
  }));

export function activityCode(player, now = Date.now()) {
  return !player.hide_activity && now - player.active_at < 120000 && now - player.seen < 120000 && screens.has(player.activity)
    ? player.activity : null;
}
