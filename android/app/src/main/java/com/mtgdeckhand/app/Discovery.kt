package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.*
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.*
import java.text.Normalizer
import java.util.concurrent.TimeUnit

internal data class Suggestion(val id:String?,val name:String?,val trend_zscore:Double?,val set_name:String?=null)
internal data class Category(val header:String?,val cardviews:List<Suggestion>?,val more:String?)
internal data class Rankings(val cardlists:List<Category>?)
internal data class Container(val json_dict:Rankings?)
internal data class Feed(val container:Container?,val cardviews:List<Suggestion>?,val more:String?,val cards:List<Suggestion>?)
internal data class Picks(val groups:Map<String,List<Copy>>,val next:String?)

internal fun slug(name:String)=Normalizer.normalize(name.substringBefore("//").lowercase(),Normalizer.Form.NFD)
    .replace(Regex("[\\p{M}'’]"),"").replace(Regex("[^a-z0-9]+"),"-").trim('-')

internal fun commanderPaths(leaders:List<String>):List<String>{
    val names=leaders.map(::slug)
    if(names.isEmpty())return emptyList()
    val pair=if(names.size==2)listOf(names.joinToString("-"),names.reversed().joinToString("-")) else emptyList()
    return (pair+names.first()).distinct().map{"commanders/$it.json"}
}

private val printingId=Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}",RegexOption.IGNORE_CASE)
internal fun Feed.picks(path:String,ideas:Boolean=false):Picks {
    val spoilers=path=="spoilers"
    val lists=when {
        spoilers -> requireNotNull(cards).groupBy{it.set_name.orEmpty()}.map{Category(it.key,it.value,null)}
        cardviews!=null -> listOf(Category(null,cardviews,more))
        else -> requireNotNull(container?.json_dict?.cardlists)
    }
    val sections=linkedMapOf<String,MutableList<Copy>>()
    val seen=hashSetOf<String>()
    for(list in if(ideas || spoilers)lists else lists.take(1)){
        val label=if(ideas || spoilers)list.header.orEmpty() else ""
        for(card in list.cardviews.orEmpty()){
            val id=card.id?:continue
            val name=card.name?.takeIf{it.isNotBlank()}?:continue
            if(path.startsWith("top/") && (card.trend_zscore?:0.0)<=0)continue
            if(!printingId.matches(id) || !seen.add(name.lowercase()))continue
            sections.getOrPut(label){mutableListOf()}.add(Copy("",id,name))
        }
    }
    val next=lists.firstOrNull()?.more?.takeIf{!ideas && !spoilers && it!=path &&
        it.startsWith(path.substringBefore('/')+"/") && it.matches(Regex("(top|commanders)/[a-z0-9-]+[.]json"))}
    return Picks(sections,next)
}

private interface DiscoveryApi {
    @GET("https://json.edhrec.com/pages/{path}") suspend fun page(@Path(value="path",encoded=true) path:String):Feed
    @GET("api/spoilers") suspend fun spoilers():Feed
    @GET("api/scryfall/cards/random?q=game%3Apaper%20legal%3Acommander") suspend fun random():CardData
}

private object DiscoveryData {
    val api=Retrofit.Builder().baseUrl("https://mtgdeckhand.com/")
        .client(okhttp3.OkHttpClient.Builder().callTimeout(30,TimeUnit.SECONDS).build())
        .addConverterFactory(GsonConverterFactory.create()).build().create(DiscoveryApi::class.java)
    // Keep only card IDs, names and category labels from large commander responses.
    private val cache=android.util.LruCache<String,Pair<Long,Picks>>(32)
    suspend fun load(path:String,ideas:Boolean,refresh:Boolean):Picks{
        val now=android.os.SystemClock.elapsedRealtime()
        val key="$ideas/$path"
        val ttl=if(path=="spoilers")300000L else 3600000L
        cache.get(key)?.let{if(!refresh && now-it.first<ttl)return it.second}
        val feed=if(path=="spoilers")api.spoilers() else api.page(path)
        val picks=withContext(Dispatchers.Default){feed.picks(path,ideas)}
        cache.put(key,now to picks)
        return picks
    }
}

@Composable
fun RandomPick(cache:OfflineCards,open:(Copy)->Unit){
    var pick by remember { mutableStateOf<Copy?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(true) }
    var failed by remember { mutableStateOf(false) }
    val haptic=LocalHapticFeedback.current
    LaunchedEffect(attempt,cache.edition){
        busy=true
        failed=false
        try{
            val row=cache.dao.random(pick?.printing.orEmpty())
            pick=if(row!=null)Copy("",row.id,row.name) else DiscoveryData.api.random().let{Copy("",it.id,it.name)}
        }catch(e:CancellationException){throw e}
        catch(_:Exception){failed=true}
        finally{busy=false}
    }
    Column(Modifier.fillMaxSize().padding(vertical=10.dp),horizontalAlignment=Alignment.CenterHorizontally){
        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        pick?.let{card->
            Box(Modifier.weight(1f).fillMaxWidth().pointerInput(card.printing){
                var distance=0f
                detectVerticalDragGestures(onDragStart={distance=0f},onDragEnd={
                    if(distance>56.dp.toPx() && !busy){
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        attempt++
                    }
                }){_,dy->distance+=dy}
            },contentAlignment=Alignment.Center){
                AsyncImage(photo(card.printing,"normal"),card.name,
                    Modifier.fillMaxHeight().aspectRatio(.715f).clickable{open(card)})
            }
            TextButton(onClick={open(card)}){Text(card.name,maxLines=1)}
        }
        if(failed)Text("Couldn’t load a random card.")
        Button(enabled=!busy,onClick={attempt++}){Text(if(failed)"Retry" else "Random card")}
    }
}

@Composable
fun Discover(cache:OfflineCards,showSpoilers:Boolean=false,consumed:()->Unit={},open:(Copy)->Unit){
    var page by rememberSaveable{mutableStateOf("Search")}
    LaunchedEffect(showSpoilers){if(showSpoilers){page="Spoilers";consumed()}}
    if(page=="Search"){
        Search(cache,{page=it},open)
        return
    }
    var commander by rememberSaveable{mutableStateOf<String?>(null)}
    fun back(){if(commander!=null)commander=null else page="Search"}
    BackHandler{back()}
    Column(Modifier.safeDrawingPadding().padding(horizontal=14.dp)){
        Header(commander?:page,if(page=="Spoilers")"SCRYFALL" else "EDHREC"){
            TextButton(onClick=::back){Text("Back")}
        }
        val state=androidx.compose.runtime.saveable.rememberSaveableStateHolder()
        state.SaveableStateProvider(commander?:"feed"){
            Inspiration(cache,page=="Spoilers",listOfNotNull(commander),emptyList(),{commander=it},open)
        }
    }
}

@Composable
fun Inspiration(cache:OfflineCards,spoilers:Boolean,leaders:List<String>,deck:List<Copy>,ideasFor:(String)->Unit,open:(Copy)->Unit){
    val context=androidx.compose.ui.platform.LocalContext.current
    val ideas=leaders.isNotEmpty()
    var trending by rememberSaveable{mutableStateOf(false)}
    var period by rememberSaveable{mutableStateOf("Week")}
    if(!ideas && !spoilers){
        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
            FilterChip(!trending,{trending=false},{Text("Top commanders")})
            FilterChip(trending,{trending=true},{Text("Trending")})
        }
        Choice("Period",listOf("Week","Month","Year"),period){period=it}
    }
    val paths=when{
        spoilers->listOf("spoilers")
        ideas->commanderPaths(leaders)
        else->listOf((if(trending)"top/" else "commanders/")+period.lowercase()+".json")
    }
    key(paths){
        var term by rememberSaveable {mutableStateOf("")}
        var groups by remember {mutableStateOf<Map<String,List<Copy>>>(emptyMap())}
        var next by remember {mutableStateOf<String?>(null)}
        var attempt by remember {mutableIntStateOf(0)}
        var more by remember {mutableStateOf(false)}
        var loading by remember {mutableStateOf(true)}
        var error by remember {mutableStateOf(false)}
        var solo by remember {mutableStateOf(false)}
        val loaded=remember{mutableSetOf<String>()}
        LaunchedEffect(attempt){
            loading=true
            error=false
            try{
                val options=if(more)listOfNotNull(next) else paths
                for(path in options){
                    val result=try{DiscoveryData.load(path,ideas,attempt>0 && !more)}
                    catch(e:retrofit2.HttpException){if(e.code()==404 && path!=options.last())continue else throw e}
                    if(ideas && result.groups.isEmpty() && path!=options.last())continue
                    solo=leaders.size==2 && path==paths.last()
                    if(!more)loaded.clear()
                    loaded.add(path)
                    groups=if(!more)result.groups else mapOf("" to (groups[""].orEmpty()+result.groups[""].orEmpty()).distinctBy{it.name.lowercase()})
                    if(spoilers)context.sawSpoilers(result.groups.values.flatten().map{it.printing}.toSet())
                    next=result.next?.takeUnless{it in loaded}
                    break
                }
            }catch(e:CancellationException){throw e}
            catch(_:Exception){error=true}
            finally{loading=false}
        }
        OutlinedTextField(term,{term=it},Modifier.fillMaxWidth(),singleLine=true,
            shape=RoundedCornerShape(24.dp),placeholder={Text("Card name…")},
            trailingIcon={TextButton(enabled=!loading,onClick={more=false;attempt++}){Text("Refresh")}})
        if(loading)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(error)TextButton(onClick={attempt++}){Text("Couldn’t load cards · Retry")}
        if(solo)Text("Showing ideas for ${leaders.first()} only.",color=Gold,fontSize=13.sp)
        val local by produceState<Map<String,OracleRow>>(emptyMap(),groups,cache.edition){
            if(!spoilers) value=withContext(Dispatchers.IO){
                groups.values.flatten().map{it.name.lowercase()}.distinct().chunked(500)
                    .flatMap{cache.dao.facts(it)}.associateBy{it.normalized}
            }
        }
        val visible=remember(groups,term,deck,local){
            val skip=deck.map{it.name.lowercase()}.toSet()
            groups.mapValues{(_,cards)->cards.filter{it.name.lowercase() !in skip && it.name.contains(term.trim(),true)}
                .map{c->local[c.name.lowercase()]?.let{c.copy(printing=it.id)}?:c}
            }.filterValues{it.isNotEmpty()}
        }
        if(!loading && !error && visible.isEmpty())Text(when{
            term.isNotBlank()->"No matches in loaded cards."
            spoilers->"No new previews right now."
            else->"No new suggestions."
        },Modifier.padding(10.dp))
        key(term){
            CardGrid(emptyList(),next!=null && !loading && !error,{more=true;attempt++},visible,
                autoLoad=term.isBlank() && visible.isNotEmpty(),ideasFor=ideasFor.takeIf{!ideas && !spoilers && !trending},open=open)
        }
    }
}
