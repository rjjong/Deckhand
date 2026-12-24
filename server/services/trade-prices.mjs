// Only ask about printing identifiers. Quantities, partners and account data stay private.
function identifier(item) {
  if (typeof item?.foil !== 'boolean') return null;
  if (typeof item.set === 'string' && /^[a-z0-9]{2,12}$/i.test(item.set) &&
      typeof item.cn === 'string' && item.cn.trim() && item.cn.length <= 40)
    return {set:item.set.toLowerCase(), collector_number:item.cn.trim()};
  if (typeof item.id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(item.id))
    return {id:item.id.toLowerCase()};
  return null;
}

function key(card) {
  return card.set.toLowerCase()+':'+String(card.collector_number).toLowerCase();
}

export async function tradePrices(items, scryfall, guide) {
  if (!Array.isArray(items) || !items.length || items.length > 75)
    return {status:400,json:{error:'printing'}};
  const ids = items.map(identifier);
  if (ids.includes(null)) return {status:400,json:{error:'printing'}};
  const unique = new Map(ids.map(id=>[id.id || key(id),id]));
  const result = await scryfall.request('/cards/collection',{method:'POST',body:{identifiers:[...unique.values()]}});
  if (result.status !== 200 || !Array.isArray(result.json?.data))
    return {status:503,json:{error:'prices_unavailable'}};
  const cards = new Map();
  for (const card of result.json.data) {
    cards.set(key(card),card);
    if (card.id) cards.set(card.id,card);
  }
  const quotes = await Promise.all(items.map(async ({foil},i)=>{
    const card=cards.get(ids[i].id || key(ids[i]));
    if (!card) return null;
    const id=card.cardmarket_id;
    const product=Number.isSafeInteger(id) && id>0 ? id : null;
    if (card.finishes?.length && !card.finishes.includes(foil?'foil':'nonfoil'))
      return {eur:null,product,unsupported:true};
    const guideRow=product ? (await guide(product,foil).catch(()=>null))?.json : null;
    if (guideRow?.trend>0) return {eur:guideRow.trend,date:guideRow.date,product};
    const value=Number(card.prices?.[foil?'eur_foil':'eur']);
    if (Number.isFinite(value) && value>0) return {eur:value,product};
    // An average is an estimate, never label it as a dated Price Trend.
    for (const period of ['avg7','avg30','avg1']) {
      if (guideRow?.[period]>0) return {eur:guideRow[period],product,estimate:period};
    }
    return {eur:null,product};
  }));
  return {status:200,json:{quotes}};
}
