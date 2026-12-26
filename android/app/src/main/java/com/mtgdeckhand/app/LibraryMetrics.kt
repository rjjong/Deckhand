package com.mtgdeckhand.app

import androidx.compose.runtime.*
import kotlinx.coroutines.*

data class PriceIdentity(val normalized:String,val identity:String?,val eur:Double?,val foilEur:Double?)
data class ShelfMetrics(val price:Double?,val estimated:Boolean,val colors:String,val bracket:Int?=null,val warning:Boolean=false,val landAdvice:String?=null){
    fun label()=if(price==null)"—" else "€%.2f".format(price)
}

internal fun metrics(cards:List<Copy>,rows:Map<String,PriceIdentity>,deck:Boolean):ShelfMetrics{
    val leaders=cards.filter{it.section=="Commander"}
    val colors=(if(leaders.isEmpty())cards else leaders)
        .mapNotNull{rows[it.name.lowercase()]?.identity}
    val identity=if(!deck || colors.isEmpty())"" else
        "WUBRG".filter{symbol->colors.any{symbol in it}}.ifBlank{"C"}
    var estimated=false
    var sum=0.0
    var priced=0
    for(card in cards){
        val row=rows[card.name.lowercase()]
        val price=card.eur?:run{
            estimated=true
            if(card.foil)row?.foilEur?:row?.eur else row?.eur
        }
        if(price!=null && price.isFinite() && price>=0){
            sum+=card.qty*price
            priced+=card.qty
        }
    }
    return ShelfMetrics(sum.takeIf{cards.isEmpty() || priced>0},estimated,identity)
}

@Composable
internal fun libraryMetrics(cache:OfflineCards,groups:Map<String,List<Copy>>,shelves:List<Shelf>,revision:Long,custom:Map<String,List<String>>):Map<String,ShelfMetrics>{
    // Favorites and quantity changes reuse the same catalog rows.
    val metadata=remember(cache.edition,cache.supplements){java.util.concurrent.ConcurrentHashMap<String,PriceIdentity>()}
    val details=remember(cache.edition,cache.supplements){java.util.concurrent.ConcurrentHashMap<String,OracleRow>()}
    val context=androidx.compose.ui.platform.LocalContext.current
    val dir=context.cacheDir
    val labels by produceState<Map<String,List<String>>>(emptyMap(),cache.edition,cache.supplements){
        value=withContext(Dispatchers.IO){
            // Read the tag file once per catalog, never on a quantity or favorite change.
            try{loadTags(dir,null)}catch(e:CancellationException){throw e}catch(_:Exception){emptyMap()}
        }
    }
    val result by produceState<Map<String,ShelfMetrics>>(emptyMap(),groups,shelves,cache.edition,revision,cache.supplements,labels,custom){
        value=withContext(Dispatchers.IO){
            val decks=shelves.filter{it.deck}.associateBy{it.id}
            val names=groups.values.asSequence().flatten().map{it.name.lowercase()}.distinct().toList()
            names.filterNot{metadata.containsKey(it)}.chunked(500).forEach{batch->
                cache.dao.metadata(batch).associateByTo(metadata){it.normalized}
            }
            decks.keys.flatMap{groups[it].orEmpty()}.map{it.name.lowercase()}.distinct()
                .filterNot{details.containsKey(it)}.chunked(500).forEach{batch->
                    cache.dao.facts(batch).associateByTo(details){it.normalized}
                }
            val tags=details.values.associate{it.name to (custom[it.name].orEmpty()+labels[it.oracleId].orEmpty())}
            (groups.keys+decks.keys).associateWith{id->
                val cards=groups[id].orEmpty()
                val deck=decks[id]
                val total=metrics(cards,metadata,deck!=null)
                val pairs=if(deck?.format.equals("commander",true) && deck?.bracket==null && cards.isNotEmpty())
                    combos(context.assets)?.matches(cards,true,pairsOnly=true).orEmpty() else emptyList()
                if(deck==null)total else total.copy(bracket=bracket(deck,cards,details,pairs),
                    landAdvice=if(deck.houseRules?.get("suppressLandWarning")==true)null else landWarning(deck.format,landFacts(cards,details,tags,deck.landSettings?.mdfc!=false),deck.landSettings?:LandSettings()),
                    warning=analyze(deck,cards,details).issues.isNotEmpty())
            }
        }
    }
    return result
}

internal fun editedAgo(timestamp:Long,now:Long):String {
    val minutes=(now-timestamp)/60000
    if(minutes<1)return "Just now"
    val (value,unit)=when{
        minutes<60->minutes to "minute"
        minutes<1440->minutes/60 to "hour"
        minutes<10080->minutes/1440 to "day"
        minutes<43200->minutes/10080 to "week"
        minutes<525600->minutes/43200 to "month"
        else->minutes/525600 to "year"
    }
    return "$value $unit"+(if(value==1L)"" else "s")+" ago"
}
