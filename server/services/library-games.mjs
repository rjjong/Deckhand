import { randomUUID } from 'node:crypto';

const dungeons = { lmp:'Lost Mine of Phandelver', toa:'Tomb of Annihilation', dmm:'Dungeon of the Mad Mage', uc:'Undercity' };
const counters = { commander:'Tax', energy:'Energy', experience:'XP', storm:'Storm',
  manaW:'W', manaU:'U', manaB:'B', manaR:'R', manaG:'G', manaC:'C' };
const alternateLayouts = new Set(['4m','6e','6m','7m','8e']);
function tableLayout(count, id) {
  return alternateLayouts.has(id) && Number(id[0]) === count ? id : layouts[count];
}
const layouts = [null,null,'2f','3t','4q','5q','6q','7q','8q'];
const kinds = { life:'Life', damage:'Commander', poison:'Poison', monarch:'Monarch', initiative:'Initiative', dungeon:'Dungeon' };
const keyFor = (map, value) => Object.keys(map).find(key=>map[key]===value);
const integer = (x, fallback=0) => Number.isSafeInteger(x) && Math.abs(x)<=1000000 ? x : fallback;
function check(value) {
  if (!value) throw Object.assign(new Error('game'),{status:422});
}
function score(p,count) {
  const dungeon = Object.hasOwn(dungeons,p.dg?.id) ? dungeons[p.dg.id] : null;
  const room = dungeon && typeof p.dg.room==='string' ? p.dg.room : null;
  return { life:integer(p.life), poison:integer(p.poison), monarch:!!p.monarch, initiative:!!p.initiative,
    damage:Object.fromEntries(Array.from({length:count},(_,i)=>[i,integer(p.dmg?.[i])]).filter(([,n])=>n)),
    dungeon:room ? dungeon : null, room, finished:Object.fromEntries(Object.entries(dungeons).map(([id,name])=>[name,integer(p.dgDone?.[id])])) };
}

// Rewind supported changes from actual totals. Web history can be truncated
// or have a different starting life, so a replay from 40 would lose state.
function restore({t,d}) {
  const count = d.players.length;
  const seat = i=>Number.isInteger(i) && i>=0 && i<count;
  const initial=d.players.map(p=>score(p,count));
  const events=[];
  const tracked=new Set();
  for(const entry of (Array.isArray(d.history) ? d.history : []).slice(0,500)){
    if(!seat(entry?.player) || !Object.hasOwn(kinds,entry.type))continue;
    const player=entry.player, p=initial[player], kind=kinds[entry.type];
    const amount=integer(entry.delta);
    if(kind==='Dungeon')continue; // Resume the current room even after history truncation.
    if(kind==='Monarch' || kind==='Initiative'){
      if(!tracked.has(entry.type)) {
        if(entry.active!==false ? !p[entry.type] : initial.some(row=>row[entry.type]))continue;
        for(const row of initial)row[entry.type]=false;
        tracked.add(entry.type);
      }
      events.push({player,kind,amount:entry.active===false ? -1 : 1});
      continue;
    }
    if(!amount) continue;
    if(kind==='Life')p.life-=amount;
    if(kind==='Poison')p.poison-=amount;
    if(kind==='Commander'){
      if(!seat(entry.from))continue;
      p.life+=amount;
      p.damage[entry.from]=(p.damage[entry.from]||0)-amount;
    }
    events.push({player,kind,amount,from:kind==='Commander' ? entry.from : -1});
  }
  const enabled=d.players.map(p=>Object.fromEntries(Object.entries(counters)
    .filter(([key])=>p.counters?.[key]?.enabled)
    .map(([key,label])=>[label,integer(p.counters[key].value)*(key==='commander'?2:1)])));
  const start=integer(d.androidStart) || (initial.every(p=>p.life===initial[0].life) ? initial[0].life : 40);
  return {names:d.players.map((p,i)=>String(p.name||'Player '+(i+1)).slice(0,48)),initial,start,
    layout:tableLayout(count,d.layout),started:t,events:events.reverse(),counters:{...enabled},active:seat(d.turnIdx)?d.turnIdx:0,
    turnNum:Math.max(1,integer(d.turnNum)),turnSince:0, elapsed:d.settings?.turnTimer ? Math.max(1,Number(d.turnElapsedMs)||0) : 0,
    format:typeof d.androidFormat==='string' ? d.androidFormat : null};
}
export function gameList(rows) {
  return [...rows].filter(([key,g])=>key.startsWith('saved-game:') && Array.isArray(g?.d?.players)
    && layouts[g.d.players.length] && g.d.players.every(p=>p && typeof p==='object'))
    .map(([,g])=>g).sort((a,b)=>b.t-a.t).slice(0,10).map(restore);
}

export function saveGame(input,save) {
  const {players,events,active,start}=input;
  check(Array.isArray(players) && players.length>=2 && players.length<=8);
  const count=players.length;
  const seat=i=>Number.isInteger(i) && i>=0 && i<count;
  check(seat(active) && integer(start)===start && Array.isArray(events) && events.length<=500);
  const clean=players.map(p=>{
    check(typeof p?.name==='string' && p.name.length<=48 && integer(p.life)===p.life);
    const id=keyFor(dungeons,p.dungeon);
    return {name:p.name,life:p.life,poison:integer(p.poison),monarch:!!p.monarch,initiative:!!p.initiative,
      dmg:players.map((_,i)=>integer(p.damage?.[i])),defeated:false,defeatMsg:'',
      dg:id && typeof p.room==='string' ? {id,room:p.room.slice(0,80)} : null,dgDone:Object.fromEntries(Object.entries(dungeons).map(([id,name])=>[id,integer(p.finished?.[name])])),
      counters:Object.fromEntries(Object.entries(counters).map(([key,label])=>[key,{
        enabled:p.counters?.[label]!=null,
        value:Math.trunc(integer(p.counters?.[label])/(key==='commander'?2:1)),
      }]))};
  });
  const prior=structuredClone(clean);
  const history=events.slice().reverse().map(e=>{
    const type=keyFor(kinds,e?.kind);
    check(type && seat(e.player));
    const player=e.player,p=prior[player],delta=integer(e.amount);
    if(type==='dungeon')return {player,type,label:String(e.room||''),detail:String(e.dungeon||'')};
    if(type==='monarch'||type==='initiative')return {player,type,active:delta>0};
    if(type==='damage'){
      check(seat(e.from));
      const total=p.dmg[e.from],life=p.life;
      p.dmg[e.from]-=delta;
      p.life+=delta;
      return {type,player,delta,total,life,from:e.from};
    }
    const total=p[type];
    p[type]-=delta;
    return {type,player,delta,total};
  });
  const id='g'+randomUUID();
  const elapsed=Math.max(0,Math.min(86400000,Number(input.elapsed)||0));
  save('saved-game:'+id,{id,t:Date.now(),d:{count,layout:tableLayout(count,input.layout),players:clean,history,
    androidStart:start,androidFormat:String(input.format||'').slice(0,48),turnIdx:active,turnNum:Math.max(1,integer(input.turnNum)),
    startIdx:0,turnElapsedMs:elapsed,settings:{turnTimer:!!input.timer}}});
}
