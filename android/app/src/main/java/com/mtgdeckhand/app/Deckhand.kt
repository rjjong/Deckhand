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
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.lifecycle.viewmodel.compose.viewModel

private data class ScanTarget(val id:String,val proxy:Boolean,val foil:Boolean)
private data class Transfer(val picks:List<Copy> = emptyList(),val decksOnly:Boolean=false,val card:Copy?=null,val scans:List<Scan> = emptyList()) {
    val label get() = if(picks.isNotEmpty())"${picks.size} cards" else card?.name ?: scans.singleOrNull()?.name ?: "${scans.size} scans"
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Deckhand(model: ScanModel = viewModel(),screen:Int=0,consumed:()->Unit={},sharedId:String?=null,dismissShare:()->Unit={}) {
    val context = LocalContext.current
    val db = model.library
    val localShelves by remember { db.shelves() }.collectAsStateWithLifecycle(emptyList())
    val account:AccountModel=viewModel()
    val offlineCards:OfflineCards=viewModel()
    RefreshAccount(account)
    RememberWants(account)
    account.consume=model::consume
    val cloud=account.active
    var socialPage by remember(account.email){mutableStateOf("")}
    val invitation=sharedId?.takeIf{it.startsWith("invite:")}?.removePrefix("invite:")
    val snapshot=account.displaySnapshot
    val shelves=if(cloud) snapshot.shelves.orEmpty() else localShelves
    val cloudCards=remember(snapshot.cards) { snapshot.cards.orEmpty().groupBy { it.shelf } }
    val collectionIds=remember(localShelves){localShelves.filterNot{it.deck}.map{it.id}+unsorted.id}
    val local=if(cloud)null else remember{db.libraryCards()}.collectAsStateWithLifecycle(null).value
    val groups=if(cloud)cloudCards else {
        remember(local,collectionIds){
            val grouped=local.orEmpty().groupBy{it.shelf}
            grouped+("all" to collectionIds.flatMap{grouped[it].orEmpty()})
        }
    }
    val prices=if(!cloud && local==null)emptyMap() else libraryMetrics(offlineCards,groups,shelves,if(cloud)remember(snapshot.cards,snapshot.shelves,snapshot.tags){snapshot.rev} else -1,snapshot.tags.orEmpty())
    val totals=remember(groups){
        groups.map{(id,list)->Total(id,list.sumOf{it.qty},
            (list.firstOrNull{it.section=="Commander"}?:list.firstOrNull())?.printing.orEmpty())}
    }
    val scope = rememberCoroutineScope()
    val snack = remember { SnackbarHostState() }
    var tab by rememberSaveable { mutableIntStateOf(context.getSharedPreferences("navigation",0).getInt("start",2).coerceIn(0,5)) }
    var scannerOrigin by rememberSaveable{mutableIntStateOf(1)}
    fun openScanner(){if(tab!=2)scannerOrigin=tab;tab=2}
    var preferred by rememberSaveable { mutableStateOf<String?>(null) }
    var location by rememberSaveable { mutableStateOf<String?>(null) }
    val folders=if(cloud) listOf(Shelf("all","All cards"),Shelf("playing","Playing"),Shelf("wants","Wants"),unsorted) else listOf(Shelf("all","All cards"),unsorted)
    val current = (shelves+folders).find { it.id==location }
    var heldAt by remember{mutableStateOf(androidx.compose.ui.unit.IntOffset.Zero)}
    var heldShelfId by remember(tab,account.email){mutableStateOf<String?>(null)}
    var editorMode by remember{mutableStateOf("")}
    var edit by remember { mutableStateOf<Shelf?>(null) }
    var inspect by remember { mutableStateOf<Copy?>(null,referentialEqualityPolicy()) }
    var gallery by remember { mutableStateOf<List<Copy>>(emptyList(),referentialEqualityPolicy()) }
    LaunchedEffect(inspect){if(inspect==null)gallery=emptyList()}
    var pending by remember { mutableStateOf<Transfer?>(null) }
    fun transferCards(items:List<Copy>,deck:Boolean){pending=Transfer(picks=items,decksOnly=deck)}
    var trading by remember(account.email){mutableStateOf(false)}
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
    suspend fun routed(cards:List<Copy>):List<Copy>{
        if(cards.none{it.shelf==unsorted.id} || shelves.none{it.binderSettings?.rules?.active()==true})return cards
        val facts=offlineCards.binderFacts(cards)
        return cards.map{card->if(card.shelf!=unsorted.id)card else card.copy(shelf=shelves.destination(card,facts[card.name.lowercase()]))}
    }
    fun removeCollection(cards:List<Copy>){
        if(cloud)account.removeCollection(cards)
        else perform("Removed from collection"){db.removeCollection(cards)}
    }
    fun addSuggestions(cards:List<Copy>,target:Shelf,board:String,proxy:Boolean=false,foil:Boolean=false){
        if(cards.size>300){perform("Select up to 300 cards"){};return}
        if(cloud)account.add(target,cards.map{it.printing},proxy,foil,emptyList(),board=board)
        else perform("Added to ${target.name}"){
            db.addBatch(routed(cards.map{it.copy(shelf=target.id,section=board,proxy=proxy,foil=foil)}))
        }
    }
    fun saveTransfer(transfer:Transfer,target:Shelf,proxy:Boolean,foil:Boolean) {
        pending=null
        if(transfer.picks.isNotEmpty())return addSuggestions(transfer.picks,target,"",proxy,foil)
        if(cloud) {
            val ids=transfer.card?.let { listOf(it.printing) } ?: transfer.scans.map { it.printing }
            val wants=transfer.card?.shelf=="wants"
            if(wants && target.deck)account.add(unsorted,ids,false,foil,emptyList(),true,target.id)
            else account.add(target,ids,proxy,foil,transfer.scans,wants)
        } else perform("") {
            if(transfer.card!=null) db.addBatch(routed(listOf(transfer.card.copy(shelf=target.id,qty=1,section="",foil=foil,proxy=proxy && target.deck))))
            else {
                val scanned=transfer.scans.map{Copy(target.id,it.printing,it.name,foil=foil)}
                db.move(transfer.scans,target,proxy,foil,routed(scanned).associate{it.printing to it.shelf})
            }
        }
    }
    var backups by remember { mutableStateOf(false) }
    var restoreFrom by remember{mutableStateOf<Uri?>(null)}
    val backupFile=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/gzip")){file->
        if(file!=null){
            backups=false
            busy=true
            scope.launch{
                val message=try{
                    withContext(Dispatchers.IO){
                        val cards=if(cloud)snapshot.cards.orEmpty() else db.allCopies()
                        requireNotNull(context.contentResolver.openOutputStream(file,"wt")).use{
                            writeLibrary(it,shelves,cards,cloud)
                        }
                    }
                    "Library backup saved"
                }catch(e:CancellationException){throw e}
                catch(_:Exception){"Could not save this library."}
                finally{busy=false}
                snack.showSnackbar(message)
            }
        }
    }
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){file->
        if(file!=null)scope.launch{
            try{
                batch=withContext(Dispatchers.IO){
                    requireNotNull(context.contentResolver.openInputStream(file)).buffered().use{
                        it.mark(8)
                        if(isLegacyEncrypted(it))null else {it.reset();readBackup(it)}
                    }
                }
                if(batch==null)restoreFrom=file else backups=false
            }catch(e:CancellationException){throw e}
            catch(_:Exception){backups=false;snack.showSnackbar("Could not read this Deckhand backup.")}
        }
    }
    if(backups)AlertDialog(onDismissRequest={backups=false},title={Text("Library backup")},
        text={Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Save decks, binders and cards in a compressed backup without encryption. Restore creates new local copies.")
            OutlinedButton(onClick={backupFile.launch("Deckhand-"+java.time.LocalDate.now()+".json.gz")},
                enabled=!busy && (!cloud || snapshot.rev>=0),modifier=Modifier.fillMaxWidth()){Text("Save library")}
            OutlinedButton(onClick={picker.launch(arrayOf("*/*"))},enabled=!busy,modifier=Modifier.fillMaxWidth()){Text("Restore")}

        }},confirmButton={TextButton(onClick={backups=false}){Text("Close")}})
    val uri=restoreFrom
    if(uri!=null){
        var password by remember(uri){mutableStateOf("")}

        var error by remember(uri){mutableStateOf("")}
        fun dismiss(){restoreFrom=null}
        AlertDialog(onDismissRequest={if(!busy)dismiss()},title={Text("Restore backup")},
            text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                @Composable fun field(label:String,value:String,change:(String)->Unit){
                    OutlinedTextField(value,change,singleLine=true,enabled=!busy,label={Text(label)},
                        visualTransformation=androidx.compose.ui.text.input.PasswordVisualTransformation(),
                        keyboardOptions=androidx.compose.foundation.text.KeyboardOptions(keyboardType=androidx.compose.ui.text.input.KeyboardType.Password))
                }
                field("Legacy backup password",password){password=it}
                if(busy)LinearProgressIndicator()
                if(error.isNotBlank())Text(error,color=IssueRed)
            }},
            confirmButton={TextButton(enabled=!busy && password.isNotEmpty(),onClick={
                busy=true
                error=""
                val key=password.toCharArray()
                scope.launch{
                    try{
                        val result=withContext(Dispatchers.IO){
                            requireNotNull(context.contentResolver.openInputStream(uri)).use{readLibrary(it,key)}
                        }
                        dismiss()
                        backups=false
                        batch=result
                    }catch(e:CancellationException){throw e}
                    catch(_:Exception){error="Incorrect password or invalid backup."}
                    finally{key.fill(0.toChar());busy=false}
                }
            }){Text("Restore")}},
            dismissButton={TextButton(enabled=!busy,onClick=::dismiss){Text("Cancel")}})
    }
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
            if(preferred==null)tab=scannerOrigin
            else {
                location=preferred
                tab=if(shelves.find { it.id==preferred }?.deck==true) 0 else 1
                preferred=null
            }
        }
    }
    BackHandler(location!=null) { location=null }
    val state=rememberSaveableStateHolder()
    var hub by remember{mutableStateOf("")}
    fun showMenu(){hub="Menu"}
    LaunchedEffect(screen){if(screen!=0)hub=""}
    val gameStore:GameStore?=if(tab==4)viewModel<GameStore>() else null
    LaunchedEffect(sharedId){
        if(sharedId!=null){inspect=null;pending=null;edit=null;trading=false;backups=false}
    }
    val immersive=socialPage.isEmpty() && !trading && sharedId==null && (tab==2 || gameStore?.tableOpen==true && gameStore.games.current!=null) && hub.isEmpty()
    Column(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Brush.verticalGradient(
        listOf(Accent.copy(.055f),androidx.compose.ui.graphics.Color.Transparent,Foreground.copy(.035f)))).imePadding()) {
        Box(Modifier.weight(1f).then(if(immersive)Modifier else Modifier.consumeWindowInsets(WindowInsets.navigationBars.only(WindowInsetsSides.Bottom)))) {
            GroupAlerts(account,snack)
            CompositionLocalProvider(LocalGroup provides GroupNav(account){socialPage=it},LocalGallery provides { gallery=it },LocalDeckImport provides DeckImport(cloud){deck,copies,proxy->
                if(cloud)account.importDeck(deck,copies,proxy)
                else perform("Imported ${deck.name}"){db.importBackup(Batch(listOf(deck),copies))}
                socialPage=""
                if(sharedId!=null)dismissShare()
                hub="";location=null;tab=0
            }){
            if(invitation!=null && !cloud)AccountSheet(account,{},dismissShare)
            else if(cloud && (invitation!=null || socialPage.isNotEmpty()))key(account.email,invitation,socialPage){
                PlaygroupPage(account,offlineCards,socialPage=="folder",invitation,{inspect=it}){
                    socialPage=""
                    if(invitation!=null)dismissShare()
                }
            }else if(sharedId!=null)key(sharedId){
                BackHandler{dismissShare()}
                Column(Modifier.pageInsets().padding(horizontal=8.dp)){
                    SharedPreview(offlineCards,{fetchSharedDeck(sharedId)},dismissShare,{inspect=it})
                }
            }else if(trading && cloud)TradeWindow(account,offlineCards){trading=false}
            else if(hub.isNotEmpty())MobileHub(account,offlineCards,hub,{inspect=it},{backups=true},{trading=true},
                {hub=""})
            else state.SaveableStateProvider(tab) {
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
                        Scanner(model,owned,label,shelves.find{it.deck && it.id==(saved?.id?:preferred)}?.name,{scanTarget=null}) { scans->
                            val transfer=Transfer(scans=scans)
                            if(target!=null && saved!=null)saveTransfer(transfer,target,saved.proxy,saved.foil)
                            else pending=transfer
                        }
                    }
                    3,5 -> Discover(offlineCards,seeSpoilers,{seeSpoilers=false},tab==5,::showMenu,shelves.find{it.deck && it.id==preferred}?.name,{items,decksOnly->pending=Transfer(picks=items,decksOnly=decksOnly)}) { inspect=it }
                    4 -> Life(account,offlineCards,::showMenu,requireNotNull(gameStore))
                    else -> Column(Modifier.pageInsets().padding(horizontal=8.dp)) {
                        val decks=tab==0
                        var tool by remember(current?.id,account.email){mutableStateOf("")}
                        BackHandler(tool.isNotEmpty()){tool=""}
                        if(tool=="Lands"){
                            Spacer(Modifier.windowInsetsTopHeight(WindowInsets.safeDrawing))
                            val list=if(current==null)emptyList() else if(cloud)cloudCards[current.id].orEmpty()
                                else remember(current.id){db.cards(listOf(current.id))}.collectAsStateWithLifecycle(emptyList()).value
                            Lands(current,list,offlineCards,snapshot.tags.orEmpty(),{lands->
                                if(current!=null){
                                    tool=""
                                    if(cloud)account.add(current,lands.flatMap{c->List(c.qty){c.printing}},false,false,emptyList())
                                    else perform("Basic lands added"){db.addBatch(lands)}
                                }
                            },save={if(cloud)account.rename(it) else perform(""){db.rename(it)}}){tool=""}
                            return@Column
                        }
                        if(tool=="Import")ImportDeck(offlineCards,cloud,{tool=""}){deck,copies,proxy->
                            tool=""
                            if(cloud)account.importDeck(deck,copies,proxy)
                            else perform("Imported ${deck.name}"){db.importBackup(Batch(listOf(deck),copies))}
                        }
                        if(current!=null) {
                            val cards=if(cloud) cloudCards[current.id].orEmpty() else
                                remember(current.id,collectionIds) { db.cards(if(current.id=="all")collectionIds else listOf(current.id)) }.collectAsStateWithLifecycle(emptyList()).value
                            if(tool=="Artwork" && current.deck)CoverPicker(current,cards,{groups.values.flatten()},{tool=""}){card->
                                tool=""
                                if(cloud)account.cover(current,card)
                                else perform(""){db.rename(current.copy(coverId=card?.printing))}
                            }
                            if(tool=="Value")CollectionValue(snapshot.trends.orEmpty(),cards,prices["all"],cloud){tool=""}
                            if(tool=="Export" || tool=="Share")ExportDeck(current,cards,account,offlineCards,tool=="Share"){tool=""}
                            if(current.deck) key(current.id) {
                                val history=if(cloud)current.journal.orEmpty() else
                                    remember(current.id){db.journal(current.id)}.collectAsStateWithLifecycle(emptyList()).value
                                DeckTools(current,cards,offlineCards,snapshot.tags.orEmpty(),landAdvice=prices[current.id]?.landAdvice,history=history,
                                    addIdeas={items,board->addSuggestions(items,current,board)},
                                    back={location=null},command={cmd->
                                        when(cmd){
                                            "Edit","Settings","Delete","Overview"->{editorMode=cmd;edit=current}
                                            "Search","Scan"->{preferred=current.id;tab=if(cmd=="Search")3 else 2;location=null}
                                            else->tool=cmd
                                        }
                                    },bulk={selection,action->
                                        if(cloud) account.bulk(current,selection,action)
                                        else perform("Deck updated"){db.bulk(current.id,selection,action)}
                                    }){inspect=it}
                            } else {
                            key(current.id) {
                                Box(Modifier.fillMaxSize()){
                                    var selected by remember(cards){mutableStateOf(emptySet<Copy>())}
                                    BackHandler(selected.isNotEmpty()){selected=emptySet()}
                                    CollectionGrid(current.id,cards,offlineCards,if(cloud) snapshot.tags.orEmpty() else null,current.binderSettings?.view,
                                        selection=selected,select={items->
                                            selected=if(selected.containsAll(items))selected-items.toSet() else selected+items
                                        },header={
                                        MobileBar(current.name,{location=null}){
                                            if(current.id=="all"){
                                                IconButton(onClick={tool="Value"}){
                                                    Icon(androidx.compose.ui.res.painterResource(R.drawable.web_chart),"Collection value",tint=Gold)
                                                }
                                            }else if(current !in folders)IconButton(onClick={edit=current}){
                                                Icon(androidx.compose.ui.res.painterResource(R.drawable.web_edit),"Edit binder",tint=Foreground)
                                            }
                                        }
                                    }){inspect=it}
                                    if(selected.isNotEmpty()){
                                        CollectionSelection(selected,::transferCards,groups["playing"].orEmpty(),
                                            if(current.id=="wants" || current.id=="playing")null else ::removeCollection){selected=emptySet()}
                                    }else AddMenu(listOf(Triple("Add card",R.drawable.web_search,{preferred=current.id;tab=3;location=null}),
                                        Triple("Scan cards",R.drawable.web_camera,{preferred=current.id;tab=2;location=null})))
                                }
                            }
                            }
                        } else {
                            if(decks && shelves.any{it.deck && it.id !in prices}){
                                LinearProgressIndicator(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars))
                                return@Column
                            }
                            LibraryHome(decks,shelves,folders,totals,account,busy=busy,menu=::showMenu,backup={backups=true},
                                metrics=prices,transfer=::transferCards,remove=::removeCollection,loose=groups["unsorted"].orEmpty(),inspect={inspect=it},
                                trade={trading=true},open={location=it},edit={s,at->heldAt=at;heldShelfId=s.id},
                                create={if(!busy && !account.busy && (!cloud || snapshot.rev>=0))
                                    edit=Shelf(name="",format=if(decks)"Commander" else "")},
                                scan={preferred=null;openScanner()},
                                other={if(decks)tool="Import" else {preferred=unsorted.id;tab=3}})

                        }
                    }
                }
            }
            }
            SnackbarHost(snack,Modifier.align(Alignment.BottomCenter))
        }
        if(!immersive && WindowInsets.ime.getBottom(androidx.compose.ui.platform.LocalDensity.current)==0)TabBar(if(hub.isEmpty() && sharedId==null)tab else -1){index->navigate{socialPage="";dismissShare();trading=false;hub="";tab=index;location=null;preferred=null}}
    }
    batch?.let { b ->
        AlertDialog(onDismissRequest={batch=null},title={Text("Import local copies?")},
            text={Text("${b.shelves.count{it.deck}} decks, ${b.shelves.count{!it.deck}} binders and ${b.cards.sumOf{it.qty}} cards. Each import creates separate copies. Sign out to view them. Cloud data is unchanged.")},
            confirmButton={TextButton(onClick={batch=null;perform("Backup imported"){db.importBackup(b)}}){Text("Import")}},
            dismissButton={TextButton(onClick={batch=null}){Text("Cancel")}})
    }
    heldShelfId?.let { id ->
        shelves.find{it.id==id}?.let { deck ->
            DeckTileMenu(deck,groups[id].orEmpty(),account,offlineCards,heldAt,
                fallback={groups.values.flatten()},
                binderEdit={edit=deck},
                cover={card->
                    if(cloud)account.cover(deck,card)
                    else perform(""){db.rename(deck.copy(coverId=card?.printing))}
                },
                close={heldShelfId=null},
                rename={editorMode="Edit";edit=deck},
                save={if(cloud)account.rename(if(it.deck)it else it.copy(binderSettings=null)) else perform(""){db.rename(it)}},
                duplicate={name->if(cloud)account.duplicate(deck,name) else perform("Deck duplicated"){db.duplicate(id,name)}},
                delete={if(cloud)account.delete(deck) else perform(if(deck.deck)"Deck deleted" else "Binder deleted"){db.delete(deck)}})
        }
    }
    edit?.let { s ->
        DisposableEffect(Unit){onDispose{editorMode=""}}
        if(!s.deck)BinderEditor(s,shelves,{edit=null},{updated->
            edit=null
            if(cloud){if(s.name.isEmpty())account.create(updated) else account.rename(updated)}
            else perform(""){
                val facts=if(updated.binderSettings?.rules?.active()==true)offlineCards.binderFacts(db.allCopies()) else emptyMap()
                db.configureBinder(updated,s.name.isEmpty(),facts)
            }
        },{edit=null;location=null;if(cloud)account.delete(s) else perform(""){db.delete(s)}})
        else ShelfDialog(s,cloud,editorMode,{edit=null},{ updated ->
            edit=null
            if(cloud) {if(s.name.isEmpty()) account.create(updated) else account.rename(updated)} else perform("") { if(s.name.isEmpty()) db.create(updated) else db.rename(updated) }
        },{ edit=null;location=null;if(cloud) account.delete(s) else perform("Removed"){db.delete(s)} })
    }
    inspect?.let { original ->
        val liveDeck=cloud && original.shelf.startsWith("deck:")
        val deckCards=if(liveDeck)groups[original.shelf].orEmpty() else emptyList()
        val slides=if(liveDeck)remember(gallery,deckCards){
            val bySlot=deckCards.associateBy{it.copy(qty=0)}
            gallery.ifEmpty{listOf(original)}.mapNotNull{bySlot[it.copy(qty=0)]}
        } else gallery
        val c=if(liveDeck)slides.firstOrNull{it.sameSlot(original)} else original
        if(c==null){
            LaunchedEffect(original){inspect=null}
            return@let
        }
        fun updatePreview(updated:Copy){
            gallery=gallery.map{if(it===c)updated else it}
            inspect=updated
        }
        Details(offlineCards,c,slides.ifEmpty{listOf(c)},{inspect=it},current?.deck==true && c.shelf==current.id,commanderFormat(current?.format.orEmpty()),current?.virtual==true,current?.companion!=null,!commanderFormat(current?.format.orEmpty()) || current?.houseRules?.get("enableCommanderSideboards")==true,c.shelf !in listOf("playing","wants"),
            groups["all"].orEmpty().filter{it.name.equals(c.name,true)}.sumOf{it.qty},
            listOf(unsorted)+shelves.filterNot{it.deck},if(cloud) account else null,
            { id->inspect=null;preferred=null;tab=if(id.startsWith("deck:"))0 else 1;location=id },
            { updated ->
                if(c.shelf.isEmpty() || c.shelf=="wants") updatePreview(updated.copy(record=c.record).apply {wantedBy=c.wantedBy})
                else {
                inspect=null
                if(cloud) account.edit(c,0,updated) else perform("Updated ${c.name}") { db.reclassify(c,updated) }
                }
            },{inspect=null},{ pending=Transfer(card=c);inspect=null },
            { delta ->
                if(cloud) {
                    if(!liveDeck)inspect=null
                    account.edit(c,delta)
                } else {
                val updated=c.copy(qty=c.qty+delta)
                if(updated.qty>0)updatePreview(updated) else inspect=null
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
private fun Destination(transfer:Transfer,shelves:List<Shelf>,preferred:String?,email:String,close:()->Unit,save:(Shelf,Boolean,Boolean,Boolean)->Unit) {
    var repeat by remember{mutableStateOf(false)}
    val acquiring=transfer.card?.shelf=="wants"
    val wantedBy=transfer.card?.wantedBy.orEmpty()
    val eligible=shelves.filter{it.deck && !it.virtual && it.id in wantedBy}
    val choices=if(transfer.picks.isNotEmpty()){
        if(transfer.decksOnly)shelves.filter{it.deck} else listOf(unsorted)+shelves.filterNot{it.deck}
    }else if(acquiring)eligible+unsorted+shelves.filterNot{it.deck}
        else (listOf(unsorted)+shelves).sortedByDescending{it.id==preferred}
    var foil by remember { mutableStateOf(transfer.card?.foil==true) }
    var proxy by remember { mutableStateOf(false) }
    AlertDialog(onDismissRequest=close,title={Text("Save ${transfer.label} to…")},
        text={Column {
            Text(email.ifEmpty{"On this device"},color=Mint)
            Row(verticalAlignment=Alignment.CenterVertically) {
                Checkbox(foil,{foil=it}); Text("Foil")
                if(!acquiring && choices.any{it.deck}) { Checkbox(proxy,{proxy=it}); Text("Deck proxy") }
            }
            if(choices.isEmpty())Text("Create a deck first.")
            if(eligible.isNotEmpty()) Text("Choose a deck to replace one proxy, or store the card separately.",fontSize=13.sp)
            if(transfer.scans.isNotEmpty()) Row(verticalAlignment=Alignment.CenterVertically){
                Checkbox(repeat,{repeat=it})
                Text("Reuse destination and options this session",fontSize=13.sp)
            }
            LazyColumn(Modifier.heightIn(max=320.dp)) {
                items(choices) { s ->
                    TextButton(onClick={save(s,s.deck && (proxy || s.virtual),foil && !s.virtual && !(s.deck && proxy),repeat)},modifier=Modifier.fillMaxWidth()) {
                        Text(s.name,Modifier.weight(1f));Text(if(acquiring && s.deck)"Replace proxy" else if(s.virtual)"Virtual" else s.format.ifBlank{"Collection"},color=Muted,fontSize=12.sp)
                    }
                }
            }
        }},confirmButton={TextButton(onClick=close){Text("Cancel")}})
}

@Composable
private fun ShelfDialog(s:Shelf,cloud:Boolean,mode:String,close:()->Unit,save:(Shelf)->Unit,delete:()->Unit) {
    var name by remember { mutableStateOf(s.name) }
    var format by remember { mutableStateOf(s.format) }
    var level by remember { mutableStateOf(s.bracket) }
    var sharing by remember { mutableStateOf(s.shareType ?: if(s.name.isEmpty())"friends" else "private") }
    var confirm by remember { mutableStateOf(mode=="Delete") }
    var description by remember{mutableStateOf(s.description.orEmpty())}
    var favorite by remember{mutableStateOf(s.fav)}
    var virtual by remember{mutableStateOf(s.virtual)}
    var rules by remember{mutableStateOf(s.houseRules.orEmpty())}
    var converting by remember{mutableStateOf(false)}
    val kind=if(s.deck) "deck" else "binder"
    AlertDialog(onDismissRequest=close,title={Text(if(confirm) (if(cloud) "Delete ${s.name}? Owned cards stay in your collection." else "Delete ${s.name} and its cards?") else if(mode=="Edit")"Rename deck" else if(mode=="Settings")"Deck settings" else (if(s.name.isEmpty()) "New " else "Edit ")+kind)},
        text={if(!confirm && converting) Text("All cards become proxies. Existing collection copies stay in your collection. Switching back keeps the proxies until you replace them.")
        else if(!confirm) Column(Modifier.verticalScroll(rememberScrollState())) {
            if(mode!="Settings")OutlinedTextField(name,{name=it.take(99)},label={Text("Name")},singleLine=true)
            if(cloud && s.deck && (mode=="Settings" || s.name.isEmpty()))ShareChoice(sharing){sharing=it}
            if(s.deck && mode!="Edit") Choice("Format",deckFormats.values.toList(),deckFormats[format.lowercase()] ?: format){ label->
                format=deckFormats.entries.first { it.value==label }.key
            }
            if(s.deck){
                @Composable fun option(label:String,enabled:Boolean,toggle:(Boolean)->Unit){
                    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                        Switch(enabled,toggle,Modifier.padding(end=10.dp))
                        Text(label)
                    }
                }
                if(mode!="Settings")OutlinedTextField(description,{description=it.take(10000)},label={Text("Description")},maxLines=5)
                if(mode=="Overview" && format.equals("commander",true)){
                    Choice("Bracket",listOf("Automatic")+(1..5).map{"Bracket $it"},level?.let{"Bracket $it"}?:"Automatic"){
                        level=it.substringAfterLast(' ').toIntOrNull()
                    }
                }
                if(mode!="Edit" && mode!="Overview"){
                option("Favorite",favorite){favorite=it}
                option("Virtual deck · proxies only",virtual){virtual=it}
                option("Suppress land calculator warning",rules["suppressLandWarning"]==true){
                    rules=rules+("suppressLandWarning" to it)
                }
                Text("House rules",color=Gold)
                for((id,label) in listOf("allowBannedDeckCards" to "Allow banned cards",
                    "allowIllegalDeckCards" to "Allow cards outside the format",
                    "allowCommanderHybridColors" to "Allow matching hybrid colors",
                    "enableCommanderSideboards" to "Enable Commander sideboard")){
                    if(commanderFormat(format) || !id.contains("Commander"))
                        option(label,rules[id]==true){rules=if(it)rules+(id to true) else rules-id}
                }
            }
            }
        }},
        confirmButton={TextButton(enabled=name.isNotBlank() && (!s.deck || format.isNotBlank()),onClick={
            if(confirm) delete()
            else if(!converting && virtual && !s.virtual && s.name.isNotEmpty()) converting=true
            else save(s.copy(name=name.trim(),format=format.trim(),fav=favorite,virtual=virtual,houseRules=rules,description=description,bracket=level,shareType=if(cloud)sharing else null))
        }){Text(if(confirm) "Delete" else if(converting)"Convert" else "Save")}},
        dismissButton={TextButton(onClick=close){Text("Cancel")}})
}

