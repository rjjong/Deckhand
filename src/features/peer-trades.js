// An offer is immutable once sent. A counter is a new proposal in the reverse
// direction. Only the server translates "Finish" into a library edit.
function showPeerOffers(body,player,invite,footer,label,back){
  const peer={handle:player.handle,requestId:player.requestId || invite?.requestId};
  const call=(action,fields={})=>groupCall('peer-trade',{...peer,action,...fields});
  const el=(parent,tag,text='',cls='')=>{
    const child=document.createElement(tag);
    child.className=cls;
    child.textContent=text;
    parent.append(child);
    return child;
  };
  const button=(parent,text,fn,primary=false)=>groupButton(parent,text,fn,primary?'primary-btn':'ghost-btn');
  body.replaceChildren();
  const panel=el(body,'div','','peer-trade');
  if(back)button(panel,'‹ '+label,back);
  const status=el(panel,'small','Loading offers…');
  status.setAttribute('role','status');
  const content=el(panel,'div','','pt-content');
  const toolbar=footer || el(panel,'div','','trade-room-actions');
  const quotes=new Map();
  const closing=t=>['cancel','withdraw'].includes(t.sending);
  const live=t=>!t.applied && !closing(t) && ['open','accepted','done'].includes(t.state);
  const priced=cards=>cards.map(c=>({qty:c.quantity,eur:quotes.get(id(c))}));
  // A quote can arrive after switching from a received offer to a counter.
  // Refresh only the panels and summary still on screen.
  const totals=new Map();
  let balance;
  function summary(receive,give){
    balance={receive,give,slot:el(toolbar,'div','','pt-balance')};
  }
  function side(parent,inbound,cards){
    const section=friendTradeSide(parent,player,inbound,priced(cards));
    totals.set(section.querySelector('.trade-total'),cards);
    return section;
  }
  function reset(){
    content.replaceChildren();
    toolbar.replaceChildren();
    totals.clear();
    balance=null;
  }
  const id=c=>JSON.stringify([c.name,c.scryfallId,c.set,c.collectorNumber,c.foil]);
  const image=c=>{
    const s=c.scryfallId;
    return s && /^[a-f0-9-]{36}$/i.test(s)?`https://cards.scryfall.io/normal/front/${s[0]}/${s[1]}/${s}.jpg`:'';
  };
  const clean=({name,set,collectorNumber,scryfallId,foil,quantity})=>({name,set,collectorNumber,scryfallId,foil,quantity});
  let offers=[],editing=false,busy=false,catalog,serial=0;
  let focusId=invite?.id;
  let matchList;
  async function offerMatches(parent,t){
    try{
      matchList??=call('matches').then(reply=>reply.peerCards||[]);
      const cards=(await matchList).filter(c=>!t.give.some(g=>id(g)===id(c))).slice(0,4);
      if(!parent.isConnected || !cards.length)return;
      el(parent,'small','From your Wants','pt-side');
      for(const c of cards){
        const row=line(parent,{...c,needed:false,quantity:1});
        button(row,'+',()=>compose(t,undefined,c)).setAttribute('aria-label','Counter with '+c.name);
      }
      void price(cards);
    }catch{matchList=null;}
  }
  function line(parent,c,stock=false){
    const row=el(parent,'div','','pt-line');
    if(image(c)){
      const img=el(row,'img');
      img.alt='';
      img.loading='lazy';
      img.src=image(c);
    }
    const meta=el(row,'div');
    el(meta,'b',c.name);
    el(meta,'small',[c.set?.toUpperCase(),c.collectorNumber && '#'+c.collectorNumber,c.foil && 'Foil'].filter(Boolean).join(' · '));
    if(c.needed)el(meta,'small',c.matchLabel || 'On your Wants','pt-match');
    el(row,'span','×'+c.quantity);
    const price=el(meta,'small','—','pt-price');
    price.dataset.key=id(c);
    price.dataset.qty=stock?1:c.quantity;
    return row;
  }
  async function price(lines){
    const update=()=>{
      if(!panel.isConnected)return;
      for(const field of panel.querySelectorAll('.pt-price')){
        const value=quotes.get(field.dataset.key);
        if(value!=null)field.textContent='€'+(value*field.dataset.qty).toFixed(2);
      }
      for(const [field,cards] of totals)field.textContent=tradeTotalLabel(priced(cards));
      if(balance?.slot.isConnected)balance.slot.innerHTML=tradeBalanceHtml(priced(balance.receive),priced(balance.give));
    };
    update();
    const missing=[...new Map(lines.map(c=>[id(c),c])).values()].filter(c=>!quotes.has(id(c)) && (c.scryfallId || (c.set && c.collectorNumber)));
    while(missing.length && panel.isConnected){
      const batch=missing.splice(0,75);
      batch.forEach(c=>quotes.set(id(c),null));
      try{
        const values=await tradeQuoteBatch(batch.map(c=>({...c,cn:c.collectorNumber,img:image(c)})));
        batch.forEach((c,i)=>quotes.set(id(c),values[i]?.eur??null));
      }catch{batch.forEach(c=>quotes.delete(id(c)));}
      update();
    }
  }
  function display(next){
    if(offers.some(t=>!t.applied && next.some(n=>n.tradeId===t.tradeId && n.applied)))void syncRun('friend-trade');
    offers=next;
    editing=false;
    reset();
    const open=offers.filter(live);
    const single=open.length===1?open[0]:null;
    const active=single?[single]:open.filter(t=>t.state==='accepted');
    const bar=el(content,'div','','pt-actions');
    button(bar,'New offer',()=>compose(),true);
    if(!offers.length)el(content,'p','Choose cards from shared binders or offer spare cards from your collection.');
    const ordered=offers.slice().sort((a,b)=>Number(live(b))-Number(live(a)) || Number(b.tradeId===focusId)-Number(a.tradeId===focusId));
    for(const t of ordered){
      const incoming=t.incoming;
      const title=t.state==='open'?(incoming?t.counterOf?'Counteroffer':'Incoming offer':'Offer sent'):
        t.applied && t.state==='accepted'?'Waiting for your friend':t.state==='done'?'Completed':t.state[0].toUpperCase()+t.state.slice(1);
      const box=el(content,'section','','pt-offer');
      el(box,'strong',closing(t)?'Cancelling trade…':title,'pt-title');
      if(t.note)el(box,'p',t.note,'pt-note');
      if(t.sending && !closing(t))el(box,'small','Sending…');
      if(t.error)el(box,'small',t.error==='stock'?'Check your spare cards, then retry Finish.':t.error==='changed'?
        'The offer changed. Review it again.':'The other server declined this change.','pt-error');
      const change=(action,fields)=>submit(action,t,fields);
      const accepted=t.state==='accepted';
      const unlocked=accepted && !t.finished.length && !t.sending;
      const panels=el(box,'div','','friend-trade-offer');
      for(const key of incoming?['give','want']:['want','give']){
        const section=side(panels,incoming===(key==='give'),t[key]);
        t[key].forEach((c,i)=>{
          const row=line(section,c);
          if(unlocked)button(row,'×',()=>change('remove',{side:key,line:i})).setAttribute('aria-label','Remove '+c.name);
        });
      }
      if(!live(t))continue;
      if(incoming && t.state==='open' && t.give.length<60)void offerMatches(el(box,'div'),t);
      const actions=single && !(t.state==='open' && incoming)?toolbar:el(box,'div','','pt-actions');
      if(!t.finished.length && t.sending!=='finish' && (accepted || t.state==='open' && !incoming)){
        groupButton(actions,'Cancel trade',()=>change(accepted?'cancel':'withdraw'),'trade-cancel');
      }
      if(t.sending)continue;
      if(t.state==='open' && incoming){
        button(actions,'Decline',()=>change('decline'));
        button(actions,'Counter',()=>compose(t));
        button(actions,'Accept',()=>change('accept'),true);
      }else if(accepted || t.state==='done'){
        if(t.finished.length && !t.applied)el(box,'small','Your friend has finished.');
        button(actions,'Finish',()=>openInAppConfirm('Exchange these cards in your collection and save the trade to history?',ok=>{
          if(ok && box.isConnected)void change('finish');
        },{title:'Finish trade?',icon:'trade',ok:'Finish'}),true);
      }
    }
    if(active.length)summary(active.flatMap(t=>t.incoming?t.give:t.want),active.flatMap(t=>t.incoming?t.want:t.give));
    void price(offers.flatMap(t=>t.want.concat(t.give)));
  }
  async function submit(action,t,extra={}){
    if(busy)return;
    const run=++serial;
    busy=true;
    status.textContent='Saving…';
    try{
      if(action==='finish' && syncState()?.accountId && await syncRun('friend-trade')==null){
        throw Error('Sync your collection before finishing the trade.');
      }
      const data=await call(action,{room:t?.tradeId,revision:t?.revision,...extra});
      if(!panel.isConnected || run!==serial){
        if(action==='finish')void syncRun('friend-trade');
        return;
      }
      catalog=null;
      focusId=t?.tradeId;
      status.textContent='';
      display(data.peerOffers);
      void refreshPlaygroup();
    }catch(err){
      status.textContent=err.message;
      if(err.status===409){editing=false;void load(false);}
    }finally{busy=false;}
  }
  async function compose(counter=null,selected=player.fromBinder,match=null){
    if(busy)return;
    editing=true;
    const run=++serial;
    status.textContent='Loading cards…';
    try{
      const initial=await call('catalog',{binder:selected});
      if(!panel.isConnected || run!==serial)return;
      catalog=initial;
    }catch(err){editing=false;status.textContent=err.message;return;}
    status.textContent='';
    const give=counter?counter.want.map(clean):[];
    const want=counter?counter.give.map(clean):[];
    if(match)want.push({...clean(match),quantity:1});
    const stock=catalog.tradeStock || [];
    for(const name of (player.offerNames||[]).slice(0,60)){
      const found=stock.find(c=>c.name===name);
      if(found)give.push({...clean(found),quantity:1});
    }
    player={...player,offerNames:undefined,fromBinder:undefined};
    reset();
    const box=el(content,'section','','pt-offer');
    el(box,'strong',counter?'Counteroffer':'New offer','pt-title');
    const chosen=el(box,'div','','friend-trade-offer');
    const note=el(box,'textarea');
    note.maxLength=500;
    note.placeholder='Optional message';
    note.rows=2;
    groupButton(toolbar,'Back',()=>{if(!busy){++serial;display(offers);}},'trade-cancel');
    summary(want,give);
    const submitBtn=button(toolbar,counter?'Send counteroffer':'Send offer',()=>
      submit(counter?'counter':'propose',counter,{give,want,note:note.value.trim()}),true);
    const picker=groupSection(content,'Choose cards');
    const tabs=el(picker,'div','','pt-actions');
    const receive=button(tabs,'You receive',()=>{mine=false;paint();});
    const send=button(tabs,'You give',()=>{mine=true;paint();});
    let mine=give.length>0 || !catalog.peerCards?.length;
    const filter=el(picker,'select');
    filter.setAttribute('aria-label','Shared binder');
    filter.dataset.nsel='native';
    filter.add(new Option('Shared binders',''));
    for(const b of catalog.tradeBinders||[])filter.add(new Option(b.name,b.id));
    filter.value=selected||'';
    filter.onchange=async()=>{
      filter.disabled=true;
      try{
        const result=await call('catalog',{binder:filter.value});
        if(!box.isConnected)return;
        catalog=result;
        paint();
      }catch(err){toast(err.message);}
      finally{filter.disabled=false;}
    };
    const field=el(picker,'input');
    field.type='search';
    field.placeholder='Card name…';
    field.oninput=()=>paint();
    const results=el(picker,'div');
    function paint(){
      chosen.replaceChildren();
      submitBtn.disabled=!(give.length+want.length);
      totals.clear();
      for(const list of [want,give]){
        const section=side(chosen,list===want,list);
        for(const c of list){
          button(line(section,c),'−',()=>{if(--c.quantity===0)list.splice(list.indexOf(c),1);paint();})
            .setAttribute('aria-label','Remove one '+c.name);
        }
      }
      receive.setAttribute('aria-pressed',String(!mine));
      send.setAttribute('aria-pressed',String(mine));
      filter.hidden=mine || !catalog.tradeBinders?.length;
      const list=mine?give:want;
      results.replaceChildren();
      if(!mine && catalog.complete===false)el(results,'small','Partial list. Choose a binder to see its cards.');
      const matches=(mine?stock:catalog.peerCards||[]).filter(c=>c.name.toLowerCase().includes(field.value.trim().toLowerCase()))
        .sort((a,b)=>Number(b.needed)-Number(a.needed) || a.name.localeCompare(b.name)).slice(0,50);
      if(!matches.length)el(results,'small',mine?'No matching spare cards.':'No matching shared cards.');
      for(const c of matches){
        const row=line(results,{...c,matchLabel:mine?'On their Wants':'On your Wants'},true);
        const existing=list.find(item=>id(item)===id(c));
        const add=button(row,'+',()=>{
          if(existing)existing.quantity++;
          else list.push({...clean(c),quantity:1});
          paint();
        });
        add.setAttribute('aria-label','Add '+c.name);
        add.disabled=existing?existing.quantity>=c.quantity:list.length>=60;
      }
      void price([...give,...want,...matches]);
    }
    paint();
    body.scrollTop=0;
  }
  async function load(first){
    const run=serial;
    try{
      const data=await call('view');
      if(!panel.isConnected || editing || run!==serial)return;
      if(first || JSON.stringify(data.peerOffers)!==JSON.stringify(offers))display(data.peerOffers);
      status.textContent='';
      if(first && (player.offerNames || player.fromBinder))await compose();
    }catch(err){if(!editing && run===serial)status.textContent=err.message;}
  }
  async function poll(){
    if(!panel.isConnected)return;
    if(!document.hidden && !editing && !busy)await load(false);
    if(panel.isConnected)setTimeout(poll,7000);
  }
  void load(true).finally(()=>{if(panel.isConnected)setTimeout(poll,7000);});
}
