// Explicit semantic analysis. Each rule family is a concept, including its
// examples. Co-occurring vocabulary connects paraphrases without a second model.
const aliases = [
  [/\b(blink|flicker)\w*/gi, 'exile return battlefield new object'],
  [/\b(fizzle|whiff)\w*/gi, 'illegal target resolve'],
  [/\b(bounce|unsummon)\w*/gi, 'return hand battlefield'],
  [/\b(tutor|fetch)\w*/gi, 'search library shuffle'],
  [/\b(board wipe|wrath)\w*/gi, 'destroy all creatures'],
  [/\b(etb|enters play)\b/gi, 'enters battlefield triggers'],
  [/\b(sac|saccing|sacced)\b/gi, 'sacrifice permanent graveyard'],
  [/\b(buff|pump)\w*/gi, 'power toughness continuous effect'],
  [/\b(mana screw|mana flood)\b/gi, 'lands mulligan'],
  [/\b(decked|decking out|empty deck)\b/gi, 'draw empty library loses game'],
  [/\b(summoning sickness|just played)\b/gi, 'controlled continuously attack untap'],
  [/\b(double up|duplicate)\b/gi, 'copy'],
  [/\b(resurrect|reanimate)\w*/gi, 'graveyard return battlefield'],
];
export function expand(text) {
  return aliases.reduce((s, [pattern, meaning]) => s.replace(pattern, meaning), text);
}
const family = (n) => n.replace(/[a-z]$/, '');
export function semanticIndex(data, terms) {
  const concepts = new Map(),
    postings = new Map();
  for (const { ruleNumber: n, ruleText: t, examples = [] } of Object.values(data)) {
    if (!n || !t) continue;
    const id = family(n);
    if (!concepts.has(id)) concepts.set(id, new Map());
    const words = concepts.get(id);
    for (const word of terms(t + ' ' + (examples || []).join(' ')))
      words.set(word, (words.get(word) || 0) + 1);
  }
  for (const [id, words] of concepts) {
    const norm = Math.sqrt(words.size);
    for (const [w, count] of words) {
      if (!postings.has(w)) postings.set(w, []);
      postings.get(w).push([id, (1 + Math.log(count)) / norm]);
    }
  }
  return (text) => {
    const vector = new Map();
    for (const w of terms(expand(text))) {
      const matches = postings.get(w);
      if (!matches) continue;
      const weight = Math.log(concepts.size / matches.length) ** 2;
      for (const [id, v] of matches) vector.set(id, (vector.get(id) || 0) + weight * v);
    }
    const peak = Math.max(1, ...vector.values());
    return (n) => (10 * (vector.get(family(n)) || 0)) / peak;
  };
}

// Follow a single hop so cycles and broad chapter references cannot take
// over the prompt. Prefer substantive subrules over keyword headings.
export function dependencies(text, byId) {
  const hits = new Set();
  for (const n of text.match(/\b\d{3}\.\d+[a-z]?\b/g) || []) {
    const rule = byId.get(n);
    if (!rule) continue;
    hits.add(rule.t.length < 30 && byId.has(n + 'a') ? n + 'a' : n);
  }
  return [...hits];
}
