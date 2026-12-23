import { semanticIndex, dependencies, expand } from './judge-index.mjs';
import { createReadStream } from 'node:fs';
import { readFile, writeFile, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { createInterface } from 'node:readline';

const concepts = [
  [/\b(can.t|cannot)\b.*\b(can|may)\b|\ballow\w*.*prevent/i, ['101.2']],
  [/\b(tokens?|populate)\b/i, ['111.7', '111.8', '110.1']],
  [/\b(aura|enchant)\b/i, ['303.4a', '303.4f', '115.1b']],
  [/\bowner|\bown(s|ership)\b/i, ['108.3']],
  [/\buntap step\b/i, ['502.4']],
  [/\bpass(es|ing)?\b.*priority|priority.*pass/i, ['117.4']],
  [/\bspell\b.*stack|stack.*\bspell\b/i, ['112.1', '405.2']],
  [/\bpay\w*\b.*cost|cost.*pay/i, ['118.3', '601.2h']],
  [/\bstatic abilit/i, ['604.1']],
  [/activat\w*.*abilit/i, ['602.2', '117.1b']],
  [/\bzone\b.*chang|chang\w* zones?|new object|leav\w* the battlefield/i, ['400.7', '122.2']],
  [/\bcounters?\b.*(cancel|minus|plus|keep|retain)|[+-]1\/[+-]1/i, ['122.2', '122.3', '704.5q']],
  [/draw.*(empty|left|library)|library.*draw/i, ['121.4', '104.3c']],
  [/unused mana|mana pool/i, ['106.4']],
  [/\bcolorless mana/i, ['107.4c']],
  [/basic land type/i, ['305.6']],
  [/(play\w*|drop) (an? |another )?land\b/i, ['305.1', '305.2']],
  [/cast\w* (an? )?sorcery/i, ['307.1']],
  [/\b(blocked|blockers?|blocking)\b/i, ['509.1a', '509.1h']],
  [/\battack\w*\b.*(tapped|combat|control)|tapped.*attack/i, ['508.1a', '506.4']],
  [/haste|summoning sickness|tap.symbol/i, ['302.6', '702.10b']],
  [/commander deck|deck construction|color identity/i, ['903.5a', '903.5b', '903.5c']],
  [/\b(zero|0) damage/i, ['120.8']],
  [/\b(board wipe|affected|affects?)\b/i, ['115.10a']],
  [/\btrigger\w*.*cast|cast\w*.*trigger/i, ['117.2a']],

  [/target|fizzle/i, ['608.2b']],
  [/mana abilit/i, ['605.3b', '605.1a']],
  [/commander(?! deck)/i, ['903.8', '903.9a', '903.9b']],
  [/blink|flicker|return.*battlefield/i, ['400.7']],
  [/deathtouch/i, ['702.2c', '702.2b']],
  [/sacrific/i, ['701.21a']],
  [/trample/i, ['702.19b']],
  [/indestructible|toughness|-1\/-1/i, ['704.5f', '702.12b', '704.5g']],
  [/trigger|whenever/i, ['603.2', '603.3']],
  [/dies|died|leaves? the battlefield/i, ['700.4', '603.10a']],
  [/respond|response|stack/i, ['117.7', '113.7a']],
  [/replace|instead/i, ['616.1', '614.1']],
  [/legend rule/i, ['704.5j']],
  [/cop(y|ies)|clone/i, ['707.2']],
  [/\blayers?\b|loses? all abilities/i, ['613.1']],
];
const stop = new Set(
  'the this that there when with what how can does will would your have from then they card spell creature player opponent into after before other'.split(
    ' ',
  ),
);
function terms(text) {
  return new Set(
    (text.toLowerCase().match(/[a-z]{3,}/g) || [])
      .filter((w) => !stop.has(w))
      .map((w) => w.replace(/s$/, '')),
  );
}

export function indexRules(data) {
  const byId = new Map(),
    frequencies = new Map();
  for (const { ruleNumber: n, ruleText: t } of Object.values(data)) {
    if (!/^\d{3}(\.\d+[a-z]?)?$/.test(n) || !t) continue;
    const words = terms(t);
    byId.set(n, { n, t, words });
    for (const w of words) frequencies.set(w, (frequencies.get(w) || 0) + 1);
  }
  const semantic = semanticIndex(data, terms);
  return (q, cards, hints) => {
    const similarity = semantic(q);
    const expanded = expand(q);
    const scores = new Map();
    const boost = (n, points) => scores.set(n, Math.max(scores.get(n) || 0, points));
    for (const n of q.match(/\b\d{3}\.\d+[a-z]?\b/g) || []) boost(n, 200);
    const oracle = cards.map((c) => c.oracle).join(' ');
    for (const [pattern, numbers] of concepts) {
      const weight =
        pattern.test(q) || pattern.test(expanded)
          ? numbers[0] === '117.7'
            ? 45
            : 80
          : pattern.test(oracle)
            ? 12
            : 0;
      if (weight) numbers.forEach((n, i) => boost(n, weight - i * 5));
    }
    hints.slice(0, 8).forEach(({ n }, i) => boost(n, 9 - i));
    const query = terms(q + ' ' + expanded),
      cardTerms = terms(oracle);
    for (const { n, t, words } of byId.values()) {
      if (
        /^70[12]\.\d+$/.test(n) &&
        t.length > 2 &&
        (' ' + q.toLowerCase().replace(/[^a-z0-9-]+/g, ' ') + ' ').includes(
          ' ' + t.toLowerCase() + ' ',
        )
      )
        boost(n + 'a', 60);
      let relevance = similarity(n);
      for (const w of words) {
        const weight = query.has(w) ? 1 : cardTerms.has(w) ? 0.12 : 0;
        if (weight) relevance += weight * Math.log(byId.size / frequencies.get(w));
      }
      if (relevance)
        scores.set(n, (scores.get(n) || 0) + relevance / Math.sqrt(1 + t.length / 400));
    }
    const seeds = [...scores].sort((a, b) => b[1] - a[1]).slice(0, 3);
    for (const [n, score] of seeds) {
      const t = byId.get(n)?.t;
      if (t)
        for (const child of dependencies(t, byId).slice(0, 2))
          boost(child, Math.min(32, score * 0.9));
    }
    const result = [];
    const focused = [...scores.values()].some((score) => score >= 45);
    let left = 3400;
    for (const [n] of [...scores].sort((a, b) => b[1] - a[1])) {
      if (focused && result.length >= 5 && scores.get(n) < 9) break;
      const t = byId.get(n)?.t;
      if (!t || t.length > left || (t.length < 30 && scores.get(n) < 100)) continue;
      result.push({ n, t });
      left -= t.length;
      if (result.length === 8) break;
    }
    return result;
  };
}

export function enrich(context, cards, rank) {
  const query = terms(context.q);
  const score = (text) => [...terms(text)].filter((w) => query.has(w)).length;
  const budget = Math.floor(2500 / Math.max(1, context.cards.length));
  context.cards = context.cards.map((card) => {
    const found = cards.get(card.name.toLowerCase());
    if (!found) return card;
    let left = budget;
    const rulings = [...found.rulings]
      .sort((a, b) => score(b) - score(a))
      .filter((text) => {
        if (text.length > left) return false;
        left -= text.length;
        return true;
      })
      .slice(0, 4);
    return { ...card, type: found.type, oracle: found.oracle || card.oracle, rulings };
  });
  const selected = rank?.(
    [context.q, ...(context.previous || [])].join(' '),
    context.cards,
    context.rules,
  );
  if (selected?.length) context.rules = selected;
}

async function catalog(directory) {
  const cards = new Map(),
    ids = new Map();
  async function rows(name, add) {
    await pipeline(
      createReadStream(join(directory, name + '-slim.jsonl.gz')),
      createGunzip(),
      async (input) => {
        for await (const line of createInterface({ input })) if (line) add(JSON.parse(line));
      },
    );
  }
  await rows('oracle', (c) => {
    const card = {
      type: c.tl,
      oracle: c.ot || c.f?.map((f) => f.name + ': ' + (f.ot || '')).join('\n'),
      rulings: [],
    };
    cards.set(c.n.toLowerCase(), card);
    ids.set(c.o, card);
  });
  await rows('rulings', (r) => {
    const card = ids.get(r.o);
    if (card) card.rulings = r.r.map((item) => item.c).filter(Boolean);
  });
  if (!cards.size) throw Error('Empty catalog');
  return cards;
}

export function judgeSources(directory, fetchImpl) {
  const path = join(directory, 'judge-rules.json');
  let cards = new Map(),
    rank;
  function install(data) {
    if (Object.keys(data).length < 1000 || !data['608.2b']?.ruleText) throw Error('Invalid rules');
    rank = indexRules(data);
  }
  async function refreshRules() {
    try {
      if (!rank) install(JSON.parse(await readFile(path, 'utf8')));
      if (Date.now() - (await stat(path)).mtimeMs < 86400000) return;
    } catch {}
    const response = await fetchImpl('https://api.academyruins.com/cr', {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error('Rules unavailable');
    const data = await response.json();
    install(data);
    await writeFile(path + '.tmp', JSON.stringify(data));
    await rename(path + '.tmp', path);
  }
  function refresh() {
    refreshRules().catch(() => console.warn('Judge: using previous or client rules'));
    catalog(directory)
      .then((next) => {
        cards = next;
        console.log('Judge catalog:', cards.size);
      })
      .catch(() => console.warn('Judge: using previous or client card data'));
  }
  refresh();
  setInterval(refresh, 6 * 3600000).unref();
  return (context) => enrich(context, cards, rank);
}
