// Public Scryfall metadata checked on 23 November 2026; tests use no network.
export const collationTrimatrix = {
  id: '92c19351-0592-4269-90f4-2475d5529400',
  oracle_id: '4042ab14-c579-4d82-a642-576b88508ec7',
  name: 'Collation Trimatrix',
  set: 'trk',
  set_name: 'Star Trek',
  set_type: 'expansion',
  released_at: '2026-11-13',
  type_line: 'Artifact Creature — Borg',
  mana_cost: '{B}',
  cmc: 1,
  layout: 'normal',
  border_color: 'black',
  color_identity: ['B'],
  colors: ['B'],
  oracle_text:
    'Tap three untapped artifact creatures you control: You draw a card and lose 1 life.',
  legalities: {
    commander: 'legal',
    standard: 'legal',
    modern: 'legal',
    legacy: 'legal',
    vintage: 'legal',
    pauper: 'not_legal',
    paupercommander: 'not_legal',
    duel: 'legal',
    predh: 'not_legal',
    premodern: 'not_legal',
  },
  image_uris: { normal: '/icon-192.png', small: '/icon-192.png' },
  pin: true,
};
export function previewEraTrimatrix() {
  return {
    ...collationTrimatrix,
    legalities: Object.fromEntries(
      Object.keys(collationTrimatrix.legalities).map((fmt) => [fmt, 'not_legal']),
    ),
  };
}
