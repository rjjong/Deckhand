// Optional, read-only access. Only use the User-Agent assigned to this server.
const publicId = /^[\w-]{1,64}$/;
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const isPublic = (deck) => deck?.visibility?.toLowerCase() === 'public';
function summary(deck) {
  const author = deck.createdByUser?.userName || deck.createdByUser?.displayName;
  const image = deck.mainCard?.scryfall_id || deck.mainCardId;
  const bracket = Number(deck.bracket);
  return {
    id: 'mx-' + deck.publicId,
    name: String(deck.name || 'Untitled deck').slice(0, 99),
    author: String(author || 'Moxfield').slice(0, 80),
    format: String(deck.format || 'commander')
      .toLowerCase()
      .slice(0, 40),
    coverId: uuid.test(image) ? image : undefined,
    ...(Number.isInteger(bracket) && bracket >= 1 && bracket <= 5 && {bracket}),
  };
}

function snapshot(deck) {
  const { name, author, format } = summary(deck);
  let remaining = 600;
  function board(key) {
    const cards = [];
    for (const entry of Object.values(deck.boards[key]?.cards || {})) {
      const title = entry.card?.name;
      const count = entry.quantity;
      if (
        !Number.isInteger(count) ||
        count < 1 ||
        count > remaining ||
        typeof title !== 'string' ||
        !title.trim() ||
        title.length > 300
      )
        throw new Error('Invalid deck entry');
      remaining -= count;
      for (let i = 0; i < count; i++) cards.push(title);
    }
    return cards;
  }
  const [a, a2] = board('commanders');
  const [cp] = board('companions');
  return {
    n: name,
    f: format,
    by: author + ' · Moxfield',
    a,
    a2,
    cp,
    c: board('mainboard'),
    s: board('sideboard'),
    m: board('maybeboard'),
  };
}

export function createMoxfield(fetchImpl, userAgent) {
  if (!userAgent?.trim()) return null;
  const pages = new Map();
  const pending = new Map();
  async function get(path) {
    if (pending.has(path)) return pending.get(path);
    if (pending.size >= 4) throw new Error('Busy');
    const request = fetchImpl('https://api2.moxfield.com' + path, {
      headers: { 'User-Agent': userAgent, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(9000),
    }).then((response) => {
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Moxfield unavailable');
      return response.json();
    });
    pending.set(path, request);
    try {
      return await request;
    } finally {
      pending.delete(path);
    }
  }
  return {
    async list(page) {
      const cached = pages.get(page);
      if (cached?.expires > Date.now()) return cached.result;
      const data = await get(
        '/v2/decks/search?sortType=Created&sortDirection=Descending&pageSize=12&pageNumber=' + page,
      );
      if (!Array.isArray(data?.data)) throw new Error('Invalid deck search');
      const decks = data.data
        .filter(
          (d) =>
            typeof d?.publicId === 'string' &&
            publicId.test(d.publicId) &&
            (!d.visibility || isPublic(d)),
        )
        .map(summary);
      const more = data.totalPages != null ? page < data.totalPages : data.data.length === 12;
      const result = { decks, next: decks.length && more && page < 999 ? 'm' + (page + 1) : null };
      if (pages.size >= 64) pages.delete(pages.keys().next().value);
      pages.set(page, { result, expires: Date.now() + 60000 });
      return result;
    },
    async detail(id) {
      if (!publicId.test(id)) return null;
      const deck = await get('/v3/decks/all/' + id);
      return isPublic(deck) && deck.boards?.mainboard ? snapshot(deck) : null;
    },
  };
}
