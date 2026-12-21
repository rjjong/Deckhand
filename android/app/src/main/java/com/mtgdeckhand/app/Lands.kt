package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.google.gson.Gson
import java.io.File
import java.util.zip.GZIPInputStream
import kotlinx.coroutines.*
import kotlin.math.*

private val basics=listOf("Plains","Island","Swamp","Mountain","Forest","Wastes")
private const val symbols="WUBRGC"
private data class Tags(val o:String,val g:List<String>)

internal fun referenceFile(dir:File,tags:Boolean):File{
    val file=File(dir,if(tags)"land-tags.gz" else "oracle-rulings.gz")
    if(!file.exists() || System.currentTimeMillis()-file.lastModified()>86400000L){
        val temp=File.createTempFile("tags",".gz",dir)
        try{
            val path=if(tags)"tags" else "rulings"
            val conn=java.net.URL("https://mtgdeckhand.com/$path-slim.jsonl.gz").openConnection()
            conn.connectTimeout=10000
            conn.readTimeout=20000
            conn.getInputStream().use{input->temp.outputStream().use{input.copyTo(it)}}
            GZIPInputStream(temp.inputStream().buffered()).use { val buf=ByteArray(8192);while(it.read(buf)>=0){} }
            check(temp.renameTo(file))
        }catch(e:Exception){if(!file.exists())throw e}
        finally{temp.delete()}
    }
    return file
}

internal fun loadTags(dir:File,ids:Set<String>):Map<String,List<String>>{
    val file=referenceFile(dir,true)
    val gson=Gson()
    val result=mutableMapOf<String,List<String>>()
    GZIPInputStream(file.inputStream().buffered()).bufferedReader().useLines{lines->
        lines.forEach{line->
            if(ids.size==1 && !line.contains(ids.first()))return@forEach
            val row=gson.fromJson(line,Tags::class.java)
            if(row.o in ids)result[row.o]=row.g
        }
    }
    return result
}

data class LandFacts(val pips:DoubleArray=DoubleArray(6),val sources:MutableList<String> = mutableListOf(),
    val owned:IntArray=IntArray(6),val ramp:MutableList<String> = mutableListOf(),
    var mdfc:Int=0,var mana:Double=0.0,var spells:Int=0,var strategy:Int=0,var missing:Int=0,var identity:String=""){
    val current get()=sources.size+owned.sum()
    val average get()=mana/max(1,spells)
    val curve get()=when{spells==0->0;average<=2.5->-3;average<=3->-2;average<3.5->-1;average<=4->0;else->ceil((average-4)*2).toInt()}
}

fun landFacts(cards:List<Copy>,rows:Map<String,OracleRow>,tags:Map<String,List<String>>,creditMdfc:Boolean):LandFacts{
    val facts=LandFacts()
    facts.identity=cards.filter{it.section=="Commander"}.joinToString(""){rows[it.name.lowercase()]?.identity.orEmpty()}
    val symbol=Regex("""\{([^}]+)\}""")
    for(c in cards.filter{it.inDeck()}){
        val r=rows[c.name.lowercase()]
        if(r==null){facts.missing+=c.qty;continue}
        if(r.land()){
            val basic=basics.indexOf(r.name.removePrefix("Snow-Covered "))
            if(basic>=0)facts.owned[basic]+=c.qty
            else repeat(c.qty){facts.sources.add(r.produces.orEmpty())}
            continue
        }
        val labels=tags[c.name].orEmpty().map{it.lowercase()}
        if(c.section=="Commander"){
            if(labels.any{it.contains("landfall") || it in listOf("lands-matter","land-count-matters","extra-land","play-additional-land","discard-outlet-land","sacrifice-outlet-land","lands-in-graveyard-matter","synergy-land-graveyard","recursion-land")} ||
                Regex("landfall|whenever a land enters|discard a land card:|play (an |two |three )?additional lands?|play lands? from your graveyard|number of lands you control",RegexOption.IGNORE_CASE).containsMatchIn(r.rules))facts.strategy=2
            else if("cost-ignorer" in labels && facts.strategy==0)facts.strategy=-2
        }
        val modal=c.section!="Commander" && r.layout=="modal_dfc" && "Land" in r.type.substringAfter("//","")
        if(modal)facts.mdfc+=c.qty
        if(r.mv!=null){
            if(r.mv<=3 && "ramp" in labels && !(modal && creditMdfc))repeat(c.qty){facts.ramp.add(c.name)}
            facts.mana+=c.qty*r.mv*(if("discount-self" in labels)0.5 else 1.0)
            facts.spells+=c.qty
        }
        for(pip in symbol.findAll(r.mana.orEmpty())){
            val options=pip.groupValues[1].split('/').filter{it.length==1 && it[0] in symbols}
            val choices=options.filter{it=="C" || it in facts.identity}.ifEmpty{options}
            for(k in choices)facts.pips[symbols.indexOf(k)]+=c.qty.toDouble()/choices.size
        }
    }
    return facts
}

fun distribute(f:LandFacts,total:Int):IntArray{
    val pips=f.pips.copyOf()
    if(pips.sum()==0.0)for(i in pips.indices)if(symbols[i] in f.identity.ifBlank{"C"})pips[i]=1.0
    val needs=DoubleArray(6){total*pips[it]/pips.sum()}
    for(source in f.sources){
        val usable=needs.indices.filter{symbols[it] in source && pips[it]>0}
        for(i in usable)needs[i]-=1.0/usable.size
    }
    val counts=IntArray(6){if(it<5 && f.pips[it]>0)1 else 0}
    repeat(max(0,total-f.sources.size-counts.sum())){
        val pick=needs.indices.filter{pips[it]>0}.maxBy{needs[it]-counts[it]}
        counts[pick]++
    }
    return counts
}

@Composable
fun Lands(deck:Shelf?,cards:List<Copy>,cache:OfflineCards,custom:Map<String,List<String>>,add:(List<Copy>)->Unit,close:()->Unit){
    val dir=LocalContext.current.cacheDir
    var format by remember{mutableStateOf(deck?.format?.lowercase()?:"limited")}
    var manual by remember{mutableStateOf(DoubleArray(6))}
    var rows by remember{mutableStateOf<Map<String,OracleRow>>(emptyMap())}
    var tags by remember{mutableStateOf(custom)}
    var confirm by remember(cards){mutableStateOf(false)}
    var printings by remember{mutableStateOf<Map<String,String>>(emptyMap())}
    var ready by remember(cards,cache.edition){mutableStateOf(false)}
    var note by remember{mutableStateOf("")}
    var curve by remember{mutableStateOf(true)}
    var modal by remember{mutableStateOf(true)}
    var factor by remember{mutableFloatStateOf(.25f)}
    var offset by remember{mutableStateOf<Int?>(null)}
    LaunchedEffect(cards,cache.edition){
        if(deck==null)return@LaunchedEffect
        note="Loading card data…"
        printings=cache.dao.facts(basics.map{it.lowercase()}).associate{it.name to it.id}
        rows=cards.map{it.name.lowercase()}.distinct().chunked(500).flatMap{cache.dao.facts(it)}.associateBy{it.normalized}
        try{
            val labels=withContext(Dispatchers.IO){loadTags(dir,rows.values.mapNotNull{it.oracleId}.toSet())}
            tags=rows.values.associate{it.name to (custom[it.name].orEmpty()+labels[it.oracleId].orEmpty())}
            note=""
        }catch(e:CancellationException){throw e}
        catch(_:Exception){note="Scryfall tags unavailable. Using custom tags only."}
        ready=true
    }
    val facts=remember(rows,tags,manual,modal,cards){if(deck==null)LandFacts(manual) else landFacts(cards,rows,tags,modal)}
    val base=if(format=="limited")17 else if(commanderFormat(format))40 else 24
    val strategy=offset?:facts.strategy
    val credit=if(strategy>0)0.0 else round(factor.toDouble()*facts.ramp.size*100)/100
    val target=max(facts.pips.take(5).count{it>0},ceil(base+strategy+(if(curve)facts.curve else 0)-credit-(if(modal)facts.mdfc*.5 else 0.0)).toInt())
    val counts=distribute(facts,target)
    Header("Land calculator",deck?.name?:"DECKHAND"){TextButton(onClick=close){Text("Back")}}
    Column(Modifier.verticalScroll(rememberScrollState())){
        if(deck==null){
            val formats=mapOf("limited" to "Limited")+deckFormats
            Choice("Format",formats.values.toList(),formats.getValue(format)){label->format=formats.entries.first{it.value==label}.key}
            Text("Enter mana pips",color=Gold)
            basics.forEachIndexed{i,name->
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text(name,Modifier.weight(1f))
                    IconButton(enabled=manual[i]>0,onClick={manual=manual.copyOf().also{it[i]--}}){Text("−")}
                    Text(manual[i].toInt().toString())
                    IconButton(onClick={manual=manual.copyOf().also{it[i]++}}){Text("+")}
                }
            }
        }else Text("Current · ${facts.current} lands, including ${facts.sources.size} nonbasics")
        if(note.isNotBlank())Text(note,color=Gold)
        if(facts.missing>0)Text("${facts.missing} cards missing from catalog",color=Gold)
        if(deck!=null || manual.sum()>0){
            HorizontalDivider()
            for(i in basics.indices)if(counts[i]+facts.owned[i]>0){
                val diff=counts[i]-facts.owned[i]
                Row(Modifier.padding(vertical=6.dp)){
                    Text(basics[i],Modifier.weight(1f))
                    Text("${counts[i]}")
                    if(deck!=null && diff!=0)Text(if(diff>0)"  +$diff" else "  $diff",color=if(diff>0)Mint else MaterialTheme.colorScheme.error)
                }
            }
            if(counts.sum()+facts.sources.size>target)Text("Replace ${counts.sum()+facts.sources.size-target} nonbasic lands to make room.",color=Gold)
        }
        Text("Format default · $base",color=Gold)
        if(deck!=null){
            Row(verticalAlignment=Alignment.CenterVertically){Checkbox(curve,{curve=it});Text("Curve %.2f · %+d".format(facts.average,facts.curve))}
            Row(verticalAlignment=Alignment.CenterVertically){Checkbox(modal,{modal=it});Text("${facts.mdfc} spell lands · ½ each")}
            Row(verticalAlignment=Alignment.CenterVertically){
                Text("Strategy",Modifier.weight(1f))
                IconButton(enabled=strategy> -10,onClick={offset=strategy-1}){Text("−")}
                Text("%+d".format(strategy))
                IconButton(enabled=strategy<15,onClick={offset=strategy+1}){Text("+")}
                TextButton(onClick={offset=null}){Text("Auto")}
            }
            if(strategy>0)Text("Ramp reduction disabled for land decks.")
            else{
                Text("Ramp · ${facts.ramp.size} × %.2f = −%.2f".format(factor,credit))
                Slider(factor,{factor=it},steps=19)
                if(facts.ramp.isNotEmpty())Text(facts.ramp.joinToString(", "))
            }
        }
        Text("Recommended · $target lands",Modifier.padding(vertical=12.dp),color=Mint)
        if(deck!=null && ready && facts.missing==0){
            val missing=missingBasics(facts,counts)
            val qty=missing.values.sum()
            if(qty>0 && missing.keys.all{it in printings}){
                Button(onClick={confirm=true},modifier=Modifier.fillMaxWidth()){Text("Add $qty basic lands")}
                if(confirm)AlertDialog(onDismissRequest={confirm=false},title={Text("Add to ${deck.name}?")},
                    text={Text(missing.entries.joinToString("\n"){"${it.value} × ${it.key}"}+
                        "\n\n${facts.current} → ${facts.current+qty} lands. Existing cards stay in the deck.")},
                    confirmButton={TextButton(onClick={
                        confirm=false
                        add(missing.map{(name,n)->Copy(deck.id,printings.getValue(name),name,qty=n)})
                    }){Text("Add lands")}},
                    dismissButton={TextButton(onClick={confirm=false}){Text("Cancel")}})
            }
        }
    }
}

internal fun missingBasics(facts:LandFacts,counts:IntArray):Map<String,Int> =
    basics.indices.associate{basics[it] to counts[it]-facts.owned[it]}.filterValues{it>0}
