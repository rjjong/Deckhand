// Basic lands split over the colours by how many spells each colour has
// (largest remainder, so the total is always exact).
function splitBasicLands(counts, total) {
  const cols = Object.keys(counts).filter((c) => counts[c] > 0);
  const sum = cols.reduce((a, c) => a + counts[c], 0);
  const out = {};
  if (!sum || !total) return out;
  const raw = cols.map((c) => ({ c, v: (total * counts[c]) / sum }));
  let used = 0;
  raw.forEach((r) => {
    out[r.c] = Math.floor(r.v);
    used += out[r.c];
  });
  raw.sort((a, b) => b.v - Math.floor(b.v) - (a.v - Math.floor(a.v)) || counts[b.c] - counts[a.c]);
  for (let i = 0; used < total; i = (i + 1) % raw.length) {
    out[raw[i].c]++;
    used++;
  }
  return out;
}

const BASIC_LAND_NAMES = {
  W: 'Plains',
  U: 'Island',
  B: 'Swamp',
  R: 'Mountain',
  G: 'Forest',
};

// One land slot per source. Multi-colour lands share that slot across usable colours.
const LAND_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M2 19 10 5l5 9 3-5 5 10zM7 10l3 2 3-2"/></svg>';
const LAND_NAMES = { ...BASIC_LAND_NAMES, C: 'Wastes' };
const LAND_KEYS = Object.keys(LAND_NAMES);
const emptyLandCounts = () => Object.fromEntries(LAND_KEYS.map((key) => [key, 0]));

function landBaseline(format) {
  if (format === 'limited') return 17;
  return isConstructedFmt(format) || format === 'premodern' ? 24 : 40;
}

function landAllocation(pips, target, sources = [], enforceMinimum = true) {
  const total = LAND_KEYS.reduce((sum, key) => sum + pips[key], 0);
  const required = enforceMinimum
    ? Object.keys(BASIC_LAND_NAMES).filter((key) => pips[key] > 0)
    : [];
  const slots = Math.min(target, Math.max(required.length, target - sources.length));
  const counts = emptyLandCounts();
  if (!total || !slots) return counts;
  const need = emptyLandCounts();
  for (const key of LAND_KEYS) need[key] = (target * pips[key]) / total;
  for (const source of sources) {
    const usable = source.filter((key) => pips[key] > 0);
    for (const key of usable) need[key] -= 1 / usable.length;
  }
  // Keep the proportional split wherever possible. If nonbasics cover a
  // colour completely, transfer one slot from the most abundant basic.
  Object.assign(counts, splitBasicLands(need, slots));
  for (const key of required) {
    if (counts[key]) continue;
    const donor = LAND_KEYS.filter((k) => counts[k] > (required.includes(k) ? 1 : 0)).sort(
      (a, b) => counts[b] - counts[a],
    )[0];
    if (donor) counts[donor]--;
    else if (Object.values(counts).reduce((sum, n) => sum + n, 0) >= slots) break;
    counts[key]++;
  }
  return counts;
}

function landOptions({ landSettings: settings = {} }, defaultOffset = 2) {
  const factor = settings?.factor;
  return {
    ramp: settings?.ramp !== false,
    mdfc: settings?.mdfc !== false,
    factor: Number.isFinite(factor) && factor >= 0 && factor <= 1 ? factor : 0.35,
    curve: settings?.curve !== false,
    strategy: typeof settings?.strategy === 'boolean' ? settings.strategy : null,
    offset: Number.isInteger(settings?.offset)
      ? Math.max(-10, Math.min(15, settings.offset))
      : defaultOffset,
  };
}

// Apply the same adjustment relative to each format’s baseline.
function landCurveAdjustment(average) {
  if (average <= 2.5) return -3;
  if (average <= 3) return -2;
  if (average < 3.5) return -1;
  if (average <= 4) return 0;
  return Math.ceil((average - 4) * 2);
}

function hasLandStrategy(tag) {
  const slug = tag.trim().toLowerCase().replace(/[ _]+/g, '-');
  return (
    /(^|-)landfall(-|$)/.test(slug) ||
    [
      'lands-matter',
      'land-count-matters',
      'extra-land',
      'play-additional-land',
      'discard-outlet-land',
      'sacrifice-outlet-land',
      'lands-in-graveyard-matter',
      'synergy-land-graveyard',
      'recursion-land',
    ].includes(slug)
  );
}

function landStrategyCard(card, tags) {
  return (
    tags.some(hasLandStrategy) ||
    /\blandfall\b|whenever a land enters (?:the battlefield )?under your control|discard a land card:|play (?:an |two |three )?additional lands?|play lands? from your graveyard|number of lands you control/i.test(
      oracleAllText(card),
    )
  );
}

// Transforming into a land does not make the back playable from hand.
function isSpellLandMdfc(card) {
  if (card.layout !== 'modal_dfc') return false;
  const [front, back] = (card.type_line || '').split('//');
  const frontType = card.card_faces?.[0]?.type_line || front;
  const backType = card.card_faces?.[1]?.type_line || back || '';
  return !/\bLand\b/i.test(frontType) && /\bLand\b/i.test(backType);
}

function deckLandPlan(deck) {
  const format = deckFormat(deck);
  const leaders = deckIsConstructed(deck) ? [] : deckLeaders(deck);
  const strategyLeaders = [],
    costLeaders = [];
  for (const leader of leaders) {
    const tags = getCardTags(deck, leader.name, leader);
    if (landStrategyCard(leader, tags)) strategyLeaders.push(leader.name);
    else if (tags.some((tag) => tag.trim().toLowerCase() === 'cost-ignorer'))
      costLeaders.push(leader.name);
  }
  const ignoresCost = !strategyLeaders.length && costLeaders.length > 0;
  if (ignoresCost) strategyLeaders.push(...costLeaders);
  const options = landOptions(deck, ignoresCost ? -2 : 2);
  const pips = emptyLandCounts();
  const basics = emptyLandCounts();
  const sources = [];
  const ramp = new Map();
  let rampCount = 0;
  const mdfcs = [];
  let mana = 0,
    spells = 0;
  let discounts = 0;
  const identity = leaders.length ? deckColorIdentity(deck) : [];
  for (const card of [...deck.cards, ...leaders]) {
    const front = card.card_faces?.[0] || card;
    const type = (front.type_line || card.type_line || '').split('//')[0];
    if (isCollectionBasicLand(card)) {
      const name = (card.name || '').replace(/^Snow-Covered /i, '').toLowerCase();
      const key = LAND_KEYS.find((k) => LAND_NAMES[k].toLowerCase() === name);
      const color = key || producedManaOf(card)[0] || 'C';
      basics[color]++;
      continue;
    }
    const tags = getCardTags(deck, card.name, card);
    if (/\bLand\b/i.test(type)) {
      sources.push(producedManaOf(card));
      continue;
    }
    // Land/land pathways already count as a full land above. Spell/land
    // cards still contribute mana costs, but never receive both credits.
    const isMdfc = isSpellLandMdfc(card) && !leaders.includes(card);
    if (isMdfc) mdfcs.push(card.name);
    const mv = card.cmc ?? card.mana_value ?? front.cmc ?? front.mana_value;
    if (
      Number.isFinite(mv) &&
      mv >= 0 &&
      mv <= 3 &&
      !(isMdfc && options.mdfc) &&
      tags.some((tag) => tag.trim().toLowerCase() === 'ramp')
    ) {
      ramp.set(card.name, (ramp.get(card.name) || 0) + 1);
      rampCount++;
    }
    if (Number.isFinite(mv)) {
      const discounted = tags.some((tag) => tag.trim().toLowerCase() === 'discount-self');
      if (discounted) discounts++;
      mana += discounted ? mv / 2 : mv;
      spells++;
    }
    // A hybrid symbol costs one pip. Count each payable colour fractionally.
    const cost =
      ['modal_dfc', 'split', 'adventure'].includes(card.layout) && card.card_faces?.length
        ? card.card_faces.map((face) => face.mana_cost || '').join(' ')
        : rawManaCost(card);
    for (const [, symbol] of cost.matchAll(/\{([^}]+)\}/g)) {
      const colors = symbol.split('/').filter((key) => LAND_KEYS.includes(key));
      const allowed = colors.filter(
        (key) => key === 'C' || !leaders.length || identity.includes(key),
      );
      const choices = allowed.length ? allowed : colors;
      for (const key of choices) pips[key] += 1 / choices.length;
    }
  }
  const average = spells ? mana / spells : 0;
  const base = landBaseline(format);
  const curve = options.curve && spells ? landCurveAdjustment(average) : 0;
  const detected = strategyLeaders.length > 0;
  const strategyEnabled = options.strategy ?? detected;
  const theme = strategyEnabled ? options.offset : 0;
  const rampBlocked = strategyEnabled && !ignoresCost;
  const rampEnabled = options.ramp && !rampBlocked;
  const factor = rampEnabled ? options.factor : 0;
  const credit = Number((rampCount * factor).toFixed(2));
  const mdfcCredit = options.mdfc ? mdfcs.length / 2 : 0;
  const current = sources.length + Object.values(basics).reduce((sum, n) => sum + n, 0);
  const subtotal = Number((base + curve + theme - credit - mdfcCredit).toFixed(2));
  const minimum = Object.keys(BASIC_LAND_NAMES).filter((key) => pips[key] > 0).length;
  const target = Math.max(minimum, Math.ceil(subtotal));
  const weights = { ...pips };
  const noPips = !Object.values(pips).some(Boolean);
  if (noPips && (spells || leaders.length)) {
    for (const key of identity.length ? identity : ['C']) weights[key] = 1;
  }
  const suggested = landAllocation(weights, target, sources, !noPips);
  const balanceChanges = noPips
    ? []
    : LAND_KEYS.filter((key) => Math.abs(suggested[key] - basics[key]) > 3).map(
        (key) => LAND_NAMES[key] + ' ' + basics[key] + ' → ' + suggested[key],
      );
  return {
    balanceChanges,
    discounts,
    rampBlocked,
    offset: options.offset,
    strategyName: ignoresCost ? 'Cost-ignoring strategy' : 'Land strategy',
    format,
    base,
    curve,
    theme,
    strategyEnabled,
    detected,
    strategyLeaders,
    average,
    ramp,
    rampCount,
    rampEnabled,
    factor,
    credit,
    mdfcs,
    mdfcCredit,
    current,
    subtotal,
    minimum,
    target,
    basics,
    pips,
    suggested,
    noPips,
    nonbasic: sources.length,
  };
}

function landTotal({
  target,
  nonbasic = 0,
  base,
  credit,
  mdfcCredit,
  curve,
  theme,
  subtotal,
  minimum = 0,
}) {
  const slots = Math.max(minimum, target - nonbasic);
  const replace = Math.max(0, minimum - Math.max(0, target - nonbasic));
  let calculation = '';
  if (base != null) {
    const changes = [-credit, -mdfcCredit, curve, theme].filter(Boolean);
    const steps = changes.map((n) => (n > 0 ? ' + ' : ' − ') + Math.abs(n)).join('');
    const rounding =
      Math.ceil(subtotal) < minimum
        ? ` (minimum ${minimum})`
        : subtotal !== target
          ? ' (rounded up)'
          : '';
    calculation = changes.length
      ? `<span class="land-equation">${base}${steps} = ${subtotal}${rounding}</span>`
      : '<span class="land-equation">Format default unchanged</span>';
  }
  return `<div class="land-total">
    <strong>${target} lands</strong>
    <span>${base != null ? `${target - slots} nonbasic · ${slots} basic` : 'Recommended total'}</span>
    ${calculation}</div>
    ${replace ? `<p>Replace ${replace} nonbasic ${replace === 1 ? 'land' : 'lands'} to keep one basic of each color.</p>` : ''}
    ${nonbasic > target ? `<p>Nonbasics alone exceed the target by ${nonbasic - target}.</p>` : ''}`;
}

function landChangeClass(amount) {
  return amount > 0 ? 'land-add' : amount < 0 ? 'land-cut' : '';
}

function landResults({ pips, suggested, basics }) {
  const rows = LAND_KEYS.filter((key) => pips[key] || suggested[key] || basics?.[key]);
  return rows.length
    ? `<table><thead><tr><th>Basic land</th><th>Pips</th>${basics ? '<th>Now</th>' : ''}<th>Target</th>${basics ? '<th>Change</th>' : ''}</tr></thead>
    <tbody>${rows
      .map((key) => {
        const diff = suggested[key] - (basics?.[key] || 0);
        return `<tr><th scope="row">${manaIconSvg(key, 17)} ${LAND_NAMES[key]}</th>
        <td>${Number(pips[key].toFixed(2))}</td>${basics ? `<td>${basics[key]}</td>` : ''}
        <td><strong>${suggested[key]}</strong></td>
        ${basics ? `<td class="${landChangeClass(diff)}">${diff > 0 ? '+' : ''}${diff || '—'}</td>` : ''}</tr>`;
      })
      .join('')}</tbody></table>`
    : `<p>${basics ? 'Add spells to see a suggested split.' : 'Enter mana symbols to see the basic land split.'}</p>`;
}

function landRampHtml({ ramp, rampCount, factor, credit }) {
  if (!rampCount) return '<p>No eligible ramp cards found.</p>';
  const cards = [...ramp].sort(([a], [b]) => a.localeCompare(b));
  return `<div class="land-ramp">
    <p> ${rampCount} × ${factor} = ${credit ? '−' : ''}${credit} ${credit === 1 ? 'land' : 'lands'}</p>
    <ul>${cards.map(([name, qty]) => `<li>${qty}× ${escapeHtml(name)}</li>`).join('')}</ul>
  </div>`;
}

function mountLandAdjustments(body, deck) {
  const options = landOptions(deck);
  if (!Number.isInteger(deck.landSettings?.offset)) delete options.offset;
  const section = (key, title, content = '') => `<details class="land-setting">
    <summary><span data-setting-title="${key}">${title}</span><span data-delta="${key}"></span></summary>
    <label class="scanner-setting-toggle">Enable ${title.toLowerCase()}
      <input type="checkbox" name="${key}" ${options[key] ? 'checked' : ''}>
    </label>
    ${content}
    <div data-info="${key}"></div>
  </details>`;
  const slider = (key, label, min, max, step) => `<label class="land-factor">${label}
    <input type="range" name="${key}" min="${min}" max="${max}" step="${step}" value="${options[key] ?? 0}">
    <output data-value="${key}"></output>
  </label>`;
  body.innerHTML = `<div id="landResults" aria-live="polite"></div>
  <div class="land-settings">
    <div class="land-default"></div>
    ${section(
      'ramp',
      'Ramp reduction',
      slider('factor', 'Lands per ramp card', 0, 1, 0.05) +
        '<p>Only ramp cards with mana value 3 or less count.</p>',
    )}
    ${section('mdfc', 'MDFC lands')}
    ${section('curve', 'Mana curve')}
    ${section(
      'strategy',
      'Land strategy',
      slider('offset', 'Land offset', -10, 15, 1) +
        '<button class="land-auto" type="button">Use automatic detection</button>',
    )}
    <div class="land-final" aria-live="polite"></div>
  </div>`;
  const controls = body.querySelector('.land-settings');
  const auto = controls.querySelector('.land-auto');
  const signed = (n) => (n > 0 ? '+' + n : String(n));
  const draw = () => {
    const plan = deckLandPlan(deck);
    const update = (key, enabled, amount, info) => {
      controls.querySelector(`[name="${key}"]`).checked = enabled;
      controls.querySelector(`[data-delta="${key}"]`).textContent = enabled
        ? signed(amount) + (Math.abs(amount) === 1 ? ' land' : ' lands')
        : 'Off';
      controls.querySelector(`[data-info="${key}"]`).innerHTML = info;
    };
    controls.querySelector('[data-setting-title="strategy"]').textContent = plan.strategyName;
    controls.querySelector('[name="strategy"]').parentElement.firstChild.textContent =
      'Enable ' + plan.strategyName.toLowerCase();
    controls.querySelector('[name="offset"]').value = plan.offset;
    controls.querySelector('[name="ramp"]').disabled = plan.rampBlocked;
    controls.querySelector('[name="factor"]').disabled = !plan.rampEnabled;
    controls.querySelector('[data-value="factor"]').value = options.factor;
    controls.querySelector('[name="offset"]').disabled = !plan.strategyEnabled;
    controls.querySelector('[data-value="offset"]').value = signed(plan.offset);
    auto.hidden = options.strategy === null;
    const rampNote = plan.rampBlocked
      ? '<p>Ramp reduction is off while Land strategy is enabled.</p>'
      : '';
    update('ramp', plan.rampEnabled, -plan.credit, rampNote + landRampHtml(plan));
    update(
      'mdfc',
      options.mdfc,
      -plan.mdfcCredit,
      `<p>Each spell with a playable land on the back counts as half a land. Cards with two land faces count as one.</p>
      <p>${plan.mdfcs.length} × 0.5 = ${plan.mdfcs.length / 2}</p>
      ${plan.mdfcs.length ? '<p>' + escapeHtml(plan.mdfcs.join(', ')) + '</p>' : ''}`,
    );

    update(
      'curve',
      options.curve,
      plan.curve,
      `<p>Average mana value ${plan.average.toFixed(2)} across spells in the main deck and command zone.</p>${plan.discounts ? `<p>${plan.discounts} with discount-self counted at half mana value.</p>` : ''}`,
    );
    update(
      'strategy',
      plan.strategyEnabled,
      plan.theme,
      `<p>${options.strategy === null ? 'Automatic' : 'Manual'} · ${plan.detected ? 'Commander match · ' + escapeHtml(plan.strategyLeaders.join(', ')) : 'No commander match'}</p>`,
    );
    const difference = plan.target - plan.current;
    body.querySelector('#landResults').innerHTML =
      `
      <div class="land-current">
        <strong>Current lands · ${plan.current}</strong>
        <span class="${landChangeClass(difference)}">${difference ? (difference > 0 ? 'Add ' : 'Remove ') + Math.abs(difference) : 'On target'}</span>
        <small>${plan.current - plan.nonbasic} basic · ${plan.nonbasic} nonbasic${plan.mdfcCredit ? ` · +${plan.mdfcCredit} from MDFCs = ${plan.current + plan.mdfcCredit} effective` : ''}</small>
      </div>${plan.balanceChanges.length ? `<p class="land-balance-warning">${ICONS.warn} Check the color balance · ${plan.balanceChanges.join(' · ')}</p>` : ''}` +
      landResults(plan);
    controls.querySelector('.land-default').innerHTML =
      `<span>${fmtLabelOf(plan.format)} default</span><strong>${plan.base} lands</strong>`;
    controls.querySelector('.land-final').innerHTML = landTotal(plan);
  };
  const save = () => {
    refreshCapDeckCount(deck);
    deck.updatedAt = Date.now();
    void persistDeck(deck, { reconcile: false });
  };
  controls.addEventListener('input', ({ target }) => {
    options[target.name] = target.type === 'checkbox' ? target.checked : target.valueAsNumber;
    deck.landSettings = { ...options };
    draw();
  });
  controls.addEventListener('change', save);
  auto.onclick = () => {
    options.strategy = null;
    delete options.offset;
    deck.landSettings = { ...options };
    draw();
    save();
  };
  draw();
  return draw;
}

function mountManualLandCalculator(body) {
  body.innerHTML = `<label class="land-format">Format<select id="landFormat" data-nsel="native">
    <option value="limited">Limited</option>
    ${SEARCH_FORMATS.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}
    </select></label>
    <p>Count each colored mana symbol in your spells. Skip generic costs. Use ◇ for colorless requirements.</p>
    <div class="land-inputs">${LAND_KEYS.map(
      (key) => `<label>${manaIconSvg(key, 22)}
      <input type="number" inputmode="numeric" min="0" max="999" placeholder="0" aria-label="${LAND_NAMES[key]} pips" data-pip="${key}"></label>`,
    ).join('')}</div>
    <div id="manualLandResults" aria-live="polite"></div>`;
  const update = () => {
    const target = landBaseline(body.querySelector('select').value);
    const pips = emptyLandCounts();
    for (const input of body.querySelectorAll('[data-pip]'))
      pips[input.dataset.pip] = Math.max(0, Math.min(999, Math.floor(input.valueAsNumber || 0)));
    body.querySelector('#manualLandResults').innerHTML =
      landResults({
        pips,
        suggested: landAllocation(pips, target),
      }) + landTotal({ target });
  };
  body.addEventListener('input', update);
  body.querySelector('select').addEventListener('change', update);
  update();
}

function openLandCalculator(deck = null) {
  if (!cardPanelEnabled()) {
    state.landDeckId = deck?.id || null;
    switchPage('lands');
    return;
  }
  if (reusableDialog('landCalculatorOverlay')) return;
  const root = mountDeckDialog(deck || { name: 'Basic lands by mana cost' }, {
    id: 'landCalculator',
    title: 'Land Calculator',
    closeId: 'landClose',
    closeLabel: 'Close Land Calculator',
  });
  const body = root.querySelector('.transfer-body');
  if (deck) {
    root._refreshLandTags = mountLandAdjustments(body, deck);
    if (!_bulkIdx) bulkIndexReady().catch(() => null);
  } else {
    mountManualLandCalculator(body);
  }
  root.querySelector('.transfer-close').focus({ preventScroll: true });
}

window.addEventListener('oracle-tags-ready', () => {
  if (state.screen === 'decklist') refreshCapDeckCount();
  if (state.screen === 'decks') refreshDeckTileWarnings();
  document.getElementById('landCalculatorOverlay')?._refreshLandTags?.();
  document.getElementById('landPage')?._refreshLandTags?.();
});
