const types = ['Legendary','Creature','Land','Artifact','Enchantment','Instant','Sorcery','Planeswalker','Battle'];
const colors = ['C','W','U','B','R','G'];
const choices = {
  rarity: ['common','uncommon','rare','mythic'],
  color: [...colors,'multi','2c','3c','4c','5c'],
  type: types,
  finish: ['foil','nonfoil'],
};
const glyphs = [...colors,'multi','rC','rU','rR','rM',...types.slice(1),'token','foil'];

function active(rules) {
  return rules && (rules.price || Object.keys(choices).some(k => rules[k]?.length));
}

function matches(r, card) {
  if (!active(r)) return false;
  const type = (card.type_line || '').split('//')[0].split(/\s+/);
  const own = card.cc ?? (type.includes('Land') ? [] : card.colors);
  if (r.color?.length && !Array.isArray(own)) return false;
  const n = own?.length || 0;
  if (r.color?.length && !r.color.includes(n > 1 ? n+'c' : own[0] || 'C') &&
      !(n > 1 && r.color.includes('multi'))) return false;
  if (r.type?.length && !r.type.some(t => type.includes(t))) return false;
  if (r.rarity?.length && !r.rarity.includes(card.rarity)) return false;
  if (r.finish?.length && !r.finish.includes(card.foil ? 'foil' : 'nonfoil')) return false;
  if (r.price && (card.eur == null || (r.price.min > 0 && card.eur <= r.price.min) ||
      (r.price.max != null && card.eur > r.price.max))) return false;
  return true;
}

export function autoBinder(rows, card) {
  for (const [key, b] of rows)
    if (key.startsWith('binder:') && matches(b.rules, card)) return b.id;
  return null;
}

function overlap(a,b) {
  if (!a?.price || !b?.price) return false;
  const expand = list => list.flatMap(v => v === 'multi' ? ['2c','3c','4c','5c'] : v);
  return a.price.min < (b.price.max ?? Infinity) && b.price.min < (a.price.max ?? Infinity) &&
    ['rarity','color','finish'].every(k => !a[k]?.length || !b[k]?.length ||
      expand(a[k]).some(v => expand(b[k]).includes(v)));
}

export function configureBinder(rows, binder, options, save, merge, check) {
  if (!options) return;
  const {view, rules = {}, glyphs: icons} = options;
  check(['none','color','rarity','type','finish'].includes(view?.group) &&
    ['name','added','price','mv'].includes(view.sort) && ['asc','desc'].includes(view.sortDir));
  const select = (values, allowed) => {
    check(Array.isArray(values) && values.length <= allowed.length && values.every(v => allowed.includes(v)));
    return [...new Set(values)];
  };
  if ('friendsVisible' in options) binder.friendsVisible = options.friendsVisible === true;
  binder.glyphs = select(icons,glyphs);
  binder.view = {group:view.group,sort:view.sort,sortDir:view.sortDir};
  const next = {};
  for (const [k,allowed] of Object.entries(choices)) next[k] = select(rules[k] ?? [],allowed);
  if (rules.price) {
    const {min,max} = rules.price;
    check(Number.isFinite(min) && min >= 0 && (max == null || Number.isFinite(max) && max > min));
    next.price = {min,max:max ?? null};
    for (const [key,other] of rows)
      if (key.startsWith('binder:') && other.id !== binder.id) check(!overlap(next,other.rules),'overlap',422);
  }
  if (!active(next)) {
    delete binder.rules;
    return;
  }
  binder.rules = next;
  for (const [key,card] of [...rows]) {
    if (!key.startsWith('collection-item:')) continue;
    const here = card.binder === binder.id;
    if (!here && active(rows.get('binder:'+card.binder)?.rules)) continue;
    if (matches(next,card) === here) continue;
    const destination = here ? autoBinder(rows,card) : binder.id;
    save(key,null);
    merge(rows,save,{...card,binder:destination});
  }
}
