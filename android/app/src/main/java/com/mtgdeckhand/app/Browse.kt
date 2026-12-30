package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.*

internal fun manaColorLabel(colors:String)=identities.filterValues{it in colors}.keys.joinToString(", ")
private val identities=mapOf("White" to "W","Blue" to "U","Black" to "B","Red" to "R","Green" to "G","Colorless" to "C")
private val types=listOf("Creature","Instant","Sorcery","Artifact","Enchantment","Planeswalker","Land","Battle")

data class Criteria(val type:String="Any",val color:String="Any",val cost:String="Any",
    val rarities:Set<String> = emptySet(),val format:String="Any",val text:String="",val extra:SearchExtras=SearchExtras(),val hideIllegal:Boolean=true) : java.io.Serializable {
    val active get()=this!=Criteria()
    val symbol get()=identities[color].orEmpty()
    val mv get()=cost.take(1).toIntOrNull()?:-1
    val legal get()=deckFormats.entries.find{it.value==format}?.key.orEmpty()
    fun searchFormat(deckFormat:String?):String = legal.ifEmpty {
        deckFormat?.lowercase()?.takeIf{hideIllegal && (it=="commander" || it in legalityOrder)}.orEmpty()
    }
    fun toggleRarity(label:String):Criteria {
        val key=label.lowercase()
        return copy(rarities=if(key in rarities)rarities-key else rarities+key)
    }
    fun query(name:String)=listOfNotNull(
        name.takeIf{it.isNotBlank()}?.let{"($it)"},
        if(type!="Any") "t:$type" else null,
        if(symbol=="C") "id:c" else if(symbol.isNotEmpty()) "id>=$symbol" else null,
        if(mv==7) "mv>=7" else if(mv>=0) "mv=$mv" else null,
        when(rarities.size){
            0 -> null
            1 -> "r:${rarities.first()}"
            else -> rarities.joinToString(" OR ","(",")"){"r:$it"}
        },
        if(legal!="") "f:$legal" else null,
        if(text.isNotBlank()) "o:\""+text.replace("\"","\\\"")+"\"" else null
    ).joinToString(" ")
}

@Composable
fun SearchOptions(current:Criteria,close:()->Unit,apply:(Criteria)->Unit){
    var draft by remember { mutableStateOf(current) }
    val updated=draft.copy(text=draft.text.trim())
    ToolPage("Advanced search",{if(updated!=current)apply(updated) else close()},{draft=Criteria()}){
        CriteriaFields(draft,advanced=true,leading={
            FilterSwitch("Hide illegal cards and Un-sets",draft.hideIllegal){draft=draft.copy(hideIllegal=it)}
        }){draft=it}
    }
}

@Composable
internal fun ManaOptions(color:String,mv:String,onColor:(String)->Unit,onMana:(String)->Unit){
    @Composable fun options(title:String,options:Map<String,String>,selected:String,choose:(String)->Unit){
        FilterLabel(title,Modifier.padding(start=3.dp,top=6.dp))
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(3.dp)){
            for((name,symbol) in options){
                val active=selected==name
                val shape=RoundedCornerShape(9.dp)
                Box(Modifier.weight(1f).height(42.dp).background(if(active)Accent.copy(.23f) else Foreground.copy(.05f),shape)
                    .border(1.dp,if(active)Accent else Foreground.copy(.12f),shape)
                    .clickable(onClickLabel=name){choose(if(active)"Any" else name)},contentAlignment=Alignment.Center){
                    if(name=="7+")Text(name,fontSize=12.sp) else ManaSymbol(symbol,Modifier.size(21.dp))
                }
            }
        }
    }
    options("Color identity",identities,color,onColor)
    options("Mana value",listOf("0","1","2","3","4","5","6","7+").associateWith{it},mv,onMana)
}

@Composable
internal fun CriteriaFields(draft:Criteria,advanced:Boolean=false,leading:@Composable ()->Unit={},change:(Criteria)->Unit){
    val extra=draft.extra
    fun edit(next:SearchExtras)=change(draft.copy(extra=next))
    FilterSection("Card properties"){
        leading()
        FilterField("Oracle text",draft.text){change(draft.copy(text=it))}
        Choice("Type",listOf("Any")+types,draft.type){change(draft.copy(type=it))}
        if(advanced){
            FilterField("Type line · Dragon, Equipment…",extra.subtype){edit(extra.copy(subtype=it))}
            FilterField("Keyword ability",extra.keywords){edit(extra.copy(keywords=it))}
            FilterField("Scryfall tags · ramp, removal…",extra.tags){edit(extra.copy(tags=it))}
        }
    }
    FilterSection("Colors & mana"){
        if(advanced)AdvancedManaOptions(extra,::edit)
        else ManaOptions(draft.color,draft.cost,{change(draft.copy(color=it))},{change(draft.copy(cost=it))})
    }
    FilterSection("Printing & format"){
        FilterLabel("Rarity",Modifier.padding(start=3.dp))
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceEvenly){
            raritySymbols.keys.forEach{label->
                FilterChip(label.lowercase() in draft.rarities,{change(draft.toggleRarity(label))},{BinderIcon(label)})
            }
        }
        Choice("Legal in",listOf("Any")+deckFormats.values,draft.format){change(draft.copy(format=it))}
        if(advanced)PrintingFields(extra,::edit)
    }
}

internal fun Criteria.matches(row:OracleRow?):Boolean{
    if(!active)return true
    if(row==null)return false
    return (type=="Any" || type in row.type) && (symbol.isEmpty() ||
        if(symbol=="C")row.identity=="" else symbol in row.identity.orEmpty()) &&
        (mv<0 || row.mv==mv.toDouble() || mv==7 && (row.mv?:0.0)>=7) &&
        (rarities.isEmpty() || row.rarity?.lowercase() in rarities) && row.rules.contains(text.trim(),true) &&
        (legal.isEmpty() || row.verdict(legal) in listOf('l','r'))
}

fun arrange(cards:List<Copy>,rows:Map<String,OracleRow>,tags:Map<String,List<String>>,term:String,
            order:String,group:String,finish:String):Map<String,List<Copy>>{
    fun row(c:Copy)=rows[c.name.lowercase()]
    val filtered=cards.filter{c->
        (finish=="Any" || (finish=="Foil")==c.foil) &&
            (c.name.contains(term,true) || tags[c.name].orEmpty().any{it.contains(term,true)})
    }
    val byName=compareBy<Copy>{it.name.lowercase()}
    fun price(c:Copy)=c.eur?:row(c)?.let{if(c.foil)it.foilEur else it.eur}
    val sort=when(order){
        "Creation date","Newest first"->compareByDescending<Copy>{it.addedAt}
        "Oldest first"->compareBy<Copy>{it.addedAt}
        "Highest mana value"->compareByDescending<Copy>{row(it)?.mv}
        "Name Z–A"->byName.reversed()
        "Most copies"->compareByDescending<Copy>{it.qty}
        "Highest price"->compareByDescending<Copy>{price(it)}
        "Lowest price"->compareBy<Copy>{price(it)?:Double.MAX_VALUE}
        "Mana value"->compareBy<Copy>{row(it)?.mv?:Double.MAX_VALUE}
        else->byName
    }
    return filtered.sortedWith(sort.then(byName)).groupBy{c->
        when(group){
            "Type"->types.firstOrNull{row(c)?.frontType()?.contains(it)==true}?:"Other"
            "Rarity"->row(c)?.rarity?.replaceFirstChar{it.uppercase()}?:"Unknown"
            "Colors"->row(c)?.cardColors()?.let{cs->identities.filterValues{it in cs}.keys.joinToString(" · ").ifEmpty{"Colorless"}}?:"Unknown"
            "Color identity"->row(c)?.identity?.let{ci->identities.filterValues{it in ci}.keys.joinToString(" · ").ifEmpty{"Colorless"}}?:"Unknown"
            "Finish"->if(c.foil)"Foil" else "Regular"
            "Mana value"->row(c)?.mv?.toInt()?.let{"Mana value $it"}?:"Unknown"
            else->""
        }
    }.toSortedMap(compareBy<String>{it.substringAfterLast(' ').toIntOrNull()?:0}.thenBy{it})
}

@Composable
fun CollectionGrid(id:String,cards:List<Copy>,cache:OfflineCards,tags:Map<String,List<String>>?,binderView:BinderView?=null,selection:Set<Copy>,select:((List<Copy>)->Unit)?,friendNames:Set<String> = emptySet(),onResults:((List<Copy>)->Unit)?=null,header:@Composable ()->Unit,open:(Copy)->Unit){
    val prefs=LocalContext.current.getSharedPreferences("collection-view",0)
    var term by rememberSaveable(id){mutableStateOf("")}
    var show by remember {mutableStateOf(false)}
    var order by remember(id,binderView){mutableStateOf(binderView?.order()?:prefs.getString("$id-order","Name")?.takeUnless{
        it in listOf("Creation date","Newest first","Oldest first")
    }?:"Name")}
    val groupKey=if(binderView==null || binderView.group=="none")"$id-group" else "$id-group-${binderView.group}"
    var group by remember(id,binderView){mutableStateOf(prefs.getString(groupKey,null)?.takeIf{it in collectionGroups}?:binderGroups[binderView?.group]?:"Type")}
    var finish by rememberSaveable(id){mutableStateOf("Any")}
    val rows by produceState<Map<String,OracleRow>>(emptyMap(),cards,cache.edition){
        value=withContext(Dispatchers.IO){
            cards.map{it.name.lowercase()}.distinct().chunked(500).flatMap{cache.dao.facts(it)}.associateBy{it.normalized}
        }
    }
    var criteria by rememberSaveable(id){mutableStateOf(Criteria())}
    val result by produceState<Map<String,List<Copy>>?>(null,cards,rows,tags,term,order,group,finish,criteria){
        value=withContext(Dispatchers.Default){arrange(cards.filter{criteria.matches(rows[it.name.lowercase()])},rows,tags.orEmpty(),term.trim(),order,group,finish)}
    }
    val groups=result.orEmpty()
    LaunchedEffect(groups){onResults?.invoke(groups.values.flatten())}
    var sortMenu by remember{mutableStateOf(false)}
    var list by remember(id){mutableStateOf(prefs.getBoolean("$id-list",false))}
    val prices=LocalContext.current.getSharedPreferences("navigation",0).getBoolean("showPrices",true)
    GlassPage(header={
        header()
        Spacer(Modifier.height(SearchGap))
        SearchPill(term,{term=it},if(tags!=null)"Name or tag…" else "Card name…"){
            IconButton(onClick={show=true}){
                Icon(androidx.compose.ui.res.painterResource(R.drawable.web_filter),"Collection filters",Modifier.size(25.dp),
                    tint=Foreground)
            }
            Box{
                IconButton(onClick={sortMenu=true}){SortGlyph()}
                AnchoredMenu(sortMenu,{sortMenu=false}){
                    val options=listOf("Name","Name Z–A","Most copies","Mana value")+
                        if(tags==null||id.isWantFolder())emptyList() else listOf("Highest price","Lowest price")
                    options.forEach{option->
                        DropdownMenuItem(text={Text(option,color=if(order==option)AccentText else Foreground)},onClick={
                            order=option;prefs.edit().putString("$id-order",option).apply();sortMenu=false
                        })
                    }
                }
            }
            GroupButton(collectionGroups,group){group=it;prefs.edit().putString(groupKey,it).apply()}
        }
        Spacer(Modifier.height(9.dp))
    }){inset->
        if(result==null)Loading(Modifier.fillMaxSize().padding(top=inset))
        else if(groups.isEmpty())Text(if(cards.isEmpty())"No cards yet." else "No matches",Modifier.padding(top=inset+12.dp))
        else key(order,group,term,finish){CardGrid(emptyList(),inset=inset,groups=groups,selection=selection,select=select,deckStyle=false,friendNames=friendNames,open=open,list=list,bottomSpace=true,showPrices=prices && select!=null)}
    }
    if(show){
        // Apply a single update to the grid when the sheet closes. Refiltering
        // a large collection while the user is still typing can stall the IME.
        var draft by remember(id){mutableStateOf(criteria)}
        var viewList by remember(id){mutableStateOf(list)}
        var grouping by remember(id){mutableStateOf(group)}
        var selectedFinish by remember(id){mutableStateOf(finish)}
        val defaultGroup=binderGroups[binderView?.group]?:"Type"
        ToolPage("Collection filters",{
            if(viewList!=list || grouping!=group){
                val edit=prefs.edit()
                if(viewList)edit.putBoolean("$id-list",true) else edit.remove("$id-list")
                if(grouping==defaultGroup)edit.remove(groupKey) else edit.putString(groupKey,grouping)
                edit.apply()
            }
            list=viewList;group=grouping;finish=selectedFinish;criteria=draft;show=false
        },reset={
            draft=Criteria();selectedFinish="Any";grouping=defaultGroup;viewList=false
        }){
            FilterSection("Display"){
                Choice("View",listOf("Tiles","List"),if(viewList)"List" else "Tiles"){viewList=it=="List"}
                Choice("Group",collectionGroups,grouping){grouping=it}
                Choice("Finish",listOf("Any","Foil","Regular"),selectedFinish){selectedFinish=it}
            }
            CriteriaFields(draft){draft=it}
        }
    }
}

@Composable
internal fun buildingTags(group:String,rows:Map<String,OracleRow>):Map<String,List<String>>{
    if(group!="Building tags" || rows.isEmpty())return emptyMap()
    val dir=LocalContext.current.cacheDir
    val labels by produceState<Map<String,List<String>>>(emptyMap(),rows){
        delay(150)
        value=try{withContext(Dispatchers.IO){loadTags(dir,rows.values.mapNotNull{it.oracleId}.toSet())}}
        catch(e:CancellationException){throw e}
        catch(_:Exception){emptyMap()}
    }
    return labels
}

internal fun byBuildingTag(cards:List<Copy>,rows:Map<String,OracleRow>,labels:Map<String,List<String>>):Map<String,List<Copy>>{
    val groups=sortedMapOf<String,MutableList<Copy>>()
    for(card in cards){
        val tags=labels[rows[card.name.lowercase()]?.oracleId].orEmpty()
        for(tag in tags.ifEmpty{listOf("Untagged")})groups.getOrPut("Tag · $tag"){mutableListOf()}.add(card)
    }
    return groups
}
