// Commander Brackets, December 14, 2026. Permanent fast mana is a subset
// of the Game Changers, so each printing contributes to the total only once.
const PERMANENT_FAST_MANA = new Set([
  'Ancient Tomb',
  'Chrome Mox',
  "Gaea's Cradle",
  'Gemstone Caverns',
  'Grim Monolith',
  "Lion's Eye Diamond",
  'Mana Vault',
  "Mishra's Workshop",
  'Mox Amber',
  'Mox Diamond',
  'Mox Opal',
  "Serra's Sanctum",
]);
const GAME_CHANGERS = new Set([
  ...PERMANENT_FAST_MANA,
  'Drannith Magistrate',
  'Enlightened Tutor',
  'Farewell',
  'Humility',
  'Smothering Tithe',
  "Teferi's Protection",
  'Cyclonic Rift',
  'Displacer Kitten',
  'Fierce Guardianship',
  'Force of Will',
  'Gifts Ungiven',
  'Intuition',
  'Mana Drain',
  'Mystical Tutor',
  'Narset, Parter of Veils',
  'Rhystic Study',
  "Thassa's Oracle",
  'Ad Nauseam',
  "Bolas's Citadel",
  'Braids, Cabal Minion',
  'Demonic Consultation',
  'Demonic Tutor',
  'Entomb',
  'Griselbrand',
  'Imperial Seal',
  'Necropotence',
  'Opposition Agent',
  'Orcish Bowmasters',
  'Tainted Pact',
  'Tergrid, God of Fright',
  'Vampiric Tutor',
  'Gamble',
  "Jeska's Will",
  'Underworld Breach',
  'Crop Rotation',
  'Natural Order',
  'Seedborn Muse',
  'Survival of the Fittest',
  'Sylvan Primordial',
  'Worldly Tutor',
  'Aura Shards',
  'Grand Arbiter Augustin IV',
  'Notion Thief',
  'Field of the Dead',
  'Glacial Chasm',
  'The One Ring',
  'The Tabernacle at Pendrell Vale',
]);
const FORMER_GAME_CHANGERS = new Set([
  'Biorhythm',
  'Coalition Victory',
  'Consecrated Sphinx',
  'Panoptic Mirror',
]);

function gameChangerName(card) {
  return String(card.card_faces?.[0]?.name || card.name || '').split(' // ')[0];
}

function isGameChanger(c) {
  if (!c) return false;
  const name = gameChangerName(c);
  // Saved printings can predate both additions and removals.
  return GAME_CHANGERS.has(name) || (c.game_changer === true && !FORMER_GAME_CHANGERS.has(name));
}

// Name fallbacks cover common cards in compact imports that lack Oracle text
// and land locks whose effects are not expressed as a simple land wipe.
const BRACKET_LAND_DENIAL = new Set([
  'Armageddon', 'Ravages of War', 'Ruination', 'Sunder', 'Winter Orb', 'Static Orb',
  'Blood Moon', 'Magus of the Moon', 'Back to Basics', 'Harbinger of the Seas',
  'Stasis', 'Rising Waters', 'Hokori, Dust Drinker', 'Choke', 'Boil', 'Boiling Seas',
  'Tsunami', 'Flashfires', 'Acid Rain', 'Catastrophe', 'Cataclysm',
  'Fall of the Thran', 'Desolation Angel', 'Decree of Annihilation', 'Devastation',
  'Wildfire', 'Burning of Xinye', 'Destructive Force', 'Keldon Firebombers',
  'Obliterate', 'Jokulhaups', 'Apocalypse', 'Worldfire', 'Global Ruin', 'Impending Disaster',
  'Myojin of Infinite Rage', 'Realm Razer', 'Epicenter', 'Thoughts of Ruin', 'Tectonic Break',
]);
const BRACKET_EXTRA_TURNS = new Set([
  'Time Warp', 'Temporal Manipulation', 'Capture of Jingzhou', 'Temporal Mastery',
  'Temporal Trespass', 'Nexus of Fate', 'Beacon of Tomorrows', 'Walk the Aeons',
  "Alrund's Epiphany", "Karn's Temporal Sundering", 'Part the Waterveil', 'Savor the Moment',
  'Last Chance', 'Final Fortune', "Warrior's Oath", "Alchemist's Gambit", 'Notorious Throng',
  "Ugin's Nexus", 'Second Chance', 'Rise of the Eldrazi', 'Time Sieve', "Magistrate's Scepter", 'Sage of Hours',
  'Medomai the Ageless', 'Timestream Navigator', 'Wanderwine Prophets', 'Expropriate', 'Time Stretch',
]);

function bracketLandDenial(text) {
  if (!/lands\b/i.test(text)) return false;
  if (/nonbasic lands are (?:mountains|islands|swamps|forests|plains)|lands don['’]t untap during their controllers/i.test(text))
    return true;
  if (/each (?:player|opponent) sacrifices (?:four|five|all) lands/i.test(text)) return true;
  // Avoid self-only effects, graveyard returns and replacement lands.
  return /(?:destroy|exile|return) all (?:other |nonbasic |basic |tapped |untapped )?lands\b(?! you control| from)/i.test(text)
    && !/search .*librar.*land|return .*land.*to the battlefield/i.test(text);
}

function bracketFromCards(cards, facts, pairs = []) {
  const changers = [], fast = [], turns = [], denial = [];
  let multipleTurns = false;
  for (const card of cards) {
    if (!card?.name) continue;
    const name = gameChangerName(card);
    if (isGameChanger(card)) changers.push(card);
    if (PERMANENT_FAST_MANA.has(name)) fast.push(card);
    const {tags, text} = facts(card);
    // A loyalty ultimate alone is weak evidence of a deck's intended game plan.
    const rules = text.replace(/^[−-]\d+:.*$/gm, '');
    if (card.name === 'Boom // Bust' || BRACKET_LAND_DENIAL.has(name) || tags.includes('mass-land-denial') || bracketLandDenial(rules))
      denial.push(card);

    const several = /(?:^|[.,:] |\byou |\btarget player )takes? (?:two|three|X) extra turns/im.test(rules);
    if (BRACKET_EXTRA_TURNS.has(name) || several ||
        /(?:^|[.,:] |\n|\byou |\btarget player )takes? an extra turn/im.test(rules) ||
        (!text && tags.includes('extra-turn'))) {
      turns.push(card);
      if (several || ['Time Stretch', 'Expropriate', 'Lighthouse Chronologist'].includes(name)) multipleTurns = true;
    }
  }
  multipleTurns ||= turns.length > 1;
  const estimate = denial.length || changers.length > 6 || fast.length > 3 ? 5
    : pairs.length || multipleTurns || fast.length || changers.length > 3 ? 4
    : changers.length ? 3 : 2;
  return { estimate, changers, fast, turns, multipleTurns, denial, pairs };
}

if (typeof module !== 'undefined' && module.exports)
  module.exports = { bracketFromCards };
