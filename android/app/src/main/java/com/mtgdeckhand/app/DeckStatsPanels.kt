package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.*
import java.text.SimpleDateFormat
import java.util.*
import kotlin.math.*

internal val curvePalette=listOf(0xfff2db99,0xff65b4eb,0xff9889ab,0xffed7667,0xff67ba89,0xffdcad52,0xffacb7bd).map{Color(it)}
internal val curveTypes=linkedMapOf(
    "Creature" to Color(0xff53b897), "Instant" to Color(0xff62acf1),
    "Sorcery" to Color(0xffec7a68), "Artifact" to Color(0xff96a8c1),
    "Enchantment" to Color(0xffb589ed), "Planeswalker" to Color(0xffefb958),
    "Battle" to Color(0xffdb73a5), "Land" to Color(0xffae926d), "Other" to Color(0xff85918c)
)
private const val colors="WUBRG"
private val subtypePattern=Regex("""Time Lord\b|\S+""")

internal fun topSubtypes(cards:List<Copy>,rows:Map<String,OracleRow>,type:String):List<Pair<String,Int>>{
    val counts=mutableMapOf<String,Int>()
    for(card in cards){
        if(!card.inDeck())continue
        val line=rows[card.name.lowercase()]?.frontType()?:continue
        if(type !in line.substringBefore('—').split(' '))continue
        for(match in subtypePattern.findAll(line.substringAfter('—',""))){
            counts[match.value]=counts.getOrDefault(match.value,0)+card.qty
        }
    }
    return counts.toList().sortedWith(compareByDescending<Pair<String,Int>>{it.second}.thenBy{it.first}).take(5)
}

@Composable
internal fun TopSubtypes(cards:List<Copy>,rows:Map<String,OracleRow>){
    var type by androidx.compose.runtime.saveable.rememberSaveable{mutableStateOf("Creature")}
    val groups=remember(cards,rows,type){topSubtypes(cards,rows,type)}
    Frame("Top subtypes"){
        Choice("Card type",curveTypes.keys.filter{it!="Other"},type){type=it}
        if(groups.isEmpty())Text("No subtypes for this type",color=Muted,fontSize=13.sp)
        for((name,n) in groups){
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                Text(name,fontSize=14.sp)
                Text(n.toString(),fontSize=14.sp)
            }
            LinearProgressIndicator(progress={n.toFloat()/groups.first().second},
                modifier=Modifier.fillMaxWidth().padding(bottom=6.dp),color=curveTypes.getValue(type),
                trackColor=Muted.copy(.16f),drawStopIndicator={})
        }
    }
}

internal fun curveColors(cards:List<Copy>,rows:Map<String,OracleRow>,byType:Boolean=false):List<IntArray>{
    val bars=List(8){IntArray(if(byType)curveTypes.size else 7)}
    for(card in cards.filter{it.inDeck()}){
        val row=rows[card.name.lowercase()]?:continue
        val mv=row.mv?:continue
        if(row.land())continue
        val index=if(byType)curveTypes.keys.indexOf(row.statsType()) else {
            val pips=colors.filter{it in row.mana.orEmpty().substringBefore("//")}
            when(pips.length){0->6;1->colors.indexOf(pips.first());else->5}
        }
        bars[mv.toInt().coerceIn(0,7)][index]+=card.qty
    }
    return bars
}

// Match the web report's estimate of drawing the necessary colored sources by turn MV.
internal fun spellOdds(cards:List<Copy>,rows:Map<String,OracleRow>):List<Pair<Copy,Double>>{
    val main=cards.filter{it.section.isEmpty()}
    val n=main.sumOf{it.qty}
    val sources=colors.associateWith{color->main.sumOf{if(color in rows[it.name.lowercase()]?.produces.orEmpty())it.qty else 0}}
    val logFact=DoubleArray(n+1)
    for(i in 2..n)logFact[i]=logFact[i-1]+ln(i.toDouble())
    fun choose(a:Int,b:Int)=if(b !in 0..a)Double.NEGATIVE_INFINITY else logFact[a]-logFact[b]-logFact[a-b]
    val symbols=Regex("""\{([WUBRG])\}""")
    return main.distinctBy{it.name}.mapNotNull{card->
        val row=rows[card.name.lowercase()]?:return@mapNotNull null
        if(row.land())return@mapNotNull null
        val cost=symbols.findAll(row.mana.orEmpty().substringBefore("//")).groupingBy{it.value[1]}.eachCount()
        if(cost.isEmpty())return@mapNotNull null
        val draw=min(n,7+max(1,row.mv?.roundToInt()?:1))
        var odds=1.0
        for((color,need) in cost){
            val s=sources.getValue(color)
            val miss=(0 until need).sumOf{x->exp(choose(s,x)+choose(n-s,draw-x)-choose(n,draw))}
            odds*=if(s<need)0.0 else (1-miss).coerceIn(0.0,1.0)
        }
        card to odds
    }.sortedBy{it.second}
}

@Composable
internal fun Castability(cards:List<Copy>,rows:Map<String,OracleRow>,open:(Copy)->Unit){
    val odds=remember(cards,rows){spellOdds(cards,rows)}
    val gallery=LocalGallery.current
    var expanded by remember{mutableStateOf(false)}
    Frame("Castability"){
        if(odds.isEmpty())Text("No colored spells to evaluate.",color=Muted)
        else{
            Text("On-curve color availability · %.0f%%".format(100*odds.map{it.second}.average()))
            Text("Hardest to cast first",fontSize=12.sp,color=Muted)
            for((card,p) in if(expanded)odds else odds.take(5)){
                Row(Modifier.fillMaxWidth().clickable{gallery(odds.map{it.first});open(card)},verticalAlignment=Alignment.CenterVertically){
                    AsyncImage(photo(card.printing),null,Modifier.size(32.dp,45.dp))
                    Text(card.name,Modifier.weight(1f).padding(horizontal=8.dp),fontSize=14.sp)
                    Text("%.0f%%".format(100*p),color=if(p<.7)IssueRed else if(p<.9)WarningYellow else Color(0xff56bf86))
                }
            }
            if(odds.size>5)TextButton(onClick={expanded=!expanded}){Text(if(expanded)"Show fewer" else "All ${odds.size} spells")}
        }
    }
}

@Composable
internal fun HandTester(cards:List<Copy>,open:(Copy)->Unit){
    val gallery=LocalGallery.current
    val pool=remember(cards){cards.filter{it.section==""}.flatMap{c->List(c.qty){c}}}
    if(pool.isEmpty())return
    var library by remember(pool){mutableStateOf(pool.shuffled())}
    var starting by remember(pool){mutableIntStateOf(min(7,pool.size))}
    var count by remember(pool){mutableIntStateOf(starting)}
    val scroll=rememberLazyListState()
    LaunchedEffect(library,count){scroll.scrollToItem(if(count>starting)count-1 else 0)}
    Frame("Hand tester"){
        LazyRow(state=scroll,horizontalArrangement=Arrangement.spacedBy(5.dp)){
            items(library.take(count)){card->
                AsyncImage(photo(card.printing,"normal"),card.name,Modifier.size(106.dp,148.dp).clickable{
                    gallery(library.take(count));open(card)
                })
            }
        }
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
            OutlinedButton(border=BorderStroke(1.dp,Accent.copy(.65f)),contentPadding=PaddingValues(horizontal=9.dp),onClick={library=pool.shuffled();starting=min(7,pool.size);count=starting}){Text("New hand")}
            OutlinedButton(border=BorderStroke(1.dp,Accent.copy(.65f)),contentPadding=PaddingValues(horizontal=9.dp),enabled=starting>1,onClick={library=pool.shuffled();starting--;count=starting}){Text("Mulligan")}
            OutlinedButton(border=BorderStroke(1.dp,Accent.copy(.65f)),contentPadding=PaddingValues(horizontal=9.dp),enabled=count<pool.size,onClick={count++}){Text("Draw")}
        }
        Text("$count in hand · ${pool.size-count} remaining",color=Muted,fontSize=12.sp)
    }
}

private val maybeSummary = Regex("""^(Added|Removed) (\d+ × .+) (?:to |from |· )Maybeboard$""")

private fun DeckChange.label():String{
    val action=when(type){
        "add"->"Added";"remove"->"Removed";"addMaybe"->"Added · Maybe";"removeMaybe"->"Removed · Maybe"
        "addSide"->"Added to Sideboard";"removeSide"->"Removed from Sideboard";"admiral"->"Set commander";"admiralOff"->"Removed commander"
        "moveBoard"->"Moved to $to";"toMaybe"->"Moved to Maybeboard";"toMain"->"Moved to main deck"
        "companion"->"Set companion";"created"->"Created";"bulk"->"";else->type
    }
    val description = if(type=="bulk") name.replace(maybeSummary) {
        "${it.groupValues[1]} · Maybe · ${it.groupValues[2]}"
    } else name
    return listOf(action,description,if(undone)"Undone" else "").filter{it.isNotBlank()}.joinToString(" · ")
}

@Composable
internal fun StatsHistory(history:List<DeckChange>,cards:List<Copy>,open:(Copy)->Unit){
    var full by remember{mutableStateOf(false)}
    val events=remember(history,cards){history.ifEmpty{
        cards.filter{it.addedAt>0}.sortedByDescending{it.addedAt}.map{DeckChange(it.shelf,it.addedAt,if(it.section=="Maybeboard")"addMaybe" else "add",it.name,it.printing)}
    }}
    val date=remember{SimpleDateFormat("dd MMM yyyy",Locale.getDefault())}
    val time=remember{SimpleDateFormat("HH:mm",Locale.getDefault())}
    @Composable fun entry(e:DeckChange){
        val name=if(e.type=="bulk")e.name.substringAfter(" × ").substringBefore(" · ")
            .replace(Regex(" (to|from) (Sideboard|Maybeboard|Commander|Companion)$"),"") else e.name
        val card=if(e.type=="created")null else cards.find{it.printing==e.printing}?:cards.find{it.name==name && e.printing==null}
            ?:if(e.printing!=null || name.isNotEmpty() && e.type in listOf("add","remove","addMaybe","removeMaybe","bulk"))
                Copy("",e.printing?:"name:$name",name) else null
        Row(verticalAlignment=Alignment.CenterVertically,modifier=Modifier.clickable(enabled=card!=null){
            full=false;card?.let(open)
        }.padding(vertical=3.dp)){
            val id=card?.printing
            if(id!=null)AsyncImage(photo(id),null,Modifier.size(31.dp,43.dp))
            Text(e.label(),Modifier.weight(1f).padding(horizontal=7.dp),fontSize=13.sp)
            Text(time.format(Date(e.ts)),color=Muted,fontSize=12.sp)
        }
    }
    Frame("Recent changes"){
        if(events.isEmpty())Text("No changes logged yet.",color=Muted)
        events.take(4).groupBy{date.format(Date(it.ts))}.forEach{(day,entries)->
            Text(day,color=Muted,fontSize=12.sp)
            entries.forEach{entry(it)}
        }
        if(events.isNotEmpty())TextButton(onClick={full=true}){Text("Full history")}
    }
    if(full)AlertDialog(onDismissRequest={full=false},title={Text("Deck history")},text={
        LazyColumn{
            events.groupBy{date.format(Date(it.ts))}.forEach{(day,entries)->
                item{CategoryLabel(day)}
                items(entries){entry(it)}
            }
        }
    },confirmButton={TextButton(onClick={full=false}){Text("Close")}})
}

private val tokenArtCache=android.util.LruCache<String,String>(256)
@Composable
private fun TokenImage(name:String,printing:String?){
    var id by remember(name,printing){mutableStateOf(printing?:tokenArtCache.get(name))}
    var failed by remember(id){mutableStateOf(false)}
    LaunchedEffect(name,printing,failed){
        if(id!=null && !failed)return@LaunchedEffect
        if(!name.matches(Regex("[\\p{L} '’,-]{1,60}")))return@LaunchedEffect
        try{
            val card=api.tokenArt("t:token !\"$name\"").data.firstOrNull{it.name.equals(name,true)}
            if(card!=null && id!=card.id){
                tokenArtCache.put(name,card.id)
                id=card.id
            }
        }catch(e:CancellationException){throw e}catch(_:Exception){failed=true}
    }
    Box(Modifier.size(64.dp,90.dp),contentAlignment=Alignment.Center){
        if(id==null || failed)BinderIcon("token",28.dp)
        else AsyncImage(photo(id!!,"normal"),name,Modifier.fillMaxSize(),onError={failed=true})
    }
}

private val tokenCache=android.util.LruCache<String,List<CardPart>>(512)
private val tokenRules=Regex("""\b(tokens?|investigate|amass|incubate|fabricate|mobilize|myriad|living weapon|for mirrodin|offspring|embalm|eternalize|populate|venture|tempted|monarch|initiative)\b""",RegexOption.IGNORE_CASE)

@Composable
internal fun TokenPanel(cards:List<Copy>,rows:Map<String,OracleRow>){
    val sources=remember(cards,rows){cards.filter{it.inDeck()}.mapNotNull{rows[it.name.lowercase()]}
        .filter{tokenRules.containsMatchIn(it.rules)}.distinctBy{it.name}}
    var retry by remember{mutableIntStateOf(0)}
    var tokens by remember(sources){mutableStateOf<Map<String,List<Pair<CardPart,String>>>?>(null)}
    var failed by remember(sources){mutableStateOf(false)}
    LaunchedEffect(sources,retry){
        failed=false
        tokens=null
        val result=mutableListOf<Pair<CardPart,String>>()
        for(batch in sources.chunked(70)){
            val missing=batch.filter{tokenCache.get(it.name)==null}
            if(missing.isNotEmpty())try{
                val data=api.related(mapOf("identifiers" to missing.map{mapOf("name" to it.name.substringBefore(" // "))})).data
                for(source in missing){
                    val match=data.find{it.name.substringBefore(" // ").equals(source.name.substringBefore(" // "),true)}
                    if(match==null)failed=true else tokenCache.put(source.name,match.all_parts.orEmpty().filter{it.component=="token"})
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){failed=true}
            for(source in batch){
                val parts=tokenCache.get(source.name).orEmpty()
                val replacementOnly=source.rules.contains(Regex("""would (be )?creat""",RegexOption.IGNORE_CASE)) &&
                    !source.rules.split('.', '\n').any{it.contains("create",true) && !it.contains("would",true)}
                for(part in parts)if(!replacementOnly || source.rules.contains(part.name,true))result.add(part to source.name)
                if(parts.isEmpty()){
                    val rules=source.rules.replace(Regex("""[^.\n]*would (be )?creat[^.\n]*""",RegexOption.IGNORE_CASE),"")
                    val names=Regex("""\b([A-Z][a-z]+)(?: artifact| creature)? tokens?\b""").findAll(rules).map{it.groupValues[1]}.toMutableSet()
                    if("investigate" in rules.lowercase())names.add("Clue")
                    for(name in names)result.add(CardPart("",name,"token",null) to source.name)
                }
            }
        }
        tokens=result.groupBy{it.first.name}.toSortedMap()
    }
    Frame("Tokens"){
        if(tokens==null)Loading()
        else if(tokens.isNullOrEmpty() && !failed)Text("No tokens found.",color=Muted)
        for((name,entries) in tokens.orEmpty()){
            Row(verticalAlignment=Alignment.CenterVertically){
                TokenImage(name,entries.firstOrNull{it.first.id.length==36}?.first?.id)
                Column(Modifier.padding(start=8.dp)){
                    Text(name)
                    Text(entries.first().second + if(entries.any{it.second!=entries.first().second})"…" else "",color=Muted,fontSize=12.sp)
                }
            }
        }
        if(failed)TextButton(onClick={retry++}){Text("Incomplete token data · Retry")}
    }
}
