package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.gson.Gson
import java.util.zip.GZIPInputStream
import kotlinx.coroutines.*

private data class Official(val d:String,val c:String)
private data class OfficialList(val o:String,val r:List<Official>)

@Composable
fun CardReference(card:CardData,oracle:OracleRow?){
    val dir=LocalContext.current.cacheDir
    val id=card.oracle_id?:oracle?.oracleId
    var panel by remember(card.id){mutableStateOf("Legality")}
    var rules by remember(id){mutableStateOf<List<Official>?>(null)}
    var error by remember(panel,id){mutableStateOf(false)}
    LaunchedEffect(panel,id){
        if(id==null)return@LaunchedEffect
        try{
            if(panel=="Rulings" && rules==null)rules=withContext(Dispatchers.IO){
                GZIPInputStream(referenceFile(dir,false).inputStream().buffered()).bufferedReader().useLines{lines->
                    lines.firstOrNull{it.contains(id)}?.let{Gson().fromJson(it,OfficialList::class.java)}
                        ?.takeIf{it.o==id}?.r.orEmpty()
                }
            }
        }catch(e:CancellationException){throw e}
        catch(_:Exception){error=true}
    }
    HorizontalDivider(Modifier.padding(vertical=12.dp),color=Foreground.copy(.15f))
    Text("LEGALITY",color=Muted,fontSize=11.sp,letterSpacing=1.5.sp)
    BoxWithConstraints(Modifier.fillMaxWidth()){
        val columns=if(maxWidth>=340.dp)2 else 1
        Column{
            for(group in (deckFormats+("premodern" to "Premodern")).entries.chunked(columns)){
                Row(horizontalArrangement=Arrangement.spacedBy(12.dp)){
                    for((key,label) in group){
                        val status=card.legalities?.get(key)?.firstOrNull()?:oracle?.verdict(key)
                        val tint=when(status){'l'->Mint;'b'->MaterialTheme.colorScheme.error;'r'->Gold;else->Muted}
                        Row(Modifier.weight(1f).padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically){
                            Text(if(label=="Pauper Commander")"Pauper Cmdr" else label,Modifier.weight(1f),fontSize=12.sp)
                            Text(when(status){'l'->"Legal";'r'->"Restr.";'b'->"Banned";'n'->"Not legal";else->"Unknown"},
                                modifier=Modifier.background(tint.copy(.12f),androidx.compose.foundation.shape.CircleShape)
                                    .padding(horizontal=6.dp,vertical=2.dp),color=tint,fontSize=11.sp,lineHeight=14.sp)
                        }
                    }
                }
            }
        }
    }
    HorizontalDivider(Modifier.padding(vertical=10.dp),color=Foreground.copy(.15f))
    TextButton(enabled=id!=null,onClick={panel=if(panel=="Rulings")"" else "Rulings"}){
        Text(if(panel=="Rulings")"RULINGS  ▴" else "RULINGS  ▾",letterSpacing=1.5.sp,color=Muted)
    }
    if(error) Text("Couldn’t load. Close and reopen this section to retry.")
    else if(panel=="Rulings"){
        if(rules==null)Loading() else {
            if(rules.isNullOrEmpty())Text("No rulings for this card.")
            for(rule in rules.orEmpty()){
                Text(rule.d,color=AccentText,modifier=Modifier.padding(top=10.dp))
                OracleText(rule.c)
            }
        }
    }
}

internal data class CardLocation(val shelf:String,val printing:String,val edition:String?,val foil:Boolean,val qty:Int){
    val setCode get()=edition.orEmpty().substringBefore('#').trim().uppercase()
    val collectorNumber get()=edition.orEmpty().substringAfter('#',"").trim()

    // Imported copies may all use the same name: placeholder for their artwork.
    // A set and collector number identify the edition independently of its image.
    fun printingKey():Pair<String,Boolean>{
        val set=setCode
        val number=collectorNumber
        return (if(set.isNotEmpty() && number.isNotEmpty())"$set #$number" else printing) to foil
    }
}

private fun Copy.differentVersion(id:String,isFoil:Boolean):Boolean=
    foil!=isFoil || (printing!=id && printing.isNotBlank() && id.isNotBlank() &&
        !printing.startsWith("name:") && !id.startsWith("name:"))

// Old snapshots have assigned quantities but no per-deck mapping. Only infer
// the printing or deck when it is unambiguous. A name alone is not a printing.
private fun cachedPlacements(item:Copy,filed:Boolean,qty:Int,slots:List<Copy>):List<PlayingDeck>{
    fun placement(slot:Copy?,deck:String,n:Int):PlayingDeck{
        val source=slot?.takeIf{filed && item.differentVersion(it.printing,it.foil)} ?: item
        return PlayingDeck(deck,source.printing,source.edition,source.foil,n)
    }
    if(qty==slots.sumOf{it.qty})return slots.map{placement(it,it.shelf,it.qty)}
    val version=slots.distinctBy{it.printing to it.foil}.singleOrNull()
    val deck=slots.map{it.shelf}.distinct().singleOrNull() ?: "playing"
    return listOf(placement(version,deck,qty))
}

internal fun Snapshot.cardLocations(name:String):List<CardLocation>{
    val key=inventoryName(name)
    val rows=cards.orEmpty().filter{it.qty>0 && !it.proxy && inventoryName(it.name)==key}
    val playing=rows.filter{it.shelf=="playing" && it.record!=null}.associateBy{it.record}
    val binders=rows.filter{it.shelf.startsWith("binder:") && it.record!=null}.associateBy{it.record}
    val virtual=shelves.orEmpty().filter{it.virtual}.mapTo(mutableSetOf()){it.id}
    val slots=rows.filter{it.shelf.startsWith("deck:") && it.shelf !in virtual}
    return buildList{
        for(item in rows.filter{it.shelf=="all"}){
            val binder=item.location?.takeIf{it.startsWith("binder:")} ?: binders[item.record]?.shelf
            val used=playing[item.record]
            val placements=if(used==null)emptyList() else used.playedBy ?: cachedPlacements(item,binder!=null,used.qty,slots)
            // Partial stacks show their spare copies. When fully reserved, only
            // a different deck printing or finish implies a separate binder copy.
            val available=if(binder!=null && used!=null && item.qty==used.qty){
                used.separateQty ?: placements.filter{item.differentVersion(it.printing,it.foil)}.sumOf{it.qty}
            }else item.qty-(used?.qty ?: 0)
            if(available>0)add(CardLocation(binder ?: "unsorted",item.printing,item.edition,item.foil,available))
            for(entry in placements){
                add(CardLocation(entry.deck,entry.printing,entry.edition,entry.foil,entry.qty))
            }
        }
    }
}

@Composable
fun Locations(card:Copy,account:AccountModel,locate:(String)->Unit) {
    val snapshot=account.snapshot
    val locations=remember(snapshot,card.name){snapshot.cardLocations(card.name)}
    val count=locations.sumOf{it.qty}
    var expanded by remember(card.name){mutableStateOf(false)}
    Text("In collection  $count",Modifier.clickable(enabled=count>0){expanded=true}.padding(vertical=10.dp),
        textDecoration=androidx.compose.ui.text.style.TextDecoration.Underline,fontSize=13.sp)
    if(expanded)CardLocationsSheet(card.name,locations,snapshot.shelves.orEmpty(),{expanded=false},locate)
}

private fun copyLabel(n:Int)=if(n==1)"1 copy" else "$n copies"

@Composable
internal fun CardLocationsSheet(name:String,locations:List<CardLocation>,shelves:List<Shelf>,close:()->Unit,locate:(String)->Unit){
    val byId=remember(shelves){shelves.associateBy{it.id}}
    val printings=remember(locations){locations.groupBy(CardLocation::printingKey).values.toList()}
    val destinations=locations.distinctBy{it.shelf}.size
    val summary=copyLabel(locations.sumOf{it.qty})+" · "+if(destinations==1)"1 location" else "$destinations locations"
    SheetDialog(onDismissRequest=close,title={
        Column(verticalArrangement=Arrangement.spacedBy(3.dp)){
            Text(name,Modifier.semantics{heading()},fontSize=23.sp,lineHeight=29.sp,
                maxLines=2,overflow=TextOverflow.Ellipsis)
            Text(summary,style=MaterialTheme.typography.labelLarge,color=Mint)
        }
    },text={
        LazyColumn(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(12.dp)){
            items(printings){copies->
                val grouped=copies.groupBy{it.shelf}
                Surface(shape=MaterialTheme.shapes.large,color=Glass,border=BorderStroke(1.dp,Foreground.copy(.1f))){
                    Column{
                        LocationPrinting(name,copies,printings.size>1 && grouped.size>1)
                        for((id,entries) in grouped){
                            HorizontalDivider(color=Foreground.copy(.09f))
                            LocationRow(id,byId[id]?.name,entries.sumOf{it.qty}){close();locate(id)}
                        }
                    }
                }
            }
        }
    })
}

@Composable
private fun LocationPrinting(name:String,copies:List<CardLocation>,showTotal:Boolean){
    val artwork=copies.firstOrNull{photo(it.printing)!=null} ?: copies.first()
    val edition=copies.firstOrNull{!it.edition.isNullOrBlank()} ?: artwork
    val label=buildAnnotatedString{
        append(edition.setCode.ifBlank{"Printing"})
        val number=edition.collectorNumber
        if(number.isNotBlank())withStyle(SpanStyle(color=Muted,fontWeight=FontWeight.Medium)){
            append(" #$number")
        }
    }
    Row(Modifier.fillMaxWidth().padding(12.dp).semantics(mergeDescendants=true){heading()},
        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
        PrintingArt(artwork.printing,name,Modifier.width(52.dp).clip(RoundedCornerShape(4.dp)).clearAndSetSemantics{})
        Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(5.dp)){
            Text(label,color=Foreground,fontSize=17.sp,lineHeight=22.sp,fontWeight=FontWeight.Bold)
            if(artwork.foil){
                val sheen=Brush.linearGradient(listOf(Mint.copy(.16f),Accent.copy(.12f)))
                Row(Modifier.background(sheen,RoundedCornerShape(6.dp)).padding(horizontal=7.dp,vertical=2.dp),
                    verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(4.dp)){
                    Icon(painterResource(R.drawable.binder_foil),null,Modifier.size(13.dp),tint=Mint)
                    Text("Foil",color=Mint,style=MaterialTheme.typography.labelMedium)
                }
            }else Text("Nonfoil",color=Muted,style=MaterialTheme.typography.bodySmall)
        }
        // Avoid repeating a total already shown in the title or the only row.
        if(showTotal)Text(copyLabel(copies.sumOf{it.qty}),color=Mint,style=MaterialTheme.typography.labelLarge)
    }
}

@Composable
private fun LocationRow(id:String,name:String?,qty:Int,open:()->Unit){
    val deck=id.startsWith("deck:") || id=="playing"
    val (icon,kind,tint)=when{
        deck->Triple(R.drawable.web_decks,"Deck",AccentText)
        id.startsWith("binder:")->Triple(R.drawable.web_binder,"Binder",Mint)
        else->Triple(R.drawable.web_library,"Collection",Muted)
    }
    val title=name ?: if(deck)"Playing" else "Unsorted"
    Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerLow)
        .clickable(role=Role.Button,onClickLabel="Open $title",onClick=open)
        .heightIn(min=64.dp).padding(horizontal=12.dp,vertical=10.dp),
        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
        Box(Modifier.size(36.dp).background(tint.copy(.12f),RoundedCornerShape(11.dp)),contentAlignment=Alignment.Center){
            Icon(painterResource(icon),null,Modifier.size(21.dp),tint=tint)
        }
        Column(Modifier.weight(1f)){
            Text(kind,color=tint,style=MaterialTheme.typography.labelMedium)
            Text(title,color=Foreground,fontWeight=FontWeight.SemiBold,fontSize=15.sp,lineHeight=20.sp,
                maxLines=3,overflow=TextOverflow.Ellipsis)
        }
        Text("×$qty",Modifier.clearAndSetSemantics{contentDescription=copyLabel(qty)},
            fontWeight=FontWeight.SemiBold,fontSize=15.sp,color=Foreground)
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight,null,Modifier.size(20.dp),tint=Muted)
    }
}
