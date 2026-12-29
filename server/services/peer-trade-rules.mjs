// trades-v1. The recipient's home orders every change. Wire records never
// contain a library key, price, location, condition or personal card notes.
import { failure, uuid } from './federation-transport.mjs';
import { fields, validArt, validTime } from './federated-comments.mjs';
import { printingId } from './playgroup.mjs';
import { stock, materialize, finish } from './group-trade.mjs';
import { basic, project } from './library.mjs';
import playing from '../../shared/playing.cjs';

export const tradePaths=['/players/trades','/players/trade','/players/trade-update','/players/wants'];
export const head=['actor','handle','requestId'];
export const live=t=>t.state==='open'||t.state==='accepted';
export const isId=s=>typeof s==='string' && uuid.test(s);
export const requireThat=(ok,status=400)=>{if(!ok)throw failure(status);};
const whole=(n,max)=>Number.isInteger(n) && n>=1 && n<=max;
const label=(s,n)=>typeof s==='string' && s.trim() && s.length<=n && !/[\x00-\x1f\x7f]/.test(s);
const validSet=s=>typeof s==='string' && /^[a-z0-9]{2,8}$/.test(s);
const validLine=c=>fields(c,'name','set','collectorNumber','scryfallId','foil','quantity') &&
  label(c.name,250) && (c.set===null || validSet(c.set)) &&
  (c.collectorNumber===null || label(c.collectorNumber,16)) && validArt(c.scryfallId) &&
  typeof c.foil==='boolean' && whole(c.quantity,99);
const lines=l=>Array.isArray(l) && l.length<=60 && l.every(validLine);
const offer=t=>lines(t.give) && lines(t.want) && typeof t.note==='string' && t.note.length<=500 &&
  (t.counterOf===null || isId(t.counterOf));
const states=['open','accepted','withdrawn','declined','countered','cancelled','done'];
const validRevision=n=>whole(n,1e9);
const removal=d=>['give','want'].includes(d.side) && Number.isInteger(d.line) && d.line>=0 && d.line<60;

export function validateAction(d) {
  const keys=[...head,'op','eventId','tradeId'];
  requireThat(isId(d.tradeId) && isId(d.eventId));
  if(d.op==='propose'){
    requireThat(fields(d,...keys,'counterOf','give','want','note') && offer(d) && d.give.length+d.want.length);
    // Leave room for both identities, timestamps and the update envelope.
    requireThat(Buffer.byteLength(JSON.stringify({actor:d.handle,handle:d.actor,requestId:d.requestId,
      trade:makeTrade(d)}))+128<=65536);
  }else{
    requireThat(validRevision(d.revision) && (d.op==='remove' ?
      fields(d,...keys,'revision','side','line') && removal(d) :
      ['withdraw','finish','cancel'].includes(d.op) && fields(d,...keys,'revision')));
  }
}
export function makeTrade({actor:from,handle:to,tradeId,counterOf,give,want,note}){
  const time=Date.now();
  return {tradeId,counterOf,from,to,state:'open',revision:1,give,want,note,finished:[],createdAt:time,updatedAt:time};
}
export function step(t,actor,op,change={}){
  const check=ok=>{if(!ok)throw Object.assign(failure(409),{trade:t});};
  check([t.from,t.to].includes(actor) && t.revision===change.revision);
  const next=patch=>({...t,...patch,revision:t.revision+1,updatedAt:Date.now()});
  if(op==='withdraw'){
    check(actor===t.from && t.state==='open');
    return next({state:'withdrawn'});
  }
  if(['accept','decline','counter'].includes(op)){
    check(actor===t.to && t.state==='open');
    return next({state:{accept:'accepted',decline:'declined',counter:'countered'}[op]});
  }
  check(t.state==='accepted');
  if(op==='finish'){
    check(!t.finished.includes(actor));
    const finished=t.finished.concat(actor);
    return next({finished,state:finished.length===2?'done':'accepted'});
  }
  check(!t.finished.length);
  if(op==='cancel')return next({state:'cancelled'});
  check(op==='remove' && removal(change) && t[change.side][change.line]);
  const left=t[change.side].filter((_,i)=>i!==change.line);
  return next({[change.side]:left,state:left.length===0 && t.give.length+t.want.length===1?'cancelled':'accepted'});
}
const key=c=>JSON.stringify([c.name,c.set,c.collectorNumber,c.scryfallId,c.foil,c.quantity]);
export const sameCards=(t,b)=>['want','give'].every(s=>t[s].length===b[s].length && t[s].every((c,i)=>key(c)===key(b[s][i])));
export function validateCopy(t,old){
  requireThat(fields(t,'from','to','tradeId','counterOf','want','give','note','state','revision','finished','updatedAt','createdAt') &&
    isId(t.tradeId) && validRevision(t.revision) && offer(t) && validTime(t.createdAt) && validTime(t.updatedAt) &&
    states.includes(t.state) && Array.isArray(t.finished) && t.finished.every(f=>f===t.from||f===t.to) &&
    new Set(t.finished).size===t.finished.length && (t.state==='done'?t.finished.length===2:
      t.state==='accepted'?t.finished.length<=1:!t.finished.length) && (t.give.length+t.want.length||t.state==='cancelled'));
  requireThat(old && t.from===old.from && t.to===old.to && t.tradeId===old.tradeId,404);
  if(t.revision<=old.revision || !live(old))return false;
  // A higher revision cannot authorize a different offer. Only complete lines
  // can disappear, in order, and neither side can edit after a finish.
  requireThat(t.note===old.note && t.counterOf===old.counterOf &&
    old.finished.every(f=>t.finished.includes(f)) && (!old.finished.length || sameCards(t,old)) &&
    (old.state!=='accepted' || ['accepted','cancelled','done'].includes(t.state)) && t.state!=='open');
  for(const s of ['want','give']){
    let i=0;
    for(const c of t[s]){
      while(i<old[s].length && key(old[s][i])!==key(c))i++;
      requireThat(i++<old[s].length);
    }
  }
  return true;
}

export const nameKey=playing.playingNameKey;
export function tradeCard(c){
  const set=String(c.set||'').toLowerCase(),num=String(c.cn??'');
  return {name:c.name,set:validSet(set)?set:null,collectorNumber:label(num,16)?num:null,
    scryfallId:(printingId(c.img)||printingId(c.printing))?.toLowerCase()||null,foil:!!c.foil,quantity:Math.min(99,c.qty)};
}
export function spareLines(rows){
  const cards=new Map();
  for(const c of stock(rows).values()){
    const line=tradeCard(c);
    if(!validLine(line))continue;
    const k=key({...line,quantity:1});
    if(cards.has(k))line.quantity=Math.min(99,line.quantity+cards.get(k).quantity);
    cards.set(k,line);
  }
  return [...cards.values()];
}
export function wanted(rows,shared=false){
  if(shared){
    // Project only explicit Wants. A missing copy or proxy from a private deck
    // must not leak via All Wants, even if its owner enabled sharing.
    rows=new Map([...rows].filter(([k])=>!k.startsWith('deck:')));
  }
  return project(rows,{sharedWantsOnly:shared}).cards.filter(c=>c.shelf==='wants');
}
export function peerWants(value){
  requireThat(fields(value,'complete','cards') && typeof value.complete==='boolean' &&
    Array.isArray(value.cards) && value.cards.length<=2000 && value.cards.every(c=>
      fields(c,'name','quantity','scryfallId') && label(c.name,250) && validArt(c.scryfallId) && whole(c.quantity,1e9)),502);
  return value.cards;
}

// Re-check current spare quantities across all stacks, including repeated
// lines. Never silently substitute another set, finish or ambiguous printing.
export function outgoing(rows,lines){
  const spare=[...stock(rows).values()], chosen=[];
  for(const line of lines){
    const matches=spare.filter(c=>{
      const a=tradeCard(c);
      return c.qty>0 && nameKey(a.name)===nameKey(line.name) && a.foil===line.foil &&
        (!line.set || a.set===line.set) && (!line.collectorNumber || a.collectorNumber===line.collectorNumber) &&
        (!line.scryfallId || a.scryfallId===line.scryfallId || (!a.scryfallId && line.set && line.collectorNumber));
    });
    requireThat(new Set(matches.map(c=>key({...tradeCard(c),quantity:1}))).size===1,422);
    let qty=line.quantity;
    for(const c of matches){
      const take=Math.min(c.qty,qty);
      chosen.push({...c,qty:take});
      qty-=take;
      c.qty-=take;
      if(!qty)break;
    }
    requireThat(!qty,422);
  }
  return materialize(rows,chosen);
}
export const sides=(t,home)=>t.from===home?{give:t.give,receive:t.want}:{give:t.want,receive:t.give};
export function applyTrade(sync,user,name,t,home,receive){
  requireThat(receive && t.finished.includes(home),409);
  const give=outgoing(sync.library(user.sync_space,-1).rows,sides(t,home).give);
  finish(sync,user,{username:name},give,receive);
}

// Incoming library metadata is taken from our own catalog lookup. No image
// URLs, prices or condition data from the peer are accepted.
export async function receiveCards(lines,catalog){
  if(!lines.length)return [];
  const identifiers=lines.map(c=>c.scryfallId?{id:c.scryfallId}:c.set && c.collectorNumber?
    {set:c.set,collector_number:c.collectorNumber}:{name:c.name});
  const result=await catalog.request('/cards/collection',{method:'POST',body:{identifiers}}).catch(()=>null);
  requireThat(result?.status===200 && Array.isArray(result.json?.data),503);
  return lines.map(c=>{
    const card=result.json.data.find(x=>nameKey(x.name)===nameKey(c.name) &&
      (!c.scryfallId || x.id===c.scryfallId) && (!c.set || x.set===c.set) &&
      (!c.collectorNumber || x.collector_number===c.collectorNumber));
    requireThat(card && !basic(card) && (!card.games || card.games.includes('paper')) &&
      (!card.finishes?.length || card.finishes.includes(c.foil?'foil':'nonfoil') || c.foil && card.finishes.includes('etched')),422);
    const img=card.image_uris?.normal || card.card_faces?.[0]?.image_uris?.normal;
    return {name:card.name,set:card.set,cn:card.collector_number,qty:c.quantity,foil:c.foil,
      condition:'NM',set_name:card.set_name,type_line:card.type_line,colors:card.colors,rarity:card.rarity,
      wb:card.border_color==='white'?1:0,eur:Number(card.prices?.[c.foil?'eur_foil':'eur'])||null,img};
  });
}
