import test from 'node:test';
import assert from 'node:assert/strict';
import { tradePrices } from '../server/services/trade-prices.mjs';

test('Trade matches set, collector number and finish, preferring dated guide prices', async () => {
  const card={set:'uds',collector_number:'137',cardmarket_id:123,prices:{eur:'1.50'}};
  const source={request:async (_,options)=>{
    assert.deepEqual(options.body.identifiers,[{set:'uds',collector_number:'137'}]);
    return {status:200,json:{data:[card]}};
  }};
  const guide=async (id,foil)=>({json:foil?{}:{trend:1.75,date:'2026-12-22'}});
  const items=[false,true].map(foil=>({set:'UDS',cn:'137',foil}));
  const read=async()=> (await tradePrices(items,source,guide)).json.quotes;
  assert.deepEqual(await read(),[{eur:1.75,date:'2026-12-22',product:123},{eur:null,product:123}]);
  card.prices.eur_foil='2.00';
  assert.equal((await read())[1].eur,2);
  card.finishes=['nonfoil'];
  assert.equal((await read())[1].eur,null);
  assert.equal((await tradePrices([{...items[0],set:123}],source,guide)).status,400);
});

test('Trade falls back by printing ID and finish without confusing an average for a Trend',async()=>{
  const id='0000419b-0bba-4488-8f7a-6194544ce91e';
  const card={id,set:'xln',collector_number:'32a',cardmarket_id:12,finishes:['nonfoil','foil']};
  const source={request:async(_,params)=>{
    assert.deepEqual(params.body.identifiers,[{id},{set:'xln',collector_number:'32A'}]);
    return {status:200,json:{data:[card]}};
  }};
  const result=await tradePrices([{id,foil:true},{set:'XLN',cn:'32A',foil:false}],source,
    async(_,foil)=>({json:foil?{avg7:4.7}:{trend:3.1,date:'2026-12-22'}}));
  assert.deepEqual(result.json.quotes,[{eur:4.7,estimate:'avg7',product:12},{eur:3.1,date:'2026-12-22',product:12}]);
  card.finishes=['nonfoil'];
  const finish=await tradePrices([{id,foil:true},{set:'XLN',cn:'32A',foil:false}],source,async()=>({json:{}}));
  assert.equal(finish.json.quotes[0].unsupported,true);
  assert.equal(finish.json.quotes[0].eur,null);
});
