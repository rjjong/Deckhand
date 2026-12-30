package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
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

internal val LocalCardTransfer=staticCompositionLocalOf<((Transfer)->Unit)?>{null}

internal data class Transfer(
    val picks:List<Copy> = emptyList(),
    val decksOnly:Boolean=false,
    val wantsOnly:Boolean=false,
    val bindersOnly:Boolean=false,
    val moving:Boolean=false,
    val card:Copy?=null,
    val scans:List<Scan> = emptyList(),
    val finishes:List<String>?=null
){
    fun wantCards():List<Copy>{
        val groups=(picks+listOfNotNull(card)+scans.map{Copy("",it.printing,it.name)})
            .filter{(photo(it.printing)!=null || it.printing=="name:"+it.name) && !basicLandName.matches(it.name)}
            .groupBy{it.name.lowercase()}
        return groups.values.map{if(scans.isEmpty())it.first() else it.first().copy(qty=it.size)}
    }

    fun containsBasicLand()=basicLandName.matches(card?.name.orEmpty()) ||
        picks.any{basicLandName.matches(it.name)} || scans.any{basicLandName.matches(it.name)}
}

internal val basicLandName=Regex("(snow-covered )?(plains|island|swamp|mountain|forest|wastes)",RegexOption.IGNORE_CASE)
private val wantsDestination=Shelf("wants","Add to Wants")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Deckhand(model: ScanModel = viewModel(),webPage:String?=null,importText:String?=null,consumePage:()->Unit={},screen:Int=0,tradeRequest:String?=null,consumeTrade:()->Unit={},consumed:()->Unit={},sharedId:String?=null,dismissShare:()->Unit={},openComment:(String)->Unit={}) {
    val context = LocalContext.current
    val db = model.library
    val localShelves by remember { db.shelves() }.collectAsStateWithLifecycle(emptyList())
    val account:AccountModel=viewModel()
    val offlineCards:OfflineCards=viewModel()
    RefreshAccount(account)
    account.consume=model::consume
    val cloud=account.active
    var socialPage by remember(account.email){mutableStateOf("")}
    var commentFocus by remember(account.email){mutableStateOf<ThreadKey?>(null)}
    val alertToken=sharedId?.takeIf{it.startsWith("comment:")}?.removePrefix("comment:")
    val invitation=sharedId?.takeIf{it.startsWith("invite:")}?.removePrefix("invite:")?.takeIf{it.isPlaygroupInvite()}
    val snapshot=account.displaySnapshot
    val shelves=if(cloud) snapshot.shelves.orEmpty() else localShelves
    val cloudCards=remember(snapshot.rev,snapshot.cards) { snapshot.cards.orEmpty().groupBy { it.shelf } }
    val collectionIds=remember(localShelves){localShelves.filterNot{it.deck}.map{it.id}+unsorted.id}
    val local=if(cloud)null else remember{db.libraryCards()}.collectAsStateWithLifecycle(null).value
    val baseGroups=if(cloud)cloudCards else {
        remember(local,collectionIds){
            val grouped=local.orEmpty().groupBy{it.shelf}
            grouped+("all" to collectionIds.flatMap{grouped[it].orEmpty()})
        }
    }
    var guestWants by rememberLocalWants()
    val wantLists=if(cloud)snapshot.wantLists.orEmpty() else guestWants.lists
    val groups=remember(baseGroups,snapshot.rev,cloud,wantLists,guestWants,shelves){
        val all=if(cloud)baseGroups["wants"].orEmpty() else guestWants.cards(shelves,baseGroups)
        baseGroups+wantGroups(all,wantLists)
    }
    var creatingList by remember(account.email){mutableStateOf(false)}
    if(creatingList)WantListName(wantLists,{creatingList=false}){name->
        if(cloud)account.createWantList(name)
        else guestWants=guestWants.copy(lists=wantLists+WantList(java.util.UUID.randomUUID().toString(),name,System.currentTimeMillis()))
    }
    val prices=if(!cloud && local==null)emptyMap() else libraryMetrics(offlineCards,groups,shelves,if(cloud)remember(snapshot.cards,snapshot.shelves,snapshot.tags){snapshot.rev} else -1,snapshot.tags.orEmpty())
    val totals=remember(groups){
        groups.map{(id,list)->Total(id,list.sumOf{it.qty},
            (list.firstOrNull{it.section=="Commander"}?:list.firstOrNull())?.printing.orEmpty())}
    }
    val scope = rememberCoroutineScope()
    val snack = remember { SnackbarHostState() }
    val start=remember{context.getSharedPreferences("navigation",0).getInt("start",6)}
    var tab by rememberSaveable { mutableIntStateOf(if(start in 0..5)start else 0) }
    var scannerOrigin by rememberSaveable{mutableIntStateOf(1)}
    fun openScanner(){if(tab!=2)scannerOrigin=tab;tab=2}
    var preferred by rememberSaveable { mutableStateOf<String?>(null) }
    var location by rememberSaveable { mutableStateOf<String?>(null) }
    val folders=remember(cloud,wantLists){
        listOfNotNull(Shelf("all","All cards"),Shelf("playing","Playing").takeIf{cloud},unsorted,
            Shelf("proxies","Proxies"),Shelf("wants","All wants"))+wantLists.map{it.folder()}
    }
    LaunchedEffect(location){if(location!=commentFocus?.deck)commentFocus=null}
    val current = (shelves+folders).find { it.id==location }
    var heldAt by remember{mutableStateOf(androidx.compose.ui.unit.IntOffset.Zero)}
    var heldShelfId by remember(tab,account.email){mutableStateOf<String?>(null)}
    var editorMode by remember{mutableStateOf("")}
    var conversion by remember{mutableStateOf<Shelf?>(null)}
    var edit by remember { mutableStateOf<Shelf?>(null) }
    var cardIdeas by remember(account.email,screen,sharedId){mutableStateOf<Copy?>(null)}
    var inspect by remember { mutableStateOf<Copy?>(null,referentialEqualityPolicy()) }
    var gallery by remember { mutableStateOf<List<Copy>>(emptyList(),referentialEqualityPolicy()) }
    var friendWants by remember(account.email){mutableStateOf<FriendWantActions?>(null)}
    LaunchedEffect(inspect){
        if(inspect==null)gallery=emptyList()
        if(inspect?.shelf!="friend-wants")friendWants=null
    }
    var pending by remember { mutableStateOf<Transfer?>(null) }
    fun transferCards(items:List<Copy>,deck:Boolean){pending=Transfer(picks=items,decksOnly=deck,moving=!deck && items.none{it.shelf=="wants"})}
    var trading by remember(account.email){mutableStateOf(false)}
    var tradeInvite by remember(account.email){mutableStateOf<TradeInvite?>(null)}
    val tradeMatches by produceState<Map<String,List<GroupMember>>>(emptyMap(),account.email,location,snapshot.rev,trading){
        value=emptyMap()
        if(cloud && location.isWantFolder() && !trading){
            while(isActive){
                try{value=account.group("trade-matches").available.orEmpty().associate{it.name to it.friends}}
                catch(e:CancellationException){throw e}
                catch(_:Exception){value=emptyMap()}
                delay(60000)
            }
        }
    }
    LaunchedEffect(trading){if(!trading)tradeInvite=null}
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
        tab=if(screen==7)0 else screen
        if(screen==7){dismissShare();socialPage="friends"}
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
    suspend fun routed(cards:List<Copy>):List<Copy>{
        if(cards.none{it.shelf==unsorted.id} || shelves.none{it.binderSettings?.rules?.active()==true})return cards
        val facts=offlineCards.binderFacts(cards)
        return cards.map{card->if(card.shelf!=unsorted.id)card else card.copy(shelf=shelves.destination(card,facts[card.name.lowercase()]))}
    }
    fun addCollectionToTrade(cards:List<Copy>){
        val records=cards.mapNotNull{it.record}.distinct()
        val problem=when{
            records.size>300 -> "Select up to 300 cards for a trade."
            records.isEmpty() -> "No spare cards selected."
            account.busy || account.pending.isNotEmpty() || account.offline || snapshot.trade==null -> "Sync your account before trading."
            else -> null
        }
        if(problem!=null){perform(problem){};return}
        account.trade("addCollection",mapOf("records" to records))
        tradeInvite=null
        trading=true
    }
    fun removeCollection(cards:List<Copy>){
        if(cloud)account.removeCollection(cards)
        else perform("Removed from collection"){db.removeCollection(cards)}
    }
    fun addSuggestions(cards:List<Copy>,target:Shelf,board:String,proxy:Boolean=false,foil:Boolean=false){
        if(cards.size>300){perform("Select up to 300 cards"){};return}
        val finishes=cards.map{!proxy && !target.virtual && (foil || it.foil)}
        if(cloud)account.add(target,cards.map{it.printing},proxy,foil,emptyList(),board=board,foils=finishes)
        else perform("Added to ${target.name}"){
            db.addBatch(routed(cards.mapIndexed{i,card->card.copy(shelf=target.id,section=board,proxy=proxy,foil=finishes[i])}))
        }
    }
    fun saveTransfer(transfer:Transfer,target:Shelf,proxy:Boolean,foil:Boolean,newList:WantList?=null) {
        if(cloud && !target.deck && !target.id.isWantFolder() && !transfer.moving && transfer.containsBasicLand()){
            android.widget.Toast.makeText(context,"Basic lands can only be saved to decks. Deselect them to save other cards here.",android.widget.Toast.LENGTH_LONG).show()
            return
        }
        pending=null
        if(target.id.isWantFolder()){
            val listId=target.id.wantListId()
            val picks=transfer.wantCards()
            val scans=transfer.scans.filter{scan->picks.any{it.name.equals(scan.name,true)}}
            if(scans.size>300){perform("Select up to 300 scans at a time."){};return}
            if(cloud)account.addWants(picks,listId,scans,newList?.name,importQuantities=scans.isNotEmpty())
            else {
                val localLists=if(newList==null)guestWants else guestWants.copy(lists=wantLists+newList)
                guestWants=localLists.update(picks,listId,importQuantities=scans.isNotEmpty())
                if(scans.isNotEmpty())perform(""){model.consume(scans)}
            }
            return
        }
        if(transfer.moving){
            val moving=transfer.picks.filter{(it.location?:it.shelf)!=target.id}
            if(moving.isNotEmpty()){
                if(cloud)account.moveCollection(moving,target)
                else perform("Moved to ${target.name}"){db.moveCollection(moving,target.id)}
            }
            return
        }
        if(transfer.picks.isNotEmpty())return addSuggestions(transfer.picks,target,"",proxy,foil)
        if(cloud) {
            val ids=transfer.card?.let { listOf(it.printing) } ?: transfer.scans.map { it.printing }
            val wants=transfer.card?.shelf=="wants"
            if(wants && target.deck)account.add(unsorted,ids,false,foil,emptyList(),true,target.id)
            else account.add(target,ids,proxy,foil,transfer.scans,wants)
        } else perform("") {
            if(transfer.card!=null){
                db.addBatch(routed(listOf(transfer.card.copy(shelf=target.id,qty=1,section="",foil=foil,proxy=proxy && target.deck))))
                if(transfer.card.shelf=="wants" && !proxy)guestWants=guestWants.update(listOf(transfer.card),null,true)
            }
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
                if(busy)Loading(compact=true)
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
    var hub by rememberSaveable{mutableStateOf(if(start==6 && sharedId==null && screen==0)"News" else "")}
    fun showMenu(){hub="Menu"}
    var pendingEvent by rememberSaveable{mutableStateOf("")}
    // Keep only identifiers across recreation (for example after opening the camera).
    // Always fetch the roster, clock and pack references for the current account.
    var eventOwner by rememberSaveable{mutableStateOf<String?>(null)}
    var eventCode by rememberSaveable{mutableStateOf("")}
    var eventMatch by rememberSaveable{mutableStateOf<String?>(null)}
    var eventPack by rememberSaveable{mutableStateOf<PackSlot?>(null)}
    val limited=remember(account.accountId){
        LimitedController(account.limitedSession(),scope,{target->
            hub=target;socialPage="";cardIdeas=null;trading=false;inspect=null
        },guestPrefs=context.getSharedPreferences("draft-guest",0),
            initialCode=if(eventOwner==account.accountId)eventCode else "",
            initialMatch=eventMatch.takeIf{eventOwner==account.accountId},
            initialPack=eventPack.takeIf{eventOwner==account.accountId})
    }
    if(cloud || !account.busy) {
        val code=limited.code
        val match=limited.fullTable
        val pack=limited.booster
        SideEffect{eventOwner=account.accountId;eventCode=code;eventMatch=match;eventPack=pack}
    }
    WatchEvents(limited)
    LaunchedEffect(pendingEvent,cloud,account.busy){
        if(pendingEvent.isNotBlank() && (cloud || !account.busy)){
            limited.open(pendingEvent)
            pendingEvent=""
        }
    }
    LaunchedEffect(screen){if(screen!=0)hub=""}
    var linkedList by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(webPage,importText,account.busy){
        val page=webPage?:return@LaunchedEffect
        if(account.busy && page in accountLinkPages)return@LaunchedEffect
        consumePage()
        navigate{
            hub="";socialPage="";inspect=null;edit=null;pending=null;cardIdeas=null
            linkedList=importText
            trading=false;tradeInvite=null;preferred=null;location=null;seeSpoilers=false
            if(page.startsWith("limited:")){
                pendingEvent=page.substringAfter(':')
                hub="Draft"
            }else when(page){
                "decks","decklist"->tab=0
                "collection","wants","playing","all"->{
                    tab=1
                    location=page.takeIf{it=="all" || (cloud && it!="collection")}
                }
                "scan","scanner"->openScanner()
                "search","spoilers"->{tab=3;seeSpoilers=page=="spoilers"}
                "life"->tab=4
                "browse","inspiration"->tab=5
                "trade"->if(cloud)trading=true else hub="Settings"
                "playgroup","sharedwithme"->if(cloud)socialPage=if(page=="playgroup")"friends" else "folder" else hub="Settings"
                else->hub=webHubPages[page]?:"News"
            }
        }
    }
    val gameStore:GameStore?=if(tab==4)viewModel<GameStore>() else null
    LaunchedEffect(sharedId){
        if(sharedId!=null){inspect=null;pending=null;edit=null;trading=false;backups=false;socialPage="";linkedList=null}
    }
    val eventTable=if(hub=="Draft" && limited.selected?.table?.id==limited.fullTable && limited.fullTable!=null)
        limited.selected else null
    val immersive=eventTable!=null || (hub=="Draft" && limited.booster!=null) || socialPage.isEmpty() && !trading && sharedId==null && (tab==2 || gameStore?.tableOpen==true && gameStore.games.current!=null) && hub.isEmpty()
    Column(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Brush.verticalGradient(
        listOf(Accent.copy(.055f),androidx.compose.ui.graphics.Color.Transparent,Foreground.copy(.035f)))).imePadding()) {
        Box(Modifier.weight(1f).then(if(immersive)Modifier else Modifier.consumeWindowInsets(WindowInsets.navigationBars.only(WindowInsetsSides.Bottom)))) {
            GroupAlerts(account,snack,openComment,when{
                trading -> "trade"
                socialPage.isNotEmpty() || invitation!=null -> "group"
                sharedId!=null -> "decks"
                hub=="News" -> "news"
                hub.isNotEmpty() -> "browse"
                cardIdeas!=null || tab==5 -> "inspiration"
                tab==0 -> if(current?.deck==true)"edit" else "decks"
                tab==1 -> "collection"
                tab==2 -> "scan"
                tab==3 -> "search"
                tab==4 -> "life"
                else -> "browse"
            }, editingDeck=current?.takeIf{it.deck && it.shareType=="friends"}?.id)
            if(cloud)IncomingTrade(account,tradeRequest,consumeTrade){invite->
                socialPage="";dismissShare();hub="";inspect=null;edit=null;pending=null
                cardIdeas=null;tradeInvite=invite;trading=true
            }else if(tradeRequest!=null && !account.busy)AccountSheet(account,{},close=consumeTrade)
            CompositionLocalProvider(LocalLimited provides limited,LocalCardTransfer provides {transfer->
                if(transfer.wantsOnly && transfer.wantCards().isEmpty())perform("No eligible cards for Wants"){}
                else if(!transfer.wantsOnly && transfer.picks.any{photo(it.printing)==null})
                    perform("Find the exact printing in Search to add this card."){}
                else pending=transfer
            },LocalFriendWantOpen provides {card,actions->
                friendWants=actions
                inspect=card
            },LocalGroup provides GroupNav(account){socialPage=it},LocalGallery provides { gallery=it },LocalDeckImport provides DeckImport(cloud){deck,copies,proxy->
                if(cloud)account.importDeck(deck,copies,proxy)
                else perform("Imported ${deck.name}"){db.importBackup(Batch(listOf(deck),copies))}
                socialPage=""
                if(sharedId!=null)dismissShare()
                linkedList=null;hub="";location=null;tab=0
            }){
            val focusCard=cardIdeas
            if(focusCard!=null)key(focusCard){
                Discover(offlineCards,consumed={cardIdeas=null},inspiration=true,menu=::showMenu,deckName=null,
                    add={items,decksOnly->pending=Transfer(picks=items,decksOnly=decksOnly)},
                    fromCard=focusCard,open={inspect=it})
            }else if(alertToken!=null)key(alertToken,account.email){
                BackHandler{dismissShare()}
                LaunchedEffect(Unit){
                    hub="";socialPage="";tab=0;inspect=null;edit=null;pending=null;trading=false
                }
                if(!cloud){
                    if(account.busy)Loading() else AccountSheet(account,{},close=dismissShare)
                }else Column(Modifier.pageInsets().padding(horizontal=8.dp)){
                    CommentDestination(account,offlineCards,alertToken,dismissShare,{inspect=it}){thread->
                        location=thread.deck
                        commentFocus=thread
                        dismissShare()
                    }
                }
            }else if(invitation!=null && !cloud)AccountSheet(account,{},invite=invitation,close=dismissShare)
            else if(cloud && (invitation!=null || socialPage.isNotEmpty()))key(account.email,invitation,socialPage){
                PlaygroupPage(account,offlineCards,socialPage=="folder",invitation,{inspect=it},close={
                    socialPage=""
                    if(invitation!=null)dismissShare()
                })
            }else if(sharedId!=null)key(sharedId){
                BackHandler{dismissShare()}
                Column(Modifier.pageInsets().padding(horizontal=8.dp)){
                    SharedPreview(offlineCards,{fetchSharedDeck(sharedId)},dismissShare,{inspect=it},shareCode="s$sharedId")
                }
            }else if(trading && cloud)key(tradeInvite?.id){TradeWindow(account,offlineCards,tradeInvite,open={inspect=it}){trading=false}}
            else if(eventTable!=null)EventLife(eventTable,account,offlineCards){limited.fullTable=null}
            else if(hub=="Draft")LimitedPage(account,offlineCards,limited,{
                pendingEvent="";limited.home();hub="Menu"
            })
            else if(hub.isNotEmpty())key(hub){MobileHub(account,offlineCards,hub,{inspect=it},{backups=true},{trading=true},
                {hub=""})}
            else state.SaveableStateProvider(tab) {
                when(tab) {
                    2 -> {
                        val inventory=if(cloud)cloudCards["all"].orEmpty() else remember(localShelves){
                            db.cards(localShelves.filterNot{it.deck}.map{it.id}+unsorted.id)
                        }.collectAsStateWithLifecycle(emptyList()).value
                        val owned=remember(inventory){inventory.groupBy{it.name}.mapValues{(_,list)->list.sumOf{it.qty}}}
                        // Only an actual deck or binder can receive scans directly.
                        // Automatic collection folders still need a destination choice.
                        val target=shelves.find{it.id==preferred}
                        Scanner(model,owned,target?.name){scans->
                            val transfer=Transfer(scans=scans)
                            if(target==null)pending=transfer
                            else saveTransfer(transfer,target,proxy=target.virtual,foil=false)
                        }
                    }
                    3,5 -> {
                        val target=shelves.find{it.deck && it.id==preferred}
                        Discover(offlineCards,seeSpoilers,{seeSpoilers=false},tab==5,::showMenu,target?.name,
                            {items,decksOnly->pending=Transfer(picks=items,decksOnly=decksOnly)},deckFormat=target?.format){inspect=it}
                    }
                    4 -> Life(account,offlineCards,::showMenu,requireNotNull(gameStore))
                    else -> Column(Modifier.pageInsets().padding(horizontal=8.dp)) {
                        val decks=tab==0
                        val preview=remember(linkedList){linkedList?.let(::sharedTextDeck)}
                        if(preview!=null){
                            BackHandler{linkedList=null}
                            key(preview){SharedPreview(offlineCards,{preview},{linkedList=null},{inspect=it})}
                            return@Column
                        }
                        var tool by remember(current?.id,account.email,linkedList){mutableStateOf("")}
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
                        if(tool=="Import" || linkedList!=null)key(linkedList){
                            ImportDeck(offlineCards,cloud,{tool="";linkedList=null},initialText=linkedList){deck,copies,proxy->
                                tool="";linkedList=null
                                if(cloud)account.importDeck(deck,copies,proxy)
                                else perform("Imported ${deck.name}"){db.importBackup(Batch(listOf(deck),copies))}
                            }
                        }
                        if(current!=null) {
                            val cards=if(cloud || current.id.isWantFolder()) groups[current.id].orEmpty() else
                                remember(current.id,collectionIds) { db.cards(if(current.id=="all")collectionIds else listOf(current.id)) }.collectAsStateWithLifecycle(emptyList()).value
                            if(tool=="Artwork" && current.deck)CoverPicker(current,cards,{groups.values.flatten()},{tool=""}){card->
                                tool=""
                                if(cloud)account.cover(current,card)
                                else perform(""){db.rename(current.copy(coverId=card?.printing))}
                            }
                            if(tool=="Value")CollectionValue(snapshot.trends.orEmpty(),cards,prices["all"],cloud){tool=""}
                            if(tool=="Export" || tool=="Share")ExportDeck(current,cards,account,offlineCards,tool=="Share"){tool=""}
                            if(current.deck) key(current.id) {
                                if(tool=="Log a game" || tool=="Game log")
                                    DeckLog(current,account.takeIf{cloud},tool=="Log a game",{tool=""}){game,remove->
                                        if(cloud)account.log(current,game,remove){tool=""}
                                        else perform(if(remove)"Game removed" else "Game logged"){
                                            db.log(current.id,game,remove)
                                            tool=""
                                        }
                                    }
                                val history=if(cloud)current.journal.orEmpty() else
                                    remember(current.id){db.journal(current.id)}.collectAsStateWithLifecycle(emptyList()).value
                                DeckTools(current,cards,offlineCards,snapshot.tags.orEmpty(),
                                    thread=commentFocus?.takeIf{it.deck==current.id && current.shareType in listOf("friends","public")},
                                    highlightCards={mode->highlightLocations(mode,current.id,shelves,groups,cloud)},
                                    landAdvice=prices[current.id]?.landAdvice,history=history,
                                    addIdeas={items,board->addSuggestions(items,current,board)},
                                    back={location=null},command={cmd->
                                        when(cmd){
                                            "Convert"->conversion=current.copy(virtual=!current.virtual)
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
                                    var shown by remember(cards){mutableStateOf(cards)}
                                    var exporting by remember{mutableStateOf<List<Copy>?>(null)}
                                    var importing by remember{mutableStateOf(false)}
                                    if(importing)ImportWants(current.name,offlineCards.dao,{importing=false}){items->
                                        val listId=current.id.wantListId()
                                        if(cloud)account.addWants(items,listId,importQuantities=true)
                                        else guestWants=guestWants.update(items,listId,importQuantities=true)
                                        importing=false
                                    }
                                    exporting?.let{CardmarketExport(it){exporting=null}}
                                    BackHandler(selected.isNotEmpty()){selected=emptySet()}
                                    CollectionGrid(current.id,cards,offlineCards,if(cloud) snapshot.tags.orEmpty() else null,current.binderSettings?.view,
                                        selection=selected,select={items->
                                            selected=if(selected.containsAll(items))selected-items.toSet() else selected+items
                                        },friendNames=tradeMatches.keys,onResults={shown=it},header={
                                        MobileBar(current.name,{location=null},linked=true){
                                            if(current.id.isWantFolder()){
                                                HeaderIconButton(enabled=cards.isNotEmpty(),onClick={exporting=if(selected.isEmpty())cards else selected.toList()}){
                                                    Icon(androidx.compose.ui.res.painterResource(R.drawable.web_export),"Export to Cardmarket")
                                                }
                                            }else if(current.id=="all"){
                                                HeaderIconButton(onClick={tool="Value"}){
                                                    Icon(androidx.compose.ui.res.painterResource(R.drawable.web_chart),"Collection value")
                                                }
                                            }else if(current !in folders)HeaderIconButton(onClick={edit=current}){
                                                Icon(androidx.compose.ui.res.painterResource(R.drawable.web_edit),"Edit binder",tint=Foreground)
                                            }
                                        }
                                    }){inspect=it}
                                    if(selected.isNotEmpty()){
                                        CollectionSelection(selected,::transferCards,groups["playing"].orEmpty(),
                                            if(current.id.isWantFolder() || current.id=="playing")null else ::removeCollection,
                                            selectAll={selected=shown.toSet()},
                                            trade=if(cloud && !current.id.isWantFolder() && current.id!="playing")::addCollectionToTrade else null,
                                            export=if(current.id.isWantFolder())({exporting=selected.toList()})else null){selected=emptySet()}
                                    }else AddMenu(listOf(Triple("Add card",R.drawable.web_search,{preferred=current.id;tab=3;location=null}),
                                        Triple("Scan cards",R.drawable.web_camera,{preferred=current.id;tab=2;location=null}))+
                                        buildList {
                                            if(current.id.isWantFolder() && current.id!="proxies")
                                                add(Triple("Import cards",R.drawable.web_imp,{importing=true}))
                                            if(current.id.isWantFolder() && cards.isNotEmpty())
                                                add(Triple("Export to Cardmarket",R.drawable.web_export,{exporting=cards}))
                                        })
                                }
                            }
                            }
                        } else {
                            if(decks && shelves.any{it.deck && it.id !in prices}){
                                Loading(Modifier.fillMaxSize().statusBarsPadding())
                                return@Column
                            }
                            LibraryHome(decks,shelves,folders,totals,account,busy=busy,menu=::showMenu,backup={backups=true},
                                newList={creatingList=true},metrics=prices,transfer=::transferCards,remove=::removeCollection,loose=groups["unsorted"].orEmpty(),inspect={inspect=it},
                                trade={trading=true},addToTrade=if(cloud)::addCollectionToTrade else null,open={location=it},edit={s,at->heldAt=at;heldShelfId=s.id},
                                create={if(!busy && !account.busy && (!cloud || snapshot.rev>=0))
                                    edit=Shelf(name="",format=if(decks)"Commander" else "")},
                                scan={preferred=null;openScanner()},
                                other={if(decks)tool="Import" else {preferred=unsorted.id;tab=3}})

                        }
                    }
                }
            }
            }
            if(cloud && !immersive && snack.currentSnackbarData==null)
                SyncStatus(account,Modifier.align(Alignment.BottomCenter))
            SnackbarHost(snack,Modifier.align(Alignment.BottomCenter))
        }
        if(!immersive && hub!="Draft" && sharedId==null && WindowInsets.ime.getBottom(androidx.compose.ui.platform.LocalDensity.current)==0)
            limited.current?.let{e->EventStrip(e,limited){limited.open(e.id)}}
        if(!immersive && WindowInsets.ime.getBottom(androidx.compose.ui.platform.LocalDensity.current)==0)TabBar(if(cardIdeas!=null)5 else if(hub.isEmpty() && sharedId==null)tab else -1){index->navigate{cardIdeas=null;socialPage="";linkedList=null;dismissShare();trading=false;hub="";tab=index;location=null;preferred=null}}
    }
    batch?.let { b ->
        AlertDialog(onDismissRequest={batch=null},title={Text("Import local copies?")},
            text={Text("${b.shelves.count{it.deck}} decks, ${b.shelves.count{!it.deck}} binders and ${b.cards.sumOf{it.qty}} cards. Each import creates separate copies. Sign out to view them. Cloud data is unchanged.")},
            confirmButton={TextButton(onClick={batch=null;perform("Backup imported"){db.importBackup(b)}}){Text("Import")}},
            dismissButton={TextButton(onClick={batch=null}){Text("Cancel")}})
    }
    heldShelfId?.let { id ->
        wantLists.find{it.id==id.wantListId()}?.let{list->
            WantListMenu(list,wantLists,heldAt,close={heldShelfId=null},save={updated->
                if(cloud)account.editWantList(updated)
                else guestWants=guestWants.copy(lists=guestWants.lists.map{if(it.id==updated.id)updated else it})
            },delete={
                if(cloud)account.deleteWantList(list.id)
                else guestWants=guestWants.delete(list.id)
            })
        }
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
    conversion?.let{updated->
        if(updated.virtual)AlertDialog(
            onDismissRequest={conversion=null},
            title={Text("Convert to virtual deck?")},
            text={Text("Every card in this deck will become a proxy. Owned copies will stay in your collection.")},
            confirmButton={TextButton(onClick={
                conversion=null
                if(cloud)account.rename(updated) else perform(""){db.rename(updated)}
            }){Text("Convert to virtual")}},
            dismissButton={TextButton(onClick={conversion=null}){Text("Cancel")}}
        )
        else ConvertDeckDialog(updated,shelves,groups,cloud,{conversion=null}){picks->
            conversion=null
            if(cloud){
                if(picks.isEmpty())account.rename(updated) else account.convertDeck(updated,picks)
            }else perform(""){db.convertDeck(updated,picks)}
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
        val deck=current?.deck==true && original.shelf==current.id
        val inventory=original.record?.startsWith("collection-item:")==true ||
            (!cloud && original.shelf in collectionIds)
        val live=when{
            deck -> groups[original.shelf]
            inventory -> groups[if(cloud)original.shelf else "all"]
            else -> null
        }
        val source=gallery.ifEmpty{listOf(original)}
        val slides=remember(source,live,snapshot.rev){
            if(deck || inventory)detailSlides(source,live.orEmpty()) else source
        }
        val index=source.indexOfFirst{it===original}.takeIf{it>=0}
            ?:source.indexOfFirst{it.copy(qty=0)==original.copy(qty=0)}
        val c=slides.getOrNull(index)?:original
        fun updatePreview(updated:Copy){
            gallery=source.mapIndexed{i,item->if(i==index)updated else item}
            inspect=updated
        }
        Details(offlineCards,c,if(index>=0)slides else listOf(c),{inspect=it},deck,commanderFormat(current?.format.orEmpty()),current?.virtual==true,current?.companion!=null,!commanderFormat(current?.format.orEmpty()) || current?.houseRules?.get("enableCommanderSideboards")==true,c.shelf !in listOf("playing","wants","friend-wants"),
            groups["all"].orEmpty().filter{it.name.equals(c.name,true)}.sumOf{it.qty},
            listOf(unsorted)+shelves.filterNot{it.deck},if(cloud) account else null,
            { id->inspect=null;preferred=null;tab=if(id.startsWith("deck:"))0 else 1;location=id },
            { updated ->
                if(c.shelf.isEmpty() || c.shelf=="wants") updatePreview(updated.copy(record=c.record).apply {wantedBy=c.wantedBy})
                else if(deck && updated.proxy!=c.proxy){
                    val next=updated.copy(foil=updated.foil && !updated.proxy,qty=1).also{
                        it.edition=c.edition
                        if(it.foil==c.foil)it.eur=c.eur
                    }
                    if(cloud)account.edit(c,0,next){updatePreview(next)}
                    else perform(""){
                        db.reclassify(c,next)
                        if(inspect===original)updatePreview(next)
                    }
                }else{
                    inspect=null
                    if(cloud)account.edit(c,0,updated) else perform("Updated ${c.name}"){db.reclassify(c,updated)}
                }
            },{inspect=null},{pending=Transfer(card=c)},
            { delta ->
                if(cloud && c.qty==0 && delta>0){
                    val target=if(deck)current else (shelves+unsorted).find{it.id==c.location}
                    if(target!=null && c.section !in listOf("Commander","Companion"))
                        account.add(target,listOf(c.printing),c.proxy,c.foil,emptyList(),board=if(deck)c.section else "")
                    else pending=Transfer(card=c)
                }else if(cloud)account.edit(c,delta)
                else perform(""){if(delta<0)db.subtract(c) else db.add(c.copy(qty=1))}
            },allowFriendAdd=friendWants!=null,
            removeWant=if(c.shelf=="wants" && current?.id!="proxies" &&
                (if(cloud)c.record!=null else guestWants.manual.any{it.name.equals(c.name,true)}))({card->
                if(cloud)account.want(card,true,current?.id.wantListId())
                else guestWants=guestWants.update(listOf(card),current?.id.wantListId(),true)
            }) else null,onAddPrinting={pending=Transfer(card=c,finishes=it?.finishes)},inspire={card->inspect=null;cardIdeas=card},tradeFriends=tradeMatches[c.name].orEmpty(),startTrade={invite->
                cardIdeas=null
                inspect=null
                tradeInvite=invite
                trading=true
            })
    }
    pending?.let { transfer ->
        val friendCard=transfer.card?.takeIf{it.shelf=="friend-wants"}
        val destination=if(friendCard!=null && photo(friendCard.printing)==null)transfer.copy(wantsOnly=true) else transfer
        Destination(destination,shelves,prices,current?.takeIf{it.deck}?.id?:preferred,{pending=null},allowWants=true,wantLists=wantLists,
            cloud=cloud,saving=account.busy,newScanDeck={deck->
                pending=null
                if(cloud)account.createFromScans(deck,transfer.scans)
                else perform("Added to ${deck.name}"){db.createFromScans(deck,transfer.scans)}
            },
            newWantList={name->
                val list=WantList(java.util.UUID.randomUUID().toString(),name,System.currentTimeMillis())
                saveTransfer(transfer,list.folder(),false,false,list)
            },
            tradeAction=friendWants?.forCard(friendCard){pending=null;inspect=null},
            searchDeck=preferred.takeIf{friendCard==null && tab==3 && !seeSpoilers && cardIdeas==null &&
                (transfer.card!=null || transfer.decksOnly)}) { target,proxy,foil ->
            saveTransfer(transfer,target,proxy,foil)
        }
    }
    SyncReview(account)
}

@Composable
internal fun Destination(transfer:Transfer,shelves:List<Shelf>,metrics:Map<String,ShelfMetrics>,
    preferred:String?,close:()->Unit,allowWants:Boolean=false,wantLists:List<WantList> = emptyList(),searchDeck:String?=null,tradeAction:Pair<String,()->Unit>?=null,
    cloud:Boolean=false,saving:Boolean=false,newScanDeck:((Shelf)->Unit)?=null,newWantList:(String)->Unit,save:(Shelf,Boolean,Boolean)->Unit) {
    val scanToDeck=transfer.scans.isNotEmpty() && !transfer.wantsOnly && !transfer.bindersOnly
    var newDeck by remember(transfer){mutableStateOf<Shelf?>(null)}
    if(newDeck!=null && newScanDeck!=null){
        ShelfDialog(requireNotNull(newDeck),cloud,"",{newDeck=null},newScanDeck,{},saving)
        return
    }
    val pinned=shelves.find{it.deck && it.id==searchDeck}?.takeUnless{
        transfer.wantsOnly || transfer.bindersOnly || transfer.moving || transfer.scans.isNotEmpty()
    }
    var expanded by remember(transfer,pinned?.id){mutableStateOf(false)}
    var creatingList by remember(transfer){mutableStateOf(false)}
    if(creatingList)WantListName(wantLists,{creatingList=false},save=newWantList)
    val canWant=pinned==null && remember(transfer,allowWants){
        allowWants && !transfer.bindersOnly && !transfer.decksOnly && !transfer.moving && transfer.wantCards().isNotEmpty()
    }
    var virtualTarget by remember(transfer){mutableStateOf<Shelf?>(null)}
    virtualTarget?.let{target->
        AlertDialog(onDismissRequest={virtualTarget=null},title={Text("Add as proxies?")},
            text={Text("${target.name} is a virtual deck. Cards will be added as proxies. Your physical copies will stay in their current collection, binder or deck.")},
            confirmButton={TextButton(onClick={virtualTarget=null;save(target,true,false)}){Text("Add")}},
            dismissButton={TextButton(onClick={virtualTarget=null}){Text("Cancel")}})
        return
    }
    val acquiring=transfer.card?.shelf=="wants"
    val wantedBy=transfer.card?.wantedBy.orEmpty()
    val eligible=shelves.filter{it.deck && !it.virtual && it.id in wantedBy}
    val canProxy=!transfer.bindersOnly && !transfer.wantsOnly && !transfer.moving && !acquiring && transfer.scans.isEmpty()
    var proxy by remember(transfer){mutableStateOf(false)}
    val single=transfer.card?:transfer.picks.singleOrNull()
    val chooseFoil=!transfer.wantsOnly && single!=null && !transfer.moving && (single.shelf.isEmpty() || acquiring)
    var finishes by remember(transfer){mutableStateOf(transfer.finishes)}
    LaunchedEffect(transfer){
        if(chooseFoil && finishes==null && photo(single.printing)!=null){
            try{finishes=api.get(single.printing).finishes}
            catch(e:kotlinx.coroutines.CancellationException){throw e}
            catch(_:Exception){ /* Offline, keep the selected finish. */ }
        }
    }
    val foil=if(chooseFoil)requiredFoil(finishes) ?: (single?.foil==true) else transfer.card?.foil==true
    // Proxies belong to decks. Never silently put a proxy into owned inventory.
    val collection=pinned==null && !transfer.wantsOnly && !proxy && !transfer.decksOnly
    val binders=if(collection)shelves.filterNot{it.deck}.sortedByDescending{it.id==preferred} else emptyList()
    val decks=when{
        transfer.wantsOnly || transfer.bindersOnly->emptyList()
        acquiring->eligible
        collection && transfer.picks.isNotEmpty()->emptyList()
        else->shelves.filter{it.deck}.sortedByDescending{it.id==preferred}
    }
    val decksFirst=scanToDeck || pinned!=null || acquiring || decks.any{it.id==preferred}
    val source=if(transfer.moving)transfer.picks.map{it.location?:it.shelf}.distinct().singleOrNull() else null
    val summary=remember(transfer){
        val names=listOfNotNull(transfer.card?.name)+transfer.picks.map{it.name}+transfer.scans.map{it.name}
        names.distinct().joinToString(", ",limit=5,truncated="…")
    }
    AlertDialog(onDismissRequest=close,title={
        Column(verticalArrangement=Arrangement.spacedBy(4.dp)){
            Text(if(transfer.wantsOnly)"Add to Wants" else if(transfer.moving)"Move Cards To" else "Add Cards To")
            Text(summary,color=Muted,style=MaterialTheme.typography.bodyMedium,maxLines=2,overflow=TextOverflow.Ellipsis)
        }
    },text={Column {
        if(canProxy)Row(Modifier.fillMaxWidth().toggleable(proxy,role=Role.Checkbox){proxy=it}
            .heightIn(min=44.dp),verticalAlignment=Alignment.CenterVertically){
            ProxyIcon()
            Text("Proxy",Modifier.weight(1f).padding(start=8.dp))
            Checkbox(proxy,onCheckedChange=null)
        }
        if(transfer.moving && source==unsorted.id && binders.isEmpty())Text("Create a binder first.")
        if(!collection && !canWant && decks.isEmpty())Text("Create a deck first.")
        if(eligible.isNotEmpty())Text("Choose a deck to replace one proxy, or store the card separately.",fontSize=13.sp)
        LazyColumn(Modifier.heightIn(max=340.dp)) {
            fun LazyListScope.destinations(title:String,rows:List<Shelf>,icon:Int){
                if(rows.isEmpty())return
                if(title.isNotEmpty())item{Box(Modifier.padding(top=10.dp,bottom=6.dp)){CategoryLabel(title)}}
                items(rows,key={it.id}) { s ->
                    HorizontalDivider(color=Foreground.copy(.1f))
                    Row(Modifier.fillMaxWidth().clickable(enabled=s.id!=source){
                        val asProxy=s.deck && (proxy || s.virtual)
                        val fromCollection=(transfer.picks+listOfNotNull(transfer.card)).any{card->
                            card.shelf in listOf("unsorted","all","playing") || shelves.any{!it.deck && it.id==card.shelf}
                        }
                        if(s.virtual && fromCollection)virtualTarget=s
                        else save(s,asProxy,!s.id.isWantFolder() && foil && !asProxy)
                    }.heightIn(min=48.dp).padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically){
                        Icon(androidx.compose.ui.res.painterResource(if(s.id.isWantFolder())R.drawable.web_heart else icon),null,Modifier.size(20.dp),tint=if(s.id==source)Muted else Accent)
                        Column(Modifier.weight(1f).padding(horizontal=10.dp)){
                            Text(s.name,color=if(s.id==source)Muted else Foreground,fontWeight=FontWeight.SemiBold)
                            if(acquiring && s.deck)Text("Replace proxy",color=Muted,fontSize=12.sp)
                            else if(s.virtual)Text("Virtual",color=Muted,fontSize=12.sp)
                            else if(s.id==source)Text("Current location",color=Muted,fontSize=12.sp)
                        }
                        val colors=metrics[s.id]?.colors.orEmpty()
                        if(s.deck && colors.isNotEmpty())Box(Modifier.semantics{
                            contentDescription=manaColorLabel(colors)
                        }){DeckGlyphs(colors.map{it.toString()})}
                    }
                }
            }
            if(tradeAction!=null)item{
                Row(Modifier.fillMaxWidth().clickable(onClick=tradeAction.second).heightIn(min=48.dp),
                    verticalAlignment=Alignment.CenterVertically){
                    Icon(androidx.compose.ui.res.painterResource(R.drawable.web_trade),null,Modifier.size(20.dp),tint=Accent)
                    Text(tradeAction.first,Modifier.padding(start=10.dp),fontWeight=FontWeight.SemiBold)
                }
            }
            if(scanToDeck && newScanDeck!=null){
                item{
                    CategoryLabel("Decks")
                    Row(Modifier.fillMaxWidth().clickable{newDeck=Shelf(name="",format="commander")}.heightIn(min=48.dp),
                        verticalAlignment=Alignment.CenterVertically){
                        Icon(androidx.compose.ui.res.painterResource(R.drawable.web_plus),null,Modifier.size(20.dp),tint=Accent)
                        Text("New deck",Modifier.padding(start=10.dp),fontWeight=FontWeight.SemiBold)
                    }
                }
                destinations("",decks,R.drawable.web_decks)
            }else if(pinned!=null){
                destinations("Decks",listOf(pinned),R.drawable.web_decks)
                val others=decks.filterNot{it.id==pinned.id}
                if(others.isNotEmpty()){
                    item{CategoryTitle("Other decks",others.size,!expanded){expanded=!expanded}}
                    if(expanded)destinations("",others,R.drawable.web_decks)
                }
            }else if(decksFirst)destinations("Decks",decks,R.drawable.web_decks)
            if(canWant){
                val targets=wantLists.map{it.folder()}.sortedByDescending{it.id==preferred}
                val general=if(transfer.wantsOnly)Shelf("wants","All wants") else wantsDestination
                destinations("Wants",listOfNotNull(general.takeUnless{acquiring})+targets,R.drawable.web_heart)
                item{
                    HorizontalDivider(color=Foreground.copy(.1f))
                    Row(Modifier.fillMaxWidth().clickable{creatingList=true}.heightIn(min=48.dp),
                        verticalAlignment=Alignment.CenterVertically){
                        Icon(androidx.compose.ui.res.painterResource(R.drawable.web_plus),null,Modifier.size(20.dp),tint=Accent)
                        Text("New want list",Modifier.padding(start=10.dp),fontWeight=FontWeight.SemiBold)
                    }
                }
            }
            destinations("Binders",binders,R.drawable.web_binder)
            destinations("Collection",listOfNotNull(unsorted.takeIf{collection}),R.drawable.web_library)
            if(!decksFirst)destinations("Decks",decks,R.drawable.web_decks)
        }
    }},confirmButton={TextButton(onClick=close){Text("Cancel")}})
}

@Composable
private fun ShelfDialog(s:Shelf,cloud:Boolean,mode:String,close:()->Unit,save:(Shelf)->Unit,delete:()->Unit,saving:Boolean=false) {
    var name by remember { mutableStateOf(s.name) }
    var format by remember { mutableStateOf(s.format) }
    var level by remember { mutableStateOf(s.bracket) }
    var sharing by remember { mutableStateOf(s.shareType ?: if(s.name.isEmpty())"friends" else "private") }
    var confirm by remember { mutableStateOf(mode=="Delete") }
    var description by remember{mutableStateOf(s.description.orEmpty())}
    var favorite by remember{mutableStateOf(s.fav)}
    var virtual by remember{mutableStateOf(s.virtual)}
    var rules by remember{mutableStateOf(s.houseRules.orEmpty())}
    val kind=if(s.deck) "deck" else "binder"
    AlertDialog(onDismissRequest=close,title={Text(if(confirm) (if(cloud) "Delete ${s.name}? Owned cards stay in your collection." else "Delete ${s.name} and its cards?") else if(mode=="Edit")"Rename deck" else if(mode=="Settings")"Deck settings" else (if(s.name.isEmpty()) "New " else "Edit ")+kind)},
        text={if(!confirm) Column(Modifier.verticalScroll(rememberScrollState())) {
            if(mode!="Settings")OutlinedTextField(name,{name=it.take(99)},label={Text("Name")},singleLine=true)
            if(cloud && s.deck && (mode=="Settings" || s.name.isEmpty()))ShareChoice(sharing){sharing=it}
            if(s.deck && mode!="Edit") Choice("Format",deckFormats.values.toList(),deckFormats[format.lowercase()] ?: format){ label->
                format=deckFormats.entries.first { it.value==label }.key
            }
            if(s.deck){
                @Composable fun option(label:String,enabled:Boolean,toggle:(Boolean)->Unit){
                    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                        CompactSwitch(enabled,toggle,Modifier.padding(end=10.dp))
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
                @Composable fun iconOption(label:String,checked:Boolean,icon:Int,toggle:(Boolean)->Unit){
                    Row(Modifier.fillMaxWidth().toggleable(checked,role=Role.Checkbox,onValueChange=toggle).heightIn(min=48.dp),
                        verticalAlignment=Alignment.CenterVertically){
                        Icon(androidx.compose.ui.res.painterResource(icon),null,Modifier.width(44.dp).height(24.dp),
                            tint=if(checked)Gold else Foreground)
                        Text(label,Modifier.padding(start=10.dp))
                    }
                }
                iconOption("Favorite",favorite,if(favorite)R.drawable.favorite_filled else R.drawable.web_favorite){favorite=it}
                if(s.name.isEmpty())iconOption("Virtual deck · proxies only",virtual,
                    if(virtual)R.drawable.proxy_filled else R.drawable.web_proxy){virtual=it}
                option("Suppress land calculator warning",rules["suppressLandWarning"]==true){
                    rules=rules+("suppressLandWarning" to it)
                }
                Text("House rules",color=AccentText)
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
        confirmButton={TextButton(enabled=!saving && name.isNotBlank() && (!s.deck || format.isNotBlank()),onClick={
            if(confirm) delete()
            else save(s.copy(name=name.trim(),format=format.trim(),fav=favorite,virtual=virtual,houseRules=rules,description=description,bracket=level,shareType=if(cloud)sharing else null))
        }){Text(if(confirm) "Delete" else "Save")}},
        dismissButton={TextButton(onClick=close){Text("Cancel")}})
}

