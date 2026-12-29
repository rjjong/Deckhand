package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.google.gson.GsonBuilder
import kotlinx.coroutines.*
import retrofit2.HttpException

data class PeerTradeAlert(val room:String,val stamp:Long,val body:String,val handle:String,val name:String?,val requestId:String)
data class PeerCard(val name:String,val set:String?,val collectorNumber:String?,val scryfallId:String?,
                    val foil:Boolean,val quantity:Int,val needed:Boolean=false){
    fun item()=TradeItem(name,set,collectorNumber,foil,quantity,null,scryfallId)
    fun same(other:PeerCard)=name==other.name && set==other.set && collectorNumber==other.collectorNumber &&
        foil==other.foil && scryfallId==other.scryfallId
}
data class PeerOffer(val tradeId:String,val incoming:Boolean,val state:String,val revision:Int,val counterOf:String?,
    val want:List<PeerCard>,val give:List<PeerCard>,val note:String,val finished:List<String>,val applied:Boolean,
    val sending:String?,val error:String?){
    val outgoing get()=if(incoming)want else give
    val received get()=if(incoming)give else want
    val unlocked get()=state=="accepted" && finished.isEmpty() && sending==null
    val title get()=when(state){
        "open"->if(!incoming)"Offer sent" else if(counterOf!=null)"Counteroffer" else "Incoming offer"
        "accepted"->if(applied)"Waiting for your friend" else "Accepted"
        "done"->"Completed"
        else->state.replaceFirstChar{it.uppercaseChar()}
    }
}
internal data class PeerStart(val binder:String="",val names:Set<String> = emptySet(),val counter:PeerOffer?=null,val match:PeerCard?=null)

private val wireJson=GsonBuilder().serializeNulls().create()
internal fun List<PeerCard>.tradeLines():String=wireJson.toJson(map{
    mapOf("name" to it.name,"set" to it.set,"collectorNumber" to it.collectorNumber,
        "scryfallId" to it.scryfallId,"foil" to it.foil,"quantity" to it.quantity)
})

private fun Throwable.tradeMessage()=when((this as? HttpException)?.code()){
    403,404->"This trade is no longer available."
    409->"Offer changed. Review it before trying again."
    422->"Check the exact printing and available spare copies."
    429->"Too many requests. Try again later."
    400,413->"Check the card list and message length."
    else->"Couldn’t reach the trade service. Please retry."
}

@Composable
private fun PeerLine(card:PeerCard,quotes:Map<TradeKey,TradeQuote>,match:String?=null,
                     action:@Composable RowScope.()->Unit={}){
    Row(Modifier.fillMaxWidth().padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically,
        horizontalArrangement=Arrangement.spacedBy(8.dp)){
        val img=photo(card.scryfallId.orEmpty())
        if(img!=null)AsyncImage(img,null,Modifier.width(42.dp).aspectRatio(.715f).clip(RoundedCornerShape(4.dp)))
        Column(Modifier.weight(1f)){
            Text(card.name,fontWeight=FontWeight.SemiBold,fontSize=14.sp,lineHeight=18.sp)
            val print=listOfNotNull(card.set?.uppercase(),card.collectorNumber?.let{"#$it"},"Foil".takeIf{card.foil}).joinToString(" · ")
            if(print.isNotBlank())Text(print,color=Muted,fontSize=12.sp,lineHeight=16.sp)
            if(match!=null)Text(match,color=Accent,fontSize=12.sp,lineHeight=16.sp)
        }
        Text("×"+card.quantity,fontSize=13.sp)
        Text(quotes[card.item().key()]?.eur?.let{"€%.2f".format(it)}?:"—",fontSize=13.sp,color=Muted)
        action()
    }
    HorizontalDivider(color=Foreground.copy(.1f))
}

@Composable
internal fun PeerTrade(account:AccountModel,player:GroupMember,invite:TradeInvite?,back:()->Unit,
                       profile:()->Unit,tabs:(@Composable ()->Unit)?,start:PeerStart?=null){
    val scope=rememberCoroutineScope()
    var offers by remember{mutableStateOf<List<PeerOffer>?>(null)}
    var editing by remember{mutableStateOf(start)}
    var error by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var confirm by remember{mutableStateOf<PeerOffer?>(null)}
    var revision by remember{mutableIntStateOf(0)}
    val requestId=player.requestId?:invite?.requestId
    suspend fun call(action:String,fields:List<Pair<String,String>> = emptyList())=
        account.group("peer-trade","action" to action,"handle" to player.handle,
            "requestId" to requireNotNull(requestId),*fields.toTypedArray())
    fun update(next:List<PeerOffer>){
        if(offers.orEmpty().any{old->!old.applied && next.any{it.tradeId==old.tradeId && it.applied}})account.refresh()
        offers=next
    }
    fun perform(action:String,t:PeerOffer?,extra:List<Pair<String,String>> = emptyList()){
        if(busy)return
        if(action=="finish" && (account.busy || account.pending.isNotEmpty() || account.offline)){
            error="Sync your collection before finishing the trade."
            account.refresh()
            return
        }
        busy=true
        error=""
        scope.launch{
            try{
                val fields=if(t==null)extra else extra+listOf("room" to t.tradeId,"revision" to t.revision.toString())
                update(requireNotNull(call(action,fields).peerOffers))
                editing=null
                revision++
                account.group("status")
            }catch(e:CancellationException){throw e}
            catch(e:Exception){
                error=e.tradeMessage()
                if(e is HttpException && e.code()==409){editing=null;revision++}
            }finally{busy=false}
        }
    }
    fun up(){if(editing==null || start!=null)back() else {editing=null;error=""}}
    BackHandler{up()}
    MobileBar("Trade",::up,subtitle=player.displayName,linked=tabs!=null,onSubtitleClick=profile)
    if(editing==null)tabs?.invoke()
    if(error.isNotBlank())Text(error,color=IssueRed,modifier=Modifier.padding(vertical=6.dp))
    LaunchedEffect(player.handle,editing,revision,busy){
        if(editing!=null || busy)return@LaunchedEffect
        while(isActive){
            try{
                val reply=call("view")
                ensureActive()
                update(requireNotNull(reply.peerOffers))
            }catch(e:CancellationException){throw e}
            catch(e:Exception){error=e.tradeMessage()}
            delay(7000)
        }
    }
    val draft=editing
    if(draft!=null){
        ComposeOffer(account,draft,busy,{binder->call("catalog",listOf("binder" to binder))}){give,want,note->
            perform(if(draft.counter==null)"propose" else "counter",draft.counter,
                listOf("give" to give.tradeLines(),"want" to want.tradeLines(),"note" to note.trim()))
        }
        return
    }
    val list=offers
    if(list==null){
        if(error.isBlank())Loading() else OutlinedButton(onClick={revision++;error=""}){Text("Retry")}
        return
    }
    val active=list.filter{it.state=="accepted" && !it.applied}
    val incoming=list.filter{it.incoming && it.state=="open"}.map{it.tradeId}
    var matches by remember{mutableStateOf(emptyList<PeerCard>())}
    LaunchedEffect(incoming){
        if(incoming.isNotEmpty())try{
            matches=call("matches").peerCards.orEmpty()
        }catch(e:CancellationException){throw e}
        catch(_:Exception){matches=emptyList()}
    }
    val keys=remember(list,matches){(list.flatMap{it.want+it.give}+matches).mapNotNull{it.item().key()}.distinct()}
    val quotes=tradeQuotes(keys,account.offline)
    fun priced(cards:List<PeerCard>)=cards.map{it.item().let{item->item.priced(quotes[item.key()])}}
    Row(Modifier.fillMaxWidth().padding(vertical=8.dp),verticalAlignment=Alignment.CenterVertically){
        if(active.isNotEmpty()){
            val trade=Trade(priced(active.flatMap{it.received}),priced(active.flatMap{it.outgoing}),player.displayName)
            Text(trade.balanceLabel(),Modifier.weight(1f),fontWeight=FontWeight.Bold)
        }else Spacer(Modifier.weight(1f))
        OutlinedButton(enabled=!busy,onClick={error="";editing=PeerStart()}){Text("New offer")}
    }
    LazyColumn(Modifier.fillMaxSize(),verticalArrangement=Arrangement.spacedBy(10.dp),contentPadding=PaddingValues(bottom=32.dp)){
        if(list.isEmpty())item{Text("Choose cards from shared binders or offer spare cards from your collection.",color=Muted)}
        items(list.sortedByDescending{it.tradeId==invite?.id},key={it.tradeId}){t->
            Frame(t.title){
                if(t.note.isNotBlank())Text(t.note)
                if(t.sending!=null)Text("Sending…",color=Muted)
                if(t.error!=null)Text(when(t.error){
                    "stock"->"Check your spare cards, then retry Finish."
                    "changed"->"The offer changed. Review it again."
                    else->"The other server declined this change."
                },color=IssueRed)
                for(giving in listOf(true,false)){
                    val cards=if(giving)t.outgoing else t.received
                    if(cards.isEmpty())continue
                    CategoryLabel(if(giving)"You give" else "You receive")
                    cards.forEachIndexed{i,c->
                        PeerLine(c,quotes){
                            if(t.unlocked)IconButton(enabled=!busy,onClick={
                                perform("remove",t,listOf("side" to if(giving==t.incoming)"want" else "give","line" to i.toString()))
                            }){Icon(Icons.Default.Close,"Remove "+c.name,tint=IssueRed)}
                        }
                    }
                }
                if(t.sending==null && !t.applied){
                    if(t.finished.isNotEmpty())Text("Your friend has finished.",color=Muted)
                    if(t.state=="open" && t.incoming && t.give.size<60){
                        val options=matches.filter{c->t.give.none{c.same(it)}}.take(4)
                        if(options.isNotEmpty())CategoryLabel("From your Wants")
                        options.forEach{card->
                            PeerLine(card.copy(quantity=1),quotes){
                                IconButton(enabled=!busy,onClick={editing=PeerStart(counter=t,match=card)}){
                                    Icon(Icons.Default.Add,"Counter with "+card.name)
                                }
                            }
                        }
                    }
                    FlowRow(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                        if(t.state=="open" && t.incoming){
                            TextButton(enabled=!busy,onClick={perform("decline",t)}){Text("Decline",color=IssueRed)}
                            OutlinedButton(enabled=!busy,onClick={error="";editing=PeerStart(counter=t)}){Text("Counter")}
                            Button(enabled=!busy,onClick={perform("accept",t)}){Text("Accept")}
                        }else if(t.state=="open"){
                            OutlinedButton(enabled=!busy,onClick={perform("withdraw",t)}){Text("Withdraw")}
                        }else if(t.state=="accepted" || t.state=="done"){
                            if(t.unlocked)TextButton(enabled=!busy,onClick={perform("cancel",t)}){Text("Cancel",color=IssueRed)}
                            Button(enabled=!busy,onClick={confirm=t}){Text("Finish")}
                        }
                    }
                }
            }
        }
    }
    confirm?.let{t->
        AlertDialog(onDismissRequest={confirm=null},title={Text("Finish trade?")},
            text={Text("Exchange these cards in your collection and save the trade to history?")},
            confirmButton={Button(onClick={confirm=null;perform("finish",t)}){Text("Finish")}},
            dismissButton={TextButton(onClick={confirm=null}){Text("Back")}})
    }
}

@Composable
private fun ComposeOffer(account:AccountModel,start:PeerStart,busy:Boolean,load:suspend (String)->GroupReply,
                         send:(List<PeerCard>,List<PeerCard>,String)->Unit){
    var binder by remember{mutableStateOf(start.binder)}
    var stock by remember{mutableStateOf<GroupReply?>(null)}
    var failed by remember{mutableStateOf(false)}
    var query by remember{mutableStateOf("")}
    var note by remember{mutableStateOf("")}
    var mine by remember{mutableStateOf(start.names.isNotEmpty())}
    var prefill by remember{mutableStateOf(true)}
    val give=remember{mutableStateListOf<PeerCard>().apply{addAll(start.counter?.outgoing.orEmpty())}}
    val want=remember{mutableStateListOf<PeerCard>().apply{
        addAll(start.counter?.received.orEmpty())
        start.match?.let{add(it.copy(quantity=1))}
    }}
    LaunchedEffect(binder,failed){
        if(failed)return@LaunchedEffect
        stock=null
        try{
            val data=load(binder)
            if(prefill){
                start.names.take(60).forEach{name->
                    data.tradeStock?.find{it.name==name}?.let{give.add(it.copy(quantity=1))}
                }
                mine=mine || data.peerCards.isNullOrEmpty()
                prefill=false
            }
            stock=data
        }catch(e:CancellationException){throw e}
        catch(_:Exception){failed=true}
    }
    val matches=remember(stock,query,mine){
        (if(mine)stock?.tradeStock else stock?.peerCards).orEmpty().filter{it.name.contains(query.trim(),true)}
            .sortedWith(compareByDescending<PeerCard>{it.needed}.thenBy{it.name}).take(50)
    }
    val quotes=tradeQuotes((give+want+matches).mapNotNull{it.item().key()}.distinct(),account.offline)
    val binders=stock?.tradeBinders.orEmpty()
    val list=if(mine)give else want
    LazyColumn(Modifier.fillMaxSize(),verticalArrangement=Arrangement.spacedBy(6.dp),contentPadding=PaddingValues(bottom=32.dp)){
        item{CategoryLabel(if(start.counter!=null)"Counteroffer" else "New offer")}
        for(giving in listOf(true,false)){
            val lines=if(giving)give else want
            if(lines.isEmpty())continue
            item{CategoryLabel(if(giving)"You give" else "You receive")}
            items(lines.size){i->
                val c=lines[i]
                PeerLine(c,quotes){
                    IconButton(enabled=!busy,onClick={
                        if(c.quantity==1)lines.removeAt(i) else lines[i]=c.copy(quantity=c.quantity-1)
                    }){Text("−",Modifier.semantics{contentDescription="Remove one "+c.name},fontSize=22.sp)}
                }
            }
        }
        item{
            OutlinedTextField(note,{note=it.take(500)},label={Text("Optional message")},maxLines=4,
                modifier=Modifier.fillMaxWidth(),enabled=!busy)
            Button(modifier=Modifier.fillMaxWidth().padding(vertical=6.dp),
                enabled=!busy && (give.isNotEmpty() || want.isNotEmpty()),onClick={send(give.toList(),want.toList(),note)}){
                Text(if(busy)"Sending…" else if(start.counter==null)"Send offer" else "Send counteroffer")
            }
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                for(side in listOf(false,true)){
                    OutlinedButton(onClick={mine=side;query=""},modifier=Modifier.weight(1f),
                        colors=ButtonDefaults.outlinedButtonColors(containerColor=if(mine==side)Accent.copy(.16f) else androidx.compose.ui.graphics.Color.Transparent)){
                        Text(if(side)"You give" else "You receive",color=if(mine==side)Accent else Foreground)
                    }
                }
            }
            if(!mine && binders.isNotEmpty()){
                val names=listOf("Shared binders")+binders.map{it.name}
                Choice("Binder",names,binders.find{it.id==binder}?.name?:names.first()){s->
                    binder=binders.getOrNull(names.indexOf(s)-1)?.id.orEmpty()
                }
            }
            SearchPill(query,{query=it},"Card name…"){}
            if(failed)OutlinedButton(onClick={failed=false}){Text("Couldn’t load cards · Retry")}
            else if(stock==null)Loading(compact=true)
            else{
                if(!mine && stock?.complete==false)Text("Partial list. Choose a binder to see its cards.",color=Muted)
                if(matches.isEmpty())Text(if(mine)"No matching spare cards." else "No matching shared cards.",color=Muted)
            }
        }
        items(matches){card->
            val i=list.indexOfFirst{it.same(card)}
            val existing=list.getOrNull(i)
            val canAdd=if(existing!=null)existing.quantity<card.quantity else list.size<60
            PeerLine(card,quotes,if(card.needed)if(mine)"On their Wants" else "On your Wants" else null){
                IconButton(enabled=!busy && canAdd,onClick={
                    if(existing==null)list.add(card.copy(quantity=1))
                    else list[i]=existing.copy(quantity=existing.quantity+1)
                }){Icon(Icons.Default.Add,"Add "+card.name)}
            }
        }
    }
}
