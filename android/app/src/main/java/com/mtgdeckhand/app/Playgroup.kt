package com.mtgdeckhand.app

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.*
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.*
import java.text.DateFormat
import java.util.Date

data class ThreadKey(val handle:String,val deck:String)
data class GroupMember(val handle:String,val name:String,val seen:Long,val decks:List<GroupDeck>?)
data class GroupDeck(val name:String,val id:String,val format:String,val edited:Long)
data class GroupNote(val deck:String,val name:String,val count:Int)
data class GroupComment(val name:String,val message:String,val posted:Long)
data class GroupReply(val me:GroupMember?,val pending:Int,val notices:List<GroupNote>?,
    val friends:List<GroupMember>?,val incoming:List<GroupMember>?,val outgoing:List<GroupMember>?,
    val matches:List<GroupMember>?,val comments:List<GroupComment>?,val payload:SharedList?)
internal data class GroupNav(val account:AccountModel,val go:(String)->Unit)
internal val LocalGroup=staticCompositionLocalOf<GroupNav?>{null}
internal fun GroupReply?.badge()=this?.let{it.pending+it.notices.orEmpty().sumOf{n->n.count}}
    ?.takeIf{it>0}?.let{" ($it)"}.orEmpty()
private fun moment(at:Long?)=if(at==null || at<=0)"—" else DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.SHORT).format(Date(at))

@Composable
internal fun ShareChoice(value:String,change:(String)->Unit){
    Choice("Share type",listOf("Private","Friends","Public"),value.replaceFirstChar{it.uppercase()}){change(it.lowercase())}
    if(value=="public")Text("Visible to friends until public browsing launches.",color=Muted)
}

@Composable
internal fun GroupAlerts(account:AccountModel,snack:SnackbarHostState){
    val lifecycle=LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle,account.email){
        if(account.active)lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){
            while(isActive){
                val old=account.social.badge()
                try{
                    val badge=account.group("status").badge()
                    if(old!=badge && badge.isNotEmpty())snack.showSnackbar("Playgroup · New requests or comments$badge")
                }catch(e:CancellationException){throw e}catch(_:Exception){}
                delay(60000)
            }
        }
    }
}

@Composable
internal fun Discussion(account:AccountModel,key:ThreadKey,inset:Dp){
    var draft by remember(key){mutableStateOf("")}
    var posts by remember(key){mutableStateOf<List<GroupComment>?>(null)}
    var error by remember(key){mutableStateOf(false)}
    var busy by remember(key){mutableStateOf(true)}
    val scope=rememberCoroutineScope()
    suspend fun load(send:Boolean){
        busy=true
        error=false
        try{
            posts=account.group(if(send)"comment" else "comments","deck" to key.deck,
                "handle" to key.handle,"message" to draft.trim()).comments
            if(send)draft=""
            if(key.handle.isEmpty())account.group("status")
        }catch(e:CancellationException){throw e}catch(_:Exception){error=true}
        finally{busy=false}
    }
    LaunchedEffect(key){load(false)}
    Column(Modifier.fillMaxSize().padding(top=inset).verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement=Arrangement.spacedBy(10.dp)){
        Row{
            OutlinedTextField(draft,{draft=it.take(1000)},Modifier.weight(1f),enabled=!busy,label={Text("Comment")},maxLines=5)
            TextButton(enabled=!busy && draft.isNotBlank(),onClick={scope.launch{load(true)}}){Text("Post")}
        }
        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(error)TextButton(onClick={scope.launch{load(false)}}){Text("Couldn’t load comments · Retry")}
        if(posts?.isEmpty()==true)Text("No comments yet",color=Muted)
        posts?.forEach{
            Text(it.name+" · "+moment(it.posted),color=Muted,fontSize=13.sp)
            Text(it.message)
            HorizontalDivider()
        }
    }
}

@Composable
internal fun PlaygroupPage(account:AccountModel,cache:OfflineCards,folder:Boolean,invite:String?,open:(Copy)->Unit,close:()->Unit){
    val ctx=LocalContext.current
    val scope=rememberCoroutineScope()
    var data by remember{mutableStateOf<GroupReply?>(null)}
    var query by remember{mutableStateOf(invite.orEmpty())}
    var matches by remember{mutableStateOf<List<GroupMember>?>(null)}
    var target by remember{mutableStateOf<ThreadKey?>(null)}
    var confirm by remember{mutableStateOf<GroupMember?>(null)}
    var busy by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf(false)}
    fun run(op:String="list",handle:String=""){
        if(busy)return
        busy=true
        error=false
        scope.launch{
            try{
                if(op!="search")data=account.group(op,"handle" to handle)
                matches=if(op=="search" || op=="list" && invite!=null)account.group("search","query" to query).matches else null
            }catch(e:CancellationException){throw e}catch(_:Exception){error=true}
            finally{busy=false}
        }
    }
    LaunchedEffect(Unit){run()}
    fun back(){if(target!=null)target=null else close()}
    BackHandler{back()}
    Column(Modifier.fillMaxSize().pageInsets().then(if(target?.handle.isNullOrEmpty())Modifier.statusBarsPadding() else Modifier).padding(horizontal=8.dp)){
        val t=target
        if(t!=null){
            if(t.handle.isEmpty()){
                MobileBar("Comments",::back)
                Discussion(account,t,0.dp)
            }else SharedPreview(cache,{requireNotNull(account.group("deck","handle" to t.handle,"deck" to t.deck).payload)},::back,open,t)
            return@Column
        }
        MobileBar(if(folder)"Shared With Me" else "Playgroup",::back)
        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(error)TextButton(onClick={run()}){Text("Couldn’t complete request · Reload")}
        val group=data?:return@Column
        Column(Modifier.verticalScroll(rememberScrollState()).padding(8.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            @Composable fun player(p:GroupMember,action:String,label:String){
                Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                    Column(Modifier.weight(1f)){
                        Text(p.name)
                        Text(p.handle,fontSize=12.sp,color=Muted)
                    }
                    OutlinedButton(enabled=!busy,onClick={run(action,p.handle)}){Text(label)}
                    if(action=="accept")TextButton(onClick={run("remove",p.handle)}){Text("Decline")}
                }
            }
            if(!folder){
                Frame("Add friends"){
                val own=query.trim().removePrefix("@").equals(group.me?.handle,true)
                fun search(){if(!own && query.isNotBlank())run("search")}
                SearchPill(query,{query=it.take(50);matches=null},"Nickname or username",submit=::search){
                    TextButton(enabled=!own && query.isNotBlank() && !busy,onClick=::search){Text("Find")}
                }
                if(own)Text("This is your nickname.",color=Muted)
                else if(matches?.isEmpty()==true)Text("No player found.",color=Muted)
                matches?.filter{it.handle!=group.me?.handle}?.forEach{p->
                    if((group.incoming.orEmpty()+group.outgoing.orEmpty()+group.friends.orEmpty()).none{it.handle==p.handle})
                        player(p,"request","Add")
                    else Text(p.name+" is already listed below.")
                }
                OutlinedButton(modifier=Modifier.fillMaxWidth(),onClick={
                    val link="https://mtgdeckhand.com/share?invite="+group.me?.handle
                    ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,link),"Invite a friend"))
                }){Text("Invite by link · "+group.me?.handle)}
                }
                group.notices?.forEach{note->HubRow(R.drawable.web_bell,note.name,"${note.count} new comments"){target=ThreadKey("",note.deck)}}
                if(!group.incoming.isNullOrEmpty())CategoryLabel("Friend requests")
                group.incoming?.forEach{player(it,"accept","Accept")}
                if(!group.outgoing.isNullOrEmpty())CategoryLabel("Sent requests")
                group.outgoing?.forEach{player(it,"remove","Cancel")}
            }
            val friends=group.friends.orEmpty().filter{!folder || !it.decks.isNullOrEmpty()}
            if(friends.isEmpty())Text(if(folder)"No decks shared yet" else "Your friends will appear here.",color=Muted)
            if(friends.isNotEmpty() && !folder)CategoryLabel("Friends · "+friends.size)
            friends.forEach{p->
                Frame(p.name){
                Text(p.handle,color=Muted,fontSize=12.sp)
                if(!folder)Text("Last online "+moment(p.seen)+"\nLast deck edit "+moment(p.decks?.firstOrNull()?.edited),color=Muted)
                p.decks?.forEach{deck->HubRow(R.drawable.web_library,deck.name,deck.format){target=ThreadKey(p.handle,deck.id)}}
                if(!folder)TextButton(onClick={confirm=p}){Text("Remove friend",color=IssueRed)}
                }
            }
        }
    }
    confirm?.let{p->AlertDialog(onDismissRequest={confirm=null},title={Text("Remove ${p.name} from your playgroup?")},
        confirmButton={TextButton(onClick={confirm=null;run("remove",p.handle)}){Text("Remove")}},
        dismissButton={TextButton(onClick={confirm=null}){Text("Cancel")}})}
}
