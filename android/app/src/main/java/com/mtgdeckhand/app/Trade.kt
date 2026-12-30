package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.rotate
import androidx.compose.foundation.shape.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.*
import kotlinx.coroutines.delay
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.activity.compose.BackHandler
import coil.compose.AsyncImage
import java.text.DateFormat
import java.util.Date

data class TradeItem(val name:String,val set:String?,val cn:String?,val foil:Boolean,
    val qty:Int,val eur:Double?,val img:String?,val record:String?=null,val condition:String?=null,val external:Boolean=false)
data class TradeKey(val set:String,val cn:String,val foil:Boolean,val id:String?=null)
data class TradeQuote(val eur:Double?,val date:String?,val unsupported:Boolean=false)
data class TradeQuotes(val quotes:List<TradeQuote?>)
private val tradeImageId=Regex("[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}",RegexOption.IGNORE_CASE)
private fun TradeItem.printingId()=tradeImageId.find(img.orEmpty())?.value
internal fun TradeItem.key():TradeKey?{
    val code=set.orEmpty().trim().lowercase()
    val number=cn.orEmpty().trim()
    if(code.matches(Regex("[a-z0-9]{2,12}")) && number.length in 1..40)return TradeKey(code,number,foil)
    return printingId()?.let{TradeKey("","",foil,it)}
}

internal fun TradeItem.priced(quote:TradeQuote?)=when{
    quote?.unsupported==true->copy(eur=null)
    quote?.eur!=null && quote.eur>0->copy(eur=quote.eur)
    else->this
}

@Composable
internal fun tradeQuotes(keys:List<TradeKey>,offline:Boolean=false):Map<TradeKey,TradeQuote>{
    val quotes=remember{mutableStateMapOf<TradeKey,TradeQuote>()}
    LaunchedEffect(keys,offline){
        if(!offline)for(batch in keys.filterNot{it in quotes}.chunked(75)){
            for(attempt in 0..1)try{
                batch.zip(api.tradePrices(mapOf("items" to batch)).quotes).forEach{(key,q)->
                    if(q!=null)quotes[key]=q
                }
                break
            }catch(e:kotlinx.coroutines.CancellationException){throw e}
            catch(_:Exception){if(attempt==0)delay(1200)}
        }
    }
    return quotes
}
data class Trade(val a:List<TradeItem>,val b:List<TradeItem>,val partnerName:String?,
    val at:Long=0,val history:List<Trade>?=null,val drafts:List<Trade>?=null,val activeTab:Int=0)

// Keep pending edits separate from the durable, revision-checked account snapshot.
internal fun Trade.previewEdit(action:String,fields:Map<String,Any>,card:Copy?):Trade?{
    val incoming=fields["side"]=="a"
    val rows=(if(incoming)a else b).toMutableList()
    when(action){
        "adjust"->{
            val index=fields["index"] as? Int ?:return null
            val row=rows.getOrNull(index)?:return null
            val qty=row.qty+(fields["delta"] as? Int ?:return null)
            if(qty<=0)rows.removeAt(index) else rows[index]=row.copy(qty=qty)
        }
        "add"->{
            if(card==null)return null
            val foil=fields["foil"] as? Boolean ?:card.foil
            rows.add(TradeItem(card.name,card.edition,null,foil,1,card.eur.takeIf{foil==card.foil},photo(card.printing)))
        }
        else->return null
    }
    return if(incoming)copy(a=rows) else copy(b=rows)
}

private fun List<TradeItem>.amount()=sumOf{(it.eur?:0.0)*it.qty}
private fun List<TradeItem>.totalLabel()=when{
    isEmpty() || none{it.eur==null}->amount().money()
    all{it.eur==null}->"—"
    else->amount().money()+" (partial)"
}
private fun Double.money()="€%.2f".format(this)

@Composable
internal fun TradeSummary(trade:Trade,giveOnly:Boolean=false,edit:((String,Int,Int)->Unit)?=null,
                          inspect:((TradeItem)->Unit)?=null){
    // Historical prices stay frozen. Fill gaps for display only, never write them to history.
    val missing=(trade.a+trade.b).filter{it.eur==null}
    val quotes=tradeQuotes(missing.mapNotNull{it.key()}.distinct())
    fun price(c:TradeItem)=if(c.eur!=null)c else c.priced(quotes[c.key()])
    val priced=trade.copy(a=trade.a.map(::price),b=trade.b.map(::price))
    val unknown=(priced.a+priced.b).count{it.eur==null}
    val difference=priced.a.amount()-priced.b.amount()
    Text(when{
        unknown>0->"Partial totals · $unknown unpriced ${if(unknown==1)"entry" else "entries"}"
        else->"Receive − give  ·  ${difference.money()}"
    },color=AccentText)
    if(unknown<missing.size)Text("≈ Current estimate where no price was recorded",fontSize=12.sp,color=Muted)
    for((side,cards) in listOf("a" to priced.a,"b" to priced.b)){
        val label=if(side=="a")"Receive" else "Give"
        Frame("$label · ${cards.sumOf{it.qty}} · ${cards.totalLabel()}"){
        cards.forEachIndexed{i,c->
            val original=(if(side=="a")trade.a else trade.b)[i]
            val value=when{
                quotes[c.key()]?.unsupported==true->"Finish unavailable"
                c.eur==null->"No price"
                original.eur==null->"≈ "+c.eur.money()
                else->c.eur.money()
            }
            Row(Modifier.fillMaxWidth().then(if(inspect!=null)Modifier.clickable{inspect(original)} else Modifier)
                .padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically){
                AsyncImage(c.img,null,Modifier.width(40.dp).aspectRatio(.715f))
                Column(Modifier.weight(1f).padding(horizontal=8.dp)){
                    Text("${c.qty} × ${c.name}")
                    if(c.external && side=="b")Text("Outside collection",fontSize=12.sp,color=Muted)
                    Text(listOfNotNull(c.set?.uppercase(),c.cn,c.condition,"Foil".takeIf{c.foil},value).joinToString(" · "),color=Mint,fontSize=12.sp)
                }
                if(edit!=null && (!giveOnly || side=="b"))for(delta in listOf(-1,1)){
                    IconButton(onClick={edit(side,i,delta)}){Text(if(delta==1)"+" else "−",fontSize=22.sp)}
                }
            }
        }
        }
    }
}

@Composable
internal fun NewTradeDialog(ready:Boolean,close:()->Unit,invite:(()->Unit)?,start:(String)->Unit){
    var name by remember{mutableStateOf("")}
    val canStart=ready && name.isNotBlank()
    fun submit(){
        if(!canStart)return
        close()
        start(name.trim())
    }
    SheetDialog(onDismissRequest=close,title={Text("New trade")},text={
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(12.dp)){
            Text("Enter a name to track both sides.",color=Muted)
            OutlinedTextField(name,{name=it.take(99)},Modifier.fillMaxWidth(),singleLine=true,
                label={Text("Trading partner")},leadingIcon={Icon(Icons.Default.Person,null,tint=AccentText)},
                shape=MaterialTheme.shapes.medium,
                colors=OutlinedTextFieldDefaults.colors(unfocusedContainerColor=Glass,focusedContainerColor=Glass,
                    unfocusedBorderColor=Foreground.copy(.22f)),
                keyboardOptions=KeyboardOptions(imeAction=ImeAction.Done),
                keyboardActions=KeyboardActions(onDone={submit()}))
            Button(onClick=::submit,enabled=canStart,modifier=Modifier.fillMaxWidth().heightIn(min=50.dp),
                shape=MaterialTheme.shapes.medium,colors=goldButtonColors().copy(disabledContentColor=Muted)){
                Icon(painterResource(R.drawable.web_trade),null,Modifier.size(20.dp))
                Text("Start trade",Modifier.padding(start=8.dp),fontWeight=FontWeight.Bold)
            }
            if(invite!=null){
                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
                    HorizontalDivider(Modifier.weight(1f),color=Foreground.copy(.14f))
                    Text("or",color=Muted,style=MaterialTheme.typography.bodySmall)
                    HorizontalDivider(Modifier.weight(1f),color=Foreground.copy(.14f))
                }
                Surface(onClick={close();invite()},shape=MaterialTheme.shapes.large,color=Glass,
                    border=BorderStroke(1.dp,Foreground.copy(.10f))){
                    Row(Modifier.fillMaxWidth().padding(14.dp),verticalAlignment=Alignment.CenterVertically,
                        horizontalArrangement=Arrangement.spacedBy(12.dp)){
                        Box(Modifier.size(40.dp).background(Mint.copy(.12f),RoundedCornerShape(12.dp)),
                            contentAlignment=Alignment.Center){
                            Icon(painterResource(R.drawable.web_friends),null,Modifier.size(23.dp),tint=Mint)
                        }
                        Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(3.dp)){
                            Text("Invite a friend",fontWeight=FontWeight.SemiBold,fontSize=16.sp)
                            Text("You each add your own cards.",style=MaterialTheme.typography.bodySmall,color=Muted)
                        }
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight,null,Modifier.size(22.dp),tint=Muted)
                    }
                }
            }
        }
    })
}

@Composable
fun TradeWindow(account:AccountModel,cache:OfflineCards,initial:TradeInvite?=null,friend:GroupMember?=null,open:(Copy)->Unit,close:()->Unit){
    DisposableEffect(account){
        account.viewingTrade=true
        socialWake.trySend(Unit)
        onDispose{
            account.viewingTrade=false
            socialWake.trySend(Unit)
        }
    }
    val raw=account.tradePreview?:account.snapshot.trade
    val keys=account.snapshot.trade?.run{(a+b).mapNotNull{it.key()}.distinct()}.orEmpty()
    val quotes=tradeQuotes(keys,account.offline)
    fun priced(c:TradeItem)=c.priced(quotes[c.key()])
    val draft=raw?.copy(a=raw.a.map(::priced),b=raw.b.map(::priced))
    var showCard by remember{mutableStateOf<TradeItem?>(null)}
    showCard?.let{TradeCardDetails(cache,it,close={showCard=null})}
    var review by remember(account.snapshot.rev){mutableStateOf<Pair<String,Int>?>(null)}
    var reviewed by remember{mutableStateOf<List<Double?>>(emptyList())}
    var replacement by remember(account.snapshot.rev){mutableStateOf<Int?>(null)}
    var picker by remember{mutableStateOf("")}
    var creating by remember{mutableStateOf(false)}
    var naming by remember{mutableStateOf(false)}
    var inviting by remember{mutableStateOf(false)}
    var room by remember{mutableStateOf(initial)}
    var newFriend by remember{mutableStateOf(friend.takeIf{initial==null})}
    val rooms=account.social?.trades.orEmpty().distinctBy{it.handle}
    val ready=!account.busy && account.pending.isEmpty() && !account.offline
    LaunchedEffect(account.email){
        try{account.group("status")}catch(e:kotlinx.coroutines.CancellationException){throw e}
        catch(_:Exception){}
    }
    val activeRoom=room?.let{selected->rooms.find{it.id==selected.id || (selected.remote && it.handle==selected.handle)}?:selected}
    val player=newFriend?:activeRoom?.let{GroupMember(it.handle,it.name,0,0,null,remote=it.remote,requestId=it.requestId)}
    @Composable fun tabs(){
        val visible=if(activeRoom!=null && rooms.none{it.handle==activeRoom.handle})rooms+activeRoom else rooms
        TradeTabs(draft,visible,activeRoom?.id,ready,
            select={newFriend=null;room=it},
            switch={if(ready){newFriend=null;room=null;account.trade("switch",mapOf("index" to it))}},
            create={creating=true})
    }
    if(creating)NewTradeDialog(ready,{creating=false},if(account.active)({inviting=true})else null){name->
        newFriend=null
        room=null
        account.trade(if(draft?.occupied()==true)"new" else "name",mapOf("name" to name))
    }
    if(inviting)TradeFriends(account,{inviting=false}){friend->
        inviting=false
        room=null
        newFriend=friend
    }
    if(player!=null){
        var profile by remember(player.handle){mutableStateOf(false)}
        if(profile){
            PlaygroupPage(account,cache,false,null,open,{profile=false},tradeProfile=player.handle)
            return
        }
        Column(Modifier.fillMaxSize().pageInsets().statusBarsPadding().padding(horizontal=8.dp)){
            key(player.handle){
                FriendTrade(account,cache,player,activeRoom,close,{profile=true},selected={room=it;newFriend=null},tabs={tabs()})
            }
        }
        return
    }
    var history by remember { mutableStateOf(false) }
    var selected by remember(history,account.snapshot.rev){mutableStateOf<Int?>(null)}
    fun back(){if(picker.isNotEmpty()){picker="";replacement=null} else if(selected!=null)selected=null else if(history)history=false else close()}
    var prompt by remember(account.snapshot.rev) { mutableStateOf("") }
    var partner by remember(draft?.partnerName){ mutableStateOf(draft?.partnerName.orEmpty()) }
    BackHandler{back()}
    review?.let{(side,index)->
        val item=(if(side=="a")draft?.a else draft?.b)?.getOrNull(index)
        if(item!=null)TradeCardDetails(cache,item,close={review=null},editable=ready,
            chooseStock=if(side=="b" && !item.external){{review=null;replacement=index;picker=side}}else null,
            change={id,foil->
                review=null
                account.trade("printing",mapOf("index" to index,"side" to side,"value" to id,"foil" to foil,"external" to (side=="b")))
            })
    }
    if(picker.isNotEmpty()){
        TradePicker(picker=="a",cache,account.snapshot,replacement,::back){fields,card->
            if(ready){
                val index=replacement
                if(index==null)account.trade("add",fields,card)
                else account.trade("printing",fields+("index" to index))
                back()
            }
        }
        return
    }
    Box(Modifier.pageInsets().padding(horizontal=8.dp)){
        GlassPage(header={
            MobileBar(if(history)"Trade history" else "Trade",::back,linked=!history){
                if(!history)HeaderIconButton(onClick={history=true}){
                    Icon(androidx.compose.ui.res.painterResource(R.drawable.web_history),"History")
                }
            }
            if(!history)tabs()
            if(account.message.isNotBlank())Text(account.message,color=AccentText)
            if(!account.busy && (account.offline || draft==null))TextButton(onClick=account::refresh){Text("Refresh")}
        }){inset->
            Column(Modifier.fillMaxSize()){
                if(draft==null && account.busy)Loading(Modifier.fillMaxSize())
                else if(draft==null)Text("Refresh your account library to load trades.",Modifier.padding(top=inset))
                else if(history){
                    if(draft.history.isNullOrEmpty())Text("No previous trades.",Modifier.padding(top=inset))
                    val entries=draft.history.orEmpty()
                    val chosen=selected?.let{entries.getOrNull(it)}
                    if(prompt=="historyRemove" && chosen!=null){
                        SheetDialog(onDismissRequest={prompt=""},
                            title={Text("Delete selected trade?")},
                            text={Text("Your collection quantities will stay unchanged.")},
                            confirmButton={TextButton(enabled=ready,onClick={
                                account.trade("historyRemove",mapOf("index" to requireNotNull(selected),"at" to chosen.at))
                                prompt=""
                            }){Text("Delete")}})
                    }
                    Box(Modifier.weight(1f).fillMaxWidth()){
                        LazyColumn(contentPadding=PaddingValues(top=inset+10.dp,bottom=86.dp),verticalArrangement=Arrangement.spacedBy(9.dp)){
                            itemsIndexed(entries){index,trade->
                                val picked=selected==index
                                var expanded by remember(trade.at){mutableStateOf(false)}
                                fun toggle(){selected=if(picked)null else index}
                                Surface(shape=RoundedCornerShape(16.dp),color=Glass,
                                    border=BorderStroke(if(picked)2.dp else 1.dp,if(picked)Gold else Foreground.copy(.16f))){
                                    Column{
                                        Row(Modifier.fillMaxWidth().combinedClickable(
                                            onClick={if(selected!=null)toggle() else expanded=!expanded},onLongClick={toggle()})
                                            .background(if(picked)ButtonGold.copy(.12f) else androidx.compose.ui.graphics.Color.Transparent)
                                            .padding(14.dp),verticalAlignment=Alignment.CenterVertically){
                                            Column(Modifier.weight(1f)){
                                                Row(verticalAlignment=Alignment.CenterVertically){
                                                    Text(trade.partnerName.orEmpty().ifBlank{"Other person"},Modifier.weight(1f,false),
                                                        fontWeight=FontWeight.Bold,maxLines=1,overflow=TextOverflow.Ellipsis)
                                                    IconButton(onClick={prompt="rename:$index"},enabled=ready && selected==null,modifier=Modifier.size(38.dp)){
                                                        Icon(painterResource(R.drawable.web_edit),"Rename trader",Modifier.size(18.dp),tint=Accent)
                                                    }
                                                }
                                                Text(DateFormat.getDateInstance().format(Date(trade.at)),color=Muted,fontSize=12.sp)
                                            }
                                            if(picked)Icon(Icons.Default.Check,"Selected",tint=Gold)
                                            else Icon(Icons.Default.KeyboardArrowDown,if(expanded)"Collapse" else "Expand",
                                                Modifier.rotate(if(expanded)180f else 0f))
                                        }
                                        if(prompt=="rename:$index"){
                                            var name by remember(trade.at){mutableStateOf(trade.partnerName.orEmpty())}
                                            fun finishName(){
                                                if(ready && name!=trade.partnerName.orEmpty())
                                                    account.trade("historyName",mapOf("index" to index,"at" to trade.at,"name" to name))
                                                prompt=""
                                            }
                                            SheetDialog(onDismissRequest={finishName()},title={Text("Rename trader")},
                                                text={OutlinedTextField(name,{name=it.take(99)},singleLine=true,label={Text("Name")})})
                                        }
                                        if(expanded)Column(Modifier.fillMaxWidth().background(androidx.compose.ui.graphics.Color.Black.copy(.10f)).padding(12.dp)){
                                            TradeSummary(trade,inspect={showCard=it})
                                        }
                                    }
                                }
                            }
                        }
                        if(chosen!=null)FloatingActionButton(onClick={prompt="historyRemove"},
                            modifier=Modifier.align(Alignment.BottomEnd).padding(10.dp),shape=CircleShape,
                            containerColor=ButtonGold,contentColor=Ink){
                            Icon(painterResource(R.drawable.web_trash),"Delete selected trade")
                        }
                    }
                }else LazyColumn(Modifier.weight(1f),contentPadding=PaddingValues(top=inset+6.dp)){
                    item{TradeSide(draft.a,true,draft.partnerName.orEmpty().ifBlank{"Other person"},ready,
                        {partner=draft.partnerName.orEmpty();naming=true},{picker="a"},{replacement=it;picker="a"},inspect={review="a" to it}){i,d->
                        account.trade("adjust",mapOf("side" to "a","index" to i,"delta" to d))
                    }}
                    item{TradeSide(draft.b,false,"Me",ready,{},{picker="b"},{replacement=it;picker="b"},inspect={review="b" to it}){i,d->
                        account.trade("adjust",mapOf("side" to "b","index" to i,"delta" to d))
                    }}
                    if(keys.isNotEmpty())item{
                        val dates=keys.mapNotNull{quotes[it]?.date}
                        Text(when{
                            dates.isEmpty()->"Estimated prices"
                            else->"Cardmarket Price Trend · "+dates.minOrNull()+
                                if(dates.size<keys.size)" · Some estimates or missing prices" else ""
                        },Modifier.padding(10.dp),fontSize=12.sp,color=Muted)
                    }
                    if(account.offline || account.pending.isNotEmpty())item{Text("Sync your library before editing this trade.")}
                }
                if(!history && draft!=null){
                    val active=ready && (draft.a.isNotEmpty() || draft.b.isNotEmpty())
                    TradeFooter(draft,ready && draft.occupied(),active,
                        cancel={prompt="clear"},confirm={reviewed=(draft.a+draft.b).map{it.eur};prompt="confirm"})
                }
            }
        }
        fun finishPartner(){
            if(ready && draft!=null && partner!=draft.partnerName.orEmpty())
                account.trade("name",mapOf("name" to partner))
            naming=false
        }
        if(naming)SheetDialog(onDismissRequest={finishPartner()},title={Text("Trading with")},
            text={Column{
                OutlinedTextField(partner,{partner=it.take(99)},singleLine=true,label={Text("Name")})
                if(account.active)OutlinedButton(onClick={naming=false;inviting=true},
                    modifier=Modifier.padding(top=12.dp).fillMaxWidth()){
                    Icon(Icons.Default.Add,null)
                    Text("Invite a friend")
                }
            }})
    }
    key(account.snapshot.rev){
        if(prompt=="confirm" || prompt=="clear"){
            val confirm=prompt=="confirm"
            SheetDialog(onDismissRequest={prompt=""},title={Text(if(confirm)"Complete trade?" else "Clear this draft?")},
                text={Text(if(confirm)"Remove tracked cards you give and add received cards to Unsorted. Outside cards won’t be deducted." else "Your collection and trade history will stay unchanged.")},
                confirmButton={Button(colors=goldButtonColors(),enabled=ready,onClick={account.trade(prompt,if(confirm)mapOf("reviewedPrices" to reviewed) else emptyMap());prompt=""}){Text(if(confirm)"Confirm" else "Clear")}})
        }
    }
}

@Composable
internal fun TradePanel(cards:List<TradeItem>,incoming:Boolean,name:String,partnerAction:()->Unit,
                        linked:Boolean=true,ready:Boolean=true,content:@Composable ColumnScope.()->Unit){
    Frame{
        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
            Icon(painterResource(if(incoming)R.drawable.web_imp else R.drawable.web_export),null,Modifier.size(22.dp),tint=Accent)
            Column(Modifier.weight(1f).padding(horizontal=8.dp).clickable(enabled=incoming && (linked || ready),
                onClickLabel=if(linked)"View profile" else "Edit trading partner",onClick=partnerAction)){
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text(name,Modifier.weight(1f,false),maxLines=1,overflow=TextOverflow.Ellipsis,fontWeight=FontWeight.Bold)
                    if(incoming && !linked)Icon(painterResource(R.drawable.web_edit),"Edit trading partner",Modifier.padding(start=5.dp).size(16.dp),tint=Accent)
                }
                Text(if(incoming)"Cards you receive" else "Cards you give",fontSize=12.sp,color=Muted)
            }
            Text(cards.totalLabel(),fontWeight=FontWeight.Bold)
        }
        HorizontalDivider(color=Accent.copy(.36f))
        content()
    }
}

@Composable
internal fun TradeSide(cards:List<TradeItem>,incoming:Boolean,name:String,ready:Boolean,
                      partnerAction:()->Unit,add:()->Unit,change:(Int)->Unit,linked:Boolean=false,inspect:(Int)->Unit,adjust:(Int,Int)->Unit){
    TradePanel(cards,incoming,name,partnerAction,linked,ready){
        cards.forEachIndexed{i,c->
            Row(Modifier.fillMaxWidth().clickable{inspect(i)}.padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically){
                AsyncImage(c.img,null,Modifier.width(42.dp).aspectRatio(.715f))
                Column(Modifier.weight(1f).padding(horizontal=7.dp)){
                    if(c.external)Text("Outside collection",fontSize=12.sp,color=Muted)
                    Text(c.name,fontSize=14.sp,lineHeight=17.sp,fontWeight=FontWeight.SemiBold)
                    Text(listOfNotNull(c.set?.uppercase(),c.cn,"Foil".takeIf{c.foil}).joinToString(" "),fontSize=11.sp,color=Muted)
                    Text(c.eur?.let{(it*c.qty).money()}?:"—",fontSize=12.sp)
                    if(!linked)Text("Change printing",Modifier.clickable(enabled=ready){change(i)}.padding(vertical=6.dp),color=AccentText,fontSize=13.sp)
                }
                if(!linked || !incoming)IconButton(modifier=Modifier.size(36.dp),enabled=ready,onClick={adjust(i,-1)}){Text("−",fontSize=22.sp)}
                Text(if(linked && incoming)"×${c.qty}" else c.qty.toString())
                if(!linked || !incoming)IconButton(modifier=Modifier.size(36.dp),enabled=ready,onClick={adjust(i,1)}){Text("+",fontSize=22.sp)}
            }
        }
        if(!linked || !incoming)HubRow(R.drawable.web_plus,"Add card",if(incoming)"Search or choose from Wants" else "Choose from collection"){if(ready)add()}
    }
}

@Composable
private fun TradePicker(incoming:Boolean,cache:OfflineCards,snapshot:Snapshot,replacement:Int?,close:()->Unit,add:(Map<String,Any>,Copy)->Unit){
    val original=replacement?.let{if(incoming)snapshot.trade?.a?.getOrNull(it) else snapshot.trade?.b?.getOrNull(it)}
    var term by remember{mutableStateOf("")}
    var wants by remember{mutableStateOf(false)}
    var selected by remember{mutableStateOf<Copy?>(null)}
    var foil by remember{mutableStateOf(false)}
    var printing by remember{mutableStateOf(false)}
    var finishes by remember{mutableStateOf<List<String>?>(null)}
    if((incoming || original?.external==true) && original!=null && selected==null){
        Printings(Copy("",original.printingId().orEmpty(),original.name,foil=original.foil),close,chooseFinish={card,isFoil->
            finishes=card.finishes
            foil=isFoil
            selected=Copy("",card.id,card.name).apply{edition=listOfNotNull(card.set_name,card.collector_number).joinToString(" #")}
        })
        return
    }
    val sources=remember(snapshot,incoming,replacement){
        val used=snapshot.cards.orEmpty().filter{it.shelf=="playing"}.associate{it.record to it.qty}
        val reserved=(snapshot.trade?.b.orEmpty().filterIndexed{i,_->i!=replacement}+
            snapshot.trade?.drafts.orEmpty().flatMap{it.b}).groupBy{it.record}

        snapshot.cards.orEmpty().filter{
            if(incoming)it.shelf=="wants" else it.shelf=="all" && !it.inUse && it.record!=null &&
                (original==null || original.name.equals(it.name,true)) &&
                it.qty-(used[it.record]?:0)-reserved[it.record].orEmpty().sumOf{c->c.qty}>=(original?.qty?:1)
        }
    }
    val results by produceState<List<Copy>>(emptyList(),term,wants,sources,cache.edition){
        value=emptyList()
        val q=term.trim()
        if(!incoming || wants){
            val owned=kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default){
                sources.filter{it.name.contains(q,true)}.sortedBy{it.name}
            }
            if(owned.isNotEmpty() || wants || original!=null){
                value=owned
                return@produceState
            }
        }
        if(q.isNotBlank()){
            delay(180)
            value=cache.dao.find(q.lowercase(),0).filterNot{it.type.contains("Basic Land")}.map{
                Copy("",it.id,it.name).apply{edition=it.edition+" #"+it.number;eur=it.eur}
            }
        }
    }
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal=8.dp)){
        MobileBar(if(original!=null)"Change printing" else if(incoming)"Receive cards" else "Give cards",close,subtitle=original?.name,linked=true)
        if(original==null)Spacer(Modifier.height(SearchGap))
        if(original==null)Box(Modifier.fillMaxWidth().padding(horizontal=8.dp,vertical=10.dp)){
            SearchPill(term,{term=it},"Card name…"){}
        }
        if(incoming && original==null)Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
            FilterChip(!wants,{wants=false},{Text("Search")})
            FilterChip(wants,{wants=true},{Text("Wants")})
        }
        if(!incoming && results.firstOrNull()?.record==null && results.isNotEmpty())
            Text("Outside your collection · Won’t be deducted",color=Muted,fontSize=13.sp)
        if(results.isEmpty())Text(when{
            !incoming->"No spare copies match."
            wants->"No matching Wants."
            term.isBlank()->"Enter a card name."
            else->"No matches."
        },Modifier.padding(12.dp),color=Muted)
        Spacer(Modifier.height(10.dp))
        LazyColumn(Modifier.fillMaxWidth().weight(1f),contentPadding=PaddingValues(bottom=12.dp)){
            items(results){c->
                val current=original?.record!=null && original.record==c.record
                Row(Modifier.fillMaxWidth().clickable(enabled=!current){
                    if(incoming || c.record==null){selected=c;foil=c.foil;finishes=null}
                    else add(mapOf("side" to "b","target" to requireNotNull(c.record)),c)
                }.padding(vertical=7.dp),verticalAlignment=Alignment.CenterVertically){
                    PrintingArt(c.printing,c.name,Modifier.width(44.dp))
                    Column(Modifier.weight(1f).padding(horizontal=8.dp)){
                        Text(c.name,fontWeight=FontWeight.SemiBold)
                        Text(listOfNotNull(c.edition,c.section.ifBlank{null},if(c.foil)"Foil" else "Nonfoil",c.eur?.money()).joinToString(" · "),color=Muted,fontSize=12.sp)
                        if(current)Text("Current printing",color=AccentText,fontSize=12.sp)
                        if(!incoming && c.record!=null)Text(snapshot.shelves?.find{it.id==c.location}?.name?:"Unsorted",fontSize=12.sp,color=Muted)
                    }
                    Icon(Icons.Default.Add,"Add",tint=Gold)
                }
            }
        }
        selected?.let{c->
            SheetDialog(onDismissRequest={selected=null},title={Text(c.name)},text={
                Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally){
                    PrintingArt(c.printing,c.name,Modifier.width(144.dp).clickable{printing=true})
                    c.edition?.let{Text(it,color=Muted,fontSize=13.sp)}
                    TextButton(onClick={printing=true}){Text("Change printing")}
                    FilterChip(foil,{foil=!foil},{Text(if(foil)"Foil" else "Nonfoil")},enabled=finishes?.containsAll(listOf("foil","nonfoil"))!=false)
                }
            },confirmButton={TextButton(enabled=photo(c.printing)!=null,onClick={
                add(mapOf("side" to if(incoming)"a" else "b","value" to c.printing,"foil" to foil,"external" to !incoming),c)
            }){Text(if(original==null)"Add to trade" else "Use printing")}})
            if(printing)Printings(c.copy(foil=foil),{printing=false},chooseFinish={card,isFoil->
                printing=false
                finishes=card.finishes
                foil=isFoil
                selected=c.copy(printing=card.id).apply{edition=listOfNotNull(card.set_name,card.collector_number).joinToString(" #")}
            })
        }
    }
}

@Composable
internal fun PrintingArt(id:String,name:String,modifier:Modifier){
    var attempt by remember(id){mutableIntStateOf(0)}
    Box(modifier.aspectRatio(.715f).background(Glass,androidx.compose.foundation.shape.RoundedCornerShape(6.dp)),
        contentAlignment=Alignment.Center){
        if(attempt<2 && photo(id)!=null)AsyncImage(photo(id,if(attempt==0)"normal" else "small"),
            name,Modifier.fillMaxSize(),onError={attempt++})
        else Icon(painterResource(R.drawable.web_decks),name,tint=Muted)
    }
}

@Composable
internal fun TradeCardDetails(cache:OfflineCards,item:TradeItem,close:()->Unit,editable:Boolean=false,
                              chooseStock:(()->Unit)?=null,change:((String,Boolean)->Unit)?=null){
    var id by remember(item){mutableStateOf(item.printingId())}
    LaunchedEffect(item){
        if(id==null && !item.set.isNullOrBlank() && !item.cn.isNullOrBlank())try{
            val card=api.related(mapOf("identifiers" to listOf(mapOf("set" to item.set,"collector_number" to item.cn)))).data.singleOrNull()
            if(card?.name==item.name)id=card.id
        }catch(e:kotlinx.coroutines.CancellationException){throw e}
        catch(_:Exception){ /* Offline rules remain available by name. */ }
    }
    val card=remember(item,id){Copy("trade-history",id?:"name:"+item.name,item.name,foil=item.foil).apply{
        edition=listOfNotNull(item.set?.uppercase(),item.cn).joinToString(" #")
    }}
    Details(cache,card,listOf(card),{},deck=false,leaders=false,virtual=false,hasCompanion=false,
        sideboard=false,editable=false,localCount=0,binders=emptyList(),account=null,locate={},change={},
        close=close,add={},adjust={},tradeOptions={info->
            if(editable){
                if(chooseStock!=null)OutlinedButton(onClick=chooseStock){Text("Change printing or finish")}
                else if(change!=null){
                    var selecting by remember{mutableStateOf(false)}
                    var chosen by remember{mutableStateOf<CardData?>(null)}
                    val selected=chosen?:info
                    val printingId=chosen?.id?:id
                    val finishes=selected?.finishes
                    var foil by remember{mutableStateOf(item.foil)}
                    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                        OutlinedButton(onClick={selecting=true}){Text("Change printing")}
                        FilterChip(foil,{foil=!foil},{Text("Foil")},enabled=printingId!=null &&
                            finishes?.containsAll(listOf("foil","nonfoil"))!=false)
                    }
                    if(selecting)Printings(card.copy(printing=printingId.orEmpty(),foil=foil),{selecting=false},chooseFinish={next,isFoil->
                        chosen=next
                        foil=isFoil
                        selecting=false
                    })
                    if(printingId!=null && (printingId!=id || item.foil!=foil)){
                        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                            PrintingArt(printingId,item.name,Modifier.width(50.dp))
                            Text(listOfNotNull(selected?.set_name?:card.edition,selected?.collector_number,
                                if(foil)"Foil" else "Nonfoil").joinToString(" · "),Modifier.weight(1f),fontSize=13.sp)
                            Button(colors=goldButtonColors(),onClick={change(printingId,foil)}){Text("Apply")}
                        }
                    }
                }
            }
        })
}

internal fun Trade.balanceLabel():String {
    if((a+b).any{it.eur==null})return "Price missing"
    val cents=Math.round(a.amount()*100)-Math.round(b.amount()*100)
    return when{
        cents>0 -> "Pay "+(cents/100.0).money()
        cents<0 -> "Get "+(-cents/100.0).money()
        else -> "Even trade"
    }
}

@Composable
internal fun TradeFooter(trade:Trade?,canCancel:Boolean,canConfirm:Boolean,cancel:()->Unit,confirm:()->Unit,
                         cancelLabel:String="Cancel trade",confirmLabel:String?="Confirm trade"){
    HorizontalDivider(color=Foreground.copy(.15f))
    Row(Modifier.fillMaxWidth().padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically){
        Box(Modifier.weight(1f),contentAlignment=Alignment.CenterStart){
            TextButton(enabled=canCancel,onClick=cancel,contentPadding=PaddingValues(horizontal=4.dp),
                colors=ButtonDefaults.textButtonColors(contentColor=IssueRed)){Text(cancelLabel,fontSize=13.sp)}
        }
        if(trade!=null)Text(trade.balanceLabel(),Modifier.weight(.82f),
            textAlign=androidx.compose.ui.text.style.TextAlign.Center,fontWeight=FontWeight.Bold,
            fontSize=13.sp,lineHeight=16.sp)
        Box(Modifier.weight(1f),contentAlignment=Alignment.CenterEnd){
            if(confirmLabel!=null)Button(colors=goldButtonColors(),enabled=canConfirm,onClick=confirm,
                contentPadding=PaddingValues(horizontal=8.dp,vertical=4.dp)){
                Text(confirmLabel,fontSize=13.sp,lineHeight=16.sp,textAlign=androidx.compose.ui.text.style.TextAlign.Center)
            }
        }
    }
}
