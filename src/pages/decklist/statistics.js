// pages / decklist / statistics

/* ---- Cast-ability of the whole deck ----
   Same model as the single-card picker: by a card's own turn you have seen
   7 + MV cards; each colour's pips are met when enough of that colour's
   sources are among them (hypergeometric). A card's chance is the product
   over its colours. Pure: tested in Node. */
function castabilityReport(d) {
  const cards = (d && d.cards) || [];
  const N = cards.length;
  if (!N) return null;
  const COLS = ['W', 'U', 'B', 'R', 'G'];
  const pmOf = (c) => producedManaOf(c);
  const src = {};
  COLS.forEach((k) => {
    src[k] = 0;
  });
  cards.forEach((c) =>
    new Set(pmOf(c)).forEach((k) => {
      if (src[k] != null) src[k]++;
    }),
  );
  const lnF = (a) => {
    let t = 0;
    for (let i = 2; i <= a; i++) t += Math.log(i);
    return t;
  };
  const logC = (n, k) => (k < 0 || k > n ? -Infinity : lnF(n) - lnF(k) - lnF(n - k));
  const pAt = (S, k, draw) => {
    if (S < k) return 0;
    let miss = 0;
    for (let x = 0; x < k; x++) {
      const l = logC(S, x) + logC(N - S, draw - x) - logC(N, draw);
      if (isFinite(l)) miss += Math.exp(l);
    }
    return Math.max(0, Math.min(1, 1 - miss));
  };
  const spells = [],
    seen = new Set();
  cards.forEach((c) => {
    if (!c || seen.has(c.name)) return;
    const f = c.card_faces && c.card_faces.length ? c.card_faces[0] : c;
    if (/\bLand\b/.test(String(f.type_line || c.type_line || ''))) return;
    const cost = String(c.mana_cost || f.mana_cost || '');
    const needs = {};
    cost.replace(/\{([WUBRG])\}/g, (m, p) => {
      needs[p] = (needs[p] || 0) + 1;
      return m;
    });
    if (!Object.keys(needs).length) return;
    seen.add(c.name);
    const mv = Math.max(1, Math.round(c.cmc || 0) || 1);
    spells.push({ c, needs, mv, draw: Math.min(N, 7 + mv) });
  });
  if (!spells.length) return { avg: null, n: 0, hardest: [], tip: null, tapped: 0, src };
  const odds = (S) =>
    spells.map((sp) =>
      Object.keys(sp.needs).reduce((acc, k) => acc * pAt(S[k], sp.needs[k], sp.draw), 1),
    );
  const mean = (a) => a.reduce((t, v) => t + v, 0) / a.length;
  const base = odds(src);
  const avg = mean(base);
  const hardest = spells
    .map((sp, i) => ({ c: sp.c, needs: sp.needs, mv: sp.mv, p: base[i] }))
    .sort((a, b) => a.p - b.p || a.mv - b.mv || String(a.c.name).localeCompare(String(b.c.name)))
    .slice(0, 5);
  // Lands that always enter tapped (not the "unless…"/"you may pay" kind).
  const tapped = cards.filter((c) => {
    const f = c.card_faces && c.card_faces.length ? c.card_faces[0] : c;
    if (!/\bLand\b/.test(String(f.type_line || c.type_line || ''))) return false;
    const t = String(f.oracle_text || c.oracle_text || '');
    return (
      /enters (the battlefield )?tapped/i.test(t) &&
      !/unless|you may pay|if you control|if it's not your/i.test(t)
    );
  }).length;
  // The one change that helps most: two more sources of one colour.
  let best = null;
  COLS.forEach((k) => {
    if (!spells.some((sp) => sp.needs[k])) return;
    const S2 = Object.assign({}, src);
    S2[k] += 2;
    const gain = mean(odds(S2)) - avg;
    if (!best || gain > best.gain) best = { k, gain };
  });
  // Or one card that is a real problem on its own (RRR on turn 4 in a
  // three-colour deck): the colour that rescues it most.
  let worst = null;
  const h0 = hardest[0];
  if (h0 && h0.p < 0.5) {
    const sp = spells.find((x) => x.c === h0.c);
    Object.keys(sp.needs).forEach((k) => {
      const S2 = Object.assign({}, src);
      S2[k] += 2;
      const p2 = Object.keys(sp.needs).reduce(
        (acc, kk) => acc * pAt(S2[kk], sp.needs[kk], sp.draw),
        1,
      );
      if (!worst || p2 > worst.p2)
        worst = { name: h0.c.name, k, p: h0.p, p2, S: src[k], mv: sp.mv };
    });
  }
  let tip = null;
  if (best && best.gain >= 0.03) tip = { kind: 'color', k: best.k, gain: best.gain };
  else if (worst) tip = Object.assign({ kind: 'card' }, worst);
  else if (tapped >= 6) tip = { kind: 'tapped', n: tapped };
  else tip = { kind: 'ok' };
  return { avg, n: spells.length, hardest, tip, tapped, src };
}

function castabilitySummaryHtml(d) {
  const r = castabilityReport(d);
  if (!r || r.avg == null) return '';

  const pct = (v) => Math.round(v * 100) + '%';
  const col = (v) =>
    v >= 0.9
      ? 'var(--brass)'
      : v >= 0.75
        ? 'var(--ink-text)'
        : 'color-mix(in srgb, var(--danger) 55%, #fff)';
  const CN = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
  let tip = '';
  if (r.tip.kind === 'color')
    tip = `2 more ${CN[r.tip.k]} sources ${manaIconSvg(r.tip.k, 15)} make your coloured spells <b>${Math.round(r.tip.gain * 100)}%</b> more castable on curve, on average.`;
  else if (r.tip.kind === 'card') {
    const t = r.tip,
      more = t.p2 - t.p >= 0.05;
    tip = `<b>${escapeHtml(t.name)}</b> is castable on turn ${t.mv} only ${pct(t.p)} of the time (${t.S} ${CN[t.k]} sources ${manaIconSvg(t.k, 15)}). ${more ? `2 more sources raise that to <b>${pct(t.p2)}</b>.` : 'More sources barely help here: consider a card with fewer of those pips.'}`;
  } else if (r.tip.kind === 'tapped')
    tip = `${r.tip.n} lands always enter tapped — consider swapping 2 of them for lands that enter untapped.`;
  else tip = 'Your mana base fits this deck well.';
  const pips = (needs) =>
    Object.keys(needs)
      .map((k) => Array.from({ length: needs[k] }, () => manaIconSvg(k, 14)).join(''))
      .join('');
  return /* HTML */ `<div class="cast-sum">
    <div class="cast-score">
      <b style="color:${col(r.avg)};">${pct(r.avg)}</b
      ><span>${`castable on curve · average of ${r.n} coloured spells`}</span>
    </div>
    <div class="cast-tip"><span class="cast-tip-k">Tip</span><span>${tip}</span></div>
    <div class="chip-label" style="margin:10px 0 4px;">${'Hardest on curve'}</div>
    ${r.hardest.map((h, i) => `<button type="button" class="cast-row" data-casthard="${i}"><span class="cast-mv">${h.mv}</span><span class="cast-nm">${escapeHtml(h.c.name)}</span><span class="cast-pips">${pips(h.needs)}</span><span class="cast-p${h.p < 0.75 ? ' low' : ''}" style="color:${col(h.p)};">${pct(h.p)}</span></button>`).join('')}
  </div>`;
}

const statsMana = {
  W: ['White', '#f4e3b2'],
  U: ['Blue', '#54a9ed'],
  B: ['Black', '#8e79b1'],
  R: ['Red', '#ec7766'],
  G: ['Green', '#55bb91'],
  M: ['Multicolor', '#e7ad42'],
  C: ['Colorless', '#628998'],
  GEN: ['Generic', '#b6bec7'],
};
const statsTypes = {
  Creatures: ['Creature', '#53b897'],
  Instants: ['Instant', '#62acf1'],
  Sorceries: ['Sorcery', '#ec7a68'],
  Artifacts: ['Artifact', '#96a8c1'],
  Enchantments: ['Enchantment', '#b589ed'],
  Planeswalkers: ['Planeswalker', '#efb958'],
  Battles: ['Battle', '#db73a5'],
  Lands: ['Land', '#ae926d'],
  Other: ['Other', '#85918c'],
};

function statKey(label, color) {
  return `<i style="background:${color}" aria-hidden="true"></i>${label}`;
}

function statsCurveHtml(cards, deck) {
  const bins = Array.from({ length: 7 }, () => ({ Color: {}, Type: {}, count: 0 }));
  let sum = 0,
    count = 0;
  for (const card of cards) {
    if (!countsForCurve(card)) continue;
    const mv = Number(card.cmc) || 0;
    const bin = bins[Math.min(6, Math.max(0, Math.round(mv)))];
    const colors =
      frontFace(card).colors ||
      card.colors ||
      manaCostGroups(card).filter((k) => _PM_ALL.includes(k));
    const key = colors.length > 1 ? 'M' : colors[0] || 'C';
    const type = categoryOf(card, deck);
    bin.Color[key] = (bin.Color[key] || 0) + 1;
    bin.Type[type] = (bin.Type[type] || 0) + 1;
    bin.count++;
    count++;
    sum += mv;
  }
  const max = Math.max(1, ...bins.map((bin) => bin.count));
  const modes = { Color: statsMana, Type: statsTypes };
  const views = Object.entries(modes).map(([mode, palette]) => {
    const keys = Object.keys(palette).filter((key) => bins.some((bin) => bin[mode][key]));
    const columns = bins.map((bin, i) => {
      const label = i === 6 ? '6+' : i;
      const used = keys.filter((key) => bin[mode][key]);
      const description = used.map((key) => `${palette[key][0]} ${bin[mode][key]}`).join(', ');
      const stack = used
        .map((key) => `<i style="flex:${bin[mode][key]};background:${palette[key][1]}"></i>`)
        .join('');
      return `<button type="button" class="curve-col" data-cmc="${i}" title="${description}"
        aria-label="Filter by mana value ${label}, ${bin.count} cards. ${description}" ${bin.count ? '' : 'disabled'}>
        <b>${bin.count || ''}</b><span class="curve-bar" style="height:${(bin.count / max) * 74}%">${stack}</span>
        <span class="curve-lbl">${label}</span></button>`;
    });
    return `<div data-curve-view="${mode}" ${mode === 'Color' ? '' : 'hidden'}>
      <div class="curve-panel">${columns.join('')}</div>
      <div class="stats-key">${keys.map((key) => `<span>${statKey(...palette[key])}</span>`).join('')}</div>
    </div>`;
  });
  return `<section class="panel-card stats-wide" aria-label="Mana curve">
    <div class="stats-head"><div><div class="panel-h">Mana curve</div>
      <small>Average mana value ${count ? (sum / count).toFixed(2) : '—'}</small></div>
      <div class="stats-toggle" role="group" aria-label="Group mana curve by">
        ${Object.keys(modes)
          .map(
            (mode) =>
              `<button type="button" data-curve-mode="${mode}" aria-pressed="${mode === 'Color'}">${mode}</button>`,
          )
          .join('')}
      </div>
    </div>${views.join('')}</section>`;
}

function statsPieHtml(title, counts, mode) {
  const isType = mode === 'type';
  const palette = isType ? statsTypes : statsMana;
  const keys = Object.keys(palette).filter((key) => counts[key]);
  const total = keys.reduce((n, key) => n + counts[key], 0);
  let offset = 0;
  const stops = keys.map((key) => {
    const start = offset;
    offset += (counts[key] / total) * 100;
    return `${palette[key][1]} ${start}% ${offset}%`;
  });
  const rows = keys.map((key) => {
    const [label, color] = palette[key];
    const attrs = isType
      ? `data-deck-type="${key}" data-deck-filter-type="${label}"`
      : `data-${mode}="${mode === 'mprod' && key === 'C' ? 'GEN' : key}"`;
    return `<button type="button" ${attrs}>${statKey(isType ? key : label, color)}
      <strong>${counts[key]}</strong><small>${Math.round((counts[key] / total) * 100)}%</small></button>`;
  });
  return `<section class="panel-card ${isType ? 'deck-card-types' : 'stats-mana'}" aria-label="${title}">
    <div class="panel-h">${title}</div>
    ${
      total
        ? `<div class="stats-pie">
      <div class="stats-disc" aria-hidden="true" style="background:conic-gradient(${stops.join(',')})"></div>
      <div class="stats-legend">${rows.join('')}</div></div>`
        : '<div class="empty-note">No data yet</div>'
    }
    </section>`;
}

function statsSubtypeHtml(byType, type) {
  const top = [...byType[type]].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, 5);
  return (
    top
      .map(
        ([name, count]) => `<div class="stats-subtype">
    <span>${escapeHtml(name)}</span><strong>${count}</strong>
    <div><i style="background:${statsTypes[type][1]};width:${(100 * count) / top[0][1]}%"></i></div>
    </div>`,
      )
      .join('') || '<div class="empty-note">No subtypes for this type</div>'
  );
}

function statsTypesHtml(cards, prefix) {
  const counts = {};
  const subtypes = {};
  for (const [key, [type]] of Object.entries(statsTypes)) {
    if (key === 'Other') continue;
    const map = new Map();
    subtypes[key] = map;
    for (const card of cards) {
      const [types, sub = ''] = (frontFace(card).type_line || '').split('//')[0].split('—');
      if (!types.split(/\s+/).includes(type)) continue;
      counts[key] = (counts[key] || 0) + 1;
      for (const name of sub.match(/Time Lord|\S+/g) || []) {
        map.set(name, (map.get(name) || 0) + 1);
      }
    }
  }
  const options = Object.keys(subtypes).map(
    (key) => `<option value="${key}">${statsTypes[key][0]}</option>`,
  );
  return (
    statsPieHtml('Card types', counts, 'type') +
    `<section class="panel-card stats-subtypes" aria-label="Subtypes">
      <div class="stats-head"><div class="panel-h">Top subtypes</div>
      <select aria-label="Subtype card type" id="${prefix}statsSubtypeType">${options.join('')}</select></div>
      ${Object.keys(subtypes)
        .map(
          (key) =>
            `<div data-subtypes="${key}" ${key === 'Creatures' ? '' : 'hidden'}>${statsSubtypeHtml(subtypes, key)}</div>`,
        )
        .join('')}
    </section>`
  );
}

// Compact and imported cards can lack Scryfall's related parts. Share in-flight
// lookups across desktop redraws and allow a later retry after a network error.
const statsParts = new Map();
async function loadStatsTokens(cards, root) {
  const sources = [...new Map(cards.map((c) => [c.name, c])).values()];
  const missing = sources.filter(
    (c) =>
      !c.all_parts &&
      !statsParts.has(c.name) &&
      [c, ...(c.card_faces || [])].some((f) =>
        /\b(tokens?|investigate|amass|incubate|fabricate|mobilize|myriad|living weapon|for mirrodin|offspring|embalm|eternalize|populate|venture|tempted|monarch|initiative)\b/i.test(
          f.oracle_text || '',
        ),
      ),
  );
  for (const batch of chunkArr(missing, 70)) {
    const pending = sfPost(
      SF_BASE + '/cards/collection',
      {
        identifiers: batch.map((c) => ({ name: sharedLookupName(c.name) })),
      },
      7000,
    )
      .then(async (response) => {
        if (!response.ok) throw new Error('Unavailable token data');
        const { data } = await response.json();
        for (const c of batch) {
          const match = data.find((item) =>
            sharedCardNames(item).includes(norm(sharedLookupName(c.name))),
          );
          statsParts.set(c.name, match?.all_parts || []);
        }
      })
      .catch(() => batch.forEach((c) => statsParts.delete(c.name)));
    batch.forEach((c) => statsParts.set(c.name, pending));
  }
  await Promise.all(sources.map((c) => statsParts.get(c.name)));
  if (!root.isConnected) return;
  const tokens = new Map();
  for (const source of sources) {
    // Replacement effects that only multiply existing tokens have no token of their own.
    const text = [source, ...(source.card_faces || [])].map((f) => f.oracle_text || '').join('\n');
    const rules = text
      .split(/[.\n]/)
      .filter((line) => !/\bwould (?:be )?creat/i.test(line))
      .join('.');
    const replacementOnly = /\bwould (?:be )?creat/i.test(text) && !/\bcreates?\b/i.test(rules);
    const parts = source.all_parts || statsParts.get(source.name) || [];
    let related = parts.filter((p) => p.component === 'token');
    if (!related.length) {
      related = ptTokensOf({ oracle_text: rules }).map((raw) => ({
        name: raw
          .replace(
            /^(?:tapped |legendary |\d+\/\d+ |white |blue |black |red |green |colorless |and )+/i,
            '',
          )
          .trim(),
      }));
    }
    for (const token of related) {
      const key = (token.name || '').trim().toLowerCase();
      // A replacement may add a named token of its own (e.g. Chatterfang).
      if (replacementOnly && !text.toLowerCase().includes(key)) continue;
      if (
        !key ||
        /^(?:(?:of )?(?:those|these|that|such|copies|copy|more|twice|many|other|additional|artifact|creature|enchantment|tokens?)\s*)+$/i.test(
          key,
        )
      )
        continue;
      if (!tokens.has(key)) tokens.set(key, { token, names: new Set() });
      const entry = tokens.get(key);
      if (!entry.token.image_uris && (token.image_uris || (!entry.token.id && token.id)))
        entry.token = token;
      entry.names.add(source.name);
    }
  }
  if (!tokens.size) {
    root.innerHTML = '<div class="empty-note">No tokens found</div>';
    return;
  }
  const rows = [...tokens.values()]
    .sort((a, b) => a.token.name.localeCompare(b.token.name))
    .map(({ token, names }) => {
      const { id } = token;
      const card = { ...token };
      if (!card.image_uris && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) {
        const path = `front/${id[0]}/${id[1]}/${id}.jpg`;
        card.image_uris = {
          normal: 'https://cards.scryfall.io/normal/' + path,
          small: 'https://cards.scryfall.io/small/' + path,
        };
      }
      const { thumbnail } = histImageHtml({ card });
      const creators = [...names].sort();
      const by =
        creators.length > 2
          ? `<details><summary>${escapeHtml(creators[0])} +${creators.length - 1} more</summary>${escapeHtml(creators.slice(1).join(', '))}</details>`
          : escapeHtml(creators.join(', '));
      return `<tr class="hist-row"><td>${thumbnail}</td>
      <td><span class="ht-n">${escapeHtml(card.name)}</span><span class="ht-s">${escapeHtml(card.type_line || '')}</span></td>
      <td>${by}</td></tr>`;
    });
  root.innerHTML = `<table><thead><tr><th colspan="2">Token</th><th>Created by</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
  wireHistImages(root);
}

function statsTabHtml(d, shared = false) {
  const all = deckLeaders(d).concat(d.cards);
  const recent = shared ? [] : ensureChangelog(d);
  const prefix = shared ? 'shared-' : '';
  const production = {};
  for (const c of all) {
    for (const k of new Set(producedManaOf(c))) production[k] = (production[k] || 0) + 1;
  }
  return `<div class="deck-stats-layout">
      ${statsCurveHtml(d.cards, d)}
      ${statsPieHtml('Mana costs', manaSymbolCounts(d.cards).counts, 'msym')}
      ${statsPieHtml('Mana production', production, 'mprod')}
      ${statsTypesHtml(all, prefix)}
      ${
        shared
          ? ''
          : `<section class="panel-card stats-table stats-history" aria-label="Deck history">
        <div class="panel-h">Deck history</div>
        <div class="stats-scroll">${
          recent.length
            ? `<table aria-label="Deck history"><tbody>${recent.map(histRowHtml).join('')}</tbody></table>`
            : '<div class="empty-note">No changes logged yet</div>'
        }</div>
      </section>`
      }
      <section class="panel-card stats-table ${shared ? 'stats-wide' : ''}" aria-label="Tokens">
        <div class="panel-h">Tokens</div><div class="stats-scroll stats-tokens" id="${prefix}statsTokens"><div class="empty-note">Finding tokens…</div></div>
      </section>
      ${
        d.cards.length
          ? `<div class="panel-card stats-wide"><div class="panel-h">Cast-ability</div>
      ${castabilitySummaryHtml(d)}
      <div id="${prefix}castResult" class="hint" style="margin:0 0 8px;">Pick a card from this deck to see its odds.</div>
      <div class="otag-wrap"><input id="${prefix}castPick" class="col-filter-input" placeholder="Card in this deck…" autocomplete="off"><div id="${prefix}castPop" class="otag-pop" hidden></div></div>
    </div>`
          : ''
      }
    </div>`;
}

function refreshDesktopDeckStats(d) {
  const section = document.getElementById('desktopDeckStats');
  if (!section) return;
  section.innerHTML = '<h2>Stats</h2>' + statsTabHtml(d);
  wireStatsTab(d, section.querySelector('.deck-stats-layout'));
}

function applyDeckStatsFilter(d, filter) {
  state.dlSearchQ = '';
  state.dlSearchOpen = true;
  state.dlFilter = { ci: [], ...filter };
  state.dlFilterOn = true;
  state._dlSel = null;
  if (state.builderTab === 'list') refreshDecklistBox(d);
  else {
    showDeckList(d);
    updateDeckMeter(d);
  }
  document.querySelector('.deck-list-tools')?.scrollIntoView({ block: 'start' });
}

function wireStatsTab(
  d,
  root = document.querySelector('#builderBody .deck-stats-layout'),
  sharedFilter = null,
) {
  const filter = sharedFilter || ((f) => applyDeckStatsFilter(d, f));
  const prefix = sharedFilter ? 'shared-' : '';
  if (!root) return;
  loadStatsTokens(deckLeaders(d).concat(d.cards), root.querySelector('#' + prefix + 'statsTokens'));
  root.querySelectorAll('[data-curve-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      root
        .querySelectorAll('[data-curve-mode]')
        .forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      root.querySelectorAll('[data-curve-view]').forEach((view) => {
        view.hidden = view.dataset.curveView !== button.dataset.curveMode;
      });
    });
  });
  root.querySelector('#' + prefix + 'statsSubtypeType').addEventListener('change', (event) => {
    root.querySelectorAll('[data-subtypes]').forEach((view) => {
      view.hidden = view.dataset.subtypes !== event.target.value;
    });
  });
  root.querySelectorAll('.deck-card-types [data-deck-filter-type]').forEach((button) => {
    button.addEventListener('click', () => filter({ type: button.dataset.deckFilterType }));
  });
  // Castability picker: choose any deck card, see its colour odds by its
  // own turn — hypergeometric P(pips-needed sources among cards seen).
  {
    const inp = root.querySelector('#' + prefix + 'castPick');
    const pop = root.querySelector('#' + prefix + 'castPop');
    const res = root.querySelector('#' + prefix + 'castResult');
    if (inp && pop && res) {
      const N = d.cards.length;
      const srcOf = (k) => {
        let n = 0;
        d.cards.forEach((c) => {
          const pm = producedManaOf(c);
          if (pm.includes(k)) n++;
        });
        return n;
      };
      const lnF = (a2) => {
        let t = 0;
        for (let i = 2; i <= a2; i++) t += Math.log(i);
        return t;
      };
      const logC = (n, k) => (k < 0 || k > n ? -Infinity : lnF(n) - lnF(k) - lnF(n - k));
      const pAtLeast = (S, k, draw) => {
        if (S < k) return 0;
        let miss = 0;
        for (let x = 0; x < k; x++) {
          const l = logC(S, x) + logC(N - S, draw - x) - logC(N, draw);
          if (isFinite(l)) miss += Math.exp(l);
        }
        return Math.max(0, Math.min(1, 1 - miss));
      };
      const show = (c) => {
        const cost = String(
          c.mana_cost || (c.card_faces && c.card_faces[0] && c.card_faces[0].mana_cost) || '',
        );
        const needs = {};
        cost.replace(/\{([WUBRG])\}/g, (m, p) => {
          needs[p] = (needs[p] || 0) + 1;
          return m;
        });
        const mv = Math.max(1, Math.round(c.cmc || 0) || 1);
        const draw = Math.min(N, 7 + mv);
        const ks = Object.keys(needs);
        res.innerHTML =
          `<div style="font-size:14px;margin-bottom:6px;"><b>${escapeHtml(c.name)}</b> · by its turn (${mv}) you've seen ~${draw} cards</div>` +
          (ks.length
            ? ks
                .map((k) => {
                  const S = srcOf(k),
                    p = Math.round(pAtLeast(S, needs[k], draw) * 100);
                  return `<div style="display:flex;align-items:center;gap:8px;padding:3px 0;">${manaIconSvg(k, 18)}<span style="flex:1;font-size:13.5px;">${needs[k]} needed · ${S} source${S === 1 ? '' : 's'} in the deck</span><span style="font-family:'JetBrains Mono',monospace;color:${p >= 75 ? 'var(--ink-text)' : 'var(--danger)'};">${p}%</span></div>`;
                })
                .join('')
            : `<div class="hint">No coloured pips — castable on generic mana alone.</div>`);
      };
      const fill = () => {
        const q = inp.value.trim().toLowerCase();
        const hits = d.cards
          .map((c, i) => ({ c, i }))
          .filter((h) => !q || String(h.c.name).toLowerCase().includes(q))
          .sort((x, y) => String(x.c.name).localeCompare(String(y.c.name)))
          .slice(0, 200);
        pop.innerHTML = hits
          .map(
            (h) => `<button type="button" data-castpick="${h.i}">${escapeHtml(h.c.name)}</button>`,
          )
          .join('');
        pop.hidden = !hits.length;
        pop.querySelectorAll('[data-castpick]').forEach((o) =>
          o.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            const c = d.cards[parseInt(o.dataset.castpick, 10)];
            inp.value = c.name;
            pop.hidden = true;
            show(c);
          }),
        );
      };
      inp.addEventListener('focus', fill);
      inp.addEventListener('input', fill);
      inp.addEventListener('blur', () =>
        setTimeout(() => {
          pop.hidden = true;
        }, 250),
      );
    }
  }
  {
    const rep0 = root.querySelector('.cast-sum') ? castabilityReport(d) : null;
    if (rep0)
      root.querySelectorAll('[data-casthard]').forEach((b) =>
        b.addEventListener('click', () => {
          const pool = rep0.hardest.map((h) => h.c);
          const i = +b.dataset.casthard;
          openCardInfo(pool[i], { pool, poolIdx: i, readOnly: !!sharedFilter });
        }),
      );
  }
  wireHistImages(root);
  root.querySelectorAll('[data-undo]').forEach((b) =>
    b.addEventListener('click', () => {
      const offset = b.closest('.stats-scroll').scrollTop;
      applyHistAction(d, b.dataset.undo);
      renderBuilderBody(d);
      const history = document.querySelector('#builderBody .stats-history .stats-scroll');
      if (history) history.scrollTop = offset;
    }),
  );
  root.querySelectorAll('.curve-col[data-cmc]').forEach((bar) => {
    bar.addEventListener('click', () => {
      const value = Number(bar.dataset.cmc);
      filter({
        mvOp: value === 6 ? '>=' : '=',
        mvVal: String(value),
        curveOnly: true,
      });
    });
  });
  root.querySelectorAll('[data-msym]').forEach((symbol) => {
    symbol.addEventListener('click', () =>
      filter({ colorMode: 'symbols', ci: [symbol.dataset.msym] }),
    );
  });
  root.querySelectorAll('[data-mprod]').forEach((bar) => {
    bar.addEventListener('click', () =>
      filter({
        colorMode: 'production',
        ci: [bar.dataset.mprod === 'GEN' ? 'C' : bar.dataset.mprod],
      }),
    );
  });
}

function logStatsFor(d) {
  const log = d.playLog || [];
  if (!log.length) return null;
  const games = log.length;
  const wins = log.filter((g) => g.res === 'W').length;
  const num = (arr) => arr.filter((v) => typeof v === 'number' && !isNaN(v));
  const avg = (arr) => {
    const a = num(arr);
    return a.length ? a.reduce((t, v) => t + v, 0) / a.length : null;
  };
  const avgTurns = avg(log.map((g) => g.turns));
  const avgDead = avg(log.map((g) => g.dead));
  const trouble = log.filter((g) => g.mana === 'screw' || g.mana === 'flood').length;
  const tally = (key) => {
    const m = {};
    log.forEach((g) => {
      const v = (g[key] || '').trim();
      if (v) m[v] = (m[v] || 0) + 1;
    });
    return Object.entries(m)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  };
  return {
    games,
    wins,
    losses: games - wins,
    winrate: Math.round((wins / games) * 100),
    avgTurns: avgTurns === null ? null : Math.round(avgTurns * 10) / 10,
    avgDead: avgDead === null ? null : Math.round(avgDead * 10) / 10,
    troublePct: Math.round((trouble / games) * 100),
    topMvp: tally('mvp'),
    topWeak: tally('weak'),
  };
}

const LOG_ENDINGS = [
  'Combat',
  'Commander damage',
  'Combo',
  'Poison',
  'Mill',
  'Attrition',
  'Concession',
  'Other',
];

function openLogGameOverlay(d) {
  const trigger = document.activeElement;
  document.getElementById('logGameOverlay')?.remove();
  // Unique deck cards (leaders first), each carrying its thumbnail for the pickers.
  const seen = new Set();
  const cardOpts = [{ v: '', l: '—' }];
  deckLeaders(d)
    .concat(d.cards)
    .forEach((c) => {
      if (seen.has(c.name)) return;
      seen.add(c.name);
      const img = cardImage(c) || '';
      cardOpts.push({
        v: c.name,
        bl: escapeHtml(c.name),
        l: `<span class="glog-cimg">${img ? `<img src="${img}" loading="lazy" alt="">` : `<span class="glog-cname">${escapeHtml(c.name)}</span>`}<span class="cs-vh">${escapeHtml(c.name)}</span></span>`,
      });
    });
  cardOpts.splice(
    1,
    cardOpts.length - 1,
    ...cardOpts.slice(1).sort((a, b) => a.v.localeCompare(b.v)),
  );
  // The 60s are one-on-one: no pod size, no commander damage -- but the
  // opposing deck and who started are worth keeping.
  const isC = deckIsConstructed(d);
  const byOpts = LOG_ENDINGS.filter((x) => !(isC && x === 'Commander damage')).map((x) => ({
    v: x,
    l: x,
  }));
  // The sheet renders from LOCAL state (the page-level cselect machinery
  // can't reach an overlay outside #root), using the exact same markup and
  // classes so it looks identical to every other dropdown in the app.
  const local = {
    res: 'W',
    by: 'Combat',
    pod: isC ? '2' : '4',
    mull: '0',
    mana: 'ok',
    turns: '',
    dead: '',
    mvp: '',
    weak: '',
    note: '',
    byTxt: '',
    open: null,
    opp: '',
    play: 'play',
  };
  const el = document.createElement('div');
  el.id = 'logGameOverlay';
  el.classList.add('dialog-fade');
  document.body.appendChild(el);
  pushOverlay('gamelog', () => {
    state._localCsClose = null;
    fadeDialog(el);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  });
  const csLocal = (id, options, value, ph, cls) => {
    const keep = state.openCSelect;
    state.openCSelect = local.open;
    // Keep this form's dropdown state local to the dialog.
    const html = cselectHtml(id, options, value, ph, {
      cls: cls || '',
      search: options.length > 12,
    });
    state.openCSelect = keep;
    return html;
  };
  const segHtml = (id, field, pairs) =>
    `<div class="seg" data-lseg="${id}">${pairs.map(([v, l]) => `<button data-v="${v}" data-f="${field}" class="${local[field] === v ? 'active' : ''}" type="button" aria-pressed="${local[field] === v}">${l}</button>`).join('')}</div>`;
  const renderSheet = (focusSelector) => {
    const scroll = el.querySelector('.glog-form')?.scrollTop || 0;
    el.innerHTML = /* HTML */ `<section
      class="glog-sheet transfer-dialog game-log-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Log a game"
    >
      ${transferHeaderHtml('Log a game', d.name || 'Record your result and what decided the game.', 'lgClose', '', 'Close game log')}
      <div class="glog-form transfer-body">
        <div class="glog-frow">
          <span class="glog-lbl">Result</span>${segHtml('res', 'res', [
            ['W', 'Won'],
            ['L', 'Lost'],
          ])}
        </div>
        ${
          isC
            ? `<div class="opp-chips" id="lgOppChips">${oppChipsHtml(oppSuggestions(d, local.opp, 6))}</div>
        <div class="glog-frow"><label class="glog-lbl" for="lgOpp">${trS('Opponent')}</label><input id="lgOpp" type="text" enterkeyhint="done" autocomplete="off" class="glog-num" maxlength="60" placeholder="${escapeHtml(trS('Their deck'))}" value="${escapeHtml(local.opp)}"></div>
        <div class="glog-frow"><span class="glog-lbl">${trS('Start')}</span>${segHtml(
          'play',
          'play',
          [
            ['play', 'On the play'],
            ['draw', 'On the draw'],
          ],
        )}</div>`
            : ''
        }
        <div class="glog-frow">
          <span class="glog-lbl">Ended by</span>
          <div class="glog-csbox">${csLocal('lgBy', byOpts, local.by, 'Ended by…')}</div>
        </div>
        ${local.by === 'Other' ? `<div class="glog-frow"><label class="glog-lbl" for="lgByTxt">Details</label><input id="lgByTxt" type="text" enterkeyhint="done" class="glog-num" maxlength="60" placeholder="${escapeHtml(trS('How did it end?'))}" value="${escapeHtml(local.byTxt)}"></div>` : ''}
        ${
          isC
            ? ''
            : `<div class="glog-frow"><span class="glog-lbl">Pod size</span>${segHtml(
                'pod',
                'pod',
                [
                  ['2', '2'],
                  ['3', '3'],
                  ['4', '4'],
                  ['5', '5'],
                ],
              )}</div>`
        }
        <div class="glog-frow">
          <label class="glog-lbl" for="lgTurns">Turns</label
          ><input
            id="lgTurns"
            type="number"
            min="1"
            max="99"
            inputmode="numeric"
            class="glog-num"
            value="${escapeHtml(local.turns)}"
          />
        </div>
        <div class="glog-frow">
          <span class="glog-lbl">Mulligans</span>${segHtml('mull', 'mull', [
            ['0', '0'],
            ['1', '1'],
            ['2', '2'],
            ['3', '3+'],
          ])}
        </div>
        <div class="glog-frow">
          <span class="glog-lbl">Mana</span>${segHtml('mana', 'mana', [
            ['ok', 'Smooth'],
            ['screw', 'Screwed'],
            ['flood', 'Flooded'],
          ])}
        </div>
        <div class="glog-frow">
          <label class="glog-lbl" for="lgDead">Dead turns</label
          ><input
            id="lgDead"
            type="number"
            min="0"
            max="99"
            inputmode="numeric"
            class="glog-num"
            placeholder="0"
            value="${escapeHtml(local.dead)}"
          />
        </div>
        <div class="glog-frow">
          <span class="glog-lbl">MVP card</span>
          <div class="glog-csbox">${csLocal('lgMvp', cardOpts, local.mvp, '—', 'cs-cardgrid')}</div>
        </div>
        <div class="glog-frow">
          <span class="glog-lbl">Weakest card</span>
          <div class="glog-csbox">
            ${csLocal('lgWeak', cardOpts, local.weak, '—', 'cs-cardgrid')}
          </div>
        </div>
        <label class="transfer-label" for="lgNote">Notes</label>
        <textarea id="lgNote" class="bulk-textarea" placeholder="Notes — what decided this game?">
${escapeHtml(local.note)}</textarea>
      </div>
      <footer class="game-log-actions">
        <button type="button" class="primary-btn" id="lgSave">Save game</button>
      </footer>
    </section>`;
    wireSheet();
    enhanceSearchFields(el);
    el.querySelector('.glog-form').scrollTop = scroll;
    if (focusSelector && !el.querySelector('.cselect-search input'))
      el.querySelector(focusSelector)?.focus({ preventScroll: true });
    if (local.open) {
      el.querySelector('.cselect-panel')?.scrollIntoView({ block: 'nearest' });
    }
  };
  const syncInputs = () => {
    local.turns = el.querySelector('#lgTurns')?.value ?? local.turns;
    local.dead = el.querySelector('#lgDead')?.value ?? local.dead;
    local.note = el.querySelector('#lgNote')?.value ?? local.note;
    local.byTxt = el.querySelector('#lgByTxt')?.value ?? local.byTxt;
    local.opp = el.querySelector('#lgOpp')?.value ?? local.opp;
  };
  const fieldOf = (id) => (id === 'lgBy' ? 'by' : id === 'lgMvp' ? 'mvp' : 'weak');
  function closePicker() {
    const id = local.open;
    syncInputs();
    local.open = null;
    state._localCsClose = null;
    renderSheet(`[data-cs="${id}"]`);
  }
  function wireSheet() {
    el.querySelector('#lgClose').addEventListener('click', closeTopOverlay);
    wireAppDialogKeys(el.querySelector('[role="dialog"]'), () => {
      if (local.open) {
        closePicker();
      } else closeTopOverlay();
    });
    const oppIn = el.querySelector('#lgOpp');
    if (oppIn) {
      const paintOpp = () => {
        const c = el.querySelector('#lgOppChips');
        if (c) c.innerHTML = oppChipsHtml(oppSuggestions(d, local.opp, 6));
      };
      oppIn.addEventListener('input', () => {
        local.opp = oppIn.value;
        paintOpp();
      });
      el.querySelector('#lgOppChips')?.addEventListener('click', (e) => {
        const c = e.target.closest('[data-opp]');
        if (!c) return;
        local.opp = c.dataset.opp;
        oppIn.value = local.opp;
        paintOpp();
      });
      if (!metaFormat(deckFormat(d)))
        loadMetaData()
          .then(paintOpp)
          .catch(() => {});
    }
    el.querySelectorAll('[data-lseg] button').forEach((b) =>
      b.addEventListener('click', () => {
        syncInputs();
        local[b.dataset.f] = b.dataset.v;
        renderSheet(`[data-f="${b.dataset.f}"][data-v="${b.dataset.v}"]`);
      }),
    );
    el.querySelectorAll('[data-cs]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        syncInputs();
        local.open = local.open === b.dataset.cs ? null : b.dataset.cs;
        // The gatekeeper's first rung: while this picker is open, a hardware
        // back press closes IT, not the whole sheet.
        state._localCsClose = local.open ? closePicker : null;
        renderSheet(`[data-cs="${b.dataset.cs}"]`);
      }),
    );
    el.querySelectorAll('[data-csopt]').forEach((opt) =>
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        syncInputs();
        local[fieldOf(opt.dataset.csopt)] = opt.dataset.val;
        local.open = null;
        state._localCsClose = null;
        renderSheet(`[data-cs="${opt.dataset.csopt}"]`);
      }),
    );
    const si = el.querySelector('.cselect-search input');
    if (si) {
      si.focus();
      si.addEventListener('input', () => {
        const q = si.value.trim().toLowerCase();
        let any = false;
        el.querySelectorAll('[data-csopt]').forEach((o) => {
          const hit = !q || o.textContent.toLowerCase().includes(q);
          o.style.display = hit ? '' : 'none';
          if (hit) any = true;
        });
        const nr = el.querySelector('.cs-noresults');
        if (nr) nr.style.display = any ? 'none' : '';
      });
    }
    el.querySelector('#lgSave').addEventListener('click', () => {
      syncInputs();
      const numOf = (v) => {
        const n = parseInt(v, 10);
        return isNaN(n) ? undefined : n;
      };
      const entry = {
        t: Date.now(),
        res: local.res === 'L' ? 'L' : 'W',
        by: local.by === 'Other' && local.byTxt.trim() ? local.byTxt.trim() : local.by,
        pod: parseInt(local.pod, 10) || 4,
        turns: numOf(local.turns),
        mull: parseInt(local.mull, 10) || 0,
        mana: local.mana || 'ok',
        dead: numOf(local.dead),
        mvp: local.mvp || '',
        weak: local.weak || '',
        note: local.note.trim(),
      };
      if (isC) {
        entry.pod = 2;
        entry.play = local.play === 'draw' ? 'draw' : 'play';
        if (local.opp.trim()) entry.opp = local.opp.trim();
      }
      if (!d.playLog) d.playLog = [];
      d.playLog.push(entry);
      scheduleSave(d);
      local.open = null;
      state._localCsClose = null;
      closeOverlayThen(() => {
        if (state.screen !== 'decklist' || state.activeDeckId !== d.id) return;
        if (!refreshDeckLog(d)) renderBuilderBody(d);
        document.getElementById('logGameBtn')?.focus({ preventScroll: true });
      });
      toast(entry.res === 'W' ? 'Victory logged. ⚔' : 'Logged — every loss is data.');
    });
  }
  renderSheet();
  el.querySelector('#lgClose').focus({ preventScroll: true });
}

/* Import/export uses a centered popup. Filters use the page editor. */
function dlBoxClass() {
  const p = state.dlPanel;
  if (!p) return '';
  return p === 'import' || p === 'import-cards' || p === 'export'
    ? 'dl-popup deckpick-scrim'
    : 'dl-cover';
}

function toggleDlPanel(d, panelKey) {
  if (panelKey === 'dsearch' && switchCardToFilters(() => toggleDlPanel(d, panelKey))) return;
  if (panelKey === 'dsearch' && cardPanelEnabled() && !state.overlayStack.every(isLeftPanelEntry)) {
    closeOverlayThen(() => toggleDlPanel(d, panelKey));
    return;
  }
  // Open the Decklist tab to mount the panel before showing a tool.
  if (state.builderTab !== 'list') {
    state.builderTab = 'list';
    state.dlPanel = null;
    try {
      renderBuilderBody(d);
      syncTabsUI();
    } catch (err) {}
  }
  const wasOpen = state.dlPanel;
  state.dlPanel = state.dlPanel === panelKey ? null : panelKey;
  // Give the open panel its own history entry so the hardware back button
  // closes the panel rather than leaving the deck page.
  if (state.dlPanel && !wasOpen) {
    try {
      history.pushState({ dlPanel: state.dlPanel, screen: state.screen }, '', '#' + state.screen);
    } catch (e) {}
  }
  const pBox = document.getElementById('dlPanelBox');
  // Opening a panel in place must apply the same modal layout as a full render.
  pBox.className = dlBoxClass();
  if (
    state.dlPanel !== 'dsearch' &&
    (state.dlFilterOn ||
      (state.dlFilter && (state.dlFilter.ci || []).length) ||
      (state.dlFilter &&
        (state.dlFilter.name ||
          state.dlFilter.text ||
          state.dlFilter.type ||
          state.dlFilter.tag ||
          state.dlFilter.curveOnly ||
          state.dlFilter.mvVal)))
  ) {
    state.dlFilter = { ci: [] };
    const hadHits = state.dlFilterOn;
    state.dlFilterOn = false;
    if (hadHits) refreshDecklistBox(d);
  }
  pBox.innerHTML = dlPanelHtml(d);
  document
    .querySelectorAll('[data-panel]')
    .forEach((x) => x.classList.toggle('active', x.dataset.panel === state.dlPanel));
  wireDlPanel(d);
  if (cardPanelEnabled()) syncCardPanelLayout();
  // Full-screen tools and transfer dialogs own their scrolling content.
  pBox.querySelector('.deck-editor-body, .transfer-body')?.scrollTo(0, 0);
}

function wireBuilderBody(d) {
  syncDeckInspirationHeader(d);
  const back = document.getElementById('desktopBackToDeck');
  if (back) {
    back.hidden = state.builderTab !== 'inspiration';
    back.onclick = () => selectDeckTab(d, 'list');
  }
  const add = document.getElementById('dockAddCards');
  if (add) add.hidden = state.builderTab === 'inspiration';
  syncDeckEditorModal();
  if (state.builderTab === 'list') {
    ensureDeckPriced(d);
    wireDeckListTools(d);
    wireDlPanel(d);
    wireDecklistInteractions(d);
    refreshDesktopDeckStats(d);
  } else if (state.builderTab === 'stats') {
    wireStatsTab(d);
  } else if (state.builderTab === 'inspiration') {
    wireDeckInspiration(d);
  }
}

function wireDlPanel(d) {
  syncDeckEditorModal();
  const editor = document.querySelector('.deck-editor-screen');
  if (editor) {
    wireAppDialogKeys(editor, () => history.back());
    editor.querySelector('.dl-panel-x')?.focus({ preventScroll: true });
  }
  document.querySelector('.dl-panel-x')?.addEventListener('click', () => {
    // The deck filter has its own history entry outside the overlay stack.
    if (
      cardPanelEnabled() &&
      state.dlPanel === 'dsearch' &&
      state.overlayStack.some(isLeftPanelEntry)
    ) {
      closeDeckListPanel();
      return;
    }
    try {
      history.back();
    } catch (e) {
      state.dlPanel = null;
      render();
    }
  });
  if (state.dlPanel === 'dsearch') {
    const f = state.dlFilter || (state.dlFilter = { ci: [] });
    document.getElementById('deckFilterReset').addEventListener('click', () => {
      clearTimeout(state._dfT);
      state.openCSelect = null;
      state.dlFilter = { ci: [] };
      state.dlFilterOn = false;
      refreshDecklistBox(d);
      document.getElementById('dlPanelBox').innerHTML = dlPanelHtml(d);
      wireDlPanel(d);
      document.getElementById('deckFilterReset').focus({ preventScroll: true });
    });
    const bind = (id, key) => {
      const el2 = document.getElementById(id);
      if (!el2) return;
      // LIVE filtering: the buttons are gone — the list narrows as you type,
      // debounced a breath so mid-word keystrokes don't thrash the render.
      el2.addEventListener('input', (e) => {
        f[key] = e.target.value;
        state.dlFilterOn = true;
        clearTimeout(state._dfT);
        state._dfT = setTimeout(() => refreshDecklistBox(d), 220);
      });
      el2.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          el2.blur();
        }
      });
      el2.setAttribute('enterkeyhint', 'search');
    };
    // The Tag field carries the same full-catalog drop-up as the search
    // page: ascending, A at the bottom by the input, tap fills and filters.
    {
      const inp = document.getElementById('dfTag');
      const pop = document.getElementById('dfTagPop');
      const fill = () => {
        if (!inp || !pop) return;
        const q = inp.value.trim().toLowerCase().replace(/\s+/g, '-');
        const hits = BUDGET_OTAGS.filter((t) => !q || t.includes(q))
          .slice()
          .sort((a, b) => a.localeCompare(b))
          .slice(0, 400);
        pop.innerHTML = hits
          .map((t) => `<button type="button" data-dftagpick="${t}">${t}</button>`)
          .join('');
        pop.hidden = !hits.length;
        pop.querySelectorAll('[data-dftagpick]').forEach((o) =>
          o.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            inp.value = o.dataset.dftagpick;
            f.tag = o.dataset.dftagpick;
            state.dlFilterOn = true;
            refreshDecklistBox(d);
            pop.hidden = true;
          }),
        );
      };
      inp?.addEventListener('focus', fill);
      inp?.addEventListener('input', fill);
      inp?.addEventListener('blur', () =>
        setTimeout(() => {
          if (pop) pop.hidden = true;
        }, 250),
      );
    }
    bind('dfName', 'name');
    bind('dfText', 'text');
    bind('dfType', 'type');
    bind('dfTag', 'tag');
    bind('dfMvVal', 'mvVal');
    document.getElementById('dfGo')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      clearTimeout(state._dfT);
      [
        ['dfName', 'name'],
        ['dfText', 'text'],
        ['dfType', 'type'],
        ['dfTag', 'tag'],
        ['dfMvVal', 'mvVal'],
      ].forEach(([id, key]) => {
        const el2 = document.getElementById(id);
        if (el2) f[key] = el2.value;
      });
      if (f.name || f.text || f.type || f.tag || f.mvVal || f.curveOnly || (f.ci && f.ci.length))
        state.dlFilterOn = true;
      try {
        document.activeElement && document.activeElement.blur && document.activeElement.blur();
      } catch (err) {}
      state.openCSelect = null;
      closeDeckFilterPanel(d, true);
    });
    // 1.35: no auto-focus any more. Focusing a field right after the tap
    // closed the keyboard and opened it again -- the panel bounced.
    // Color identity rides the same checkbox-under-mana-icon control the
    // Collection filter uses.
    document.querySelectorAll('#dlPanelBox [data-dfci]').forEach((chk) =>
      chk.addEventListener('change', () => {
        const col = chk.dataset.dfci;
        f.ci = f.ci || [];
        const at = f.ci.indexOf(col);
        if (chk.checked) {
          if (at < 0) f.ci.push(col);
        } else if (at >= 0) f.ci.splice(at, 1);
        state.dlFilterOn = true;
        // Unticking the last colour brings the whole deck back, and that
        // height change used to shove the panel off the screen -- it looked
        // as if the menu had closed. The panel keeps its place instead.
        const box = document.getElementById('dlPanelBox');
        if (box)
          keepAnchored(
            box,
            () => refreshDecklistBox(d),
            () => document.getElementById('dlPanelBox'),
          );
        else refreshDecklistBox(d);
      }),
    );
    document.getElementById('dfCurveOnly')?.addEventListener('change', (event) => {
      f.curveOnly = event.target.checked;
      state.dlFilterOn = true;
      refreshDecklistBox(d);
    });
    // The deck page never calls wireCSelects, so the panel wires its own
    // dropdowns — the _csw flag keeps a re-render from ever stacking a
    // second listener on the same element.
    document.querySelectorAll('#dlPanelBox [data-cs]').forEach((b) => {
      if (b._csw) return;
      b._csw = 1;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        state.openCSelect = state.openCSelect === b.dataset.cs ? null : b.dataset.cs;
        csRerender();
      });
    });
    document.querySelectorAll('#dlPanelBox [data-csopt]').forEach((o) => {
      if (o._csw) return;
      o._csw = 1;
      o.addEventListener('click', (e) => {
        e.stopPropagation();
        state.openCSelect = null;
        const h = _csHandlers[o.dataset.csopt];
        if (h) h(o.dataset.val);
        else csRerender();
      });
    });
    for (const [key] of DECK_COPY_FILTERS) {
      _csHandlers['df-' + key] = (value) => {
        f[key] = value;
        state.dlFilterOn = true;
        csRerender();
      };
    }
    _csHandlers['dfMvOp'] = (v) => {
      if (state.dlFilter) state.dlFilter.mvOp = v;
      state.dlFilterOn = true;
      csRerender();
    }; // redraw only — filtering waits for Search
    _csHandlers['dfColorMode'] = (value) => {
      f.colorMode = value;
      if (value !== 'symbols') f.ci = (f.ci || []).filter((color) => color !== 'GEN');
      state.dlFilterOn = true;
      csRerender();
    };
    return;
  }
  if (state.dlPanel === 'import' || state.dlPanel === 'import-cards') {
    const append = state.dlPanel === 'import-cards';
    // Load a downloaded deck list (.txt) straight into the paste box — the
    // person reviews it before adding cards or confirming a deck replacement.
    document
      .getElementById('importFileBtn')
      ?.addEventListener('click', () => document.getElementById('importFile')?.click());
    document.getElementById('importFile')?.addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const text = await f.text();
        const ta = document.getElementById('importText');
        if (ta) {
          ta.value = text;
          ta.scrollTop = 0;
        }
        toast(`${f.name} loaded — press ${append ? 'Add cards' : 'Replace deck'} when ready.`);
      } catch (err) {
        console.error(err);
        toast(trS('Could not read that file.'));
      }
      e.target.value = ''; // same file can be picked again next time
    });
    document.getElementById('applyImportBtn').addEventListener('click', async (event) => {
      const val = document.getElementById('importText').value;
      if (!val.trim()) return;
      if (append) {
        const button = event.currentTarget;
        if (button.disabled) return;
        button.disabled = true;
        try {
          await applyTextToDeck(d, val, 'importReport', {
            append: true,
            proxy: document.getElementById('importCardsProxy').checked,
          });
        } catch (error) {
          console.error(error);
          toast('Could not import cards. Please try again.');
        } finally {
          button.disabled = false;
        }
        return;
      }
      const go = () => applyTextToDeck(d, val, 'importReport');
      if (d.cards.length || d.admiral) {
        openInAppConfirm(
          'This replaces the current ' + fmtName(d) + ' and all cards in this deck. Continue?',
          (ok) => {
            if (ok) go();
          },
          { danger: true },
        );
      } else go();
    });
  }
  if (state.dlPanel === 'export') {
    const format = document.getElementById('exportFormat');
    const preview = document.getElementById('exportText');
    enhanceSelects(format.parentElement);
    const picker = format.nextElementSibling;
    picker.querySelector('.nsel-lbl').id = 'exportFormatValue';
    picker.setAttribute('aria-labelledby', 'exportFormatLabel exportFormatValue');
    format.addEventListener('change', () => {
      state.exportFmt = format.value;
      preview.value = buildExport(d, format.value);
      picker.focus({ preventScroll: true });
    });
    document.getElementById('copyExport').addEventListener('click', () => {
      navigator.clipboard
        ?.writeText(preview.value)
        .then(() => toast('Copied.'))
        .catch(() => toast('Select and copy manually.'));
    });
    document.getElementById('downloadExport').addEventListener('click', () => {
      downloadDeckExport(d, format.value);
    });
  }
}

async function ensureDeckPriced(d) {
  if (deckPriceFromCache(d).complete) return; // nothing to fetch
  if (state._pricingDeck === d.id) return; // already in flight
  // A run that ended in a refusal left a hold. Without it, every glance at the
  // deck page started the same doomed burst over again -- which is why the same
  // decks never finished while fully cached ones opened instantly.
  if (state._priceHoldUntil && Date.now() < state._priceHoldUntil) return;
  state._pricingDeck = d.id;
  try {
    await priceDeck(d, () => {
      try {
        refreshCapPrice(d);
      } catch (e) {}
    });
    // Only repaint if the user is still looking at this deck's list
    if (state.screen === 'decklist' && state.activeDeckId === d.id && state.builderTab === 'list') {
      refreshDecklistBox(d);
    }
  } finally {
    state._pricingDeck = null;
  }
}
