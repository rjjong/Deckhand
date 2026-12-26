import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

// Some templates have no machine-readable query. Use narrow matches for these
// roles, never count the named pieces alone. Prefer upstream queries when added.
const roleQueries = {
  82:'t:creature o:/\\{T\\}: Add (two|three|\\{.\\}\\{.\\})/',
  84:'is:permanent (o:"you can’t lose the game" or o:"don’t lose the game for having 0 or less life")',
  85:'o:"creatures you control have haste" or o:"equipped creature has haste" or o:"equipped creature has hexproof and haste"',
  87:'o:"equipped creature has deathtouch" or o:"creatures you control have deathtouch" or o:"target creature gains deathtouch"',
  88:'!"Time Warp" or !"Temporal Manipulation" or !"Capture of Jingzhou" or !"Time Stretch" or !"Walk the Aeons"',
  92:'t:creature o:/when ~ enters, create (two|three|four|five) .*creature tokens/',
  96:'is:permanent o:"{T}: ~ deals 1 damage to any target"',
  99:'o:/at the beginning of your (upkeep|end step), create .*creature token/',
  101:'o:"prevent all combat damage that would be dealt this turn." -o:"except" -o:"unless" -o:"if " -o:"attacking creatures" -o:"to and by"',
  106:'is:permanent o:/whenever a land you control enters, create .*creature token/',
  109:'o:"all creatures get -1/-1" or o:"creatures get -1/-1 until end of turn"',
  110:'t:creature mv=1 o:/when ~ dies, create .*creature token/',
  112:'is:permanent o:"creatures you control get +1/+1"',
  118:'o:"target land you control becomes" o:creature',
  119:'o:"tap an untapped creature you control:"',
  120:'t:creature o:/when ~ enters, create (a |an |two |three |four |five ).*creature token/',
  152:'t:creature o:"prepared"',
  157:'t:creature o:/when ~ enters, you gain (4|5|6|7|8|9|10) life/',
  183:'t:creature o:/when ~ enters, earthbend/',
  195:'o:"one or more +1/+1 counters" o:"instead" -o:"-1/-1"',
  196:'o:"each other creature you control enters with an additional +1/+1 counter"',
  197:'!"Apocalypse Hydra" or !"Hamlet Vanguard" or !"Prime Speaker Zegana" or !"Cryptborn Horror"',
  199:'is:permanent (o:"untap all lands you control" or o:"untap up to five lands")',
  204:'t:creature mv=1 o:/when ~ dies, create .*creature token/',
  249:'t:creature (o:"enters, add one mana of any color" or o:"enters, add {U}" or o:"enters, create a Treasure token")',
};

// Spellbook publishes Scryfall queries for interchangeable combo pieces.
// Cache each complete result separately so rebuilds can resume safely.
export async function resolveTemplates(templates, dir='var/combo-templates') {
  await mkdir(dir,{recursive:true});
  const result = new Map();
  for (const {id,scryfallApi:published} of templates) {
    const scryfallApi=published || (roleQueries[id] && 'https://api.scryfall.com/cards/search?q='+encodeURIComponent('('+roleQueries[id]+') legal:commander'));
    if (!scryfallApi) continue;
    const file = dir+'/'+createHash('sha256').update(scryfallApi).digest('hex')+'.json';
    let cached;
    try { cached = JSON.parse(await readFile(file,'utf8')); } catch {}
    if (cached) result.set(id,cached.names);
    if (cached && Date.now()-cached.time < 30*86400000) continue;
    try {
      const names = [];
      let page = scryfallApi;
      while (page) {
        const url = new URL(page);
        if (url.origin !== 'https://api.scryfall.com' || url.pathname !== '/cards/search') throw Error('Invalid template URL');
        await wait(230);
        const response = await fetch(url,{headers:{'User-Agent':'DeckhandComboCatalog/1.0 (https://mtgdeckhand.com)',Accept:'application/json'},signal:AbortSignal.timeout(30000)});
        if (response.status === 429) throw Error('Rate limited');
        if (!response.ok) throw Error('HTTP '+response.status);
        const data = await response.json();
        for (const card of data.data) {
          if (id===152 && !published && !/^\{[1WUBRG]\}$/.test(card.card_faces?.[1]?.mana_cost)) continue;
          if (card.name) names.push(card.name);
        }
        page = data.has_more ? data.next_page : null;
      }
      await writeFile(file,JSON.stringify({time:Date.now(),names}));
      result.set(id,names);
    } catch (error) {
      console.warn('Combo template',id,error.message);
      if (!cached || error.message==='Rate limited') throw error;
    }
  }
  return result;
}
