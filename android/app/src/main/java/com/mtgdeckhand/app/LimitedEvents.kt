package com.mtgdeckhand.app

import android.os.SystemClock
import androidx.compose.runtime.*
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.google.gson.JsonParser
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.*
import retrofit2.HttpException
import java.util.concurrent.TimeUnit

data class LimitedAlert(val code:String,val stamp:Long,val kind:String,val body:String)
data class PackRef(val id:String,val pack:Int)
data class BoosterCard(val id:String,val name:String,val setName:String="",val number:String="",val foil:Boolean=false):java.io.Serializable
internal data class PackSlot(val event:String,val seat:String,val pack:Int,val receipt:String=""):java.io.Serializable
data class LimitedSeat(val id:String,val name:String,val status:String,val guest:Boolean=false,
    val ghost:Boolean=false,val dropped:Boolean=false,val returned:Boolean=false,val photos:List<PackRef> = emptyList(),val handle:String?=null,
    val archive:List<PackRef> = emptyList(),val accountless:Boolean=false,val bracket:Int=0){
    val hasPacks get()=archive.isNotEmpty() || photos.isNotEmpty()
    fun recorded(pack:Int)=archive.any{it.pack==pack} || photos.any{it.pack==pack}
}
data class LimitedResult(val a:Int=0,val b:Int=0,val d:Int=0,val by:String?=null,val token:String?=null,val winner:String?=null)
data class LimitedTable(val id:String,val a:String,val b:String?,val extra:Long,
    val result:LimitedResult?,val proposed:LimitedResult?,val pod:List<String>?=null){
    val members get()=pod?:listOfNotNull(a,b)
    fun has(seat:String)=seat in members
}
data class LimitedStanding(val id:String,val pts:Int,val w:Int,val l:Int,val d:Int)
data class LimitedSet(val name:String,val code:String,val size:Int)
data class LimitedReply(val now:Long,val events:List<LimitedEvent>?=null,val event:LimitedEvent?=null,
    val cards:List<BoosterCard>?=null,val qr:String?=null,val image:String?=null,val sets:List<LimitedSet>?=null)
data class LimitedEvent(
    val id:String="",val name:String="",val kind:String="draft",val rev:Int=0,
    val setName:String="",val setCode:String="",val art:String?=null,val location:String="",val startAt:Long=0,
    val calendarEnd:Long=0,
    val capacity:Int=8,val guests:Boolean=true,val ghosting:Boolean=false,val packs:Int=3,val size:Int=14,
    val pickTimer:Boolean=false,val autoReady:Boolean=true,val review:Int=60,
    val buildMinutes:Int=30,val roundMinutes:Int=50,val rounds:Int=0,val bestOf:Int=3,val confirm:Boolean=true,
    val players:List<LimitedSeat> = emptyList(),val seats:List<String> = emptyList(),
    val me:String="",val status:String="",val host:String="",val organizer:String="",
    val phase:String="lobby",val ends:Long=0,val remaining:Long=0,val totalRounds:Int=0,
    val pack:Int=0,val pick:Int=0,val openingReady:Boolean?=null,val ready:List<String> = emptyList(),
    val matches:List<List<LimitedTable>> = emptyList(),val standings:List<LimitedStanding> = emptyList(),
    val mode:String="casual",val format:String="commander",val bracket:Int=0
){
    val managing get()=me.isNotEmpty() && host==me
    val finished get()=phase=="done" || phase=="cancelled"
    val active get()=!finished && phase!="lobby" && (managing || status=="in")
    val awaitingReturn get()=finished && players.any{it.ghost && !it.returned && it.hasPacks}
    val draft get()=kind=="draft"
    val constructed get()=kind=="constructed"
    val casual get()=constructed && mode=="casual"
    val pods get()=constructed && commanderFormat(format) && format!="duel"
    val formatName get()=deckFormats[format]?:"Constructed"
    val constructedName get()=formatName+if(casual)" meetup" else " tournament"
    val kindName get()=when{
        constructed->(if(casual)"Casual" else "Professional")+" · "+formatName
        draft->"Booster Draft"
        else->"Sealed"
    }
    val requiredBracket get()=if(constructed && !casual && format=="commander")bracket else 0
    val pendingBracket get()=roster.filter{requiredBracket>0 && it.bracket!=requiredBracket}
    val roster get()=players.filter{it.status=="in" && !it.dropped}
    val own get()=players.find{it.id==me}
    val round get()=matches.lastOrNull().orEmpty()
    val table get()=round.find{it.has(me)}
    val packRange get()=if(draft)pack..pack else 1..packs
    val readyToOpen get()=openingReady ?: roster.filter{it.ghost}.all{p->packRange.all{n->p.recorded(n)}}
    val phaseName get()=when(phase){
        "seating"->"Seating"
        "opening"->if(draft)"Open pack $pack of $packs" else "Open your boosters"
        "pick"->"Pack $pack of $packs"+if(pickTimer)" · Pick $pick" else ""
        "review"->"Review pack $pack"
        "build"->"Deck construction"
        "round"->"Round ${matches.size} of $totalRounds"
        "casual"->"Playing"
        "done"->if(casual)"Finished" else "Final standings"
        "cancelled"->"Cancelled"
        else->if(status=="requested")"Waiting for approval" else if(casual)"Scheduled" else "Lobby"
    }
    fun player(id:String?)=players.find{it.id==id}?.name ?: "Bye"
    fun timeLeft(now:Long,extra:Long=0)=if(remaining>0)remaining+extra else (ends+extra-now).coerceAtLeast(0)
}

internal data class LimitedMenuCounts(val active:Int,val invited:Int,val scheduled:Int,val nextStart:Long?)

internal fun limitedMenuCounts(events:List<LimitedEvent>,now:Long):LimitedMenuCounts {
    var active=0
    var invited=0
    var scheduled=0
    var next:Long?=null
    for(e in events)when{
        e.active->active++
        e.phase=="lobby" && e.status=="invited"->invited++
        e.phase=="lobby" && (e.managing || e.status=="in") && e.startAt>now->{
            scheduled++
            next=minOf(next?:Long.MAX_VALUE,e.startAt)
        }
    }
    return LimitedMenuCounts(active,invited,scheduled,next)
}

internal fun eventTime(ms:Long):String {
    val seconds=(ms.coerceAtLeast(0)+999)/1000
    return "%02d:%02d".format(seconds/60,seconds%60)
}

private val liveClient by lazy { OkHttpClient.Builder().pingInterval(25,TimeUnit.SECONDS).followRedirects(false).build() }
internal val LocalLimited=staticCompositionLocalOf<LimitedController?> { null }

// This key resumes approved seats on this device. No account or public seat ID is used.
private fun guestKey(prefs:android.content.SharedPreferences):String =
    prefs.getString("key",null) ?: java.util.UUID.randomUUID().toString().replace("-","").also{
        prefs.edit().putString("key",it).apply()
    }

@Stable
internal class LimitedController(
    private val session:Session?, private val scope:CoroutineScope,
    val show:(String)->Unit,
    initialCode:String="", initialMatch:String?=null, initialPack:PackSlot?=null,
    private val guestPrefs:android.content.SharedPreferences?=null,
    private val send:suspend (Session?,Map<String,Any>)->LimitedReply={s,data->
        if(s!=null)accountApi.limited(s.cookie,s.csrf,data)
        else accountApi.guestEvent(guestKey(requireNotNull(guestPrefs)),data)
    }
){
    var events by mutableStateOf<List<LimitedEvent>>(emptyList())
        private set
    var selected by mutableStateOf<LimitedEvent?>(null)
        private set
    var code by mutableStateOf(initialCode)
        private set
    var busy by mutableStateOf(false)
        private set
    var connected by mutableStateOf(false)
        private set
    var problem by mutableStateOf("")
    var offset by mutableLongStateOf(System.currentTimeMillis()-SystemClock.elapsedRealtime())
        private set
    var fullTable by mutableStateOf(initialMatch)
    var booster by mutableStateOf(initialPack)
    val drafts=mutableStateMapOf<PackSlot,List<BoosterCard>>()
    val current get()=events.firstOrNull{it.active && it.id==code} ?: events.firstOrNull{it.active}
    val loggedIn get()=session!=null
    val guestName get()=if(loggedIn)"" else guestPrefs?.getString("name",null).orEmpty()
    private val mutex=Mutex()
    private val refresh=Channel<Unit>(Channel.CONFLATED)
    fun now()=SystemClock.elapsedRealtime()+offset
    fun reload(){ refresh.trySend(Unit) }
    fun open(value:String){
        if(value!=code){selected=events.find{it.id==value && !it.finished};code=value;fullTable=null;booster=null}
        problem=""
        show("Draft")
        reload()
    }
    fun home(){code="";selected=null;fullTable=null;booster=null;problem="";reload()}
    suspend fun request(data:Map<String,Any>)=send(session,data)
    private suspend fun synced(data:Map<String,Any>):LimitedReply{
        val before=SystemClock.elapsedRealtime()
        val result=request(data)
        val after=SystemClock.elapsedRealtime()
        if(after-before<2000 || !connected)offset=result.now-(before+after)/2
        connected=true
        return result
    }
    fun action(op:String,vararg fields:Pair<String,Any>,completed:()->Unit={}){
        if(busy)return
        val target=code
        val args=mapOf("op" to op,"id" to target,"rev" to (selected?.rev?:0))+fields
        busy=true
        problem=""
        scope.launch{
            try{
                val response=mutex.withLock{synced(args)}
                if(op=="join" && !loggedIn && response.event!=null){
                    guestPrefs?.edit()?.putString("name",args["username"] as String)?.apply()
                }
                if(op=="clear-history"){
                    events=requireNotNull(response.events)
                    if(selected?.finished==true && events.none{it.id==code})home()
                    completed()
                }else if(code==target){
                    val e=requireNotNull(response.event)
                    code=e.id;selected=e
                    events=listOf(e)+events.filterNot{it.id==e.id}
                    if(op=="decline")home()
                    completed()
                }
                reload()
            }catch(cancel:CancellationException){throw cancel}
            catch(err:Exception){
                problem=if(err is HttpException)runCatching{
                    JsonParser.parseString(err.response()?.errorBody()?.string()).asJsonObject["error"].asString
                }.getOrNull()?:"Check the latest event details."
                else "Connection lost. Check the latest event before retrying."
                reload()
            }finally{busy=false}
        }
    }
    private suspend fun update(){
        mutex.withLock{
            val target=code
            val list=synced(mapOf("op" to "list")).events.orEmpty()
            events=list
            if(target.isEmpty() || code!=target)return
            val summary=list.find{it.id==target}
            val detail=if(summary==null || summary.finished)
                synced(mapOf("op" to "get","id" to target)).event else summary
            if(code==target){
                selected=detail
                if(detail?.table?.id!=fullTable || detail?.phase!="round")fullTable=null
            }
        }
    }
    suspend fun monitor()=coroutineScope {
        val s=session
        val live=mutableStateOf(false)
        if(s!=null)launch {
            val request=Request.Builder().url("wss://mtgdeckhand.com/api/events/live")
                .header("Cookie",s.cookie).header("x-csrf-token",s.csrf).build()
            while(isActive){
                val closed=CompletableDeferred<Unit>()
                val ws=liveClient.newWebSocket(request,object:WebSocketListener(){
                    override fun onOpen(webSocket:WebSocket,response:Response){live.value=true;reload()}
                    override fun onMessage(webSocket:WebSocket,text:String){reload()}
                    override fun onFailure(webSocket:WebSocket,t:Throwable,response:Response?){closed.complete(Unit)}
                    override fun onClosing(webSocket:WebSocket,code:Int,reason:String){closed.complete(Unit)}
                })
                try{closed.await()}finally{ws.cancel();live.value=false}
                delay(8000)
            }
        }
        while(isActive){
            if(s==null && code.isEmpty() && events.isEmpty() && guestPrefs?.contains("key")!=true){
                refresh.receive()
                continue
            }
            try{update()}
            catch(cancel:CancellationException){throw cancel}
            catch(e:Exception){
                if(e is HttpException && e.code() in listOf(400,403,404)){
                    selected=null;fullTable=null;problem="Event unavailable. Check the invitation code."
                }else connected=false
            }
            val wait=when{
                !connected->6000L
                !live.value && current?.let{it.phase=="pick" && it.pickTimer}==true->1000L
                current!=null->if(live.value)12000L else 2200L
                code!="" && !live.value->4000L
                else->45000L
            }
            withTimeoutOrNull(wait){refresh.receive()}
        }
    }
}

@Composable
internal fun WatchEvents(controller:LimitedController){
    val lifecycle=LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle,controller){
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED){controller.monitor()}
    }
    EventWarnings(controller)
}
