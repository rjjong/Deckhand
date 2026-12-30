import boosterSizes from '../../shared/booster-sizes.cjs';
import { randomInt, randomUUID } from 'node:crypto';
import { deckFormats } from './library.mjs';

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
  check(['draft','sealed','constructed'].includes(kind));
  const art=input.art===''?null:input.art??null;
  check(art===null || (typeof art==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(art)));
  const common={
    kind, name:label(input.name), location:input.location?label(input.location,100):'',
    startAt:number(input.startAt||now,0,now+2*365*86400000),
    capacity:number(input.capacity??8,2,16), guests:input.guests!==false,
  };
  if(kind==='constructed'){
    const {format,mode}=input;
    check(deckFormats.has(format),'Choose a constructed format.');
    check(mode==='casual'||mode==='professional','Choose Casual or Professional.');
    Object.assign(common,{format,mode,ghosting:false});
    // Older clients omit the banner when editing unrelated settings.
    if(art)common.art=art.toLowerCase();
    if(mode==='casual')return common;
    if(format==='commander')common.bracket=number(input.bracket,1,5);
  }
  const tournament={
    roundMinutes:number(input.roundMinutes??50,1,180), rounds:number(input.rounds??0,0,10),
    bestOf:usesPods(common)?1:input.bestOf??3, confirm:input.confirm!==false,
  };
  check([1,3].includes(tournament.bestOf),'Choose best of one or three.');
  if(kind==='constructed')return {...common,...tournament};
  const draft=kind==='draft';
  const setCode=input.setCode||'';
  check(typeof setCode==='string' && /^[a-z0-9]{0,10}$/.test(setCode));
  return { ...common,...tournament, setName:label(input.setName||'Mixed sets'),setCode,art,
    ghosting:input.ghosting===true,
    packs:number(input.packs??(draft?3:6),1,12), size:number(input.size??boosterSizes[setCode]??14,5,24),
    pickTimer:draft && input.pickTimer===true, autoReady:input.autoReady!==false,
    review:number(input.review??60,0,300),
    buildMinutes:number(input.buildMinutes??(draft?30:50),1,180) };
}
function usesPods(e){
  return e.kind==='constructed' && ['commander','paupercommander','predh'].includes(e.format);
}
const atTable=m=>m.pod||[m.a,m.b].filter(Boolean);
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
const pickSeconds=left=>[0,0,5,5,5,10,10,15,20,20,25,25,30,35,40,40][left]??40;
// Before seating, estimate automatic rounds at capacity. Untimed drafts
// reserve ten minutes per booster. Players can edit this in their calendar.
export function calendarEnd(e){
  if(e.mode==='casual')return e.startAt;
  const rounds=e.rounds || Math.ceil(Math.log2(e.capacity));
  let seconds=60*((e.buildMinutes||0)+rounds*e.roundMinutes);
  if(e.kind==='draft'){
    if(e.pickTimer){
      for(let left=e.size;left>=2;left--)seconds+=e.packs*pickSeconds(left);
      seconds+=(e.packs-1)*e.review;
    }else seconds+=e.packs*600;
  }
  return e.startAt+seconds*1000;
}
function pick(e,now){
  e.ready=[];
  e.phase='pick';
  clock(e,now,e.pickTimer?pickSeconds(e.size-e.pick+1):0);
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
export function startEvent(e,now,announce) {
  if(e.mode==='casual'){
    check(e.phase==='lobby','The event already started.',409);
    e.phase='casual';
    return;
  }
  const count=playing(e).length;
  check(e.phase==='lobby' && count>=2 && count<=e.capacity,'At least two players must join.',409);
  if(e.bracket)check(playing(e).every(p=>p.bracket===e.bracket),'Players must confirm the required bracket first.',409);
  e.seats=seatOrder(e);
  e.totalRounds=e.rounds || Math.ceil(Math.log2(count));
  if(e.kind==='constructed')return pairRound(e,now,announce);
  if(e.kind==='draft')e.phase='seating';
  else if(playing(e).some(p=>p.ghost)){e.phase='opening';e.pack=1;}
  else build(e,now);
}
export function standings(e) {
  const rows=new Map(e.seats.map(id=>[id,{id,pts:0,w:0,l:0,d:0,games:0,gp:0,opponents:[],bye:false}]));
  for(const round of e.matches)for(const m of round){
    if(!m.result) continue;
    if(m.pod){
      for(const id of m.pod){
        const row=rows.get(id);
        row.opponents.push(...m.pod.filter(other=>other!==id));
        row.games++;
        if(m.result.winner===id){row.w++;row.pts+=3;row.gp+=3;}
        else if(m.result.winner==='draw'){row.d++;row.pts++;row.gp++;}
        else row.l++;
      }
      continue;
    }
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
// Keep pods close in size. Five players can play together instead of
// splitting off a two-player table. Within a score group favor new opponents.
function commanderPods(pool){
  const pods=[];
  for(let n=pool.length===5?1:Math.ceil(pool.length/4);n>0;n--){
    const size=Math.ceil(pool.length/n);
    const pod=[pool.shift()];
    while(pod.length<size){
      const cost=p=>pod.reduce((sum,q)=>sum+Math.abs(p.pts-q.pts)*10+
        p.opponents.filter(id=>id===q.id).length,0);
      const player=pool.reduce((a,b)=>cost(a)<=cost(b)?a:b);
      pod.push(player);
      pool.splice(pool.indexOf(player),1);
    }
    const ids=pod.map(p=>p.id);
    pods.push({...table(ids[0],ids[1]),pod:ids});
  }
  return pods;
}
export function nextRound(e,now){
  const first=e.phase==='lobby' && e.mode==='professional' && !e.matches.length;
  check((first || ['build','round'].includes(e.phase)) && e.matches.length<e.totalRounds);
  check(!e.matches.at(-1)?.some(m=>!m.result),'Confirm all results first.',409);
  const players=playing(e);
  check(players.length>=2,'At least two players are needed.');
  const pool=standings(e).filter(x=>players.some(p=>p.id===x.id));
  e.matches.push(usesPods(e)?commanderPods(pool):swissPairs(e,pool));
  e.phase='round';
  clock(e,now,e.roundMinutes*60);
}
function swissPairs(e,pool){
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
  return pairs;
}
function pairRound(e,now,announce){
  nextRound(e,now);
  e.matches.at(-1).forEach((m,i)=>{
    for(const seat of atTable(m)){
      const opponents=atTable(m).filter(id=>id!==seat).map(id=>nameOf(e,id));
      announce(seat,'round','Round '+e.matches.length+' · '+(opponents.length
        ?'Table '+(i+1)+' vs '+opponents.join(', '):'You have a bye.'));
    }
  });
}
export function play(e,input,me,host,now,announce){
  const {op}=input;
  if(e.mode==='casual'){
    check(host,'Only the organizer can change the event.',403);
    if(op==='start')return startEvent(e,now);
    check(op==='finish' && ['lobby','casual'].includes(e.phase),'Casual events have no tournament controls.',409);
    e.phase='done';
    return;
  }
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
    check(m && m.b && (host || (current && !m.result && atTable(m).includes(me.id))),'Only this table can report a result.',403);
    check(e.phase==='round','Results are locked after the event ends.',409);
    if(op==='confirm'){
      check(m.proposed && (host || m.proposed.by!==me.id) && m.proposed.token===input.token,'The score has changed.',409);
      m.result=m.pod?{winner:m.proposed.winner}:{a:m.proposed.a,b:m.proposed.b,d:m.proposed.d};
      m.proposed=null;
    }else{
      let result;
      if(m.pod){
        check(input.winner==='draw'||m.pod.includes(input.winner),'Choose a player at this table or a draw.');
        result={winner:input.winner};
      }else{
        const needed=(e.bestOf+1)/2;
        result={a:number(input.a,0,needed),b:number(input.b,0,needed),d:number(input.d??0,0,9)};
        check(Math.min(result.a,result.b)<needed,'Check the game scores.');
      }
      const opponents=atTable(m).filter(id=>id!==me.id && !e.players.find(p=>p.id===id).guest);
      if(!host && e.confirm && opponents.length){
        m.proposed={...result,by:me.id,token:randomUUID()};
        for(const id of opponents)announce(id,'result',nameOf(e,me.id)+' submitted a score. Please confirm it.');
        return;
      }
      m.result=result;
      m.proposed=null;
    }
    return;
  }
  check(host,'Only the organizer can change the event.',403);
  switch(op){
    case 'start':return startEvent(e,now,announce);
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
    case 'round':return pairRound(e,now,announce);
    case 'swap': {
      check(e.kind!=='constructed','Deckhand assigns these tables.');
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
      check(p && e.phase==='round' && e.matches.at(-1).some(m=>m.result && atTable(m).includes(p.id)),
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
