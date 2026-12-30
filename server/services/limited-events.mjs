import { normalizeUsername } from './accounts.mjs';
import { randomBoosterPrinting } from '../scanner/booster-pools.mjs';
import { randomInt, randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import { check, label, settings, playing, packsRecorded, catchUp, standings, play, calendarEnd } from './limited-game.mjs';

const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code=()=>Array.from({length:8},()=>alphabet[randomInt(alphabet.length)]).join('');
const complete=e=>e.phase==='done'||e.phase==='cancelled';
const due=e=>['pick','review'].includes(e.phase)?e.ends:0;
const json=value=>JSON.stringify(value);
function player(person,status,guest=false){
  return {id:randomUUID(),name:person.username||person.handle,handle:person.handle,status,guest,ghost:false,dropped:false,returned:false,archive:[],photos:[]};
}

// Resolve each printing once. Preserve ordering, duplicates, finishes and enough
// metadata to reconcile returns even if a printing later leaves the catalog.
async function resolveBooster(input,catalog) {
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  check(input.every(card=>typeof card?.id==='string' && uuid.test(card.id) &&
    (card.foil===undefined || typeof card.foil==='boolean')),'Invalid card printing.');
  const identifiers=[...new Set(input.map(c=>c.id))].map(id=>({id}));
  const result=await catalog.request('/cards/collection',{method:'POST',body:{identifiers}})
    .catch(()=>null);
  check(result?.status===200 && Array.isArray(result.json?.data),'Card lookup unavailable. Try saving again.',503);
  const printings=new Map(result.json.data.map(card=>[card.id,card]));
  return input.map(({id,foil=false},i)=>{
    const card=printings.get(id);
    check(card?.name && (!card.games || card.games.includes('paper')),
      'Choose a paper printing for card '+(i+1)+'.',422);
    const finishes=card.finishes??[];
    const shiny=finishes.includes('foil')||finishes.includes('etched');
    return {id,name:card.name,setName:card.set_name??'',number:card.collector_number??'',
      foil:finishes.length?shiny && (foil || !finishes.includes('nonfoil')):foil};
  });
}

export function createLimitedEvents(db, now=Date.now){
  db.exec(`CREATE TABLE IF NOT EXISTS limited_events(
    code TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    state TEXT NOT NULL, updated INTEGER NOT NULL, due INTEGER NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS events_due ON limited_events(due) WHERE due>0;
    CREATE TABLE IF NOT EXISTS limited_members(
      code TEXT REFERENCES limited_events(code) ON DELETE CASCADE,
      account TEXT REFERENCES accounts(id) ON DELETE CASCADE, seat TEXT NOT NULL,
      PRIMARY KEY(account,code), UNIQUE(code,seat)) STRICT;
    CREATE TABLE IF NOT EXISTS limited_guests(
      code TEXT REFERENCES limited_events(code) ON DELETE CASCADE, guest_hash TEXT NOT NULL,
      seat TEXT NOT NULL, PRIMARY KEY(guest_hash,code), UNIQUE(code,seat)) STRICT;
    CREATE TABLE IF NOT EXISTS limited_hidden_history(
      code TEXT REFERENCES limited_events(code) ON DELETE CASCADE,
      seat TEXT NOT NULL, PRIMARY KEY(code,seat)) STRICT;
    CREATE TABLE IF NOT EXISTS limited_packs(
      code TEXT REFERENCES limited_events(code) ON DELETE CASCADE,
      seat TEXT NOT NULL, pack INTEGER NOT NULL, receipt TEXT UNIQUE NOT NULL,
      cards TEXT NOT NULL, saved_at INTEGER NOT NULL, PRIMARY KEY(code,seat,pack)) STRICT;
    CREATE TABLE IF NOT EXISTS limited_photos(
      id TEXT PRIMARY KEY, code TEXT REFERENCES limited_events(code) ON DELETE CASCADE,
      seat TEXT NOT NULL, data BLOB NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS event_pics ON limited_photos(code,seat);
    CREATE TABLE IF NOT EXISTS limited_notices(
      recipient TEXT REFERENCES accounts(id) ON DELETE CASCADE, stamp INTEGER NOT NULL,
      code TEXT REFERENCES limited_events(code) ON DELETE CASCADE, kind TEXT NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY(recipient,stamp)) STRICT;`);
  const get=(sql,...args)=>db.prepare(sql).get(...args);
  const all=(sql,...args)=>db.prepare(sql).all(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  const members=id=>all('SELECT account,seat FROM limited_members WHERE code=?',id);
  // Keep the guest credential separate from the event JSON shown to players.
  const seatFor=(user,id)=>user.guestHash
    ? get('SELECT seat FROM limited_guests WHERE code=? AND guest_hash=?',id,user.guestHash)?.seat
    : get('SELECT seat FROM limited_members WHERE code=? AND account=?',id,user.id)?.seat;
  function remove(e,p){
    e.players=e.players.filter(other=>other!==p);
    run('DELETE FROM limited_notices WHERE code=? AND recipient=(SELECT account FROM limited_members WHERE code=? AND seat=?)',e.id,e.id,p.id);
    run('DELETE FROM limited_members WHERE code=? AND seat=?',e.id,p.id);
    run('DELETE FROM limited_guests WHERE code=? AND seat=?',e.id,p.id);
  }
  const load=id=>JSON.parse(get('SELECT state FROM limited_events WHERE code=?',id)?.state??'null');
  const person=id=>get('SELECT username,handle FROM accounts JOIN players ON account=id WHERE id=?',id);
  const listeners=new Set();
  function save(e,time){
    e.rev++;
    run('UPDATE limited_events SET state=?,updated=?,due=? WHERE code=?',json(e),time,due(e),e.id);
  }
  function view(e,seat){
    // Backfill older events once, without reordering history or invalidating lobby edits.
    if(e.kind==='constructed' && !e.art){
      e.art=randomBoosterPrinting();
      run('UPDATE limited_events SET state=? WHERE code=?',json(e),e.id);
    }
    const mine=e.players.find(p=>p.id===seat);
    const host=seat===e.host;
    const full=host || mine?.status==='in';
    if(!full) return {id:e.id,rev:e.rev,phase:e.phase,name:e.name,kind:e.kind,art:e.art,
      mode:e.mode,format:e.format,bracket:e.bracket,capacity:e.capacity,roundMinutes:e.roundMinutes,rounds:e.rounds,
      startAt:e.startAt,setName:e.setName,host:e.host,organizer:e.players.find(p=>p.id===e.host)?.name,
      me:seat||'',status:mine?.status||'visitor',guests:e.guests,ghosting:e.ghosting,location:mine?.status==='invited'?e.location:'',
      players:[],matches:[],ready:[],seats:[],standings:[]};
    return {...e, me:seat,status:mine.status,
      calendarEnd:e.phase==='lobby' && mine.status==='in'?calendarEnd(e):undefined,
      openingReady:e.phase==='opening'?packsRecorded(e):undefined,organizer:e.players.find(p=>p.id===e.host)?.name,
      players:e.players.filter(p=>host||p.status==='in'||p.id===e.host)
        .map(p=>({...p,handle:host?p.handle:undefined,
          archive:host||seat===p.id?(p.archive??[]):[],photos:host||seat===p.id?p.photos:[]})),
      standings:standings(e).map(({id,pts,w,l,d})=>({id,pts,w,l,d}))};
  }
  function create(user,input,time){
    const config=settings(input,time);
    if(config.kind==='constructed')config.art??=randomBoosterPrinting();
    const self=player(person(user.id),input.participate===false?'observer':'in');
    if(config.bracket)self.bracket=config.bracket;
    const e={...config,id:code(),host:self.id,players:[self],seats:[],ready:[],matches:[],phase:'lobby',
      ends:0,remaining:0,pack:0,pick:0,totalRounds:0,rev:0};
    run('INSERT INTO limited_events VALUES(?,?,?,?,0)',e.id,user.id,json(e),time);
    run('INSERT INTO limited_members VALUES(?,?,?)',e.id,user.id,self.id);
    return e;
  }
  function packTarget(e,user,input){
    check(e,'Event not found.',404);
    const seat=seatFor(user,e.id);
    const target=e.players.find(p=>p.id===input.seat);
    check(seat && target?.ghost && target.status==='in' &&
      (target.id===seat || (seat===e.host && target.guest)),'Only the ghost player can record this pack.',403);
    check(e.phase==='opening' && Number.isInteger(input.pack) &&
      (e.kind==='draft'?input.pack===e.pack:input.pack>=1 && input.pack<=e.packs),'Pack entry is closed.',409);
    check(!target.photos.some(x=>x.pack===input.pack),'This pack was already recorded.',409);
    check((target.archive?.find(x=>x.pack===input.pack)?.id??'')===(input.replace??''),
      'This pack has changed. Open the saved list before editing.',409);
    check(Array.isArray(input.cards) && input.cards.length===e.size,
      'Record exactly '+e.size+' cards per booster.');
  }
  function process(user,input,time,cards,changed,pushes){
    const {op,id}=input;
    if(op==='list'||op==='clear-history'){
      // Hide history only for the authenticated seat. Never change the event,
      // its revision, the roster, pack receipts or another player's history.
      const records=user.guestHash
        ? all(`SELECT e.state,g.seat FROM limited_guests g JOIN limited_events e ON e.code=g.code
          WHERE g.guest_hash=? AND NOT EXISTS(SELECT 1 FROM limited_hidden_history h
          WHERE h.code=g.code AND h.seat=g.seat) ORDER BY e.updated DESC`,user.guestHash)
        : all(`SELECT e.state,m.seat FROM limited_members m JOIN limited_events e ON e.code=m.code
          WHERE m.account=? AND NOT EXISTS(SELECT 1 FROM limited_hidden_history h
          WHERE h.code=m.code AND h.seat=m.seat) ORDER BY e.updated DESC`,user.id);
      const events=[];
      let cleared=0;
      for(const row of records){
        const e=JSON.parse(row.state);
        if(catchUp(e,time)){save(e,time);changed.add(e.id);}
        const card=view(e,row.seat);
        if(card.status==='declined' || (!['in','observer'].includes(card.status) && e.phase!=='lobby'))continue;
        // The dashboard only needs full active state. Open history on demand.
        if(complete(e)){
          const returns=card.players.some(p=>p.ghost && !p.returned && (p.archive.length || p.photos?.length));
          if(op==='clear-history' && !returns){
            run('INSERT INTO limited_hidden_history VALUES(?,?)',e.id,row.seat);
            cleared++;
            continue;
          }
          card.matches=[];card.standings=[];card.seats=[];
        }
        events.push(card);
      }
      return op==='clear-history'?{events,cleared}:{events};
    }
    const e=op==='create'?create(user,input,time):load(id);
    check(e,'Event not found.',404);
    const links=members(e.id);
    const seat=seatFor(user,e.id);
    const me=e.players.find(p=>p.id===seat);
    const host=seat===e.host;
    const lobby=e.phase==='lobby';
    const target=e.players.find(p=>p.id===input.seat);
    const announce=(to,kind,body)=>{
      const recipient=links.find(r=>r.seat===to)?.account;
      if(!recipient)return;
      const {stamp}=get(`INSERT INTO social_events VALUES(?,'events',?) ON CONFLICT(recipient,kind)
        DO UPDATE SET stamp=max(stamp+1,excluded.stamp) RETURNING stamp`,recipient,time);
      run('DELETE FROM limited_notices WHERE recipient=? AND stamp<?',recipient,time-86400000);
      run('INSERT INTO limited_notices VALUES(?,?,?,?,?)',recipient,stamp,e.id,kind,e.name+' · '+body);
      pushes.set(recipient,{eventCode:e.id,eventKind:kind,body:e.name+' · '+body});
    };
    function acknowledgeBracket(p){
      if(!e.bracket)return;
      check(input.bracket===e.bracket,'Confirm the required Commander bracket.',409);
      p.bracket=e.bracket;
    }
    if(catchUp(e,time)){save(e,time);changed.add(e.id);}
    if(op==='get'){
      check(me || lobby,'Event not found.',404);
      return {event:view(e,seat)};
    }
    if(op==='join'){
      check(lobby && !me,'This event cannot be joined.',409);
      check(e.players.length<32,'This lobby is full.');
      let p;
      if(user.guestHash){
        check(e.guests,'The organizer requires an account for this event.',403);
        const username=normalizeUsername(input.username);
        check(username && username.length<=32,'Enter a name of up to 32 characters without @.');
        const key=name=>name.normalize('NFKC').toLowerCase();
        check(!e.players.some(other=>key(other.name)===key(username)),'That name is taken. Choose another name.',409);
        // Unlike a guest added by the host, this player can tap Ready and confirm scores.
        p=player({username},'requested');
        p.accountless=true;
        run('INSERT INTO limited_guests VALUES(?,?,?)',id,user.guestHash,p.id);
      }else{
        p=player(person(user.id),'requested');
        run('INSERT INTO limited_members VALUES(?,?,?)',id,user.id,p.id);
      }
      acknowledgeBracket(p);
      e.players.push(p);
      announce(e.host,'invite',p.name+' wants to join.');
      save(e,time);changed.add(id);
      return {event:view(e,p.id)};
    }
    check(me,'Event unavailable.',403);
    if(op==='qr'){check(host && lobby,'Organizer only.',403);return {qr:id};}
    if(op==='pack'){
      check(typeof input.receipt==='string');
      const row=get('SELECT seat,cards FROM limited_packs WHERE code=? AND receipt=?',id,input.receipt);
      check(row && (host || row.seat===seat),'Pack unavailable.',404);
      return {cards:JSON.parse(row.cards)};
    }
    if(op==='image'){
      const row=get('SELECT seat,data FROM limited_photos WHERE code=? AND id=?',id,input.photo);
      check(row && (host || row.seat===seat),'Photo unavailable.',404);
      return {image:Buffer.from(row.data).toString('base64')};
    }
    if(!['create','ready','accept','decline','record','ghost','score','confirm'].includes(op))
      check(input.rev===e.rev,'Event changed. Review the latest details and try again.',409);
    const space=()=>check(playing(e).length<e.capacity,'All seats are taken.',409);
    if(op==='create'){
      // The creator is also a member, even when only organizing.
    }else if(op==='accept'||op==='decline'){
      check(lobby && !host && ['in','invited','requested'].includes(me.status));
      if(op==='accept'){
        check(me.status==='invited');space();
        acknowledgeBracket(me);
        me.status='in';me.ghost=e.ghosting && input.ghost===true;
      }else if(user.guestHash)remove(e,me);
      else me.status='declined';
    }else if(op==='bracket'){
      check(lobby && e.bracket && me.status==='in');
      acknowledgeBracket(me);
    }else if(op==='ghost'){
      check(lobby && e.ghosting && target?.status==='in' && ((host && target.guest)||target===me),'Ghosting is locked.',403);
      target.ghost=input.ghost===true;
    }else if(op==='record'){
      // Recheck the phase, actor and previous receipt after the asynchronous catalog lookup.
      packTarget(e,user,input);
      const ref={id:randomUUID(),pack:input.pack};
      run(`INSERT INTO limited_packs(code,seat,pack,receipt,cards,saved_at) VALUES(?,?,?,?,?,?)
        ON CONFLICT(code,seat,pack) DO UPDATE SET receipt=excluded.receipt,cards=excluded.cards,saved_at=excluded.saved_at`,
        id,target.id,input.pack,ref.id,json(cards),time);
      target.archive=(target.archive??[]).filter(x=>x.pack!==input.pack).concat(ref);
    }else if(['invite','guest','approve','remove','settings'].includes(op)){
      check(host && lobby,'Organizer only.',403);
      if(op==='settings'){
        const config=settings(input,time);
        check(config.kind===e.kind && config.capacity>=playing(e).length);
        check(config.guests||!e.players.some(p=>p.guest||p.accountless),'Remove guest seats first.');
        if(e.kind==='constructed'){
          // Changing the mode or format must clear previously saved tournament rules.
          for(const key of ['bracket','rounds','roundMinutes','bestOf','confirm'])delete e[key];
          for(const p of e.players){
            if(!config.bracket)delete p.bracket;
            else if(p.guest || p===me)p.bracket=config.bracket;
          }
        }
        Object.assign(e,config);
        if(!e.ghosting)for(const p of e.players)p.ghost=false;
      }else if(op==='remove'){
        check(target && target!==me);
        remove(e,target);
      }else if(op==='approve'){
        check(target?.status==='requested');space();
        target.status='in';
        announce(target.id,'invite','You have a seat.');
      }else if(op==='guest'){
        check(e.guests && e.players.length<32);space();
        const p=player({username:label(input.name,32)},'in',true);
        if(e.bracket)p.bracket=e.bracket;
        p.ghost=e.ghosting && input.ghost===true;
        e.players.push(p);
      }else{
        const friend=get(`SELECT account FROM players WHERE handle=? AND EXISTS(
          SELECT 1 FROM friendships WHERE accepted=1 AND ((recipient=account AND sender=?) OR (sender=account AND recipient=?)))`,
          label(input.handle),user.id,user.id);
        check(friend,'Invite a Playgroup friend.',403);
        check(e.players.length<32 && !links.some(l=>l.account===friend.account),'Already invited.',409);
        const p=player(person(friend.account),'invited');
        e.players.push(p);
        run('INSERT INTO limited_members VALUES(?,?,?)',id,friend.account,p.id);
        links.push({account:friend.account,seat:p.id});
        announce(p.id,'invite',me.name+' invited you.');
      }
    }else if(op==='cancel'){
      check(host && !complete(e),'Organizer only.',403);
      e.phase='cancelled';e.ends=0;e.remaining=0;
      for(const p of playing(e))if(p!==me)announce(p.id,'start','The event was cancelled.');
    }else if(op==='transfer'){
      const owner=links.find(l=>l.seat===input.seat)?.account;
      check(host && owner && !target?.dropped && target!==me && target?.status==='in' && !complete(e),'Choose an accepted player.',403);
      e.host=input.seat;
      run('UPDATE limited_events SET owner=? WHERE code=?',owner,id);
      announce(e.host,'start','You are now the organizer.');
    }else if(op==='returned'){
      check(host && complete(e) && target?.ghost && !target.returned && (target.photos.length || target.archive?.length),'Only the organizer can confirm a return.',403);
      run('DELETE FROM limited_photos WHERE code=? AND seat=?',id,target.id);
      target.photos=[];target.returned=true;
    }else{
      check(host||me.status==='in','You do not have a seat.',403);
      if(op==='score' && host)check(e.rev===input.rev,'Check the most recent results first.',409);
      play(e,input,me,host,time,announce);
      if(op==='start' && e.phase!=='round')for(const p of playing(e))if(p!==me)announce(p.id,'start','The event has started.');
      if(op==='finish')for(const p of playing(e))if(p.ghost)announce(p.id,'result','Return all cards you opened to the organizer.');
    }
    save(e,time);
    changed.add(e.id);
    return {event:view(e,seat)};
  }
  function broadcast(changed,pushes){
    if(!changed.size)return;
    const recipients=new Set();
    for(const id of changed)for(const m of members(id))recipients.add(m.account);
    for(const listener of listeners)listener(recipients,pushes);
  }
  async function handle(user,input,catalog){
    check(input && typeof input.op==='string');
    if(user.guestHash)check(['list','clear-history','get','join','decline','bracket','ready','ghost','record','pack','score','confirm'].includes(input.op),
      'Guest players cannot manage events.',403);
    if(!['list','clear-history','create'].includes(input.op))check(typeof input.id==='string' && /^[A-HJ-NP-Z2-9]{8}$/.test(input.id));
    if(['image','qr'].includes(input.op))check(input.op==='qr'||typeof input.photo==='string');
    check(input.op!=='photo','Update Deckhand to scan or search for the cards in this pack.',409);
    let cards;
    if(input.op==='record'){
      packTarget(load(input.id),user,input);
      cards=await resolveBooster(input.cards,catalog);
    }
    const changed=new Set(),pushes=new Map(),time=now();
    db.exec('BEGIN IMMEDIATE');
    let response;
    try{
      response=process(user,input,time,cards,changed,pushes);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    broadcast(changed,pushes);
    if(response.cleared && user.id){
      for(const listener of listeners)listener(new Set([user.id]),new Map());
    }
    if(response.qr)response.qr=await QRCode.toDataURL('https://mtgdeckhand.com/g/draft-'+response.qr,{width:360,margin:3});
    return {...response,now:now()};
  }
  function tick(){
    const time=now(), changed=new Set();
    for(const row of all('SELECT state FROM limited_events WHERE due>0 AND due<=?',time)){
      const e=JSON.parse(row.state);
      if(catchUp(e,time)){save(e,time);changed.add(e.id);}
    }
    broadcast(changed,new Map());
  }
  return {handle,tick,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}};
}

// Sockets carry invalidations only. All data and edits go through the normal
// authenticated endpoint. A missed notification is recovered by the next read.
export function liveEvents(server,events,accounts,push){
  const sockets=new WebSocketServer({noServer:true,maxPayload:128,perMessageDeflate:false});
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/api/events/live'||req.headers.origin)return socket.destroy();
    const auth=accounts.authorize(req);
    if(auth.failure)return socket.destroy();
    sockets.handleUpgrade(req,socket,head,ws=>{
      ws.on('error',()=>ws.terminate());
      ws.user=auth.user.id;
      ws.valid=()=>accounts.authorize(req).user?.id===ws.user;
    });
  });
  const unsubscribe=events.subscribe((recipients,pushes)=>{
    for(const [id,event] of pushes)push?.(id,'events',event);
    for(const ws of sockets.clients)if(recipients.has(ws.user)){
      if(!ws.valid() || ws.bufferedAmount>1024)ws.terminate();
      else if(ws.readyState===1)ws.send('update');
    }
  });
  const timer=setInterval(()=>events.tick(),500).unref();
  return ()=>{clearInterval(timer);unsubscribe();for(const ws of sockets.clients)ws.terminate();sockets.close();};
}
