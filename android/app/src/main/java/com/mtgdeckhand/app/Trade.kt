package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil.compose.AsyncImage
import java.text.DateFormat
import java.util.Date

data class TradeItem(val name:String,val set:String?,val cn:String?,val foil:Boolean,
    val qty:Int,val eur:Double?,val img:String?)
data class Trade(val a:List<TradeItem>,val b:List<TradeItem>,val partnerName:String?,
    val at:Long=0,val history:List<Trade>?=null)

private fun List<TradeItem>.amount()=sumOf{(it.eur?:0.0)*it.qty}
private fun Double.money()="€%.2f".format(this)

@Composable
private fun TradeSummary(trade:Trade,edit:((String,Int,Int)->Unit)?=null){
    val incomplete=(trade.a+trade.b).any{it.eur==null}
    val difference=trade.a.amount()-trade.b.amount()
    Text(if(incomplete)"Some prices unavailable" else "Receive − give  ·  ${difference.money()}",color=Gold)
    for((side,cards) in listOf("a" to trade.a,"b" to trade.b)){
        val label=if(side=="a")"Receive" else "Give"
        Text("$label · ${cards.sumOf{it.qty}} · ${cards.amount().money()}",Modifier.padding(top=14.dp),fontWeight=FontWeight.Bold)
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
        HorizontalDivider()
    }
}

@Composable
fun TradeWindow(account:AccountModel,close:()->Unit){
    val draft=account.snapshot.trade
    var history by remember { mutableStateOf(false) }
    var prompt by remember(account.snapshot.rev) { mutableStateOf("") }
    var partner by remember(draft?.partnerName){ mutableStateOf(draft?.partnerName.orEmpty()) }
    val ready=!account.busy && account.pending.isEmpty() && !account.offline
    Dialog(onDismissRequest=close,properties=DialogProperties(usePlatformDefaultWidth=false)){
        Surface(Modifier.fillMaxSize(),color=Ink){
            Column(Modifier.safeDrawingPadding().imePadding().padding(horizontal=14.dp)){
                Header(if(history)"History" else "Trade","COLLECTION"){
                    TextButton(onClick={history=!history}){Text(if(history)"Trade" else "History")}
                    TextButton(onClick=close){Text("Close")}
                }
                if(account.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
                if(account.message.isNotBlank())Text(account.message,color=Gold)
                if(!account.busy && (account.offline || draft==null))TextButton(onClick=account::refresh){Text("Refresh")}
                if(draft==null)Text("Refresh your account library to load trades.")
                else if(history){
                    if(draft.history.isNullOrEmpty())Text("No previous trades.")
                    if(!draft.history.isNullOrEmpty()){
                        TextButton(enabled=ready,onClick={prompt="historyClear"}){Text("Clear history")}
                        if(prompt=="historyClear") AlertDialog(onDismissRequest={prompt=""},
                            title={Text("Clear trade history?")},text={Text("This leaves collection quantities unchanged.")},
                            confirmButton={TextButton(enabled=ready,onClick={prompt="";account.trade("historyClear")}){Text("Clear")}},
                            dismissButton={TextButton(onClick={prompt=""}){Text("Cancel")}})
                    }
                    LazyColumn { itemsIndexed(draft.history.orEmpty()){ index,trade->
                        var expanded by remember(trade.at){mutableStateOf(false)}
                        TextButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
                            Text(trade.partnerName.orEmpty().ifBlank{"Other person"},Modifier.weight(1f))
                            Text(DateFormat.getDateInstance().format(Date(trade.at)))
                        }
                        if(expanded) key(trade.at,account.snapshot.rev){
                            var name by remember { mutableStateOf(trade.partnerName.orEmpty()) }
                            var remove by remember { mutableStateOf(false) }
                            val target=mapOf("index" to index,"at" to trade.at)
                            OutlinedTextField(name,{name=it.take(99)},Modifier.fillMaxWidth(),singleLine=true,
                                label={Text("Trader")},trailingIcon={
                                    if(name!=trade.partnerName.orEmpty())TextButton(enabled=ready,onClick={
                                        account.trade("historyName",target+("name" to name))
                                    }){Text("Save")}
                                })
                            TradeSummary(trade)
                            TextButton(enabled=ready,onClick={remove=true}){Text("Remove from history")}
                            if(remove) AlertDialog(onDismissRequest={remove=false},
                                title={Text("Remove this trade from history?")},text={Text("This keeps the cards you traded.")},
                                confirmButton={TextButton(enabled=ready,onClick={remove=false;account.trade("historyRemove",target)}){Text("Remove")}},
                                dismissButton={TextButton(onClick={remove=false}){Text("Cancel")}})
                        }
                    } }
                } else Column(Modifier.verticalScroll(rememberScrollState())){
                    OutlinedTextField(partner,{partner=it.take(99)},Modifier.fillMaxWidth(),singleLine=true,
                        label={Text("Trading with")},trailingIcon={
                            if(partner!=draft.partnerName.orEmpty())TextButton(enabled=ready,onClick={
                                account.trade("name",mapOf("name" to partner))
                            }){Text("Save")}
                        })
                    Text("Add cards from Collection to give, or Search and Wants to receive. Prices are saved estimates.",Modifier.padding(vertical=12.dp),fontSize=13.sp)
                    TradeSummary(draft){side,index,delta->
                        if(ready)account.trade("adjust",mapOf("side" to side,"index" to index,"delta" to delta))
                    }
                    if(draft.a.isNotEmpty() || draft.b.isNotEmpty())Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                        TextButton(enabled=ready,onClick={prompt="clear"}){Text("Clear")}
                        Button(enabled=ready && partner==draft.partnerName.orEmpty(),onClick={prompt="confirm"}){Text("Confirm trade")}
                    }
                    if(!ready && !account.busy)Text("Sync your library before editing this trade.")
                }
            }
        }
    }
    key(account.snapshot.rev){
        if(prompt=="confirm" || prompt=="clear"){
            val confirm=prompt=="confirm"
            AlertDialog(onDismissRequest={prompt=""},title={Text(if(confirm)"Complete trade?" else "Clear this draft?")},
                text={Text(if(confirm)"Remove the cards you give from your collection and add received cards to Unsorted." else "Your collection and trade history will stay unchanged.")},
                confirmButton={Button(enabled=ready,onClick={account.trade(prompt);prompt=""}){Text(if(confirm)"Confirm" else "Clear")}},
                dismissButton={TextButton(onClick={prompt=""}){Text("Cancel")}})
        }
    }
}
