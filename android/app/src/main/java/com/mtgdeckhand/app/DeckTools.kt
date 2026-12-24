package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.animation.*
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.ui.draw.rotate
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.foundation.pager.*
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
fun Choice(label:String,values:List<String>,selected:String,choose:(String)->Unit) {
    var menu by remember { mutableStateOf(false) }
    Box {
        Row(Modifier.fillMaxWidth().clickable{menu=true}.heightIn(min=44.dp).padding(horizontal=3.dp),
            verticalAlignment=Alignment.CenterVertically){
            FilterLabel(label,Modifier.weight(1f))
            Text(selected,Modifier.widthIn(max=140.dp),color=if(selected=="Any")Muted else Foreground,fontSize=13.sp)
            Icon(Icons.Default.KeyboardArrowDown,null,Modifier.size(20.dp),tint=Muted)
        }
        AnchoredMenu(menu,{menu=false}) {
            values.forEach { option ->
                DropdownMenuItem(text={Text(option)},onClick={menu=false;choose(option)})
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DeckTools(deck:Shelf,cards:List<Copy>,cache:OfflineCards,tags:Map<String,List<String>>,landAdvice:String?,history:List<DeckChange>,addIdeas:(List<Copy>,String)->Unit,back:()->Unit,command:(String)->Unit,bulk:(List<Copy>,String)->Unit,readOnly:Boolean=false,sharedBy:String?=null,canImport:Boolean=false,thread:ThreadKey?=null,publication:PublicDeck?=null,likesChanged:(Int)->Unit={},open:(Copy)->Unit) {
    var term by rememberSaveable {mutableStateOf("")}
    var panel by rememberSaveable {mutableStateOf("")}
    var type by rememberSaveable {mutableStateOf("Any")}
    var board by rememberSaveable {mutableStateOf("All")}
    var finish by rememberSaveable {mutableStateOf("Any")}
    var color by rememberSaveable {mutableStateOf("Any")}
    var value by rememberSaveable {mutableStateOf("Any")}
    val orders=listOf("Name ↑","Name ↓","Mana value ↑","Mana value ↓","Price ↑","Price ↓")
    var order by rememberSaveable {mutableStateOf(orders.first())}
    var chart by rememberSaveable { mutableStateOf("") }
    val availableGroups=if(readOnly)deckGroups-"User tags" else deckGroups
    val prefs=LocalContext.current.getSharedPreferences("deck-view",0)
    var group by remember(deck.id){mutableStateOf(prefs.getString(deck.id,"Type")?.takeIf{it in availableGroups}?:"Type")}
    val views=listOf("Tiles","Stacks","List")
    var view by remember(deck.id){mutableStateOf(prefs.getString(deck.id+"-view",null)?:if(prefs.getBoolean(deck.id+"-list",false))"List" else "Tiles")}
    fun changeView(name:String){view=name;prefs.edit().putString(deck.id+"-view",name).apply()}
    var selection by remember(cards){mutableStateOf(setOf<Copy>())}
    var action by remember(cards){mutableStateOf("")}
    BackHandler(selection.isNotEmpty()){selection=emptySet()}
    val names=remember(cards){cards.map{it.name.lowercase()}.distinct()}
    val rows by produceState<Map<String,OracleRow>>(emptyMap(),names,cache.edition,cache.loading) {
        val known=withContext(Dispatchers.IO) {
            names.chunked(500).flatMap {cache.dao.facts(it)}.associateBy {it.normalized}
        }
        this.value=known
        cache.completeDeck(cards.map{it.name}.filter{it.lowercase() !in known}){row->
            this.value=this.value+(row.normalized to row)
        }
    }
    val summary=remember(cards,rows){
        metrics(cards,rows.mapValues{(_,r)->PriceIdentity(r.normalized,r.identity,r.eur,r.foilEur)},true)
    }
    val stats=remember(deck,cards,rows,deck.houseRules){analyze(deck,cards,rows)}
    val identity=linkedMapOf("White" to 'W',"Blue" to 'U',"Black" to 'B',"Red" to 'R',"Green" to 'G')
    val visible=remember(cards,rows,term,type,board,finish,color,value,order,chart,deck.format){
        val filtered=cards.filter { card ->
            val row=rows[card.name.lowercase()]
            card.name.contains(term,true) &&
                (chart.isEmpty() || card.inDeck() && row!=null && matchesChart(row,chart)) &&
                (type=="Any" || row?.type?.contains(type)==true) &&
                (board=="All" || board==card.section.ifEmpty{"Main"}) &&
                (finish=="Any" || (finish=="Proxy" && card.proxy) || (finish=="Physical" && !card.proxy) ||
                    (finish=="Foil" && card.foil)) &&
                (color=="Any" || (color=="Colorless" && row?.identity=="") ||
                    identity[color]?.let{row?.identity?.contains(it)}==true) &&
                (value=="Any" || row?.mv?.toInt()?.coerceAtMost(7)==value.take(1).toIntOrNull())
        }
        val sections=listOf("Commander","","Companion","Sideboard","Maybeboard")
        val comparator=if(order.startsWith("Price"))deckPriceOrder(rows,order.endsWith("↓")) else compareBy<Copy>{if(order.startsWith("Mana"))rows[it.name.lowercase()]?.mv?:Double.MAX_VALUE else 0.0}
            .thenBy{it.name.lowercase()}
        filtered.sortedWith(compareBy<Copy>{sections.indexOf(it.section)}.then(if(!order.startsWith("Price") && order.endsWith("↓"))comparator.reversed() else comparator))
    }
    val filtered=chart.isNotEmpty() || type!="Any" || board!="All" || color!="Any" || finish!="Any" || value!="Any" || order!=orders.first()
    fun clearFilters(){
        type="Any";board="All";color="Any";finish="Any";value="Any";order=orders.first();chart="";term=""
    }
    val building=buildingTags(group,rows)
    val groups=remember(visible,group,rows,tags,view,building){
        val main=visible.filter{it.section.isEmpty()}
        val sections=linkedMapOf<String,List<Copy>>()
        for(section in listOf("Commander","Companion","Main","Sideboard","Maybeboard")){
            if(section=="Main"){
                if(group=="Type")sections.putAll(deckTypeGroups(main,rows))
                else if(group=="Building tags")sections.putAll(byBuildingTag(main,rows,building))
                else if(group=="User tags"){
                    val grouped=main.flatMap{c->tags[c.name].orEmpty().ifEmpty{listOf("Untagged")}.map{"Tag · $it" to c}}
                    sections.putAll(grouped.groupBy({it.first},{it.second}).toSortedMap())
                }else{
                    val positions=main.withIndex().associate{it.value to it.index}
                    val labels=arrange(main,rows,tags,"","Name",group,"Any")
                    for((label,items) in labels)sections[label]=items.sortedBy{positions[it]}
                }
            }else visible.filter{it.section==section}.takeIf{it.isNotEmpty()}?.let{sections[section]=it}
        }
        if(view=="List" && "Commander" in sections && "Companion" in sections){
            sections["Commander"]=sections.getValue("Commander")+sections.remove("Companion").orEmpty()
        }
        sections
    }
    val account=LocalGroup.current?.account
    val discussion=thread ?: if(!readOnly && account?.active==true && deck.shareType in listOf("friends","public"))ThreadKey("",deck.id) else null
    // The banner scrolls out of the lazy grid. Keep the request alive until the deck closes.
    val likeButton:(@Composable ()->Unit)?=if(account!=null && (discussion!=null || publication!=null))
        key(account.accountId,discussion,publication?.id){rememberDeckLikes(account,discussion,publication,likesChanged)}
    else null
    val tabs=listOf("Decklist","Stats")+ (if(readOnly)emptyList() else listOf("Inspiration")) + (if(discussion==null)emptyList() else listOf("Comments"))
    val clipboard=androidx.compose.ui.platform.LocalClipboardManager.current
    val pager=rememberPagerState(initialPage=if(discussion?.focus!=null)tabs.lastIndex else 0,pageCount={tabs.size})
    LaunchedEffect(discussion?.focus){if(discussion?.focus!=null)pager.scrollToPage(tabs.lastIndex)}
    val scope=rememberCoroutineScope()
    var actions by remember{mutableStateOf(false)}
    var sorting by remember{mutableStateOf(false)}
    BackHandler(pager.currentPage!=0){scope.launch{pager.animateScrollToPage(0)}}
    GlassPage(modifier=Modifier.deckBleed(),header={
        Row(Modifier.fillMaxWidth().height(TitleBarHeight),verticalAlignment=Alignment.CenterVertically){
            IconButton(onClick=back){Icon(Icons.Default.KeyboardArrowLeft,"Back to decks",tint=Foreground)}
            Column(Modifier.weight(1f),horizontalAlignment=Alignment.CenterHorizontally){
                Text(deck.name,fontFamily=Cinzel,
                    textAlign=androidx.compose.ui.text.style.TextAlign.Center,fontSize=18.sp,lineHeight=22.sp,fontWeight=FontWeight.Bold,
                    letterSpacing=1.4.sp,maxLines=if(sharedBy==null)2 else 1,overflow=TextOverflow.Ellipsis)
                if(sharedBy!=null)Text(sharedBy,fontSize=12.sp,lineHeight=16.sp,color=Muted,maxLines=1,overflow=TextOverflow.Ellipsis)
            }
            if(readOnly)Box{
                var menu by remember(deck.id){mutableStateOf(false)}
                IconButton(onClick={menu=true}){Icon(Icons.Default.MoreVert,"Shared deck actions",tint=Foreground)}
                AnchoredMenu(menu,{menu=false}){
                    if(canImport)DropdownMenuItem(text={Text("Import deck")},
                        leadingIcon={Icon(painterResource(R.drawable.web_imp),null,tint=Accent)},
                        onClick={menu=false;command("Import deck")})
                    DropdownMenuItem(text={Text("Copy deck list")},
                        leadingIcon={Icon(painterResource(R.drawable.web_export),null,tint=Accent)},
                        onClick={menu=false;command("Copy deck list")})
                }
            }else Box{
                IconButton(onClick={actions=true}){
                    when{
                        stats.issues.isNotEmpty() || landAdvice!=null->{
                            val issues=stats.issues.isNotEmpty()
                            val warning=if(issues)"${stats.issues.size} issues" else landAdvice
                            val color=if(issues)IssueRed else WarningYellow
                            Icon(Icons.Default.Warning,"Deck actions · $warning",
                                Modifier.size(36.dp).background(color.copy(.20f),RoundedCornerShape(12.dp))
                                    .border(1.dp,color,RoundedCornerShape(12.dp)).padding(6.dp),tint=Foreground)
                        }
                        else->Icon(Icons.Default.MoreVert,"Deck actions",tint=Foreground)
                    }
                }
            }
        }
        HorizontalDivider(color=Foreground.copy(.13f),thickness=.5.dp)
        if(actions)ToolPage("Deck actions",{actions=false}){
            Row(Modifier.fillMaxWidth().padding(start=12.dp,top=12.dp,bottom=8.dp),verticalAlignment=Alignment.CenterVertically){
                Text(deck.name,Modifier.weight(1f),fontFamily=Cinzel,fontSize=20.sp,fontWeight=FontWeight.Bold)
                IconButton(onClick={actions=false;command("Edit")}){
                    Icon(painterResource(R.drawable.web_edit),"Edit name and description",tint=Accent)
                }
            }
            deck.description?.takeIf{it.isNotBlank()}?.let{Text(it,color=Muted,fontSize=14.sp)}
            if(stats.issues.isNotEmpty() || stats.unchecked.isNotEmpty()){
                Frame{
                    stats.issues.forEach{Text("⚠  $it",fontSize=13.sp,color=MaterialTheme.colorScheme.error)}
                    if(stats.unchecked.isNotEmpty()){
                        val (unknown,special)=stats.unchecked.partition{n->rows[n.lowercase()]?.let{it.mv==null || it.verdict(deck.format.lowercase())==null}?:true}
                        if(unknown.isNotEmpty())Text("Missing catalog or legality data · "+unknown.joinToString(),fontSize=13.sp,color=Muted)
                        if(special.isNotEmpty())Text("Needs review · "+special.joinToString(),fontSize=13.sp,color=Muted)
                    }
                }
            }
            HubRow(R.drawable.web_lands,"Suggest basic lands",landAdvice?:"Balance your mana sources"){actions=false;command("Lands")}
            if(cards.isNotEmpty()){
                HubRow(R.drawable.web_export,"Export","Copy or save the decklist"){actions=false;command("Export")}
                HubRow(R.drawable.web_share,"Share","Create a public link and QR code"){actions=false;command("Share")}
            }
            HubRow(R.drawable.web_artwork,"Change artwork","Choose a card for the banner"){actions=false;command("Artwork")}
            HubRow(R.drawable.web_settings,"Deck settings","House rules and deck options"){actions=false;command("Settings")}
            TextButton(onClick={actions=false;command("Delete")},modifier=Modifier.fillMaxWidth()){
                Icon(painterResource(R.drawable.web_trash),null,Modifier.size(20.dp),tint=IssueRed)
                Text("Delete deck",Modifier.padding(start=8.dp),color=IssueRed)
            }
        }
        PrimaryTabRow(selectedTabIndex=pager.currentPage,containerColor=Color.Transparent,
            indicator={TabRowDefaults.PrimaryIndicator(Modifier.tabIndicatorOffset(pager.currentPage),width=androidx.compose.ui.unit.Dp.Unspecified,color=Accent)}){
            tabs.forEachIndexed{i,title->
                Tab(modifier=Modifier.height(37.dp),selected=pager.currentPage==i,onClick={scope.launch{pager.animateScrollToPage(i)}},
                    selectedContentColor=Foreground,unselectedContentColor=Muted,
                    icon={
                        val icon=when(title){
                            "Decklist"->R.drawable.web_decks
                            "Stats"->R.drawable.web_chart
                            "Inspiration"->R.drawable.web_spark
                            else->R.drawable.web_comments
                        }
                        Icon(painterResource(icon),title,Modifier.size(22.dp))
                    })
            }
        }
    }){inset->
        HorizontalPager(pager,Modifier.fillMaxSize(),pageSpacing=16.dp,verticalAlignment=Alignment.Top){page->
            Column(Modifier.fillMaxSize().padding(horizontal=if(page==0)0.dp else 8.dp).padding(top=if(page==2)inset+10.dp else 0.dp)){
                when(page){
                    tabs.indexOf("Comments")->if(discussion!=null && account!=null && pager.settledPage==page)
                        Discussion(account,discussion,if(page==2)0.dp else inset,cache,open)
                    1->DeckStatistics(stats,inset,cards,rows,history,open,commanderFormat(deck.format)){key->
                        term="";type="Any";board="All";color="Any";finish="Any";selection=emptySet()
                        chart=if(" · " in key)key else ""
                        value=if(chart.isEmpty())key else "Any"
                        scope.launch{pager.animateScrollToPage(0)}
                    }
                    2->{
                        val leaders=cards.filter{it.section=="Commander"}.map{it.name}.take(2)
                        if(leaders.isEmpty())Text("Choose a commander to see deck ideas.",Modifier.padding(16.dp))
                        else Inspiration(cache,false,leaders,cards,{},open,add=addIdeas,sourceDeck=deck)
                    }
                    else->Box(Modifier.fillMaxSize()){
                        CardGrid(visible,gutter=8.dp,groups=groups,selection=selection,select={chosen->
                            selection=if(selection.containsAll(chosen))selection-chosen.toSet() else selection+chosen
                        },list=view=="List",facts=rows,stack=view=="Stacks",open=open,top={
                            Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
                                DeckBanner(inset,deck,cards,stats.count,summary,rows,readOnly,command,likes=likeButton){
                                    Box{
                                        var choosing by remember{mutableStateOf(false)}
                                        TextButton(onClick={choosing=true}){
                                            Text(view,fontSize=13.sp)
                                            Icon(Icons.Default.ArrowDropDown,null)
                                        }
                                        AnchoredMenu(choosing,{choosing=false}){
                                            views.forEach{name->DropdownMenuItem(text={Text(name)},onClick={changeView(name);choosing=false})}
                                        }
                                    }
                                }
                                SearchPill(term,{term=it},"Search this deck…"){
                                    if(filtered || term.isNotBlank())IconButton(onClick=::clearFilters,modifier=Modifier.size(40.dp)){
                                        Icon(Icons.Default.Refresh,"Reset filters",tint=Foreground)
                                    }
                                    IconButton(onClick={panel="Filters"}){
                                        Icon(painterResource(R.drawable.web_filter),"Filters",Modifier.size(25.dp),tint=Foreground)
                                    }
                                    Box{
                                        IconButton(onClick={sorting=true}){SortGlyph()}
                                        AnchoredMenu(sorting,{sorting=false}){
                                            orders.forEach{opt->DropdownMenuItem(text={Text(opt,color=if(opt==order)Gold else Foreground)},onClick={order=opt;sorting=false})}
                                        }
                                    }
                                    GroupButton(availableGroups,group){group=it;prefs.edit().putString(deck.id,it).apply()}
                                }
                                if(chart.isNotEmpty())TextButton(onClick={chart=""}){Text("$chart  ×")}
                                if(visible.isEmpty())Text(if(cards.isEmpty())"Search or scan cards to start building." else "No cards match.",Modifier.padding(12.dp))
                            }
                        })
                        val transfer=LocalCardTransfer.current
                        val choices=when{
                            readOnly && selection.isEmpty()->emptyList()
                            readOnly->buildList{
                                add("Deselect all")
                                add("Copy selected")
                                if(transfer!=null){
                                    add("Add to binder")
                                    add("Add to deck")
                                    add("Add to want list")
                                }
                            }
                            selection.isEmpty()->listOf("Search","Scan")
                            else->listOf("Deselect all","Proxies","Maybeboard","Sideboard","Main","Remove")+
                                if(transfer!=null)listOf("Add to Wants") else emptyList()
                        }
                        if(choices.isNotEmpty())AddMenu(choices.map{label->
                            val (name,icon)=when(label){
                                "Add to Wants","Add to want list"->label to R.drawable.web_heart
                                "Add to binder"->label to R.drawable.web_binder
                                "Add to deck"->label to R.drawable.web_decks
                                "Copy selected"->label to R.drawable.web_export
                                "Search"->"Search cards" to R.drawable.web_search
                                "Scan"->"Scan cards" to R.drawable.web_camera
                                "Proxies"->"Make proxies" to R.drawable.web_proxy
                                "Remove"->"Remove cards" to R.drawable.web_trash
                                "Deselect all"->label to R.drawable.web_close
                                "Maybeboard"->"Move to Maybeboard" to R.drawable.web_maybe
                                "Sideboard"->"Move to Sideboard" to R.drawable.web_sideboard
                                else->"Move to Main" to R.drawable.web_decks
                            }
                            Triple(name,icon,{
                                when(label){
                                    "Search","Scan"->command(label)
                                    "Copy selected"->clipboard.setText(androidx.compose.ui.text.AnnotatedString(selection.joinToString("\n"){"${it.qty} ${it.name}"}))
                                    "Add to binder","Add to deck","Add to want list","Add to Wants"->{
                                        val picks=if(readOnly)selection.map{it.copy(qty=1,section="")} else selection.toList()
                                        transfer?.invoke(Transfer(picks=picks,bindersOnly=label=="Add to binder",
                                            decksOnly=label=="Add to deck",wantsOnly=label=="Add to want list" || label=="Add to Wants"))
                                        selection=emptySet()
                                    }
                                    "Deselect all"->selection=emptySet()
                                    else->action=label
                                }
                            })
                        },if(readOnly)selection.size else selection.sumOf{it.qty},inset)
                    }
                }
            }
        }
    }
    if(selection.isNotEmpty()){
        if(action.isNotEmpty()){
            val n=selection.sumOf{it.qty}
            AlertDialog(onDismissRequest={action=""},title={Text("$action · $n cards")},
                text={Text(if(n>300)"Choose up to 300 copies." else if(action=="Remove")"Remove all selected copies from this deck?" else "Apply to all selected copies in this deck?")},
                confirmButton={TextButton(enabled=n<=300,onClick={bulk(selection.toList(),action);selection=emptySet();action=""}){Text("Confirm")}},
                dismissButton={TextButton(onClick={action=""}){Text("Cancel")}})
        }
    }
    if(panel.isNotEmpty())ToolPage(panel,{panel=""},reset=if(panel=="Filters")::clearFilters else null,apply=if(panel=="Filters")({panel=""})else null){
        Frame("Display"){
            when(panel) {
                "Filters" -> {
                    if(chart.isNotEmpty())TextButton(onClick={chart=""}){Text("$chart  ×")}
                    Choice("View",views,view,::changeView)
                    Choice("Group",availableGroups,group){
                        group=it;prefs.edit().putString(deck.id,it).apply()
                    }
                    Choice("Board",listOf("All","Main","Commander","Companion","Sideboard","Maybeboard"),board){board=it}
                }
            }
        }
        Frame("Card properties"){
                    Choice("Type",listOf("Any","Creature","Artifact","Enchantment","Instant","Sorcery","Land","Planeswalker","Battle"),type){type=it}
                    ManaOptions(color,value,{color=it},{value=it})
                    Choice("Copies",listOf("Any","Proxy","Physical","Foil"),finish){finish=it}
                    Choice("Sort",orders,order){order=it}
                    Text("Matching cards · ${visible.sumOf{it.qty}}")
        }
    }
}

@Composable
internal fun ManaCurve(stats:Analysis,cards:List<Copy>,rows:Map<String,OracleRow>,filter:(String)->Unit){
    var byType by rememberSaveable{mutableStateOf(false)}
    val bars=remember(cards,rows,byType){curveColors(cards,rows,byType)}
    val palette=if(byType)curveTypes.values.toList() else curvePalette
    val labels=if(byType)curveTypes.keys.toList() else listOf("White","Blue","Black","Red","Green","Multi","Colorless")
    Frame{
        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
            Box(Modifier.weight(1f)){CategoryLabel("Mana curve")}
            SingleChoiceSegmentedButtonRow{
                listOf("Color","Type").forEachIndexed{i,label->
                    SegmentedButton(selected=byType==(i==1),onClick={byType=i==1},icon={},
                        shape=SegmentedButtonDefaults.itemShape(i,2)){
                        Text(label,fontSize=12.sp)
                    }
                }
            }
        }
        HorizontalDivider(color=Accent.copy(.4f))
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
            Text("Average mana value",color=Muted,fontSize=13.sp)
            Text("%.2f".format(stats.average),fontWeight=FontWeight.Bold)
        }
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(4.dp),verticalAlignment=Alignment.Bottom){
            val peak=stats.curve.max().coerceAtLeast(1)
            stats.curve.forEachIndexed{i,n->
                Column(Modifier.weight(1f).clickable(enabled=n>0){filter(if(i==7)"7+" else i.toString())}.padding(vertical=6.dp),
                    horizontalAlignment=Alignment.CenterHorizontally){
                    Text(n.toString(),fontSize=12.sp,color=if(n==0)Muted else Foreground)
                    Column(Modifier.fillMaxWidth(.8f).height((2+94*n/peak).dp)
                        .then(Modifier.background(Muted.copy(.25f),RoundedCornerShape(4.dp)))){
                        bars[i].forEachIndexed{index,count->
                            if(count>0)Spacer(Modifier.fillMaxWidth().weight(count.toFloat()).background(palette[index]))
                        }
                    }
                    Spacer(Modifier.height(6.dp))
                    if(i==7)Box(Modifier.size(20.dp).background(Color(0xffcac5bd),androidx.compose.foundation.shape.CircleShape),
                        contentAlignment=Alignment.Center){Text("7+",color=Ink,fontSize=11.sp,lineHeight=13.sp,fontWeight=FontWeight.Bold)}
                    else ManaSymbol(i.toString(),Modifier.size(20.dp))
                }
            }
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(10.dp)){
            labels.forEachIndexed{i,label->
                if(bars.any{it[i]>0})Row(verticalAlignment=Alignment.CenterVertically){
                    Spacer(Modifier.size(9.dp).background(palette[i],androidx.compose.foundation.shape.CircleShape))
                    Text(label,Modifier.padding(start=4.dp),fontSize=11.sp,color=Muted)
                }
            }
        }
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
            listOf("Cards" to stats.count,"Spells" to stats.spells,"Lands" to stats.lands,"Proxies" to stats.proxies).forEach{(label,n)->
                Column(horizontalAlignment=Alignment.CenterHorizontally){
                    Text(n.toString(),fontWeight=FontWeight.Bold)
                    Text(label,fontSize=12.sp,color=Muted)
                }
            }
        }
        if(stats.unchecked.isNotEmpty())Text("Missing card data is excluded from the curve.",fontSize=12.sp,color=Muted)
    }
}

@Composable
private fun DeckStatistics(stats:Analysis,inset:androidx.compose.ui.unit.Dp,cards:List<Copy>,
                           rows:Map<String,OracleRow>,history:List<DeckChange>,open:(Copy)->Unit,commander:Boolean,filter:(String)->Unit){
    val distribution=remember(cards,rows,commander){manaDistribution(cards,rows,commander)}
    Column(Modifier.verticalScroll(rememberScrollState()).padding(top=inset+8.dp,bottom=20.dp)){
        ManaCurve(stats,cards,rows,filter)
        DistributionChart("Mana costs",distribution.first,true,filter)
        DistributionChart("Mana production",distribution.second,true,filter)
        DistributionChart("Card types",stats.types.toList().sortedByDescending{it.second}.toMap(),false,filter)
        TopSubtypes(cards,rows)
        HandTester(cards,open)
        StatsHistory(history,cards,open)
        TokenPanel(cards,rows)
        Castability(cards,rows,open)
    }
}

@Composable
private fun DistributionChart(title:String,counts:Map<String,Int>,mana:Boolean,filter:(String)->Unit){
    val palette=listOf(Color(0xfff2db99),Color(0xff65b4eb),Color(0xff9889ab),Color(0xffed7667),
        Color(0xff67ba89),Color(0xffacb7bd),Color(0xffe994bb),Color(0xffdd9d57),Color(0xff5eb9b5))
    val entries=counts.filterValues{it>0}.toList()
    val total=entries.sumOf{it.second}
    fun shade(i:Int)=palette[if(mana)"WUBRGC".indexOf(entries[i].first) else i%palette.size]
    Frame(title){
        if(total==0)Text("No data yet",color=Muted,fontSize=13.sp)
        else Row(Modifier.fillMaxWidth().padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically,
            horizontalArrangement=Arrangement.spacedBy(14.dp)){
            Box(Modifier.weight(.85f).aspectRatio(1f),contentAlignment=Alignment.Center){
                Canvas(Modifier.fillMaxSize().padding(1.dp).pointerInput(entries){
                    detectTapGestures{point->
                        val dx=point.x-size.width/2f
                        val dy=point.y-size.height/2f
                        if(kotlin.math.hypot(dx,dy) in size.width*.29f..size.width*.5f){
                            val angle=(kotlin.math.atan2(dy,dx)*180.0/Math.PI+450)%360
                            var remaining=angle*total/360
                            for((key,n) in entries){
                                if(remaining<n){filter("$title · $key");break}
                                remaining-=n
                            }
                        }
                    }
                }){
                    var angle=-90f
                    val width=size.width*.21f
                    entries.forEachIndexed{i,(_,n)->
                        val sweep=360f*n/total
                        drawArc(shade(i),angle,sweep-(if(entries.size==1)0f else minOf(2f,sweep*.12f)),false,
                            androidx.compose.ui.geometry.Offset(width/2,width/2),
                            androidx.compose.ui.geometry.Size(size.width-width,size.height-width),
                            style=androidx.compose.ui.graphics.drawscope.Stroke(width))
                        angle+=sweep
                    }
                }
                Text(total.toString(),fontSize=18.sp,fontWeight=FontWeight.Bold)
            }
            Column(Modifier.weight(1.3f),verticalArrangement=Arrangement.spacedBy(6.dp)){
                entries.forEachIndexed{i,(key,n)->
                    Row(Modifier.fillMaxWidth().clickable{filter("$title · $key")}.padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(5.dp)){
                        Spacer(Modifier.size(9.dp).background(shade(i),androidx.compose.foundation.shape.CircleShape))
                        if(mana)ManaSymbol(key,Modifier.size(18.dp))
                        else Text(key,Modifier.weight(1f),fontSize=12.sp,lineHeight=15.sp)
                        if(mana)Spacer(Modifier.weight(1f))
                        Text(n.toString(),fontSize=13.sp,fontWeight=FontWeight.Bold)
                        Text("%.0f%%".format(100.0*n/total),color=Muted,fontSize=11.sp)
                    }
                }
            }
        }
    }
}

internal val IssueRed=Color(0xffef4545)
internal val WarningYellow=Color(0xffffc43a)
private val deckGroups=listOf("Type","Mana value","Color identity","Finish","User tags","Building tags")
internal val collectionGroups=listOf("None","Type","Colors","Rarity","Mana value","Finish")

@Composable
internal fun GroupButton(options:List<String>,current:String,select:(String)->Unit){
    var expanded by remember{mutableStateOf(false)}
    Box{
        IconButton(onClick={expanded=true},modifier=Modifier.size(40.dp)){
            Icon(painterResource(R.drawable.binder_group),"Group by $current",Modifier.size(18.dp),tint=Foreground)
        }
        AnchoredMenu(expanded,{expanded=false}){
            options.forEach{item->
                DropdownMenuItem(text={Text(item,color=if(item==current)Gold else Foreground)},onClick={select(item);expanded=false})
            }
        }
    }
}
