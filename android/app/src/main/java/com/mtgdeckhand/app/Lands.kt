package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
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

private fun landStrategyTag(it:String)=it.contains("landfall") || it in listOf("lands-matter","land-count-matters","extra-land","play-additional-land","discard-outlet-land","sacrifice-outlet-land","lands-in-graveyard-matter","synergy-land-graveyard","recursion-land")

internal fun loadTags(dir:File,ids:Set<String>?):Map<String,List<String>>{
    if(ids?.isEmpty()==true)return emptyMap()
    val file=referenceFile(dir,true)
    val gson=Gson()
    val result=mutableMapOf<String,List<String>>()
    GZIPInputStream(file.inputStream().buffered()).bufferedReader().useLines{lines->
        lines.forEach{line->
            if(ids?.size==1 && !line.contains(ids.first()))return@forEach
            val row=gson.fromJson(line,Tags::class.java)
            if(ids==null){
                // The tile warnings need just the land calculator labels.
                val relevant=row.g.filter{it=="ramp" || it=="discount-self" || it=="cost-ignorer" || landStrategyTag(it)}
                if(relevant.isNotEmpty())result[row.o]=relevant
            }else if(row.o in ids)result[row.o]=row.g
            if(result.size==ids?.size)return result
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
            if(labels.any(::landStrategyTag) ||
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

private fun landTarget(facts:LandFacts,base:Int,strategy:Int,curve:Boolean,credit:Double,modal:Boolean)=
    max(facts.pips.take(5).count{it>0},ceil(base+strategy+(if(curve)facts.curve else 0)-credit-(if(modal)facts.mdfc*.5 else 0.0)).toInt())

data class LandSettings(val curve:Boolean=true,val mdfc:Boolean=true,val factor:Float=.35f,
    val ramp:Boolean=true,val strategy:Boolean?=null,val offset:Int?=null){
    // Leave the preference unset until the player toggles it. Commander tags can arrive later.
    fun strategyEnabled(detected:Int)=strategy ?: (detected!=0)
    fun strategyOffset(detected:Int)=offset ?: detected.takeIf{it!=0} ?: 2
    fun adjustment(detected:Int)=if(strategyEnabled(detected))strategyOffset(detected) else 0
    fun blocksRamp(detected:Int)=strategyEnabled(detected) && detected>=0
    fun rampCredit(facts:LandFacts)=if(blocksRamp(facts.strategy) || !ramp)0.0
        else round(factor.toDouble()*facts.ramp.size*100)/100
    fun target(facts:LandFacts,base:Int):Int{
        return landTarget(facts,base,adjustment(facts.strategy),curve,rampCredit(facts),mdfc)
    }
}

internal fun landWarning(format:String,facts:LandFacts,settings:LandSettings=LandSettings()):String? {
    if(facts.missing>0 || facts.current+facts.spells==0)return null
    val base=landBase(format.lowercase())
    val target=settings.target(facts,base)
    if(abs(target-facts.current)>3)return "Suggested $target lands · ${facts.current} in deck"
    val counts=distribute(facts,target)
    val changes=counts.indices.filter{abs(counts[it]-facts.owned[it])>3}
    return if(changes.isEmpty())null else "Check land balance · "+changes.joinToString{ "${basics[it]} ${facts.owned[it]} → ${counts[it]}" }
}

private fun landBase(format:String)=if(format=="limited")17 else if(commanderFormat(format))40 else 24

@Composable
fun Lands(deck:Shelf?,cards:List<Copy>,cache:OfflineCards,custom:Map<String,List<String>>,add:(List<Copy>)->Unit,save:(Shelf)->Unit={},close:()->Unit){
    val dir=LocalContext.current.cacheDir
    var format by remember{mutableStateOf(deck?.format?.lowercase()?:"limited")}
    var manual by remember{mutableStateOf(DoubleArray(6))}
    var rows by remember{mutableStateOf<Map<String,OracleRow>>(emptyMap())}
    var tags by remember{mutableStateOf(custom)}
    var confirm by remember(cards){mutableStateOf(false)}
    var printings by remember{mutableStateOf<Map<String,String>>(emptyMap())}
    var ready by remember(cards,cache.edition){mutableStateOf(false)}
    var note by remember{mutableStateOf("")}
    val initial=remember(deck?.id){deck?.landSettings?:LandSettings()}
    var curve by remember{mutableStateOf(initial.curve)}
    var modal by remember{mutableStateOf(initial.mdfc)}
    var factor by remember{mutableFloatStateOf(initial.factor)}
    var ramp by remember{mutableStateOf(initial.ramp)}
    var strategyChoice by remember(deck?.id){mutableStateOf(initial.strategy)}
    var chosen by remember(deck?.id){mutableStateOf(initial.offset)}
    val settings=LandSettings(curve,modal,factor,ramp,strategyChoice,chosen)
    val latest by rememberUpdatedState(settings)
    val latestDeck by rememberUpdatedState(deck)
    DisposableEffect(deck?.id){
        onDispose{latestDeck?.let{if(latest!=initial)save(it.copy(landSettings=latest))}}
    }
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
    val base=landBase(format)
    val strategyEnabled=settings.strategyEnabled(facts.strategy)
    val offset=settings.strategyOffset(facts.strategy)
    val credit=settings.rampCredit(facts)
    val target=settings.target(facts,base)
    val counts=distribute(facts,target)
    MobileBar("Land calculator",close)
    Column(Modifier.verticalScroll(rememberScrollState())){
        if(deck==null){
            val formats=mapOf("limited" to "Limited")+deckFormats
            Choice("Format",formats.values.toList(),formats.getValue(format)){label->format=formats.entries.first{it.value==label}.key}
            Frame("Enter mana pips"){
            basics.forEachIndexed{i,name->
                Row(verticalAlignment=Alignment.CenterVertically){
                    ManaSymbol(symbols[i].toString())
                    Text(name,Modifier.weight(1f).padding(start=8.dp))
                    IconButton(enabled=manual[i]>0,onClick={manual=manual.copyOf().also{it[i]--}}){Text("−")}
                    Text(manual[i].toInt().toString())
                    IconButton(onClick={manual=manual.copyOf().also{it[i]++}}){Text("+")}
                }
            }
            }
        }
        if(note.isNotBlank())Text(note,color=AccentText,fontSize=13.sp)
        if(facts.missing>0)Text("${facts.missing} cards missing from catalog",color=AccentText)
        if(deck!=null || manual.sum()>0){
            Frame{
                if(deck!=null){
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                        Text("Current · ${facts.current} lands",fontWeight=FontWeight.Bold)
                        Text("${facts.sources.size} nonbasic",color=Muted,fontSize=13.sp)
                    }
                }
                @Composable fun RowScope.cell(label:String,weight:Float=1f,ink:androidx.compose.ui.graphics.Color=Foreground){
                    Text(label,Modifier.weight(weight),color=ink,fontSize=12.sp,lineHeight=16.sp,
                        textAlign=if(weight>1.5f)TextAlign.Start else TextAlign.End)
                }
                Row(Modifier.fillMaxWidth()){
                    cell("Basic land",2.4f,Muted)
                    cell("Pips",1f,Muted)
                    if(deck!=null)cell("Now",1f,Muted)
                    cell("Target",1.25f,Muted)
                    if(deck!=null)cell("Δ",.9f,Muted)
                }
                HorizontalDivider(color=Accent.copy(.4f))
                for(i in basics.indices)if(counts[i]+facts.owned[i]>0 || facts.pips[i]>0){
                    val diff=counts[i]-facts.owned[i]
                    Row(Modifier.fillMaxWidth().padding(vertical=3.dp),verticalAlignment=Alignment.CenterVertically){
                        Row(Modifier.weight(2.4f),verticalAlignment=Alignment.CenterVertically){
                            ManaSymbol(symbols[i].toString(),Modifier.size(16.dp))
                            Text(basics[i],Modifier.padding(start=5.dp),fontSize=12.sp)
                        }
                        cell("%.1f".format(java.util.Locale.US,facts.pips[i]).removeSuffix(".0"))
                        if(deck!=null)cell(facts.owned[i].toString())
                        cell(counts[i].toString(),1.25f)
                        if(deck!=null)cell(if(diff==0)"—" else "%+d".format(diff),.9f,
                            if(diff>0)Mint else if(diff<0)MaterialTheme.colorScheme.error else Muted)
                    }
                }
                if(counts.sum()+facts.sources.size>target)Text("Replace ${counts.sum()+facts.sources.size-target} nonbasic lands to make room.",color=AccentText,fontSize=13.sp)
            }
        }
        Frame{
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                Text((deckFormats[format]?:"Limited")+" default",Modifier.weight(1f),fontWeight=FontWeight.Bold)
                Text("$base lands",fontWeight=FontWeight.Bold)
            }
            if(deck!=null){
                LandAdjustment("Mana curve",if(curve)facts.curve.toDouble() else 0.0){
                    AdjustmentSwitch("Average %.2f".format(facts.average),curve){curve=it}
                }
                val strategyName=if(facts.strategy<0)"Cost-ignoring strategy" else "Land strategy"
                LandAdjustment(strategyName,settings.adjustment(facts.strategy).toDouble()){
                    AdjustmentSwitch("Enable "+strategyName.lowercase(),strategyEnabled){strategyChoice=it}
                    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                        Text("Land offset",Modifier.weight(1f),fontSize=13.sp,color=if(strategyEnabled)Foreground else Muted)
                        IconButton(enabled=strategyEnabled && offset> -10,onClick={chosen=offset-1}){Text("−")}
                        Text("%+d".format(offset),color=if(strategyEnabled)Foreground else Muted)
                        IconButton(enabled=strategyEnabled && offset<15,onClick={chosen=offset+1}){Text("+")}
                    }
                }
                LandAdjustment("Ramp reduction",-credit){
                    if(settings.blocksRamp(facts.strategy))Text("Off for land strategies",fontSize=13.sp,color=Muted)
                    else{
                        AdjustmentSwitch("${facts.ramp.size} cards × %.2f".format(factor),ramp){ramp=it}
                        if(ramp){
                            CompactSlider(factor,{factor=it},steps=19)
                            if(facts.ramp.isNotEmpty())Text(facts.ramp.joinToString(", "),fontSize=13.sp,color=Muted)
                        }
                    }
                }
                LandAdjustment("MDFC lands",if(modal)-facts.mdfc*.5 else 0.0){
                    AdjustmentSwitch("${facts.mdfc} spell lands × ½",modal){modal=it}
                }
            }
        }
        Surface(color=Accent.copy(.16f),shape=androidx.compose.foundation.shape.RoundedCornerShape(14.dp)){
            Row(Modifier.fillMaxWidth().padding(14.dp),horizontalArrangement=Arrangement.SpaceBetween){
                Text("Recommended",fontWeight=FontWeight.Bold)
                Text("$target lands",fontWeight=FontWeight.Bold)
            }
        }
        if(deck!=null && ready && facts.missing==0){
            val missing=missingBasics(facts,counts)
            val qty=missing.values.sum()
            if(qty>0 && missing.keys.all{it in printings}){
                Button(colors=goldButtonColors(),onClick={confirm=true},modifier=Modifier.fillMaxWidth()){Text("Add $qty basic lands")}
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

@Composable
private fun AdjustmentSwitch(label:String,checked:Boolean,toggle:(Boolean)->Unit){
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
        Text(label,Modifier.weight(1f),fontSize=13.sp)
        CompactSwitch(checked,toggle)
    }
}

@Composable
private fun LandAdjustment(label:String,delta:Double,content:@Composable ()->Unit){
    var expanded by remember{mutableStateOf(false)}
    HorizontalDivider(color=Foreground.copy(.12f))
    Row(Modifier.fillMaxWidth().clickable{expanded=!expanded}.heightIn(min=36.dp),verticalAlignment=Alignment.CenterVertically){
        Text(label,Modifier.weight(1f),fontSize=14.sp)
        Text(if(delta==0.0)"—" else "%+.2f".format(java.util.Locale.US,delta).trimEnd('0').trimEnd('.'),
            color=if(delta>0)Mint else if(delta<0)MaterialTheme.colorScheme.error else Muted)
        Text(if(expanded)"  ▴" else "  ▾",color=Muted)
    }
    androidx.compose.animation.AnimatedVisibility(expanded){Column{content()}}
}
