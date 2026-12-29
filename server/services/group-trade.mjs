import { randomUUID } from 'node:crypto';
import { project, mergeStack, basic } from './library.mjs';
import playing from '../../shared/playing.cjs';
import { editTrade } from './library-trade.mjs';

function requireState(ok, message = 'refresh') {
  if (!ok) throw Object.assign(new Error(message), { status: message === 'stock' ? 422 : 409 });
}

// Only expose totals to the list view. Inventory records stay inside the room.
export function tradeSummary(offers, side) {
  const count = cards => cards.reduce((sum, card) => sum + card.qty, 0);
  const cents = cards => cards.reduce((sum, card) => sum + Math.round(card.eur * 100) * card.qty, 0);
  const give = offers[side], receive = offers[1 - side];
  return {
    giveCount: count(give),
    receiveCount: count(receive),
    differenceCents: offers.every(cards => cards.every(card => Number.isFinite(card.eur)))
      ? cents(receive) - cents(give) : null,
  };
}

export function stock(rows) {
  const cards = project(rows).cards;
  const used = new Map(cards.filter(c => c.shelf === 'playing').map(c => [c.record,c.qty]));
  const available = new Map();
  for (const c of cards) {
    if (c.shelf !== 'all') continue;
    const qty = c.qty - (used.get(c.record) || 0);
    const item = rows.get(c.record);
    if (!item || basic(item) || !Number.isSafeInteger(qty) || qty <= 0) continue;
    const {name,set,cn,foil,eur,cond,img} = item;
    available.set(c.record, {
      record:c.record, name, set:String(set || ''), cn:String(cn || ''), qty,
      foil:!!foil, condition:cond || 'NM', eur:Number(eur) || null,
      img:typeof img === 'string' && img.startsWith('https://cards.scryfall.io/') ? img : null,
    });
  }
  return available;
}

// Prefer a nonfoil spare and then the least expensive printing.
function spareChoices(rows) {
  const choices = new Map();
  for (const card of stock(rows).values()) {
    const key = playing.playingNameKey(card.name);
    const prior = choices.get(key);
    if (!prior || (prior.foil && !card.foil) ||
        (prior.foil === card.foil && (card.eur ?? Infinity) < (prior.eur ?? Infinity)))
      choices.set(key,card);
  }
  return choices;
}

// Each selected name offers one spare. An entry already in the offer keeps
// its chosen printing and count. Only the owner can change these afterwards.
function offerByName(room, side, rows, selected, wantedRows, accept) {
  const choices = spareChoices(rows);
  const own = room.offers[side];
  const offered = new Set(own.map(card => playing.playingNameKey(card.name)));
  function add(key) {
    if (offered.has(key)) return true;
    const card = choices.get(key);
    if (!card || own.length >= 200) return false;
    own.push({...card,qty:1});
    offered.add(key);
    return true;
  }
  if (selected !== undefined) {
    const names = typeof selected === 'string' ? selected.split('\n') : selected;
    requireState(Array.isArray(names) && names.length > 0 && names.length <= 200);
    const visible = new Set(project(wantedRows,{sharedWantsOnly:true}).cards
      .filter(c=>c.shelf==='wants').map(c=>playing.playingNameKey(c.name)));
    for (const name of names) {
      requireState(typeof name === 'string' && name.length <= 300);
      const key = playing.playingNameKey(name);
      requireState(visible.has(key) && choices.has(key) && add(key),'stock');
    }
  }
  // Only accepting an invitation can prefill requests that weren't selected.
  if (room.requests) room.requests[1-side] = room.requests[1-side].filter(name => {
    const key = playing.playingNameKey(name);
    return accept ? !add(key) : !offered.has(key);
  });
  room.confirmed=[false,false];
}

// Materialize the exact stacks again before committing. A saved offer never
// grants permission to replace a different printing or use cards in decks.
export function materialize(rows, offer) {
  const available = stock(rows);
  return offer.map(c => {
    if (c.external) {
      const {record,...card} = c;
      return card;
    }
    const current = available.get(c.record);
    requireState(current && current.qty >= c.qty && current.name === c.name &&
      current.set === c.set && current.cn === c.cn && current.foil === c.foil &&
      current.condition === c.condition && current.img === c.img, 'stock');
    const item = rows.get(c.record);
    const {record, ...card} = c;
    return {...card, wb:item.border_color === 'white' ? 1 : 0,
      set_name:item.set_name, type_line:item.type_line, colors:item.colors, rarity:item.rarity,
      source:{binder:item.binder || null, condition:c.condition}};
  });
}

export function finish(sync, user, partner, give, receive) {
  sync.library(user.sync_space, sync.probe(user.sync_space), rows => {
    const original = rows.get('trade') || {a:[], b:[]};
    const changes = new Map();
    const save = (key, value) => {
      if (key === 'trade') value = {...original,history:value.history};
      if (value === null) rows.delete(key);
      else rows.set(key,value);
      changes.set(key,value);
    };
    rows.set('trade', {partnerName:partner.username || partner.handle, history:original.history,
      b:give, a:receive.map(({source,...card}) => card)});
    editTrade(rows, {action:'confirm'}, save, null, {project,mergeStack,basic,paired:true});
    return changes;
  });
}

export function groupTrade(db, sync, me, friend, body, notify, printing) {
  const pair = [me.id,friend.id].sort();
  const side = me.id === pair[0] ? 0 : 1;
  const action = body.action || 'view';
  return sync.transaction(() => {
    const row = db.prepare('SELECT * FROM friend_trades WHERE first=? AND second=?').get(...pair);
    let room = row && JSON.parse(row.data);
    let created = false;
    const result = () => ({
      id:room.id, revision:room.revision, state:room.state, incoming:side !== room.sender,
      confirmed:room.confirmed[side], partnerConfirmed:room.confirmed[1-side],
      requested:room.requests?.[side] || [], asked:room.requests?.[1-side] || [],
      give:room.offers[side], receive:room.offers[1-side].map(({record,...c})=>c),
    });
    if (action === 'request' || action === 'offer') {
      const existing = room && ['pending','active'].includes(room.state);
      if (!existing) {
        created = true;
        room = {id:randomUUID(),revision:0,state:'pending',sender:side,confirmed:[false,false],offers:[[],[]]};
      }
      if (action === 'offer') {
        requireState(body.offerNames !== undefined);
        requireState(existing ? room.id === body.room && room.revision === Number(body.revision) &&
          (room.state==='active' || room.sender===side) : !body.room);
        offerByName(room,side,sync.library(me.sync_space,-1).rows,body.offerNames,
          sync.library(friend.sync_space,-1).rows,false);
      } else if (body.want) {
        // Only acceptance can prefill an offer. Later requests stay manual.
        requireState(typeof body.want === 'string');
        const key = playing.playingNameKey(body.want);
        const wanted = project(sync.library(me.sync_space,-1).rows).cards
          .find(c=>c.shelf==='wants' && playing.playingNameKey(c.name)===key);
        requireState(wanted && [...stock(sync.library(friend.sync_space,-1).rows).values()]
          .some(c=>playing.playingNameKey(c.name)===key),'stock');
        room.requests ||= [[],[]];
        const mine = room.requests[side];
        if (mine.includes(wanted.name) || room.offers[1-side].some(c=>playing.playingNameKey(c.name)===key))
          return {room:result()};
        requireState(mine.length < 200);
        mine.push(wanted.name);
        room.confirmed=[false,false];
      } else if (existing) return {room:result()};
    } else {
      requireState(room && room.id === body.room);
      if (action === 'view') return {room:result()};
      requireState(['pending','active'].includes(room.state));
      if (action === 'stock' && room.state === 'active')
        return {room:result(),stock:[...stock(sync.library(me.sync_space,-1).rows).values()]};
      requireState(Number(body.revision) === room.revision);
      if (action === 'dismiss') {
        const list=room.requests?.[body.direction==='asked'?1-side:side];
        requireState(list?.includes(body.name));
        list.splice(list.indexOf(body.name),1);
        room.confirmed=[false,false];
      } else if (action === 'cancel') {
        // Keep the notice separate from the room. Starting another trade replaces that row.
        const declined = room.state==='pending' && room.sender!==side;
        db.prepare('INSERT INTO trade_cancellations(room,recipient,actor,declined,stamp) VALUES(?,?,?,?,?)')
          .run(room.id,friend.id,me.id,Number(declined),Date.now());
        db.prepare(`DELETE FROM trade_cancellations WHERE room IN
          (SELECT room FROM trade_cancellations WHERE recipient=? ORDER BY stamp DESC LIMIT -1 OFFSET 20)`).run(friend.id);
        room.state='cancelled';
      } else if (action === 'accept') {
        requireState(room.state==='pending' && room.sender!==side);
        if (room.requests?.[1-side]?.length || body.offerNames !== undefined)
          offerByName(room,side,sync.library(me.sync_space,-1).rows,body.offerNames,
            body.offerNames !== undefined ? sync.library(friend.sync_space,-1).rows : null,true);
        room.state='active';
      } else {
        requireState(room.state==='active');
        const own=room.offers[side];
        if (action === 'add' || action === 'remove' || action === 'printing') {
          const index=own.findIndex(c=>c.record===body.record);
          if (action === 'remove') {
            requireState(index>=0);
            if (--own[index].qty===0) own.splice(index,1);
          } else {
            const replacing=action==='printing';
            const original=own[index];
            if (replacing) requireState(original && Boolean(original.external)===Boolean(printing),'stock');
            let item;
            if (printing) {
              const foil = body.foil === 'true' || body.foil === true;
              requireState(!basic(printing) && (!printing.finishes?.length ||
                printing.finishes.includes(foil ? 'foil' : 'nonfoil')), 'stock');
              item = {external:true,record:'external:'+randomUUID(),name:printing.name,set:printing.set,
                cn:printing.collector_number,foil,condition:'NM',set_name:printing.set_name,
                type_line:printing.type_line,colors:printing.colors,rarity:printing.rarity,
                eur:Number(printing.prices?.[foil?'eur_foil':'eur']) || null,
                img:printing.image_uris?.normal || printing.card_faces?.[0]?.image_uris?.normal};
              requireState(index<0 || replacing);
            } else if (!replacing && original?.external) item = original;
            else item=stock(sync.library(me.sync_space,-1).rows).get(replacing?body.target:body.record);
            if (replacing) {
              requireState(item && playing.playingNameKey(item.name)===playing.playingNameKey(original.name),'stock');
              requireState(!own.some((c,i)=>i!==index && c.record===item.record),'stock');
            }
            const qty=replacing ? original.qty : (original?.qty || 0)+1;
            requireState(item && (item.external || qty<=item.qty) && qty<=10000 && (index>=0 || own.length<200),'stock');
            if (index<0) own.push({...item,qty});
            else own[index]={...item,qty};
            if (room.requests) room.requests[1-side]=room.requests[1-side].filter(name=>
              playing.playingNameKey(name)!==playing.playingNameKey(item.name));
          }
          room.confirmed=[false,false];
        } else if (action === 'withdraw') room.confirmed[side]=false;
        else {
          requireState(action==='confirm' && room.offers.some(list=>list.length) &&
            !room.requests?.some(list=>list.length));
          room.confirmed[side]=true;
          if (room.confirmed[1-side]) {
            const give=materialize(sync.library(me.sync_space,-1).rows,own);
            const take=materialize(sync.library(friend.sync_space,-1).rows,room.offers[1-side]);
            finish(sync,me,friend,give,take);
            finish(sync,friend,me,take,give);
            room.state='completed';
          }
        }
      }
    }
    room.revision++;
    if (created) room.requestedAt = Date.now();
    db.prepare('INSERT OR REPLACE INTO friend_trades(first,second,data) VALUES(?,?,?)')
      .run(...pair,JSON.stringify(room));
    if (created) notify(friend.id,'trades',{tradeId:room.id,body:(me.username || me.handle)+' invited you to trade.'});
    return {room:result()};
  });
}
