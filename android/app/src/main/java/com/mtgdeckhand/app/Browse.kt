package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.*

private val identities=mapOf("White" to "W","Blue" to "U","Black" to "B","Red" to "R","Green" to "G","Colorless" to "C")
private val types=listOf("Creature","Instant","Sorcery","Artifact","Enchantment","Planeswalker","Land","Battle")

data class Criteria(val type:String="Any",val color:String="Any",val cost:String="Any",
    val rarity:String="Any",val format:String="Any",val text:String="") : java.io.Serializable {
    val active get()=this!=Criteria()
    val symbol get()=identities[color].orEmpty()
    val mv get()=cost.take(1).toIntOrNull()?:-1
    val legal get()=deckFormats.entries.find{it.value==format}?.key.orEmpty()
    fun query(name:String)=listOfNotNull(
        name.takeIf{it.isNotBlank()}?.let{"($it)"},
        if(type!="Any") "t:$type" else null,
        if(symbol=="C") "id:c" else if(symbol.isNotEmpty()) "id>=$symbol" else null,
        if(mv==7) "mv>=7" else if(mv>=0) "mv=$mv" else null,
        if(rarity!="Any") "r:$rarity" else null,
        if(legal!="") "f:$legal" else null,
        if(text.isNotBlank()) "o:\""+text.replace("\"","\\\"")+"\"" else null
    ).joinToString(" ")
}

@Composable
fun SearchOptions(current:Criteria,close:()->Unit,apply:(Criteria)->Unit){
    var draft by remember { mutableStateOf(current) }
    AlertDialog(onDismissRequest=close,title={Text("Advanced search")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            OutlinedTextField(draft.text,{draft=draft.copy(text=it)},label={Text("Oracle text")},singleLine=true)
            Choice("Type",listOf("Any")+types,draft.type){draft=draft.copy(type=it)}
            Choice("Identity",listOf("Any")+identities.keys,draft.color){draft=draft.copy(color=it)}
            Choice("Mana value",listOf("Any","0","1","2","3","4","5","6","7+"),draft.cost){draft=draft.copy(cost=it)}
            Choice("Rarity",listOf("Any","Common","Uncommon","Rare","Mythic"),draft.rarity){draft=draft.copy(rarity=it)}
            Choice("Legal in",listOf("Any")+deckFormats.values,draft.format){draft=draft.copy(format=it)}
        }
    },confirmButton={Button(onClick={apply(draft.copy(text=draft.text.trim()))}){Text("Apply")}},
        dismissButton={TextButton(onClick={draft=Criteria()}){Text("Reset")}})
}

fun arrange(cards:List<Copy>,rows:Map<String,OracleRow>,tags:Map<String,List<String>>,term:String,
            order:String,group:String,finish:String):Map<String,List<Copy>>{
    fun row(c:Copy)=rows[c.name.lowercase()]
    val filtered=cards.filter{c->
        (finish=="Any" || (finish=="Foil")==c.foil) &&
            (c.name.contains(term,true) || tags[c.name].orEmpty().any{it.contains(term,true)})
    }
    val byName=compareBy<Copy>{it.name.lowercase()}
    val sort=when(order){
        "Name Z–A"->byName.reversed()
        "Most copies"->compareByDescending<Copy>{it.qty}
        "Highest price"->compareByDescending<Copy>{it.eur}
        "Lowest price"->compareBy<Copy>{it.eur?:Double.MAX_VALUE}
        "Mana value"->compareBy<Copy>{row(it)?.mv?:Double.MAX_VALUE}
        else->byName
    }
    return filtered.sortedWith(sort.then(byName)).groupBy{c->
        when(group){
            "Type"->types.firstOrNull{row(c)?.frontType()?.contains(it)==true}?:"Other"
            "Color identity"->row(c)?.identity?.let{ci->identities.filterValues{it in ci}.keys.joinToString(" · ").ifEmpty{"Colorless"}}?:"Unknown"
            "Finish"->if(c.foil)"Foil" else "Regular"
            "Mana value"->row(c)?.mv?.toInt()?.let{"Mana value $it"}?:"Unknown"
            else->""
        }
    }.toSortedMap(compareBy<String>{it.substringAfterLast(' ').toIntOrNull()?:0}.thenBy{it})
}

@Composable
fun CollectionGrid(id:String,cards:List<Copy>,cache:OfflineCards,tags:Map<String,List<String>>?,open:(Copy)->Unit){
    val prefs=LocalContext.current.getSharedPreferences("collection-view",0)
    var term by rememberSaveable(id){mutableStateOf("")}
    var show by remember {mutableStateOf(false)}
    var order by remember(id){mutableStateOf(prefs.getString("$id-order","Name")!!)}
    var group by remember(id){mutableStateOf(prefs.getString("$id-group","None")!!)}
    var finish by rememberSaveable(id){mutableStateOf("Any")}
    val rows by produceState<Map<String,OracleRow>>(emptyMap(),cards,cache.edition){
        value=withContext(Dispatchers.IO){
            cards.map{it.name.lowercase()}.distinct().chunked(500).flatMap{cache.dao.facts(it)}.associateBy{it.normalized}
        }
    }
    val groups by produceState<Map<String,List<Copy>>>(emptyMap(),cards,rows,tags,term,order,group,finish){
        value=withContext(Dispatchers.Default){arrange(cards,rows,tags.orEmpty(),term.trim(),order,group,finish)}
    }
    if(tags!=null && id!="wants"){
        val prices=remember(groups){
            val visible=groups.values.flatten()
            val priced=visible.filter{it.eur!=null}
            if(priced.isEmpty()) "" else "€%.2f · saved prices for %d of %d copies".format(
                priced.sumOf{it.eur!!*it.qty},priced.sumOf{it.qty},visible.sumOf{it.qty})
        }
        if(prices.isNotEmpty())Text(prices,color=Gold,fontSize=13.sp)
    }
    OutlinedTextField(term,{term=it},Modifier.fillMaxWidth(),singleLine=true,shape=RoundedCornerShape(24.dp),
        placeholder={Text(if(tags!=null)"Name or tag…" else "Card name…")},
        trailingIcon={TextButton(onClick={show=true}){Text("Sort & group")}})
    if(show) AlertDialog(onDismissRequest={show=false},title={Text("Collection view")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            val options=listOf("Name","Name Z–A","Most copies","Mana value")
            Choice("Sort",if(tags==null||id=="wants")options else options+listOf("Highest price","Lowest price"),order){
                order=it;prefs.edit().putString("$id-order",it).apply()
            }
            Choice("Group",listOf("None","Type","Color identity","Mana value","Finish"),group){
                group=it;prefs.edit().putString("$id-group",it).apply()
            }
            Choice("Finish",listOf("Any","Foil","Regular"),finish){finish=it}
        }
    },confirmButton={TextButton(onClick={show=false}){Text("Done")}})
    if(groups.isEmpty()) Text(if(cards.isEmpty())"No cards yet." else "No matches",Modifier.padding(12.dp))
    key(order,group,term,finish){CardGrid(emptyList(),groups=groups,open=open)}
}
