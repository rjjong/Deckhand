package com.mtgdeckhand.app

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import coil.decode.SvgDecoder
import coil.request.ImageRequest
import com.google.gson.Gson
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

data class ScannerSetList(val data:List<ScannerSet>)
data class ScannerSet(val code:String,val name:String,val icon_svg_uri:String?=null,val digital:Boolean=false)
internal val scannerSetCode = Regex("[a-z0-9]{2,12}")

internal fun ScannerSetList.paperSets() = data.asSequence().filterNot{it.digital}
    .map{it.copy(code=it.code.lowercase())}
    .filter{scannerSetCode.matches(it.code) && it.name.isNotBlank()}
    .distinctBy{it.code}.sortedBy{it.name.lowercase()}.toList()

internal fun List<ScannerSet>.searchScannerSets(query:String):List<ScannerSet>{
    val term=query.trim()
    return if(term.isEmpty())this else filter{it.code.contains(term,true) || it.name.contains(term,true)}
}

private fun Context.bundledScannerSets() = boosterRows().useLines{lines->
    lines.map{line->
        val (code,name)=line.split('\t',limit=3)
        ScannerSet(code.lowercase(),name)
    }.sortedBy{it.name.lowercase()}.toList()
}

@Composable
private fun SetSymbol(set:ScannerSet){
    val context=LocalContext.current
    val model=remember(context,set){
        val url=set.icon_svg_uri?.takeIf{it.startsWith("https://svgs.scryfall.io/sets/")}
            ?: "https://svgs.scryfall.io/sets/${set.code}.svg"
        ImageRequest.Builder(context).data(url).decoderFactory(SvgDecoder.Factory()).build()
    }
    Box(Modifier.size(42.dp).background(Foreground.copy(.07f),RoundedCornerShape(12.dp)),contentAlignment=Alignment.Center){
        AsyncImage(model,null,Modifier.size(26.dp),error=painterResource(R.drawable.web_decks),
            colorFilter=ColorFilter.tint(Foreground))
    }
}

@Composable
internal fun ScannerSetPicker(codes:List<String>,close:()->Unit,apply:(Set<String>)->Unit){
    val context=LocalContext.current
    var query by remember { mutableStateOf("") }
    val initial=remember(codes){codes.toSet()}
    var selected by remember(initial){mutableStateOf(initial)}
    var sets by remember { mutableStateOf(emptyList<ScannerSet>()) }
    var offline by remember { mutableStateOf(false) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(attempt){
        offline=false
        val cache=File(context.cacheDir,"scanner-sets.json")
        val gson=Gson()
        val cached=withContext(Dispatchers.IO){
            runCatching { gson.fromJson(cache.readText(),ScannerSetList::class.java).paperSets() }.getOrNull()
        }
        if(!cached.isNullOrEmpty()){
            sets=cached
            if(System.currentTimeMillis()-cache.lastModified() < 86_400_000L)return@LaunchedEffect
        }
        try {
            val catalog=api.scannerSets()
            sets=withContext(Dispatchers.IO){
                val paper=catalog.paperSets()
                check(paper.isNotEmpty())
                runCatching{cache.writeText(gson.toJson(ScannerSetList(paper)))}
                paper
            }
        }catch(e:CancellationException){
            throw e
        }catch(_:Exception){
            if(sets.isEmpty())sets=withContext(Dispatchers.IO){context.bundledScannerSets()}
            offline=true
        }
    }
    val matches=remember(query,sets){sets.searchScannerSets(query)}
    SheetDialog(onDismissRequest=close,title={
        Text("Exclude sets",fontWeight=FontWeight.Bold)
    },text={
        Column(Modifier.fillMaxWidth()){
            SearchPill(query,{query=it},"Search set name or code"){}
            if(offline)Row(verticalAlignment=Alignment.CenterVertically){
                Text("Showing saved sets",Modifier.weight(1f),color=Muted)
                TextButton(onClick={attempt++}){Text("Retry")}
            }
            Row(Modifier.fillMaxWidth().padding(vertical=12.dp),horizontalArrangement=Arrangement.SpaceBetween){
                Text(if(selected.size>=1000)"1,000 set limit" else "${selected.size} selected",
                    color=Accent,fontWeight=FontWeight.SemiBold)
                if(sets.isNotEmpty())Text("${matches.size} ${if(matches.size==1)"set" else "sets"}",color=Muted)
            }
            LazyColumn(Modifier.fillMaxWidth().weight(1f)){
                if(sets.isEmpty())item{
                    Box(Modifier.fillMaxWidth().padding(24.dp),contentAlignment=Alignment.Center){CircularProgressIndicator()}
                } else if(matches.isEmpty())item{
                    Text("No sets found",color=Muted,modifier=Modifier.padding(vertical=16.dp))
                }
                items(matches,key={it.code}){set->
                    val checked=set.code in selected
                    val enabled=checked || selected.size<1000
                    Row(Modifier.fillMaxWidth()
                        .background(if(checked)Accent.copy(.12f) else androidx.compose.ui.graphics.Color.Transparent,RoundedCornerShape(14.dp))
                        .toggleable(value=checked,enabled=enabled,role=Role.Checkbox,
                            onValueChange={selected=if(it)selected+set.code else selected-set.code})
                        .padding(10.dp),verticalAlignment=Alignment.CenterVertically){
                        SetSymbol(set)
                        Column(Modifier.weight(1f).padding(horizontal=12.dp)){
                            Text(set.name,fontWeight=FontWeight.SemiBold)
                            Text(set.code.uppercase(),style=MaterialTheme.typography.labelSmall,color=Muted)
                        }
                        Checkbox(checked,null,enabled=enabled)
                    }
                }
            }
        }
    },dismissButton={TextButton(onClick=close){Text("Cancel")}},
    confirmButton={Button(onClick={apply(selected)},enabled=selected!=initial){Text("Apply")}})
}
