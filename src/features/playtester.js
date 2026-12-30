// Solo play tests share a table model across phone and desktop.
function ptShuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

function ptTypeLine(c) {
  return String(((c.card_faces && c.card_faces[0]) || c).type_line || c.type_line || '').split(
    '//',
  )[0];
}

function ptIsLand(c) {
  return /\bLand\b/.test(ptTypeLine(c));
}

function ptMv(c) {
  return typeof c.cmc === 'number' ? c.cmc : 0;
}

// The tokens a card says it makes: "create a 1/1 white Soldier creature token".
function ptTokensOf(c) {
  const text =
    String(c.oracle_text || '') +
    '\n' +
    (c.card_faces || []).map((f) => f.oracle_text || '').join('\n');
  const out = [];
  const re =
    /creates? (?:a|an|one|two|three|four|five|six|x|that many|a number of|\d+) ((?:tapped )?(?:legendary )?(?:\d+\/\d+ )?[a-z ,\-]*?) (?:artifact |enchantment |creature )*tokens?\b/gi;
  let m;
  while ((m = re.exec(text))) {
    let t = m[1]
      .replace(/^tapped /i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!t || t.length > 40) continue;
    t = t.replace(/\b(white|blue|black|red|green|colorless)\b/gi, (w) => w.toLowerCase());
    t = t.charAt(0).toUpperCase() + t.slice(1);
    if (out.indexOf(t) < 0) out.push(t);
  }
  return out;
}

function ptIsArtifactX(x) {
  if (x.c.token)
    return /^(treasure|food|clue|blood|gold|map|powerstone|junk|incubator)\b/i.test(
      String(x.c.name || ''),
    );
  return /\bArtifact\b/.test(ptTypeLine(x.c)) && !/\bCreature\b/.test(ptTypeLine(x.c));
}

function ptIsCreatureX(x) {
  if (x.c.token) return !ptIsArtifactX(x);
  return /\bCreature\b/.test(ptTypeLine(x.c));
}

function ptSmartOn() {
  try {
    return localStorage.getItem(LS_PREFIX + 'ptSmart') === '1';
  } catch (e) {
    return false;
  }
}

function ptSmartSet(on) {
  try {
    localStorage.setItem(LS_PREFIX + 'ptSmart', on ? '1' : '0');
  } catch (e) {}
}

// Library order is bottom to top. Every physical copy has its own identity,
// even if several deck entries point to the same printing.
const ptZones = {
  lib: ['Library', 'library'],
  hand: ['Hand', 'decks'],
  bf: ['Battlefield', 'playTest'],
  cz: ['Command zone', 'shield'],
  companion: ['Companion', 'heart'],
  gy: ['Graveyard', 'grave'],
  ex: ['Exile', 'ban'],
};

function ptDeal(deck, life) {
  const piece = (c, home) => ({
    c: cardWithLocalText(c),
    home,
    id: uid(),
    tapped: false,
    counters: 0,
  });
  const lib = ptShuffle(deck.cards.map((c) => piece(c, 'lib')));
  const companion = deckCompanion(deck);
  return {
    lib,
    hand: lib.splice(-7).reverse(),
    bf: [],
    gy: [],
    ex: [],
    cz: deckLeaders(deck).map((c) => piece(c, 'cz')),
    companion: companion ? [piece(companion, 'companion')] : [],
    turn: 0,
    mull: 0,
    life,
    lands: {},
    casts: {},
    cmdrTurn: null,
  };
}

// Card metadata is read-only. Undo only needs copies of the game pieces.
function ptSnapshot(game) {
  const saved = { ...game, lands: { ...game.lands }, casts: { ...game.casts } };
  for (const zone of Object.keys(ptZones)) saved[zone] = game[zone].map((x) => ({ ...x }));
  return saved;
}

function openPlaytest(source, trigger = document.activeElement) {
  if (!source?.cards?.length) return toast('Add cards to the main deck to play test.');
  if (document.getElementById('ptOverlay')) return;
  // Format and board helpers can normalize legacy decks. Keep that local too.
  const d = { ...source, cards: source.cards.slice() };
  const format = deckFormat(d);
  const con = deckIsConstructed(d) || format === 'duel';
  const startingLife = fmtSpec(format).life;
  const leaderCount = deckLeaders(d).length;
  const suggestions = new Set(
    [...deckLeaders(d), ...d.cards].flatMap((card) => ptTokensOf(cardWithLocalText(card))),
  );
  for (const name of ['Treasure', 'Food', 'Clue']) suggestions.add(name);
  let S = ptDeal(d, startingLife);
  const undo = [];
  let bottom = [],
    selected = null,
    panel = null;
  let smart = ptSmartOn();
  const needed = () => Math.max(0, S.mull - (con ? 0 : 1));
  const checkpoint = () => {
    if (undo.length === 50) undo.shift();
    undo.push(ptSnapshot(S));
  };
  const find = (id) => {
    for (const k of Object.keys(ptZones)) {
      const i = S[k].findIndex((x) => x.id === id);
      if (i !== -1) return { k, i, x: S[k][i] };
    }
  };
  const isLeader = (x) => x.home === 'cz';
  const take = (id) => {
    const f = find(id);
    if (!f) return;
    S[f.k].splice(f.i, 1);
    f.x.tapped = false;
    f.x.counters = 0;
    return f;
  };
  const moveTo = (x, to) => {
    if (!take(x.id) || x.c.token) return;
    if (to === 'bottom') S.lib.unshift(x);
    else if (to === 'top') S.lib.push(x);
    else S[to].push(x);
  };
  const draw = () => {
    if (S.lib.length) S.hand.push(S.lib.pop());
  };
  const el = document.createElement('div');
  el.id = 'ptOverlay';
  el.className = 'overlay pt-ov';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Play test');
  el.tabIndex = -1;
  el.innerHTML = '<div class="pt-wrap"></div><div class="pt-notice" role="status"></div>';
  const table = el.querySelector('.pt-wrap');
  const notice = el.querySelector('.pt-notice');
  let timer;
  function notify(message) {
    notice.textContent = message;
    clearTimeout(timer);
    timer = setTimeout(() => {
      notice.textContent = '';
    }, 2500);
  }
  document.body.appendChild(el);
  // Keep the card preview layer in fullscreen with the table. Browsers that
  // decline the request still get the full viewport.
  const root = document.documentElement;
  const fullscreen = document.fullscreenEnabled && !document.fullscreenElement
    ? root.requestFullscreen({ navigationUI: 'hide' }).then(() => true, () => false)
    : null;
  const size = matchMedia('(min-width: 1000px)');
  const onResize = () => paint(null, true);
  size.addEventListener('change', onResize);
  pushOverlay('playtest', () => {
    clearTimeout(timer);
    size.removeEventListener('change', onResize);
    el.remove();
    fullscreen?.then((entered) => {
      if (entered && document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
    });
    trigger?.focus({ preventScroll: true });
  });
  let leaving = false;
  state.overlayStack.at(-1).beforeClose = () => {
    if (leaving) return true;
    if (panel) {
      dismiss();
      return false;
    }
    if (!S.turn) return true;
    finish();
    return false;
  };
  wireAppDialogKeys(el, closeTopOverlay);
  const attr = (value) => escapeHtml(value).replaceAll('"', '&quot;');
  const icon = (key) => `<span class="pt-icon" aria-hidden="true">${ICONS[key]}</span>`;
  const action = (key, text, cls = '', extra = '') =>
    `<button type="button" class="pt-btn ${cls}" data-pt="${key}" ${extra}>${text}</button>`;
  const iconButton = (key, label, name, disabled = false) =>
    action(
      key,
      icon(name),
      'pt-icon-btn',
      `aria-label="${label}" title="${label}" ${disabled ? 'disabled' : ''}`,
    );
  function dismiss(cancel = true) {
    if (!panel) return;
    const { node, focus, onCancel } = panel;
    node.remove();
    panel = null;
    table.inert = false;
    (focus?.isConnected ? focus : el).focus({ preventScroll: true });
    if (cancel) onCancel?.();
  }
  function sheet(title, html, onCancel, kind = '') {
    const focus = panel?.focus || document.activeElement;
    dismiss(false);
    const node = document.createElement('div');
    node.className = 'pt-shade';
    node.innerHTML = `<section class="pt-sheet ${kind}" role="dialog" aria-modal="true" aria-labelledby="ptSheetTitle">
      <header><h2 id="ptSheetTitle">${escapeHtml(title)}</h2>${iconButton('dismiss', 'Close dialog', 'close')}</header>${html}</section>`;
    panel = { node, focus, onCancel };
    table.inert = true;
    el.appendChild(node);
    wireAppDialogKeys(node, closeTopOverlay);
    (node.querySelector('[autofocus]') || node.querySelector('button')).focus({
      preventScroll: true,
    });
    return node;
  }
  function ptMenu(title, choices, pick, onCancel, lines = []) {
    const node = sheet(
      title,
      `<ul class="pt-summary">${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
        <div class="pt-choice">${choices.map(([key, label]) => action('pick', escapeHtml(label), '', `data-value="${attr(key)}"`)).join('')}</div>`,
      onCancel,
    );
    node.addEventListener('click', (event) => {
      const button = event.target.closest('[data-value]');
      if (!button) return;
      dismiss(false);
      pick(button.dataset.value);
    });
  }

  // Optional simulated opponents target high-value permanents and offer blocks before untapping.
  const threat = (x) => {
    if (x.c.token) return 1;
    const tl = ptTypeLine(x.c),
      o = String(x.c.oracle_text || '').toLowerCase();
    let sc = ptMv(x.c);
    if (/Creature/.test(tl))
      sc += (parseFloat(x.c.power) || 0) + (parseFloat(x.c.toughness) || 0) / 2;
    if (/Planeswalker/.test(tl)) sc += 8;
    if (isLeader(x)) sc += 6;
    if (/whenever|at the beginning of|draw/.test(o)) sc += 3;
    if (/add \{/.test(o)) sc += 1;
    return sc;
  };
  const pickTarget = (list) => {
    const s2 = list.slice().sort((a, b) => threat(b) - threat(a));
    return s2.length > 1 && Math.random() < 0.3 ? s2[1] : s2[0];
  };
  const sendAway = (x, where) => {
    if (isLeader(x)) {
      take(x.id);
      S.cz.push(x);
      return;
    } // a commander goes home
    moveTo(x, where);
  };
  const countered = (x) => {
    if (!smart || ptIsLand(x.c) || S.turn < 2) return false;
    const big = isLeader(x) || ptMv(x.c) >= 5 || threat(x) >= 9;
    if (Math.random() >= (big ? 0.16 : 0.06)) return false;
    const f = take(x.id);
    if (!f) return false;
    if (isLeader(x))
      S.cz.push(x); // back home; the cast still raised its tax
    else S.gy.push(x);
    notify(`${x.c.name} was countered by an opponent.`);
    return true;
  };
  const smartRound = () => {
    const ev = [],
      t = Math.max(1, S.turn),
      opps = con ? 1 : 3;
    for (let o = 1; o <= opps; o++) {
      const who = con ? 'Opponent' : 'Opponent ' + o;
      const crs = S.bf.filter((x) => ptIsCreatureX(x));
      // board wipe: from turn 4, likelier the more you have out
      if (crs.length >= 2 && t >= 4 && Math.random() < 0.03 * (1 + crs.length / 4)) {
        crs.forEach((x) => sendAway(x, 'gy'));
        ev.push(`${who}: board wipe \u2014 ${crs.length} ${'creatures gone'}`);
        continue;
      }
      // spot removal on your most dangerous permanent
      const perms = S.bf.filter((x) => !ptIsLand(x.c));
      if (perms.length && Math.random() < (t < 2 ? 0.03 : 0.11)) {
        const x = pickTarget(perms),
          ex = Math.random() < 0.35;
        sendAway(x, ex ? 'ex' : 'gy');
        ev.push(
          `${who}: ${ex ? 'exile' : 'removal'} ${'on'} ${x.c.name}${isLeader(x) ? ' (back to the command zone)' : ''}`,
        );
      }
      // an attack: odds and damage grow with the turn. 1.40: YOU decide --
      // block an attacker or take it all (asked when it happens)
      if (Math.random() < (t < 2 ? 0.08 : t < 4 ? 0.3 : 0.45)) {
        const dmg = Math.max(1, Math.round((1 + 0.9 * t) * (0.6 + Math.random() * 0.8)));
        const n = Math.max(1, Math.min(3, 1 + Math.floor(t / 4), dmg));
        ev.push({ attack: true, who, dmg, n });
      }
    }
    return ev;
  };
  // the round plays out step by step; an attack waits for your choice
  const runRound = (steps, done) => {
    const lines = [];
    const next = () => {
      while (steps.length) {
        const st = steps.shift();
        if (typeof st === 'string') {
          lines.push(st);
          continue;
        }
        const bl = S.bf.filter((x) => ptIsCreatureX(x) && !x.tapped);
        const per = Math.max(1, Math.round(st.dmg / st.n));
        if (!bl.length) {
          S.life -= st.dmg;
          lines.push(`${st.who}: ${'attacks'} \u2014 ${st.dmg} ${'damage'}`);
          continue;
        }
        const head = `${st.who}: ${'attacks with'} ${st.n} ${st.n === 1 ? 'creature' : 'creatures'} \u2014 ${st.dmg} ${'damage'}`;
        const opts = [['take', `Take ${st.dmg} damage`]].concat(
          bl.slice(0, 6).map((x) => ['b:' + x.id, 'Block with ' + x.c.name]),
        );
        ptMenu(
          head,
          opts,
          (k) => {
            if (k && k.indexOf('b:') === 0) {
              const f = find(k.slice(2));
              const x = f && f.x;
              const taken = Math.max(0, st.dmg - per);
              S.life -= taken;
              const tough = x && !x.c.token ? parseFloat(x.c.toughness) || 1 : 1;
              const dies = x && tough <= per;
              if (dies) sendAway(x, 'gy');
              lines.push(
                `${st.who}: ${'attacks'} \u2014 ${x ? x.c.name : '?'} ${'blocks'}${dies ? ' and dies' : ''} \u00b7 ${taken} ${'damage'}`,
              );
            } else {
              S.life -= st.dmg;
              lines.push(`${st.who}: ${'attacks'} \u2014 ${st.dmg} ${'damage'}`);
            }
            paint();
            next();
          },
          () => {
            S.life -= st.dmg;
            lines.push(`${st.who}: ${'attacks'} \u2014 ${st.dmg} ${'damage'}`);
            paint();
            next();
          },
        );
        return;
      }
      done();
      showRound(lines);
    };
    next();
  };
  const showRound = (ev) => {
    if (!ev.length) return notify('No opponent actions this turn.');
    const lines = ev.concat(S.life <= 0 ? ['You are out of life.'] : []);
    ptMenu(
      'Between your turns',
      [['ok', 'OK'], ...(S.life <= 0 ? [['end', 'Finish']] : [])],
      (key) => {
        if (key === 'end') finish();
      },
      null,
      lines,
    );
  };
  const playFromHand = (x) => {
    if (countered(x)) return;
    const f = take(x.id);
    if (!f) return;
    S.bf.push(x);
    if (ptIsLand(x.c)) S.lands[S.turn] = (S.lands[S.turn] || 0) + 1;
  };
  const castLeader = (x) => {
    S.casts[x.id] = (S.casts[x.id] || 0) + 1; // the tax counts even when it is countered
    if (S.cmdrTurn == null) S.cmdrTurn = S.turn;
    if (countered(x)) return;
    take(x.id);
    S.bf.push(x);
  };
  function move(id, to) {
    const f = find(id);
    if (!S.turn || !f || f.k === to) return;
    if (to === 'cz' && !isLeader(f.x))
      return notify('Only a commander can enter the command zone.');
    if (to === 'companion') return;
    checkpoint();
    const x = f.x;
    if (to === 'bf' && f.k === 'hand') playFromHand(x);
    else if (to === 'bf' && f.k === 'cz') castLeader(x);
    else moveTo(x, to);
    paint();
  }

  function artwork(x) {
    const url = !x.c.token && cardImageMedRaw(x.c);
    const fallback = x.c.token ? 'token' : 'playTest';
    return `<span class="pt-art">${icon(fallback)}<span>${escapeHtml(x.c.name)}</span>
      ${url ? `<img src="${attr(url)}" alt="" draggable="false" loading="lazy">` : ''}</span>`;
  }
  el.addEventListener(
    'error',
    (event) => {
      const img = event.target;
      if (!img.matches?.('.pt-art img')) return;
      const tile = img.closest('button')?.dataset;
      const x = find(tile?.ptid || tile?.zoom)?.x;
      const attempt = Number(img.dataset.attempt || 0) + 1;
      const next = x && sharedArtwork(x.c)[attempt];
      if (!next) return img.remove();
      img.dataset.attempt = String(attempt);
      img.src = next;
    },
    true,
  );
  function tile(x, zone, mark = '') {
    const tax = zone === 'cz' && S.casts[x.id] ? '+' + S.casts[x.id] * 2 + ' tax' : '';
    const badge = mark || tax || (x.counters ? '+' + x.counters : '');
    const label = [x.c.name, ptZones[zone][0], x.tapped && 'Tapped', badge]
      .filter(Boolean)
      .join(', ');
    return `<button type="button" class="pt-card${x.tapped ? ' tapped' : ''}${mark ? ' marked' : ''}" data-ptid="${x.id}"
        data-zone="${zone}" draggable="${!!S.turn && size.matches}" aria-label="${attr(label)}">
      ${artwork(x)}<span class="pt-name">${escapeHtml(x.c.name)}</span>
      ${badge ? `<b class="pt-badge">${escapeHtml(badge)}</b>` : ''}</button>`;
  }
  function stepper(key, label, value, min) {
    return `<div class="pt-stepper">
      ${iconButton(key + '-', 'Decrease ' + label, 'minus', value <= min)}
      <strong>${key === 'life' ? icon('heart') : ''}${value}</strong>
      ${iconButton(key + '+', 'Increase ' + label, 'plus')}</div>`;
  }
  function detail(x, zone) {
    const c = x.c.token ? x.c : cardWithLocalText(x.c);
    const field = zone === 'bf';
    const targets = [
      ['hand', 'Hand'],
      ['gy', 'Graveyard'],
      ['ex', 'Exile'],
      ['top', 'Library top'],
      ['bottom', 'Library bottom'],
    ];
    if (isLeader(x)) targets.push(['cz', 'Command zone']);
    const commands = !S.turn
      ? ''
      : `<div class="pt-commands" data-piece="${x.id}">
      ${field ? `<div class="pt-counters">Counters ${stepper('counter', 'counters', x.counters, 0)}</div>` : ''}
      ${
        field
          ? action('tap', x.tapped ? 'Untap' : 'Tap', 'pt-primary')
          : action('bf', zone === 'cz' ? 'Cast commander' : 'Play to battlefield', 'pt-primary')
      }
      ${
        c.token
          ? action('gone', 'Remove token')
          : `<div class="pt-label">Move to</div>
      <div class="pt-destinations">${targets
        .filter(([key]) => key !== zone)
        .map(([key, title]) => action(key, title))
        .join('')}</div>`
      }
    </div>`;
    return `<div class="pt-detail">
      <div class="pt-about">
        ${cardImageMedRaw(c) ? `<button class="pt-zoom" type="button" aria-label="Enlarge card" data-zoom="${x.id}">${artwork(x)}</button>` : artwork(x)}
        <div class="pt-rules">
          <strong>${escapeHtml(c.name)}</strong>
          ${rawManaCost(c) ? `<span class="pt-cost">${oracleSymbolsHtml(rawManaCost(c))}</span>` : ''}
          <div class="pt-type">${escapeHtml(c.type_line || '')}
          ${c.power != null ? ' · ' + escapeHtml(String(c.power) + '/' + c.toughness) : ''}</div>
          <div class="pt-text">${oracleSymbolsHtml(oracleAllText(c))}</div>
        </div>
      </div>
      ${commands}
    </div>`;
  }
  function inspect(id, lock = false) {
    const f = find(id);
    if (!f) return;
    if (!size.matches || (panel && lock)) {
      sheet(ptZones[f.k][0], detail(f.x, f.k));
      return;
    }
    const aside = table.querySelector('.pt-inspector');
    if (!aside || (!lock && selected)) return;
    if (lock) {
      selected = id;
      table.querySelector('.pt-card.selected')?.classList.remove('selected');
      table.querySelector(`[data-ptid="${id}"]`)?.classList.add('selected');
    }
    aside.innerHTML = `<header><h2>${escapeHtml(ptZones[f.k][0])}</h2>
      ${selected ? iconButton('unpin', 'Clear selection', 'close') : ''}</header>${detail(f.x, f.k)}`;
  }
  function opening() {
    const n = needed(),
      keep = S.hand.length - n;
    const lands = S.hand.filter((x) => ptIsLand(x.c)).length;
    const tip = n
      ? `Choose ${n} to put on the bottom in order. ${bottom.length} of ${n} selected.`
      : !con && !S.mull
        ? 'Your first mulligan is free.'
        : 'Each mulligan reduces your starting hand by one.';
    return `<section class="pt-opening">
      <div class="pt-open-title">
        <div class="pt-label">${escapeHtml(fmtLabelOf(format))} · ${S.life} life</div>
        <h2>Opening hand</h2>
        <p>${tip}</p>
      </div>
      <div class="pt-deal">${S.hand
        .map((x) => {
          const order = bottom.indexOf(x.id) + 1;
          return tile(x, 'hand', order ? 'Bottom ' + order : '');
        })
        .join('')}</div>
      <div class="pt-breakdown">
        <span>${icon('library')}${S.lib.length} in library</span>
        ${S.hand.every((x) => ptTypeLine(x.c)) ? `<span>${lands} ${lands === 1 ? 'land' : 'lands'} in hand</span>` : ''}
        ${S.mull ? `<span>${S.mull} mulligan${S.mull === 1 ? '' : 's'}</span>` : ''}
      </div>
      <div class="pt-bar">
        ${action('mull', 'Mulligan', '', `id="ptMull" ${keep ? '' : 'disabled'}`)}
        ${action('keep', 'Keep ' + keep, 'pt-primary', `id="ptKeep" ${bottom.length === n ? '' : 'disabled'}`)}
      </div>
    </section>`;
  }
  function zones() {
    const keys = [
      'lib',
      ...(leaderCount && !S.cz.length ? ['cz'] : []),
      ...(S.companion.length ? ['companion'] : []),
      'gy',
      'ex',
    ];
    return `<div class="pt-zones">${keys
      .map((k) => {
        const [label, name] = ptZones[k];
        const count = S[k].length;
        return action(
          'zone',
          `${icon(name)}${label}<b>${count}</b>`,
          'pt-zone',
          `data-ptpile="${k}" data-ptdrop="${k === 'lib' ? 'top' : k}"`,
        );
      })
      .join('')}</div>`;
  }
  const quickActions = () => `<div class="pt-quick">
    ${action('token', icon('token') + 'Create token')}
    ${action('untap', icon('restart') + 'Untap all', '', S.bf.some((x) => x.tapped) ? '' : 'disabled')}
    ${action('scry', icon('search') + 'Scry 3', '', S.lib.length ? '' : 'disabled')}
    ${action('shuffle', icon('swap') + 'Shuffle library', '', S.lib.length > 1 ? '' : 'disabled')}
    <label class="pt-smart"><input type="checkbox" id="ptSmart" ${smart ? 'checked' : ''}>Simulate opponents</label>
    <p>Opponents can attack, remove permanents and counter spells.</p>
  </div>`;
  function battlefield() {
    const lands = S.bf.filter((x) => ptIsLand(x.c));
    const others = S.bf.filter((x) => !ptIsLand(x.c));
    const ordered = [...others.filter(ptIsCreatureX), ...others.filter((x) => !ptIsCreatureX(x))];
    function row(name, cards, message) {
      return `<section class="pt-lane"><h2>${name} <span>${cards.length}</span>${!size.matches && name === 'Battlefield' && S.bf.length ? '<small>Tap to rotate · Hold for options</small>' : ''}</h2>
        ${
          cards.length
            ? `<div class="pt-row">${cards.map((x) => tile(x, 'bf')).join('')}</div>`
            : `<div class="pt-empty">${message}</div>`
        }</section>`;
    }
    return `<div class="pt-field" data-ptdrop="bf">
      ${row('Battlefield', ordered, size.matches ? 'Drag a card here or select it to play.' : 'Tap a card in hand for options or hold to play.')}
      ${row('Lands', lands, lands.length || ordered.length ? '' : 'Played lands appear here.')}
    </div>`;
  }
  function activeTable() {
    const desk = size.matches;
    const hint = desk
      ? 'Select for actions · Double-click to play or tap'
      : 'Tap for options · Hold to play';
    return `<div class="pt-rail">
      <div class="pt-stats"><strong>Turn ${S.turn}</strong>${stepper('life', 'life', S.life)}
        ${desk ? '' : iconButton('token', 'Create token', 'token')}</div>
      ${zones()}
      ${desk ? quickActions() : ''}
    </div>
    <div class="pt-center">
      ${battlefield()}
      <section class="pt-grip">
        ${S.cz.length ? `<div class="pt-command" data-ptdrop="cz">
          ${action('zone', 'Command zone<b>' + S.cz.length + '</b>', 'pt-command-title', 'data-ptpile="cz"')}
          <div class="pt-leaders">${S.cz.map((x) => tile(x, 'cz')).join('')}</div>
        </div>` : ''}
        <div class="pt-held" data-ptdrop="hand">
        <div class="pt-grip-title"><h2>Hand <span>${S.hand.length}</span></h2><small>${hint}</small></div>
        <div class="pt-hand">${
          S.hand
            .slice()
            .reverse()
            .map((x) => tile(x, 'hand'))
            .join('') || '<div class="pt-empty">Your hand is empty.</div>'
        }</div>
        </div>
      </section>
      <div class="pt-bar">
        ${
          desk
            ? '<small><kbd>D</kbd> Draw &nbsp; <kbd>N</kbd> Next turn &nbsp; <kbd>Ctrl Z</kbd> Undo</small>'
            : action('more', 'More', '', 'id="ptMore"')
        }
        ${action('draw', icon('library') + 'Draw', '', `id="ptDraw" ${S.lib.length ? '' : 'disabled'}`)}
        ${action('next', 'Next turn' + icon('chevRight'), 'pt-primary', 'id="ptNext" title="Untap and draw a card"')}
      </div>
    </div>`;
  }
  function paint(pinned = null, resizing = false) {
    const oldFocus = document.activeElement?.dataset.pt;
    const fieldScroll = table.querySelector('.pt-field')?.scrollTop || 0;
    const hand = table.querySelector('.pt-hand');
    const handScroll =
      hand?.firstElementChild?.dataset.ptid === S.hand.at(-1)?.id ? hand?.scrollLeft : 0;
    const zoneScroll = table.querySelector('.pt-zones')?.scrollLeft || 0;
    if (!resizing) dismiss(false);
    selected = null;
    table.innerHTML = `<header class="pt-top">
      ${iconButton('exit', 'Back from play test', 'back')}
      <div class="pt-title"><h1>Play test</h1><span>${escapeHtml(d.name || 'Untitled deck')}</span></div>
      ${S.turn ? iconButton('undo', 'Undo', 'return', !undo.length) : ''}
      ${iconButton('restart', 'Restart play test', 'restart')}
      ${S.turn && size.matches ? action('exit', 'Finish') : ''}
    </header>
    <div class="pt-layout ${S.turn ? 'in-play' : 'dealing'}">
      ${S.turn ? activeTable() : opening()}
      ${size.matches ? '<aside class="pt-inspector" aria-label="Card details"></aside>' : ''}
    </div>`;
    table.querySelector('.pt-field')?.scrollTo(0, fieldScroll);
    table.querySelector('.pt-hand')?.scrollTo(handScroll || 0, 0);
    table.querySelector('.pt-zones')?.scrollTo(zoneScroll, 0);
    if (size.matches) {
      const first = S.turn ? S.hand.at(-1) || S.bf.at(-1) : S.hand[0];
      if (pinned) inspect(pinned, true);
      else if (first) inspect(first.id);
      else table.querySelector('.pt-inspector').innerHTML = '<p>Select a card to see details.</p>';
    }
    if (panel) return;
    const focus = oldFocus && table.querySelector(`[data-pt="${oldFocus}"]:not(:disabled)`);
    (focus || el).focus({ preventScroll: true });
  }

  function browse(zone, search = false) {
    const list = S[zone].slice().reverse();
    const library = zone === 'lib';
    const cards = library && !search ? list.slice(0, 1) : list;
    const tools =
      library && list.length
        ? `<div class="pt-library-tools">
      ${action('search', 'Search library')}${action('mill', 'Mill one')}${action('shuffle', 'Shuffle')}
    </div>${search ? '<input type="search" aria-label="Find a card" placeholder="Find a card" autofocus><p>Cards stay in order until you shuffle.</p>' : '<p>Top card</p>'}`
        : '';
    const node = sheet(
      ptZones[zone][0] + ' · ' + list.length,
      `${tools}
      <div class="pt-pile-grid">${cards.map((x) => tile(x, zone)).join('')}</div>
      <p class="pt-no-cards" ${cards.length ? 'hidden' : ''}>${cards.length ? 'No matching cards.' : 'This zone is empty.'}</p>`,
      null,
      'pt-browser',
    );
    const tiles = Array.from(node.querySelectorAll('.pt-card'));
    node.querySelector('input')?.addEventListener('input', (event) => {
      const term = event.target.value.trim().toLowerCase();
      tiles.forEach((card, i) => {
        card.hidden = !cards[i].c.name.toLowerCase().includes(term);
      });
      node.querySelector('.pt-no-cards').hidden = tiles.some((card) => !card.hidden);
    });
  }
  function scry() {
    const cards = S.lib.slice(-3).reverse();
    const chosen = new Set();
    const node = sheet(
      'Scry ' + cards.length,
      `<p>First card is on top. Choose cards to put on the bottom.</p>
      <div class="pt-pile-grid">${cards.map((x) => tile(x, 'lib')).join('')}</div>`,
      () => {
        if (!chosen.size) return;
        checkpoint();
        for (const id of chosen) moveTo(find(id).x, 'bottom');
        paint();
      },
    );
    node.addEventListener('click', (event) => {
      const card = event.target.closest('[data-ptid]');
      if (card) {
        event.stopPropagation();
        const id = card.dataset.ptid;
        if (chosen.has(id)) chosen.delete(id);
        else chosen.add(id);
        card.classList.toggle('marked', chosen.has(id));
        card.setAttribute('aria-pressed', String(chosen.has(id)));
        card.querySelector('.pt-name').textContent = chosen.has(id) ? 'Bottom' : 'Top';
      }
    });
  }
  function tokenForm() {
    const node = sheet(
      'Create token',
      `<form class="pt-token-form">
      <label>Token name<input type="text" name="token" maxlength="60" placeholder="1/1 Soldier" required autofocus></label>
      <div class="pt-suggestions">${[...suggestions]
        .slice(0, 12)
        .map((t) => action('suggest', escapeHtml(t)))
        .join('')}</div>
      <button class="pt-btn pt-primary" type="submit">Create token</button></form>`,
    );
    const input = node.querySelector('input');
    node.addEventListener('click', (event) => {
      const choice = event.target.closest('[data-pt="suggest"]');
      if (choice) {
        input.value = choice.textContent;
        input.focus();
      }
    });
    node.querySelector('form').onsubmit = (event) => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) return input.focus();
      checkpoint();
      S.bf.push({
        c: { name, token: true, type_line: 'Token' },
        id: uid(),
        tapped: false,
        counters: 0,
      });
      paint();
    };
  }
  function finish() {
    const landTurns = Object.keys(S.lands).length;
    const outcomes = [
      ['Turns played', S.turn],
      ['Lands played', Object.values(S.lands).reduce((a, b) => a + b, 0)],
      ['Missed land drops', S.turn - landTurns],
      ['Cards left in hand', S.hand.length],
      ...(leaderCount
        ? [['First commander cast', S.cmdrTurn ? 'Turn ' + S.cmdrTurn : 'None']]
        : []),
    ];
    sheet(
      'End play test?',
      `<dl class="pt-results">${outcomes.map(([text, value]) => `<div><dt>${text}</dt><dd>${value}</dd></div>`).join('')}</dl>
      <p>Ending the session discards this table. Your saved deck and game log stay unchanged.</p>
      <div class="pt-choice">${action('dismiss', 'Keep playing')}${action('leave', 'End test', 'pt-primary')}</div>`,
    );
  }
  function changeCard(id, key) {
    const f = find(id);
    if (!f || !S.turn) return;
    if (key === 'tap' || key.startsWith('counter')) {
      if (f.k !== 'bf') return;
      checkpoint();
      if (key === 'tap') f.x.tapped = !f.x.tapped;
      else f.x.counters += key === 'counter+' ? 1 : -1;
      const inSheet = !!panel;
      paint(id);
      if (inSheet && key !== 'tap' && !size.matches) inspect(id);
    } else move(id, key);
  }
  function handle(key, button) {
    switch (key) {
      case 'dismiss':
        dismiss();
        break;
      case 'exit':
        closeTopOverlay();
        break;
      case 'leave':
        leaving = true;
        closeTopOverlay();
        break;
      case 'unpin':
        selected = null;
        paint();
        break;
      case 'restart':
        sheet(
          'Restart play test?',
          `<p>Shuffle the deck and deal a new opening hand.</p>
          <div class="pt-choice">${action('reset', 'Restart', 'pt-primary')}</div>`,
        );
        break;
      case 'reset':
        S = ptDeal(d, startingLife);
        bottom = [];
        undo.length = 0;
        paint();
        break;
      case 'mull':
        if (S.turn || S.hand.length <= needed()) break;
        S.mull++;
        S.lib = ptShuffle(S.lib.concat(S.hand));
        S.hand = S.lib.splice(-7).reverse();
        bottom = [];
        paint();
        break;
      case 'keep':
        if (S.turn || bottom.length !== needed()) break;
        for (const id of bottom) moveTo(find(id).x, 'bottom');
        bottom = [];
        S.turn = 1;
        paint();
        break;
      case 'undo':
        if (undo.length) {
          S = undo.pop();
          paint();
        }
        break;
      case 'life+':
      case 'life-':
        checkpoint();
        S.life += key === 'life+' ? 1 : -1;
        paint(selected);
        break;
      case 'draw':
        if (S.lib.length) {
          checkpoint();
          draw();
          paint();
        }
        break;
      case 'next': {
        checkpoint();
        const nextTurn = () => {
          S.turn++;
          S.bf.forEach((x) => {
            x.tapped = false;
          });
          draw();
          paint();
        };
        if (smart) runRound(smartRound(), nextTurn);
        else nextTurn();
        break;
      }
      case 'more':
        sheet('Table actions', quickActions() + action('exitTest', 'Finish'));
        break;
      case 'exitTest':
        finish();
        break;
      case 'zone':
        browse(button.dataset.ptpile);
        break;
      case 'search':
        browse('lib', true);
        break;
      case 'mill':
        if (S.lib.length) move(S.lib.at(-1).id, 'gy');
        break;
      case 'scry':
        scry();
        break;
      case 'token':
        tokenForm();
        break;
      case 'shuffle':
        checkpoint();
        ptShuffle(S.lib);
        paint();
        notify('Library shuffled.');
        break;
      case 'untap':
        checkpoint();
        S.bf.forEach((x) => {
          x.tapped = false;
        });
        paint();
        break;
    }
  }

  function chooseBottom(id) {
    if (bottom.includes(id)) bottom = bottom.filter((other) => other !== id);
    else if (bottom.length < needed()) bottom.push(id);
    else if (needed() === 1) bottom = [id];
    else return notify('Deselect a card first.');
    paint();
    table.querySelector(`[data-ptid="${id}"]`)?.focus({ preventScroll: true });
  }
  el.addEventListener('click', (event) => {
    if (event.target === panel?.node) return dismiss();
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const { ptid, pt, zone } = button.dataset;
    if (button.dataset.zoom) {
      const { x } = find(button.dataset.zoom);
      const src = button.querySelector('img')?.src;
      if (src) showCardPreview(x.c, src, { quickClose: true, alt: x.c.name });
      return;
    }
    if (ptid) {
      if (!S.turn && needed()) return chooseBottom(ptid);
      if (!panel && S.turn && !size.matches && zone === 'bf') return changeCard(ptid, 'tap');
      inspect(ptid, true);
      return;
    }
    const card = button.closest('[data-piece]');
    if (card) changeCard(card.dataset.piece, pt);
    else handle(pt, button);
  });
  el.addEventListener('change', (event) => {
    if (event.target.id !== 'ptSmart') return;
    smart = event.target.checked;
    ptSmartSet(smart);
  });

  // Direct manipulation on desktop. Touch keeps scrolling until a stationary hold.
  function preview(event) {
    const tile = event.target.closest('.pt-card');
    if (!tile || !size.matches || panel || tile.contains(event.relatedTarget)) return;
    inspect(tile.dataset.ptid);
  }
  table.addEventListener('pointerover', preview);
  table.addEventListener('focusin', preview);
  table.addEventListener('dblclick', (event) => {
    const card = event.target.closest('[data-ptid]');
    if (!size.matches || !S.turn || !card) return;
    const { ptid, zone } = card.dataset;
    changeCard(ptid, zone === 'bf' ? 'tap' : 'bf');
  });
  let dragging = null;
  function clearDrop() {
    table.querySelector('.pt-over')?.classList.remove('pt-over');
  }
  table.addEventListener('dragstart', (event) => {
    const id = event.target.closest('[data-ptid]')?.dataset.ptid;
    if (!size.matches || !S.turn || !id) return event.preventDefault();
    dragging = id;
    event.dataTransfer.setData('text/plain', find(id).x.c.name);
    event.dataTransfer.effectAllowed = 'move';
  });
  table.addEventListener('dragover', (event) => {
    if (!dragging) return;
    const target = event.target.closest('[data-ptdrop]');
    clearDrop();
    if (!target || target.dataset.ptdrop === 'companion') return;
    event.preventDefault();
    target.classList.add('pt-over');
  });
  table.addEventListener('dragend', () => {
    dragging = null;
    clearDrop();
  });
  table.addEventListener('drop', (event) => {
    event.preventDefault();
    const to = event.target.closest('[data-ptdrop]')?.dataset.ptdrop;
    if (dragging && to) move(dragging, to);
    dragging = null;
    clearDrop();
  });
  let press = null,
    held = false;
  table.addEventListener('pointerdown', (event) => {
    held = false;
    const card = event.target.closest('[data-ptid]');
    if (!card || size.matches || event.button) return;
    press = { card, x: event.clientX, y: event.clientY, start: performance.now() };
  });
  table.addEventListener('pointermove', (event) => {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) press = null;
  });
  table.addEventListener('pointercancel', () => {
    press = null;
  });
  table.addEventListener('contextmenu', (event) => {
    if (event.target.closest('.pt-card')) event.preventDefault();
  });
  table.addEventListener('pointerup', (event) => {
    const active = press;
    press = null;
    if (!active || !active.card.contains(event.target) || performance.now() - active.start < 400)
      return;
    held = true;
    const { ptid, zone } = active.card.dataset;
    if (S.turn && (zone === 'hand' || zone === 'cz')) move(ptid, 'bf');
    else inspect(ptid, true);
  });
  table.addEventListener(
    'click',
    (event) => {
      if (held && event.detail) {
        event.stopPropagation();
        held = false;
      }
    },
    true,
  );
  el.addEventListener('keydown', (event) => {
    if (
      panel ||
      !S.turn ||
      !size.matches ||
      event.altKey ||
      event.shiftKey ||
      event.target.matches('input, textarea, select')
    )
      return;
    const key = event.key.toLowerCase();
    const shortcut =
      event.metaKey || event.ctrlKey
        ? key === 'z'
          ? 'undo'
          : null
        : key === 'd'
          ? 'draw'
          : key === 'n'
            ? 'next'
            : null;
    if (shortcut) {
      event.preventDefault();
      if (!event.repeat) handle(shortcut);
    }
  });
  paint();
}

/* 1.50: the card scanner is gone. These name helpers stay -- the AI judge and
   the name matching use them. */
function scanNorm(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let _scanNames = null;

async function scanNameList() {
  if (_scanNames) return _scanNames;
  let ix = null;
  try {
    ix = await bulkIndexReady();
  } catch (e) {}
  if (!ix || !ix.cards || !ix.cards.length) return null;
  const seen = new Set(),
    out = [];
  ix.cards.forEach((c) => {
    const full = String(c.n || '');
    if (!full) return;
    [full, full.split(' // ')[0]].forEach((n) => {
      const k = scanNorm(n);
      if (k && !seen.has(k)) {
        seen.add(k);
        out.push([k, full]);
      }
    });
  });
  return (_scanNames = out);
}

async function scanCardFor(name) {
  try {
    const ix = await bulkIndexReady();
    const bc = ix && ix.byName && ix.byName.get(String(name).toLowerCase());
    if (bc) {
      const c = bulkToCardish(bc);
      if (c) return c;
    }
  } catch (e) {}
  try {
    const r = await sfFetch(
      `${SF_BASE}/cards/named?exact=${encodeURIComponent(name)}`,
      0,
      false,
      false,
      true,
    );
    if (r && r.ok) return await r.json();
  } catch (e) {}
  return null;
}
