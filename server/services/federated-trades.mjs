import { randomUUID } from 'node:crypto';
import { failure, largeResponseLimit } from './federation-transport.mjs';
import { fields } from './federated-comments.mjs';
import { peerBinders } from './federated-binders.mjs';
import { printingId } from './playgroup.mjs';
import { applyTrade, head, isId, live, makeTrade, nameKey, outgoing, peerWants, receiveCards,
  requireThat, sameCards, sides, spareLines, step, tradeCard, validateAction, validateCopy, wanted } from './peer-trade-rules.mjs';

const encode=JSON.stringify;
const address=e=>({actor:e.home,handle:e.peer,requestId:e.id});
const eligible=(caps,key)=>!!caps?.includes('friends-v1') && caps.includes(key);
const parse=s=>typeof s==='string'?JSON.parse(s):s;
const name=e=>e.nickname || e.name || 'Deckhand player';
const message=(peer,prev,t,home)=>{
  if(!prev)return peer+(t.counterOf?' made a counteroffer.':' sent a trade request.');
  if(t.finished.some(f=>f!==home && !prev.finished.includes(f)))return peer+' finished their side of the trade.';
  if(prev.state!==t.state)return peer+' '+({
    accepted:'accepted your trade.',cancelled:'cancelled the trade.',withdrawn:'withdrew the trade request.',
    countered:'responded with a counteroffer.',declined:'declined the trade.',done:'finished the trade.',
  })[t.state];
  if(!sameCards(prev,t))return peer+' removed a card from the trade.';
};

export function peerTrades(db,{sync,wire,player,push,catalog,limit}){
  db.exec(`
    CREATE TABLE IF NOT EXISTS peer_wants_opt_out(
      account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS peer_trades(
      id TEXT PRIMARY KEY, edge TEXT NOT NULL REFERENCES peer_edges(id) ON DELETE CASCADE,
      account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      lead INTEGER NOT NULL, state TEXT NOT NULL, changed INTEGER NOT NULL, data TEXT NOT NULL,
      applied INTEGER NOT NULL DEFAULT 0, error TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS peer_trade_list ON peer_trades(edge,changed DESC);
    CREATE TABLE IF NOT EXISTS peer_trade_actions(
      event TEXT PRIMARY KEY, trade TEXT NOT NULL REFERENCES peer_trades(id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS peer_trade_queue(
      seq INTEGER PRIMARY KEY AUTOINCREMENT, edge TEXT NOT NULL REFERENCES peer_edges(id) ON DELETE CASCADE,
      trade TEXT NOT NULL REFERENCES peer_trades(id) ON DELETE CASCADE, data TEXT NOT NULL,
      plan TEXT, due INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE INDEX IF NOT EXISTS peer_trade_order ON peer_trade_queue(edge,seq);
    CREATE INDEX IF NOT EXISTS peer_trade_pending ON peer_trade_queue(trade);
    CREATE TABLE IF NOT EXISTS peer_trade_messages(
      sequence INTEGER PRIMARY KEY REFERENCES playgroup_inbox(id) ON DELETE CASCADE, body TEXT NOT NULL
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS close_peer_trades AFTER UPDATE OF state ON peer_edges WHEN NEW.state='removed'
    BEGIN
      DELETE FROM peer_trade_queue WHERE edge=NEW.id;
      UPDATE peer_trades SET state=CASE state WHEN 'open' THEN 'withdrawn' ELSE 'cancelled' END,
        data=json_set(data,'$.state',CASE state WHEN 'open' THEN 'withdrawn' ELSE 'cancelled' END,
        '$.revision',json_extract(data,'$.revision')+1,'$.updatedAt',unixepoch()*1000)
        WHERE edge=NEW.id AND state IN ('open','accepted');
    END;
  `);
  const run=(s,...a)=>db.prepare(s).run(...a);
  const one=(s,...a)=>db.prepare(s).get(...a);
  const all=(s,...a)=>db.prepare(s).all(...a);
  const current=id=>one(`SELECT e.*,n.nickname FROM peer_edges e LEFT JOIN peer_nicknames n ON n.edge=e.id
    WHERE e.id=? AND e.state='accepted'`,id);
  const rows=user=>sync.library(user.sync_space,-1).rows;
  // The old peer_wants_sharing table recorded opt-ins only. Both those
  // accounts and accounts without a row now share by default.
  const shared=id=>!one('SELECT 1 FROM peer_wants_opt_out WHERE account=?',id);
  const get=(e,id)=>one('SELECT * FROM peer_trades WHERE edge=? AND id=?',e.id,id);
  const pending=id=>one('SELECT * FROM peer_trade_queue WHERE trade=? ORDER BY seq LIMIT 1',id);
  const save=(t,error=null)=>run('UPDATE peer_trades SET data=?,state=?,changed=?,error=? WHERE id=?',encode(t),t.state,Date.now(),error,t.tradeId);
  function insert(e,user,t,lead){
    requireThat(!one('SELECT 1 FROM peer_trades WHERE id=?',t.tradeId),404);
    requireThat(one("SELECT count(*) AS n FROM peer_trades WHERE edge=? AND lead=? AND state='open'",e.id,+lead).n<10,429);
    run('INSERT INTO peer_trades(id,edge,account,lead,state,changed,data) VALUES(?,?,?,?,?,?,?)',
      t.tradeId,e.id,user.id,+lead,t.state,Date.now(),encode(t));
  }
  function queue(e,data,plan=null){
    requireThat(Buffer.byteLength(encode(data))<=65536);
    run('INSERT INTO peer_trade_queue(edge,trade,data,plan) VALUES(?,?,?,?)',
      e.id,data.tradeId||data.trade.tradeId,encode(data),plan && encode(plan));
  }
  function notify(e,user,prev,t){
    const text=message(name(e),prev,t,e.home);
    if(!text)return;
    const {stamp}=one(`INSERT INTO social_events VALUES(?,'trades',?) ON CONFLICT(recipient,kind)
      DO UPDATE SET stamp=max(stamp+1,excluded.stamp) RETURNING stamp`,user.id,Date.now());
    const {lastInsertRowid:seq}=run(`INSERT INTO playgroup_inbox(recipient,peer,kind,stamp,room)
      VALUES(?,?,'trades',?,?)`,user.id,e.peer,stamp,t.tradeId);
    run('INSERT INTO peer_trade_messages VALUES(?,?)',seq,text);
    // Never block a signed response on binder lookup or on phone delivery.
    setImmediate(async()=>{
      if(stopped || !current(e.id) || !one('SELECT 1 FROM peer_trade_messages WHERE sequence=?',seq))return;
      let body=text;
      try{
        if(!prev && wanted(rows(user)).length && eligible(await wire.capabilities(),'binders-v1')){
          const {peerCards}=await binders(e,user);
          const names=[...new Set(peerCards.filter(c=>c.needed).map(c=>c.name))];
          if(names.length)body+=' Has cards on your Wants · '+names.slice(0,3).join(', ')+(names.length>3?'…':'');
        }
        if(stopped || !current(e.id))return;
        if(!prev && get(e,t.tradeId)?.state!=='open')return;
        run('UPDATE peer_trade_messages SET body=? WHERE sequence=?',body,seq);
        await push(user.id,'trades',{tradeId:t.tradeId,body});
      }catch{if(!stopped && current(e.id))push(user.id,'trades',{tradeId:t.tradeId,body:text});}
    });
  }
  function apply(user,e,t,plan){
    applyTrade(sync,user,name(e),t,e.home,plan);
    run('UPDATE peer_trades SET applied=1,error=NULL WHERE id=?',t.tradeId);
  }
  // Accept updates only to our own proposals. No update, even a signed one,
  // authorizes a collection write without the player's matching finish intent.
  function adopt(e,user,t,own=false){
    requireThat(isId(t?.tradeId));
    const r=get(e,t.tradeId);
    requireThat(r && !r.lead,404);
    const before=parse(r.data);
    if(!validateCopy(t,before))return before;
    const q=pending(t.tradeId);
    const finishing=t.finished.includes(e.home) && !r.applied;
    if(finishing)requireThat(q?.plan && sameCards(before,t));
    save(t);
    if(finishing){
      // A player can edit their stock while a finish travels. Roll back only
      // the library edit and surface a retry if that stock is no longer spare.
      db.exec('SAVEPOINT trade_stock');
      try{apply(user,e,t,parse(q.plan));db.exec('RELEASE trade_stock');}
      catch{
        db.exec('ROLLBACK TO trade_stock; RELEASE trade_stock');
        run("UPDATE peer_trades SET error='stock' WHERE id=?",t.tradeId);
      }
    }
    if(!own || t.finished.includes(e.peer) && !before.finished.includes(e.peer))notify(e,user,before,t);
    return t;
  }
  function receive(path,d,e,user){
    if(path==='/players/wants'){
      requireThat(fields(d,...head));
      requireThat(shared(user.id),404);
      const list=wanted(rows(user),true).filter(c=>c.name.length<=250 && c.qty>=1 && c.qty<=1e9);
      return {complete:list.length<=2000,cards:list.slice(0,2000).map(c=>({
        name:c.name,scryfallId:printingId(c.printing)?.toLowerCase()||null,quantity:c.qty}))};
    }
    if(path==='/players/trades'){
      requireThat(fields(d,...head));
      const trades=[];
      let n=32;
      for(const row of db.prepare('SELECT data FROM peer_trades WHERE edge=? AND lead=1 ORDER BY changed DESC LIMIT 100').iterate(e.id)){
        n+=Buffer.byteLength(row.data)+1;
        if(n>largeResponseLimit)break;
        trades.push(parse(row.data));
      }
      return {trades};
    }
    return sync.transaction(()=>{
      if(path==='/players/trade-update'){
        requireThat(fields(d,...head,'trade'));
        const {tradeId,revision}=adopt(e,user,d.trade);
        return {tradeId,revision};
      }
      validateAction(d);
      const r=get(e,d.tradeId);
      requireThat(!r || r.lead,404);
      const before=r && parse(r.data);
      const replay=one('SELECT trade FROM peer_trade_actions WHERE event=?',d.eventId);
      if(replay){
        requireThat(replay.trade===d.tradeId && before,404);
        return {trade:before};
      }
      let trade;
      if(d.op==='propose'){
        if(r)throw Object.assign(failure(409),{trade:before});
        trade=makeTrade(d);
        insert(e,user,trade,true);
      }else{
        requireThat(r,404);
        trade=step(before,e.peer,d.op,d);
        save(trade);
      }
      run('INSERT INTO peer_trade_actions VALUES(?,?)',d.eventId,d.tradeId);
      notify(e,user,before,trade);
      return {trade};
    });
  }

  let stopped=false;
  const running=new Map(), polled=new Map();
  async function deliver(id){
    for(let i=0;i<10 && !stopped;i++){
      const e=current(id), q=one('SELECT * FROM peer_trade_queue WHERE edge=? ORDER BY seq LIMIT 1',id);
      if(!e || !q || q.due>Date.now())return;
      const d=parse(q.data);
      const drop=()=>run('DELETE FROM peer_trade_queue WHERE seq=?',q.seq);
      const valid=()=>!stopped && current(id) && one('SELECT 1 FROM peer_trade_queue WHERE seq=?',q.seq);
      try{
        const caps=await wire.capabilities();
        if(!valid())return;
        if(!eligible(caps,'trades-v1'))throw failure(503);
        const result=await wire.call(d.trade?'/players/trade-update':'/players/trade',d);
        if(!valid())return;
        sync.transaction(()=>{
          if(d.trade){
            requireThat(result?.tradeId===q.trade && Number.isSafeInteger(result.revision) && result.revision>=d.trade.revision,502);
          }else{
            requireThat(result?.trade?.tradeId===q.trade,502);
            const t=adopt(e,player(e.home),result.trade,d.op!=='propose');
            requireThat(d.op!=='finish' || t.finished.includes(e.home),502);
          }
          drop();
        });
      }catch(err){
        if(!valid())return;
        if(err.status===409 && err.trade?.tradeId===q.trade && !d.trade){
          try{
            sync.transaction(()=>{
              const before=parse(get(e,q.trade).data);
              const t=adopt(e,player(e.home),err.trade);
              drop();
              if(d.op==='finish' && t.state==='accepted' && !t.finished.includes(e.home) &&
                t.revision>d.revision && sameCards(before,t)){
                queue(e,{...d,eventId:randomUUID(),revision:t.revision},parse(q.plan));
              }else if(d.op!=='propose' && !t.finished.includes(e.home) && live(t)){
                run("UPDATE peer_trades SET error='changed' WHERE id=?",q.trade);
              }
            });
            continue;
          }catch{ /* Invalid conflict data cannot change a local trade. */ }
        }
        if([400,403,404,409].includes(err.status) && !err.trade){
          sync.transaction(()=>{
            drop();
            const t=parse(get(e,q.trade).data);
            // A withdrawal can overtake a proposal that never reached the peer.
            // There is nothing to exchange if that trade no longer exists there.
            if(err.status===404 && (d.op==='withdraw' || d.op==='cancel') && live(t) &&
                !t.finished.length && d.revision===t.revision)save(step(t,e.home,d.op,d));
            else if(d.op==='propose' && t.state==='open')save({...t,state:'cancelled'},'refused');
            else run("UPDATE peer_trades SET error='refused' WHERE id=?",q.trade);
          });
          continue;
        }
        const ms=Math.max(err.retry||0,Math.min(3600000,5000*2**Math.min(q.tries,10)));
        run('UPDATE peer_trade_queue SET tries=tries+1,due=? WHERE seq=?',Date.now()+ms,q.seq);
        return;
      }
    }
  }
  function flush(id){
    if(!id){
      for(const row of all(`SELECT edge FROM peer_trade_queue WHERE seq IN
          (SELECT min(seq) FROM peer_trade_queue GROUP BY edge) AND due<=? ORDER BY seq LIMIT 8`,Date.now()))flush(row.edge);
      for(const [key,until] of polled)if(until<Date.now())polled.delete(key);
      return;
    }
    if(!running.has(id))running.set(id,deliver(id).catch(()=>console.warn('Trade delivery deferred')).finally(()=>running.delete(id)));
    return running.get(id);
  }
  async function refresh(e,user){
    if(polled.get(e.id)>Date.now() || !one("SELECT 1 FROM peer_trades WHERE edge=? AND lead=0 AND state IN ('open','accepted')",e.id))return;
    polled.set(e.id,Date.now()+60000);
    try{
      if(!eligible(await wire.capabilities(),'trades-v1') || stopped || !current(e.id))return;
      const result=await wire.call('/players/trades',address(e));
      if(stopped || !current(e.id) || !Array.isArray(result?.trades) || result.trades.length>100)return;
      for(const t of result.trades){
        if(!isId(t?.tradeId)|| pending(t.tradeId) || !get(e,t.tradeId))continue;
        sync.transaction(()=>adopt(e,user,t));
      }
    }catch{ /* The local copy stays browsable while the other server is down. */ }
  }

  async function binders(e,user,selected){
    const base=address(e);
    const list=peerBinders(await wire.call('/players/binders',base)).binders;
    requireThat(!selected || list.some(b=>b.id===selected),404);
    requireThat(!stopped && current(e.id),403);
    const needs=new Set(wanted(rows(user)).map(c=>nameKey(c.name)));
    const peerCards=[];
    let complete=true;
    // Keep requests bounded. Every other binder can be opened individually.
    const sources=selected?list.filter(b=>b.id===selected):list.slice(0,4);
    if(!selected && list.length>sources.length)complete=false;
    for(const b of sources){
      requireThat(!stopped && current(e.id),403);
      try{
        const page=peerBinders(await wire.call('/players/binder',{...base,binderId:b.id}),b.id);
        complete=complete && page.complete;
        for(const c of page.binderCards){
          if(peerCards.length>=2000){complete=false;break;}
          peerCards.push({...tradeCard(c),needed:needs.has(nameKey(c.name))});
        }
      }catch{complete=false;}
      if(peerCards.length>=2000){complete=false;break;}
    }
    return {peerCards,tradeBinders:list,complete};
  }
  async function wants(e,user){
    const data=await wire.call('/players/wants',address(e));
    const cards=peerWants(data);
    requireThat(!stopped && current(e.id),403);
    const spare=new Set(spareLines(rows(user)).map(c=>nameKey(c.name)));
    return {wantLists:[],complete:data.complete,wants:cards.map(c=>({name:c.name,qty:c.quantity,
      printing:c.scryfallId||'name:'+c.name,foil:false,available:spare.has(nameKey(c.name))}))};
  }
  async function catalogFor(e,user,caps,binder){
    const browse=eligible(caps,'binders-v1') ? binders(e,user,binder).catch(()=>({complete:false})) : {};
    const wish=eligible(caps,'wants-v1') ? wants(e,user).catch(()=>null) : null;
    const [remote,wishes]=await Promise.all([browse,wish]);
    requireThat(!stopped && current(e.id),403);
    const needed=new Set(wishes?.wants.map(c=>nameKey(c.name)));
    return {...remote,tradeStock:spareLines(rows(user)).map(c=>({...c,needed:needed.has(nameKey(c.name))})),
      tradeOnline:eligible(caps,'trades-v1')};
  }

  function view(e){
    const list=all(`SELECT t.*,(SELECT coalesce(json_extract(q.data,'$.op'),'update') FROM peer_trade_queue q WHERE q.trade=t.id
      ORDER BY seq LIMIT 1) AS sending FROM peer_trades t WHERE edge=? AND
      (state IN ('open','accepted') OR (state='done' AND applied=0) OR id IN
        (SELECT id FROM peer_trades WHERE edge=? AND changed>? AND state NOT IN ('open','accepted')
          ORDER BY changed DESC LIMIT 20)) ORDER BY changed DESC`,e.id,e.id,Date.now()-14*86400000);
    return {peerOffers:list.map(row=>{
      const t=parse(row.data);
      return {...t,incoming:!!row.lead,applied:!!row.applied,sending:row.sending,error:row.error};
    })};
  }
  // Existing local trade rooms and these per-offer revisions use different
  // actions. Summaries are enough for Playgroup, prompts and the trade tabs.
  function summaries(e){
    const rooms=all(`SELECT t.* FROM peer_trades t WHERE edge=? AND applied=0 AND state IN ('open','accepted','done')
      AND NOT EXISTS (SELECT 1 FROM peer_trade_queue q WHERE q.trade=t.id AND json_extract(q.data,'$.op') IN ('withdraw','cancel'))
      ORDER BY changed DESC`,e.id).map(r=>{
      const t=parse(r.data), {give,receive}=sides(t,e.home);
      const sum=l=>l.reduce((n,c)=>n+c.quantity,0);
      return {id:r.id,revision:t.revision,handle:e.peer,name:name(e),requestId:e.id,remote:true,
        incoming:!!r.lead,state:t.state==='open'?'pending':'active',requestedAt:t.createdAt,
        giveCount:sum(give),receiveCount:sum(receive),differenceCents:null};
    });
    const active=rooms.filter(room=>room.state==='active');
    if(active.length>1){
      const combined={...active[0]};
      for(const row of active.slice(1)){
        combined.giveCount+=row.giveCount;
        combined.receiveCount+=row.receiveCount;
        combined.revision+=row.revision;
      }
      return [combined,...rooms.filter(r=>r.state==='pending')];
    }
    return rooms;
  }

  async function local(user,e,input){
    const action=input.action||'view';
    requireThat(e && e.id===input.requestId && e.state==='accepted',403);
    requireThat(limit('peer-trade:'+user.id,120),429);
    if(input.op==='wants' || action==='catalog' || action==='matches'){
      requireThat(limit('peer-stock:'+user.id,30),429);
      const caps=await wire.capabilities();
      requireThat(!stopped && current(e.id),403);
      if(input.op==='wants'){
        requireThat(eligible(caps,'wants-v1'),503);
        return wants(e,user);
      }
      if(action==='matches'){
        if(!eligible(caps,'binders-v1') || !wanted(rows(user)).length)return {peerCards:[]};
        const {peerCards,complete}=await binders(e,user);
        requireThat(!stopped && current(e.id),403);
        return {complete,peerCards:peerCards.filter(c=>c.needed).slice(0,20)};
      }
      return catalogFor(e,user,caps,input.binder);
    }
    if(action==='view'){
      await flush(e.id);
      if(!stopped && current(e.id))await refresh(e,user);
      requireThat(!stopped && current(e.id),403);
      return view(e);
    }
    requireThat(['propose','accept','decline','withdraw','counter','remove','cancel','finish'].includes(action));
    const propose=['propose','counter'].includes(action);
    let next;
    if(propose){
      requireThat(limit('peer-offer:'+user.id,30),429);
      const caps=await wire.capabilities();
      requireThat(!caps || eligible(caps,'trades-v1'),503);
      const decode=v=>{try{return parse(v);}catch{throw failure(400);}};
      next={...address(e),op:'propose',tradeId:randomUUID(),eventId:randomUUID(),counterOf:action==='counter'?input.room:null,
        want:decode(input.want),give:decode(input.give),note:input.note||''};
      validateAction(next);
    }
    const change={revision:Number(input.revision),...(action==='remove'?{line:Number(input.line),side:input.side}:{})};
    let plan;
    if(action==='finish'){
      const r=isId(input.room) && get(e,input.room);
      requireThat(r,404);
      if(r.applied)return view(e);
      const t=parse(r.data);
      requireThat(t.revision===change.revision && !pending(r.id) && ['accepted','done'].includes(t.state),409);
      const {give,receive}=sides(t,e.home);
      outgoing(rows(user),give);
      plan=await receiveCards(receive,catalog);
    }
    requireThat(!stopped && current(e.id),403);
    sync.transaction(()=>{
      if(next)outgoing(rows(user),next.give);
      if(action!=='propose'){
        requireThat(isId(input.room));
        const r=get(e,input.room);
        requireThat(r,404);
        const t=parse(r.data);
        if(action==='finish' && r.applied)return;
        requireThat(t.revision===change.revision,409);
        const queued=pending(r.id);
        if(queued){
          // A cancellation can supersede an unsent proposal or line removal.
          // Keep authoritative updates in order and never displace a finish.
          const prior=parse(queued.data);
          const replace=!r.lead && ((action==='withdraw' && prior.op==='propose') ||
            (action==='cancel' && prior.op==='remove'));
          requireThat(replace || (r.lead && action==='cancel' && prior.trade),409);
          if(replace)run('DELETE FROM peer_trade_queue WHERE seq=?',queued.seq);
        }
        if(action==='finish' && t.finished.includes(e.home))return apply(user,e,t,plan);
        const updated=step(t,e.home,action,change);
        if(action==='accept' || action==='finish')outgoing(rows(user),sides(t,e.home).give);
        if(r.lead){
          save(updated);
          if(action==='finish')apply(user,e,updated,plan);
          queue(e,{...address(e),trade:updated});
        }else{
          const d={...address(e),tradeId:r.id,op:action,eventId:randomUUID(),...change};
          validateAction(d);
          queue(e,d,plan);
        }
      }
      if(next){
        insert(e,user,makeTrade(next),false);
        queue(e,next);
      }
    });
    await flush(e.id);
    requireThat(!stopped && current(e.id),403);
    return view(e);
  }
  function sharing(user,value){
    // Older clients can still change this preference. Keep opt-outs across restarts.
    requireThat(['true','false'].includes(value));
    if(value==='false')run('INSERT OR IGNORE INTO peer_wants_opt_out VALUES(?)',user.id);
    else run('DELETE FROM peer_wants_opt_out WHERE account=?',user.id);
    return {sharePeerWants:shared(user.id)};
  }
  const alerts=id=>all(`SELECT n.stamp,n.room,m.body,e.peer AS handle,e.name,e.id AS requestId FROM peer_trade_messages m
    JOIN playgroup_inbox n ON m.sequence=n.id JOIN peer_trades t ON n.room=t.id
    JOIN peer_edges e ON t.edge=e.id AND e.state='accepted'
    WHERE n.recipient=? ORDER BY n.id DESC LIMIT 20`,id);
  return {receive,local,shared,sharing,summaries,alerts,flush,stop:()=>{stopped=true;}};
}
