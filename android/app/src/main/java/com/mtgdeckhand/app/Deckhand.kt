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

import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.lifecycle.viewmodel.compose.viewModel

private data class Transfer(val card:Copy?=null,val scans:List<Scan> = emptyList()) {
    val label get() = card?.name ?: scans.singleOrNull()?.name ?: "${scans.size} scans"
}

private val pages = listOf("Decks" to Icons.Default.List, "Collection" to Icons.Default.Favorite,
    "Scan" to Icons.Default.AddCircle, "Search" to Icons.Default.Search, "Life" to Icons.Default.Face)

@Composable
fun Deckhand(model: ScanModel = viewModel()) {
    val context = LocalContext.current
    val db = model.library
    val localShelves by remember { db.shelves() }.collectAsStateWithLifecycle(emptyList())
    val localTotals by remember { db.totals() }.collectAsStateWithLifecycle(emptyList())
    val account:AccountModel=viewModel()
    val offlineCards:OfflineCards=viewModel()
    RefreshAccount(account)
    account.consume=model::consume
    val cloud=account.active
    val snapshot=account.snapshot
    val shelves=if(cloud) snapshot.shelves.orEmpty() else localShelves
    val cloudCards=remember(snapshot) { snapshot.cards.orEmpty().groupBy { it.shelf } }
    val totals=if(cloud) remember(cloudCards) {
        cloudCards.map { (id,group) -> Total(id,group.sumOf{it.qty},group.first().printing) }
    } else localTotals
    val scope = rememberCoroutineScope()
    val snack = remember { SnackbarHostState() }
    var tab by rememberSaveable { mutableIntStateOf(2) }
    var preferred by rememberSaveable { mutableStateOf<String?>(null) }
    var location by rememberSaveable { mutableStateOf<String?>(null) }
    val folders=if(cloud) listOf(Shelf("all","All cards"),Shelf("playing","Playing"),Shelf("wants","Wants"),unsorted) else listOf(unsorted)
    val current = (shelves+folders).find { it.id==location }
    var edit by remember { mutableStateOf<Shelf?>(null) }
    var inspect by remember { mutableStateOf<Copy?>(null) }
    var pending by remember { mutableStateOf<Transfer?>(null) }
    var trading by remember(account.email){mutableStateOf(false)}
    if(trading && cloud)TradeWindow(account){trading=false}
    var batch by remember { mutableStateOf<Batch?>(null) }
    var busy by remember { mutableStateOf(false) }
    LaunchedEffect(account.email) {
        location=null
        inspect=null
        pending=null
        edit=null
        batch=null
    }
    LaunchedEffect(account.message) {
        val text=account.message
        if(text.isNotEmpty()){
            snack.currentSnackbarData?.dismiss()
            snack.showSnackbar(text)
            account.message=""
        }
    }
    fun perform(message:String, block:suspend ()->Unit) {
        scope.launch {
            val result = try { block(); message } catch(e:CancellationException) { throw e }
            catch(_:Exception) { "Couldn’t complete that change. Please retry." }
            if(result.isNotEmpty()) snack.showSnackbar(result)
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if(uri!=null) scope.launch {
            busy=true
            try {
                batch=withContext(Dispatchers.IO) { context.contentResolver.openInputStream(uri)!!.use(::readBackup) }
            } catch(_:Exception) { snack.showSnackbar("Choose a Deckhand .bak or .json backup with decks or cards.") }
            finally { busy=false }
        }
    }
    BackHandler(preferred!=null && tab in 2..3) {
        location=preferred
        tab=if(shelves.find { it.id==preferred }?.deck==true) 0 else 1
        preferred=null
    }
    BackHandler(location!=null) { location=null }
    val state=rememberSaveableStateHolder()
    Column(Modifier.fillMaxSize().imePadding()) {
        Box(Modifier.weight(1f)) {
            state.SaveableStateProvider(tab) {
                when(tab) {
                    2 -> Scanner(model) { pending=Transfer(scans=it) }
                    3 -> Discover(offlineCards) { inspect=it }
                    4 -> Life()
                    else -> Column(Modifier.safeDrawingPadding().padding(horizontal=14.dp)) {
                        var ideas by rememberSaveable(current?.id){mutableStateOf(false)}
                        val decks=tab==0
                        if(ideas && current?.deck==true){
                            BackHandler{ideas=false}
                            Header(current.name,"EDHREC · DECK IDEAS"){
                                TextButton(onClick={ideas=false}){Text("Back")}
                            }
                        } else
                        Header(current?.name ?: pages[tab].first,if(current==null) (if(cloud) "ACCOUNT" else "ON THIS DEVICE") else (deckFormats[current.format.lowercase()] ?: current.format).ifBlank{if(current in folders) "COLLECTION" else "BINDER"}) {
                            if(current==null) {
                                if(cloud && !decks) TextButton(onClick={trading=true}){Text("Trade")}
                                if(!cloud) TextButton(enabled=!busy,onClick={picker.launch(arrayOf("*/*"))}) { Text("Import") }
                                FilledTonalButton(enabled=!account.busy && (!cloud || snapshot.rev>=0),onClick={edit=Shelf(name="",format=if(decks) "Commander" else "")}) { Text("New") }
                            } else {
                                if(current !in folders) TextButton(onClick={edit=current}) { Text("Edit") }
                                TextButton(onClick={location=null}) { Text("Back") }
                            }
                        }
                        if(current!=null) {
                            val cards=if(cloud) cloudCards[current.id].orEmpty() else
                                remember(current.id) { db.cards(listOf(current.id)) }.collectAsStateWithLifecycle(emptyList()).value
                            if(ideas && current.deck) {
                                val leaders=cards.filter{it.section=="Commander"}.map{it.name}.take(2)
                                if(leaders.isNotEmpty()) Inspiration(offlineCards,false,leaders,cards,{}, {inspect=it})
                                else Text("Select a commander to see deck ideas.")
                            } else {
                            Row(verticalAlignment=Alignment.CenterVertically) {
                                val count=cards.sumOf { if(!current.deck || it.inDeck()) it.qty else 0 }
                                Text(if(count==1) "1 card" else "$count cards",Modifier.weight(1f),color=Mint)
                                TextButton(onClick={preferred=current.id;tab=3;location=null}) { Text("Search") }
                                TextButton(onClick={preferred=current.id;tab=2;location=null}) { Text("Scan") }
                                TextButton(enabled=cards.isNotEmpty(),onClick={
                                    val list=cards.joinToString("\n") { "${it.qty} ${it.name}" }
                                    context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,list),"Share list"))
                                }) { Text("Share") }
                            }
                            if(current.deck) key(current.id) { DeckTools(current,cards,offlineCards,{ideas=true}){inspect=it} }
                            else key(current.id) {
                                CollectionGrid(current.id,cards,offlineCards,if(cloud) snapshot.tags.orEmpty() else null){inspect=it}
                            }
                            }
                        } else {
                            AccountRow(account)
                            val options=if(decks) shelves.filter{it.deck} else folders+shelves.filterNot{it.deck}
                            if(busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                            LazyColumn(verticalArrangement=Arrangement.spacedBy(10.dp)) {
                                items(options,key={it.id}) { shelf ->
                                    val info=totals.find { it.shelf==shelf.id }
                                    Surface(onClick={location=shelf.id},shape=RoundedCornerShape(18.dp),color=Glass) {
                                        Row(Modifier.fillMaxWidth().padding(10.dp),verticalAlignment=Alignment.CenterVertically) {
                                            AsyncImage(photo(info?.art.orEmpty()),null,Modifier.size(62.dp,87.dp).background(Ink,RoundedCornerShape(8.dp)))
                                            Column(Modifier.weight(1f).padding(14.dp)) {
                                                Text(shelf.name,fontSize=18.sp,fontWeight=FontWeight.Bold)
                                                Text((deckFormats[shelf.format.lowercase()] ?: shelf.format).ifBlank{if(shelf in folders) "Folder" else "Binder"}+"  ·  ${info?.total ?: 0} ${if(info?.total==1) "card" else "cards"}",color=Mint,fontSize=13.sp)
                                            }
                                            Text("›",color=Gold,fontSize=26.sp,modifier=Modifier.padding(10.dp))
                                        }
                                    }
                                }
                                item {
                                    if(cloud) Text("Account library · Changes sync while the app is open.",Modifier.padding(12.dp),fontSize=14.sp,color=Color.LightGray)
                                    else Text("Import a web backup from Account & Sync, or start with New. Changes stay on this phone.",Modifier.padding(12.dp),fontSize=14.sp,color=Color.LightGray)
                                    TextButton(onClick={context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse("https://mtgdeckhand.com/")))}) { Text("Open Deckhand on the web ↗") }
                                }
                            }
                        }
                    }
                }
            }
            SnackbarHost(snack,Modifier.align(Alignment.BottomCenter))
        }
        NavigationBar(containerColor=Color(0xFF1F1C19)) {
            pages.forEachIndexed { index,(label,icon) ->
                NavigationBarItem(selected=tab==index,onClick={tab=index;location=null;preferred=null},
                    icon={Icon(icon,null)},label={Text(label,fontSize=11.sp,maxLines=1)})
            }
        }
    }
    batch?.let { b ->
        AlertDialog(onDismissRequest={batch=null},title={Text("Import local copies?")},
            text={Text("${b.shelves.count{it.deck}} decks, ${b.shelves.count{!it.deck}} binders and ${b.cards.sumOf{it.qty}} cards. Each import creates separate copies. Settings, tags and games stay in the web app.")},
            confirmButton={TextButton(onClick={batch=null;perform("Backup imported"){db.importBackup(b)}}){Text("Import")}},
            dismissButton={TextButton(onClick={batch=null}){Text("Cancel")}})
    }
    edit?.let { s ->
        ShelfDialog(s,cloud,{edit=null},{ updated ->
            edit=null
            if(cloud) {if(s.name.isEmpty()) account.create(updated) else account.rename(updated)} else perform("") { if(s.name.isEmpty()) db.create(updated) else db.rename(updated) }
        },{ edit=null;location=null;if(cloud) account.delete(s) else perform("Removed"){db.delete(s)} })
    }
    inspect?.let { c ->
        Details(offlineCards,c,current?.deck==true,commanderFormat(current?.format.orEmpty()),c.shelf !in listOf("playing","wants"),cloud,
            listOf(unsorted)+shelves.filterNot{it.deck},if(cloud) account else null,
            { updated ->
                if(c.shelf.isEmpty() || c.shelf=="wants") inspect=updated.apply {record=c.record}
                else {
                inspect=null
                if(cloud) account.edit(c,0,updated) else perform("Updated ${c.name}") { db.reclassify(c,updated) }
                }
            },{inspect=null},{ pending=Transfer(card=c);inspect=null },
            { delta ->
                if(cloud) {
                    inspect=null
                    account.edit(c,delta)
                } else {
                val updated=c.copy(qty=c.qty+delta)
                inspect=updated.takeIf{it.qty>0}
                perform("") { if(delta<0) db.subtract(c) else db.add(c.copy(qty=1)) }
                }
            })
    }
    pending?.let { transfer ->
        Destination(transfer,shelves,current?.takeIf{it.deck}?.id?:preferred,account.email,{pending=null}) { target,proxy,foil ->
            pending=null
            if(cloud) {
                val ids=transfer.card?.let { listOf(it.printing) } ?: transfer.scans.map { it.printing }
                account.add(target,ids,proxy,foil,transfer.scans,transfer.card?.shelf=="wants")
            } else perform("Saved to ${target.name}") {
                if(transfer.card!=null) db.add(transfer.card.copy(shelf=target.id,qty=1,section="",foil=foil,proxy=proxy && target.deck))
                else db.move(transfer.scans,target,proxy,foil)
            }
        }
    }
}

@Composable
fun Header(title:String,caption:String="DECKHAND",actions:@Composable RowScope.()->Unit={}) {
    Row(Modifier.fillMaxWidth().padding(vertical=10.dp),verticalAlignment=Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(caption.uppercase(),color=Gold,fontSize=11.sp,letterSpacing=2.sp)
            Text(title,fontSize=23.sp,fontWeight=FontWeight.Bold,maxLines=2)
        }
        actions()
    }
}

@Composable
private fun Destination(transfer:Transfer,shelves:List<Shelf>,preferred:String?,email:String,close:()->Unit,save:(Shelf,Boolean,Boolean)->Unit) {
    val acquiring=transfer.card?.shelf=="wants"
    var foil by remember { mutableStateOf(transfer.card?.foil==true) }
    var proxy by remember { mutableStateOf(false) }
    AlertDialog(onDismissRequest=close,title={Text("Save ${transfer.label} to…")},
        text={Column {
            Text(email.ifEmpty{"On this device"},color=Mint)
            Row(verticalAlignment=Alignment.CenterVertically) {
                Checkbox(foil,{foil=it}); Text("Foil")
                if(!acquiring && shelves.any{it.deck}) { Checkbox(proxy,{proxy=it}); Text("Deck proxy") }
            }
            if(acquiring) Text("Adds one copy and replaces the first matching proxy in a non-virtual deck, if available.")
            if(transfer.scans.isNotEmpty()) Text("Saved cards leave scan history.",fontSize=13.sp)
            LazyColumn(Modifier.heightIn(max=320.dp)) {
                items((listOf(unsorted)+shelves.filterNot{acquiring && it.deck}).sortedByDescending {it.id==preferred}) { s ->
                    TextButton(onClick={save(s,proxy,foil)},modifier=Modifier.fillMaxWidth()) {
                        Text(s.name,Modifier.weight(1f));Text(s.format.ifBlank{"Collection"},color=Color.LightGray,fontSize=12.sp)
                    }
                }
            }
        }},confirmButton={TextButton(onClick=close){Text("Cancel")}})
}

@Composable
private fun ShelfDialog(s:Shelf,cloud:Boolean,close:()->Unit,save:(Shelf)->Unit,delete:()->Unit) {
    var name by remember { mutableStateOf(s.name) }
    var format by remember { mutableStateOf(s.format) }
    var confirm by remember { mutableStateOf(false) }
    val kind=if(s.deck) "deck" else "binder"
    AlertDialog(onDismissRequest=close,title={Text(if(confirm) (if(cloud) "Delete ${s.name}? Owned cards stay in your collection." else "Delete ${s.name} and its cards?") else (if(s.name.isEmpty()) "New " else "Edit ")+kind)},
        text={if(!confirm) Column {
            OutlinedTextField(name,{name=it.take(99)},label={Text("Name")},singleLine=true)
            if(s.deck) Choice("Format",deckFormats.values.toList(),deckFormats[format.lowercase()] ?: format){ label->
                format=deckFormats.entries.first { it.value==label }.key
            }
            if(s.name.isNotEmpty()) TextButton(onClick={confirm=true}){Text("Delete $kind",color=MaterialTheme.colorScheme.error)}
        }},
        confirmButton={TextButton(enabled=name.isNotBlank() && (!s.deck || format.isNotBlank()),onClick={
            if(confirm) delete() else save(s.copy(name=name.trim(),format=format.trim()))
        }){Text(if(confirm) "Delete" else "Save")}},
        dismissButton={TextButton(onClick=close){Text("Cancel")}})
}

