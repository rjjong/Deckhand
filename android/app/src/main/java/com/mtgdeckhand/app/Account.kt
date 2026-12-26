package com.mtgdeckhand.app

import kotlinx.coroutines.sync.withLock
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
import kotlinx.coroutines.flow.first

import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.LifecycleResumeEffect
import okhttp3.OkHttpClient
import retrofit2.*
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.*
import java.util.concurrent.TimeUnit

data class AccountReply(val csrf:String?, val user:Identity?,val unlinkCode:String?=null)
data class Identity(val id:String,val email:String,val username:String?=null)
data class Snapshot(val rev:Long, val shelves:List<Shelf>?, val cards:List<Copy>?,val tags:Map<String,List<String>>?=null,val trade:Trade?=null,val trends:List<Trend>?=null,val games:List<Match>?=null,val bracketMetadata:Boolean=false,val binderMetadata:Boolean=false,val coverMetadata:Boolean=false,val journalMetadata:Boolean=false,val landMetadata:Boolean=false,val shareMetadata:Boolean=false,val wantsMetadata:Boolean=false,val wantLists:List<WantList>?=null)
interface AccountApi {
    @POST("api/playgroup") suspend fun group(@Header("Cookie") cookie:String,
        @Header("x-csrf-token") csrf:String,@Body body:Map<String,String>):GroupReply
    @POST("api/account") suspend fun login(@Body credentials:Map<String,String>):Response<AccountReply>
    @POST("api/feedback") suspend fun sendFeedback(@Header("Cookie") cookie:String,
        @Header("x-csrf-token") csrf:String,@Body body:Map<String,String>):Response<Unit>
    @POST("api/account") suspend fun manage(@Header("Cookie") cookie:String,
        @Header("x-csrf-token") csrf:String,@Body body:Map<String,String>):Response<AccountReply>
    @POST("api/library") suspend fun exchange(@Header("Cookie") cookie:String,
        @Header("x-csrf-token") csrf:String,@Body body:Map<String,@JvmSuppressWildcards Any>):Snapshot
}

internal val accountApi by lazy {
    Retrofit.Builder().baseUrl("https://mtgdeckhand.com/")
        .client(OkHttpClient.Builder().followRedirects(false).retryOnConnectionFailure(true)
            .callTimeout(90,TimeUnit.SECONDS).build())
        .addConverterFactory(GsonConverterFactory.create()).build().create(AccountApi::class.java)
}

class AccountModel internal constructor(
    app:android.app.Application,
    readSession:(WorkspaceStore)->Session?,
    private val groupRequest:suspend (Session,Map<String,String>)->GroupReply =
        {session,data->accountApi.group(session.cookie,session.csrf,data)},
    private val request:suspend (Session,Map<String,Any>)->Snapshot
) : androidx.lifecycle.AndroidViewModel(app) {
    constructor(app:android.app.Application):this(app,WorkspaceStore::session,
        request={session,data->accountApi.exchange(session.cookie,session.csrf,data)})
    private val store=WorkspaceStore(app)
    private val gson=com.google.gson.Gson()
    private var session by mutableStateOf<Session?>(null)
    private var workspace by mutableStateOf(Workspace())
    internal val accountId get()=session?.owner
    val email get()=session?.email.orEmpty()
    internal fun sessionCookie()=session?.cookie
    val username get()=session?.username.orEmpty()
    internal var viewingPlaygroup=false
    internal var viewingTrade=false
    var social by mutableStateOf<GroupReply?>(null)
        private set
    suspend fun feedback(kind:String,title:String,message:String,version:String,image:ByteArray?):Int{
        val current=requireNotNull(session)
        val body=mutableMapOf("kind" to kind, "title" to title.trim(),"message" to message.trim(),"version" to version)
        if(image!=null)body["image"]=android.util.Base64.encodeToString(image,android.util.Base64.NO_WRAP)
        return accountApi.sendFeedback(current.cookie,current.csrf,body).code()
    }

    suspend fun group(op:String,vararg fields:Pair<String,String>):GroupReply {
        val s=requireNotNull(session)
        val params=mutableMapOf("op" to op,"federation" to "friends-v1",*fields)
        if(op=="status" && viewingPlaygroup)params["presence"]="1"
        if(op=="status" && viewingTrade)params["screen"]="trade"
        val reply=groupRequest(s,params)
        check(s.owner==session?.owner)
        if(reply.me!=null)social=reply
        return reply
    }
    val active get()=session!=null
    val snapshot get()=workspace.snapshot
    val displaySnapshot by derivedStateOf { workspace.preview() }
    private val writes=kotlinx.coroutines.sync.Mutex()
    private var persisted:Workspace?=null
    private var syncing=false
    val pending get()=workspace.changes
    val conflict get()=workspace.conflict
    var busy by mutableStateOf(false)
        private set
    var offline by mutableStateOf(false)
        private set
    var message by mutableStateOf("")
    var consume:suspend (List<Scan>)->Unit = { error("Scan history unavailable") }

    init {
        runAction {
            val saved=withContext(Dispatchers.IO){readSession(store)} ?: return@runAction
            restore(saved)
            sync()
        }
    }
    private suspend fun restore(saved:Session) {
        workspace=withContext(Dispatchers.IO){store.load(saved.owner)}
        persisted=workspace
        session=saved
    }
    private suspend fun clear() {
        session=null
        social=null
        writes.withLock { withContext(Dispatchers.IO){store.signOut()} }
        persisted=null
        workspace=Workspace()
        offline=false
    }
    private suspend fun checkpoint(next:Workspace) {
        workspace=next
        persist()
    }
    // Read the latest state under the lock so consecutive taps share a disk write.
    private suspend fun persist()=writes.withLock {
        val owner=session?.owner ?: return@withLock
        val next=workspace
        if(next===persisted)return@withLock
        try { withContext(Dispatchers.IO){store.save(owner,next)} }
        catch(e:java.io.IOException) {throw IllegalStateException("Local save failed",e)}
        persisted=next
    }
    private suspend fun exchange(data:Map<String,Any>):Snapshot {
        val s=requireNotNull(session)
        val result=request(s,data+("rev" to if(data["op"]=="read" && (snapshot.games==null || snapshot.wantLists==null || !snapshot.wantsMetadata || !snapshot.landMetadata || !snapshot.shareMetadata || !snapshot.journalMetadata || !snapshot.coverMetadata || !snapshot.binderMetadata || !snapshot.bracketMetadata)) -1L else snapshot.rev))
        offline=false
        if(result.shelves!=null)return result
        if(data["tradeOnly"]==true){
            check(result.rev==snapshot.rev+1 && result.trade!=null)
            return snapshot.copy(rev=result.rev,trade=result.trade)
        }
        return snapshot
    }
    private suspend fun sync(send:Boolean=true) {
        syncing=true
        try {
            persist()
            if(send)flush()
        } finally {syncing=false}
    }
    private suspend fun refreshSnapshot(){
        val fresh=exchange(mapOf("op" to "read"))
        if(fresh!==snapshot){
            val review=if(pending.isNotEmpty() && conflict.isEmpty() && fresh.rev!=snapshot.rev)
                "Review the updated library before continuing." else conflict
            checkpoint(workspace.copy(snapshot=fresh,conflict=review))
        }
    }
    private suspend fun flush() {
        if(pending.isEmpty() || conflict.isNotEmpty())refreshSnapshot()
        while(pending.isNotEmpty() && conflict.isEmpty()) {
            val edit=pending.first()
            persist()
            val json=com.google.gson.JsonParser.parseString(edit.payload).asJsonObject
            val data=json.entrySet().associate { it.key to it.value } + ("requestId" to edit.token)
            val result=try { exchange(data) }
            catch(e:HttpException) {
                if(e.code() !in listOf(400,409,413,422)) throw e
                val reason=e.response()?.errorBody()?.string().orEmpty()
                val why=when {
                    e.code()==409 -> "The library changed on another device. Check the latest cards before applying."
                    e.code()==413 -> "Account storage limit reached."
                    "playing" in reason -> "This copy is in use. Remove it from the deck first."
                    "virtual" in reason -> "Virtual decks only allow proxies."
                    "commander" in reason -> "Check the commander slots."
                    "basic" in reason -> "Basic lands aren't tracked in binders."
                    "format" in reason -> "Choose a supported format."
                    "missing" in reason -> "This copy or destination is no longer available."
                    else -> "This change was rejected. Check the card and destination."
                }
                checkpoint(workspace.copy(conflict=why))
                message="Review changes in Decks or Collection."
                refreshSnapshot()
                return
            }
            if(edit.scans.isNotEmpty()) consume(edit.scans)
            val rest=pending.drop(1)
            val changed=rest.isNotEmpty() && result.rev!=snapshot.rev+1
            checkpoint(Workspace(result,rest,if(changed) "Review the updated library before continuing." else ""))
        }
    }
    private fun runAction(block:suspend ()->Unit) {
        if(busy) { message="Sync in progress. Try again shortly.";return }
        busy=true
        viewModelScope.launch {
            try { block() }
            catch(e:CancellationException) {throw e}
            catch(e:HttpException) {
                if(e.code()==401 || e.code()==403) {
                    clear()
                    message="Session expired. Sign in again to resume."
                } else {
                    offline=true
                    message="Server unavailable. Pending changes will retry."
                }
            } catch(_:java.io.IOException) {
                if(!offline || !active) message=if(active) "Offline · saved changes will retry." else "Couldn’t connect or access local storage."
                offline=true
            } catch(_:Exception) {
                message="Couldn’t open or save the account library."
            } finally {busy=false}
        }
    }
    fun login(emailInput:String,password:String) = runAction {
        val response=accountApi.login(mapOf("op" to "login","email" to emailInput.trim(),"password" to password))
        if(!response.isSuccessful) {
            message=when(response.code()) {
                401 -> "Check your email and password."
                403 -> "Verify your email first."
                429 -> "Too many attempts. Try again later."
                else -> "Couldn’t sign in."
            }
            return@runAction
        }
        establish(response)
    }
    fun requestMail(op:String,email:String,password:String="",username:String="")=runAction {
        val fields=mapOf("op" to op,"email" to email.trim())+
            if(op=="register")mapOf("password" to password,"username" to username.trim()) else emptyMap()
        val response=accountApi.login(fields)
        message=when(response.code()){
            in 200..299->if(op=="forgot")"Check your inbox for a password reset link." else "Check your inbox for a verification link."
            429->"Too many requests. Try again later."
            400->"Check your email, username and password."
            else->"Email unavailable. Try again later."
        }
    }
    fun renameUser(name:String)=runAction {
        val current=requireNotNull(session)
        val reply=accountApi.manage(current.cookie,current.csrf,mapOf("op" to "username","username" to name.trim()))
        if(reply.isSuccessful){
            val next=current.copy(username=name.trim())
            withContext(Dispatchers.IO){store.signIn(next)}
            session=next
            message="Sharing name updated."
        }else message="Couldn’t update your username."
    }
    fun beginGoogle()=runAction {
        val flow=GoogleLogin.start()
        withContext(Dispatchers.IO){store.beginGoogle(flow)}
        getApplication<android.app.Application>().openDeckhandBrowser(flow.browserUri())
    }
    fun finishGoogle(uri:android.net.Uri) {
        viewModelScope.launch {
            snapshotFlow { busy }.first { !it }
            if(active) return@launch
            runAction {
                val flow=withContext(Dispatchers.IO){store.google()}
                val code=flow?.code(uri)
                if(flow==null || code==null) {
                    message="Start Google sign-in again from Deckhand."
                    return@runAction
                }
                withContext(Dispatchers.IO){store.endGoogle()}
                val result=accountApi.login(mapOf("op" to "google-redeem","code" to code,"verifier" to flow.verifier))
                if(result.isSuccessful) establish(result)
                else message="Google sign-in expired. Please start again."
            }
        }
    }
    private suspend fun establish(response:Response<AccountReply>) {
        val account=requireNotNull(response.body())
        val user=requireNotNull(account.user)
        val saved=Session(user.id,user.email,requireNotNull(response.headers()["Set-Cookie"]).substringBefore(';'),requireNotNull(account.csrf),user.username)
        restore(saved)
        withContext(Dispatchers.IO){store.signIn(saved)}
        sync()
    }
    fun refresh() { if(active && !busy) runAction {sync()} }
    fun deleteAccount(confirmation:String)=runAction {
        require(confirmation=="DELETE")
        val current=requireNotNull(session)
        val reply=accountApi.manage(current.cookie,current.csrf,mapOf("op" to "delete-account","confirmation" to confirmation))
        if(!reply.isSuccessful){
            message="Deletion was not confirmed. Check your connection and sign in again."
            return@runAction
        }
        clear()
        withContext(Dispatchers.IO){store.erase(current.owner)}
        message="Account deleted."
        reply.body()?.unlinkCode?.takeIf{it.matches(Regex("[a-f0-9]{64}"))}?.let { code->
            try {
                getApplication<android.app.Application>().openDeckhandBrowser(
                    android.net.Uri.parse("https://mtgdeckhand.com/api/google-login#unlink-$code"))
            } catch(_:android.content.ActivityNotFoundException) {
                message="Account deleted. Remove Deckhand in Google Account connections."
            }
        }
    }
    fun logout()=runAction {
        val s=requireNotNull(session)
        clear()
        try { accountApi.manage(s.cookie,s.csrf,mapOf("op" to "logout")) }
        catch(_:java.io.IOException) {message="Signed out locally. The server session will expire."}
    }
    private fun queue(label:String,data:Map<String,Any>,scans:List<Scan> = emptyList(),replacement:Copy?=null,onQueued:()->Unit={}) {
        if(!active || snapshot.rev<0) {message="Refresh the account library first.";return}
        if(conflict.isNotEmpty()) {message="Review pending changes first.";return}
        if(scans.isNotEmpty() && pending.any { it.scans.any { scan -> scan in scans } }) {
            message="Some of those scans are already pending.";return
        }
        val target=data["target"] as? String
        val preview=when {
            target==null || !target.startsWith("deck:") -> null
            replacement!=null -> DeckPreview(target,card=data["card"] as Copy,replacement=replacement)
            data["op"]=="rename" && data["fav"] is Boolean -> DeckPreview(target,data["fav"] as Boolean)
            data["op"]=="edit" && (data["delta"]==1 || data["delta"]==-1) ->
                DeckPreview(target,card=data["card"] as Copy,delta=data["delta"] as Int)
            else -> null
        }
        if(busy && (!syncing || preview==null)){
            message="Sync in progress. Try again shortly."
            return
        }
        val edit=PendingEdit(label,gson.toJson(data),scans,preview=preview)
        workspace=workspace.copy(changes=pending+edit)
        onQueued()
        if(!busy)runAction{sync(send=!offline)}
        else viewModelScope.launch {
            try {persist()} catch(e:CancellationException){throw e}
            catch(_:Exception){message="Local save failed. Refresh to retry."}
        }
    }
    fun resolve(apply:Boolean)=runAction {
        val remaining=if(apply) pending else pending.drop(1)
        val reviewNext=!apply && remaining.isNotEmpty()
        checkpoint(workspace.copy(changes=remaining,conflict=if(reviewNext) "Review the next change." else ""))
        sync()
    }
    fun importDeck(s:Shelf,cards:List<Copy>,proxy:Boolean)=queue("Import ${s.name}",mapOf(
        "op" to "import","shareType" to (s.shareType?:"private"),"name" to s.name,"format" to s.format,"proxy" to proxy,
        "boards" to cards.map{it.section},"ids" to cards.map{it.printing}))
    private fun options(s:Shelf):Map<String,Any> = if(!s.deck) s.binderSettings?.let{mapOf("binderSettings" to it)}.orEmpty() else mapOf(
        "shareType" to (s.shareType?:"private"),"description" to s.description.orEmpty(),"bracket" to (s.bracket?:0),"fav" to s.fav,"virtual" to s.virtual,"houseRules" to s.houseRules.orEmpty()) + s.landSettings?.let{mapOf("landSettings" to it)}.orEmpty()
    fun create(s:Shelf)=queue("Create ${s.name}",mapOf("op" to "create","name" to s.name,"format" to s.format)+options(s))
    fun convertDeck(s:Shelf,picks:Map<Copy,Int>){
        val chosen=picks.map{(copy,qty)->mapOf("record" to requireNotNull(copy.record),"qty" to qty)}
        queue("Convert ${s.name}",mapOf("op" to "rename","name" to s.name,"format" to s.format,
            "target" to s.id,"ownedCopies" to chosen)+options(s))
    }
    fun rename(s:Shelf)=queue("Update ${s.name}",mapOf("op" to "rename","name" to s.name,"format" to s.format,"target" to s.id)+options(s))
    fun cover(s:Shelf,card:Copy?)=queue("Cover art · ${s.name}",mapOf("op" to "cover",
        "target" to s.id,"printing" to card?.printing.orEmpty(),"name" to card?.name.orEmpty()))
    fun duplicate(s:Shelf,name:String)=queue("Duplicate ${s.name}",mapOf("op" to "duplicate","target" to s.id,"name" to name))
    fun delete(s:Shelf)=queue("Delete ${s.name}",mapOf("op" to "delete","target" to s.id))
    // A trade must be reviewed again after a revision change. Never replay it against a different draft.
    var tradePreview by mutableStateOf<Trade?>(null)
        private set
    fun trade(action:String,fields:Map<String,Any> = emptyMap(),preview:Copy?=null)=runAction {
        if(pending.isNotEmpty() || offline || snapshot.trade==null){
            message="Sync your account before trading."
            return@runAction
        }
        try {
            tradePreview=snapshot.trade?.previewEdit(action,fields,preview)
            val result=exchange(fields+mapOf("op" to "trade","action" to action,
                "tradeOnly" to (action!="confirm"),"requestId" to java.util.UUID.randomUUID().toString()))
            tradePreview=null
            if(action=="confirm"){
                checkpoint(Workspace(result))
                message="Trade complete"
            }else{
                // Draft edits are already durable on the server. Coalesce local writes.
                workspace=Workspace(result)
                viewModelScope.launch {
                    delay(250)
                    try { persist() } catch(e:CancellationException){throw e}
                    catch(_:Exception){message="Local save failed. Refresh to retry."}
                }
            }
        } catch(e:HttpException){
            if(e.code() !in listOf(400,409,413,422)) throw e
            if(e.code()==409)sync()
            val reason=e.response()?.errorBody()?.string().orEmpty()
            message=when{
                e.code()==409 -> "Library changed. Review the refreshed trade."
                "stock" in reason -> "Not enough spare copies in the original location."
                else -> "Check the selected printing and trade quantities."
            }
        } catch(_:java.io.IOException){
            offline=true
            message="Connection lost. Refresh the trade before retrying."
        } finally { tradePreview=null }
    }
    fun tag(c:Copy,value:String,remove:Boolean)=queue("Tag · $value",mapOf(
        "op" to "tag","name" to c.name,"value" to value,"remove" to remove))
    fun createWantList(name:String)=queue("New want list",mapOf("op" to "createWantList","name" to name))
    fun editWantList(list:WantList)=queue("Edit want list",mapOf(
        "op" to "editWantList","listId" to list.id,"name" to list.name,"shareType" to list.visibility))
    fun deleteWantList(id:String)=queue("Delete want list",mapOf("op" to "deleteWantList","listId" to id))
    fun addWants(cards:List<Copy>,listId:String?=null,scans:List<Scan> = emptyList(),newListName:String?=null){
        if(cards.size !in 1..300){message="Select up to 300 cards.";return}
        queue("Add to Wants",buildMap {
            put("op","want")
            put("cards",cards.map{mapOf("name" to it.name,"printing" to it.printing)})
            if(newListName!=null)put("newListName",newListName)
            else if(listId!=null)put("listId",listId)
        },scans)
    }
    fun want(c:Copy,remove:Boolean,listId:String?=null)=queue("Wants · ${c.name}",buildMap{
        put("op","want");put("name",c.name);put("printing",c.printing);put("remove",remove)
        if(listId!=null)put("listId",listId)
    })
    fun moveCollection(cards:List<Copy>,target:Shelf)=queue("Move to ${target.name}",mapOf(
        "op" to "moveCollection","target" to target.id,"selection" to cards.map{mapOf("record" to it.record,"qty" to it.qty)}))
    fun removeCollection(cards:List<Copy>)=queue("Remove from collection",mapOf(
        "op" to "removeCollection","selection" to cards.map{mapOf("record" to it.record,"qty" to it.qty)}))
    fun clearLifeHistory()=queue("Clear life tracker history",mapOf("op" to "clearLifeHistory"))
    fun saveGame(match:Match)=queue("Life Tracker save",match.checkpoint(System.currentTimeMillis()))
    fun log(deck:Shelf,game:Played,remove:Boolean)=queue("Game log · ${deck.name}",mapOf(
        "op" to "logGame","target" to deck.id)+(if(remove)mapOf("remove" to game.t) else mapOf("game" to game)))
    fun bulk(deck:Shelf,selection:List<Copy>,action:String)=queue("$action · ${deck.name}",mapOf(
        "op" to "bulk","target" to deck.id,"selection" to selection,"action" to action))
    fun edit(c:Copy,delta:Int,updated:Copy=c,onQueued:()->Unit={}) {
        val field=when {
            updated.printing!=c.printing -> "printing"
            updated.shelf!=c.shelf -> "binder"
            updated.proxy!=c.proxy -> "proxy"
            updated.foil!=c.foil -> "foil"
            else -> "section"
        }
        val value:Any=when(field) {"printing"->updated.printing;"binder"->updated.shelf;"foil"->updated.foil;"proxy"->updated.proxy;else->updated.section}
        val action=when(delta){1->"+1";-1->"−1";else->"$field → $value"}
        val destination=snapshot.shelves?.find {it.id==c.shelf}?.name ?: c.shelf
        queue("$action · ${c.name} · $destination",mapOf("op" to "edit","target" to (c.record?:c.shelf),
            "card" to c,"delta" to delta,"field" to field,"value" to value,"foil" to updated.foil),
            replacement=updated.takeIf{delta==0 && field in listOf("printing","foil","proxy")},onQueued=onQueued)
    }
    fun add(target:Shelf,ids:List<String>,proxy:Boolean,foil:Boolean,scans:List<Scan>,acquire:Boolean=false,acquireDeck:String="",board:String="") {
        if(ids.size>300) {message="Select up to 300 scans at a time.";return}
        if(ids.any { photo(it)==null }) {message="Find the exact printing in Search to add this card.";return}
        queue("Add ${ids.size} to ${target.name}",mapOf("op" to "add","target" to target.id,"ids" to ids,"proxy" to proxy,"foil" to foil,"acquire" to acquire,"acquireDeck" to acquireDeck,"board" to board),scans)
    }
}

@Composable
private fun AccountFields(account:AccountModel,username:String,change:(String)->Unit){
    OutlinedTextField(account.email,{},Modifier.fillMaxWidth(),singleLine=true,readOnly=true,label={Text("Email")})
    OutlinedTextField(username,{change(it.take(40))},Modifier.fillMaxWidth(),singleLine=true,
        isError='@' in username,label={Text("Username")},supportingText={Text("Shown on shared decks")})
    OutlinedTextField(account.social?.me?.handle.orEmpty(),{},Modifier.fillMaxWidth(),singleLine=true,
        readOnly=true,label={Text("User id")})
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AccountSheet(account:AccountModel,backup:()->Unit,invite:String?=null,close:()->Unit){
    var name by remember(account.email,account.username){mutableStateOf(account.username)}
    var deleting by remember(account.email){mutableStateOf(false)}
    var confirmation by remember(deleting){mutableStateOf("")}
    if(deleting){
        AlertDialog(onDismissRequest={deleting=false},title={Text("Delete account?")},
            text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(10.dp)){
                Text("Permanently delete ${account.email}, all synced data and pending edits, and sign out every device. This cannot be undone.")
                Text("Save a backup first. Local copies and published deck links will remain.")
                OutlinedTextField(confirmation,{confirmation=it},singleLine=true,label={Text("Type DELETE to confirm")})
            }},
            confirmButton={OutlinedButton(enabled=confirmation=="DELETE" && !account.busy,
                onClick={account.deleteAccount(confirmation);deleting=false;close()},
                border=BorderStroke(1.dp,IssueRed)){Text("Delete account",color=if(confirmation=="DELETE")IssueRed else Muted)}},
            dismissButton={TextButton(onClick={deleting=false}){Text("Cancel")}})
        return
    }
    val changed=account.active && name.trim()!=account.username
    fun finish(){
        if(changed){
            if(account.busy || '@' in name)return
            account.renameUser(name)
        }
        close()
    }
    AlertDialog(onDismissRequest=::finish,title={Text("Account & Sync")},text={
        Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(10.dp)){
            if(account.active){
                Text(if(account.offline)"Offline" else if(account.pending.isNotEmpty())"Syncing…" else "Signed in",
                    color=if(account.offline)Gold else Mint)
                AccountFields(account,name){name=it}
            }
            if(!account.active)PeerShareButton(invite,Modifier.fillMaxWidth())
            AccountRow(account)
            HubRow(R.drawable.web_export,"Backup & restore","Save a copy or import a backup",backup)
            if(account.active)FlowRow(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp,Alignment.CenterHorizontally)){
                OutlinedButton(enabled=!account.busy,onClick={deleting=true},
                    border=BorderStroke(1.dp,IssueRed),contentPadding=PaddingValues(horizontal=12.dp)){
                    Text("Delete account",color=IssueRed)
                }
                OutlinedButton(enabled=!account.busy && !changed,onClick=account::logout,
                    border=BorderStroke(1.dp,Foreground),contentPadding=PaddingValues(horizontal=12.dp)){
                    Text("Sign out",color=Foreground)
                }

            }
        }
    },confirmButton={TextButton(enabled=!changed || (!account.busy && '@' !in name),onClick=::finish){Text("Done")}},
        dismissButton={if(changed)TextButton(onClick=close){Text("Cancel")}})
}

private const val MIN_PASSWORD_LENGTH = 10
internal fun validNewPassword(value:String) = value.codePointCount(0,value.length) in MIN_PASSWORD_LENGTH..128

@Composable
fun AccountRow(account:AccountModel,compact:Boolean=false) {
    var dialog by remember { mutableStateOf(false) }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var mode by remember{mutableStateOf("login")}
    var username by remember(account.username){mutableStateOf(account.username)}
    fun close(){dialog=false;password="";mode="login"}
    LaunchedEffect(account.active){if(account.active) close()}
    if(!account.active)Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
        if(!compact)Text("Local library",Modifier.weight(1f),color=Mint)
        OutlinedButton(border=BorderStroke(1.dp,Foreground),enabled=!account.busy,onClick={dialog=true}){Text("Sign in",color=Foreground)}
    }
    if(account.busy && !account.active) Loading(compact=true)
    if(account.active && account.offline) Text("Offline · showing last saved library",color=Gold)
    if(account.pending.isNotEmpty()) {
        val review=account.conflict.isNotEmpty()
        Surface(shape=RoundedCornerShape(14.dp),color=Glass) {
            Column(Modifier.fillMaxWidth().padding(12.dp)) {
                Text("${account.pending.size} pending · ${account.pending.first().label}",color=Gold)
                if(review) {
                    Text(account.conflict)
                    Row {
                        TextButton(enabled=!account.busy,onClick={account.resolve(false)}) {Text("Skip change")}
                        TextButton(enabled=!account.busy && !account.offline,onClick={account.resolve(true)}) {Text("Apply change")}
                    }
                } else Text("Changes appear here until the server confirms them.",fontSize=12.sp)
            }
        }
    }
    if(dialog){
        var reveal by remember(mode){mutableStateOf(false)}
        val title=when(mode){"register"->"Create account";"forgot"->"Reset password";else->"Sign in"}
        val valid=when(mode){"register"->validNewPassword(password) && username.isNotBlank() && '@' !in username;"login"->password.isNotEmpty();else->true}
        AlertDialog(onDismissRequest={close()},title={Text(title)},
            properties=androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth=false),
            modifier=Modifier.padding(horizontal=12.dp).widthIn(max=420.dp).fillMaxWidth(),
            text={Column(Modifier.verticalScroll(rememberScrollState())) {
                if(mode=="login")Button(modifier=Modifier.fillMaxWidth().padding(vertical=8.dp).heightIn(min=48.dp),border=BorderStroke(1.dp,Color(0xff747775)),contentPadding=PaddingValues(horizontal=10.dp),colors=ButtonDefaults.buttonColors(containerColor=Color.White,contentColor=Color.Black),
                    enabled=!account.busy,onClick={close();account.beginGoogle()}) {
                    Image(androidx.compose.ui.res.painterResource(R.drawable.google_g),null,Modifier.requiredSize(22.dp))
                    Spacer(Modifier.width(10.dp))
                    Text("Sign in with Google",fontWeight=FontWeight.Bold)
                }
                OutlinedTextField(email,{email=it},modifier=Modifier.fillMaxWidth(),label={Text("Email")},singleLine=true)
                if(mode=="register")OutlinedTextField(username,{username=it.take(40)},modifier=Modifier.fillMaxWidth(),label={Text("Username")},singleLine=true)
                if(mode=="login" || mode=="register")OutlinedTextField(password,{password=it},modifier=Modifier.fillMaxWidth(),label={Text("Password")},singleLine=true,
                    keyboardOptions=androidx.compose.foundation.text.KeyboardOptions(keyboardType=androidx.compose.ui.text.input.KeyboardType.Password),
                    visualTransformation=if(reveal) androidx.compose.ui.text.input.VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon={TextButton(onClick={reveal=!reveal}){Text(if(reveal)"Hide" else "Show")}})
                if(mode=="register")Text("$MIN_PASSWORD_LENGTH–128 characters",fontSize=13.sp)
                if(mode=="login"){
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                        TextButton(onClick={mode="register";password=""},contentPadding=PaddingValues(3.dp),modifier=Modifier.weight(1f)){
                            Text("Create account",fontSize=13.sp)
                        }
                        TextButton(onClick={mode="forgot";password=""},contentPadding=PaddingValues(3.dp),modifier=Modifier.weight(1f)){
                            Text("Forgot password?",fontSize=13.sp)
                        }
                    }
                }else TextButton(onClick={mode="login";password=""}){Text("Back to sign in")}
            }},
            confirmButton={OutlinedButton(border=BorderStroke(1.dp,Foreground),enabled=email.isNotBlank() && valid && !account.busy,onClick={
                if(mode=="login")account.login(email,password) else account.requestMail(mode,email,password,username)
                close()
            }){Text(title)}},dismissButton={TextButton(onClick={close()}){Text("Cancel")}})
    }
}

@Composable
fun RefreshAccount(account:AccountModel) {
    LifecycleResumeEffect(account.active) {
        val job=if(account.active) CoroutineScope(Dispatchers.Main.immediate).launch {
            while(isActive) {
                account.refresh()
                delay(30000)
            }
        } else null
        onPauseOrDispose { job?.cancel() }
    }
}
