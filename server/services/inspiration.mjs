// EDHREC's static JSON omits advanced card filters. The public filtered
// pages include a structured gallery or deck table in the page data.
function pageData(html) {
  const chunks = [];
  for (const part of html.split('self.__next_f.push([1,').slice(1)) {
    const end = part.indexOf('])</script>');
    if (end < 0) continue;
    try {
      chunks.push(JSON.parse(part.slice(0, end)));
    } catch {}
  }
  for (const line of chunks.join('').split('\n')) {
    if (!line.includes('"page":{"route":')) continue;
    const node = JSON.parse(line.slice(line.indexOf(':') + 1));
    // Some commanders put the page inside a hydration boundary.
    for (let props = node?.[3]; props; props = props.children?.[3]) {
      if (props.page?.route) return props.page;
    }
  }
  throw new Error('Missing page data');
}

export function inspirationUrl(params) {
  if (params.has('deck')) {
    const id = params.get('deck');
    return /^[A-Za-z0-9_-]{1,80}$/.test(id)
      ? new URL('https://edhrec.com/deckpreview/' + id)
      : null;
  }
  const slug = params.get('leader'),
    theme = params.get('theme'),
    bracket = params.get('bracket'),
    budget = params.get('budget');
  const valid = (s) => !!s && /^[a-z0-9-]{1,180}$/.test(s);
  if (
    !valid(slug) ||
    (theme && !valid(theme)) ||
    (bracket && !/^[1-5]$/.test(bracket)) ||
    (budget && !['budget', 'expensive'].includes(budget))
  )
    return null;
  const path = [
    'commanders',
    slug,
    bracket && 'bracket-' + bracket,
    theme,
    budget,
    params.get('tab') === 'decks' && 'decks',
  ].filter(Boolean);
  const url = new URL('https://edhrec.com/' + path.join('/'));
  const filters = [];
  for (const key of ['in', 'out']) {
    for (const name of params.getAll(key)) {
      if (!name || name.length > 180 || /[;\r\n]/.test(name) || filters.length >= 2) return null;
      filters.push(key + '=' + name);
    }
  }
  if (filters.length) url.searchParams.set('f', filters.join(';'));
  return url;
}

// The preview gallery omits the commander and does not preserve quantities.
// Convert the decklist into the same name-based snapshot as a Deckhand share.
function inspirationDeck(page, url) {
  const list = page.decklist;
  if (url.pathname !== '/deckpreview/' + page.route.deckpreviewSlug || !Array.isArray(list?.recs))
    throw new Error('Missing deck list');
  const leaders = [],
    cards = [],
    maybe = [],
    side = [];
  let companion = null,
    total = 0;
  for (const { name, count, role, category } of list.recs) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 300 ||
      !Number.isInteger(count) ||
      count < 1 ||
      total + count > 500
    )
      throw new Error('Invalid deck entry');
    total += count;
    let destination = cards;
    if (role === 'commander' || category === 'type-commander') destination = leaders;
    else if (role === 'companion' || category === 'type-companion') {
      companion = name;
      destination = maybe;
    } else if (role === 'sideboard') destination = side;
    else if (role === 'maybeboard') destination = maybe;
    for (let i = 0; i < count; i++) destination.push(name);
  }
  if (!cards.length || leaders.length < 1 || leaders.length > 2)
    throw new Error('Incomplete deck list');
  return {
    n: leaders.join(' & '),
    by: 'EDHREC',
    f: 'commander',
    a: leaders[0],
    a2: leaders[1],
    cp: companion,
    c: cards,
    m: maybe,
    s: side,
  };
}

export function readInspiration(html, url) {
  const page = pageData(html);
  if (url.pathname.startsWith('/deckpreview/')) return inspirationDeck(page, url);
  const expected = url.searchParams.get('f')?.split(';') || [];
  const actual = (page.route.advancedFilters || []).map(
    (f) => (f.slug === 'withCard' ? 'in=' : 'out=') + f.card,
  );
  if (!expected.every((f) => actual.includes(f))) throw new Error('Unfiltered response');
  if (Array.isArray(page.decks))
    return {
      decks: page.decks.slice(0, 100).map(({ urlhash, tags, price, savedate, bracket }) => ({
        urlhash,
        tags,
        price,
        savedate,
        bracket,
      })),
    };
  const { categories, recs } = page.gallery;
  return {
    sections: categories
      .map(({ label, slug }) => ({
        header: label,
        names: recs.filter((c) => c.category === slug).map((c) => c.name),
      }))
      .filter((s) => s.names.length),
  };
}

export function createInspiration(fetchImpl) {
  const pending = new Map();
  return async (params) => {
    const url = inspirationUrl(params);
    if (!url) return null;
    if (pending.has(url.href)) return pending.get(url.href);
    const task = (async () => {
      try {
        const response = await fetchImpl(url.href, { signal: AbortSignal.timeout(20000) });
        if (!response.ok) return null;
        const decoder = new TextDecoder();
        let html = '';
        for await (const chunk of response.body) {
          html += decoder.decode(chunk, { stream: true });
          if (html.length > 24000000) return null;
        }
        return readInspiration(html + decoder.decode(), url);
      } catch {
        return null;
      }
    })();
    pending.set(url.href, task);
    try {
      return await task;
    } finally {
      pending.delete(url.href);
    }
  };
}
