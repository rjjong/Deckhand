import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openStorage} from '../server/storage.mjs';
import {catchUp, nextRound, standings, packsRecorded} from '../server/services/limited-game.mjs';

const copies=Array.from({length:14},(_,index)=>({id:randomUUID(),foil:index===2}));
copies[1].id=copies[0].id;
const catalog={async request(path,{method,body}){
  assert.equal(method,'POST');
  assert.equal(path,'/cards/collection');
  const ids=body.identifiers.map(c=>c.id);
  assert.equal(new Set(ids).size,ids.length);
  return {status:200,json:{data:ids.filter(id=>copies.some(c=>c.id===id)).reverse().map(id=>({
    id,name:'Card '+copies.findIndex(c=>c.id===id),set_name:'Limited set',collector_number:'1',
    games:['paper'],finishes:['nonfoil','foil']}))}};
}};

function fixture(t) {
  const db=openStorage(':memory:');
  t.after(()=>db.close());
  const users=['Host','Alice','Joe','Someone'].map(name=>db.accounts.create(name+'@example.test','',Date.now(),name,name));
  const [host,a,b,other]=users;
  const handle=u=>db.playgroup.creatorHandle(u.id);
  for(const u of [a,b]){
    db.playgroup.handle(host,{op:'request',handle:handle(u)},db.accounts);
    db.playgroup.handle(u,{op:'accept',handle:handle(host)},db.accounts);
  }
  let state;
  const call=async(u,op,fields={})=>{
    const response=await db.events.handle(u,{id:state?.id,rev:state?.rev,op,...fields},catalog);
    if(response.event)state=response.event;
    return response.event||response;
  };
  return {db,host,a,b,other,handle,call};
}

test('clearing event history is personal, preserves upcoming invitations and never edits the event',async t=>{
  const {host,a,b,call,handle}=fixture(t);
  const first=await call(host,'create',{kind:'draft',name:'Past draft'});
  await call(host,'invite',{handle:handle(a)});
  await call(a,'accept');
  const ended=await call(host,'cancel');
  const next=await call(host,'create',{kind:'sealed',name:'Upcoming'});
  await call(host,'invite',{handle:handle(a)});
  assert.equal((await call(b,'clear-history',{seat:first.me})).cleared,0);
  const result=await call(host,'clear-history');
  assert.equal(result.cleared,1);
  assert.deepEqual(result.events.map(e=>e.id),[next.id]);
  assert.equal((await call(host,'clear-history')).cleared,0);
  assert.deepEqual((await call(host,'list')).events.map(e=>e.id),[next.id]);
  assert.equal((await call(a,'list')).events.length,2);
  assert.equal((await call(a,'get',{id:first.id})).rev,ended.rev);
  assert.equal((await call(a,'clear-history')).events[0].status,'invited');
});

test('limited events require friendship to invite, approval to join and a seat to see other players',async t=>{
  const {host,a,b,other,handle,call}=fixture(t);
  const event=await call(host,'create',{kind:'draft',name:'Draft',capacity:3,pickTimer:true});
  assert.equal((await call(a,'get')).players.length,0);
  await assert.rejects(call(host,'invite',{handle:handle(other)}),{status:403});
  await call(host,'invite',{handle:handle(a)});
  assert.equal((await call(a,'list')).events[0].status,'invited');
  await call(a,'accept');
  await call(other,'join');
  await assert.rejects(call(other,'accept'),{status:400});
  await assert.rejects(call(a,'start'),{status:403});
  const waiting=(await call(host,'get')).players.find(p=>p.status==='requested');
  await call(host,'approve',{seat:waiting.id});
  const game=await call(host,'start');
  assert.equal(game.seats.length,3);
  assert.equal(game.phase,'seating');
  assert.equal(JSON.stringify(game).includes(a.id),false);
  await assert.rejects(call(host,'next',{rev:event.rev}),{status:409});
  await assert.rejects(call(b,'join'),{status:409});
  await call(host,'next');
  const first=await call(host,'next');
  assert.equal(first.pick,1);
  for(const u of [host,a])assert.equal((await call(u,'ready',{ready:true,pack:1,pick:1})).pick,1);
  const next=await call(other,'ready',{ready:true,pack:1,pick:1});
  assert.equal(next.pick,2);
  await assert.rejects(call(a,'ready',{ready:true,pack:1,pick:1}),{status:409});
  await call(host,'pause');
  assert.equal((await call(a,'get')).ends,0);
  const resumed=await call(host,'resume');
  assert.ok(resumed.ends>0);
  catchUp(resumed,resumed.ends+3600000);
  assert.equal(resumed.phase,'opening');
  assert.equal(resumed.pack,2);
});

test('ghost booster lists gate every pick phase and remain private after the organizer confirms receipt',async t=>{
  const {host,a,b,other,handle,call}=fixture(t);
  await call(host,'create',{kind:'draft',name:'Table 1',packs:2,ghosting:true,pickTimer:false});
  for(const friend of [a,b]){
    await call(host,'invite',{handle:handle(friend)});
    await call(friend,'accept',{ghost:friend===a});
  }
  await call(host,'start');
  await call(host,'next');
  const seat=(await call(a,'get')).me;
  const refs=[];
  for(const pack of [1,2]){
    const record={seat,pack,cards:copies};
    await assert.rejects(call(host,'next'),{status:409});
    await assert.rejects(call(a,'photo',{seat,pack}),{status:409});
    for(const cards of [copies.slice(1),[...copies,copies[0]]])
      await assert.rejects(call(a,'record',{...record,cards}),{status:400});
    await assert.rejects(call(a,'record',{...record,cards:[{id:randomUUID()},...copies.slice(1)]}),{status:422});
    for(const user of [host,other,b])await assert.rejects(call(user,'record',record),{status:403});
    const result=await call(a,'record',record);
    const receipt=result.players.find(p=>p.id===seat).archive.at(-1).id;
    refs.push(receipt);
    const saved=(await call(host,'pack',{receipt})).cards;
    assert.deepEqual(saved.map(({id,foil})=>({id,foil})),copies);
    assert.equal(saved[0].name,'Card 0');
    assert.deepEqual((await call(a,'pack',{receipt})).cards,saved);
    const viewer=await call(b,'get');
    assert.equal(viewer.openingReady,true);
    assert.deepEqual(viewer.players.find(p=>p.id===seat).archive,[]);
    assert.ok(!JSON.stringify((await call(b,'list')).events).includes(receipt));
    for(const user of [other,b])await assert.rejects(call(user,'pack',{receipt}));
    await call(host,'next');
    await assert.rejects(call(a,'record',{...record,replace:receipt}),{status:409});
    await assert.rejects(call(a,'ready',{pack,pick:1,ready:true}));
    await call(host,'next');
  }
  await call(host,'finish');
  assert.equal((await call(host,'clear-history')).cleared,0);
  assert.equal((await call(a,'clear-history')).cleared,0);
  await assert.rejects(call(a,'returned',{seat}),{status:403});
  await call(host,'returned',{seat});
  assert.equal((await call(a,'clear-history')).cleared,1);
  assert.equal((await call(host,'list')).events.length,1);
  await assert.rejects(call(host,'returned',{seat}),{status:403});
  for(const receipt of refs)assert.equal((await call(host,'pack',{receipt})).cards.length,14);
});

test('existing recorded boosters still count during an upgrade',()=>{
  const e={players:[{status:'in',ghost:true,photos:[{pack:1}]}],kind:'draft',pack:1};
  assert.ok(packsRecorded(e));
  e.pack=2;
  assert.ok(!packsRecorded(e));
  e.players[0].archive=[{pack:2}];
  assert.ok(packsRecorded(e));
});

test('Sealed skips picks, confirms scores, allows organizer corrections, simultaneous timers and byes',async t=>{
  const {db,host,a,b,handle,call}=fixture(t);
  await call(host,'create',{kind:'sealed',participate:false,name:'Prerelease',rounds:2});
  for(const u of [a,b]){
    await call(host,'invite',{handle:handle(u)});
    await call(u,'accept');
  }
  assert.equal((await call(host,'start')).phase,'build');
  const e=await call(host,'round');
  const match=e.matches[0][0].id;
  const extended=await call(host,'extend',{match,minutes:5});
  assert.equal(extended.matches[0][0].extra,300000);
  assert.equal(extended.ends,e.ends);
  const alerts=db.playgroup.handle(a,{op:'alerts'},db.accounts).json;
  assert.ok(alerts.eventAlerts.some(x=>x.kind==='round' && x.body.includes('Joe')));
  const proposal=await call(a,'score',{match,a:2,b:1});
  const token=proposal.matches[0][0].proposed.token;
  await assert.rejects(call(a,'confirm',{match,token}),{status:409});
  await assert.rejects(call(host,'round'),{status:409});
  await call(b,'confirm',{match,token});
  assert.equal((await call(host,'get')).standings[0].pts,3);
  await call(host,'score',{match,a:0,b:2});
  const last=await call(host,'round');
  await call(host,'score',{match:last.matches[1][0].id,a:1,b:1,d:1});
  const done=await call(host,'finish');
  await assert.rejects(call(host,'score',{match,a:2,b:0}),{status:409});
  await assert.rejects(call(host,'confirm',{match,token}),{status:409});
  assert.deepEqual((await call(host,'get')).standings,done.standings);
  assert.equal(done.standings[0].pts,4);
  assert.equal(done.standings[1].pts,1);
  assert.equal((await call(b,'list')).events[0].phase,'done');
  const odd={players:['a','b','c','d','e'].map(id=>({id,status:'in'})),phase:'build',matches:[],
    seats:['a','b','c','d','e'],bestOf:3,roundMinutes:50,totalRounds:3};
  for(let n=0;n<3;n++){
    nextRound(odd,1000);
    for(const m of odd.matches[n])m.result={a:2,b:0,d:0};
  }
  assert.equal(standings(odd).filter(r=>r.bye).length,3);
});

test('Sealed requires each pack at the configured size and lets the organizer record guest boosters',async t=>{
  const {host,a,b,call,handle}=fixture(t);
  await call(host,'create',{kind:'sealed',name:'Two-pack Sealed',packs:2,size:8,ghosting:true});
  await call(host,'invite',{handle:handle(a)});
  const seat=(await call(a,'accept')).me;
  await assert.rejects(call(host,'ghost',{seat,ghost:true}),{status:403});
  await call(a,'ghost',{seat,ghost:true});
  const guest=(await call(host,'guest',{name:'Guest',ghost:true})).players.at(-1).id;
  assert.equal((await call(host,'start')).phase,'opening');
  const record={seat,pack:1,cards:copies.slice(0,8)};
  await assert.rejects(call(host,'record',record),{status:403});
  await assert.rejects(call(a,'record',{...record,pack:3}),{status:409});
  await assert.rejects(call(a,'record',{...record,cards:copies}),{status:400});
  const first=(await call(a,'record',record)).players.find(p=>p.id===seat).archive[0].id;
  const edited=await call(a,'record',{...record,replace:first,cards:copies.slice(1,9)});
  await assert.rejects(call(a,'record',{...record,replace:first}),{status:409});
  await assert.rejects(call(host,'pack',{receipt:first}),{status:404});
  const saved=edited.players.find(p=>p.id===seat).archive[0].id;
  await call(host,'record',{...record,seat:guest});
  await call(a,'record',{...record,pack:2});
  await assert.rejects(call(host,'next'),{status:409});
  await call(host,'record',{...record,seat:guest,pack:2});
  assert.equal((await call(host,'next')).phase,'build');
  await assert.rejects(call(a,'record',record),{status:409});
  await assert.rejects(call(host,'returned',{seat}),{status:403});
  await call(host,'cancel');
  await assert.rejects(call(b,'get'),{status:404});
  const receipt=await call(host,'returned',{seat});
  assert.equal(receipt.players.find(p=>p.id===guest).archive.length,2);
  assert.equal(receipt.players.find(p=>p.id===seat).returned,true);
  await call(host,'returned',{seat:guest});
  assert.deepEqual((await call(host,'pack',{receipt:saved})).cards.map(c=>c.id),copies.slice(1,9).map(c=>c.id));
});

test('Guests cannot be silently skipped by the last phone to tap ready',async t=>{
  const {host,call}=fixture(t);
  await call(host,'create',{kind:'draft',name:'Table 1',packs:1,pickTimer:true});
  await call(host,'guest',{name:'Guest'});
  await call(host,'start');
  await call(host,'next');
  await call(host,'next');
  const first=await call(host,'ready',{ready:true,pack:1,pick:1});
  assert.equal(first.pick,1);
  assert.equal((await call(host,'next')).pick,2);
});

test('draft sizes follow the set, shuffling is automatic and the pick clock is opt-in',async t=>{
  const {host,call}=fixture(t);
  const event=await call(host,'create',{kind:'draft',name:'Draft',setCode:'cmr',shuffle:false});
  assert.equal(event.size,20);
  assert.equal('shuffle' in event,false);
  assert.equal(event.pickTimer,false);
  for(const [setCode,size] of [['m20',15],['otj',14],['mb2',15],['2x2',16],['acr',7],['',14]]){
    assert.equal((await call(host,'settings',{kind:'draft',name:'Draft',setCode})).size,size);
  }
  await call(host,'guest',{name:'Player'});
  const started=await call(host,'start');
  assert.deepEqual(new Set(started.seats),new Set(started.players.map(p=>p.id)));
  await assert.rejects(call(host,'reshuffle'),{status:400});
  await call(host,'next');
  const first=await call(host,'next');
  assert.equal(first.ends,0);
  assert.equal((await call(host,'next')).pack,2);
});

const constructed={kind:'constructed',name:'Friday night',format:'commander',mode:'casual',
  capacity:8,startAt:Date.now()+3600000,location:'The club'};
test('Constructed banners persist for everyone and only the organizer can change them',async t=>{
  const {host,a,other,handle,call}=fixture(t);
  const {art}=await call(host,'create',constructed);
  assert.match(art,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
  assert.equal((await call(host,'list')).events[0].art,art);
  assert.equal((await call(other,'get')).art,art);
  await call(host,'invite',{handle:handle(a)});
  assert.equal((await call(a,'get')).art,art);
  await call(a,'accept');
  const selected=randomUUID();
  await assert.rejects(call(a,'settings',{...constructed,art:selected}),{status:403});
  await assert.rejects(call(host,'settings',{...constructed,art:'not-a-printing'}),{status:400});
  assert.equal((await call(host,'settings',constructed)).art,art);
  const pro={...constructed,mode:'professional',bracket:3};
  assert.equal((await call(host,'settings',{...pro,art:selected})).art,selected);
  assert.equal((await call(host,'settings',{...pro,art:null})).art,selected);
  assert.equal((await call(a,'get')).art,selected);
  assert.equal((await call(host,'create',{...pro,art:selected})).art,selected);
  assert.equal((await call(host,'create',{kind:'draft',name:'Draft',art:''})).art,null);
});
test('Casual constructed events are scheduled and archived without tournament state',async t=>{
  const {host,a,other,handle,call}=fixture(t);
  const event=await call(host,'create',{...constructed,roundMinutes:15,bracket:4,ghosting:true,pickTimer:true});
  assert.equal(event.startAt,constructed.startAt);
  assert.equal(event.ghosting,false);
  for(const key of ['bracket','roundMinutes','rounds','bestOf','packs','pickTimer'])assert.equal(event[key],undefined);
  await call(host,'invite',{handle:handle(a)});
  assert.equal((await call(a,'get')).location,constructed.location);
  assert.equal((await call(other,'get')).location,'');
  await call(a,'accept');
  const guest={guestHash:'guest'};
  const seat=await call(guest,'join',{username:'Table guest'});
  await call(host,'approve',{seat:seat.me});
  const started=await call(host,'start');
  assert.equal(started.phase,'casual');
  assert.equal(started.players.length,3);
  assert.equal(started.ends,0);
  assert.deepEqual(started.seats,[]);
  for(const op of ['round','score','next','ready','pause','extend','swap','drop','confirm'])
    await assert.rejects(call(host,op),{status:409});
  await assert.rejects(call(a,'finish'),{status:403});
  const done=await call(host,'finish');
  assert.equal(done.phase,'done');
  assert.deepEqual(done.standings,[]);
  assert.deepEqual(done.matches,[]);
  assert.equal((await call(guest,'get')).mode,'casual');
});

test('Professional Commander enforces the announced bracket, including after lobby edits',async t=>{
  const {host,a,other,handle,call}=fixture(t);
  const config={...constructed,mode:'professional',bracket:3,rounds:1,roundMinutes:75};
  for(const invalid of [{bracket:0},{bracket:6},{bracket:undefined},{mode:'other'},{format:'anything'},{roundMinutes:0}])
    await assert.rejects(call(host,'create',{...config,...invalid}),{status:400});
  await call(host,'create',config);
  await call(host,'invite',{handle:handle(a)});
  const invite=await call(a,'get');
  assert.equal(invite.bracket,3);
  assert.equal(invite.format,'commander');
  assert.equal(invite.mode,'professional');
  await assert.rejects(call(a,'accept',{bracket:2}),{status:409});
  await call(a,'accept',{bracket:3});
  await call(host,'settings',{...config,bracket:4});
  await assert.rejects(call(host,'start'),{status:409});
  await call(a,'bracket',{bracket:4});
  await assert.rejects(call(other,'join'),{status:409});
  const seat=await call(other,'join',{bracket:4});
  await call(host,'approve',{seat:seat.me});
  await call(host,'guest',{name:'Guest'});
  const round=await call(host,'start');
  assert.equal(round.phase,'round');
  assert.ok(round.ends>Date.now()+74*60000);
  assert.equal(round.bestOf,1);
  const [pod]=round.matches[0];
  assert.deepEqual(new Set(pod.pod),new Set(round.seats));
  const match=pod.id;
  await assert.rejects(call(a,'score',{match,winner:'someone else'}),{status:400});
  const proposed=await call(a,'score',{match,winner:seat.me});
  const token=proposed.matches[0][0].proposed.token;
  await assert.rejects(call(a,'confirm',{match,token}),{status:409});
  await assert.rejects(call(host,'finish'),{status:400});
  await call(other,'confirm',{match,token});
  assert.equal((await call(host,'get')).standings[0].id,seat.me);
  await call(host,'score',{match,winner:'draw'});
  assert.ok((await call(host,'finish')).standings.every(r=>r.pts===1 && r.d===1));
  await assert.rejects(call(host,'score',{match,winner:seat.me}),{status:409});
});

test('Commander tables cover all attendees, include every seat in scoring and handle drops',async t=>{
  const {host,call}=fixture(t);
  for(let n=2;n<=16;n++){
    await call(host,'create',{...constructed,capacity:n,mode:'professional',bracket:5,rounds:2});
    for(let i=1;i<n;i++)await call(host,'guest',{name:'Guest '+i});
    const e=await call(host,'start');
    const tables=e.matches[0];
    assert.deepEqual(tables.flatMap(m=>m.pod).sort(),[...e.seats].sort());
    assert.ok(tables.every(m=>m.pod.length>=(n===2?2:3) && m.pod.length<=(n===5?5:4)));
    for(const m of tables)await call(host,'score',{match:m.id,winner:m.pod.at(-1)});
    const ranked=(await call(host,'get')).standings;
    assert.equal(ranked.filter(r=>r.pts===3 && r.w===1).length,tables.length);
    assert.ok(ranked.every(r=>r.w+r.l===1));
    if(n===8){
      const guest=tables[0].pod.slice(2).find(id=>id!==e.me);
      await call(host,'drop',{seat:guest});
      const next=await call(host,'round');
      assert.equal(next.matches[1].flatMap(m=>m.pod).length,7);
      assert.ok(!next.matches[1].some(m=>m.pod.includes(guest)));
    }
  }
});

test('Professional head-to-head formats use timed Swiss without boosters or a power bracket',async t=>{
  const {host,call}=fixture(t);
  const config={...constructed,mode:'professional',bracket:2,rounds:2};
  await call(host,'create',config);
  const casual=await call(host,'settings',constructed);
  assert.equal(casual.bracket,undefined);
  assert.equal(casual.roundMinutes,undefined);
  const modern=await call(host,'settings',{...config,format:'modern'});
  assert.equal(modern.bracket,undefined);
  assert.equal(modern.packs,undefined);
  for(const name of ['Jack','Jane'])await call(host,'guest',{name});
  const e=await call(host,'start');
  assert.equal(e.phase,'round');
  assert.equal(e.matches[0].length,2);
  assert.equal(e.matches[0][0].b,null);
  assert.ok((await call(host,'pause')).remaining>0);
  await call(host,'resume');
  await assert.rejects(call(host,'round'),{status:409});
  await call(host,'score',{match:e.matches[0][1].id,a:2,b:0});
  assert.equal((await call(host,'round')).matches.length,2);
});
