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

private data class ScanTarget(val id:String,val proxy:Boolean,val foil:Boolean)
private data class Transfer(val card:Copy?=null,val scans:List<Scan> = emptyList()) {
    val label get() = card?.name ?: scans.singleOrNull()?.name ?: "${scans.size} scans"
}

private val pages = listOf("Decks" to Icons.Default.List, "Collection" to Icons.Default.Favorite,
    "Scan" to Icons.Default.AddCircle, "Search" to Icons.Default.Search, "Life" to Icons.Default.Face)

@Composable
fun Deckhand(model: ScanModel = viewModel(),screen:Int=0,consumed:()->Unit={}) {
    val context = LocalContext.current
    val db = model.library
    val localShelves by remember { db.shelves() }.collectAsStateWithLifecycle(emptyList())
    val localTotals by remember { db.totals() }.collectAsStateWithLifecycle(emptyList())
    val account:AccountModel=viewModel()
    val offlineCards:OfflineCards=viewModel()
    RefreshAccount(account)
    RememberWants(account)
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
    var tab by rememberSaveable { mutableIntStateOf(context.getSharedPreferences("navigation",0).getInt("start",2).coerceIn(0,4)) }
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
    var seeSpoilers by remember{mutableStateOf(false)}
    LaunchedEffect(screen,account.active,account.busy){
        if(screen==0 || account.busy)return@LaunchedEffect
        tab=screen
        preferred=null;inspect=null;edit=null;pending=null;trading=false
        location=if(screen==1 && account.active)"wants" else null
        seeSpoilers=screen==3
        consumed()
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
    var scanTarget by remember(tab,account.email){mutableStateOf<ScanTarget?>(null)}
    fun saveTransfer(transfer:Transfer,target:Shelf,proxy:Boolean,foil:Boolean) {
        pending=null
        if(cloud) {
            val ids=transfer.card?.let { listOf(it.printing) } ?: transfer.scans.map { it.printing }
            val wants=transfer.card?.shelf=="wants"
            if(wants && target.deck)account.add(unsorted,ids,false,foil,emptyList(),true,target.id)
            else account.add(target,ids,proxy,foil,transfer.scans,wants)
        } else perform("Saved to ${target.name}") {
            if(transfer.card!=null) db.add(transfer.card.copy(shelf=target.id,qty=1,section="",foil=foil,proxy=proxy && target.deck))
            else db.move(transfer.scans,target,proxy,foil)
        }
    }
    var backups by remember { mutableStateOf(false) }
    val backupFile=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")){uri->
        if(uri!=null)perform("Library backup saved"){
            withContext(Dispatchers.IO){
                val cards=if(cloud)snapshot.cards.orEmpty() else db.allCopies()
                requireNotNull(context.contentResolver.openOutputStream(uri)).use{writeLibrary(it,shelves,cards,cloud)}
            }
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
    if(backups)AlertDialog(onDismissRequest={backups=false},title={Text("Library backup")},
        text={Column{
            Text("Save decks, binders and cards as an unencrypted Android JSON file. Keep it private. Restore as new local copies while signed out.")
            TextButton(enabled=!busy && (!cloud || snapshot.rev>=0),onClick={
                backups=false;backupFile.launch("Deckhand-"+java.time.LocalDate.now()+".json")
            }){Text("Save library")}
            if(!cloud)TextButton(enabled=!busy,onClick={backups=false;picker.launch(arrayOf("*/*"))}){Text("Import Android or web backup")}
        }},confirmButton={TextButton(onClick={backups=false}){Text("Close")}})
    var leaveScan by remember { mutableStateOf<(() -> Unit)?>(null) }
    fun navigate(action:()->Unit) {
        if(tab==2 && model.scans.value.isNotEmpty()) leaveScan=action else action()
    }
    leaveScan?.let { leave ->
        AlertDialog(onDismissRequest={leaveScan=null},title={Text("Leave scanner?")},
            text={Text("Scans stay in history. Camera photos will be discarded.")},
            confirmButton={TextButton(onClick={leaveScan=null;leave()}){Text("Leave")}},
            dismissButton={TextButton(onClick={leaveScan=null}){Text("Stay")}})
    }
    BackHandler(tab==2 || preferred!=null && tab==3) {
        navigate {
            if(preferred==null) (context as? android.app.Activity)?.finish()
            else {
                location=preferred
                tab=if(shelves.find { it.id==preferred }?.deck==true) 0 else 1
                preferred=null
            }
        }
    }
    BackHandler(location!=null) { location=null }
    val state=rememberSaveableStateHolder()
    Column(Modifier.fillMaxSize().imePadding()) {
        Box(Modifier.weight(1f).consumeWindowInsets(WindowInsets.navigationBars.only(WindowInsetsSides.Bottom))) {
            state.SaveableStateProvider(tab) {
                when(tab) {
                    2 -> {
                        val inventory=if(cloud)cloudCards["all"].orEmpty() else remember(localShelves){
                            db.cards(localShelves.filterNot{it.deck}.map{it.id}+unsorted.id)
                        }.collectAsStateWithLifecycle(emptyList()).value
                        val owned=remember(inventory){inventory.groupBy{it.name}.mapValues{(_,list)->list.sumOf{it.qty}}}
                        val saved=scanTarget
                        val target=(shelves+unsorted).find{it.id==saved?.id}
                        val label=if(target!=null && saved!=null)listOfNotNull(target.name,
                            if(saved.proxy)"Proxy" else null,if(saved.foil)"Foil" else null).joinToString(" · ") else null
                        Scanner(model,owned,label,{scanTarget=null}) { scans->
                            val transfer=Transfer(scans=scans)
                            if(target!=null && saved!=null)saveTransfer(transfer,target,saved.proxy,saved.foil)
                            else pending=transfer
                        }
                    }
                    3 -> Discover(offlineCards,seeSpoilers,{seeSpoilers=false}) { inspect=it }
                    4 -> Life(account,offlineCards)
                    else -> Column(Modifier.safeDrawingPadding().padding(horizontal=14.dp)) {
                        var ideas by rememberSaveable(current?.id){mutableStateOf(false)}
                        val decks=tab==0
                        var tool by remember(current?.id,account.email){mutableStateOf("")}
                        if(tool.isNotEmpty())BackHandler{tool=if(tool in listOf("News","Formats & bans","Comprehensive rules","Judge"))"Tools" else ""}
                        if(tool in listOf("Tools","News","Formats & bans","Comprehensive rules")){
                            Reference(tool,offlineCards,{inspect=it},{tool=it}){tool=if(tool=="Tools")"" else "Tools"}
                            return@Column
                        }
                        if(tool=="Judge"){
                            Judge(account,offlineCards,{tool="Tools"})
                            return@Column
                        }
                        if(tool=="Draft"){
                            DraftTools{tool=""}
                            return@Column
                        }
                        if(tool=="Lands"){
                            val list=if(current==null)emptyList() else if(cloud)cloudCards[current.id].orEmpty()
                                else remember(current.id){db.cards(listOf(current.id))}.collectAsStateWithLifecycle(emptyList()).value
                            Lands(current,list,offlineCards,snapshot.tags.orEmpty(),{lands->
                                if(current!=null){
                                    tool=""
                                    if(cloud)account.add(current,lands.flatMap{c->List(c.qty){c.printing}},false,false,emptyList())
                                    else perform("Basic lands added"){db.addBatch(lands)}
                                }
                            }){tool=""}
                            return@Column
                        }
                        if(tool=="Import")ImportDeck(offlineCards,cloud,{tool=""}){deck,copies,proxy->
                            tool=""
                            if(cloud)account.importDeck(deck,copies,proxy)
                            else perform("Imported ${deck.name}"){db.importBackup(Batch(listOf(deck),copies))}
                        }
                        if(ideas && current?.deck==true){
                            BackHandler{ideas=false}
                            Header(current.name,"EDHREC · DECK IDEAS"){
                                TextButton(onClick={ideas=false}){Text("Back")}
                            }
                        } else
                        Header(current?.name ?: pages[tab].first,if(current==null) (if(cloud) "ACCOUNT" else "ON THIS DEVICE") else (deckFormats[current.format.lowercase()] ?: current.format).ifBlank{if(current in folders) "COLLECTION" else "BINDER"}) {
                            if(current==null) {
                                if(cloud && !decks) TextButton(onClick={trading=true}){Text("Trade")}
                                if(!cloud || decks) TextButton(enabled=!busy,onClick={backups=true}) { Text("Backup") }
                                FilledTonalButton(enabled=!account.busy && (!cloud || snapshot.rev>=0),onClick={edit=Shelf(name="",format=if(decks) "Commander" else "")}) { Text("New") }
                            } else {
                                if(current !in folders) TextButton(onClick={edit=current}) { Text("Edit") }
                                TextButton(onClick={location=null}) { Text("Back") }
                            }
                        }
                        if(current!=null) {
                            val cards=if(cloud) cloudCards[current.id].orEmpty() else
                                remember(current.id) { db.cards(listOf(current.id)) }.collectAsStateWithLifecycle(emptyList()).value
                            if(tool=="Log") DeckLog(current,{tool=""}){entry,remove->
                                if(cloud)account.log(current,entry,remove)
                                else perform("Game log updated"){
                                    val log=current.playLog.orEmpty()
                                    db.rename(current.copy(playLog=if(remove)log-entry else log+entry))
                                }
                            }
                            if(tool=="Value")CollectionValue(snapshot.trends.orEmpty(),cards){tool=""}
                            if(tool=="Export")ExportDeck(current,cards,account,offlineCards){tool=""}
                            if(ideas && current.deck) {
                                val leaders=cards.filter{it.section=="Commander"}.map{it.name}.take(2)
                                if(leaders.isNotEmpty()) Inspiration(offlineCards,false,leaders,cards,{}, {inspect=it})
                                else Text("Select a commander to see deck ideas.")
                            } else {
                            Row(Modifier.horizontalScroll(rememberScrollState()),verticalAlignment=Alignment.CenterVertically) {
                                val count=cards.sumOf { if(!current.deck || it.inDeck()) it.qty else 0 }
                                Text(if(count==1) "1 card" else "$count cards",color=Mint)
                                if(current.id=="all")TextButton(onClick={tool="Value"}){Text("Value")}
                                TextButton(onClick={preferred=current.id;tab=3;location=null}) { Text("Search") }
                                TextButton(onClick={preferred=current.id;tab=2;location=null}) { Text("Scan") }
                                if(current.deck){
                                    TextButton(onClick={tool="Log"}){Text("Log")}
                                    TextButton(onClick={tool="Lands"}){Text("Lands")}
                                    TextButton(enabled=cards.isNotEmpty(),onClick={tool="Export"}){Text("Share")}
                                }else TextButton(enabled=cards.isNotEmpty(),onClick={
                                    val list=cards.joinToString("\n") { "${it.qty} ${it.name}" }
                                    context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,list),"Share list"))
                                }) { Text("Share") }
                            }
                            if(current.deck) key(current.id) { DeckTools(current,cards,offlineCards,snapshot.tags.orEmpty(),{ideas=true},{selection,action->
                                if(cloud) account.bulk(current,selection,action)
                                else perform("Deck updated"){db.bulk(current.id,selection,action)}
                            }){inspect=it} }
                            else key(current.id) {
                                CollectionGrid(current.id,cards,offlineCards,if(cloud) snapshot.tags.orEmpty() else null){inspect=it}
                            }
                            }
                        } else {
                            if(decks)Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                                TextButton(onClick={tool="Import"}){Text("Import deck")}
                                TextButton(onClick={tool="Lands"}){Text("Lands")}
                                TextButton(onClick={tool="Tools"}){Text("Tools")}
                            }
                            AccountRow(account)
                            val options=if(decks) shelves.filter{it.deck}.sortedByDescending{it.fav} else folders+shelves.filterNot{it.deck}
                            if(busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                            LazyColumn(verticalArrangement=Arrangement.spacedBy(10.dp)) {
                                items(options,key={it.id}) { shelf ->
                                    val info=totals.find { it.shelf==shelf.id }
                                    Surface(onClick={location=shelf.id},shape=RoundedCornerShape(18.dp),color=Glass) {
                                        Row(Modifier.fillMaxWidth().padding(10.dp),verticalAlignment=Alignment.CenterVertically) {
                                            AsyncImage(photo(info?.art.orEmpty()),null,Modifier.size(62.dp,87.dp).background(Ink,RoundedCornerShape(8.dp)))
                                            Column(Modifier.weight(1f).padding(14.dp)) {
                                                Text((if(shelf.fav)"★ " else "")+shelf.name,fontSize=18.sp,fontWeight=FontWeight.Bold)
                                                Text((deckFormats[shelf.format.lowercase()] ?: shelf.format).ifBlank{if(shelf in folders) "Folder" else "Binder"}+(if(shelf.virtual)" · Virtual" else "")+"  ·  ${info?.total ?: 0} ${if(info?.total==1) "card" else "cards"}",color=Mint,fontSize=13.sp)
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
                NavigationBarItem(selected=tab==index,onClick={if(index!=2 || tab!=2)navigate{tab=index;location=null;preferred=null}},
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
        Details(offlineCards,c,current?.deck==true,commanderFormat(current?.format.orEmpty()),current?.virtual==true,current?.companion!=null,c.shelf !in listOf("playing","wants"),cloud,
            listOf(unsorted)+shelves.filterNot{it.deck},if(cloud) account else null,
            { id->inspect=null;preferred=null;tab=if(id.startsWith("deck:"))0 else 1;location=id },
            { updated ->
                if(c.shelf.isEmpty() || c.shelf=="wants") inspect=updated.apply {record=c.record;wantedBy=c.wantedBy}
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
        Destination(transfer,shelves,current?.takeIf{it.deck}?.id?:preferred,account.email,{pending=null}) { target,proxy,foil,repeat ->
            if(repeat)scanTarget=ScanTarget(target.id,proxy,foil)
            saveTransfer(transfer,target,proxy,foil)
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
private fun Destination(transfer:Transfer,shelves:List<Shelf>,preferred:String?,email:String,close:()->Unit,save:(Shelf,Boolean,Boolean,Boolean)->Unit) {
    var repeat by remember{mutableStateOf(false)}
    val acquiring=transfer.card?.shelf=="wants"
    val wantedBy=transfer.card?.wantedBy.orEmpty()
    val eligible=shelves.filter{it.deck && !it.virtual && it.id in wantedBy}
    val choices=if(acquiring)eligible+unsorted+shelves.filterNot{it.deck}
        else (listOf(unsorted)+shelves).sortedByDescending{it.id==preferred}
    var foil by remember { mutableStateOf(transfer.card?.foil==true) }
    var proxy by remember { mutableStateOf(false) }
    AlertDialog(onDismissRequest=close,title={Text("Save ${transfer.label} to…")},
        text={Column {
            Text(email.ifEmpty{"On this device"},color=Mint)
            Row(verticalAlignment=Alignment.CenterVertically) {
                Checkbox(foil,{foil=it}); Text("Foil")
                if(!acquiring && shelves.any{it.deck}) { Checkbox(proxy,{proxy=it}); Text("Deck proxy") }
            }
            if(eligible.isNotEmpty()) Text("Choose a deck to replace one proxy, or store the card separately.",fontSize=13.sp)
            if(transfer.scans.isNotEmpty()) Row(verticalAlignment=Alignment.CenterVertically){
                Checkbox(repeat,{repeat=it})
                Text("Reuse destination and options this session",fontSize=13.sp)
            }
            LazyColumn(Modifier.heightIn(max=320.dp)) {
                items(choices) { s ->
                    TextButton(onClick={save(s,s.deck && (proxy || s.virtual),foil && !s.virtual && !(s.deck && proxy),repeat)},modifier=Modifier.fillMaxWidth()) {
                        Text(s.name,Modifier.weight(1f));Text(if(acquiring && s.deck)"Replace proxy" else if(s.virtual)"Virtual" else s.format.ifBlank{"Collection"},color=Color.LightGray,fontSize=12.sp)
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
    var description by remember{mutableStateOf(s.description.orEmpty())}
    var favorite by remember{mutableStateOf(s.fav)}
    var virtual by remember{mutableStateOf(s.virtual)}
    var rules by remember{mutableStateOf(s.houseRules.orEmpty())}
    var converting by remember{mutableStateOf(false)}
    val kind=if(s.deck) "deck" else "binder"
    AlertDialog(onDismissRequest=close,title={Text(if(confirm) (if(cloud) "Delete ${s.name}? Owned cards stay in your collection." else "Delete ${s.name} and its cards?") else (if(s.name.isEmpty()) "New " else "Edit ")+kind)},
        text={if(!confirm && converting) Text("All cards become proxies. Existing collection copies stay in your collection. Switching back keeps the proxies until you replace them.")
        else if(!confirm) Column(Modifier.verticalScroll(rememberScrollState())) {
            OutlinedTextField(name,{name=it.take(99)},label={Text("Name")},singleLine=true)
            if(s.deck) Choice("Format",deckFormats.values.toList(),deckFormats[format.lowercase()] ?: format){ label->
                format=deckFormats.entries.first { it.value==label }.key
            }
            if(s.deck){
                @Composable fun option(label:String,enabled:Boolean,toggle:(Boolean)->Unit){
                    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                        Checkbox(enabled,toggle)
                        Text(label)
                    }
                }
                OutlinedTextField(description,{description=it.take(10000)},label={Text("Description")},maxLines=5)
                option("Favorite",favorite){favorite=it}
                option("Virtual deck · proxies only",virtual){virtual=it}
                Text("House rules",color=Gold)
                for((id,label) in listOf("allowBannedDeckCards" to "Allow banned cards",
                    "allowIllegalDeckCards" to "Allow cards outside the format",
                    "allowCommanderHybridColors" to "Allow matching hybrid colors",
                    "enableCommanderSideboards" to "Enable Commander sideboard")){
                    if(commanderFormat(format) || !id.contains("Commander"))
                        option(label,rules[id]==true){rules=if(it)rules+(id to true) else rules-id}
                }
            }
            if(s.name.isNotEmpty()) TextButton(onClick={confirm=true}){Text("Delete $kind",color=MaterialTheme.colorScheme.error)}
        }},
        confirmButton={TextButton(enabled=name.isNotBlank() && (!s.deck || format.isNotBlank()),onClick={
            if(confirm) delete()
            else if(!converting && virtual && !s.virtual && s.name.isNotEmpty()) converting=true
            else save(s.copy(name=name.trim(),format=format.trim(),fav=favorite,virtual=virtual,houseRules=rules,description=description))
        }){Text(if(confirm) "Delete" else if(converting)"Convert" else "Save")}},
        dismissButton={TextButton(onClick=close){Text("Cancel")}})
}

