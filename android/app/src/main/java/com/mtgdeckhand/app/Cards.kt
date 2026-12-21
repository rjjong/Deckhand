package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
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
import androidx.compose.ui.window.Dialog
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.*

data class CardData(val id:String,val name:String,val oracle_text:String?,val type_line:String?,
    val set_name:String?,val collector_number:String?,val card_faces:List<CardData>?,val prices:Map<String,String?>?,
    val cmc:Double?=null,val color_identity:List<String>?=null,val mana_cost:String?=null,
    val legalities:Map<String,String>?=null,val rarity:String?=null,val oracle_id:String?=null,val layout:String?=null)
data class Results(val data:List<CardData>,val has_more:Boolean)
interface CardsApi {
    @GET("android/release.json") suspend fun release():PreviewRelease
    @GET("api/spoilers") suspend fun spoilerIds():SpoilerFeed
    @retrofit2.http.GET("api/news") suspend fun news():NewsFeed
    @GET("api/scryfall/cards/search") suspend fun find(@Query("q") query:String,@Query("page") page:Int):Results
    @GET("api/scryfall/cards/search?unique=prints&order=released") suspend fun prints(@Query("q") query:String,@Query("page") page:Int):Results
    @GET("api/scryfall/cards/{id}") suspend fun get(@Path("id") id:String):CardData
}
internal val api by lazy { Retrofit.Builder().baseUrl("https://mtgdeckhand.com/")
    .addConverterFactory(GsonConverterFactory.create()).build().create(CardsApi::class.java) }

fun photo(id:String,size:String="small"):String? = if(id.length!=36 || id.startsWith("name:")) null
    else "https://cards.scryfall.io/$size/front/${id[0]}/${id[1]}/$id.jpg"

@Composable
fun Search(cache:OfflineCards,navigate:(String)->Unit,open:(Copy)->Unit) {
    var filters by rememberSaveable {mutableStateOf(Criteria())}
    var showFilters by remember{mutableStateOf(false)}
    var local by rememberSaveable { mutableStateOf(true) }
    var query by rememberSaveable { mutableStateOf("") }
    var term by rememberSaveable { mutableStateOf("") }
    var page by remember { mutableIntStateOf(1) }
    var cards by remember { mutableStateOf(emptyList<Copy>()) }
    var more by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    var retry by remember { mutableIntStateOf(0) }
    val focus=LocalFocusManager.current
    val keyboard=androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
    fun runSearch() {
        keyboard?.hide()
        focus.clearFocus()
        page=1
        cards=emptyList()
        term=query.trim()
        retry++
    }
    val useLocal=local && cache.edition!=null
    LaunchedEffect(term,page,retry,useLocal) {
        more=false
        if(term.isBlank() && !filters.active) {status="";return@LaunchedEffect}
        status="Searching…"
        try {
            if(useLocal) {
                val rows=cache.dao.browse(term.lowercase(),filters.type,filters.symbol,filters.mv,filters.rarity.lowercase(),filters.text.lowercase(),filters.legal,legalityOrder.indexOf(filters.legal)+1,(page-1)*60)
                cards=(if(page==1) emptyList() else cards)+rows.take(60).map { Copy("",it.id,it.name) }
                more=rows.size>60
                status=if(cards.isEmpty()) "No matches. Try Scryfall for other printings or queries." else ""
                return@LaunchedEffect
            }
            val result=api.find(filters.query(term),page)
            cache.rememberResults(result.data)
            cards=((if(page==1) emptyList() else cards)+result.data.map{ Copy("",it.id,it.name) }).distinctBy{it.printing}
            more=result.has_more
            status=if(cards.isEmpty()) "No cards found" else ""
        } catch(e:CancellationException) { throw e }
        catch(e:Exception) {
            status=if((e as? retrofit2.HttpException)?.code()==404) "No cards found" else "Search failed. Check your query or connection."
        }
    }
    Column(Modifier.safeDrawingPadding().padding(horizontal=14.dp)) {
        Header("Search", if(useLocal) "ON DEVICE" else "SCRYFALL") {
            TextButton(onClick={navigate("Inspiration")}){Text("Inspiration")}
            TextButton(onClick={navigate("Spoilers")}){Text("Spoilers")}
            if(cache.error) TextButton(onClick=cache::update){Text("Retry download")}
        }
        if(showFilters) SearchOptions(filters,{showFilters=false}){filters=it;showFilters=false;runSearch()}
        if(cache.loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            FilterChip(selected=useLocal,enabled=cache.edition!=null,onClick={local=true;runSearch()},
                label={Text(cache.edition?.let{"Offline · ${it.count}"} ?: "Offline catalog")})
            FilterChip(selected=!useLocal,onClick={local=false;runSearch()},label={Text("Scryfall")})
            TextButton(onClick={showFilters=true}){Text(if(filters.active)"Filters •" else "Filters")}
        }
        OutlinedTextField(query,{query=it},placeholder={Text(if(useLocal) "Card name…" else "Card name or Scryfall query")},singleLine=true,
            modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(24.dp),
            keyboardOptions=KeyboardOptions(imeAction=ImeAction.Search),keyboardActions=KeyboardActions(onSearch={runSearch()}),
            trailingIcon={TextButton(enabled=query.isNotBlank() || filters.active,onClick=::runSearch){Text("Find")}})
        if(status.isNotEmpty()) Text(status,Modifier.padding(10.dp))
        if(term.isBlank() && query.isBlank() && !filters.active) RandomPick(cache,open)
        else key(term,filters) { CardGrid(cards,more,{page++},open=open) }
    }
}

@Composable
fun CardGrid(cards:List<Copy>,more:Boolean=false,next:()->Unit={},groups:Map<String,List<Copy>> = mapOf("" to cards),autoLoad:Boolean=false,ideasFor:((String)->Unit)?=null,
    selection:Set<Copy> = emptySet(),select:((List<Copy>)->Unit)?=null,list:Boolean=false,open:(Copy)->Unit) {
    var collapsed by remember { mutableStateOf(setOf<String>()) }
    LazyVerticalGrid(if(list) GridCells.Fixed(1) else GridCells.Adaptive(130.dp),contentPadding=PaddingValues(vertical=12.dp),
        horizontalArrangement=Arrangement.spacedBy(10.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
        for((title,entries) in groups) {
        if(title.isNotEmpty()) item(span={GridItemSpan(maxLineSpan)}) {
            Text("$title · ${entries.sumOf{it.qty}}  "+if(title in collapsed)"▸" else "▾",
                Modifier.fillMaxWidth().combinedClickable(onClick={
                    collapsed=if(title in collapsed)collapsed-title else collapsed+title
                },onLongClick=select?.let{pick->{pick(entries)}}).padding(vertical=8.dp),
                color=Gold,fontWeight=FontWeight.Bold)
        }
        if(title !in collapsed)items(entries) { c ->
            val selected=c in selection
            val tile=Modifier.combinedClickable(onClick={
                if(selection.isNotEmpty() && select!=null)select(listOf(c)) else open(c)
            },onLongClick=select?.let{pick->{pick(listOf(c))}})
            Surface(modifier=tile,shape=RoundedCornerShape(12.dp),color=if(selected)Color(0xFF514125) else Glass,
                border=if(selected)BorderStroke(2.dp,Gold) else null) {
                if(list)Row(Modifier.padding(6.dp),verticalAlignment=Alignment.CenterVertically){
                    AsyncImage(photo(c.printing),null,Modifier.size(38.dp,53.dp))
                    Text("${c.qty} × ${c.name}",Modifier.weight(1f).padding(horizontal=8.dp))
                    if(c.proxy)Text("Proxy",color=Gold)
                    if(c.foil)Text("Foil",color=Mint)
                }else
                Column {
                    var unavailable by remember(c.printing) {mutableStateOf(false)}
                    if(!unavailable && photo(c.printing)!=null) AsyncImage(photo(c.printing),c.name,
                        Modifier.fillMaxWidth().aspectRatio(.715f),onError={unavailable=true})
                    else Text("Artwork unavailable",Modifier.padding(6.dp),color=Gold,fontSize=11.sp)
                    Text((if(c.shelf!="") "${c.qty} × " else "")+c.name,Modifier.padding(6.dp),fontSize=14.sp,maxLines=2)
                    val tags=listOfNotNull(c.section.takeIf{it.isNotBlank()},"Proxy".takeIf{c.proxy},"Foil".takeIf{c.foil})
                    c.eur?.let{ Text("€%.2f each".format(it),Modifier.padding(horizontal=6.dp),color=Gold,fontSize=12.sp) }
                    if(ideasFor!=null)TextButton(onClick={ideasFor(c.name)},modifier=Modifier.fillMaxWidth()){Text("Deck ideas")}
                    if(tags.isNotEmpty()) Text(tags.joinToString(" · "),Modifier.padding(6.dp),fontSize=12.sp,color=Mint)
                }
            }
        }
        }
        if(more) item(span={GridItemSpan(maxLineSpan)}) {
            if(autoLoad) LaunchedEffect(groups){next()}
            else Button(onClick=next){Text("Load more")}
        }
    }
}

@Composable
fun Details(cache:OfflineCards,c:Copy,deck:Boolean,leaders:Boolean,virtual:Boolean,hasCompanion:Boolean,editable:Boolean,cloud:Boolean,binders:List<Shelf>,account:AccountModel?,locate:(String)->Unit,change:(Copy)->Unit,close:()->Unit,add:()->Unit,adjust:(Int)->Unit) {
    val destinations=binders.filterNot{it.id==(c.location?:c.shelf)}
    var oracle by remember(c.name){mutableStateOf<OracleRow?>(null)}
    var info by remember { mutableStateOf<CardData?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(c.printing) {
        info=null;failed=false
        val row=cache.dao.lookup(c.printing,c.name.lowercase())
        oracle=row
        if(row!=null) {
            val same=row.id==c.printing
            info=CardData(c.printing,c.name,row.rules,row.type,
                if(same) row.edition else null,if(same) row.number else null,null,null)
        }
        try { if(photo(c.printing)!=null) info=api.get(c.printing) else failed=true }
        catch(e:CancellationException){throw e}
        catch(_:Exception){failed=true}
    }
    Dialog(onDismissRequest=close) {
        Surface(color=Ink,shape=RoundedCornerShape(20.dp)) {
            Column(Modifier.verticalScroll(rememberScrollState()).padding(14.dp)) {
                Row(verticalAlignment=Alignment.CenterVertically) {
                    Text(c.name,Modifier.weight(1f),fontWeight=FontWeight.Bold)
                    TextButton(onClick=close){Text("Close")}
                }
                var noImage by remember(c.printing){mutableStateOf(false)}
                var back by remember(c.printing){mutableStateOf(false)}
                val art=photo(c.printing,"normal")?.let{if(back)it.replace("/front/","/back/") else it}
                if(!noImage && art!=null) AsyncImage(art,c.name,
                    Modifier.fillMaxWidth().aspectRatio(.715f),onError={noImage=true})
                if((info?.layout?:oracle?.layout) in listOf("transform","modal_dfc","reversible_card","double_faced_token","art_series"))
                    TextButton(onClick={back=!back;noImage=false}){Text(if(back)"Show front" else "Show back")}
                if(account!=null) Locations(c,account,locate)
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.SpaceBetween) {
                    if(editable && c.shelf.isNotEmpty()) {
                        TextButton(enabled=!c.inUse,onClick={adjust(-1)}) { Text("−",fontSize=22.sp) }
                        Text(c.qty.toString())
                        TextButton(enabled=c.section!="Commander" && c.section!="Companion",onClick={adjust(1)}) { Text("+",fontSize=22.sp) }
                    }
                    Button(onClick=add){Text("Add to…")}
                }
                if(c.inUse) Text("In use · edit this copy from its deck",fontSize=12.sp,color=Mint)
                if(editable && !c.inUse && c.shelf.isNotEmpty()) {
                    if(c.qty>1) Text("Edit one copy",fontSize=12.sp,color=Color.LightGray)
                    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                        if(!virtual && !c.proxy) FilterChip(c.foil,{change(c.copy(foil=!c.foil))},{Text("Foil")})
                        if(deck && !virtual) FilterChip(c.proxy,{change(c.copy(proxy=!c.proxy))},{Text("Proxy")})
                    }
                    if(deck) Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                        for(section in listOf("","Commander","Companion","Sideboard","Maybeboard").filterNot{(hasCompanion && it=="Companion" && c.section!="Companion") || (!leaders && it=="Commander")})
                            FilterChip(c.section==section,{if(c.section!=section) change(c.copy(section=section))},{Text(section.ifBlank{"Main"})})
                    }
                }
                var incomingFoil by remember(c.printing){mutableStateOf(c.foil)}
                var menu by remember { mutableStateOf("") }
                Row(Modifier.horizontalScroll(rememberScrollState())) {
                    if((editable && !c.inUse) || c.shelf=="wants") TextButton(onClick={menu="prints"}) { Text("Printings") }
                    if(editable && !deck && !c.inUse && destinations.isNotEmpty() && c.shelf.isNotEmpty()) TextButton(onClick={menu="move"}) {Text("Move one…")}
                    if(account!=null) {
                        val give=c.record?.startsWith("collection-item:")==true && !c.inUse && c.shelf!="playing"
                        val receive=(c.shelf.isEmpty() || c.shelf=="wants") && photo(c.printing)!=null
                        if(give || receive)TextButton(onClick={
                            if(receive)menu="receive"
                            else {
                                account.trade("add",mapOf("side" to "b","target" to requireNotNull(c.record)))
                                close()
                            }
                        }){Text(if(give)"Trade · give" else "Trade · receive")}
                        if(menu=="receive")AlertDialog(onDismissRequest={menu=""},title={Text("Receive ${c.name}?")},
                            text={FilterChip(incomingFoil,{incomingFoil=!incomingFoil},{Text("Foil")})},
                            confirmButton={Button(onClick={
                                account.trade("add",mapOf("side" to "a","value" to c.printing,"foil" to incomingFoil))
                                close()
                            }){Text("Add to trade")}},
                            dismissButton={TextButton(onClick={menu=""}){Text("Cancel")}})
                        val manual=account.snapshot.cards?.any{it.shelf=="wants" && it.name==c.name && it.record!=null}==true
                        if(manual || (c.shelf!="wants" && photo(c.printing)!=null && info?.type_line?.contains("Basic Land")!=true))
                            TextButton(onClick={account.want(c,manual);close()}) { Text(if(manual) "Remove manual want" else "Want") }
                    }
                }
                if(menu=="prints") Printings(c,{menu=""}) { id->
                    menu=""
                    if(c.printing!=id) change(c.copy(printing=id))
                }
                if(menu=="move") AlertDialog(onDismissRequest={menu=""},title={Text("Move one copy")},
                    text={ LazyColumn { items(destinations) { b->
                        TextButton(onClick={change(c.copy(shelf=b.id))}){Text(b.name)}
                    } } },confirmButton={TextButton(onClick={menu=""}){Text("Cancel")}})
                if(account!=null) {
                    var tag by remember {mutableStateOf("")}
                    val tags=account.snapshot.tags?.get(c.name).orEmpty()
                    Row(verticalAlignment=Alignment.CenterVertically) {
                        OutlinedTextField(tag,{tag=it.take(60)},Modifier.weight(1f),singleLine=true,label={Text("Custom tag")})
                        TextButton(enabled=tag.isNotBlank() && tags.none{it.equals(tag.trim(),true)},
                            onClick={account.tag(c,tag.trim(),false);close()}){Text("Add")}
                    }
                    Row(Modifier.horizontalScroll(rememberScrollState())) {
                        for(t in tags) InputChip(true,{tag=t;menu="remove"},{Text("$t ×")})
                    }
                    if(menu=="remove") AlertDialog(onDismissRequest={menu="";tag=""},
                        title={Text("Remove $tag from ${c.name} across all decks?")},
                        confirmButton={TextButton(onClick={account.tag(c,tag,true);close()}){Text("Remove")}},
                        dismissButton={TextButton(onClick={menu="";tag=""}){Text("Cancel")}})
                }
                if(failed) Text(if(info==null) "Printing details unavailable" else "Offline card text",color=Color.LightGray)
                info?.let { card ->
                    if(card.set_name!=null) Text("${card.set_name} · #${card.collector_number}",color=Gold)
                    card.prices?.get(if(c.foil) "eur_foil" else "eur")?.let { Text("€$it",color=Mint) }
                    (card.card_faces ?: listOf(card)).forEach {
                        Text(it.type_line.orEmpty(),Modifier.padding(vertical=8.dp),fontWeight=FontWeight.Bold)
                        Text(it.oracle_text.orEmpty())
                    }
                    CardReference(card,oracle)
                }
            }
        }
    }
}

@Composable
fun Printings(copy:Copy,close:()->Unit,pick:(String)->Unit) {
    var page by remember { mutableIntStateOf(1) }
    var result by remember { mutableStateOf<Results?>(null) }
    var failed by remember { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }
    LaunchedEffect(page,retry) {
        result=null
        failed=false
        try {
            val front=copy.name.substringBefore(" // ").replace("\"","\\\"")
            result=api.prints("!\"$front\" game:paper",page)
        } catch(e:CancellationException){throw e}
        catch(_:Exception){failed=true}
    }
    AlertDialog(onDismissRequest=close,title={Text("Choose printing")},
        text={
            if(failed) TextButton(onClick={retry++}){Text("Couldn’t load printings. Retry")}
            else if(result==null) LinearProgressIndicator(Modifier.fillMaxWidth())
            else key(page) {
                val list=result!!.data.filter{it.name==copy.name}
                LazyColumn(Modifier.heightIn(max=440.dp)) {
                    if(list.isEmpty()) item{Text("No matching paper printings.")}
                    items(list) { card->
                        Row(Modifier.fillMaxWidth().clickable{pick(card.id)}.padding(vertical=6.dp),
                            verticalAlignment=Alignment.CenterVertically) {
                            AsyncImage(photo(card.id),card.name,Modifier.width(58.dp).aspectRatio(.715f))
                            Column(Modifier.padding(start=10.dp)) {
                                Text(card.set_name.orEmpty(),color=if(card.id==copy.printing) Gold else Color.White)
                                Text("#${card.collector_number}",fontSize=13.sp)
                                val price=card.prices?.get(if(copy.foil)"eur_foil" else "eur")
                                if(price!=null) Text("€$price",color=Mint)
                            }
                        }
                    }
                }
            }
        },confirmButton={
            if(page>1) TextButton(onClick={page--}){Text("Previous")}
            if(result?.has_more==true) TextButton(onClick={page++}){Text("Next")}
            TextButton(onClick=close){Text("Close")}
        })
}
