// Both the browser and the server use the same normalized name index. A
// template can take a card only if a separate copy remains after fixed slots.
function comboName(value) {
  return String(value || '').trim().toLowerCase().replaceAll('’', "'");
}

function createComboIndex(data) {
  const ids = new Map(data.names.map((name,i)=>[comboName(name),i]));
  for (const [i,name] of data.names.entries()) {
    if (!name.includes(' // ')) continue;
    const front = comboName(name.split(' // ')[0]);
    if (!ids.has(front)) ids.set(front,i);
  }
  const pools = new Map(Object.entries(data.pools).map(([id,p])=>[-Number(id),new Set(p.cards)]));
  // Server-side tile estimates only need pairs. Cache those rows per anchor.
  const pairs = new Map();
  return function findCombos(main,leaders,commander=true,pairsOnly=false) {
    const held = new Map(), command = new Set(), matches = new Map();
    for (const card of [...leaders,...main]) {
      const id = ids.get(comboName(card?.name));
      if (id==null) continue;
      held.set(id,(held.get(id)||0)+1);
      if (leaders.includes(card)) command.add(id);
    }
    const owned = Array.from(held.keys());
    for (const id of owned) {
      const group = data.groups[id];
      if (!group) continue;
      if (pairsOnly && !pairs.has(id)) pairs.set(id,group.split('\n').filter(row=>row.split(' ').length===6));
      for (const row of pairsOnly ? pairs.get(id) : group.split('\n')) {
        const [variant,effect,mask,status,...slots] = row.split(' ');
        if (status==='example' || (commander && status==='banned') || (pairsOnly && slots.length!==2)) continue;
        const pieces = slots.map(Number);
        if (!pieces.every(n=>n<0 || held.has(n))) continue;
        const chosen = [];
        function fill(i) {
          if (i===pieces.length) return true;
          const slot=pieces[i];
          for (const n of slot<0 ? owned : [slot]) {
            if (slot<0 && !pools.get(slot)?.has(n)) continue;
            if ((Number(mask) & (1<<i)) && !command.has(n)) continue;
            if (!held.get(n)) continue;
            held.set(n,held.get(n)-1);
            chosen[i]=n;
            const ok=fill(i+1);
            held.set(n,held.get(n)+1);
            if (ok) return true;
          }
          return false;
        }
        if (!fill(0)) continue;
        // A specific recipe can also satisfy a generic one with the same result.
        const key = effect + ':' + [...chosen].sort((a,b)=>a-b).join(',');
        if (!matches.has(key) || pieces.every(n=>n>=0))
          matches.set(key,{id:variant, cards:chosen.map(n=>data.names[n]),result:data.effects[effect]});
      }
    }
    return Array.from(matches.values()).sort((a,b)=>a.cards.length-b.cards.length || a.cards[0].localeCompare(b.cards[0]));
  };
}

if (typeof module !== 'undefined' && module.exports)
  module.exports = { createComboIndex };
