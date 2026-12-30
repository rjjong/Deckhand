package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import coil.compose.AsyncImage
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first

data class TradeInvite(val name:String,val handle:String,val id:String,val incoming:Boolean,val state:String,
    val revision:Int=0,val requestedAt:Long?=null,
    val giveCount:Int=0,val receiveCount:Int=0,val differenceCents:Long?=null,val requestedCount:Int=0,val remote:Boolean=false,val requestId:String?=null) {
    fun summary():String {
        val difference=differenceCents?.let{
            val sign=when{it>0->"+";it<0->"−";else->""}
            sign+"€%.2f".format(kotlin.math.abs(it)/100.0)
        }?:"—"
        return "Give $giveCount · Receive $receiveCount · Difference $difference"
    }
}
data class FriendRoom(val id:String,val revision:Int,val state:String,val incoming:Boolean,val confirmed:Boolean,
    val partnerConfirmed:Boolean,val give:List<TradeItem>,val receive:List<TradeItem>,
    val requested:List<String>?=null,val asked:List<String>?=null)
data class FriendWant(val name:String,val printing:String?,val qty:Int,val foil:Boolean,val available:Boolean,val listIds:List<String>?=null)

// Keep the originating friend's offer attached while swiping through their Wants.
internal class FriendWantActions(val label:String,val spare:Set<String>,val offer:(Set<String>)->Unit){
    fun forCard(card:Copy?,close:()->Unit):Pair<String,()->Unit>?{
        if(card==null || card.shelf!="friend-wants" || card.name !in spare)return null
        return label to {close();offer(setOf(card.name))}
    }
}
internal val LocalFriendWantOpen=staticCompositionLocalOf<((Copy,FriendWantActions)->Unit)?>{null}

data class SharedBinder(val id:String,val name:String,val coverId:String?=null,val qty:Int?=null)

@Composable
private fun SharedBinders(account:AccountModel,player:GroupMember,cache:OfflineCards,inspect:(Copy)->Unit,back:()->Unit,trade:(String)->Unit){
    var reply by remember{mutableStateOf<GroupReply?>(null)}
    var failed by remember{mutableStateOf(false)}
    var selected by remember{mutableStateOf<SharedBinder?>(null)}
    val grid=rememberLazyGridState()
    var detail by remember{mutableStateOf<GroupReply?>(null)}
    LaunchedEffect(player.handle,failed,selected){
        if(!failed)try{
            val entry=selected
            if(entry!=null && !player.remote)return@LaunchedEffect
            if(entry==null && reply!=null && !player.remote)return@LaunchedEffect
            val fields=mutableListOf("handle" to player.handle)
            if(player.remote)fields.add("requestId" to requireNotNull(player.requestId))
            if(entry!=null)fields.add("binderId" to entry.id)
            val data=account.group(if(entry==null)"binders" else "binder",*fields.toTypedArray())
            val rows=data.binderCards.orEmpty()
            val missing=rows.filter{photo(it.printing.orEmpty())==null}.map{it.name.lowercase()}.distinct()
            val artwork=missing.chunked(400).flatMap{cache.dao.facts(it)}.associate{it.normalized to it.id}
            val loaded=data.copy(binderCards=rows.map{
                if(photo(it.printing.orEmpty())==null)it.copy(printing=artwork[it.name.lowercase()]) else it
            })
            if(entry==null)reply=loaded else detail=loaded
        }catch(e:CancellationException){throw e}catch(e:Exception){
            if(player.remote && e is retrofit2.HttpException && e.code() in listOf(403,404)){
                reply=null
                detail=null
                selected=null
            }
            failed=true
        }
    }
    val binders=reply?.binders.orEmpty()
    val rows=(if(player.remote)detail else reply)?.binderCards.orEmpty()
    val grouped=remember(rows){rows.groupBy{it.listIds?.firstOrNull()}}
    val binder=selected
    if(binder!=null){
        fun up(){selected=null;detail=null;failed=false}
        BackHandler{up()}
        if(player.remote && detail==null){
            Column(Modifier.statusBarsPadding()){
                MobileBar(binder.name,::up,subtitle=player.displayName)
                if(failed)TextButton(onClick={failed=false}){Text("Couldn’t load binder · Retry")} else Loading()
            }
            return
        }
        val cards=remember(binder,rows){
            (if(binder.id.isEmpty())rows else grouped[binder.id].orEmpty()).map{
                Copy("friend-wants",it.printing.orEmpty(),it.name,qty=it.qty,foil=it.foil)
            }
        }
        CollectionGrid("shared-binders",cards,cache,null,selection=emptySet(),select=null,header={
            MobileBar(binder.name,::up,subtitle=if(detail?.complete==false)"First 2,000 entries" else player.displayName,linked=true){
                if(player.canTrade)HeaderIconButton(onClick={trade(binder.id)}){
                    Icon(painterResource(R.drawable.web_trade),"Request trade",Modifier.size(23.dp))
                }
            }
        },open=inspect)
        return
    }
    Column(Modifier.statusBarsPadding()){
        MobileBar("Binders",back,subtitle=player.displayName)
        when{
            failed->TextButton(onClick={failed=false}){Text("Couldn’t load binders · Retry")}
            reply==null->Loading()
            reply?.unsupported==true->Text("This server doesn’t support shared binders yet.",color=Muted)
            binders.isEmpty()->Text("No shared binders",color=Muted)
            else->LazyVerticalGrid(GridCells.Fixed(2),state=grid,contentPadding=PaddingValues(8.dp),
                horizontalArrangement=Arrangement.spacedBy(10.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                items(if(player.remote)binders else listOf(SharedBinder("","All binders"))+binders,key={it.id}){entry->
                    val cards=if(entry.id.isEmpty())rows else grouped[entry.id].orEmpty()
                    val shelf=Shelf(id=entry.id,name=entry.name,coverId=entry.coverId)
                    val total=Total(entry.id,entry.qty?:cards.sumOf{it.qty},cards.firstNotNullOfOrNull{it.printing}.orEmpty())
                    Artwork(0,shelf,total,true,null,false,open={
                        if(player.remote)reply=null
                        selected=entry
                    },edit={})
                }
            }
        }
    }
}

@Composable
internal fun FriendProfile(account:AccountModel,player:GroupMember,cache:OfflineCards,inspect:(Copy)->Unit,back:()->Unit,open:(ThreadKey)->Unit,
                          trade:(TradeInvite?)->Unit,remove:()->Unit,directWants:Boolean,now:Long,hasTrade:Boolean,own:Boolean,nickname:()->Unit,onProfile:(GroupMember)->Unit,updated:(GroupReply)->Unit){
    var offerFrom by remember(player.handle){mutableStateOf<PeerStart?>(null)}
    offerFrom?.let{start->
        Column(Modifier.fillMaxSize().statusBarsPadding()){
            PeerTrade(account,player,null,{offerFrom=null},{offerFrom=null},null,start)
        }
        return
    }
    var friendsOpen by remember(player.handle){mutableStateOf(false)}
    var friendCount by remember(player.handle,player.friendCount){mutableStateOf(player.friendCount.takeUnless{player.remote})}
    var tab by remember(player.handle){mutableStateOf(if(directWants)"Wants" else "")}
    var wants by remember(player.handle){mutableStateOf<List<FriendWant>?>(null)}
    var lists by remember(player.handle){mutableStateOf(emptyList<WantList>())}
    var listId by remember(player.handle){mutableStateOf<String?>(null)}
    var search by remember(player.handle){mutableStateOf("")}
    var failed by remember{mutableStateOf(false)}
    var art by remember{mutableStateOf(false)}
    var avatar by remember{mutableStateOf(false)}
    var saving by remember{mutableStateOf(false)}
    var artError by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    fun up(){
        if(tab=="" || directWants)back() else {
            wants=null; lists=emptyList(); listId=null; search=""; failed=false
            tab=""
        }
    }
    if(own && art)CoverPicker(Shelf(name="My Profile",coverId=if(avatar)player.avatarId else player.banner),
        account.snapshot.cards.orEmpty()+if(avatar)player.avatarOptions.orEmpty().map{Copy("",it.id,it.name)} else emptyList(),
        {emptyList()},{art=false},avatar){card->
        art=false
        saving=true
        artError=false
        scope.launch{
            try{
                val result=account.group(if(avatar)"profile-avatar" else "profile-art","handle" to player.handle,"printing" to card?.printing.orEmpty())
                onProfile(if(avatar)player.copy(avatar=result.avatar,avatarId=card?.printing) else player.copy(banner=card?.printing))
                tab=""
            }catch(e:CancellationException){throw e}
            catch(_:Exception){artError=true}
            finally{saving=false}
        }
    }
    BackHandler{up()}
    when(tab){
        "Actions"->Column(Modifier.statusBarsPadding()){
            MobileBar("Profile actions",::up,player.displayName)
            if(saving)Loading(compact=true)
            if(artError)Text("Couldn’t save profile changes. Try again.",color=IssueRed)
            ProfileActions(own,friendCount,hasTrade,{friendsOpen=true},{tab="Wants"},{tab="Binders"},{trade(null)},remove,
                art={if(!saving){avatar=false;art=true}},avatar={if(!saving){avatar=true;art=true}},nickname=nickname,remote=player.remote,
                canTrade=player.canTrade,canViewWants=player.canViewWants,sharePeerWants=player.sharePeerWants,sharing={share->
                    if(!saving)scope.launch{
                        saving=true
                        artError=false
                        try{
                            account.group("peer-wants-sharing","enabled" to share.toString())
                            onProfile(player.copy(sharePeerWants=share))
                        }catch(e:CancellationException){throw e}catch(_:Exception){artError=true}
                        finally{saving=false}
                    }
                },hideActivity=player.hideActivity,privacy={hide->
                    if(!saving)scope.launch{
                        saving=true
                        artError=false
                        try{
                            account.group("activity-privacy","hide" to if(hide)"yes" else "no")
                            onProfile(player.copy(hideActivity=hide,activityLabel=null))
                        }catch(e:CancellationException){throw e}catch(_:Exception){artError=true}
                        finally{saving=false}
                    }
                })
        }
        "Binders"->key(player.handle){SharedBinders(account,player,cache,inspect,::up){offerFrom=PeerStart(binder=it)}}
        "Wants"->Column(Modifier.statusBarsPadding()){
            var invite by remember{mutableStateOf<TradeInvite?>(null)}
            MobileBar(tab,::up,subtitle=player.displayName,linked=true)
            var attempt by remember{mutableIntStateOf(0)}
            val offerScope=rememberCoroutineScope()
            LaunchedEffect(player.handle,tab,failed,attempt){
                if(!failed)try{
                    wants=null
                    lists=emptyList()
                    val reply=account.group("wants","handle" to player.handle,"requestId" to player.requestId.orEmpty())
                    invite=reply.trades?.find{it.handle==player.handle}
                    val rows=reply.wants.orEmpty()
                    lists=reply.wantLists.orEmpty()
                    if(lists.none{it.id==listId})listId=null
                    val missing=rows.filter{photo(it.printing.orEmpty())==null}.map{it.name.lowercase()}
                    val artwork=missing.chunked(400).flatMap{cache.dao.facts(it)}.associate{it.normalized to it.id}
                    wants=rows.map{if(photo(it.printing.orEmpty())==null)it.copy(printing=artwork[it.name.lowercase()]) else it}
                }catch(e:CancellationException){throw e}catch(_:Exception){failed=true}
            }
            Box(Modifier.padding(horizontal=6.dp,vertical=12.dp)){
                SearchPill(search,{search=it},"Search $tab…"){}
            }
            if(lists.isNotEmpty()){
                val all="All wants"
                val selected=lists.find{it.id==listId}?.name?:all
                Choice("Want list",listOf(all)+lists.map{it.name},selected){choice->
                    listId=lists.find{it.name==choice}?.id
                }
            }
            if(failed)TextButton(onClick={failed=false}){Text("Couldn’t load $tab · Retry")}
            else if(wants==null)Loading()
            else if(wants.isNullOrEmpty())Text("No cards wanted",color=Muted)
            else {
                val spare=remember(wants){wants.orEmpty().filter{it.available}.map{it.name}.toSet()}
                val cards=remember(search,wants,listId){
                    wants.orEmpty().filter{it.name.contains(search,true) && (listId==null || listId in it.listIds.orEmpty())}.sortedBy{it.name.lowercase()}.map{
                        Copy("friend-wants",it.printing?.takeIf{printing->photo(printing)!=null}?:"name:"+it.name,it.name,qty=it.qty,foil=it.foil)
                    }
                }
                var selected by remember(search,listId){mutableStateOf(emptySet<Copy>())}
                var sending by remember{mutableStateOf(false)}
                var error by remember{mutableStateOf("")}
                val existing=invite
                val accept=existing?.state=="pending" && existing.incoming
                val label=if(accept)"Accept & add to trade" else if(existing==null)"Request trade" else "Add to trade"
                fun offer(names:Set<String>){
                    if(sending || names.isEmpty())return
                    if(player.remote){
                        if(names.size>60){error="Select up to 60 cards for one offer.";return}
                        offerFrom=PeerStart(names=names)
                        return
                    }
                    if(names.size>200){error="Select up to 200 cards for a trade.";return}
                    sending=true
                    error=""
                    offerScope.launch{
                        try{
                            val result=account.group("trade","handle" to player.handle,
                                "action" to if(accept)"accept" else "offer","room" to existing?.id.orEmpty(),
                                "revision" to (existing?.revision?:0).toString(),"offerNames" to names.joinToString("\n"))
                            val room=requireNotNull(result.room)
                            trade(TradeInvite(player.displayName,player.handle,room.id,room.incoming,room.state,room.revision))
                        }catch(e:CancellationException){throw e}
                        catch(e:Exception){
                            if((e as? retrofit2.HttpException)?.code() in listOf(409,422)){
                                android.widget.Toast.makeText(cache.getApplication<android.app.Application>(),
                                    "The trade or available cards changed. Please select again.",android.widget.Toast.LENGTH_LONG).show()
                                wants=null
                                attempt++
                            }else error="Couldn’t update the trade. Try again."
                        }finally{sending=false}
                    }
                }
                val openWant=LocalFriendWantOpen.current
                val want=addToWantsAction()
                BackHandler(selected.isNotEmpty()){selected=emptySet()}
                if(error.isNotEmpty())Text(error,color=IssueRed)
                if(cards.isEmpty())Text("No matching cards",color=Muted)
                else Box(Modifier.fillMaxSize()){
                    CardGrid(cards,spareNames=spare,showPrices=false,deckStyle=false,captions=false,wantedQuantities=true,
                        selection=selected,select=if(own)null else {items->
                            if(!sending)selected=if(selected.containsAll(items))selected-items.toSet() else selected+items
                        },open={card->
                            if(!own && openWant!=null)openWant(card,FriendWantActions(label,spare,::offer))
                            else inspect(card)
                        })
                    if(selected.isNotEmpty() && !sending){
                        val names=selected.map{it.name}.intersect(spare)
                        AddMenu(buildList{
                            add(Triple("Deselect all",R.drawable.web_close,{selected=emptySet()}))
                            if(names.isNotEmpty())add(Triple("$label (${names.size})",R.drawable.web_trade,{offer(names)}))
                            if(want!=null)add(Triple("Add to Wants…",R.drawable.web_heart,{
                                want(selected.toList());selected=emptySet()
                            }))
                        })
                    }
                }
            }
        }
        else->GlassPage(modifier=Modifier.deckBleed(),header={MobileBar(if(own)"My Profile" else "Profile",::up){
            IconButton(onClick={tab="Actions"}){
                Icon(Icons.Default.MoreVert,"Profile actions",tint=androidx.compose.ui.graphics.Color.White)
            }
        }}){inset->
            Box(Modifier.padding(horizontal=8.dp)){
                SharedDeckGrid(account,listOf(player),banner={FriendBanner(inset,it,now)},open=open)
            }
        }
    }
    if(friendsOpen)FriendConnections(player,{friendsOpen=false},{friendCount=it},updated){op,handle,requestId->
        if(requestId!=null)account.group(op,"handle" to handle,"requestId" to requestId)
        else account.group(op,"handle" to handle)
    }
}

@Composable
internal fun FriendTrade(account:AccountModel,cache:OfflineCards,player:GroupMember,invite:TradeInvite?,back:()->Unit,profile:()->Unit,
                         selected:((TradeInvite?)->Unit)?=null,tabs:(@Composable ()->Unit)?=null){
    if(player.remote || player.handle.endsWith("@deckhand")){
        PeerTrade(account,player,invite,back,profile,tabs,selected=selected)
        return
    }
    var room by remember{mutableStateOf<FriendRoom?>(null)}
    var review by remember{mutableStateOf<Pair<TradeItem,Boolean>?>(null)}
    var replacing by remember{mutableStateOf<TradeItem?>(null)}
    var stock by remember{mutableStateOf<List<TradeItem>?>(null)}
    var query by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf("")}
    var confirm by remember{mutableStateOf<Int?>(null)}
    val scope=rememberCoroutineScope()
    var actionNumber by remember{mutableIntStateOf(0)}
    suspend fun send(action:String,record:String="",poll:Boolean=false,direction:String="",externalId:String="",foil:Boolean=false,target:String=""){
        if(busy)return
        // A refresh never disables a button. Drop its response if an edit started meanwhile.
        if(!poll){busy=true;actionNumber++}
        val generation=actionNumber
        val current=room
        try{
            val reply=account.group("trade","handle" to player.handle,"action" to action,
                "room" to (current?.id?:invite?.id.orEmpty()),"revision" to (current?.revision?:0).toString(),"record" to record,
                "name" to record,"direction" to direction,"externalId" to externalId,"foil" to foil.toString(),"target" to target)
            if(generation!=actionNumber)return
            val next=requireNotNull(reply.room)
            if(!poll || error.startsWith("Offline"))error=""
            if(current?.revision!=next.revision){
                if(confirm!=null)error="Offer changed. Review it before confirming."
                confirm=null
                room=next
                if(current==null && invite==null)selected?.invoke(TradeInvite(player.displayName,player.handle,next.id,next.incoming,next.state))
            }
            if(action=="stock"){stock=reply.stock.orEmpty();query=record}
            if(action=="add" || action=="printing" || next.state!="active"){stock=null;replacing=null}
            if(next.state!="active")review=null
            if(next.state=="completed" && current?.state!="completed"){
                snapshotFlow{account.busy}.first{!it}
                account.refresh()
            }
            if(current?.state!=next.state){
                account.group("status")
                if(next.state=="cancelled" || next.state=="completed")selected?.invoke(null)
            }
        }catch(e:CancellationException){throw e}catch(e:Exception){
            if(generation!=actionNumber)return
            if(!poll)confirm=null
            error=when((e as? retrofit2.HttpException)?.code()){
                409->"Offer changed. Review it before trying again."
                422->"A card is no longer available. Remove it from the offer."
                else->"Offline or trade unavailable. Try again."
            }
        }finally{if(!poll)busy=false}
    }
    fun act(action:String,record:String=""){scope.launch{send(action,record)}}
    val start=if(invite==null)"request" else "view"
    val lifecycle=LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(player.handle){
        send(start)
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){
            while(isActive){
                delay(3000)
                if(room?.state in listOf("pending","active"))send("view",poll=true)
            }
        }
    }
    fun up(){if(stock!=null){stock=null;replacing=null}else back()}
    BackHandler{up()}
    val original=replacing
    if(original!=null && stock!=null)MobileBar("Change printing",::up,subtitle=original.name,linked=true)
    else MobileBar("Trade",::up,subtitle=player.displayName,linked=tabs!=null || stock!=null,onSubtitleClick=profile)
    if(stock==null)tabs?.invoke()
    if(error.isNotEmpty())Text(error,color=IssueRed)
    val r=room
    if(r==null){
        if(busy)Loading(compact=true)
        else OutlinedButton(onClick={act(start)}){Text("Retry")}
        return
    }
    review?.let{(item,mine)->
        key(item){
            TradeCardDetails(cache,item,close={review=null},editable=mine && !busy && r.give.contains(item),
                chooseStock=if(!item.external){{
                    review=null
                    scope.launch{send("stock");if(stock!=null)replacing=item}
                }}else null,
                change={id,foil->
                    review=null
                    scope.launch{send("printing",item.record.orEmpty(),externalId=id,foil=foil)}
                })
        }
    }
    val inventory=stock
    if(inventory!=null && original!=null){
        val options=inventory.filter{it.name.equals(original.name,true) && it.qty>=original.qty &&
            r.give.none{offered->offered.record==it.record}}
        if(options.isEmpty())Text("No other printing or finish has enough spare copies.",color=Muted)
        LazyColumn{
            items(options){card->
                Row(Modifier.fillMaxWidth().padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically){
                    AsyncImage(card.img,null,Modifier.width(52.dp).aspectRatio(.715f))
                    Text(listOfNotNull(card.set?.uppercase(),card.cn,card.condition,
                        if(card.foil)"Foil" else "Nonfoil").joinToString(" · "),Modifier.weight(1f).padding(horizontal=8.dp))
                    OutlinedButton(enabled=!busy && r.give.contains(original),onClick={
                        scope.launch{send("printing",original.record.orEmpty(),target=card.record.orEmpty())}
                    }){Text("Use")}
                }
            }
        }
        return
    }
    if(inventory!=null){
        Box(Modifier.fillMaxWidth().padding(horizontal=12.dp,vertical=12.dp)){
            SearchPill(query,{query=it},"Search available cards…"){}
        }
        val matches=inventory.filter{it.name.contains(query.trim(),true) && it.qty>(r.give.find{g->g.record==it.record}?.qty?:0)}
        if(matches.isEmpty() && query.isNotBlank()){
            val outside by produceState<List<OracleRow>>(emptyList(),query){
                value=emptyList()
                delay(180)
                value=cache.dao.find(query.trim().lowercase(),0).filterNot{it.type.contains("Basic Land")}
            }
            Text("Outside your collection · Won’t be deducted",color=Muted)
            LazyColumn{
                items(outside){c->
                    Row(Modifier.fillMaxWidth().padding(6.dp),verticalAlignment=Alignment.CenterVertically){
                        PrintingArt(c.id,c.name,Modifier.width(44.dp))
                        Text(c.name,Modifier.weight(1f).padding(horizontal=8.dp))
                        OutlinedButton(enabled=!busy,onClick={scope.launch{send("add",externalId=c.id)}}){Text("Add")}
                    }
                }
            }
            return
        }
        if(matches.isEmpty())Text("No spare cards. Search by name to add an outside card.",color=Muted)
        LazyColumn{
            items(matches){c->
                Row(Modifier.fillMaxWidth().padding(6.dp),verticalAlignment=Alignment.CenterVertically){
                    AsyncImage(c.img,null,Modifier.width(48.dp).aspectRatio(.715f))
                    Column(Modifier.weight(1f).padding(horizontal=8.dp)){
                        Text(c.name)
                        Text(listOfNotNull(c.set?.uppercase(),c.cn,c.condition,"Foil".takeIf{c.foil}).joinToString(" · "),color=Muted)
                    }
                    val left=c.qty-(r.give.find{it.record==c.record}?.qty?:0)
                    OutlinedButton(enabled=left>0 && !busy,onClick={act("add",c.record.orEmpty())}){Text("Add")}
                }
            }
        }
        return
    }
    val active=r.state=="active"
    val pending=r.state=="pending"
    val asks=r.asked.orEmpty()
    val requests=r.requested.orEmpty()
    val quotes=tradeQuotes((r.receive+r.give).mapNotNull{it.key()}.distinct(),account.offline)
    val draft=Trade(r.receive.map{it.priced(quotes[it.key()])},r.give.map{it.priced(quotes[it.key()])},player.displayName)
    Column(Modifier.fillMaxSize()){
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(top=6.dp),
            verticalArrangement=Arrangement.spacedBy(10.dp)){
            when(r.state){
                "pending"->Text(if(r.incoming)"Trade request from "+player.displayName else "Waiting for "+player.displayName+" to accept…")
                "active"->{
                    if(r.partnerConfirmed)Text(player.displayName+" confirmed",color=Muted)
                }
                "completed"->Text("Trade completed · Both collections updated")
                "cancelled"->Text("Trade cancelled")
            }
            if(active || pending){
                for((direction,names) in listOf("asked" to asks,"requested" to requests)){
                    if(names.isEmpty())continue
                    Frame(if(direction=="asked")player.displayName+" requested" else "You requested"){
                        names.forEach{name->
                            Row(verticalAlignment=Alignment.CenterVertically){
                                Text(name,Modifier.weight(1f))
                                if(active && direction=="asked")
                                    TextButton(enabled=!busy,onClick={act("stock",name)}){Text("Offer")}
                                TextButton(enabled=!busy,onClick={scope.launch{send("dismiss",name,direction=direction)}}){
                                    Text(if(direction=="asked")"Decline" else "Remove")
                                }
                            }
                        }
                    }
                }
            }
            if(active){
                TradeSide(draft.a,true,player.displayName,false,profile,{},{},linked=true,inspect={review=r.receive[it] to false}){_,_->}
                TradeSide(draft.b,false,"Me",!busy,{},{act("stock")},{},linked=true,inspect={review=r.give[it] to true}){i,d->
                    act(if(d>0)"add" else "remove",r.give[i].record.orEmpty())
                }
            }else if(r.state=="completed" || pending && (draft.a.isNotEmpty() || draft.b.isNotEmpty()))TradeSummary(draft)
        }
        if(active || pending){
            val incoming=pending && r.incoming
            TradeFooter(if(active)draft else null,!busy,!busy && (incoming ||
                (active && asks.isEmpty() && requests.isEmpty() && (r.give.isNotEmpty() || r.receive.isNotEmpty()))),
                cancel={act("cancel")},confirm={
                    if(incoming)act("accept") else if(r.confirmed)act("withdraw") else confirm=r.revision
                },cancelLabel=if(incoming)"Decline" else "Cancel trade",
                confirmLabel=when{incoming->"Accept trade request"; pending->null; r.confirmed->"Withdraw confirmation";else->"Confirm trade"})
        }
    }
    if(confirm==r.revision)AlertDialog(onDismissRequest={confirm=null},title={Text("Confirm this offer?")},
        text={Text("Give ${r.give.sumOf{it.qty}} and receive ${r.receive.sumOf{it.qty}}. Both collections change when both players confirm. Editing clears both confirmations.")},
        confirmButton={TextButton(enabled=!busy,onClick={confirm=null;act("confirm")}){Text("Confirm")}},
        dismissButton={TextButton(onClick={confirm=null}){Text("Back")}})
}

@Composable
internal fun TradeFriends(account:AccountModel,close:()->Unit,pick:(GroupMember,TradeInvite?)->Unit){
    var data by remember{mutableStateOf<GroupReply?>(null)}
    var failed by remember{mutableStateOf(false)}
    LaunchedEffect(failed){
        if(!failed)try{data=account.group("list")}
        catch(e:CancellationException){throw e}catch(_:Exception){failed=true}
    }
    AlertDialog(onDismissRequest=close,title={Text("Invite a friend")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            val friends=data?.friends.orEmpty().filter{!it.remote || it.canTrade}
            when{
                failed->TextButton(onClick={failed=false}){Text("Couldn’t load friends · Retry")}
                data==null->Loading()
                friends.isEmpty()->Text("Add a friend in Playgroup to start a shared trade.")
                else->{
                    Text("Each player adds their own cards. Your personal draft stays separate.",color=Muted)
                    friends.forEach{friend->
                        val room=data?.trades?.find{it.handle==friend.handle}
                        OutlinedButton(onClick={pick(friend,room)},modifier=Modifier.fillMaxWidth()){
                            Text(friend.displayName,Modifier.weight(1f))
                            Text(if(room==null)"Invite" else "Open trade")
                        }
                    }
                }
            }
        }
    },confirmButton={TextButton(onClick=close){Text("Cancel")}})
}

/** A notification identifies a room, never an action. Always use the current server revision. */
@Composable
internal fun IncomingTrade(account:AccountModel,requested:String?,consumed:()->Unit,open:(TradeInvite)->Unit){
    val context=androidx.compose.ui.platform.LocalContext.current
    val scope=rememberCoroutineScope()
    val prefs=context.alertPrefs()
    val ignored=remember(account.accountId){mutableStateListOf<String>()}
    val rooms=account.social?.trades.orEmpty()
    val cancellation=account.social?.cancellation
    val dismissed=remember(account.accountId){mutableStateListOf<String>()}
    var forced by remember{mutableStateOf<String?>(null)}
    var responding by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf("")}
    LaunchedEffect(requested){
        if(requested==null)return@LaunchedEffect
        try{
            val status=account.group("status")
            val invite=status.trades.orEmpty().find{it.id==requested}
                ?:status.tradeAlerts?.find{it.room==requested}?.let{
                    TradeInvite(it.name?:"Deckhand player",it.handle,it.room,false,"active",remote=true,requestId=it.requestId)
                }
            when{
                invite==null && account.social?.cancellation?.room!=requested->error="This trade request has expired."
                invite==null->Unit
                invite.remote->{ignored.add(invite.id);open(invite)}
                invite.state=="active"->open(invite)
                invite.incoming->{ignored.remove(requested);forced=requested}
            }
        }catch(e:CancellationException){throw e}
        catch(_:Exception){error="Couldn’t load the trade request. Check your connection."}
        consumed()
    }
    if(cancellation!=null && cancellation.room !in dismissed && !responding){
        fun acknowledge(){
            dismissed.add(cancellation.room)
            context.getSystemService(android.app.NotificationManager::class.java).cancel(cancellation.room,72)
            scope.launch{
                try{
                    account.group("dismiss-trade-cancellation","room" to cancellation.room)
                    account.group("status")
                }catch(e:CancellationException){throw e}catch(_:Exception){ /* Retry on next session. */ }
            }
        }
        AlertDialog(onDismissRequest=::acknowledge,
            title={Text(if(cancellation.declined)"Trade declined" else "Trade cancelled")},
            text={Text(cancellation.name+if(cancellation.declined)" declined your trade request." else " cancelled the trade.")},
            confirmButton={TextButton(onClick=::acknowledge){Text("OK")}})
        return
    }
    if(error.isNotBlank())AlertDialog(onDismissRequest={error=""},title={Text("Trade request")},
        text={Text(error)},confirmButton={TextButton(onClick={error=""}){Text("OK")}})
    if(requested!=null || error.isNotBlank())return
    val incoming=rooms.filter{it.incoming && it.state=="pending" && it.id !in ignored}
    val invite=incoming.find{it.id==forced}?:incoming.firstOrNull{prefs.getBoolean("trades",true)}?:return
    fun dismiss(){
        ignored.add(invite.id)
        forced=null
        context.getSystemService(android.app.NotificationManager::class.java).cancel(invite.id,72)
    }
    if(invite.remote){
        AlertDialog(onDismissRequest=::dismiss,title={Text("Trade request")},
            text={Text(invite.name+" sent a trade offer.")},
            confirmButton={Button(colors=goldButtonColors(),onClick={dismiss();open(invite)}){Text("Review")}},
            dismissButton={TextButton(onClick=::dismiss){Text("Later")}})
        return
    }
    fun respond(accept:Boolean){
        if(responding)return
        responding=true
        scope.launch{
            try{
                val room=requireNotNull(account.group("trade","handle" to invite.handle,"room" to invite.id,
                    "revision" to invite.revision.toString(),"action" to if(accept)"accept" else "cancel").room)
                dismiss()
                if(accept && room.state=="active")open(invite.copy(state=room.state,revision=room.revision))
                try{account.group("status")}catch(e:CancellationException){throw e}catch(_:Exception){}
            }catch(e:CancellationException){throw e}
            catch(_:Exception){
                error="Couldn’t respond. Check whether the invitation is still open."
                try{account.group("status")}catch(e:CancellationException){throw e}catch(_:Exception){}
            }finally{responding=false}
        }
    }
    AlertDialog(onDismissRequest={if(!responding)dismiss()},title={Text("Trade request")},
        text={Text(invite.name+" invited you to trade."+if(invite.requestedCount>0)
            " Accepting adds available requested cards to your offer. You can remove them before confirming." else "")},
        confirmButton={Button(colors=goldButtonColors(),enabled=!responding,onClick={respond(true)}){Text("Accept")}},
        dismissButton={TextButton(enabled=!responding,onClick={respond(false)}){Text("Decline",color=IssueRed)}})
}
