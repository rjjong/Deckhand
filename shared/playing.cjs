// Playing is a view of owned copies used by decks, never a second inventory.
function playingNameKey(name) {
  return String(name || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase();
}

function playingStackMatches(item, card) {
  return (
    playingNameKey(item.name) === playingNameKey(card.name) &&
    String(item.set || '').toLowerCase() === String(card.set || '').toLowerCase() &&
    String(item.cn || '') === String(card.collector_number || '') &&
    !!item.foil === !!card._foilPick
  );
}

function* allocatePlayingCopies(owned, physical) {
  const remaining = new Map(owned.map((item) => [item, Number(item.qty ?? 1)]));
  // Explicit physical additions take priority over legacy deck slots.
  const slots = physical
    .slice()
    .sort((a, b) => Number(b.card.proxy === false) - Number(a.card.proxy === false));
  const reserve = (item) => remaining.set(item, remaining.get(item) - 1);
  const assigned = new Map();
  // Reserve transferred copies before legacy assignments can claim the newly
  // unfiled stack. The condition distinguishes otherwise identical printings.
  for (const slot of slots) {
    const condition = slot.card._playingMovedCondition;
    if (!condition) continue;
    const item = owned.find(
      (candidate) =>
        !candidate.binder &&
        remaining.get(candidate) > 0 &&
        (candidate.cond || 'NM') === condition &&
        playingStackMatches(candidate, slot.card),
    );
    if (!item) continue;
    assigned.set(slot, item);
    reserve(item);
  }
  // Match known printings first so a legacy slot that needs a fallback
  // cannot claim a copy reserved by a later exact match.
  // A new binder scan is prepended to inventory. Prefer unfiled copies of
  // the same printing so it cannot displace a deck copy into Unsorted.
  const unfiled = owned.filter((item) => !item.binder);
  for (const slot of slots) {
    if (assigned.has(slot)) continue;
    const matches = (item) => remaining.get(item) > 0 && playingStackMatches(item, slot.card);
    const item = unfiled.find(matches) || owned.find(matches);
    if (!item) continue;
    assigned.set(slot, item);
    reserve(item);
  }
  // Scans are prepended. For name-only matches use older inventory first
  // so a new binder stack cannot displace an existing deck copy into Unsorted.
  // Legacy stacks without an added date predate timestamped additions.
  const fallback =
    assigned.size < slots.length
      ? owned.slice().sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0))
      : [];
  for (const slot of slots) {
    const { card, deck } = slot;
    let item = assigned.get(slot);
    if (!item) {
      item = fallback.find((candidate) => remaining.get(candidate) > 0);
      if (!item) continue;
      reserve(item);
    }
    yield { item, deck, card };
  }
}

// Match an existing deck slot to the chosen physical printing without
// replacing its board, commander role or card rules with an inventory row.
function assignOwnedPrinting(slot, item) {
  const id = String(item.img || '').match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i)?.[0];
  const different = slot.set !== item.set || String(slot.collector_number) !== String(item.cn) ||
    (id && id !== slot.id);
  if (different) {
    for (const key of ['id','image_uris','prices','img','border_color','finishes','set_name','rarity'])
      delete slot[key];
    if (slot.card_faces) slot.card_faces = slot.card_faces.map(({image_uris, ...face}) => face);
  }
  if (item.eur != null) slot.prices = { ...slot.prices, [item.foil ? 'eur_foil' : 'eur']:String(item.eur) };
  if (id) slot.id = id;
  if (item.img) slot.image_uris = { small:item.img, normal:item.img, large:item.img };
  for (const key of ['set_name','rarity','border_color']) if (item[key]) slot[key] = item[key];
  Object.assign(slot, {
    set:item.set || '', collector_number:String(item.cn || ''), eur:item.eur ?? null,
    _foilPick:!!item.foil, proxy:false, pin:1, _playingMovedCondition:item.cond || 'NM',
  });
  for (const key of ['_playingOwned','_playingMissing','_wantsDismissed']) delete slot[key];
}

if (typeof module !== 'undefined' && module.exports)
  module.exports = { playingNameKey, allocatePlayingCopies, assignOwnedPrinting };
