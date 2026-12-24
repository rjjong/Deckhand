package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.pager.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.core.*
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

internal data class Suggestion(val id:String?,val name:String?,val trend_zscore:Double?,val set_name:String?=null,val url:String?=null,val type_line:String?=null,val oracle_text:String?=null,val rarity:String?=null,val color_identity:List<String>?=null,val cmc:Double?=null,val legalities:Map<String,String>?=null)
internal data class Category(val header:String?,val cardviews:List<Suggestion>?,val more:String?)
internal data class SaltCard(val salt:Double?)
internal data class Rankings(val cardlists:List<Category>?,val card:SaltCard?=null)
internal data class Container(val json_dict:Rankings?)
internal data class Feed(val container:Container?,val cardviews:List<Suggestion>?,val more:String?,val cards:List<Suggestion>?,val similar:List<String>?=null)
internal data class Picks(val groups:Map<String,List<Copy>>,val next:String?,val similar:List<String> = emptyList())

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
        else -> container?.json_dict?.cardlists.orEmpty()
    }
    val sections=linkedMapOf<String,MutableList<Copy>>()
    val seen=hashSetOf<String>()
    for(list in if(ideas || spoilers)lists else lists.take(1)){
        val label=if(ideas || spoilers)list.header.orEmpty() else ""
        for(card in list.cardviews.orEmpty()){
            val id=card.id?:continue
            val name=card.name?.takeIf{it.isNotBlank()}?:continue
            if(path.startsWith("top/") && !path.contains("/upgraded") && (card.trend_zscore?:0.0)<=0)continue
            if(!printingId.matches(id) || !seen.add(name.lowercase()))continue
            sections.getOrPut(label){mutableListOf()}.add(Copy("",id,name))
        }
    }
    val next=lists.firstOrNull()?.more?.takeIf{!ideas && !spoilers && it!=path &&
        it.startsWith(path.substringBefore('/')+"/") && it.matches(Regex("(top|commanders)/[a-z0-9-]+[.]json"))}
    return Picks(sections,next,similar.orEmpty())
}

internal data class RecentDeck(val urlhash:String?,val tags:List<String>?,val savedate:String?,val price:String?,val bracket:String?)
internal data class RecentDecks(val decks:List<RecentDeck>)
internal interface DiscoveryApi {
    @GET("api/public-decks") suspend fun publicDecks(@Query("cursor") cursor:String?,@Query("sort") sort:String?=null,@Query("q") query:String?=null,
        @Query("format") format:String?=null,@Query("color") color:String?=null,@Query("date") date:String?=null,
        @Query("completion") completion:String?=null):PublicDeckPage
    @GET("api/public-decks/{id}") suspend fun publicDeck(@Path("id") id:String):SharedReply
    @GET("api/inspiration?tab=decks") suspend fun decks(@Query("leader") leader:String):RecentDecks
    @GET("api/inspiration") suspend fun preview(@Query("deck") deck:String):SharedList
    @GET("https://json.edhrec.com/pages/{path}") suspend fun page(@Path(value="path",encoded=true) path:String):Feed
    @GET("api/spoilers") suspend fun spoilers():Feed
}

internal object DiscoveryData {
    private val previews=android.util.LruCache<String,SharedList>(40)
    suspend fun preview(id:String):SharedList=previews.get(id)?:api.preview(id).also{previews.put(id,it)}

    private val saltScores=android.util.LruCache<String,Pair<Long,Double?>>(256)
    suspend fun salt(name:String):Double?{
        val key=slug(name).takeIf{it.isNotBlank()}?:return null
        val now=android.os.SystemClock.elapsedRealtime()
        saltScores.get(key)?.let{if(now-it.first<TimeUnit.DAYS.toMillis(1))return it.second}
        val score=api.page("cards/$key.json").container?.json_dict?.card?.salt?.takeIf{it.isFinite()}
        saltScores.put(key,now to score)
        return score
    }

    val spoilerRows=mutableMapOf<String,OracleRow>()
    val themes=mutableMapOf<String,Map<String,String>>()
    suspend fun themes(kind:String):Map<String,String>{
        themes[kind]?.let{return it}
        val rows=api.page("tags/$kind.json").container?.json_dict?.cardlists?.firstOrNull()?.cardviews.orEmpty()
        return rows.mapNotNull{row->
            val path=row.url?.removePrefix("/tags/")?:return@mapNotNull null
            val name=row.name?:return@mapNotNull null
            if(path.matches(Regex("[a-z0-9-]+")))name to path else null
        }.toMap().also{themes[kind]=it}
    }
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
        if(path=="spoilers")spoilerRows.clear()
        if(path=="spoilers")feed.cards.orEmpty().forEach{c->
            val id=c.id?:return@forEach
            val name=c.name?:return@forEach
            if(c.type_line!=null)spoilerRows[id]=OracleRow(id,name,name.lowercase(),c.type_line,c.oracle_text.orEmpty(),
                c.set_name.orEmpty(),"",mv=c.cmc,identity=c.color_identity?.joinToString(""),rarity=c.rarity,
                commander=c.legalities?.get("commander"),legality=c.legalities?.let{data->legalityOrder.joinToString(""){data[it]?.take(1)?:"?"}})
        }
        val picks=withContext(Dispatchers.Default){
            val all=ideas || path.startsWith("tags/") || path.contains("/upgraded") || path.endsWith("staples.json")
            feed.picks(path,all)
        }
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
    var pull by remember{mutableFloatStateOf(0f)}
    val bounce=remember{Animatable(0f)}
    val haptic=LocalHapticFeedback.current
    LaunchedEffect(attempt,cache.edition){
        busy=true
        failed=false
        try{
            val row=cache.dao.random(pick?.printing.orEmpty())
            if(row!=null){
                if(pick!=null)bounce.animateTo(1f,tween(120))
                pick=Copy("",row.id,row.name)
                bounce.snapTo(-1f)
                bounce.animateTo(0f,tween(220))
            }else if(cache.edition!=null)failed=true
        }catch(e:CancellationException){throw e}
        catch(_:Exception){failed=true}
        finally{busy=false}
    }
    Column(Modifier.fillMaxSize().padding(horizontal=20.dp,vertical=18.dp),horizontalAlignment=Alignment.CenterHorizontally){
        if(pick==null && !failed)Loading(Modifier.weight(1f))
        pick?.let{card->
            Box(Modifier.weight(1f).fillMaxWidth().graphicsLayer{
                translationY=pull+70.dp.toPx()*bounce.value
                alpha=1f-kotlin.math.abs(bounce.value)
                scaleX=1f-.08f*kotlin.math.abs(bounce.value);scaleY=scaleX
            }.pointerInput(card.printing){
                var distance=0f
                detectVerticalDragGestures(onDragStart={distance=0f},onDragCancel={pull=0f},onDragEnd={
                    pull=0f
                    if(distance>56.dp.toPx() && !busy){
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        attempt++
                    }
                }){_,dy->distance+=dy;pull=(distance*.36f).coerceIn(0f,54.dp.toPx())}
            },contentAlignment=Alignment.Center){
                var attemptImage by remember(card.printing){mutableIntStateOf(0)}
                if(attemptImage>=2){
                    val row by produceState<OracleRow?>(null,card.printing){value=cache.dao.lookup(card.printing,card.name.lowercase())}
                    Surface(onClick={open(card)},shape=RoundedCornerShape(16.dp),color=Glass,
                        border=BorderStroke(1.dp,Accent.copy(.4f))){
                        Column(Modifier.fillMaxHeight().aspectRatio(.715f).padding(14.dp).verticalScroll(rememberScrollState())){
                            Text(card.name,fontFamily=Cinzel,fontSize=19.sp)
                            row?.let{
                                Text(it.type,Modifier.padding(vertical=10.dp),color=Gold,fontSize=13.sp)
                                Text(it.rules,fontSize=14.sp)
                            }
                            Text("Image unavailable",Modifier.padding(top=10.dp),color=Muted,fontSize=12.sp)
                        }
                    }
                }
                else AsyncImage(photo(card.printing,if(attemptImage==0)"normal" else "small"),card.name,onError={attemptImage++},
                    modifier=Modifier.fillMaxHeight().aspectRatio(.715f).clickable{open(card)})
            }

        }
        if(failed)Text("Couldn’t load a random card.")
        Button(enabled=!busy,onClick={attempt++}){Text(if(failed)"Retry" else "Random card")}
    }
}

@Composable
fun Discover(cache:OfflineCards,showSpoilers:Boolean=false,consumed:()->Unit={},inspiration:Boolean,menu:()->Unit,deckName:String?,add:(List<Copy>,Boolean)->Unit,fromCard:Copy?=null,open:(Copy)->Unit){
    var page by rememberSaveable{mutableStateOf(if(inspiration)"Inspiration" else "Search")}
    LaunchedEffect(showSpoilers){if(showSpoilers && !inspiration){page="Spoilers";consumed()}}
    if(page=="Search"){
        Search(cache,{page=it},menu,deckName,add,open)
        return
    }
    var trail by rememberSaveable{mutableStateOf(arrayListOf<InspirationStep>().apply{
        if(fromCard!=null)add(InspirationStep(fromCard.name,fromCard.printing,true))
    })}
    val step=trail.lastOrNull()
    val commander=step?.name
    val played=step?.played==true
    val state=androidx.compose.runtime.saveable.rememberSaveableStateHolder()
    fun visit(card:Copy,asPlayed:Boolean){
        val destination=InspirationStep(card.name,card.printing,asPlayed)
        if(destination!=step)trail=ArrayList(trail+destination)
    }
    fun back(){
        if(fromCard!=null && trail.size==1){consumed();return}
        if(step==null){page="Search";return}
        state.removeState(trail.size)
        trail=ArrayList(trail.dropLast(1))
    }
    BackHandler(!inspiration || step!=null){back()}
    Column(Modifier.pageInsets().padding(horizontal=8.dp)){
        var filters by remember{mutableStateOf(false)}
        var options by rememberSaveable{mutableStateOf(InspirationOptions())}
        var deckFilters by rememberSaveable{mutableStateOf(InspirationOptions())}
        var setNames by remember{mutableStateOf(emptyList<String>())}
        val spoilers=page=="Spoilers"
        if(filters)FeedFilters(options,true,false,setNames,{filters=false}){options=it;filters=false}
        state.SaveableStateProvider(trail.size){
            Inspiration(cache,spoilers,listOfNotNull(commander),emptyList(),{visit(it,false)},open,
                options=if(commander==null)options else InspirationOptions(),played=played,onPlayed={visit(it,true)},
                focus=step?.let{Copy("",it.printing,it.name)},
                deckFilters=deckFilters,applyFilter={decks,value->if(decks)deckFilters=value else options=value},sets={setNames=it},add={items,dest->add(items,dest=="Deck")}){
                @Composable fun filterButton(){
                    IconButton(onClick={filters=true}){
                        Icon(androidx.compose.ui.res.painterResource(R.drawable.web_filter),"Filters",Modifier.size(25.dp),tint=Foreground)
                    }
                }
                if(inspiration && commander==null)PageBar("Inspiration",menu,linked=true){}
                else if(spoilers)MobileBar("Spoilers",::back){filterButton()}
                else MobileBar(if(played)"Played With" else "As Commander",::back,commander,linked=true)
            }
        }
    }
}

private data class InspirationStep(val name:String,val printing:String,val played:Boolean):java.io.Serializable

data class InspirationOptions(val period:String="Week",val count:Int=-1,val combo:String="",val group:String="Top commanders",
    val format:String="",val date:String="",val completion:String="",val theme:String="",val label:String="",val set:String="Any",val criteria:Criteria=Criteria()):java.io.Serializable

private val identities=mapOf(
    "C" to "colorless","W" to "mono-white","U" to "mono-blue","B" to "mono-black","R" to "mono-red","G" to "mono-green",
    "WU" to "azorius","UB" to "dimir","BR" to "rakdos","RG" to "gruul","GW" to "selesnya","WB" to "orzhov",
    "UR" to "izzet","BG" to "golgari","RW" to "boros","GU" to "simic","WUB" to "esper","UBR" to "grixis",
    "BRG" to "jund","RGW" to "naya","GWU" to "bant","WBG" to "abzan","URW" to "jeskai","BGU" to "sultai",
    "RWB" to "mardu","GUR" to "temur","WUBR" to "yore-tiller","UBRG" to "glint-eye","BRGW" to "dune-brood",
    "RGWU" to "ink-treader","GWUB" to "witch-maw","WUBRG" to "five-color")

@Composable
private fun FeedFilters(initial:InspirationOptions,spoilers:Boolean,trending:Boolean,sets:List<String>,close:()->Unit,decks:Boolean=false,apply:(InspirationOptions)->Unit){
    var draft by remember{mutableStateOf(initial)}
    var kind by remember{mutableStateOf("")}
    if(kind.isNotEmpty()){
        var q by remember{mutableStateOf("")}
        val rows by produceState<Map<String,String>?>(null,kind){
            try{value=DiscoveryData.themes(kind)}catch(e:CancellationException){throw e}catch(_:Exception){value=emptyMap()}
        }
        AlertDialog(onDismissRequest={kind=""},title={Text(if(kind=="typal")"Kindred" else "Theme")},text={
            Column{
                SearchPill(q,{q=it},"Filter choices…"){}
                if(rows==null)Loading()
                else if(rows.isNullOrEmpty())Text("Couldn’t load choices. Reopen to retry.")
                androidx.compose.foundation.lazy.LazyColumn(Modifier.heightIn(max=340.dp)){
                    rows.orEmpty().filterKeys{it.contains(q,true)}.forEach{(label,path)->
                        item{TextButton(onClick={draft=draft.copy(theme=path,label=label,group="Top commanders");kind=""}){
                            Text(label,Modifier.fillMaxWidth(),color=Foreground)
                        }}
                    }
                }
            }
        },confirmButton={TextButton(onClick={kind=""}){Text("Cancel")}})
    }
    ToolPage(if(spoilers)"Spoiler filters" else if(decks)"Deck filters" else "Inspiration filters",close,reset={draft=InspirationOptions()},apply={apply(draft)}){
        if(spoilers){
            Frame("Sets"){Choice("Set",listOf("Any")+sets,draft.set){draft=draft.copy(set=it)}}
            CriteriaFields(draft.criteria){draft=draft.copy(criteria=it)}
        }else{
            if(decks){
                Frame("Format"){
                    Choice("Format",listOf("All formats")+deckFormats.values,deckFormats[draft.format]?:"All formats"){label->
                        draft=draft.copy(format=deckFormats.entries.find{it.value==label}?.key.orEmpty())
                    }
                }
                Frame("Date created"){
                    val dates=mapOf("" to "All dates","month" to "This month","year" to "This year")
                    Choice("Date",dates.values.toList(),dates.getValue(draft.date)){label->
                        draft=draft.copy(date=dates.entries.first{it.value==label}.key)
                    }
                }
                Frame("Deck completion"){
                    val choices=mapOf("" to "All decks","complete" to "Complete only","incomplete" to "Incomplete only")
                    Choice("Completion",choices.values.toList(),choices.getValue(draft.completion)){label->
                        draft=draft.copy(completion=choices.entries.first{it.value==label}.key)
                    }
                }
            }else Frame("Period"){
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceEvenly){
                    listOf("Week","Month","Year").forEach{p->FilterChip(draft.period==p,{draft=draft.copy(period=p)},{Text(p)})}
                }
            }
            Frame("Color identity"){
                val labels=listOf("Any colors","Colorless","One color","Two colors","Three colors","Four colors","Five colors")
                Choice("Colors",labels,labels[draft.count+1]){
                    val n=labels.indexOf(it)-1
                    draft=draft.copy(count=n,combo=when(n){0->"C";5->"WUBRG";else->""},group="Top commanders")
                }
                if(draft.count in 1..4){
                    var menu by remember{mutableStateOf(false)}
                    @Composable fun combo(key:String){
                        Row(verticalAlignment=Alignment.CenterVertically){
                            key.forEach{ManaSymbol(it.toString(),Modifier.size(18.dp))}
                            Text(identities[key]?.replaceFirstChar{it.uppercase()}?:"Any combination",Modifier.padding(start=5.dp))
                        }
                    }
                    Box{
                        Row(Modifier.fillMaxWidth().clickable{menu=true}.padding(vertical=10.dp),horizontalArrangement=Arrangement.SpaceBetween){
                            combo(draft.combo);Text("⌄")
                        }
                        AnchoredMenu(menu,{menu=false}){
                            (listOf("")+identities.keys.filter{it!="C" && it.length==draft.count}).forEach{key->
                                DropdownMenuItem(text={combo(key)},onClick={draft=draft.copy(combo=key,group="Top commanders");menu=false})
                            }
                        }
                    }
                }
            }
            if(!decks && !trending){
                if(draft.combo.isNotEmpty() && draft.theme.isEmpty())Frame("Show"){
                    Choice("Ranking",listOf("Top commanders","Staples","Mana staples"),draft.group){draft=draft.copy(group=it)}
                }
                Frame("Deck themes"){
                    if(draft.theme.isNotEmpty())InputChip(true,{draft=draft.copy(theme="",label="")},{Text(draft.label+"  ×")})
                    else for(k in listOf("themes","typal"))TextButton(onClick={kind=k}){
                        Text(if(k=="themes")"Theme" else "Kindred",Modifier.weight(1f),color=Foreground);Text("⌄")
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Inspiration(cache:OfflineCards,spoilers:Boolean,leaders:List<String>,deck:List<Copy>,ideasFor:(Copy)->Unit,open:(Copy)->Unit,options:InspirationOptions=InspirationOptions(),played:Boolean=false,onPlayed:(Copy)->Unit={},deckFilters:InspirationOptions=InspirationOptions(),applyFilter:(Boolean,InspirationOptions)->Unit={_,_->},sets:(List<String>)->Unit={},add:(List<Copy>,String)->Unit,sourceDeck:Shelf?=null,focus:Copy?=null,header:@Composable ()->Unit={}){
    val ideas=leaders.isNotEmpty()
    val tabs=when{
        focus!=null && played->listOf("Recommended","Similar")
        focus!=null->listOf("Recommended","Similar","Decks")
        !ideas && !spoilers && sourceDeck==null->listOf("Commanders","Trending","Decks")
        else->emptyList()
    }
    val pager=rememberPagerState(pageCount={tabs.size.coerceAtLeast(1)})
    var preview by rememberSaveable{mutableStateOf<String?>(null)}
    var mostLiked by rememberSaveable{mutableStateOf(false)}
    var commanders by rememberSaveable{mutableStateOf("")}
    var trending by rememberSaveable{mutableStateOf("")}
    var deckQuery by rememberSaveable{mutableStateOf("")}
    val page=pager.currentPage
    val query=when(page){0->commanders;1->trending;else->deckQuery}
    @Composable fun debounced(input:String):String{
        val value by produceState(input.trim(),input){
            if(input.isNotBlank())delay(230)
            value=input.trim()
        }
        return value
    }
    val deckTerm=debounced(deckQuery)
    val commanderTerm=debounced(commanders)
    val trendingTerm=debounced(trending)
    var filtering by remember{mutableIntStateOf(-1)}
    if(filtering>=0){
        val decks=filtering==2
        FeedFilters(if(decks)deckFilters else options,false,filtering==1,emptyList(),{filtering=-1},decks){
            applyFilter(decks,it)
            filtering=-1
        }
    }
    val publicFeed=remember(mostLiked,deckTerm,deckFilters){PublicDeckFeed{cursor->
        val color=deckFilters.combo.ifBlank{deckFilters.count.takeIf{it>0}?.toString()}
        DiscoveryData.api.publicDecks(cursor,if(mostLiked)"likes" else null,deckTerm.ifBlank{null},
            deckFilters.format.ifBlank{null},color,deckFilters.date.ifBlank{null},deckFilters.completion.ifBlank{null})
    }}
    val publicScroll=androidx.compose.foundation.lazy.grid.rememberLazyGridState()
    LaunchedEffect(deckTerm,mostLiked,deckFilters){publicScroll.requestScrollToItem(0)}
    val deckId=preview
    val tabState=androidx.compose.runtime.saveable.rememberSaveableStateHolder()
    if(deckId!=null){
        BackHandler{preview=null}
        var selected by remember{mutableStateOf<Copy?>(null)}
        Column{
            SharedPreview(cache,{
                if(focus==null)DiscoveryData.api.publicDeck(deckId).payload else DiscoveryData.preview(deckId)
            },{preview=null},{selected=it},publication=publicFeed.decks.find{it.id==deckId && !it.id.startsWith("mx-")},
                likesChanged={count->
                    val index=publicFeed.decks.indexOfFirst{it.id==deckId}
                    if(index>=0)publicFeed.decks[index]=publicFeed.decks[index].copy(likes=count)
                })
        }
        selected?.let{IdeaChoices(cache,it,it.name==focus?.name,{selected=null},open,ideasFor,onPlayed)}
        return
    }
    val scope=rememberCoroutineScope()
    GlassPage(header={
        header()
        if(tabs.isNotEmpty()){
            PrimaryTabRow(pager.currentPage,containerColor=androidx.compose.ui.graphics.Color.Transparent,
                indicator={TabRowDefaults.PrimaryIndicator(Modifier.tabIndicatorOffset(pager.currentPage),width=androidx.compose.ui.unit.Dp.Unspecified,color=Accent)}){
                tabs.forEachIndexed{i,title->
                    Tab(modifier=Modifier.height(37.dp),selected=pager.currentPage==i,onClick={scope.launch{pager.animateScrollToPage(i)}},
                        selectedContentColor=Foreground,unselectedContentColor=Muted){
                        Text(title,Modifier.padding(vertical=6.dp),fontSize=if(tabs.size==3)12.sp else 14.sp,maxLines=1)
                    }
                }
            }
            if(!ideas){
                Spacer(Modifier.height(SearchGap))
                SearchPill(query,{text->
                    when(page){0->commanders=text;1->trending=text;else->deckQuery=text.take(200)}
                },if(page==2)"Deck, commander or username…" else "Card name…"){
                    val filtered=(if(page==2)deckFilters else options)!=InspirationOptions()
                    IconButton(onClick={filtering=page},modifier=Modifier.then(if(filtered)
                        Modifier.background(Accent.copy(.16f),androidx.compose.foundation.shape.CircleShape) else Modifier)){
                        Icon(androidx.compose.ui.res.painterResource(R.drawable.web_filter),"Filters",Modifier.size(25.dp),tint=Foreground)
                    }
                    if(page==2)DeckFeedSort(mostLiked){mostLiked=it}
                }
                Spacer(Modifier.height(6.dp))
            }
        }
    }){inset->
        if(tabs.isNotEmpty())HorizontalPager(pager,Modifier.fillMaxSize(),pageSpacing=16.dp,verticalAlignment=Alignment.Top){page->
            if(page==2 && focus!=null)tabState.SaveableStateProvider("recent"){
                CommanderDecks(cache,focus,inset,open,ideasFor,onPlayed){preview=it}
            }
            else if(page==2)key(publicFeed){
                PublicDeckGrid(publicFeed,publicScroll,inset,searching=deckTerm.isNotEmpty() || deckFilters!=InspirationOptions()){preview=it}
            }
            else InspirationFeed(cache,false,leaders,deck,ideasFor,open,options,played,onPlayed,sets,!ideas && page==1,
                inset,sourceDeck,add,pager.currentPage==page,focus,ideas && page==1,
                if(page==0)commanderTerm else trendingTerm)
        }else InspirationFeed(cache,spoilers,leaders,deck,ideasFor,open,options,played,onPlayed,sets,false,inset,sourceDeck,add,true)
    }
}

@Composable
private fun InspirationFeed(cache:OfflineCards,spoilers:Boolean,leaders:List<String>,deck:List<Copy>,
    ideasFor:(Copy)->Unit,open:(Copy)->Unit,options:InspirationOptions,played:Boolean,onPlayed:(Copy)->Unit,sets:(List<String>)->Unit,trending:Boolean,inset:androidx.compose.ui.unit.Dp,sourceDeck:Shelf?,add:(List<Copy>,String)->Unit,active:Boolean,focus:Copy?=null,similar:Boolean=false,query:String=""){
    val context=androidx.compose.ui.platform.LocalContext.current
    val ideas=leaders.isNotEmpty()
    val period=options.period
    val color=identities[options.combo]
    val scoped=color?.let{"/$it"}.orEmpty()
    val paths=when{
        spoilers->listOf("spoilers")
        played->listOf("cards/"+slug(leaders.first())+".json")
        ideas->commanderPaths(leaders)
        trending && color!=null->listOf("top/"+color.removePrefix("mono-")+"/upgraded"+(if(period=="Year")"" else "/"+period.lowercase())+".json")
        !trending && options.theme.isNotBlank()->listOf("tags/"+options.theme+scoped+".json")
        !trending && color!=null->listOf("commanders/"+color+when(options.group){"Staples"->"/staples";"Mana staples"->"/manastaples";else->""}+".json")
        else->listOf((if(trending)"top/" else "commanders/")+period.lowercase()+".json")
    }
    val searching=query.isNotEmpty()
    val commandersOnly=!trending && (options.group=="Top commanders" || options.theme.isNotEmpty())
    key(paths,query,if(searching)cache.edition to options else null){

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
                if(searching){
                    val matches=cache.dao.inspiration(query.lowercase(),commandersOnly).filter{row->
                        when{
                            options.combo=="C"->row.identity.isNullOrEmpty()
                            options.combo.isNotEmpty()->row.identity.orEmpty().all{it in options.combo}
                            options.count>=0->row.identity.orEmpty().length==options.count
                            else->true
                        }
                    }
                    groups=mapOf("" to matches.map{Copy("",it.id,it.name)})
                    return@LaunchedEffect
                }
                val options=if(more)listOfNotNull(next) else paths
                for(path in options){
                    val result=try{DiscoveryData.load(path,ideas,attempt>0 && !more)}
                    catch(e:retrofit2.HttpException){if(e.code()==404 && path!=options.last())continue else throw e}
                    if(ideas && result.groups.isEmpty() && path!=options.last())continue
                    solo=leaders.size==2 && path==paths.last()
                    if(!more)loaded.clear()
                    loaded.add(path)
                    groups=if(similar){
                        val names=result.similar.distinct().filterNot{it.equals(focus?.name,true)}
                        val resolved=resolveIdeas(cache,names)
                        mapOf("" to names.mapNotNull{name->resolved[name.lowercase()]?.let{Copy("",it.id,it.name)}})
                    }else if(!more)result.groups else mapOf("" to (groups[""].orEmpty()+result.groups[""].orEmpty()).distinctBy{it.name.lowercase()})
                    if(spoilers)context.sawSpoilers(result.groups.values.flatten().map{it.printing}.toSet())
                    next=result.next?.takeUnless{similar || it in loaded}
                    break
                }
            }catch(e:CancellationException){throw e}
            catch(_:Exception){error=true}
            finally{loading=false}
        }
        val local by produceState<Map<String,OracleRow>>(emptyMap(),groups,cache.edition){
            if(searching)return@produceState
            value=withContext(Dispatchers.IO){
                groups.values.flatten().map{it.name.lowercase()}.distinct().chunked(500)
                    .flatMap{cache.dao.facts(it)}.associateBy{it.normalized}
            }
        }
        LaunchedEffect(groups){if(spoilers)sets(groups.keys.toList())}
        val visible=remember(groups,options,deck,local){
            if(searching)return@remember groups.filterValues{it.isNotEmpty()}
            val skip=deck.map{it.name.lowercase()}.toSet()
            val sections=groups.filterKeys{section->when{
                spoilers->options.set=="Any" || section==options.set
                !trending && options.theme.isNotEmpty()->section.contains("commander",true)
                else->true
            }}
            sections.mapValues{(_,cards)->cards.filter{c->
                val row=local[c.name.lowercase()]
                c.name.lowercase() !in skip && when{
                    spoilers->options.criteria.matches(DiscoveryData.spoilerRows[c.printing]?:row)
                    options.combo.isEmpty() && options.count>=0->row?.identity?.length==options.count
                    else->true
                }
            }.map{c->if(spoilers)c else local[c.name.lowercase()]?.let{c.copy(printing=it.id)}?:c}
            }.filterValues{it.isNotEmpty()}
        }
        var chosen by remember{mutableStateOf<Copy?>(null)}
        chosen?.let{c->
            IdeaChoices(cache,c,!ideas && !trending && options.group=="Top commanders" && options.theme.isEmpty(),
                {chosen=null},open,ideasFor,onPlayed)
        }
        var selected by remember{mutableStateOf(emptySet<Copy>())}
        BackHandler(active && selected.isNotEmpty()){selected=emptySet()}
        Box(Modifier.fillMaxSize()){
        val scroll=androidx.compose.foundation.lazy.grid.rememberLazyGridState()
        CardGrid(emptyList(),next!=null && !loading && !error,{more=true;attempt++},visible,
            selection=selected,select=if(spoilers)null else {items->
                selected=if(selected.containsAll(items))selected-items.toSet() else selected+items
            },deckStyle=false,captions=spoilers,state=scroll,
            inset=inset+SearchGap,autoLoad=true,
            open={if(sourceDeck!=null || spoilers)open(it) else chosen=it},top={
            Column{
                if(focus!=null)IdeaHero(focus){chosen=it}
                if(!ideas && !spoilers && !searching)Text(when{
                    !trending && options.theme.isNotEmpty()->options.label
                    !trending && color!=null->color.replaceFirstChar{it.uppercase()}+" · "+options.group
                    trending && period=="Year"->"Past two years"
                    else->"This "+period.lowercase()
                }+" · EDHREC",Modifier.padding(vertical=8.dp),
                    fontFamily=Cinzel,letterSpacing=1.sp,fontSize=13.sp)
                if(loading)Loading(compact=true)
                if(error)TextButton(onClick={attempt++}){Text("Couldn’t load cards · Retry")}
                if(solo)Text("Showing ideas for ${leaders.first()} only.",color=Gold,fontSize=13.sp)
                if(!loading && !error && visible.isEmpty() && next==null)Text(when{
                    searching->if(commandersOnly)"No matching commanders." else "No matching cards."
                    spoilers && groups.isNotEmpty()->"No matching previews."
                    spoilers->"No new previews right now."
                    else->"No new suggestions."
                },Modifier.padding(10.dp))
            }
        })
        if(selected.isEmpty() && !spoilers)BackToTop(scroll)
        if(selected.isNotEmpty()){
            fun save(board:String){add(selected.toList(),board);selected=emptySet()}
            val actions=mutableListOf<Triple<String,Int,()->Unit>>()
            actions.add(Triple("Deselect all",R.drawable.web_close,{selected=emptySet()}))
            addToWantsAction()?.let{want->
                actions.add(Triple("Add to Wants",R.drawable.web_heart,{want(selected.toList());selected=emptySet()}))
            }
            if(sourceDeck==null){
                actions.add(Triple("Add to collection",R.drawable.web_binder,{save("Collection")}))
                actions.add(Triple("Add to deck",R.drawable.web_decks,{save("Deck")}))
            }else{
                if(!commanderFormat(sourceDeck.format) || sourceDeck.houseRules?.get("enableCommanderSideboards")==true)
                    actions.add(Triple("Add to sideboard",R.drawable.web_sideboard,{save("Sideboard")}))
                actions.add(Triple("Add to maybeboard",R.drawable.web_maybe,{save("Maybeboard")}))
                actions.add(Triple("Add to deck",R.drawable.web_decks,{save("")}))
            }
            AddMenu(actions,selected.size,inset)
        }
        }
    }
}
