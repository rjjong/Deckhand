package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.rotate
import androidx.compose.foundation.shape.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import kotlinx.coroutines.delay
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.activity.compose.BackHandler
import coil.compose.AsyncImage
import java.text.DateFormat
import java.util.Date

data class TradeItem(val name:String,val set:String?,val cn:String?,val foil:Boolean,
    val qty:Int,val eur:Double?,val img:String?,val record:String?=null)
data class TradeKey(val set:String,val cn:String,val foil:Boolean)
data class TradeQuote(val eur:Double?,val date:String?)
data class TradeQuotes(val quotes:List<TradeQuote?>)
private fun TradeItem.key()=TradeKey(set.orEmpty().lowercase(),cn.orEmpty(),foil)
data class Trade(val a:List<TradeItem>,val b:List<TradeItem>,val partnerName:String?,
    val at:Long=0,val history:List<Trade>?=null)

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
private fun Double.money()="€%.2f".format(this)

@Composable
private fun TradeSummary(trade:Trade,edit:((String,Int,Int)->Unit)?=null){
    val incomplete=(trade.a+trade.b).any{it.eur==null}
    val difference=trade.a.amount()-trade.b.amount()
    if(edit==null || incomplete)Text(if(incomplete)"Some prices unavailable" else "Receive − give  ·  ${difference.money()}",color=Gold)
    for((side,cards) in listOf("a" to trade.a,"b" to trade.b)){
        val label=if(side=="a")"Receive" else "Give"
        Frame("$label · ${cards.sumOf{it.qty}} · ${cards.amount().money()}"){
        cards.forEachIndexed{i,c->
            Row(Modifier.fillMaxWidth().padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically){
                AsyncImage(c.img,null,Modifier.width(40.dp).aspectRatio(.715f))
                Column(Modifier.weight(1f).padding(horizontal=8.dp)){
                    Text("${c.qty} × ${c.name}")
                    Text(listOfNotNull(c.set?.uppercase(),c.cn,"Foil".takeIf{c.foil},c.eur?.money()).joinToString(" · "),color=Mint,fontSize=12.sp)
                }
                if(edit!=null)for(delta in listOf(-1,1)){
                    IconButton(onClick={edit(side,i,delta)}){Text(if(delta==1)"+" else "−",fontSize=22.sp)}
                }
            }
        }
        }
    }
}

@Composable
fun TradeWindow(account:AccountModel,cache:OfflineCards,close:()->Unit){
    val raw=account.tradePreview?:account.snapshot.trade
    val quotes=remember{mutableStateMapOf<TradeKey,TradeQuote>()}
    val keys=account.snapshot.trade?.run{(a+b).map{it.key()}.distinct().filter{it.set.isNotBlank() && it.cn.isNotBlank()}}
    LaunchedEffect(keys,account.offline){
        if(!account.offline)for(batch in keys.orEmpty().filterNot{it in quotes}.chunked(75)){
            try{
                batch.zip(api.tradePrices(mapOf("items" to batch)).quotes).forEach{(key,q)->if(q!=null)quotes[key]=q}
            }catch(e:kotlinx.coroutines.CancellationException){throw e}
            catch(_:Exception){ /* Retain saved estimates when offline. */ }
        }
    }
    fun priced(c:TradeItem)=quotes[c.key()]?.let{c.copy(eur=it.eur)}?:c
    val draft=raw?.copy(a=raw.a.map(::priced),b=raw.b.map(::priced))
    var reviewed by remember{mutableStateOf<List<Double?>>(emptyList())}
    var replacement by remember(account.snapshot.rev){mutableStateOf<Int?>(null)}
    var picker by remember{mutableStateOf("")}
    var naming by remember{mutableStateOf(false)}
    var history by remember { mutableStateOf(false) }
    var selected by remember(history,account.snapshot.rev){mutableStateOf<Int?>(null)}
    fun back(){if(picker.isNotEmpty()){picker="";replacement=null} else if(selected!=null)selected=null else if(history)history=false else close()}
    var prompt by remember(account.snapshot.rev) { mutableStateOf("") }
    var partner by remember(draft?.partnerName){ mutableStateOf(draft?.partnerName.orEmpty()) }
    val ready=!account.busy && account.pending.isEmpty() && !account.offline
    BackHandler{back()}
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
            MobileBar(if(history)"Trade history" else "Trade",::back){
                if(!history)IconButton(onClick={history=true}){
                    Icon(androidx.compose.ui.res.painterResource(R.drawable.web_history),"History",tint=Gold)
                }else IconButton(enabled=ready && !draft?.history.isNullOrEmpty(),onClick={prompt="historyClear"}){
                    Icon(painterResource(R.drawable.web_trash),"Clear history",tint=if(draft?.history.isNullOrEmpty())Muted else Gold)
                }
            }
            if(!history && draft!=null){
                val active=ready && (draft.a.isNotEmpty() || draft.b.isNotEmpty())
                val diff=draft.a.amount()-draft.b.amount()
                val missing=(draft.a+draft.b).any{it.eur==null}
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                    TextButton(enabled=active,onClick={reviewed=(draft.a+draft.b).map{it.eur};prompt="confirm"},contentPadding=PaddingValues(3.dp)){
                        Icon(Icons.Default.Check,null,Modifier.size(18.dp))
                        Text(" Confirm trade",fontSize=13.sp)
                    }
                    IconButton(enabled=active,onClick={prompt="clear"},modifier=Modifier.size(38.dp)){
                        Icon(painterResource(R.drawable.web_trash),"Clear trade",Modifier.size(19.dp))
                    }
                    Spacer(Modifier.weight(1f))
                    Text(when{
                        missing->"Price missing"
                        kotlin.math.abs(diff)<.005->"Even trade"
                        diff>0->"I add "+diff.money()
                        else->(draft.partnerName.orEmpty().ifBlank{"They"})+" add "+(-diff).money()
                    },fontWeight=FontWeight.Bold,fontSize=13.sp,lineHeight=16.sp,maxLines=2,overflow=TextOverflow.Ellipsis)
                }
                HorizontalDivider(color=Foreground.copy(.13f),thickness=.5.dp)
            }
            if(account.busy && account.tradePreview==null)LinearProgressIndicator(Modifier.fillMaxWidth())
            if(account.message.isNotBlank())Text(account.message,color=Gold)
            if(!account.busy && (account.offline || draft==null))TextButton(onClick=account::refresh){Text("Refresh")}
        }){inset->
            Column(Modifier.fillMaxSize()){
                if(draft==null)Text("Refresh your account library to load trades.",Modifier.padding(top=inset))
                else if(history){
                    if(draft.history.isNullOrEmpty())Text("No previous trades.",Modifier.padding(top=inset))
                    val entries=draft.history.orEmpty()
                    val chosen=selected?.let{entries.getOrNull(it)}
                    if(prompt=="historyClear" || prompt=="historyRemove" && chosen!=null){
                        val clear=prompt=="historyClear"
                        AlertDialog(onDismissRequest={prompt=""},
                            title={Text(if(clear)"Clear all trade history?" else "Delete selected trade?")},
                            text={Text("Your collection quantities will stay unchanged.")},
                            confirmButton={TextButton(enabled=ready,onClick={
                                if(clear)account.trade("historyClear")
                                else account.trade("historyRemove",mapOf("index" to requireNotNull(selected),"at" to requireNotNull(chosen).at))
                                prompt=""
                            }){Text(if(clear)"Clear all" else "Delete")}},
                            dismissButton={TextButton(onClick={prompt=""}){Text("Cancel")}})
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
                                                Text(trade.partnerName.orEmpty().ifBlank{"Other person"},fontWeight=FontWeight.Bold)
                                                Text(DateFormat.getDateInstance().format(Date(trade.at)),color=Muted,fontSize=12.sp)
                                            }
                                            if(picked)Icon(Icons.Default.Check,"Selected",tint=Gold)
                                            else Icon(Icons.Default.KeyboardArrowDown,if(expanded)"Collapse" else "Expand",
                                                Modifier.rotate(if(expanded)180f else 0f))
                                        }
                                        if(expanded)key(trade.at,account.snapshot.rev){
                                            var name by remember{mutableStateOf(trade.partnerName.orEmpty())}
                                            Column(Modifier.fillMaxWidth().background(androidx.compose.ui.graphics.Color.Black.copy(.10f)).padding(12.dp)){
                                                OutlinedTextField(name,{name=it.take(99)},Modifier.fillMaxWidth(),singleLine=true,
                                                    label={Text("Trader")},trailingIcon={
                                                        if(name!=trade.partnerName.orEmpty())TextButton(enabled=ready,onClick={
                                                            account.trade("historyName",mapOf("index" to index,"at" to trade.at,"name" to name))
                                                        }){Text("Save")}
                                                    })
                                                TradeSummary(trade)
                                            }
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
                        {partner=draft.partnerName.orEmpty();naming=true},{picker="a"},{replacement=it;picker="a"}){i,d->
                        account.trade("adjust",mapOf("side" to "a","index" to i,"delta" to d))
                    }}
                    item{TradeSide(draft.b,false,"Me",ready,{},{picker="b"},{replacement=it;picker="b"}){i,d->
                        account.trade("adjust",mapOf("side" to "b","index" to i,"delta" to d))
                    }}
                    if(!keys.isNullOrEmpty())item{
                        val dates=keys.mapNotNull{quotes[it]?.date}
                        Text(when{
                            dates.isEmpty()->"Estimated prices"
                            else->"Cardmarket Price Trend · "+dates.minOrNull()+
                                if(dates.size<keys.size)" · Some estimates or missing prices" else ""
                        },Modifier.padding(10.dp),fontSize=12.sp,color=Muted)
                    }
                    if(!ready && !account.busy)item{Text("Sync your library before editing this trade.")}
                }
            }
        }
        if(naming)AlertDialog(onDismissRequest={naming=false},title={Text("Trading with")},
            text={OutlinedTextField(partner,{partner=it.take(99)},singleLine=true,label={Text("Name")})},
            confirmButton={TextButton(enabled=ready,onClick={
                account.trade("name",mapOf("name" to partner));naming=false
            }){Text("Save")}},dismissButton={TextButton(onClick={naming=false}){Text("Cancel")}})
    }
    key(account.snapshot.rev){
        if(prompt=="confirm" || prompt=="clear"){
            val confirm=prompt=="confirm"
            AlertDialog(onDismissRequest={prompt=""},title={Text(if(confirm)"Complete trade?" else "Clear this draft?")},
                text={Text(if(confirm)"Remove the cards you give from your collection and add received cards to Unsorted." else "Your collection and trade history will stay unchanged.")},
                confirmButton={Button(enabled=ready,onClick={account.trade(prompt,if(confirm)mapOf("reviewedPrices" to reviewed) else emptyMap());prompt=""}){Text(if(confirm)"Confirm" else "Clear")}},
                dismissButton={TextButton(onClick={prompt=""}){Text("Cancel")}})
        }
    }
}

@Composable
internal fun TradeSide(cards:List<TradeItem>,incoming:Boolean,name:String,ready:Boolean,
                      rename:()->Unit,add:()->Unit,change:(Int)->Unit,adjust:(Int,Int)->Unit){
    Frame{
        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
            Icon(painterResource(if(incoming)R.drawable.web_imp else R.drawable.web_export),null,Modifier.size(22.dp),tint=Gold)
            Column(Modifier.weight(1f).padding(horizontal=8.dp).clickable(enabled=incoming && ready,onClick=rename)){
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text(name,Modifier.weight(1f,false),maxLines=1,overflow=TextOverflow.Ellipsis,fontWeight=FontWeight.Bold)
                    if(incoming)Icon(painterResource(R.drawable.web_edit),"Edit trading partner",Modifier.padding(start=5.dp).size(16.dp),tint=Gold)
                }
                Text(if(incoming)"Cards you receive" else "Cards you give",fontSize=12.sp,color=Muted)
            }
            Text(cards.amount().money(),fontWeight=FontWeight.Bold)
        }
        HorizontalDivider(color=Accent.copy(.36f))
        cards.forEachIndexed{i,c->
            Row(Modifier.fillMaxWidth().padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically){
                AsyncImage(c.img,null,Modifier.width(42.dp).aspectRatio(.715f))
                Column(Modifier.weight(1f).padding(horizontal=7.dp)){
                    Text(c.name,fontSize=14.sp,lineHeight=17.sp,fontWeight=FontWeight.SemiBold)
                    Text(listOfNotNull(c.set?.uppercase(),c.cn,"Foil".takeIf{c.foil}).joinToString(" "),fontSize=11.sp,color=Muted)
                    Text(c.eur?.let{(it*c.qty).money()}?:"—",fontSize=12.sp)
                    Text("Change printing",Modifier.clickable(enabled=ready){change(i)}.padding(vertical=6.dp),color=Gold,fontSize=13.sp)
                }
                IconButton(modifier=Modifier.size(36.dp),enabled=ready,onClick={adjust(i,-1)}){Text("−",fontSize=22.sp)}
                Text(c.qty.toString())
                IconButton(modifier=Modifier.size(36.dp),enabled=ready,onClick={adjust(i,1)}){Text("+",fontSize=22.sp)}
            }
        }
        HubRow(R.drawable.web_plus,"Add card",if(incoming)"Search or choose from Wants" else "Choose from collection"){if(ready)add()}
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
    if(incoming && original!=null && selected==null){
        Printings(Copy("","",original.name),close,{card->
            finishes=card.finishes
            foil=if(card.finishes?.contains("nonfoil")==false)true else original.foil && card.finishes?.contains("foil")!=false
            selected=Copy("",card.id,card.name).apply{edition=listOfNotNull(card.set_name,card.collector_number).joinToString(" #")}
        }){}
        return
    }
    val sources=remember(snapshot,incoming,replacement){
        val used=snapshot.cards.orEmpty().filter{it.shelf=="playing"}.associate{it.record to it.qty}
        val reserved=snapshot.trade?.b.orEmpty().filterIndexed{i,_->i!=replacement}.groupBy{it.record}

        snapshot.cards.orEmpty().filter{
            if(incoming)it.shelf=="wants" else it.shelf=="all" && !it.inUse && it.record!=null &&
                (original==null || original.name.equals(it.name,true)) &&
                it.qty-(used[it.record]?:0)-reserved[it.record].orEmpty().sumOf{c->c.qty}>=(original?.qty?:1)
        }
    }
    val results by produceState<List<Copy>>(emptyList(),term,wants,sources,cache.edition){
        value=emptyList()
        val q=term.trim()
        if(!incoming || wants)value=kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default){
            sources.filter{it.name.contains(q,true)}.sortedBy{it.name}
        }
        else if(q.isNotBlank()){
            delay(180)
            value=cache.dao.find(q.lowercase(),0).filterNot{it.type.contains("Basic Land")}.map{
                Copy("",it.id,it.name).apply{edition=it.edition+" #"+it.number;eur=it.eur}
            }
        }
    }
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal=8.dp)){
        MobileBar(if(original!=null)"Change printing" else if(incoming)"Receive cards" else "Give cards",close)
        Spacer(Modifier.height(SearchGap))
        if(original!=null)Text(original.name) else SearchPill(term,{term=it},"Card name…"){}
        if(incoming && original==null)Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
            FilterChip(!wants,{wants=false},{Text("Search")})
            FilterChip(wants,{wants=true},{Text("Wants")})
        }
        if(results.isEmpty())Text(when{
            !incoming->"No spare copies match."
            wants->"No matching Wants."
            term.isBlank()->"Enter a card name."
            else->"No matches."
        },Modifier.padding(12.dp),color=Muted)
        Spacer(Modifier.height(10.dp))
        LazyColumn(Modifier.fillMaxWidth().weight(1f),contentPadding=PaddingValues(bottom=12.dp)){
            items(results){c->
                Row(Modifier.fillMaxWidth().clickable{
                    if(incoming){selected=c;foil=c.foil;finishes=null}
                    else add(mapOf("side" to "b","target" to requireNotNull(c.record)),c)
                }.padding(vertical=7.dp),verticalAlignment=Alignment.CenterVertically){
                    PrintingArt(c.printing,c.name,Modifier.width(44.dp))
                    Column(Modifier.weight(1f).padding(horizontal=8.dp)){
                        Text(c.name,fontWeight=FontWeight.SemiBold)
                        Text(listOfNotNull(c.edition,c.section.ifBlank{null},"Foil".takeIf{c.foil},c.eur?.money()).joinToString(" · "),color=Muted,fontSize=12.sp)
                        if(!incoming)Text(snapshot.shelves?.find{it.id==c.location}?.name?:"Unsorted",fontSize=12.sp,color=Muted)
                    }
                    Icon(Icons.Default.Add,"Add",tint=Gold)
                }
            }
        }
        selected?.let{c->
            AlertDialog(onDismissRequest={selected=null},title={Text(c.name)},text={
                Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally){
                    PrintingArt(c.printing,c.name,Modifier.width(144.dp).clickable{printing=true})
                    c.edition?.let{Text(it,color=Muted,fontSize=13.sp)}
                    TextButton(onClick={printing=true}){Text("Change printing")}
                    FilterChip(foil,{foil=!foil},{Text(if(foil)"Foil" else "Nonfoil")},enabled=finishes?.containsAll(listOf("foil","nonfoil"))!=false)
                }
            },confirmButton={TextButton(enabled=photo(c.printing)!=null,onClick={
                add(mapOf("side" to "a","value" to c.printing,"foil" to foil),c)
            }){Text(if(original==null)"Add to trade" else "Use printing")}},dismissButton={TextButton(onClick={selected=null}){Text("Cancel")}})
            if(printing)Printings(c,{printing=false},{card->
                finishes=card.finishes
                if(card.finishes?.contains("nonfoil")==false)foil=true
                else if(card.finishes?.contains("foil")==false)foil=false
                selected=c.copy(printing=card.id).apply{edition=listOfNotNull(card.set_name,card.collector_number).joinToString(" #")}
            }){printing=false}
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
