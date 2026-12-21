package com.mtgdeckhand.app

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import kotlinx.coroutines.*

data class Article(val t:String,val u:String,val src:String,val img:String?,val x:String?,val fmt:String?)
data class NewsFeed(val items:List<Article>)

@Composable
fun Reference(page:String,cache:OfflineCards,inspect:(Copy)->Unit,openTool:(String)->Unit,back:()->Unit) {
    val context=LocalContext.current
    var query by rememberSaveable { mutableStateOf("") }
    var retry by remember { mutableIntStateOf(0) }
    var failed by remember { mutableStateOf(false) }
    Header(page){TextButton(onClick=back){Text("Back")}}
    if(page=="Tools"){
        val labels=listOf("News","Judge","Comprehensive rules","Formats & bans","Draft","Lands","Scanner settings","Notifications")
        var settings by remember{mutableStateOf(false)}
        var notifications by remember{mutableStateOf(false)}
        if(notifications) NotificationSettings{notifications=false}
        if(settings) ScanSettings(context.scanOptions(),{settings=false}){settings=false}
        val launchPages=listOf("Decks","Collection","Scan","Search","Life")
        val prefs=context.getSharedPreferences("navigation",0)
        var start by remember{mutableIntStateOf(prefs.getInt("start",2))}
        LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(labels){label->
                Surface(onClick={if(label=="Scanner settings")settings=true else if(label=="Notifications")notifications=true else openTool(label)},
                    color=Glass,shape=RoundedCornerShape(14.dp)) {
                    Row(Modifier.fillMaxWidth().padding(16.dp),verticalAlignment=Alignment.CenterVertically){
                        Text(when(label){"Lands"->"Land calculator";"Judge"->"Ask AI Judge";else->label},Modifier.weight(1f))
                        Text("›",color=Gold)
                    }
                }
            }
            item{ Updates() }
            item { Choice("Startup page",launchPages,launchPages[start]){
                start=launchPages.indexOf(it)
                prefs.edit().putInt("start",start).apply()
            }}
        }
        return
    }
    if(failed){
        TextButton(onClick={failed=false;retry++}){Text("Couldn’t load. Try again")}
    }
    when(page){
        "News"->{
            var articles by remember{mutableStateOf<List<Article>?>(null)}
            LaunchedEffect(retry){
                try{articles=api.news().items}
                catch(e:CancellationException){throw e}
                catch(_:Exception){failed=true}
            }
            if(articles==null && !failed) LinearProgressIndicator(Modifier.fillMaxWidth())
            if(articles?.isEmpty()==true) Text("No news available.")
            LazyColumn(verticalArrangement=Arrangement.spacedBy(10.dp)){
                items(articles.orEmpty()){article->
                    Surface(onClick={
                        val link=Uri.parse(article.u)
                        if(link.scheme in listOf("https","http"))runCatching{context.startActivity(Intent(Intent.ACTION_VIEW,link))}
                    },shape=RoundedCornerShape(14.dp),color=Glass){
                        Column(Modifier.fillMaxWidth()){
                            if(article.img?.startsWith("https://")==true)
                                AsyncImage(article.img,null,Modifier.fillMaxWidth().height(135.dp),contentScale=androidx.compose.ui.layout.ContentScale.Crop)
                            Column(Modifier.padding(14.dp)){
                                Text(article.src,color=Gold,style=MaterialTheme.typography.labelMedium)
                                Text(article.t,style=MaterialTheme.typography.titleMedium)
                                if(!article.x.isNullOrBlank())Text(article.x,maxLines=3,style=MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
        }
        "Comprehensive rules"->{
            val judge:JudgeModel=viewModel()
            var rules by remember{mutableStateOf<List<Rule>?>(null)}
            LaunchedEffect(retry){
                try{rules=withContext(Dispatchers.IO){judge.rules()}}
                catch(e:CancellationException){throw e}
                catch(_:Exception){failed=true}
            }
            if(rules==null && !failed) LinearProgressIndicator(Modifier.fillMaxWidth())
            OutlinedTextField(query,{query=it},Modifier.fillMaxWidth(),singleLine=true,label={Text("Number or rule text")})
            val matches=remember(query,rules){rules.orEmpty().filter{it.n.startsWith(query)||it.t.contains(query,true)}}
            key(query){LazyColumn{
                items(matches){r->
                    Text(r.n,color=Gold,modifier=Modifier.padding(top=10.dp))
                    Text(r.t,modifier=Modifier.padding(bottom=10.dp))
                    HorizontalDivider()
                }
                if(matches.isEmpty() && rules!=null)item{Text("No matching rules.")}
            }}
        }
        "Formats & bans"->{
            var format by rememberSaveable{mutableStateOf("commander")}
            Choice("Format",summaries.keys.map{deckFormats[it]?:it},deckFormats[format]?:format){label->
                format=summaries.keys.first{(deckFormats[it]?:it)==label}
            }
            Text(summaries.getValue(format),Modifier.padding(vertical=10.dp))
            val slot=legalityOrder.indexOf(format)+1
            val banned by remember(slot){cache.dao.banned(slot)}.collectAsStateWithLifecycle(emptyList())
            Text("Banned & restricted · offline catalog",color=Gold)
            OutlinedTextField(query,{query=it},Modifier.fillMaxWidth(),singleLine=true,label={Text("Card name")})
            key(format,query){LazyColumn{
                val filtered=banned.filter{it.name.contains(query,true)}
                if(filtered.isEmpty())item{Text("No matching entries in the downloaded catalog.")}
                items(filtered){c->
                    Row(Modifier.fillMaxWidth().clickable{inspect(Copy("",c.id,c.name))}.padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically){
                        AsyncImage(photo(c.id),null,Modifier.size(48.dp,67.dp))
                        Text(c.name,Modifier.weight(1f).padding(horizontal=10.dp))
                        Text(if(c.legality?.getOrNull(slot-1)=='r')"Restricted" else "Banned",style=MaterialTheme.typography.labelSmall)
                    }
                }
            }}
        }
    }
}

private val summaries=linkedMapOf(
    "standard" to "60+ cards, sideboard up to 15, max 4 copies, 20 life. The newest sets only: about three years. No rotation in 2026; from 2027 the oldest sets leave with the year’s first set.",
    "pauper" to "60+ cards, sideboard up to 15, max 4 copies, 20 life. Only cards ever printed at common.",
    "modern" to "60+ cards, sideboard up to 15, max 4 copies, 20 life. Every set from Eighth Edition and Mirrodin (2003) on. Never rotates.",
    "legacy" to "60+ cards, sideboard up to 15, max 4 copies, 20 life. All of Magic, with a long ban list.",
    "vintage" to "60+ cards, sideboard up to 15, max 4 copies, 20 life. All of Magic; the strongest cards are restricted to 1 copy.",
    "premodern" to "60-card minimum, 4 copies max, sets from Fourth Edition through Scourge (1995–2003).",
    "commander" to "100-card singleton led by a legendary commander, 40 life, colour identity rules, official ban list.",
    "paupercommander" to "Commander, but the 99 are commons and the commander is any uncommon creature. 30 life, 16 commander damage.",
    "duel" to "Competitive 1v1 Commander: 20 life, no commander damage, no sideboard, its own stricter ban list.",
    "predh" to "Commander frozen in time: only cards printed before New Phyrexia (2011), no cards or rules from after.",
)
