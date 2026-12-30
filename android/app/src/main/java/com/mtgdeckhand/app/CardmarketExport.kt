package com.mtgdeckhand.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal fun wantsBatches(cards:List<Copy>,withSets:Boolean):List<List<String>> =
    cards.sortedBy{it.name.lowercase()}.map{card->
        val set=card.expansion?.trim()?.takeIf{withSets && it.isNotBlank()}
        ("${card.qty} ${card.name.trim()}"+(set?.let{" ($it)"}?:"")).replace(Regex("[\\r\\n]+")," ")
    }.chunked(150)

@Composable
internal fun CardmarketExport(cards:List<Copy>,close:()->Unit){
    val context=LocalContext.current
    var withSets by remember{mutableStateOf(false)}
    val lists=remember(cards,withSets){wantsBatches(cards,withSets)}
    var index by remember{mutableIntStateOf(0)}
    var status by remember(index,withSets){mutableStateOf("")}
    val lines=lists[index].joinToString("\n")
    fun copy(open:Boolean){
        try{
            context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Cardmarket Wants",lines))
            status="Copied list ${index+1}"
        }catch(_:Exception){status="Select and copy the list manually.";return}
        if(open)try{
            context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse("https://www.cardmarket.com/en/Magic/Wants")))
        }catch(_:android.content.ActivityNotFoundException){status="Copied. Open My Wants in your browser."}
    }
    AlertDialog(onDismissRequest=close,title={Text("Export to Cardmarket")},text={
        Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Paste each batch into a separate Cardmarket Wants list and press Add. Set foil and condition there.",fontSize=14.sp)
            Row(verticalAlignment=Alignment.CenterVertically){
                Text("Include expansions",Modifier.weight(1f))
                CompactSwitch(withSets,{withSets=it})
            }
            if(withSets && cards.any{it.expansion.isNullOrBlank()})
                Text("Cards without a known expansion accept any printing.",color=Muted,fontSize=13.sp)
            Row(verticalAlignment=Alignment.CenterVertically){
                if(lists.size>1)TextButton(enabled=index>0,onClick={index--}){Text("Prev")}
                Text("List ${index+1}/${lists.size} · ${lists[index].size} entries",Modifier.weight(1f),fontSize=13.sp)
                if(lists.size>1)TextButton(enabled=index<lists.lastIndex,onClick={index++}){Text("Next")}
            }
            Surface(color=Glass,shape=MaterialTheme.shapes.medium){
                key(index){SelectionContainer{
                    Text(lines,Modifier.fillMaxWidth().heightIn(max=174.dp).verticalScroll(rememberScrollState()).padding(10.dp),fontSize=14.sp)
                }}
            }
            if(status.isNotBlank())Text(status,color=Muted,fontSize=13.sp)
        }
    },confirmButton={Button(colors=goldButtonColors(),onClick={copy(true)}){Text("Copy & open")}},
        dismissButton={TextButton(onClick=close){Text("Close")};OutlinedButton(onClick={copy(false)}){Text("Copy")}})
}
