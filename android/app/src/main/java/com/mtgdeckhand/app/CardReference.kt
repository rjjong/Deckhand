package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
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
        if(rules==null)LinearProgressIndicator() else {
            if(rules.isNullOrEmpty())Text("No rulings for this card.")
            for(rule in rules.orEmpty()){
                Text(rule.d,color=Gold,modifier=Modifier.padding(top=10.dp))
                OracleText(rule.c)
            }
        }
    }
}

@Composable
fun Locations(card:Copy,account:AccountModel,locate:(String)->Unit) {
    val snapshot=account.snapshot
    val matches=remember(snapshot,card.name){snapshot.cards.orEmpty().filter{it.name.equals(card.name,true)}}
    val owned=matches.filter{it.shelf=="all"}
    val count=owned.sumOf{it.qty}
    var expanded by remember(card.name){mutableStateOf(false)}
    Text("In collection  $count",Modifier.clickable(enabled=count>0){expanded=true}.padding(vertical=10.dp),
        textDecoration=androidx.compose.ui.text.style.TextDecoration.Underline,fontSize=13.sp)
    if(expanded) AlertDialog(onDismissRequest={expanded=false},title={Text(card.name)},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            val shelves=snapshot.shelves.orEmpty().associateBy{it.id}
            @Composable fun link(id:String,n:Int){
                TextButton(onClick={expanded=false;locate(id)},modifier=Modifier.fillMaxWidth()){
                    Text(shelves[id]?.name?:"Unsorted",Modifier.weight(1f))
                    Text("× $n  ›")
                }
            }
            for((printing,copies) in owned.groupBy{it.printing}){
                Row(verticalAlignment=Alignment.CenterVertically){
                    AsyncImage(photo(printing),null,Modifier.size(54.dp,76.dp))
                    Column(Modifier.padding(10.dp)){
                        Text(copies.first().edition.orEmpty().uppercase().ifBlank{"Printing"})
                        Text("Owned · ${copies.sumOf{it.qty}}",color=Mint)
                    }
                }
                matches.filter{it.printing==printing && (it.shelf=="unsorted" || it.shelf.startsWith("binder:"))}
                    .groupBy{it.shelf}.forEach{(id,list)->link(id,list.sumOf{it.qty})}
            }
            val decks=matches.filter{it.shelf.startsWith("deck:") && !it.proxy}.groupBy{it.shelf}
            if(decks.isNotEmpty()){
                Text("Playing · all printings",color=Mint)
                decks.forEach{(id,list)->link(id,list.sumOf{it.qty})}
            }
        }
    },confirmButton={TextButton(onClick={expanded=false}){Text("Close")}})
}
