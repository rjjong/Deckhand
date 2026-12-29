// Fallback for newly released sets that aren't in the latest booster data.
function limitedSets(sets) {
  const sizes = typeof module !== 'undefined' && module.exports ? require('./booster-sizes.cjs') : boosterSizes;
  return sets.filter(s => !s.digital && ['expansion', 'core', 'masters', 'draft_innovation'].includes(s.set_type))
    .map(({name, code, released_at}) => ({
      name, code, size: sizes[code] ?? (released_at < '2024-02-01' ? 15 : 14),
    }));
}

if (typeof module !== 'undefined' && module.exports) module.exports = limitedSets;
