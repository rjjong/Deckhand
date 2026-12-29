import { validDeckId } from './federation-decks.mjs';
import { fields, validArt, validTime } from './federated-comments.mjs';
import { failure } from './federation-transport.mjs';
import { printingId } from './playgroup.mjs';

const label=(s,n)=>typeof s==='string' && s.trim() && Array.from(s).length<=n && !/[\x00-\x1f\x7f]/.test(s);
const positive=n=>Number.isSafeInteger(n) && n>0;
const validSet=s=>typeof s==='string' && /^[a-z0-9]{2,8}$/.test(s);

// Use only explicitly shared binder records and physical copies assigned to
// them. Never serialize the synced collection rows or their private metadata.
export function sharedBinders(db,space,id) {
  const groups=new Map();
  for(const record of db.prepare(`SELECT record_key,value,changed_at FROM sync_records
    WHERE code_hash=? AND record_key GLOB 'binder:*' AND value IS NOT NULL
      AND (? IS NULL OR record_key=?) AND json_type(value,'$.friendsVisible')='true'`)
    .iterate(space,id??null,id??null)){
    const b=JSON.parse(record.value);
    if(!validDeckId(record.record_key))continue;
    const updated=[b.updatedAt,b.createdAt,record.changed_at].filter(validTime);
    const group={id:record.record_key,name:label(b.name,80)?b.name:'Binder',quantity:0,
      artworkId:printingId(b.coverArt?.image || b.coverArt?.key)?.toLowerCase() || null,updatedAt:updated.length?Math.max(...updated):null};
    groups.set(group.id,group);
  }
  if(!groups.size)return id?null:{binders:[]};
  const cards=new Map();
  for(const {value,changed_at} of db.prepare(`SELECT value,changed_at FROM sync_records WHERE code_hash=?
    AND record_key GLOB 'collection-item:*' AND value IS NOT NULL
    AND 'binder:'||json_extract(value,'$.binder') IN (SELECT value FROM json_each(?))`)
    .iterate(space,JSON.stringify([...groups.keys()]))){
    const c=JSON.parse(value);
    const b=groups.get('binder:'+c.binder);
    if(!b || !label(c.name,250) || !positive(c.qty??1))continue;
    b.quantity+=c.qty??1;
    if(validTime(changed_at) && (b.updatedAt===null || changed_at>b.updatedAt))b.updatedAt=changed_at;
    if(!id)continue;
    const set=String(c.set||'').toLowerCase(),cn=String(c.cn??'');
    const card={name:c.name,set:validSet(set)?set:null,collectorNumber:label(cn,16)?cn:null,
      scryfallId:(printingId(c.img)||printingId(c.id))?.toLowerCase() || null,
      foil:!!c.foil || !!c.etched || ['etched','foil'].includes(c.finish)};
    const key=JSON.stringify(card);
    if(!cards.has(key))cards.set(key,{...card,quantity:0});
    cards.get(key).quantity+=c.qty??1;
  }
  if(!id)return {binders:[...groups.values()].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)||a.id.localeCompare(b.id)).slice(0,80)};
  return {id,name:groups.get(id).name,complete:cards.size<=2000,
    cards:[...cards.values()].sort((a,b)=>a.name.localeCompare(b.name)).slice(0,2000)};
}

export function peerBinders(data,id) {
  if(!id){
    if(!fields(data,'binders') || !Array.isArray(data.binders) || data.binders.length>80)throw failure(502);
    const seen=new Set();
    return {binders:data.binders.map(b=>{
      if(!fields(b,'id','name','quantity','artworkId','updatedAt') || !validDeckId(b.id) ||
        seen.has(b.id) || !label(b.name,80) || !validArt(b.artworkId) ||
        (b.updatedAt!==null && !validTime(b.updatedAt)) || !(b.quantity===0 || positive(b.quantity)))throw failure(502);
      seen.add(b.id);
      return {id:b.id,name:b.name,qty:b.quantity,coverId:b.artworkId};
    })};
  }
  if(!fields(data,'id','name','complete','cards') || data.id!==id || !label(data.name,80) ||
    typeof data.complete!=='boolean'|| !Array.isArray(data.cards) || data.cards.length>2000)throw failure(502);
  return {complete:data.complete,binderCards:data.cards.map(c=>{
    if(!fields(c,'name','set','collectorNumber','scryfallId','foil','quantity') || !label(c.name,250) ||
       (c.set!==null && !validSet(c.set)) || (c.collectorNumber!==null && !label(c.collectorNumber,16)) ||
       !validArt(c.scryfallId) || typeof c.foil!=='boolean' || !positive(c.quantity))throw failure(502);
    return {name:c.name,printing:c.scryfallId || 'name:'+c.name,set:c.set,cn:c.collectorNumber,qty:c.quantity,foil:c.foil,listIds:[id]};
  })};
}
