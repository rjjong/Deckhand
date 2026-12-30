// pages / trade / index

/* ---------------- TRADE PAGE ----------------
   The trade draft stores incoming cards in a and outgoing cards in b.
   Each side uses printing-level Cardmarket trend prices. */
function loadTrade() {
  if (!state.trade) {
    let t = null;
    try {
      t = JSON.parse(localStorage.getItem(LS_PREFIX + 'trade') || 'null');
    } catch (e) {}
    state.trade = t && Array.isArray(t.a) && Array.isArray(t.b) ? t : { a: [], b: [] };
  }
  state.trade.partnerName = normalizeTradePartnerName(state.trade.partnerName);
  if (!Array.isArray(state.trade.history)) state.trade.history = [];
  return state.trade;
}

function saveTrade() {
  try {
    localStorage.setItem(LS_PREFIX + 'trade', JSON.stringify(state.trade));
    return true;
  } catch (e) {
    toast('The trade could not be saved. Free some browser storage and try again.');
    return false;
  }
}

function sameTradePrinting(a, b) {
  return (
    playingNameKey(a.name) === playingNameKey(b.name) &&
    String(a.set || '').toLowerCase() === String(b.set || '').toLowerCase() &&
    String(a.cn || '') === String(b.cn || '') &&
    !!a.foil === !!b.foil
  );
}

function tradeSourceMatches(item, source) {
  return (item.binder || null) === source.binder && (item.cond || 'NM') === source.condition;
}

function addInventoryToTrade(side, rows, open = () => switchPage('trade')) {
  if (!rows.length || tradeConfirmBusy) return false;
  const previous = loadTrade();
  const next = previous[side].slice();
  let added = 0;
  for (const { item, qty } of rows) {
    if (!item?.name || isCollectionBasicLand(item)) continue;
    const source =
      side === 'b' ? { binder: item.binder || null, condition: item.cond || 'NM' } : null;
    if (source && !state.collection.items.includes(item)) continue;
    const index = next.findIndex(
      (entry) =>
        sameTradePrinting(entry, item) &&
        (source
          ? entry.source?.binder === source.binder && entry.source?.condition === source.condition
          : !entry.source),
    );
    const queued = Number(next[index]?.qty) || 0;
    const available = source
      ? state.collection.items.reduce(
          (total, copy) =>
            sameTradePrinting(copy, item) && tradeSourceMatches(copy, source)
              ? total + Number(copy.qty ?? 1)
              : total,
          0,
        ) - queued
      : qty;
    const count = Math.min(qty, available);
    if (!(count > 0)) continue;
    if (index >= 0) next[index] = { ...next[index], qty: queued + count };
    else
      next.push({
        name: item.name,
        set: item.set || '',
        set_name: item.set_name || '',
        cn: String(item.cn || ''),
        cardmarketUrl: tradeCardmarketUrl(item),
        img: item.img || '',
        wb: item.border_color === 'white' ? 1 : 0,
        eur: item.eur != null && Number.isFinite(Number(item.eur)) ? Number(item.eur) : null,
        foil: !!item.foil,
        qty: count,
        type_line: item.type_line || '',
        colors: item.colors || [],
        rarity: item.rarity || '',
        ...(source ? { source } : {}),
      });
    added += count;
  }
  if (!added) {
    toast('No more copies can be added from this selection.');
    return false;
  }
  state.trade = { ...previous, [side]: next };
  if (!saveTrade()) {
    state.trade = previous;
    return false;
  }
  open();
  toast(`${added} ${added === 1 ? 'card' : 'cards'} added to trade.`);
  return true;
}

/* Trade prices update in the background without blocking draft edits. */
function tradeQuoteItem(card) {
  const set=String(card.set || '').trim(), cn=String(card.cn ?? '').trim();
  if (/^[a-z0-9]{2,12}$/i.test(set) && cn && cn.length<=40) return {set,cn,foil:!!card.foil};
  const id=String(card.img || '').match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i)?.[0];
  return id ? {id,foil:!!card.foil} : null;
}

async function tradeQuoteBatch(batch) {
  const items=batch.map(tradeQuoteItem);
  const response=await fetch('/api/trade-prices',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({items}),signal:AbortSignal.timeout(35000)});
  return response.ok ? (await response.json()).quotes : [];
}

const tradePricing = new WeakSet();
let tradeConfirmBusy = false;
async function refreshTradePrices() {
  const draft = loadTrade();
  const stale = [...draft.a,...draft.b].filter(it=>tradeQuoteItem(it) && !tradePricing.has(it) &&
    !(it.pt && Date.now()-it.pt<600000));
  if(!stale.length || navigator.onLine===false)return;
  stale.forEach(it=>tradePricing.add(it));
  try {
    let changed=false;
    for(let i=0;i<stale.length;i+=75){
      const batch=stale.slice(i,i+75);
      const items=batch.map(tradeQuoteItem);
      const quotes=await tradeQuoteBatch(batch);
      if(state.trade!==draft || tradeConfirmBusy)return;
      batch.forEach((it,j)=>{
        const quote=quotes[j];
        if(!quote || ![...draft.a,...draft.b].includes(it) || !!it.foil!==items[j].foil)return;
        if (quote.eur==null && !quote.unsupported && it.eur>0) return;
        it.eur=quote.eur;
        it.guideDate=quote.date||null;
        if(quote.product)it.cardmarketUrl='https://www.cardmarket.com/en/Magic/Products?idProduct='+quote.product;
        it.pt=Date.now();
        changed=true;
      });
    }
    if(changed && state.trade===draft && !tradeConfirmBusy){
      saveTrade();
      if(tradeViewOpen() && !document.querySelector('.trade-page[data-room]'))renderTradeView();
    }
  } catch { /* Keep saved prices while offline. */ }
  finally {stale.forEach(it=>tradePricing.delete(it));}
}

function tradeSideTotal(side) {
  return side.reduce((t, it) => t + (it.eur != null ? it.eur * it.qty : 0), 0);
}

function tradeCardmarketUrl(card) {
  try {
    const url = new URL(card.cardmarketUrl || card.purchase_uris?.cardmarket);
    if (
      url.protocol === 'https:' &&
      ['cardmarket.com', 'www.cardmarket.com'].includes(url.hostname)
    )
      return url.href;
  } catch (e) {}
  const url = new URL('https://www.cardmarket.com/en/Magic/Products/Search');
  url.searchParams.set('searchString', card.name || '');
  return url.href;
}

// A Cardmarket page loads many resources of its own. Avoid bursts of new
// pages from repeated taps, including after reloading or using another tab.
document.addEventListener('click', guardCardmarketNavigation, true);
document.addEventListener('auxclick', guardCardmarketNavigation, true);

function guardCardmarketNavigation(event) {
  if (
    (event.type === 'click' && event.button !== 0) ||
    (event.type === 'auxclick' && event.button !== 1)
  )
    return;
  const link = event.target?.closest?.('a.tr-market');
  if (!link) return;
  const key = 'deckhand:cardmarket-next-open';
  const current = Date.now();
  let next = guardCardmarketNavigation.next || 0;
  try {
    next = Math.max(next, Number(localStorage.getItem(key)) || 0);
  } catch (e) {}
  if (next > current) {
    event.preventDefault();
    event.stopPropagation();
    toast(
      'Please wait ' +
        Math.ceil((next - current) / 1000) +
        ' seconds before opening another Cardmarket page.',
    );
    return;
  }
  guardCardmarketNavigation.next = current + 10000;
  try {
    localStorage.setItem(key, String(current + 10000));
  } catch (e) {}
}

function tradeRowsHtml(key) {
  const rows = state.trade[key];
  if (!rows.length)
    return /* HTML */ `<p class="hint" style="margin:4px 0 2px;">
      ${trS('No cards on this side yet.')}
    </p>`;
  return rows
    .map(
      (it, i) =>
        /* HTML */ `<div class="trade-row">
          <img src="${it.img || ''}" alt="" data-tprev="${key}:${i}" />
          <div class="tr-body">
            <div class="nm">${escapeHtml(it.name)}</div>
            <div class="tl">
              <span>
                ${escapeHtml((it.set || '').toUpperCase())}${it.cn ? ' #' + escapeHtml(it.cn) : ''}
                ${it.foil ? ' · Foil' : ''} ·
                ${it.eur != null ? `<span class="tr-eur">€${it.eur.toFixed(2)}</span>` : '—'}
              </span>
              <a
                class="tr-market"
                href="${escapeHtml(tradeCardmarketUrl(it))}"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="${escapeHtml('View ' + it.name + ' on Cardmarket (opens in a new tab)').replace(/"/g, '&quot;')}"
              >
                Cardmarket
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M14 3h7v7M10 14 21 3" />
                  <path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
                </svg>
              </a>
            </div>
            <button type="button" class="tr-market" data-tprint="${key}:${i}">Change printing</button>
            ${it.external ? '<small class="trade-source">Outside collection</small>' : ''}
            ${it.source ? `<small class="trade-source">${escapeHtml((it.source.binder ? binderName(it.source.binder) || 'Binder' : 'Unsorted') + ' · ' + it.source.condition)}</small>` : ''}
          </div>
          <div class="tr-qty">
            <button data-tq="${key}:${i}:-1">−</button>
            <span>×${it.qty}</span>
            <button data-tq="${key}:${i}:1">＋</button>
          </div>
          <button class="icon-btn tr-del" data-tdel="${key}:${i}">✕</button>
        </div>`,
    )
    .join('');
}

function openTradeRooms() {
  return groupAccount() ? groupStatus?.trades || [] : [];
}
function changeTradeTab(index, name = '') {
  if (tradeConfirmBusy) return;
  const previous = loadTrade();
  const next = selectTradeDraft(previous,index,name);
  if (!next) return;
  state.trade = {...previous,...next};
  if (!saveTrade()) state.trade = previous;
  renderTradeView();
}

function openNewTrade(trigger) {
  if (reusableDialog('newTradeSheet')) return;
  const root = document.createElement('div');
  root.id = 'newTradeSheet';
  root.className = 'deckpick-scrim card-transfer-backdrop';
  const invite = groupAccount()
    ? menuCardHtml('newTradeInvite', groupIcon, 'Invite a friend', 'Choose someone from your playgroup')
    : '';
  root.innerHTML = cardTransferDialogHtml(
    'New trade',
    '',
    `${invite ? invite + '<span class="trade-or">or</span>' : ''}
    <form id="newTradeForm">
      <label for="newTradePartner">Trading partner</label>
      <input id="newTradePartner" placeholder="Enter a name" maxlength="99" required enterkeyhint="done" autocomplete="off">
    </form>`,
    '<button type="submit" class="primary-btn" form="newTradeForm" disabled>Start trade</button>',
  );
  root.querySelector('.transfer-heading').insertAdjacentHTML(
    'afterbegin', `<span class="hub-icon" aria-hidden="true">${ICONS.trade}</span>`,
  );
  brSheetOpen(root, 'newTrade', () => trigger.focus({ preventScroll: true }));
  wireCardTransferDialog(root);
  const input = root.querySelector('#newTradePartner');
  const submit = root.querySelector('[type=submit]');
  input.oninput = () => { submit.disabled = !normalizeTradePartnerName(input.value); };
  input.form.onsubmit = (event) => {
    event.preventDefault();
    const name = normalizeTradePartnerName(input.value);
    if (!name || submit.disabled) return;
    submit.disabled = true;
    closeOverlayThen(() => changeTradeTab(-1, name));
  };
  root.querySelector('#newTradeInvite')?.addEventListener('click', () =>
    closeOverlayThen(() => openPlaygroup(false, '', true)),
  );
  input.focus({ preventScroll: true });
}

function paintTradeTabs() {
  const tabs = document.querySelector('.trade-page > .trade-tabs');
  if (!tabs) return;
  const current = loadTrade();
  const saved = current.drafts || [], rooms = openTradeRooms();
  const page = tabs.closest('main');
  const selected = rooms.find(t=>t.id===page.dataset.room);
  if (!selected && page.dataset.room) return renderTradeView();
  function openRoom(t) {
    // Keep the tab strip and navigation mounted when changing shared offers.
    const content=page.querySelector('.page-content');
    const footer=page.querySelector('.trade-toolbar-shell');
    page.dataset.room=t.id;
    const title=page.closest('#desktopTradePanel,.app')?.querySelector('.app-titlebar .brand-txt');
    if(title){
      title.classList.add('has-deck-subtitle');
      const subtitle=title.parentElement.querySelector('.trade-user') || document.createElement('span');
      subtitle.className='deck-title-subtitle trade-user';
      subtitle.replaceChildren(tradeProfileButton(t));
      title.after(subtitle);
    }
    content.classList.add('pg-body');
    content.scrollTop=0;
    const actions = document.createElement('div');
    actions.className = 'trade-toolbar trade-room-actions';
    actions.setAttribute('role','group');
    actions.setAttribute('aria-label','Trade summary');
    footer.replaceChildren(actions);
    showFriendOffer(content,t,t,actions);
  }
  const strip = document.createElement('div');
  strip.className = 'trade-tab-strip';
  tabs.replaceChildren(strip);
  function tab(label,click,icon='') {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-pressed',String(!click));
    button.innerHTML = icon;
    const text = document.createElement('span');
    text.textContent = icon===groupIcon ? label.trim().split(/\s+/)[0] : label;
    if (label) button.title=label;
    button.append(text);
    if (click) button.onclick = click;
    strip.append(button);
    return button;
  }
  const personal = saved.map((t,index)=>({name:t.partnerName, open:()=>changeTradeTab(index)}));
  personal.splice(current.activeTab || 0,0,{name:current.partnerName,open:selected ? renderTradeView : null});
  personal.forEach(({name,open},i)=>tab(name || (i===0 ? 'My trade' : 'Trade '+(i+1)),open));
  const visiblePeers=new Set();
  for (const t of rooms.filter(t=>{
    if(!t.remote)return true;
    if(selected?.handle===t.handle)return selected===t;
    if(visiblePeers.has(t.handle))return false;
    visiblePeers.add(t.handle);
    return true;
  })) tab(t.name || t.handle,selected===t ? null : ()=>{
    if (tradeConfirmBusy) return;
    openRoom(t);
    paintTradeTabs();
  },groupIcon).dataset.tradeId=t.id;
  {
    const plus = tab('', () => openNewTrade(plus), ICONS.plus);
    plus.setAttribute('aria-label','New trade');
    plus.setAttribute('aria-haspopup','dialog');
    plus.removeAttribute('aria-pressed');
    tabs.append(plus);
    const active = strip.querySelector('[aria-pressed=true]');
    if (active) strip.scrollLeft = active.offsetLeft - (strip.clientWidth-active.offsetWidth)/2;
  }
}

function tradeBalanceHtml(receive, give) {
  const missing = [...receive, ...give].some(item => item.eur == null);
  const cents = Math.round(tradeSideTotal(receive) * 100) - Math.round(tradeSideTotal(give) * 100);
  const label = missing ? 'Price missing' : !cents ? trS('Even trade.')
    : `${cents > 0 ? 'Pay' : 'Get'} <span class="tr-eur">€${(Math.abs(cents) / 100).toFixed(2)}</span>`;
  return `<div class="trade-verdict" role="status" aria-label="Trade difference">${label}</div>`;
}

function tradePageHtml() {
  loadTrade();

  const totA = tradeSideTotal(state.trade.a),
    totB = tradeSideTotal(state.trade.b);
  const allCards = state.trade.a.concat(state.trade.b);
  const missing = allCards.some((it) => it.eur == null);
  const dates = allCards.map(it=>it.guideDate).filter(Boolean).sort();
  const partner = state.trade.partnerName || 'Other person';
  const sideCard = (
    key,
    label,
    tot,
  ) => `<section class="panel-card trade-side" aria-label="${escapeHtml(label)}">
    ${toolPanelHeadingHtml(key === 'a' ? ICONS.imp : ICONS.exp, key === 'a' ? `<button type="button" id="tradePartnerName" class="trade-partner-name" aria-label="Edit trading partner name" title="Edit trading partner name">${escapeHtml(label)}${ICONS.edit}</button>` : label, key === 'a' ? 'Cards you receive' : 'Cards you give', `<strong class="trade-total">€${tot.toFixed(2)}</strong>`)}
    ${tradeRowsHtml(key)}
    <button type="button" class="hub-card trade-add" data-tradeadd="${key}"><span class="hub-icon" aria-hidden="true">${ICONS.plus}</span><span class="hub-copy"><strong>${trS('Add card')}</strong><small>${'Choose the exact printing'}</small></span><span class="hub-arrow" aria-hidden="true">›</span></button>
  </section>`;
  return /* HTML */ `<main class="hub-page tools-page trade-page">
    <nav class="trade-tabs" aria-label="Open trades"></nav>
    <div class="trade-toolbar-shell">
      <div class="trade-toolbar trade-room-actions" role="group" aria-label="Trade summary">
        <button type="button" id="tradeClear" class="trade-cancel" aria-label="Clear trade" title="Clear trade"
          ${!tradeConfirmBusy && tradeOccupied(state.trade) ? '' : 'disabled'}>Cancel trade</button>
        ${tradeBalanceHtml(state.trade.a, state.trade.b)}
        <button type="button" id="tradeConfirm" class="primary-btn"
          ${!tradeConfirmBusy && allCards.length ? '' : 'disabled'}>${trS('Confirm trade')}</button>
      </div>
    </div>
    <section class="hub-actions tool-sections" aria-label="${'Trade cards'}">
      ${sideCard('a', partner, totA)} ${sideCard('b', 'Me', totB)}
    </section>
    ${missing ? `<p class="hint">${trS('Partial totals. Check the printing and finish of cards without a price.')}</p>` : ''}
    ${dates.length ? `<p class="hub-footnote">Cardmarket Price Trend · ${escapeHtml(dates[0])}${dates.length < allCards.length ? ' · Includes fallback or unavailable prices' : ''}</p>` : ''}
  </main>`;
}

function viewTradeCard(item,change) {
  openCardInfo(colSlimCard(item),{readOnly:true,tradeItem:item,changeTrade:change});
}

function changeTradePrinting(button) {
  const [side, index] = button.dataset.tprint.split(':');
  const current = state.trade[side]?.[index];
  if (!current || tradeConfirmBusy) return;
  if (!current.source) return openTradePrints(side, colSlimCard(current), current);

  // An outgoing stack has to stay tied to a real collection location.
  const options = [];
  for (const item of collectionTrackedItems()) {
    if (playingNameKey(item.name) !== playingNameKey(current.name)) continue;
    const source = {binder:item.binder || null, condition:item.cond || 'NM'};
    if (sameTradePrinting(item,current) && tradeSourceMatches(item,current.source)) continue;
    const spare = collectionMoveSources(item,false).find(s=>s.type==='binder')?.quantity || 0;
    const held = [state.trade,...(state.trade.drafts || [])].flatMap(t=>t.b)
      .reduce((n,row)=>n+(row!==current && !row.external && sameTradePrinting(item,row)
      && (!row.source || tradeSourceMatches(item,row.source)) ? row.qty : 0),0);
    if (spare-held < current.qty) continue;
    const location = source.binder ? binderName(source.binder) || 'Binder' : 'Unsorted';
    const label = [(item.set || '').toUpperCase()+' #'+item.cn, item.foil?'Foil':'Nonfoil', location, source.condition];
    options.push({label:escapeHtml(label.join(' · ')),fn(){
      if (tradeConfirmBusy || state.trade[side][index] !== current) return;
      state.trade[side][index] = {
        name:item.name, set:item.set, set_name:item.set_name, cn:String(item.cn || ''),
        img:item.img, foil:!!item.foil, qty:current.qty, source, wb:item.border_color==='white'?1:0,
        type_line:item.type_line, colors:item.colors, rarity:item.rarity,
        cardmarketUrl:tradeCardmarketUrl(item), eur:Number(item.eur)||null, pt:0,
      };
      saveTrade();
      renderTradeView();
    }});
  }
  if (options.length) openTileMenu(button,options);
  else toast('No other printing has enough spare copies for this quantity.');
}

function wireTradePage() {
  document.querySelectorAll('[data-tprint]').forEach(button =>
    button.addEventListener('click',()=>changeTradePrinting(button)));
  loadTrade();
  paintTradeTabs();
  refreshTradePrices();
  document
    .querySelectorAll('[data-tradeadd]')
    .forEach((b) => b.addEventListener('click', () => openTradeAdd(b.dataset.tradeadd)));
  document.querySelectorAll('[data-tq]').forEach((b) =>
    b.addEventListener('click', () => {
      const [k, i, d] = b.dataset.tq.split(':');
      const it = state.trade[k] && state.trade[k][+i];
      if (!it) return;
      it.qty = Math.max(1, Math.min(Math.max(99, it.qty), it.qty + parseInt(d, 10)));
      saveTrade();
      renderTradeView();
    }),
  );
  document.querySelectorAll('[data-tdel]').forEach((b) =>
    b.addEventListener('click', () => {
      const [k, i] = b.dataset.tdel.split(':');
      if (!state.trade[k]) return;
      state.trade[k].splice(+i, 1);
      saveTrade();
      renderTradeView();
    }),
  );
  document.querySelectorAll('[data-tprev]').forEach(img=>{
    const row=img.closest('.trade-row');
    const [side,index]=img.dataset.tprev.split(':');
    const item=state.trade[side]?.[index];
    if (!item) return;
    const inspect=()=>{
      const tradeItems=state.trade[side].slice();
      const changeTrade=(offer)=>{
        const i=state.trade[side]?.indexOf(offer);
        if (i==null || i<0) return;
        const button=document.querySelector('[data-tprint="'+side+':'+i+'"]');
        if (button) changeTradePrinting(button);
      };
      openCardInfo(colSlimCard(item),{readOnly:true,tradeItem:item,tradeItems,changeTrade});
    };
    row.addEventListener('click',e=>{ if (!e.target.closest('button,a')) inspect(); });
    img.tabIndex=0;
    img.setAttribute('role','button');
    img.alt='Review '+item.name;
    img.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();inspect();}};
  });
  document.getElementById('tradeConfirm')?.addEventListener('click', confirmTrade);
  document.getElementById('tradeHistory')?.addEventListener('click', openTradeHistory);
  document.getElementById('tradePartnerName')?.addEventListener('click', () => {
    if (tradeConfirmBusy) return;
    openInAppPrompt(
      'Trading partner',
      'Name',
      state.trade.partnerName || '',
      (name) => {
        if (name === null) return;
        state.trade.partnerName = normalizeTradePartnerName(name);
        saveTrade();
        renderTradeView();
      },
      {
        maxLength: 99,
        saveOnDismiss: true,
        setup(input, finish) {
          if (!groupAccount()) return;
          const invite = document.createElement('button');
          invite.type = 'button';
          invite.className = 'ghost-btn';
          invite.textContent = 'Invite a friend';
          invite.onclick = () => { finish(null); openPlaygroup(false, '', true); };
          input.after(invite);
        },
      },
    );
  });
  document.getElementById('tradeClear')?.addEventListener('click', () => {
    if (tradeConfirmBusy) return;
    openInAppConfirm(
      trS('Clear the whole trade?'),
      (ok) => {
        if (!ok) return;
        resetCurrentTrade();
        saveTrade();
        renderTradeView();
      },
      { danger: true, ok: trS('Clear trade'), title: trS('Clear trade'), icon: 'trash' },
    );
  });
}

function tradeCollectionRemovals(gives) {
  const removals = new Map();
  const ordered = gives.slice().sort((a, b) => Number(!!b.source) - Number(!!a.source));
  for (const card of ordered) {
    if (card.external || isCollectionBasicLand(card)) continue;
    let remaining = card.qty;
    for (const item of state.collection.items) {
      if (!remaining) break;
      if (!sameTradePrinting(item, card) || (card.source && !tradeSourceMatches(item, card.source)))
        continue;
      const reserved = removals.get(item) || 0;
      const spare = collectionMoveSources(item,false).find(s=>s.type==='binder')?.quantity || 0;
      const count = Math.min(remaining, Math.max(0, spare - reserved));
      if (count > 0) removals.set(item, reserved + count);
      remaining -= count;
    }
    if (remaining > 0 && card.source) {
      toast(
        `There aren’t enough copies of ${card.name} in the original location. Adjust the trade and try again.`,
      );
      return null;
    }
  }
  return removals;
}

function confirmTrade() {
  if (tradeConfirmBusy) return;
  loadTrade();
  const original = state.trade;
  const snapshot = captureTradeHistory(original);
  const gives = snapshot.b,
    gets = snapshot.a;
  if (!gives.length && !gets.length) return;
  const q =
    'Confirm this trade? Cards you receive join your collection and cards you give leave it.';
  openInAppConfirm(
    q,
    async (okd) => {
      if (!okd || tradeConfirmBusy) return;
      tradeConfirmBusy = true;
      document
        .querySelectorAll(
          '#tradeConfirm, #tradeClear, #tradePartnerName, [data-tradeadd], [data-tq], [data-tdel]',
        )
        .forEach((button) => (button.disabled = true));
      try {
        const _memo = {};
        const received = [];
        for (const it of gets) {
          if (isCollectionBasicLand(it)) continue;
          const neu = {
            name: it.name,
            set: it.set || '',
            set_name: it.set_name || '',
            cn: it.cn || '',
            img: it.img || '',
            type_line: it.type_line || '',
            colors: it.colors || [],
            rarity: it.rarity || '',
            border_color: it.wb ? 'white' : '',
            eur: it.eur != null ? it.eur : null,
            foil: it.foil ? true : undefined,
            cond: 'NM',
            qty: it.qty,
            binder: null,
            addedAt: Date.now(),
          };
          neu.binder = ruledBinders().length ? await routeBinder(neu, _memo) : null;
          received.push(neu);
        }
        const removals = tradeCollectionRemovals(gives);
        if (!removals) return;
        // Existing stock is debited before adding incoming copies of the same printing.
        for (const [item, quantity] of removals) item.qty = Number(item.qty ?? 1) - quantity;
        state.collection.items = state.collection.items.filter((item) => Number(item.qty ?? 1) > 0);
        for (const it of received) {
          const same = state.collection.items.find(
            (x) =>
              x.name === it.name &&
              x.set === it.set &&
              (x.cn || '') === it.cn &&
              x.cond === 'NM' &&
              !!x.foil === !!it.foil &&
              (x.binder || null) === (it.binder || null),
          );
          if (same) same.qty += it.qty;
          else state.collection.items.unshift(it);
          state.collection.wantsManual = (state.collection.wantsManual || []).filter(
            (w) => w.name !== it.name,
          );
        }
        saveCollection();
        completeTradeHistory(snapshot, original);
        saveTrade();
        tradeFireworks();
        // The new cards wait unfiled on the collection page — land there so
        // filing them into a binder is the natural next tap.
        setTimeout(() => switchPage('collection'), 900);
        toast(trS('Trade confirmed. Enjoy the new cards.') + ' 🎆');
      } catch (error) {
        console.error(error);
        toast('Could not complete the trade. Please try again.');
      } finally {
        tradeConfirmBusy = false;
        if (tradeViewOpen()) renderTradeView();
      }
    },
    { ok: trS('Confirm trade'), title: trS('Confirm trade'), icon: 'trade' },
  );
}

function tradeFireworks() {
  // A short burst of house-colored sparks. Skipped entirely for players who
  // prefer reduced motion.
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const wrap = document.createElement('div');
    wrap.className = 'fw-wrap';
    document.body.appendChild(wrap);
    const colors = ['#C9A24B', '#F5EDD3', '#E07818', '#7B5CD6', '#1F9A63'];
    for (let b = 0; b < 3; b++) {
      const cx = 20 + Math.random() * 60,
        cy = 22 + Math.random() * 36; // viewport %
      for (let i = 0; i < 22; i++) {
        const p = document.createElement('span');
        p.className = 'fw-p';
        p.style.left = cx + '%';
        p.style.top = cy + '%';
        p.style.background = colors[(Math.random() * colors.length) | 0];
        wrap.appendChild(p);
        const a = Math.random() * Math.PI * 2,
          r = 40 + Math.random() * 80;
        p.animate(
          [
            { transform: 'translate(0,0) scale(1)', opacity: 1 },
            {
              transform: `translate(${Math.cos(a) * r}px, ${Math.sin(a) * r + 30}px) scale(0.4)`,
              opacity: 0,
            },
          ],
          {
            duration: 900 + Math.random() * 500,
            delay: b * 180,
            easing: 'cubic-bezier(0.1,0.8,0.3,1)',
            fill: 'forwards',
          },
        );
      }
    }
    setTimeout(() => wrap.remove(), 2100);
  } catch (e) {}
}
