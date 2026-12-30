package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.ui.res.painterResource
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil.compose.AsyncImage
import kotlinx.coroutines.*

import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.*

data class CardData(val id:String,val name:String,val oracle_text:String?,val type_line:String?,
    val set_name:String?,val collector_number:String?,val card_faces:List<CardData>?,val prices:Map<String,String?>?,
    val cmc:Double?=null,val color_identity:List<String>?=null,val mana_cost:String?=null,
    val legalities:Map<String,String>?=null,val rarity:String?=null,val oracle_id:String?=null,val layout:String?=null,val all_parts:List<CardPart>?=null,val finishes:List<String>?=null)
data class CardPart(val id:String,val name:String,val component:String,val type_line:String?)
data class Results(val data:List<CardData>,val has_more:Boolean)
data class JudgeNames(val data:List<String>)
data class DailyPrice(val day:String,val regular:Int,val foil:Int)
interface CardsApi {
    @GET("api/printing-history/{id}") suspend fun printingHistory(@Path("id") id:String):List<DailyPrice>
    @Streaming @GET("printing-prices.tsv.gz") suspend fun printingPrices():okhttp3.ResponseBody
    @POST("api/trade-prices") suspend fun tradePrices(@Body body:Map<String,@JvmSuppressWildcards List<TradeKey>>):TradeQuotes
    @GET("api/scryfall/catalog/card-names") suspend fun judgeNames():JudgeNames
    @GET("api/scryfall/sets") suspend fun scannerSets():ScannerSetList
    @GET("api/scryfall/cards/search") suspend fun tokenArt(@Query("q") query:String):Results
    @POST("api/scryfall/cards/collection") suspend fun related(@Body body:Map<String,@JvmSuppressWildcards List<Map<String,String>>>):Results
    @GET("android/release.json") suspend fun release():PreviewRelease
    @GET("api/spoilers") suspend fun spoilerIds():SpoilerFeed
    @retrofit2.http.GET("api/news") suspend fun news():NewsFeed
    @GET("api/scryfall/cards/search?unique=prints&order=released") suspend fun prints(@Query("q") query:String,@Query("page") page:Int):Results
    @GET("api/scryfall/cards/named") suspend fun named(@Query("exact") name:String):CardData
    @GET("api/scryfall/cards/{id}") suspend fun get(@Path("id") id:String):CardData
}
internal val api by lazy { Retrofit.Builder().baseUrl("https://mtgdeckhand.com/")
    .addConverterFactory(GsonConverterFactory.create()).build().create(CardsApi::class.java) }

fun photo(id:String,size:String="small"):String? = if(id.length!=36 || id.startsWith("name:")) null
    else "https://cards.scryfall.io/$size/front/${id[0]}/${id[1]}/$id.jpg"

@Composable
fun Search(cache:OfflineCards,navigate:(String)->Unit,menu:()->Unit,deckName:String?,add:(List<Copy>,Boolean)->Unit,open:(Copy)->Unit,deckFormat:String?=null) {
    var filters by rememberSaveable {mutableStateOf(Criteria())}
    var showFilters by remember{mutableStateOf(false)}
    var query by rememberSaveable { mutableStateOf("") }
    var term by rememberSaveable { mutableStateOf("") }
    var page by remember(cache.edition) { mutableIntStateOf(1) }
    var cards by remember(cache.edition) { mutableStateOf(emptyList<Copy>()) }
    var more by remember(cache.edition) { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    var retry by remember { mutableIntStateOf(0) }
    val tagDir=LocalContext.current.cacheDir
    val focus=LocalFocusManager.current
    val keyboard=androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
    fun runSearch() {
        keyboard?.hide()
        focus.clearFocus()
        more=false
        page=1
        cards=emptyList()
        term=query.trim()
        retry++
    }
    LaunchedEffect(query){
        if(query.isBlank() && term.isNotBlank()){term="";cards=emptyList();page=1;more=false}
        else if(query.trim()!=term){
            delay(220)
            more=false
            page=1
            cards=emptyList()
            term=query.trim()
        }
    }
    LaunchedEffect(term,page,retry,cache.edition,filters,deckFormat) {
        more=false
        if(term.isBlank() && !filters.active) {status="";return@LaunchedEffect}
        if(page==1)status="Searching…"
        try {
            val format=filters.searchFormat(deckFormat)
            val rows=if(filters.extra!=SearchExtras())withContext(Dispatchers.IO){
                cache.dao.advanced(term,filters,(page-1)*60,tagDir,deckFormat)
            }else cache.dao.browse(term.lowercase(),filters.type,filters.symbol,filters.mv,filters.rarities,filters.text.lowercase(),format,legalityOrder.indexOf(format)+1,(page-1)*60,filters.hideIllegal)
            cards=(if(page==1) emptyList() else cards)+rows.take(60).map { Copy("",it.id,it.name) }
            more=rows.size>60
            status=when{
                cards.isNotEmpty()->""
                cache.edition==null->"Waiting for the offline catalog…"
                else->"No matching cards"
            }
        } catch(e:CancellationException) { throw e }
        catch(e:Exception) {
            status="Couldn’t read the offline catalog."
        }
    }
    Column(Modifier.pageInsets().padding(horizontal=8.dp)) {
        GlassPage(header={
            PageBar("Search",menu,deckName?.let{"Adding to $it"},linked=true){
                HeaderIconButton(onClick={navigate("Spoilers")}){
                    Icon(androidx.compose.ui.res.painterResource(R.drawable.web_spoilers),"Spoilers")
                }
            }
            if(showFilters) SearchOptions(filters,{showFilters=false}){filters=it;showFilters=false;runSearch()}
            Spacer(Modifier.height(SearchGap))
            SearchPill(query,{query=it},"Card name…",::runSearch,clearFilters=if(filters.active)({
                filters=Criteria()
                runSearch()
            }) else null){
                IconButton(onClick={showFilters=true}){
                    Icon(androidx.compose.ui.res.painterResource(R.drawable.web_filter),"Advanced search",Modifier.size(25.dp),
                        tint=if(filters.active)Accent else Foreground)
                }

            }
            if(cache.error)TextButton(onClick=cache::update){Text("Retry download")}
            if(cache.loading) Loading(compact=true)
            if(status.isNotEmpty()) Text(status,Modifier.padding(10.dp))
            Spacer(Modifier.height(6.dp))
        }){inset->
            if(term.isBlank() && query.isBlank() && !filters.active)Box(Modifier.padding(top=inset)){RandomPick(cache,open)}
            else key(term,filters,retry,cache.edition){
                SearchResults(cards,more && query.trim()==term,{
                    if(more && query.trim()==term){more=false;page++}
                },inset,add,open)
            }
        }
    }
}

@Composable
internal fun SearchResults(cards:List<Copy>,more:Boolean,next:()->Unit,inset:androidx.compose.ui.unit.Dp,
    add:(List<Copy>,Boolean)->Unit,open:(Copy)->Unit){
    var selected by remember{mutableStateOf(emptySet<Copy>())}
    BackHandler(selected.isNotEmpty()){selected=emptySet()}
    fun save(deck:Boolean){
        add(selected.toList(),deck)
        selected=emptySet()
    }
    Box(Modifier.fillMaxSize()){
        val scroll=rememberLazyGridState()
        CardGrid(cards,more,next,autoLoad=true,inset=inset,state=scroll,deckStyle=false,open=open,
            selection=selected,select={items->
                selected=if(selected.containsAll(items))selected-items.toSet() else selected+items
            })
        val want=addToWantsAction()
        if(selected.isEmpty())BackToTop(scroll)
        else AddMenu(listOfNotNull(
            want?.let{addWants->Triple("Add to Wants",R.drawable.web_heart,{addWants(selected.toList());selected=emptySet()})},
            Triple("Deselect all",R.drawable.web_close,{selected=emptySet()}),
            Triple("Add to binder",R.drawable.web_binder,{save(false)}),
            Triple("Add to deck",R.drawable.web_decks,{save(true)})
        ),count=selected.size,header=inset)
    }
}

@Composable
fun CardGrid(cards:List<Copy>,more:Boolean=false,next:()->Unit={},groups:Map<String,List<Copy>> = mapOf("" to cards),autoLoad:Boolean=false,
    selection:Set<Copy> = emptySet(),select:((List<Copy>)->Unit)?=null,deckStyle:Boolean=select!=null,list:Boolean=false,stack:Boolean=false,inset:androidx.compose.ui.unit.Dp=0.dp,top:(@Composable ()->Unit)?=null,bottomSpace:Boolean=false,showPrices:Boolean=true,captions:Boolean=true,wantedQuantities:Boolean=false,state:LazyGridState=rememberLazyGridState(),gutter:androidx.compose.ui.unit.Dp=0.dp,facts:Map<String,OracleRow> = emptyMap(),spareNames:Set<String> = emptySet(),friendNames:Set<String> = emptySet(),highlight:Map<Copy,String> = emptyMap(),highlightMatches:Boolean=true,open:(Copy)->Unit) {
    val gallery=LocalGallery.current
    var collapsed by rememberSaveable { mutableStateOf(setOf<String>()) }
    fun tap(c:Copy){
        if(selection.isNotEmpty() && select!=null)select(listOf(c)) else {
            gallery(groups.filterKeys{it !in collapsed}.values.flatten())
            open(c)
        }
    }
    val columns=when{
        list && !deckStyle->GridCells.Fixed(1)
        list->GridCells.Fixed(maxOf(2,groups["Commander"].orEmpty().size))
        else->GridCells.Adaptive(130.dp)
    }
    // The full-bleed deck banner already pads its content below the title and tabs.
    val start=when{
        top==null->inset+12.dp
        deckStyle->0.dp
        else->inset
    }
    val headers=rememberCategoryHeaders(state,inset)
    LazyVerticalGrid(columns,state=state,modifier=Modifier.frostCategories(headers),contentPadding=PaddingValues(start=gutter,end=gutter,top=start,bottom=if(stack)140.dp else if(select==null && !bottomSpace)12.dp else 82.dp),
        horizontalArrangement=Arrangement.spacedBy(10.dp),verticalArrangement=Arrangement.spacedBy(if(list && deckStyle)1.dp else if(stack)6.dp else 12.dp)) {
        if(top!=null)item(span={GridItemSpan(maxLineSpan)}){top()}
        for((title,entries) in groups) {
        if(title.isNotEmpty()) categoryHeader(headers,title) {
            val heading=if(list && deckStyle && title=="Commander" && entries.any{it.section=="Companion"})
                "Commander & companion" else title
            CategoryTitle(heading,entries.sumOf{it.qty},title in collapsed,select?.let{pick->{pick(entries)}}){
                collapsed=headers.toggle(title,collapsed,hasNext=title!=groups.keys.last())
            }
        }
        if(title in collapsed)continue
        if(stack && title!="Commander" && title!="Companion" && entries.isNotEmpty()){
            val key="stack/$title"
            item(key=key,span={GridItemSpan(maxLineSpan)}){
                DeckStack(state,key,entries,selection,highlight,highlightMatches,select,::tap)
            }
            continue
        }
        val textRow=list && deckStyle && title!="Commander" && title!="Companion"
        itemsIndexed(entries,key={i,_->"card/"+title+"/"+i},span={_,_->GridItemSpan(if(textRow)maxLineSpan else 1)}) { _,c ->
            val selected=c in selection
            val location=highlight[c]
            val marked=highlightMatches && location!=null
            val tile=Modifier.selectionShade(selected && !textRow).combinedClickable(onClick={tap(c)},onLongClick=select?.let{pick->{pick(listOf(c))}})
            if(textRow){
                Row(Modifier.fillMaxWidth().background(if(selected)Accent.copy(.4f) else if(marked)Gold.copy(.24f) else Color.Transparent)
                    .then(tile).heightIn(min=44.dp).padding(horizontal=8.dp,vertical=6.dp),
                    verticalAlignment=Alignment.CenterVertically){
                    Column(Modifier.weight(1f).padding(end=6.dp)){
                        Text(c.name,fontSize=14.sp)
                        if(!location.isNullOrEmpty())Text(location,fontSize=12.sp,lineHeight=16.sp)
                    }
                    Box(Modifier.widthIn(max=140.dp)){OracleText(facts[c.name.lowercase()]?.mana.orEmpty())}
                }
                HorizontalDivider(color=Foreground.copy(.1f))
                return@itemsIndexed
            }
            val wrap=if(list && deckStyle)Modifier.padding(bottom=6.dp) else Modifier
            Surface(modifier=wrap.then(tile),shape=RoundedCornerShape(12.dp),color=if(selected)MaterialTheme.colorScheme.secondaryContainer else Glass,
                border=if(selected || marked)BorderStroke(2.dp,Gold) else BorderStroke(.7.dp,Accent.copy(.34f))) {
                if(list && title!="Commander" && title!="Companion")Row(Modifier.padding(6.dp),verticalAlignment=Alignment.CenterVertically){
                    Box{
                        AsyncImage(photo(c.printing),null,Modifier.size(38.dp,53.dp).foil(c))
                        TradeBadge(c.name in spareNames,c.name in friendNames,true)
                    }
                    Column(Modifier.weight(1f).padding(horizontal=8.dp)){
                        Text("${c.qty} × ${c.name}")
                        WantedIn(c)
                    }
                    if(c.proxy)ProxyIcon()
                }else
                Column {
                    Box {
                        CardArt(c,false,deckStyle,location=location)
                        TradeBadge(c.name in spareNames,c.name in friendNames)
                        if(wantedQuantities && c.qty>1){
                            Column(Modifier.matchParentSize().padding(end=7.dp),horizontalAlignment=Alignment.End){
                                Spacer(Modifier.fillMaxHeight(.12f))
                                Row(Modifier.background(Color.Black.copy(.82f),RoundedCornerShape(12.dp))
                                    .padding(horizontal=7.dp,vertical=3.dp),verticalAlignment=Alignment.CenterVertically,
                                    horizontalArrangement=Arrangement.spacedBy(4.dp)){
                                    Icon(painterResource(R.drawable.web_decks),"Copies wanted",Modifier.size(15.dp),tint=Color.White)
                                    Text(c.qty.toString(),color=Color.White,fontSize=13.sp,lineHeight=16.sp,fontWeight=FontWeight.Bold)
                                }
                            }
                        }
                    }
                    if(!deckStyle && captions){
                        CardCaption(c,showPrices)
                    }
                }
            }
        }
        }
        if(more) item(span={GridItemSpan(maxLineSpan)}) {
            if(autoLoad) LaunchedEffect(groups){next()}
            else Button(colors=goldButtonColors(),onClick=next){Text("Load more")}
        }
    }
}

internal fun Copy.canChangePrinting(editable:Boolean)=shelf=="wants" || (editable && qty>0 &&
    (!inUse || (shelf.startsWith("binder:") && record?.startsWith("collection-item:")==true)))

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Details(cache:OfflineCards,c:Copy,gallery:List<Copy>,slide:(Copy)->Unit,deck:Boolean,leaders:Boolean,virtual:Boolean,hasCompanion:Boolean,sideboard:Boolean,editable:Boolean,localCount:Int,binders:List<Shelf>,account:AccountModel?,locate:(String)->Unit,change:(Copy)->Unit,close:()->Unit,add:()->Unit,adjust:(Int)->Unit,tradeFriends:List<GroupMember> = emptyList(),
    startTrade:(TradeInvite)->Unit={},allowFriendAdd:Boolean=false,removeWant:((Copy)->Unit)?=null,onAddPrinting:((CardData?)->Unit)?=null,inspire:((Copy)->Unit)?=null,tradeOptions:(@Composable (CardData?)->Unit)?=null) {
    val destinations=binders.filterNot{it.id==(c.location?:c.shelf)}
    // Prefetch neighboring catalog rows only. Fetch full printing details for the settled card.
    val nearby=remember{mutableStateMapOf<String,OracleRow>()}
    val details=remember{mutableStateMapOf<String,CardData>()}
    val catalogTags=remember{mutableStateMapOf<String,List<String>>()}
    val cacheDir=LocalContext.current.cacheDir
    val oracle=nearby[c.printing]
    val info=details[c.printing]?:oracle?.let{row->
        val same=row.id==c.printing
        CardData(c.printing,c.name,row.rules,row.type,if(same)row.edition else null,
            if(same)row.number else null,null,null)
    }
    var failed by remember(c.printing){mutableStateOf(false)}
    LaunchedEffect(c.printing){
        if(!details.containsKey(c.printing)){
            try{if(photo(c.printing)!=null)details[c.printing]=api.get(c.printing) else failed=true}
            catch(e:CancellationException){throw e}
            catch(_:Exception){failed=true}
        }
    }
    LaunchedEffect(c.printing){
        val index=gallery.indexOfFirst{it===c}
        for(item in listOfNotNull(c,gallery.getOrNull(index+1),gallery.getOrNull(index-1))){
            if(!nearby.containsKey(item.printing))cache.dao.lookup(item.printing,item.name.lowercase())?.let{nearby[item.printing]=it}
        }
    }
    val id=info?.oracle_id?:oracle?.oracleId
    LaunchedEffect(id){
        if(id!=null && !catalogTags.containsKey(id)){
            try{catalogTags[id]=withContext(Dispatchers.IO){loadTags(cacheDir,setOf(id))[id].orEmpty()}}
            catch(e:CancellationException){throw e}
            catch(_:Exception){catalogTags[id]=emptyList()}
        }
    }
    val labels=id?.let{catalogTags[it]}
    val salt=key(c.name){
        produceState<Double?>(null){
            try{
                delay(180)
                value=DiscoveryData.salt(c.name)
            }catch(e:CancellationException){throw e}catch(_:Exception){ /* Unranked or offline. */ }
        }.value
    }
    val doubleSided=hasCardBack(info?.layout?:oracle?.layout)
    var back by remember(c.printing,doubleSided){mutableStateOf(false)}
    CardCarousel(gallery,c,info,back,slide,close,flip=if(doubleSided)({back=!back})else null){
                var menu by remember{mutableStateOf("")}
                val history=c.shelf=="trade-history"
                val friendWants=c.shelf=="friend-wants"
                val quantity=editable && !friendWants && c.shelf.isNotEmpty()
                val context=LocalContext.current
                val tags=account?.snapshot?.tags?.get(c.name).orEmpty()
                val give=c.qty>0 && c.record?.startsWith("collection-item:")==true && !c.inUse && c.shelf!="playing"
                val receive=(c.shelf.isEmpty() || c.shelf=="wants") && photo(c.printing)!=null
                var incomingFoil by remember(c.printing){mutableStateOf(c.foil)}
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                    if(history)Spacer(Modifier.size(38.dp)) else Box{
                        IconButton(onClick={menu="actions"},modifier=Modifier.size(38.dp)){Icon(Icons.Default.MoreVert,"Card options")}
                        AnchoredMenu(menu=="actions",{menu=""},alignEnd=false){
                            @Composable fun option(title:String,icon:Int,action:()->Unit){
                                DropdownMenuItem(text={Text(title)},leadingIcon={Icon(painterResource(icon),null,Modifier.size(20.dp),tint=Accent)},
                                    onClick={menu="";action()})
                            }
                            if(quantity)option("Add to…",R.drawable.web_plus,add)
                            if(inspire!=null)option("Inspiration",R.drawable.web_spark){inspire(c)}
                            if(editable && c.qty>0 && !deck && !c.inUse && destinations.isNotEmpty() && c.shelf.isNotEmpty())
                                option("Move to…",R.drawable.web_binder){menu="move"}
                            if(quantity && c.qty>0 && deck && !c.inUse){
                                for(section in listOf("","Commander","Companion","Sideboard","Maybeboard").filterNot{
                                    it==c.section || (!sideboard && it=="Sideboard") || (hasCompanion && it=="Companion") || (!leaders && it=="Commander")}){
                                    val label=when(section){
                                        "Commander","Companion"->"Set as $section"
                                        else->"Move to ${section.ifBlank{"Mainboard"}}"
                                    }
                                    option(label,when(section){
                                        "Maybeboard"->R.drawable.web_maybe
                                        "Sideboard"->R.drawable.web_sideboard
                                        else->R.drawable.web_decks
                                    }){change(c.copy(section=section))}
                                }
                            }
                            if(account!=null && !friendWants){
                                if(give || receive)option(if(give)"Trade · give" else "Trade · receive",R.drawable.web_trade){
                                    if(receive)menu="receive"
                                    else{account.trade("add",mapOf("side" to "b","target" to requireNotNull(c.record)))}
                                }
                                val manual=account.snapshot.cards?.any{it.shelf=="wants" && it.name==c.name && it.record!=null}==true
                                if(manual && removeWant==null && c.shelf!="wants")option("Remove manual want",R.drawable.web_heart){account.want(c,true)}
                            }
                            if(removeWant!=null)option("Remove from list",R.drawable.web_heart){removeWant(c)}
                            if(photo(c.printing)!=null)option("Share card",R.drawable.web_share){
                                val text=c.name+" "+photo(c.printing,"normal")
                                context.startActivity(android.content.Intent.createChooser(android.content.Intent(android.content.Intent.ACTION_SEND)
                                    .setType("text/plain").putExtra(android.content.Intent.EXTRA_TEXT,text),"Share card"))
                            }
                        }
                    }
                    Column(Modifier.weight(1f).padding(vertical=7.dp),horizontalAlignment=Alignment.CenterHorizontally){
                        Text(c.name,fontWeight=FontWeight.Bold,
                            textAlign=androidx.compose.ui.text.style.TextAlign.Center,fontSize=16.sp,lineHeight=19.sp)
                        val printing=listOfNotNull(info?.set_name,info?.collector_number?.let{"#$it"}).joinToString(" · ").ifBlank{c.edition.orEmpty()}
                        if(printing.isNotBlank() || history || c.foil)Text(listOfNotNull(printing.ifBlank{null},
                            if(c.foil)"Foil" else if(history)"Nonfoil" else null).joinToString(" · "),color=Muted,fontSize=12.sp,lineHeight=15.sp,
                            textAlign=androidx.compose.ui.text.style.TextAlign.Center)
                    }
                    if(quantity){
                        IconButton(enabled=c.qty>0 && !c.inUse,onClick={adjust(-1)},modifier=Modifier.size(38.dp)){Text("−",fontSize=22.sp)}
                        Text(c.qty.toString(),fontWeight=FontWeight.Bold)
                        IconButton(enabled=c.section!="Commander" && c.section!="Companion",onClick={adjust(1)},modifier=Modifier.size(38.dp)){Text("+",fontSize=22.sp)}
                    }else if((friendWants && !allowFriendAdd) || history)Spacer(Modifier.size(38.dp))
                    else IconButton(onClick={if(onAddPrinting!=null)onAddPrinting(info) else add()},modifier=Modifier.size(38.dp)){Icon(Icons.Default.Add,"Add to…",tint=Gold)}
                }
                HorizontalDivider(color=Accent.copy(.32f))
                @Composable fun tagButton(){
                    TextButton(onClick={menu="tags"},contentPadding=PaddingValues(horizontal=6.dp),modifier=Modifier.defaultMinSize(minWidth=44.dp)){
                        Icon(painterResource(R.drawable.web_tag),"Tags",Modifier.size(18.dp),tint=Foreground)
                        if(labels==null && id!=null)CircularProgressIndicator(Modifier.padding(start=5.dp).size(12.dp),strokeWidth=1.dp)
                        else Text("  "+(tags+labels.orEmpty()).distinct().size,color=Foreground)
                    }
                }
                if(!history)Row(Modifier.fillMaxWidth().heightIn(min=48.dp),verticalAlignment=Alignment.CenterVertically){
                    Box(Modifier.weight(1f)){
                        if(account!=null)Locations(c,account,locate)
                        else Text("In collection  $localCount",fontSize=13.sp)
                    }
                    if(quantity && c.qty>0 && !c.inUse && deck){
                        val checked=virtual || c.proxy
                        Row(Modifier.heightIn(min=48.dp).toggleable(value=checked,role=Role.Checkbox,
                            onValueChange={
                                if(virtual)android.widget.Toast.makeText(context,"This is a virtual deck. All cards must be proxies.",android.widget.Toast.LENGTH_SHORT).show()
                                else change(c.copy(proxy=it))
                            }).padding(horizontal=6.dp),
                            verticalAlignment=Alignment.CenterVertically){
                            Icon(painterResource(if(checked)R.drawable.proxy_filled else R.drawable.web_proxy),
                                null,Modifier.size(21.dp),tint=if(virtual)Muted else if(checked)Gold else Foreground)
                            Text("  Proxy",fontSize=13.sp,color=if(virtual)Muted else Foreground)
                        }
                    }
                    if(c.canChangePrinting(editable)){
                        IconButton(onClick={menu="prints"}){
                            Icon(painterResource(R.drawable.swap_horizontal),"Change printing",Modifier.size(23.dp),tint=Gold)
                        }
                    }
                }
                WantedIn(c)
                if(account!=null && c.shelf=="wants" && tradeFriends.isNotEmpty()){
                    key(c.name){WantedTradeOptions(account,c.name,tradeFriends,startTrade)}
                }
                if(!history)HorizontalDivider(color=Foreground.copy(.12f))
                val price=info?.prices?.get(if(c.foil)"eur_foil" else "eur")?.toDoubleOrNull()?:c.eur?:
                    oracle?.takeIf{it.id==c.printing}?.let{if(c.foil)it.foilEur else it.eur}
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                    if(menu=="trend")PrintingTrend(info?.id?:c.printing,c.foil){menu=""}
                    Row(Modifier.clickable{menu="trend"}.padding(vertical=10.dp),verticalAlignment=Alignment.CenterVertically){
                    Text("TREND",color=Muted,fontSize=10.sp,fontWeight=FontWeight.Bold,letterSpacing=1.sp)
                    Text(price?.let{"€%.2f".format(it)}?:"—",Modifier.padding(start=7.dp),fontSize=14.sp,
                        textDecoration=androidx.compose.ui.text.style.TextDecoration.Underline,fontWeight=FontWeight.SemiBold)
                    }
                    Text("SALT",Modifier.padding(start=16.dp),color=Muted,fontSize=10.sp,fontWeight=FontWeight.Bold,letterSpacing=1.sp)
                    Text(salt?.let{"  %.2f".format(it)}?:"  —",fontSize=14.sp,fontWeight=FontWeight.SemiBold)
                    Spacer(Modifier.weight(1f))
                    tagButton()
                }
                tradeOptions?.invoke(info)
                if(c.inUse && !c.canChangePrinting(editable))
                    Text("In use · edit this copy from its deck",fontSize=12.sp,color=Mint)
                if(account!=null && menu=="receive")SheetDialog(onDismissRequest={menu=""},title={Text("Receive ${c.name}?")},
                    text={FilterChip(incomingFoil,{incomingFoil=!incomingFoil},{Text("Foil")})},
                    confirmButton={Button(colors=goldButtonColors(),onClick={
                        account.trade("add",mapOf("side" to "a","value" to c.printing,"foil" to incomingFoil))
                        menu=""
                    }){Text("Add to trade")}})
                if(menu=="prints") Printings(c,{menu=""},chooseFinish={printing,foil->
                    menu=""
                    if(c.printing!=printing.id || c.foil!=foil)change(
                        c.copy(printing=printing.id,foil=foil).also {
                            it.eur=printing.finishPrice(foil)?.toDoubleOrNull()
                        })
                })
                if(menu=="move") SheetDialog(onDismissRequest={menu=""},title={Text("Move Cards To")},
                    text={ LazyColumn { item{Text("1 × ${c.name}",color=Muted)}; items(destinations) { b->
                        TextButton(onClick={change(c.copy(shelf=b.id))}){Text(b.name)}
                    } } })
                var tag by remember {mutableStateOf("")}
                if(menu=="tags")SheetDialog(onDismissRequest={menu=""},title={Text("Card tags")},text={
                    Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(10.dp)){
                        Text(c.name,fontWeight=FontWeight.Bold)
                        if(account!=null)Frame("My tags"){
                            OutlinedTextField(tag,{tag=it.take(60)},Modifier.fillMaxWidth(),singleLine=true,
                                label={Text("Custom tag")},trailingIcon={
                                    IconButton(enabled=tag.isNotBlank() && tags.none{it.equals(tag.trim(),true)},
                                        onClick={account.tag(c,tag.trim(),false);tag=""}){
                                        Icon(Icons.Default.Add,"Add tag")
                                    }
                                })
                            FlowRow(horizontalArrangement=Arrangement.spacedBy(6.dp)){
                                tags.sorted().forEach{t->InputChip(true,{tag=t;menu="remove"},{Text(t)},
                                    trailingIcon={Icon(Icons.Default.Close,"Remove $t",Modifier.size(15.dp))})}
                            }
                        }else if(!history)Text("Sign in to add custom tags.",color=Muted)
                        Frame("Scryfall"){
                            if(labels==null && id!=null)Loading()
                            else if(labels.isNullOrEmpty())Text("No tags available",color=Muted)
                            else FlowRow(horizontalArrangement=Arrangement.spacedBy(5.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
                                labels.orEmpty().distinct().sorted().forEach{label->
                                    Surface(shape=RoundedCornerShape(8.dp),color=Foreground.copy(.08f)){
                                        Text(label,Modifier.padding(horizontal=8.dp,vertical=5.dp),fontSize=12.sp)
                                    }
                                }
                            }
                        }
                    }
                    })
                    if(account!=null && menu=="remove") SheetDialog(onDismissRequest={menu="";tag=""},
                        title={Text("Remove $tag from ${c.name} across all decks?")},
                        confirmButton={TextButton(onClick={account.tag(c,tag,true);tag="";menu="tags"}){Text("Remove")}})
                if(failed) Text(if(info==null) "Printing details unavailable" else "Offline card text",color=Muted)
                info?.let { card ->
                    HorizontalDivider(Modifier.padding(vertical=10.dp))
                    Text("ORACLE TEXT",color=Muted,fontSize=11.sp,letterSpacing=1.5.sp)
                    (card.card_faces ?: listOf(card)).forEach {
                        Text(it.type_line.orEmpty(),Modifier.padding(vertical=8.dp),fontWeight=FontWeight.Bold)
                        OracleText(it.oracle_text.orEmpty(),compact=true)
                    }
                    CardReference(card,oracle)
                }
    }
}

// A null result means the user may choose either finish.
internal fun requiredFoil(finishes:List<String>?):Boolean?{
    if(finishes.isNullOrEmpty())return null
    val hasFoil="foil" in finishes || "etched" in finishes
    return when{
        !hasFoil->false
        "nonfoil" !in finishes->true
        else->null
    }
}

private fun CardData.finishPrice(foil:Boolean)=if(foil)prices?.get("eur_foil")?:prices?.get("eur_etched") else prices?.get("eur")

@Composable
private fun RowScope.PrintingFinish(label:String,price:String?,current:Boolean,choose:()->Unit){
    Surface(selected=current,onClick=choose,modifier=Modifier.weight(1f).heightIn(min=48.dp),
        shape=RoundedCornerShape(10.dp),color=if(current)Gold.copy(.12f) else Color.Transparent,
        border=BorderStroke(1.dp,if(current)Gold else Foreground.copy(.22f))){
        Column(Modifier.padding(horizontal=4.dp,vertical=5.dp),horizontalAlignment=Alignment.CenterHorizontally,
            verticalArrangement=Arrangement.Center){
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(4.dp)){
                if(current)Icon(Icons.Default.Check,null,Modifier.size(15.dp),tint=Gold)
                Text(label,color=if(current)AccentText else Foreground,fontWeight=FontWeight.SemiBold,fontSize=13.sp,lineHeight=17.sp)
            }
            if(price!=null)Text("€$price",color=Mint,fontSize=12.sp,lineHeight=16.sp)
        }
    }
}

@Composable
internal fun PrintingRow(card:CardData,copy:Copy,allowFoil:Boolean,choose:(Boolean)->Unit){
    val required=requiredFoil(card.finishes)
    val current=card.id==copy.printing
    val hasFinishes=allowFoil && !copy.proxy
    Surface(onClick={choose(required==true && !copy.proxy)},shape=RoundedCornerShape(14.dp),
        color=Glass,border=BorderStroke(1.dp,if(current)Gold else Foreground.copy(.12f))){
        Row(Modifier.fillMaxWidth().padding(10.dp),verticalAlignment=Alignment.CenterVertically){
            PrintingArt(card.id,card.name,Modifier.width(78.dp))
            Column(Modifier.weight(1f).padding(start=12.dp)){
                Text(card.set_name.orEmpty(),fontWeight=FontWeight.SemiBold,fontSize=15.sp,lineHeight=19.sp)
                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    card.collector_number?.let{Text("#$it",fontSize=13.sp,color=Muted)}
                    if(current)Text("Current printing",color=AccentText,fontSize=12.sp)
                }
                if(hasFinishes){
                    Spacer(Modifier.height(6.dp))
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        if(required!=true)PrintingFinish(if(required==false)"Nonfoil only" else "Nonfoil",
                            card.finishPrice(false),current && !copy.foil){choose(false)}
                        if(required!=false)PrintingFinish(if(required==true)"Foil only" else "Foil",
                            card.finishPrice(true),current && copy.foil){choose(true)}
                    }
                }else card.finishPrice(required==true)?.let{Text("€$it",color=Mint,fontSize=13.sp)}
            }
        }
    }
}

@Composable
fun Printings(copy:Copy,close:()->Unit,chooseFinish:((CardData,Boolean)->Unit)?=null,
              load:suspend (String,Int)->Results=api::prints,pick:(String)->Unit={}) {
    var page by remember(copy.name){mutableIntStateOf(1)}
    var retry by remember{mutableIntStateOf(0)}
    var result by remember(copy.name,page,retry){mutableStateOf<Results?>(null)}
    var failed by remember(copy.name,page,retry){mutableStateOf(false)}
    LaunchedEffect(copy.name,page,retry) {
        try {
            val front=copy.name.substringBefore(" // ").replace("\"","\\\"")
            result=load("!\"$front\" game:paper",page)
        }catch(e:CancellationException){throw e}
        catch(_:Exception){failed=true}
    }
    ToolPage("Change printing",close,subtitle=copy.name,scrollable=false,topGap=56.dp){
        val list=remember(result,copy.name){result?.data?.filter{it.name==copy.name}}
        if(list.isNullOrEmpty()){
            Box(Modifier.fillMaxWidth().weight(1f,fill=false),contentAlignment=Alignment.Center){
                when{
                    failed->TextButton(onClick={retry++}){Text("Couldn’t load printings. Retry")}
                    list==null->Loading()
                    else->Text("No matching paper printings.")
                }
            }
        }else key(page){
            LazyVerticalGrid(GridCells.Adaptive(320.dp),modifier=Modifier.fillMaxWidth().weight(1f,fill=false),
                contentPadding=PaddingValues(vertical=8.dp),horizontalArrangement=Arrangement.spacedBy(8.dp),
                verticalArrangement=Arrangement.spacedBy(8.dp)){
                items(list,key={it.id}){card->
                    PrintingRow(card,copy,chooseFinish!=null){foil->
                        if(chooseFinish!=null)chooseFinish(card,foil) else pick(card.id)
                    }
                }
            }
        }
        if(page>1 || result?.has_more==true){
            HorizontalDivider(color=Foreground.copy(.13f))
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                if(page>1)TextButton(onClick={page--}){Text("Previous")}
                Spacer(Modifier.weight(1f))
                if(result?.has_more==true)TextButton(onClick={page++}){Text("Next")}
            }
        }
    }
}

@Composable
private fun WantedIn(c:Copy){
    if(c.shelf=="wants" && c.section.isNotBlank())
        Text("Wanted in "+c.section,color=Muted,fontSize=12.sp,lineHeight=16.sp)
}

@Composable
internal fun CardCaption(c:Copy,showPrices:Boolean){
    Column(Modifier.padding(horizontal=8.dp,vertical=6.dp)){
        Text((if(c.shelf.isNotEmpty())"${c.qty} × " else "")+c.name,fontSize=14.sp,
            lineHeight=17.sp,fontWeight=FontWeight.SemiBold,maxLines=2,
            overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        WantedIn(c)
        val price=c.eur.takeIf{showPrices}
        if(price!=null || !c.edition.isNullOrBlank())Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
            Text(c.edition.orEmpty().uppercase(),Modifier.weight(1f),fontSize=12.sp,lineHeight=16.sp,
                maxLines=1,overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis,color=Muted)
            if(price!=null)Text("€%.2f".format(price),color=Muted,fontSize=12.sp,lineHeight=16.sp)
        }
    }
}

internal fun Modifier.selectionShade(selected:Boolean):Modifier {
    if(!selected)return this
    return drawWithContent {
        drawContent()
        val inset=2.dp.toPx()
        drawRoundRect(Color.Black.copy(.24f),topLeft=androidx.compose.ui.geometry.Offset(inset,inset),
            size=androidx.compose.ui.geometry.Size((size.width-2*inset).coerceAtLeast(0f),(size.height-2*inset).coerceAtLeast(0f)),
            cornerRadius=androidx.compose.ui.geometry.CornerRadius(10.dp.toPx()))
        val r=minOf(12.dp.toPx(),size.minDimension*.38f)
        val center=androidx.compose.ui.geometry.Offset(size.width-r-6.dp.toPx(),r+5.dp.toPx())
        drawCircle(Color.White,r,center)
        val mid=center+androidx.compose.ui.geometry.Offset(-r*.14f,r*.34f)
        drawLine(Color.Black,center+androidx.compose.ui.geometry.Offset(-r*.55f,-r*.04f),mid,r*.19f)
        drawLine(Color.Black,mid,center+androidx.compose.ui.geometry.Offset(r*.53f,-r*.39f),r*.19f)
    }
}

@Composable
private fun PrintingTrend(id:String,foil:Boolean,close:()->Unit){
    var points by remember(id,foil){mutableStateOf<List<Pair<Long,Double>>?>(null)}
    var failed by remember(id,foil){mutableStateOf(false)}
    LaunchedEffect(id,foil){
        try{
            points=api.printingHistory(id).mapNotNull{row->
                val cents=if(foil)row.foil else row.regular
                if(cents>0) java.time.LocalDate.parse(row.day).toEpochDay() to cents/100.0 else null
            }
        }catch(e:kotlinx.coroutines.CancellationException){throw e}
        catch(_:Exception){failed=true}
    }
    SheetDialog(onDismissRequest=close,title={Column{
        Text("Price trend")
        Text("30 days",style=MaterialTheme.typography.bodyMedium,color=Muted)
    }},text={
        Column{
            val series=points
            when{
                failed->Text("Couldn’t load price history.")
                series==null->Loading()
                series.isEmpty()->Text("No recorded prices for this printing and finish yet.")
                else->{
                    ValueChart(series,true)
                    if(series.size<30)Text("Recorded prices only · "+series.size+" days",color=Muted)
                }
            }
        }
    })
}
