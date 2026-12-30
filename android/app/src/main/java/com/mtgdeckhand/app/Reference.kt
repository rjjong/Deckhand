package com.mtgdeckhand.app

import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MoreVert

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
fun Reference(page:String,cache:OfflineCards,inspect:(Copy)->Unit,back:()->Unit) {
    val context=LocalContext.current
    var query by rememberSaveable { mutableStateOf("") }
    var retry by remember { mutableIntStateOf(0) }
    var failed by remember { mutableStateOf(false) }
    var format by rememberSaveable{mutableStateOf("commander")}
    MobileBar(page,back,if(page=="Ban lists")deckFormats[format] else null,linked=page=="Ban lists" || page=="Comprehensive Rules"){
        if(page=="Ban lists")Box{
            var show by remember{mutableStateOf(false)}
            HeaderIconButton(onClick={show=true}){Icon(Icons.Default.MoreVert,"Change format")}
            AnchoredMenu(show,{show=false}){
                summaries.keys.forEach{id->DropdownMenuItem(text={Text(deckFormats[id]?:id,color=if(format==id)AccentText else Foreground)},onClick={format=id;show=false})}
            }
        }
    }
    Spacer(Modifier.height(SearchGap))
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
            if(articles==null && !failed) Loading()
            if(articles?.isEmpty()==true) Text("No news available.")
            LazyColumn(verticalArrangement=Arrangement.spacedBy(10.dp)){
                item{Hero()}
                items(articles.orEmpty()){article->
                    Surface(onClick={
                        val link=Uri.parse(article.u)
                        if(link.scheme in listOf("https","http"))runCatching{context.startActivity(Intent(Intent.ACTION_VIEW,link))}
                    },shape=RoundedCornerShape(14.dp),color=Glass){
                        Column(Modifier.fillMaxWidth()){
                            if(article.img?.startsWith("https://")==true)
                                AsyncImage(article.img,null,Modifier.fillMaxWidth().height(135.dp),contentScale=androidx.compose.ui.layout.ContentScale.Crop)
                            Column(Modifier.padding(14.dp)){
                                Text(article.src,color=AccentText,style=MaterialTheme.typography.labelMedium)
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
            SearchPill(query,{query=it},"Number or rule text…"){}
            if(rules==null && !failed) Loading()
            val matches=remember(query,rules){rules.orEmpty().filter{it.n.startsWith(query)||it.t.contains(query,true)}}
            key(query){LazyColumn{
                items(matches){r->
                    Text(r.n,color=AccentText,modifier=Modifier.padding(top=10.dp))
                    Text(r.t,modifier=Modifier.padding(bottom=10.dp))
                    HorizontalDivider()
                }
                if(matches.isEmpty() && rules!=null)item{Text("No matching rules.")}
            }}
        }
        "Format rules"->LazyColumn{
            items(summaries.keys.toList()){id->Frame(deckFormats[id]?:id.replaceFirstChar{it.uppercase()}){Text(summaries.getValue(id))}}
        }
        "Ban lists"->{
            var filter by rememberSaveable{mutableStateOf("All")}
            Box(Modifier.fillMaxWidth().padding(horizontal=8.dp,vertical=10.dp)){
                SearchPill(query,{query=it},"Card name…"){
                    Box{
                        var show by remember{mutableStateOf(false)}
                        IconButton(onClick={show=true}){
                            Icon(androidx.compose.ui.res.painterResource(R.drawable.web_filter),"Filter status",tint=if(filter=="All")Foreground else Gold)
                        }
                        AnchoredMenu(show,{show=false}){
                            listOf("All","Banned","Restricted").forEach{status->
                                DropdownMenuItem(text={Text(status,color=if(filter==status)AccentText else Foreground)},onClick={filter=status;show=false})
                            }
                        }
                    }
                }
            }
            val slot=legalityOrder.indexOf(format)+1
            val banned by remember(slot){cache.dao.banned(slot)}.collectAsStateWithLifecycle(emptyList())
            key(format,query,filter){LazyColumn{
                val filtered=banned.filter{it.name.contains(query,true) && (filter=="All" || (filter=="Restricted")==(it.legality?.getOrNull(slot-1)=='r'))}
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
