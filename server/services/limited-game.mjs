import boosterSizes from '../../shared/booster-sizes.cjs';
import { randomInt, randomUUID } from 'node:crypto';

export function check(value, message='Invalid event request', status=400) {
  if (!value) throw Object.assign(new Error(message), { status });
}
export function number(value,min,max) {
  check(Number.isSafeInteger(value) && value>=min && value<=max);
  return value;
}
export function label(value, max=64) {
  check(typeof value==='string' && value.trim() && value.length<=max && !/[\x00-\x1f]/.test(value));
  return value.trim();
}
export function settings(input,now) {
  const {kind}=input;
  check(kind==='draft'||kind==='sealed');
  const draft=kind==='draft';
  check([1,3].includes(input.bestOf??3),'Choose best of one or three.');
  const setCode=input.setCode||'';
  check(typeof setCode==='string' && /^[a-z0-9]{0,10}$/.test(setCode));
  const art=input.art || null;
  check(!art || (typeof art==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(art)));
  return { kind, name:label(input.name), setName:label(input.setName||'Mixed sets'),setCode,art,
    location:input.location?label(input.location,100):'', startAt:number(input.startAt||now,0,now+2*365*86400000),
    capacity:number(input.capacity??8,2,16), guests:input.guests!==false, ghosting:input.ghosting===true,
    packs:number(input.packs??(draft?3:6),1,12), size:number(input.size??boosterSizes[setCode]??14,5,24),
    pickTimer:draft && input.pickTimer===true, autoReady:input.autoReady!==false,
    review:number(input.review??60,0,300),
    buildMinutes:number(input.buildMinutes??(draft?30:50),1,180),
    roundMinutes:number(input.roundMinutes??50,1,180), rounds:number(input.rounds??0,0,10),
    bestOf:input.bestOf??3, confirm:input.confirm!==false };
}
export const playing=e=>e.players.filter(p=>p.status==='in' && !p.dropped);
export const nameOf=(e,id)=>e.players.find(p=>p.id===id)?.name || 'Guest';
export function packsRecorded(e) {
  // Honor boosters already recorded before the switch from photos to card lists.
  return playing(e).every(p=>!p.ghost || Array.from({length:e.kind==='draft'?e.pack:e.packs},
    (_,n)=>p.archive?.some(entry=>entry.pack===n+1) || p.photos.some(entry=>entry.pack===n+1)).every(Boolean));
}
function seatOrder(e){
  const seats=playing(e).map(p=>p.id);
  for(let i=seats.length-1;i>0;i--){
    const j=randomInt(i+1);
    [seats[i],seats[j]]=[seats[j],seats[i]];
  }
  return seats;
}
function clock(e,now,seconds=0){
  e.ends=seconds?now+seconds*1000:0;
  e.remaining=0;
}
function build(e,now){
  e.phase='build';
  e.ready=[];
  clock(e,now,e.buildMinutes*60);
}
function pick(e,now){
  e.ready=[];
  e.phase='pick';
  const left=e.size-e.pick+1;
  const seconds=[0,0,5,5,5,10,10,15,20,20,25,25,30,35,40,40][left]??40;
  clock(e,now,e.pickTimer?seconds:0);
}
function nextPack(e,now){
  if(e.pack>=e.packs)return build(e,now);
  e.phase='opening';
  e.pack++;
  e.pick=0;
  clock(e,now);
}
export function advance(e,now){
  switch(e.phase){
    case 'seating': return nextPack(e,now);
    case 'opening':
      check(packsRecorded(e),'Every ghost player must record all cards in each opened booster first.',409);
      if(e.kind==='sealed')return build(e,now);
      e.pick=1;
      return pick(e,now);
    case 'pick':
      if(e.pickTimer && e.pick<e.size-1){e.pick++;return pick(e,now);}
      e.ready=[];
      if(e.pickTimer && e.review && e.pack<e.packs){
        e.phase='review';
        return clock(e,now,e.review);
      }
      return nextPack(e,now);
    case 'review':return nextPack(e,now);
    default:check(false,'This phase has already ended.',409);
  }
}
// Derive expired picks from their deadlines even after a restart. Never start
// a new booster before the organizer releases the table.
export function catchUp(e,now){
  let changed=false;
  while(['pick','review'].includes(e.phase) && e.ends && e.ends<=now){
    advance(e,e.ends);
    changed=true;
  }
  return changed;
}
export function startEvent(e,now) {
  const count=playing(e).length;
  check(e.phase==='lobby' && count>=2 && count<=e.capacity,'At least two players must join.',409);
  e.seats=seatOrder(e);
  e.totalRounds=e.rounds || Math.ceil(Math.log2(count));
  if(e.kind==='draft')e.phase='seating';
  else if(playing(e).some(p=>p.ghost)){e.phase='opening';e.pack=1;}
  else build(e,now);
}
export function standings(e) {
  const rows=new Map(e.seats.map(id=>[id,{id,pts:0,w:0,l:0,d:0,games:0,gp:0,opponents:[],bye:false}]));
  for(const round of e.matches)for(const m of round){
    if(!m.result) continue;
    const {a,b,d}=m.result;
    for(const [id,opp,won,lost] of [[m.a,m.b,a,b],[m.b,m.a,b,a]]){
      if(!id)continue;
      const row=rows.get(id);
      if(won>lost){ row.w++;row.pts+=3; }
      else if(won<lost)row.l++;
      else {row.d++;row.pts++;}
      row.gp+=won*3+d;
      row.games+=won+lost+d;
      if(opp)row.opponents.push(opp);
      else row.bye=true;
    }
  }
  for(const r of rows.values()){
    r.mwp=Math.max(.33,r.pts/(3*(r.w+r.l+r.d||1)));
    r.gwp=Math.max(.33,r.gp/(3*(r.games||1)));
  }
  for(const r of rows.values()){
    const average=k=>r.opponents.reduce((sum,id)=>sum+rows.get(id)[k],0)/(r.opponents.length||1);
    r.omw=average('mwp');r.ogw=average('gwp');
  }
  return [...rows.values()].sort((a,b)=>b.pts-a.pts || b.omw-a.omw || b.gwp-a.gwp || b.ogw-a.ogw);
}
function table(a,b,needed){
  return {id:randomUUID(),a,b,extra:0,
    result:b?null:{a:needed,b:0,d:0},proposed:null};
}
export function nextRound(e,now){
  check(['build','round'].includes(e.phase) && e.matches.length<e.totalRounds);
  check(!e.matches.at(-1)?.some(m=>!m.result),'Confirm all results first.',409);
  const players=playing(e);
  check(players.length>=2,'At least two players are needed.');
  const pool=standings(e).filter(x=>players.some(p=>p.id===x.id));
  const pairs=[];
  if(pool.length%2){
    const bye=pool.findLast(x=>!x.bye)||pool.at(-1);
    pool.splice(pool.indexOf(bye),1);
    pairs.push(table(bye.id,null,(e.bestOf+1)/2));
  }
  if(!e.matches.length){
    const half=pool.length/2;
    for(let i=0;i<half;i++)pairs.push(table(pool[i].id,pool[i+half].id));
  } else {
    // At most 16 seats. Minimize rematches first, then pair close scores.
    const cache=new Map();
    function pair(list){
      if(!list.length)return {cost:0,pairs:[]};
      const key=list.map(p=>p.id).join(',');
      if(cache.has(key))return cache.get(key);
      const [a,...rest]=list;
      let best;
      for(const b of rest){
        const tail=pair(rest.filter(p=>p!==b));
        const cost=tail.cost+(a.opponents.includes(b.id)?1000:0)+Math.abs(a.pts-b.pts);
        if(!best || best.cost>cost) best={cost,pairs:[[a.id,b.id],...tail.pairs]};
        if(!cost)break;
      }
      cache.set(key,best);
      return best;
    }
    for(const [a,b] of pair(pool).pairs)pairs.push(table(a,b));
  }
  e.matches.push(pairs);
  e.phase='round';
  clock(e,now,e.roundMinutes*60);
}
export function play(e,input,me,host,now,announce){
  const {op}=input;
  if(op==='ready'){
    check(e.phase==='pick' && e.pickTimer && e.ends && playing(e).includes(me) && !me.guest);
    check(input.pack===e.pack && input.pick===e.pick,'The next pick has started.',409);
    e.ready=e.ready.filter(id=>id!==me.id);
    if(input.ready===true)e.ready.push(me.id);
    const connected=playing(e).filter(p=>!p.guest);
    // A guest has no phone. Only the organizer can call an early pass for the table in that case.
    if(e.autoReady && playing(e).length===connected.length && connected.every(p=>e.ready.includes(p.id)))advance(e,now);
    return;
  }
  if(op==='score' || op==='confirm'){
    const m=e.matches.flat().find(m=>m.id===input.match);
    const current=e.matches.at(-1)?.includes(m);
    check(m && m.b && (host || (current && !m.result && [m.a,m.b].includes(me.id))),'Only this table can report a result.',403);
    check(e.phase==='round','Results are locked after the event ends.',409);
    if(op==='confirm'){
      check(m.proposed && (host || m.proposed.by!==me.id) && m.proposed.token===input.token,'The score has changed.',409);
      m.result={a:m.proposed.a,b:m.proposed.b,d:m.proposed.d};
      m.proposed=null;
    }else{
      const needed=(e.bestOf+1)/2;
      const result={a:number(input.a,0,needed),b:number(input.b,0,needed),d:number(input.d??0,0,9)};
      check(Math.min(result.a,result.b)<needed,'Check the game scores.');
      const opponent=m.a===me.id?m.b:m.a;
      if(!host && e.confirm && !e.players.find(p=>p.id===opponent).guest){
        m.proposed={...result,by:me.id,token:randomUUID()};
        announce(opponent,'result',nameOf(e,me.id)+' submitted a score. Please confirm it.');
        return;
      }
      m.result=result;
      m.proposed=null;
    }
    return;
  }
  check(host,'Only the organizer can change the event.',403);
  switch(op){
    case 'start':return startEvent(e,now);
    case 'next':return advance(e,now);
    case 'pause':
      check(e.ends>now && ['pick','review','build','round'].includes(e.phase));
      e.remaining=e.ends-now;e.ends=0;return;
    case 'resume':
      check(e.remaining>0);
      e.ends=now+e.remaining;e.remaining=0;return;
    case 'extend': {
      check(e.ends || e.remaining);
      const ms=number(input.minutes,1,30)*60000;
      if(input.match){
        const m=e.matches.at(-1)?.find(m=>m.id===input.match);
        check(e.phase==='round' && m?.b && !m.result);
        m.extra=e.remaining?m.extra+ms:Math.max(now-e.ends,m.extra)+ms;
      }else if(e.remaining)e.remaining+=ms;
      else e.ends=Math.max(now,e.ends)+ms;
      return;
    }
    case 'round':
      nextRound(e,now);
      e.matches.at(-1).forEach(({a,b},i)=>{
        for(const [seat,other] of [[a,b],[b,a]])if(seat)announce(seat,'round',
          'Round '+e.matches.length+' · '+(other?'Table '+(i+1)+' vs '+nameOf(e,other):'You have a bye.'));
      });
      return;
    case 'swap': {
      const current=e.matches.at(-1);
      const x=current?.find(m=>m.a===input.first || m.b===input.first);
      const y=current?.find(m=>m.a===input.second || m.b===input.second);
      check(e.phase==='round' && input.first && input.second && x && y && x!==y &&
        ![x,y].some(m=>m.b && (m.result || m.proposed)),'Select two different unreported tables.');
      x[x.a===input.first?'a':'b']=input.second;
      y[y.a===input.second?'a':'b']=input.first;
      for(const m of [x,y]){
        m.id=randomUUID();
        for(const id of [m.a,m.b])if(id)announce(id,'round','Your table assignment has changed.');
      }
      return;
    }
    case 'drop': {
      const p=playing(e).find(p=>p.id===input.seat);
      check(p && e.phase==='round' && e.matches.at(-1).some(m=>m.result && [m.a,m.b].includes(p.id)),
        'Record the current match first.');
      p.dropped=true;
      return;
    }
    case 'finish':
      check(['round','build'].includes(e.phase) && !e.matches.at(-1)?.some(m=>!m.result),'Confirm all results first.');
      e.phase='done';clock(e,now);return;
    default:check(false);
  }
}
