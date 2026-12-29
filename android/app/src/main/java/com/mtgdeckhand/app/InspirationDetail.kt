package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.runtime.saveable.rememberSaveable
import kotlinx.coroutines.sync.withPermit
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.*

internal suspend fun resolveIdeas(cache:OfflineCards,names:List<String>):Map<String,OracleRow> = withContext(Dispatchers.IO){
    val wanted=names.distinctBy{it.lowercase()}.take(600)
    val rows=wanted.map{it.lowercase()}.chunked(500).flatMap{cache.dao.facts(it)}.associateBy{it.normalized}.toMutableMap()
    for(batch in wanted.filterNot{it.lowercase() in rows}.chunked(70)){
        try{
            val found=api.related(mapOf("identifiers" to batch.map{mapOf("name" to it.substringBefore(" // "))})).data
            for(card in found){
                val row=card.catalogRow()
                rows[row.normalized]=row
                rows.putIfAbsent(row.normalized.substringBefore(" // "),row)
            }
        }catch(e:CancellationException){throw e}
        catch(_:Exception){if(rows.isEmpty())throw IllegalStateException("Card data unavailable") else break}
    }
    rows
}

@Composable
internal fun IdeaHero(card:Copy,open:(Copy)->Unit){
    val gallery=LocalGallery.current
    Box(Modifier.fillMaxWidth().padding(vertical=10.dp),contentAlignment=Alignment.Center){
        Box(Modifier.fillMaxWidth(.48f).wrapContentWidth().widthIn(max=186.dp).clickable{gallery(listOf(card));open(card)}){
            CardArt(card,false,false)
        }
    }
}

@Composable
internal fun IdeaChoices(cache:OfflineCards,card:Copy,leader:Boolean,dismiss:()->Unit,
                         open:(Copy)->Unit,commander:(Copy)->Unit,played:(Copy)->Unit){
    val eligible by produceState(leader,card,cache.edition){
        if(!leader){
            val row=cache.dao.lookup(card.printing,card.name.lowercase())
            value=row?.leader("commander")?:try{api.get(card.printing).catalogRow().leader("commander")}
                catch(e:CancellationException){throw e}catch(_:Exception){false}
        }
    }
    AlertDialog(onDismissRequest=dismiss,title={Text(card.name)},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            if(eligible)HubRow(R.drawable.web_decks,"As Commander","Build around this card"){dismiss();commander(card)}
            HubRow(R.drawable.web_spark,"Played With","Cards often played together"){dismiss();played(card)}
            HubRow(R.drawable.web_library,"Card Details","Printing, text and prices"){dismiss();open(card)}
        }
    },confirmButton={TextButton(onClick=dismiss){Text("Cancel")}})
}

@Composable
internal fun BoxScope.BackToTop(scroll:LazyGridState){
    val scope=rememberCoroutineScope()
    val shown by remember(scroll){derivedStateOf{scroll.firstVisibleItemIndex>0 || scroll.firstVisibleItemScrollOffset>180}}
    if(shown)FloatingActionButton(onClick={scope.launch{scroll.animateScrollToItem(0)}},
        modifier=Modifier.align(Alignment.BottomEnd).padding(horizontal=12.dp,vertical=10.dp),
        containerColor=ButtonGold,contentColor=androidx.compose.ui.graphics.Color.Black){
        Icon(Icons.Default.KeyboardArrowUp,"Back to top")
    }
}

@Composable
internal fun CommanderDecks(cache:OfflineCards,card:Copy,inset:Dp,open:(Copy)->Unit,
                            commander:(Copy)->Unit,played:(Copy)->Unit,preview:(String)->Unit){
    var attempt by remember{mutableIntStateOf(0)}
    var selected by remember{mutableStateOf<Copy?>(null)}
    val decks by produceState<List<RecentDeck>?>(null,card,attempt){
        value=null
        try{
            val result=DiscoveryData.api.decks(slug(card.name)).decks
            value=result.filter{it.urlhash?.matches(Regex("[A-Za-z0-9_-]{1,80}"))==true}
        }catch(e:CancellationException){throw e}catch(_:Exception){value=emptyList()}
    }
    val scroll=rememberLazyGridState()
    var limit by rememberSaveable(card.name){mutableIntStateOf(10)}
    val covers=remember(card){mutableStateMapOf<String,String>()}
    val slots=remember{kotlinx.coroutines.sync.Semaphore(2)}
    selected?.let{IdeaChoices(cache,it,true,{selected=null},open,commander,played)}
    Box(Modifier.fillMaxSize()){
        LazyVerticalGrid(GridCells.Adaptive(146.dp),state=scroll,contentPadding=PaddingValues(top=inset,bottom=82.dp),
            horizontalArrangement=Arrangement.spacedBy(10.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            item(span={GridItemSpan(maxLineSpan)}){IdeaHero(card){selected=it}}
            item(span={GridItemSpan(maxLineSpan)}){CategoryLabel("Recent decks · EDHREC")}
            if(decks==null)item(span={GridItemSpan(maxLineSpan)}){Loading()}
            else if(decks.isNullOrEmpty())item{TextButton(onClick={attempt++}){Text("No decks available · Retry")}}
            itemsIndexed(decks.orEmpty().take(limit)){i,deck->
                val id=deck.urlhash!!
                LaunchedEffect(id){
                    if(id !in covers)slots.withPermit{
                        try{
                            val list=DiscoveryData.preview(id)
                            val pick=list.c.randomOrNull()
                            covers[id]=pick?.let{cache.dao.facts(listOf(it.lowercase())).firstOrNull()?.id}?:card.printing
                        }catch(e:CancellationException){throw e}catch(_:Exception){covers[id]=card.printing}
                    }
                }
                val title=deck.tags.orEmpty().joinToString(" · ").ifBlank{"${card.name} #${i+1}"}
                val meta=listOfNotNull(deck.bracket?.let{"Bracket $it"},deck.savedate,deck.price?.let{"$$it"}).joinToString(" · ")
                Artwork(0,Shelf(id,title,"commander",coverId=covers[id]?:card.printing),null,true,null,false,
                    caption=meta,open={preview(id)},edit={})
            }
            if(limit<decks.orEmpty().size)item(span={GridItemSpan(maxLineSpan)}){
                LaunchedEffect(limit){limit+=10}
                Loading(compact=true)
            }
        }
        BackToTop(scroll)
    }
}

internal fun SharedList.boards():Map<String,List<String>>{
    val maybe=m.orEmpty().toMutableList()
    val side=s.orEmpty().toMutableList()
    cp?.let{if(!maybe.remove(it))side.remove(it)}
    return linkedMapOf("Commander" to listOfNotNull(a,a2),"Companion" to listOfNotNull(cp),
        "Main deck" to c,"Sideboard" to side,"Maybeboard" to maybe).filterValues{it.isNotEmpty()}
}

internal class DeckImport(val cloud:Boolean,val save:(Shelf,List<Copy>,Boolean)->Unit)
internal val LocalDeckImport=staticCompositionLocalOf<DeckImport?>{null}

@Composable
internal fun SharedPreview(cache:OfflineCards,load:suspend ()->SharedList,back:()->Unit,open:(Copy)->Unit,thread:ThreadKey?=null,publication:PublicDeck?=null,shareCode:String?=null,returnToCreator:(()->Unit)?=null,likesChanged:(Int)->Unit={}){
    var attempt by remember{mutableIntStateOf(0)}
    var error by remember{mutableStateOf(false)}
    var deck by remember{mutableStateOf<SharedList?>(null)}
    var importing by remember{mutableStateOf(false)}
    val importer=LocalDeckImport.current
    val clipboard=androidx.compose.ui.platform.LocalClipboardManager.current
    LaunchedEffect(attempt){
        error=false
        try{deck=load()}catch(e:CancellationException){throw e}catch(_:Exception){error=true}
    }
    val data=deck
    if(data==null){
        Column(Modifier.statusBarsPadding()){
            MobileBar("Shared deck",back)
            PeerShareButton(shareCode,Modifier.fillMaxWidth())
            if(error)TextButton(onClick={attempt++}){Text("Couldn’t load the deck · Retry")}
            else Loading()
        }
        return
    }
    val author=data.by?.takeIf{it.isNotBlank()}?:publication?.author?.takeIf{it.isNotBlank()}
    val source=publication?.id ?: shareCode?.takeIf{data.creator!=null}
        ?: thread?.deck?.takeIf{it.startsWith("public:")}?.removePrefix("public:")
    val handle=thread?.handle?.takeIf{it.isNotEmpty()}
    val account=LocalGroup.current?.account
    var profile by remember{mutableStateOf(false)}
    if(profile && account!=null){
        DeckCreatorPage(account,cache,source,handle,open){profile=false}
        return
    }
    val shelf=remember(data,publication?.bracket){
        Shelf("preview",data.n,data.f,houseRules=data.houseRules,description=data.ds,
            bracket=(data.bracket ?: publication?.bracket)?.takeIf{it in 1..5})
    }
    val cards by produceState<List<Copy>?>(null,data){
        val boards=data.boards()
        val facts=try{resolveIdeas(cache,boards.values.flatten())}
            catch(e:CancellationException){throw e}
            catch(_:Exception){emptyMap()}
        value=boards.flatMap{(board,names)->
            names.groupingBy{it}.eachCount().map{(name,n)->
                Copy("",facts[name.lowercase()]?.id?:"name:$name",name,if(board=="Main deck")"" else board,qty=n)
            }
        }
    }
    val ready=cards
    if(ready==null){
        Column(Modifier.statusBarsPadding()){MobileBar(data.n,back,author);PeerShareButton(shareCode,Modifier.fillMaxWidth());Loading()}
    }else DeckTools(shelf,ready,cache,emptyMap(),null,remember(data){data.journal.orEmpty().map{it.preview()}},{_,_->},back,
        {action->when(action){
            "Import deck"->importing=true
            "Copy deck list"->clipboard.setText(androidx.compose.ui.text.AnnotatedString(data.exportText()))
        }},{_,_->},readOnly=true,sharedBy=author,canImport=importer!=null,
        viewCreator=returnToCreator ?: if(account!=null && (source!=null || handle!=null))({profile=true}) else null,
        thread=thread?.takeIf{it.requestId==null || data.federatedComments},publication=publication,
        likesChanged=likesChanged,shareCode=shareCode,open=open)
    if(importing && importer!=null)ImportDeck(cache,importer.cloud,{importing=false},initial=data,save=importer.save)
}
