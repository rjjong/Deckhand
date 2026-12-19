function companionEligible(card) {
  if (!card) return false;
  return (
    (card.keywords || []).includes('Companion') ||
    /(?:^|\n)Companion\s*[—-]/i.test(frontFace(card).oracle_text || card.oracle_text || '')
  );
}

// A companion is one designated sideboard/maybeboard copy, outside the main deck.
function deckCompanion(deck) {
  if (!deck.companion) return null;
  const preferred = deckIsConstructed(deck) ? 'side' : 'maybe';
  return (
    deckBoard(deck, preferred).find((card) => card.name === deck.companion) ||
    deckBoard(deck, preferred === 'side' ? 'maybe' : 'side').find(
      (card) => card.name === deck.companion,
    ) ||
    null
  );
}

function setDeckCompanion(deck, card) {
  if (!companionEligible(card)) return;
  // A designation belongs to one exact copy. Prefer the selected deck copy,
  // then reuse a matching copy for a search result before adding a new one.
  const constructed = deckIsConstructed(deck);
  const board = deckBoard(deck, constructed ? 'side' : 'maybe');
  const boards = [board, deck.cards, deckBoard(deck, constructed ? 'maybe' : 'side')];
  const existing = boards.flat();
  const copy = existing.includes(card)
    ? card
    : existing.find((candidate) => candidate.name === card.name) ||
      playingDeckCopy(card, !!deck.virtual || !!card.proxy);
  const from = boards.find((cards) => cards.includes(copy));
  const source = !from ? 'outside' : from === deck.cards ? 'main' : from === deck.sideboard ? 'side' : 'maybe';
  if (from) from.splice(from.indexOf(copy), 1);
  // Saved decks identify companions by name. Keep the chosen printing first.
  board.unshift(copy);
  deck.companion = copy.name;
  if (!from) ensurePlayingOwnership(deck, [copy]);
  logDeckChange(deck, { type: 'companion', name: copy.name, card: copy, from: source });
  scheduleSave(deck);
  toast(`${copy.name} is now the companion of ${deck.name}.`);
  if (state.screen === 'decklist' && state.activeDeckId === deck.id) render();
}

// Companion restrictions concern the starting deck, including commanders,
// but never the companion itself or other sideboard/maybeboard cards.
// Rules reference: Wizards' Ikoria release notes (individual companion rulings).
function companionCardFacts(card) {
  const front = frontFace(card);
  const split = card.layout === 'split';
  const type = (split ? card.type_line : front.type_line) || card.type_line || '';
  const cost = split
    ? (card.card_faces || []).map((face) => face.mana_cost || '').join('')
    : (front.mana_cost ?? card.mana_cost);
  const manaValue = typeof card.cmc === 'number' ? card.cmc : null;
  return {
    card,
    type,
    cost,
    manaValue,
    text: front.oracle_text ?? card.oracle_text ?? '',
    land: /\bLand\b/.test(type),
    permanent: /\b(?:Artifact|Battle|Creature|Enchantment|Land|Planeswalker)\b/.test(type),
  };
}

function companionHasActivatedAbility(facts) {
  // Basic land types grant mana abilities even when not printed in Oracle text.
  if (facts.land && /\b(?:Plains|Island|Swamp|Mountain|Forest)\b/.test(facts.type)) return true;
  // Ignore quoted abilities granted to other objects and reminder text.
  const text = facts.text.replace(/["“][^"”]*["”]/g, '').replace(/\([^)]*\)/g, '');
  if (text.includes(':')) return true;
  // These keywords represent activated abilities, sometimes outside the battlefield.
  return /(?:^|\n|, )(?:(?:[A-Za-z]+)?cycling|Equip|Fortify|Transmute|Transfigure|Unearth|Level up|Outlast|Crew|Embalm|Eternalize|(?:Commander )?Ninjutsu|Reinforce|Scavenge|Adapt|Reconfigure|Boast|Channel|Forecast|Craft|Encore|Saddle|Station)\b/i.test(
    text,
  );
}

function checkCompanionLegality(deck) {
  if (!deck.companion) return [];
  const issues = [];
  const add = (text, cards = [], level = 'error') =>
    issues.push({ level, text, cards, affected: cards.length ? cards : [deck.companion] });
  const companion = deckCompanion(deck);
  if (!companion) {
    add(`${deck.companion} is selected as companion but is missing from the deck.`);
    return issues;
  }
  if (!companionEligible(companion)) {
    add(`${companion.name} does not have the companion ability.`);
    return issues;
  }
  const constructed = deckIsConstructed(deck);
  const leaders = constructed ? [] : deckLeaders(deck);
  if (leaders.some((card) => card.name === companion.name))
    add('A commander cannot also be the companion.');
  if (!constructed) {
    const verdict = fmtVerdict(companion, deckFormat(deck));
    const level = deckFormatIssueLevel(companion, deck, verdict);
    if (level)
      add(
        `${companion.name} is not legal in ${fmtLabelOf(deckFormat(deck))}.`,
        [],
        level,
      );
    else if (verdict === 'unknown') queueFmtLegality([companion.name]);
    if (deck.admiral && !colorIdentityOkDeck(companion, deck))
      add(`${companion.name} is outside your Commanders' color identity.`);
  }
  const starting = leaders.concat(deck.cards || []).map(companionCardFacts);
  const reject = (predicate, rule) => {
    const names = [...new Set(starting.filter(predicate).map(({ card }) => card.name))];
    if (names.length) add(`${companion.name}: ${rule}`, names);
  };
  const name = companion.name.split(' // ')[0];
  const valueRules = [
    'Gyruda, Doom of Depths',
    'Obosh, the Preypiercer',
    'Keruga, the Macrosage',
    'Lurrus of the Dream-Den',
  ];
  const unknown = starting.filter(
    (facts) =>
      !facts.type ||
      (valueRules.includes(name) && facts.manaValue === null) ||
      (name === 'Jegantha, the Wellspring' && facts.cost === undefined),
  );
  if (unknown.length)
    add(
      `Missing card details to fully check ${name}'s companion requirement.`,
      [...new Set(unknown.map(({ card }) => card.name))],
      'warn',
    );
  switch (name) {
    case 'Gyruda, Doom of Depths':
      reject(
        (c) => c.manaValue !== null && c.manaValue % 2 !== 0,
        'every starting card must have even mana value.',
      );
      break;
    case 'Obosh, the Preypiercer':
      reject(
        (c) => !c.land && c.manaValue !== null && c.manaValue % 2 !== 1,
        'every nonland must have odd mana value.',
      );
      break;
    case 'Keruga, the Macrosage':
      reject(
        (c) => !c.land && c.manaValue !== null && c.manaValue < 3,
        'every nonland must have mana value 3 or greater.',
      );
      break;
    case 'Lurrus of the Dream-Den':
      reject(
        (c) => c.permanent && c.manaValue !== null && c.manaValue > 2,
        'every permanent must have mana value 2 or less.',
      );
      break;
    case 'Jegantha, the Wellspring':
      reject((c) => {
        const symbols = (c.cost || '').toUpperCase().match(/\{[^}]+\}/g) || [];
        return new Set(symbols).size !== symbols.length;
      }, 'mana costs cannot repeat the same mana symbol.');
      break;
    case 'Kaheera, the Orphanguard':
      reject(
        (c) =>
          /\bCreature\b/.test(c.type) &&
          !/\b(?:Cat|Elemental|Nightmare|Dinosaur|Beast)\b/.test(c.type.split(/—|–/)[1] || '') &&
          !/\bchangeling\b|is every creature type/i.test(c.text),
        'every creature must be a Cat, Elemental, Nightmare, Dinosaur or Beast.',
      );
      break;
    case 'Lutri, the Spellchaser': {
      const seen = new Set();
      reject((c) => {
        if (c.land) return false;
        if (seen.has(c.card.name)) return true;
        seen.add(c.card.name);
        return false;
      }, 'nonland cards must have different names.');
      break;
    }
    case 'Umori, the Collector': {
      const nonlands = starting.filter((c) => !c.land && c.type);
      const types = [
        'Artifact',
        'Battle',
        'Creature',
        'Enchantment',
        'Instant',
        'Kindred',
        'Tribal',
        'Planeswalker',
        'Sorcery',
      ];
      if (
        nonlands.length &&
        !types.some((type) =>
          nonlands.every((c) =>
            new RegExp('\\b' + type + '\\b').test(
              c.type.split(/—|–/)[0].replace(/Tribal/g, 'Kindred'),
            ),
          ),
        )
      )
        add(`${name}: all nonland cards must share a card type.`, [
          ...new Set(nonlands.map(({ card }) => card.name)),
        ]);
      break;
    }
    case 'Yorion, Sky Nomad': {
      const spec = deckSpec(deck),
        minimum = spec.min + 20;
      if (spec.max < minimum)
        add(
          `${name} cannot be a companion in ${fmtLabelOf(deckFormat(deck))}: the format fixes the deck at ${spec.max} cards.`,
        );
      else if (starting.length < minimum)
        add(
          `${name}: the starting deck needs at least ${minimum} cards (${minimum - starting.length} more).`,
        );
      break;
    }
    case 'Zirda, the Dawnwaker':
      reject(
        (c) => c.permanent && !companionHasActivatedAbility(c),
        'every permanent must have an activated ability.',
      );
      break;
    default:
      add(
        `Check ${name}'s companion requirement manually; automatic validation is not available for this card.`,
        [],
        'warn',
      );
  }
  return issues;
}
