package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDropDown
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
fun Choice(label:String,values:List<String>,selected:String,choose:(String)->Unit) {
    var menu by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick={menu=true},modifier=Modifier.fillMaxWidth()) {
            Text("$label · $selected",Modifier.weight(1f))
            Icon(Icons.Default.ArrowDropDown,null)
        }
        DropdownMenu(expanded=menu,onDismissRequest={menu=false},modifier=Modifier.heightIn(max=320.dp)) {
            values.forEach { option ->
                DropdownMenuItem(text={Text(option)},onClick={menu=false;choose(option)})
            }
        }
    }
}

@Composable
fun DeckTools(deck:Shelf,cards:List<Copy>,cache:OfflineCards,tags:Map<String,List<String>>,ideas:()->Unit,bulk:(List<Copy>,String)->Unit,open:(Copy)->Unit) {
    var term by rememberSaveable {mutableStateOf("")}
    var panel by rememberSaveable {mutableStateOf("")}
    var type by rememberSaveable {mutableStateOf("Any")}
    var board by rememberSaveable {mutableStateOf("All")}
    var finish by rememberSaveable {mutableStateOf("Any")}
    var color by rememberSaveable {mutableStateOf("Any")}
    var value by rememberSaveable {mutableStateOf("Any")}
    var order by rememberSaveable {mutableStateOf("Name")}
    var candidates by rememberSaveable {mutableStateOf(false)}
    val prefs=LocalContext.current.getSharedPreferences("deck-view",0)
    var group by remember(deck.id){mutableStateOf(prefs.getString(deck.id,"Type")!!)}
    var list by remember(deck.id){mutableStateOf(prefs.getBoolean(deck.id+"-list",false))}
    var selection by remember(cards){mutableStateOf(setOf<Copy>())}
    var action by remember(cards){mutableStateOf("")}
    BackHandler(selection.isNotEmpty()){selection=emptySet()}
    val leaderCount=cards.filter{it.section=="Commander"}.sumOf{it.qty}
    var lastCount by remember { mutableIntStateOf(leaderCount) }
    LaunchedEffect(leaderCount) {
        if(leaderCount>lastCount && candidates) {
            candidates=false
            board="All"
        }
        lastCount=leaderCount
    }
    val rows by produceState<Map<String,OracleRow>>(emptyMap(),cards,cache.edition,cache.loading) {
        this.value=withContext(Dispatchers.IO) {
            cards.map { it.name.lowercase() }.distinct().chunked(500).flatMap {cache.dao.facts(it)}.associateBy {it.normalized}
        }
    }
    val stats=remember(deck,cards,rows,deck.houseRules){analyze(deck,cards,rows)}
    val identity=linkedMapOf("White" to 'W',"Blue" to 'U',"Black" to 'B',"Red" to 'R',"Green" to 'G')
    val visible=remember(cards,rows,term,type,board,finish,color,value,order,candidates,deck.format){
        val filtered=cards.filter { card ->
            val row=rows[card.name.lowercase()]
            card.name.contains(term,true) &&
                (!candidates || (card.section!="Commander" && row?.leader(deck.format)==true)) &&
                (type=="Any" || row?.type?.contains(type)==true) &&
                (board=="All" || board==card.section.ifEmpty{"Main"}) &&
                (finish=="Any" || (finish=="Proxy" && card.proxy) || (finish=="Physical" && !card.proxy) ||
                    (finish=="Foil" && card.foil)) &&
                (color=="Any" || (color=="Colorless" && row?.identity=="") ||
                    identity[color]?.let{row?.identity?.contains(it)}==true) &&
                (value=="Any" || row?.mv?.toInt()?.coerceAtMost(7)==value.take(1).toIntOrNull())
        }
        val sections=listOf("Commander","","Companion","Sideboard","Maybeboard")
        filtered.sortedWith(compareBy<Copy>{ sections.indexOf(it.section) }
            .thenBy { if(order=="Mana value") rows[it.name.lowercase()]?.mv ?: Double.MAX_VALUE else 0.0 }
            .thenBy { it.name.lowercase() })
    }
    val filtered=type!="Any" || board!="All" || color!="Any" || finish!="Any" || value!="Any" || order!="Name"
    Row(Modifier.fillMaxWidth().padding(vertical=6.dp),horizontalArrangement=Arrangement.spacedBy(4.dp)) {
        @Composable
        fun RowScope.tool(label:String,active:Boolean=false,warning:Boolean=false,action:()->Unit) {
            Surface(onClick=action,modifier=Modifier.weight(1f).heightIn(min=42.dp),
                color=if(active) MaterialTheme.colorScheme.secondaryContainer else Glass,shape=RoundedCornerShape(10.dp)) {
                Box(contentAlignment=Alignment.Center) {
                    Text(label,fontSize=12.sp,color=if(warning || active) Gold else Color.White)
                }
            }
        }
        tool("Filters",filtered){panel="Filters"}
        if(leaderCount>0) tool("Ideas"){ideas()}
        tool("Stats"){panel="Stats"}
        tool("Checks ${stats.issues.size}",warning=stats.issues.isNotEmpty()){panel="Checks"}
        if(commanderFormat(deck.format)) tool("Leaders",candidates){
            candidates=!candidates
            if(candidates) board="All"
        }
    }
    OutlinedTextField(term,{term=it},placeholder={Text("Search this deck…")},singleLine=true,
        modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(24.dp))
    if(candidates) Text("Open a candidate and choose Commander.",color=Gold,fontSize=13.sp)
    if(visible.isEmpty()) Text(if(cards.isEmpty()) "Search or scan cards to start building." else "No cards match.",Modifier.padding(12.dp))
    val groups=remember(visible,group,rows,tags){
        val main=visible.filter{it.section.isEmpty()}
        val sections=linkedMapOf<String,List<Copy>>()
        for(section in listOf("Commander","Companion","Main","Sideboard","Maybeboard")){
            if(section=="Main"){
                if(group=="None") {if(main.isNotEmpty())sections["Main"]=main}
                else if(group=="User tags"){
                    val grouped=main.flatMap{c->tags[c.name].orEmpty().ifEmpty{listOf("Untagged")}.map{"Tag · $it" to c}}
                    sections.putAll(grouped.groupBy({it.first},{it.second}).toSortedMap())
                }else{
                    val positions=main.withIndex().associate{it.value to it.index}
                    val labels=arrange(main,rows,tags,"","Name",group,"Any")
                    for((label,items) in labels)sections[label]=items.sortedBy{positions[it]}
                }
            }else visible.filter{it.section==section}.takeIf{it.isNotEmpty()}?.let{sections[section]=it}
        }
        sections
    }
    if(selection.isNotEmpty()){
        Row(Modifier.horizontalScroll(rememberScrollState())){
            TextButton(onClick={selection=emptySet()}){Text("Clear · ${selection.sumOf{it.qty}}")}
            for(label in listOf("Proxies","Maybeboard","Sideboard","Main","Remove")){
                TextButton(onClick={action=label}){Text(label)}
            }
        }
        if(action.isNotEmpty()){
            val n=selection.sumOf{it.qty}
            AlertDialog(onDismissRequest={action=""},title={Text("$action · $n cards")},
                text={Text(if(n>300)"Choose up to 300 copies." else if(action=="Remove")"Remove all selected copies from this deck?" else "Apply to all selected copies in this deck?")},
                confirmButton={TextButton(enabled=n<=300,onClick={bulk(selection.toList(),action);selection=emptySet();action=""}){Text("Confirm")}},
                dismissButton={TextButton(onClick={action=""}){Text("Cancel")}})
        }
    }
    CardGrid(visible,groups=groups,selection=selection,select={chosen->
        selection=if(selection.containsAll(chosen))selection-chosen.toSet() else selection+chosen
    },list=list,open=open)
    if(panel.isNotEmpty()) AlertDialog(onDismissRequest={panel=""},title={Text(panel)},
        text={key(panel){Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(6.dp)){
            when(panel) {
                "Filters" -> {
                    Choice("View",listOf("Tiles","List"),if(list)"List" else "Tiles"){
                        list=it=="List";prefs.edit().putBoolean(deck.id+"-list",list).apply()
                    }
                    Choice("Group",listOf("Type","Mana value","Color identity","Finish","User tags","None"),group){
                        group=it;prefs.edit().putString(deck.id,it).apply()
                    }
                    Choice("Board",listOf("All","Main","Commander","Companion","Sideboard","Maybeboard"),board){board=it}
                    Choice("Type",listOf("Any","Creature","Artifact","Enchantment","Instant","Sorcery","Land","Planeswalker","Battle"),type){type=it}
                    Choice("Color identity",listOf("Any")+identity.keys+"Colorless",color){color=it}
                    Choice("Mana value",listOf("Any","0","1","2","3","4","5","6","7+"),value){value=it}
                    Choice("Copies",listOf("Any","Proxy","Physical","Foil"),finish){finish=it}
                    Choice("Sort",listOf("Name","Mana value"),order){order=it}
                    Text("Matching cards · ${visible.sumOf{it.qty}}")
                }
                "Stats" -> {
                    Text("Cards ${stats.count} · Lands ${stats.lands} · Proxies ${stats.proxies}")
                    Text("Average nonland mana value · %.2f".format(stats.average),color=Mint)
                    Text("Mana curve",fontWeight=FontWeight.Bold)
                    stats.curve.forEachIndexed { index,n ->
                        Row(verticalAlignment=Alignment.CenterVertically) {
                            Text(if(index==7) "7+" else index.toString(),Modifier.width(30.dp))
                            LinearProgressIndicator(progress={n.toFloat()/stats.curve.max().coerceAtLeast(1)},modifier=Modifier.weight(1f))
                            Text(n.toString(),Modifier.padding(start=10.dp))
                        }
                    }
                    Text("Card types",fontWeight=FontWeight.Bold)
                    stats.types.forEach { (name,n)->Text("$name · $n") }
                    Text("Main deck and commanders. Missing card data is excluded from the curve.",fontSize=12.sp)
                }
                else -> {
                    Text(deckFormats[deck.format.lowercase()] ?: deck.format,color=Gold)
                    if(stats.issues.isEmpty()) Text(if(stats.unchecked.isEmpty()) "No issues found in these checks." else "Some cards still need review.")
                    stats.issues.forEach {Text("• $it",color=MaterialTheme.colorScheme.error)}
                    if(stats.unchecked.isNotEmpty()) Text("Needs review",fontWeight=FontWeight.Bold)
                    stats.unchecked.forEach {Text("• $it")}
                    Text("Checks size, format, copy limits and commander colors using the local catalog. Confirm special rules and recent changes on the web.",fontSize=12.sp)
                }
            }
        }}},
        confirmButton={TextButton(onClick={panel=""}){Text("Done")}},
        dismissButton={if(panel=="Filters") TextButton(onClick={
            type="Any";board="All";color="Any";finish="Any";value="Any";order="Name";candidates=false;term=""
        }){Text("Reset")}})
}
