package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import coil.compose.AsyncImage
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first

data class TradeInvite(val name:String,val handle:String,val id:String,val incoming:Boolean,val state:String)
data class FriendRoom(val id:String,val revision:Int,val state:String,val incoming:Boolean,val confirmed:Boolean,
    val partnerConfirmed:Boolean,val give:List<TradeItem>,val receive:List<TradeItem>,
    val requested:List<String>?=null,val asked:List<String>?=null)
data class FriendWant(val name:String,val printing:String?,val qty:Int,val foil:Boolean,val available:Boolean)

@Composable
internal fun FriendProfile(account:AccountModel,player:GroupMember,cache:OfflineCards,inspect:(Copy)->Unit,back:()->Unit,open:(ThreadKey)->Unit,
                          trade:()->Unit,remove:()->Unit,directWants:Boolean,now:Long,hasTrade:Boolean){
    var tab by remember(player.handle){mutableStateOf(if(directWants)"Wants" else "")}
    var wants by remember{mutableStateOf<List<FriendWant>?>(null)}
    var search by remember{mutableStateOf("")}
    var failed by remember{mutableStateOf(false)}
    fun up(){if(tab=="" || directWants)back() else tab=""}
    BackHandler{up()}
    when(tab){
        "Wants"->Column(Modifier.statusBarsPadding()){
            MobileBar("Wants · "+player.displayName,::up,linked=true)
            LaunchedEffect(player.handle,failed){
                if(!failed)try{
                    val rows=account.group("wants","handle" to player.handle).wants.orEmpty()
                    val missing=rows.filter{photo(it.printing.orEmpty())==null}.map{it.name.lowercase()}
                    val artwork=missing.chunked(400).flatMap{cache.dao.facts(it)}.associate{it.normalized to it.id}
                    wants=rows.map{if(photo(it.printing.orEmpty())==null)it.copy(printing=artwork[it.name.lowercase()]) else it}
                }catch(e:CancellationException){throw e}catch(_:Exception){failed=true}
            }
            SearchPill(search,{search=it},"Search Wants…"){}
            if(failed)TextButton(onClick={failed=false}){Text("Couldn’t load Wants · Retry")}
            else if(wants==null)Loading()
            else if(wants.isNullOrEmpty())Text("No cards wanted",color=Muted)
            else {
                val spare=remember(wants){wants.orEmpty().filter{it.available}.map{it.name}.toSet()}
                val cards=remember(search,wants){
                    wants.orEmpty().filter{it.name.contains(search,true)}.sortedBy{it.name.lowercase()}.map{
                        Copy("friend-wants",it.printing.orEmpty(),it.name,qty=it.qty,foil=it.foil)
                    }
                }
                Text("✓  Spare copy in your collection",color=Muted,modifier=Modifier.padding(top=6.dp))
                if(cards.isEmpty())Text("No matching cards",color=Muted)
                else CardGrid(cards,spareNames=spare,showPrices=false,open=inspect)
            }
        }
        else->GlassPage(modifier=Modifier.deckBleed(),header={MobileBar("Playgroup",::up)}){inset->
            Box(Modifier.padding(horizontal=8.dp)){
                SharedDeckGrid(listOf(player),
                    banner={FriendBanner(inset,player,now,hasTrade,{tab="Wants"},trade)},
                    footer={TextButton(onClick=remove,modifier=Modifier.fillMaxWidth().padding(vertical=8.dp)){
                        Text("Remove friend",color=IssueRed)
                    }},open=open)
            }
        }
    }
}

@Composable
internal fun FriendTrade(account:AccountModel,cache:OfflineCards,player:GroupMember,invite:TradeInvite?,back:()->Unit,
                         selected:((TradeInvite?)->Unit)?=null,tabs:(@Composable ()->Unit)?=null){
    var room by remember{mutableStateOf<FriendRoom?>(null)}
    var stock by remember{mutableStateOf<List<TradeItem>?>(null)}
    var query by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf("")}
    var confirm by remember{mutableStateOf<Int?>(null)}
    val scope=rememberCoroutineScope()
    suspend fun send(action:String,record:String="",poll:Boolean=false,direction:String="",externalId:String="",foil:Boolean=false){
        if(busy)return
        busy=true
        val current=room
        try{
            val reply=account.group("trade","handle" to player.handle,"action" to action,
                "room" to (current?.id?:invite?.id.orEmpty()),"revision" to (current?.revision?:0).toString(),"record" to record,
                "name" to record,"direction" to direction,"externalId" to externalId,"foil" to foil.toString())
            val next=requireNotNull(reply.room)
            if(!poll || error.startsWith("Offline"))error=""
            if(current?.revision!=next.revision){
                if(confirm!=null)error="Offer changed. Review it before confirming."
                confirm=null
                room=next
                if(current==null && invite==null)selected?.invoke(TradeInvite(player.displayName,player.handle,next.id,next.incoming,next.state))
            }
            if(action=="stock"){stock=reply.stock.orEmpty();query=record}
            if(action=="add" || next.state!="active")stock=null
            if(next.state=="completed" && current?.state!="completed"){
                snapshotFlow{account.busy}.first{!it}
                account.refresh()
            }
            if(current?.state!=next.state){
                account.group("status")
                if(next.state=="cancelled" || next.state=="completed")selected?.invoke(null)
            }
        }catch(e:CancellationException){throw e}catch(e:Exception){
            confirm=null
            error=when((e as? retrofit2.HttpException)?.code()){
                423->"One of you has four open trades. Finish one first."
                409->"Offer changed. Review it before trying again."
                422->"A card is no longer available. Remove it from the offer."
                else->"Offline or trade unavailable. Try again."
            }
        }finally{busy=false}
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
    fun up(){if(stock!=null)stock=null else back()}
    BackHandler{up()}
    MobileBar("Trade · "+player.displayName,::up,linked=tabs!=null || stock!=null)
    if(stock==null)tabs?.invoke()
    if(error.isNotEmpty())Text(error,color=IssueRed)
    val r=room
    if(r==null){
        if(busy)Loading(compact=true)
        else OutlinedButton(onClick={act(start)}){Text("Retry")}
        return
    }
    val inventory=stock
    if(inventory!=null){
        SearchPill(query,{query=it},"Search available cards…"){}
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
                    OutlinedButton(enabled=left>0 && !busy,onClick={act("add",c.record.orEmpty())}){Text("+ · "+left.coerceAtLeast(0))}
                }
            }
        }
        return
    }
    val active=r.state=="active"
    val pending=r.state=="pending"
    val asks=r.asked.orEmpty()
    val requests=r.requested.orEmpty()
    Column(Modifier.fillMaxSize()){
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(8.dp),
            verticalArrangement=Arrangement.spacedBy(10.dp)){
            when(r.state){
                "pending"->Text(if(r.incoming)"Trade request from "+player.displayName else "Waiting for "+player.displayName+" to accept…")
                "active"->{
                    Text(if(r.partnerConfirmed)player.displayName+" confirmed" else "Review both sides before confirming.",color=Muted)
                    OutlinedButton(onClick={act("stock")},enabled=!busy){Text("+ My cards")}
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
            if(active || r.state=="completed"){
                val edit:((String,Int,Int)->Unit)?=if(active) {_,i,d->
                    act(if(d>0)"add" else "remove",r.give[i].record.orEmpty())
                } else null
                TradeSummary(Trade(r.receive,r.give,player.displayName),true,edit)
            }
        }
        if(active || pending){
            HorizontalDivider()
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween,verticalAlignment=Alignment.CenterVertically){
                TextButton(enabled=!busy,onClick={act("cancel")}){Text(if(pending && r.incoming)"Decline" else "Cancel trade",color=IssueRed)}
                if(pending && r.incoming)Button(onClick={act("accept")},enabled=!busy){Text("Accept trade request")}
                if(active)Button(enabled=!busy && asks.isEmpty() && requests.isEmpty() && (r.give.isNotEmpty() || r.receive.isNotEmpty()),onClick={
                    if(r.confirmed)act("withdraw") else confirm=r.revision
                }){Text(if(r.confirmed)"Withdraw confirmation" else "Confirm trade")}
            }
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
            val friends=data?.friends.orEmpty()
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
