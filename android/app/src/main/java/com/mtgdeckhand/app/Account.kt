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

data class AccountReply(val csrf:String?, val user:Identity?)
data class Identity(val id:String,val email:String)
data class Snapshot(val rev:Long, val shelves:List<Shelf>?, val cards:List<Copy>?,val tags:Map<String,List<String>>?=null,val trade:Trade?=null)
interface AccountApi {
    @POST("api/account") suspend fun login(@Body credentials:Map<String,String>):Response<AccountReply>
    @POST("api/account") suspend fun logout(@Header("Cookie") cookie:String,
        @Header("x-csrf-token") csrf:String,@Body body:Map<String,String>):Response<Unit>
    @POST("api/library") suspend fun exchange(@Header("Cookie") cookie:String,
        @Header("x-csrf-token") csrf:String,@Body body:Map<String,@JvmSuppressWildcards Any>):Snapshot
}

private val accountApi by lazy {
    Retrofit.Builder().baseUrl("https://mtgdeckhand.com/")
        .client(OkHttpClient.Builder().followRedirects(false).retryOnConnectionFailure(true)
            .callTimeout(90,TimeUnit.SECONDS).build())
        .addConverterFactory(GsonConverterFactory.create()).build().create(AccountApi::class.java)
}

class AccountModel(app:android.app.Application) : androidx.lifecycle.AndroidViewModel(app) {
    private val store=WorkspaceStore(app)
    private val gson=com.google.gson.Gson()
    private var session by mutableStateOf<Session?>(null)
    private var workspace by mutableStateOf(Workspace())
    val email get()=session?.email.orEmpty()
    val active get()=session!=null
    val snapshot get()=workspace.snapshot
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
            val saved=withContext(Dispatchers.IO){store.session()} ?: return@runAction
            restore(saved)
            sync()
        }
    }
    private suspend fun restore(saved:Session) {
        workspace=withContext(Dispatchers.IO){store.load(saved.owner)}
        session=saved
    }
    private suspend fun clear() {
        withContext(Dispatchers.IO){store.signOut()}
        session=null
        workspace=Workspace()
        offline=false
    }
    private suspend fun checkpoint(next:Workspace) {
        val owner=requireNotNull(session).owner
        try { withContext(Dispatchers.IO){store.save(owner,next)} }
        catch(e:java.io.IOException) {throw IllegalStateException("Local save failed",e)}
        workspace=next
    }
    private suspend fun exchange(data:Map<String,Any>):Snapshot {
        val s=requireNotNull(session)
        val result=accountApi.exchange(s.cookie,s.csrf,data+("rev" to if(data["op"]=="read" && snapshot.trade==null) -1L else snapshot.rev))
        offline=false
        return if(result.shelves!=null) result else snapshot
    }
    private suspend fun sync() {
        val flushing=pending.isNotEmpty() && conflict.isEmpty()
        while(pending.isNotEmpty() && conflict.isEmpty()) {
            val edit=pending.first()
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
                break
            }
            if(edit.scans.isNotEmpty()) consume(edit.scans)
            val rest=pending.drop(1)
            val changed=rest.isNotEmpty() && result.rev!=snapshot.rev+1
            checkpoint(Workspace(result,rest,if(changed) "Review the updated library before continuing." else ""))
            message="Saved · "+edit.label
        }
        if(flushing && pending.isEmpty()) return
        val fresh=exchange(mapOf("op" to "read"))
        if(fresh!==snapshot) checkpoint(workspace.copy(snapshot=fresh))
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
    fun beginGoogle()=runAction {
        val flow=GoogleLogin.start()
        withContext(Dispatchers.IO){store.beginGoogle(flow)}
        val intent=android.content.Intent(android.content.Intent.ACTION_VIEW,flow.browserUri())
            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        getApplication<android.app.Application>().startActivity(intent)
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
        val saved=Session(user.id,user.email,requireNotNull(response.headers()["Set-Cookie"]).substringBefore(';'),requireNotNull(account.csrf))
        restore(saved)
        withContext(Dispatchers.IO){store.signIn(saved)}
        sync()
    }
    fun refresh() { if(active && !busy) runAction {sync()} }
    fun logout()=runAction {
        val s=requireNotNull(session)
        clear()
        try { accountApi.logout(s.cookie,s.csrf,mapOf("op" to "logout")) }
        catch(_:java.io.IOException) {message="Signed out locally. The server session will expire."}
    }
    private fun queue(label:String,data:Map<String,Any>,scans:List<Scan> = emptyList())=runAction {
        if(!active || snapshot.rev<0) {message="Refresh the account library first.";return@runAction}
        if(conflict.isNotEmpty()) {message="Review pending changes first.";return@runAction}
        if(scans.isNotEmpty() && pending.any { it.scans.any { scan -> scan in scans } }) {
            message="Some of those scans are already pending.";return@runAction
        }
        val edit=PendingEdit(label,gson.toJson(data),scans)
        checkpoint(workspace.copy(changes=pending+edit))
        message="Queued · $label"
        if(!offline) sync()
    }
    fun resolve(apply:Boolean)=runAction {
        val remaining=if(apply) pending else pending.drop(1)
        val reviewNext=!apply && remaining.isNotEmpty()
        checkpoint(workspace.copy(changes=remaining,conflict=if(reviewNext) "Review the next change." else ""))
        sync()
    }
    fun create(s:Shelf)=queue("Create ${s.name}",mapOf("op" to "create","name" to s.name,"format" to s.format))
    fun rename(s:Shelf)=queue("Update ${s.name}",mapOf("op" to "rename","name" to s.name,"format" to s.format,"target" to s.id))
    fun delete(s:Shelf)=queue("Delete ${s.name}",mapOf("op" to "delete","target" to s.id))
    // A trade must be reviewed again after a revision change. Never replay it against a different draft.
    fun trade(action:String,fields:Map<String,Any> = emptyMap())=runAction {
        if(pending.isNotEmpty() || offline || snapshot.trade==null){
            message="Sync your account before trading."
            return@runAction
        }
        try {
            val result=exchange(fields+mapOf("op" to "trade","action" to action,"requestId" to java.util.UUID.randomUUID().toString()))
            checkpoint(Workspace(result))
            message=when(action){"confirm"->"Trade complete";"add"->"Added to trade";else->"Trade updated"}
        } catch(e:HttpException){
            if(e.code() !in listOf(400,409,413,422)) throw e
            if(e.code()==409)sync()
            message=when{
                e.code()==409 -> "Library changed. Review the refreshed trade."
                "stock" in e.response()?.errorBody()?.string().orEmpty() -> "Not enough spare copies in the original location."
                else -> "Check the selected printing and trade quantities."
            }
        } catch(_:java.io.IOException){
            offline=true
            message="Connection lost. Refresh the trade before retrying."
        }
    }
    fun tag(c:Copy,value:String,remove:Boolean)=queue("Tag · $value",mapOf(
        "op" to "tag","name" to c.name,"value" to value,"remove" to remove))
    fun want(c:Copy,remove:Boolean)=queue("Wants · ${c.name}",mapOf(
        "op" to "want","name" to c.name,"printing" to c.printing,"remove" to remove))
    fun edit(c:Copy,delta:Int,updated:Copy=c) {
        val field=when {
            updated.printing!=c.printing -> "printing"
            updated.shelf!=c.shelf -> "binder"
            updated.foil!=c.foil -> "foil"
            updated.proxy!=c.proxy -> "proxy"
            else -> "section"
        }
        val value:Any=when(field) {"printing"->updated.printing;"binder"->updated.shelf;"foil"->updated.foil;"proxy"->updated.proxy;else->updated.section}
        val action=when(delta){1->"+1";-1->"−1";else->"$field → $value"}
        val destination=snapshot.shelves?.find {it.id==c.shelf}?.name ?: c.shelf
        queue("$action · ${c.name} · $destination",mapOf("op" to "edit","target" to (c.record?:c.shelf),
            "card" to c,"delta" to delta,"field" to field,"value" to value))
    }
    fun add(target:Shelf,ids:List<String>,proxy:Boolean,foil:Boolean,scans:List<Scan>,acquire:Boolean=false) {
        if(ids.size>300) {message="Select up to 300 scans at a time.";return}
        if(ids.any { photo(it)==null }) {message="Find the exact printing in Search to add this card.";return}
        queue("Add ${ids.size} to ${target.name}",mapOf("op" to "add","target" to target.id,"ids" to ids,"proxy" to proxy,"foil" to foil,"acquire" to acquire),scans)
    }
}

@Composable
fun AccountRow(account:AccountModel) {
    var dialog by remember { mutableStateOf(false) }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    fun close(){dialog=false;password=""}
    LaunchedEffect(account.active){if(account.active) close()}
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
        if(account.active) {
            Text(account.email,Modifier.weight(1f),fontSize=13.sp,maxLines=1)
            TextButton(enabled=!account.busy,onClick={account.refresh()}){Text("Refresh")}
            TextButton(enabled=!account.busy,onClick={account.logout()}){Text("Sign out")}
        } else {
            Text("Local library",Modifier.weight(1f),color=Mint)
            TextButton(enabled=!account.busy,onClick={dialog=true}){Text("Sign in")}
        }
    }
    if(account.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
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
    if(dialog) AlertDialog(onDismissRequest={close()},title={Text("Account & Sync")},
        text={Column(Modifier.verticalScroll(rememberScrollState())) {
            Text("Open your web decks and binders. Local copies stay separate. Your session and library are saved securely on this device.")
            FilledTonalButton(modifier=Modifier.fillMaxWidth().padding(vertical=10.dp),
                enabled=!account.busy,onClick={close();account.beginGoogle()}) { Text("Sign in with Google") }
            OutlinedTextField(email,{email=it},label={Text("Email")},singleLine=true)
            OutlinedTextField(password,{password=it},label={Text("Password")},singleLine=true,
                visualTransformation=PasswordVisualTransformation())
        }},
        confirmButton={TextButton(enabled=email.isNotBlank() && password.isNotEmpty() && !account.busy,
            onClick={account.login(email,password);close()}) {Text("Sign in")}},
        dismissButton={TextButton(onClick={close()}){Text("Cancel")}})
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
