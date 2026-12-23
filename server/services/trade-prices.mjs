// Only ask about printing identifiers. Quantities, partners and account data stay private.
export async function tradePrices(items, scryfall, guide) {
  if (!Array.isArray(items) || !items.length || items.length > 75 || !items.every(item =>
    typeof item?.set === "string" && /^[a-z0-9]{2,12}$/i.test(item?.set || '') && typeof item.cn === 'string' &&
    item.cn.length > 0 && item.cn.length <= 40 && typeof item.foil === 'boolean'))
    return { status: 400, json: {error:'printing'} };
  const ids = new Map();
  for (const {set,cn} of items) ids.set(set.toLowerCase()+':'+cn,{set:set.toLowerCase(),collector_number:cn});
  const result = await scryfall.request('/cards/collection',{method:'POST',body:{identifiers:[...ids.values()]}});
  if (result.status !== 200 || !Array.isArray(result.json?.data))
    return {status:503,json:{error:'prices_unavailable'}};
  const cards = new Map(result.json.data.map(card=>[card.set+':'+card.collector_number,card]));
  const quotes = await Promise.all(items.map(async ({set,cn,foil})=>{
    const card=cards.get(set.toLowerCase()+':'+cn);
    if (!card) return null;
    const id=card.cardmarket_id;
    const product=Number.isSafeInteger(id) && id>0 ? id : null;
    if (card.finishes?.length && !card.finishes.includes(foil?'foil':'nonfoil'))
      return {eur:null,product};
    if (product) {
      const row=await guide(product,foil).catch(()=>null);
      if (row?.json?.trend>0) return {eur:row.json.trend, date:row.json.date,product};
    }
    const value=Number(card.prices?.[foil?'eur_foil':'eur']);
    return {eur:Number.isFinite(value) && value>0 ? value : null,product};
  }));
  return {status:200,json:{quotes}};
}
