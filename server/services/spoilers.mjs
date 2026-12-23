// Reuse the shared Scryfall cache and request budget. A single combined search
// keeps notification checks small even when several sets are previewing.
export async function spoilerSnapshot(scryfall, today = new Date().toISOString().slice(0, 10)) {
  const read = async (path) => {
    const { status, json } = await scryfall.request(path);
    if (status !== 200 || !Array.isArray(json?.data))
      throw Object.assign(new Error('spoilers_unavailable'), { status: 503 });
    return json;
  };
  const sets = (await read('/sets')).data
    .filter(
      (set) =>
        !set.digital &&
        set.released_at > today &&
        !['token', 'memorabilia', 'minigame'].includes(set.set_type) &&
        /^[a-z0-9]+$/i.test(set.code),
    )
    .sort((a, b) => a.released_at.localeCompare(b.released_at))
    .slice(0, 24);
  if (!sets.length) return [];
  const query = '(' + sets.map((set) => 'set:' + set.code).join(' or ') + ') -is:reprint';
  const search = '/cards/search?unique=cards&order=spoiled&q=' + encodeURIComponent(query);
  const cards = [];
  for (let page = 1; page <= 24; page++) {
    const result = await read(page === 1 ? search : search + '&page=' + page);
    for (const card of result.data) {
      const { id, oracle_id, name, layout, set_name, reprint, type_line, cmc, rarity, color_identity, legalities } = card;
      if (id && name && !reprint) cards.push({
        id, oracle_id, name, layout, set_name, type_line, cmc, rarity, color_identity, legalities,
        oracle_text: card.oracle_text ?? card.card_faces?.map(face => face.oracle_text).join(' // '),
      });
    }
    if (!result.has_more) return cards;
  }
  // An incomplete baseline would make existing cards look new later.
  throw Object.assign(new Error('spoilers_incomplete'), { status: 503 });
}
