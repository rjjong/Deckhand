package com.mtgdeckhand.app

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import coil.compose.AsyncImage
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.style.TextOverflow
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

data class ThreadKey(val handle:String,val deck:String)
data class GroupMember(val handle:String,val name:String,val seen:Long,val joined:Long,val decks:List<GroupDeck>?)
data class GroupDeck(val name:String,val id:String,val format:String,val edited:Long,val coverId:String?,val shareType:String?,val bracket:Int?,val commanderId:String?=null)
data class GroupNote(val handle:String?,val deck:String,val name:String,val count:Int)
data class GroupComment(val name:String,val message:String,val posted:Long,val id:Long,val avatar:String?,val canDelete:Boolean,val mine:Boolean,val edited:Long?,
    val replyName:String?,val replyMessage:String?,val branches:List<Boolean>?,val hasReplies:Boolean)
internal val GroupMember.displayName get()=name.ifBlank{handle}
data class GroupReply(val me:GroupMember?,val pending:Int,val notices:List<GroupNote>?,
    val friends:List<GroupMember>?,val incoming:List<GroupMember>?,val outgoing:List<GroupMember>?,
    val matches:List<GroupMember>?,val comments:List<GroupComment>?,val payload:SharedList?,
    val events:Map<String,Long>?,val trades:List<TradeInvite>?,val room:FriendRoom?,val stock:List<TradeItem>?,val wants:List<FriendWant>?,val presence:Map<String,Long>?=null,
    val available:List<TradeMatch>?=null)
internal data class GroupNav(val account:AccountModel,val go:(String)->Unit)
internal val LocalGroup=staticCompositionLocalOf<GroupNav?>{null}
internal fun GroupReply?.badge()=this?.let{it.pending+it.trades.orEmpty().count{t->t.incoming && t.state=="pending"}+it.notices.orEmpty().sumOf{n->n.count}}
    ?.takeIf{it>0}?.let{" ($it)"}.orEmpty()


@Composable
internal fun ShareChoice(value:String,change:(String)->Unit){
    Choice("Share type",listOf("Private","Friends","Public"),value.replaceFirstChar{it.uppercase()}){change(it.lowercase())}
    if(value=="public")Text("Anyone can view this deck in Inspiration.",color=Muted)
}

@Composable
internal fun GroupAlerts(account:AccountModel,snack:SnackbarHostState){
    PlaygroupNotifications(account.active)
    val context=LocalContext.current
    val lifecycle=LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle,account.email){
        if(account.active)lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){
            while(isActive){
                val old=account.social.badge()
                try{
                    val status=account.group("status")
                    account.accountId?.let{context.socialAlerts(it,status.events.orEmpty())}
                    val badge=status.badge()
                    if(old!=badge && badge.isNotEmpty())snack.showSnackbar("Playgroup · New activity$badge")
                }catch(e:CancellationException){throw e}catch(_:Exception){}
                delay(30000)
            }
        }
    }
}

@Composable
internal fun Discussion(account:AccountModel,key:ThreadKey,inset:Dp){
    var reply by remember(key){mutableStateOf<GroupComment?>(null)}
    var draft by remember(key){mutableStateOf("")}
    var posts by remember(key){mutableStateOf<List<GroupComment>?>(null)}
    var error by remember(key){mutableStateOf(false)}
    var busy by remember(key){mutableStateOf(true)}
    val scope=rememberCoroutineScope()
    var remove by remember(key){mutableStateOf<GroupComment?>(null)}
    var editing by remember(key){mutableStateOf<GroupComment?>(null)}
    var editText by remember(key){mutableStateOf("")}
    val focus=remember{FocusRequester()}
    val scroll=androidx.compose.foundation.lazy.rememberLazyListState()
    suspend fun load(send:Boolean=false,deleting:GroupComment?=null,updating:GroupComment?=null){
        busy=true
        error=false
        try{
            val fields=mutableListOf("deck" to key.deck,"handle" to key.handle,"threaded" to "1")
            val operation=when{
                deleting!=null || updating!=null->{
                    val post=deleting?:requireNotNull(updating)
                    fields.add("comment" to post.id.toString())
                    fields.add("posted" to post.posted.toString())
                    if(updating!=null){
                        fields.add("message" to editText.trim())
                        "edit-comment"
                    }else "delete-comment"
                }
                send->{
                    fields.add("message" to draft.trim())
                    reply?.let{fields.add("replyTo" to it.id.toString())}
                    "comment"
                }
                else->"comments"
            }
            posts=account.group(operation,*fields.toTypedArray()).comments
            if(updating!=null)editing=null
            if(send){
                draft=""
                reply=null
                val newest=posts.orEmpty().indexOf(posts.orEmpty().maxByOrNull{it.id})
                scroll.requestScrollToItem(newest.coerceAtLeast(0))
            }else reply=posts.orEmpty().find{it.id==reply?.id}
            account.group("status")
        }catch(e:CancellationException){throw e}catch(_:Exception){error=true}
        finally{busy=false}
    }
    LaunchedEffect(key){load()}
    LaunchedEffect(reply){if(reply!=null)focus.requestFocus()}
    Column(Modifier.fillMaxSize().padding(top=inset).padding(horizontal=12.dp,vertical=6.dp)){
        if(busy)Loading(compact=true)
        if(error)TextButton(onClick={scope.launch{load()}}){Text("Couldn’t update comments · Reload")}
        LazyColumn(Modifier.weight(1f).fillMaxWidth(),state=scroll,contentPadding=PaddingValues(vertical=6.dp)){
            if(posts?.isEmpty()==true)item{Text("No comments yet",color=Muted)}
            items(posts.orEmpty(),key={it.id}){post->
                CommentRow(post,!busy,{reply=post},{remove=post},{editing=post;editText=post.message;error=false})
            }
        }
        reply?.let{Quote(it.name,it.message){reply=null}}
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
            BasicTextField(draft,{draft=it.take(1000)},Modifier.weight(1f).focusRequester(focus)
                .border(1.dp,Foreground.copy(.25f),RoundedCornerShape(21.dp))
                .heightIn(min=42.dp).padding(horizontal=14.dp,vertical=9.dp),
                textStyle=MaterialTheme.typography.bodyMedium.copy(color=Foreground,fontSize=15.sp,lineHeight=22.sp),
                cursorBrush=SolidColor(Gold),readOnly=busy,maxLines=5,decorationBox={input->
                    Box(contentAlignment=Alignment.CenterStart){
                        if(draft.isEmpty())Text(if(reply==null)"Add a comment…" else "Reply…",color=Muted,fontSize=15.sp,lineHeight=22.sp)
                        input()
                    }
                })
            FilledIconButton(enabled=!busy && draft.isNotBlank(),onClick={scope.launch{load(true)}},
                modifier=Modifier.size(42.dp),colors=IconButtonDefaults.filledIconButtonColors(containerColor=ButtonGold,contentColor=Ink)){
                Icon(Icons.AutoMirrored.Filled.Send,"Post comment",Modifier.size(21.dp))
            }
        }
    }
    editing?.let{post->
        AlertDialog(onDismissRequest={if(!busy)editing=null},title={Text("Edit comment")},text={
            Column {
                OutlinedTextField(editText,{editText=it.take(1000)},Modifier.fillMaxWidth(),
                    enabled=!busy,minLines=3,maxLines=8,label={Text("Comment")})
                if(error)Text("Couldn’t save changes. Please try again.",color=IssueRed)
            }
        },confirmButton={TextButton(enabled=!busy && editText.isNotBlank() && editText.trim()!=post.message,
            onClick={scope.launch{load(updating=post)}}){Text("Save")}},
            dismissButton={TextButton(enabled=!busy,onClick={editing=null}){Text("Cancel")}})
    }
    remove?.let{post->
        AlertDialog(onDismissRequest={remove=null},title={Text("Delete comment?")},
            text={Text(post.message,maxLines=4,overflow=TextOverflow.Ellipsis)},
            confirmButton={TextButton(onClick={remove=null;scope.launch{load(deleting=post)}}){Text("Delete",color=IssueRed)}},
            dismissButton={TextButton(onClick={remove=null}){Text("Cancel")}})
    }
}

@Composable
private fun CommentRow(post:GroupComment,enabled:Boolean,reply:()->Unit,remove:()->Unit,edit:()->Unit){
    var anchor by remember{mutableStateOf<IntOffset?>(null)}
    val path=post.branches.orEmpty().takeLast(4)
    val line=Foreground.copy(.22f)
    val indent=22.dp
    Box(Modifier.fillMaxWidth().drawBehind{
        val y=27.dp.toPx()
        val step=indent.toPx()
        val stroke=1.2.dp.toPx()
        path.forEachIndexed{i,continues->
            val x=16.dp.toPx()+step*i
            if(continues || i==path.lastIndex)
                drawLine(line,Offset(x,0f),Offset(x,if(continues)size.height else y),stroke)
            if(i==path.lastIndex)drawLine(line,Offset(x,y),Offset(x+step-16.dp.toPx(),y),stroke)
        }
        if(post.hasReplies && path.size<4){
            val x=16.dp.toPx()+step*path.size
            drawLine(line,Offset(x,y+17.dp.toPx()),Offset(x,size.height),stroke)
        }
    }.padding(start=indent*path.size)){
        Row(Modifier.fillMaxWidth().semantics{
            if(enabled)onLongClick("Comment options"){anchor=IntOffset.Zero;true}
        }.pointerInput(enabled){
            if(enabled)detectTapGestures(onLongPress={anchor=IntOffset(it.x.toInt(),it.y.toInt())})
        }.padding(vertical=11.dp),horizontalArrangement=Arrangement.spacedBy(10.dp)){
            Box(Modifier.size(32.dp).clip(CircleShape).background(Accent.copy(.2f)),contentAlignment=Alignment.Center){
                Text(post.name.trim().take(1).uppercase(),fontWeight=FontWeight.SemiBold,fontSize=18.sp)
                post.avatar?.let{AsyncImage(it,null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop)}
            }
            Column(Modifier.weight(1f)){
                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(7.dp)){
                    Text("@"+post.name,Modifier.weight(1f,fill=false),fontWeight=FontWeight.SemiBold,
                        fontSize=13.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                    Text(editedAgo(post.posted,System.currentTimeMillis())+if(post.edited!=null)" · edited" else "",fontSize=12.sp,color=Muted)
                }
                if(post.replyName!=null && (path.isEmpty() || post.branches.orEmpty().size>4))
                    Text("↳ @"+post.replyName,color=Muted,fontSize=12.sp)
                Text(post.message,Modifier.padding(top=4.dp),fontSize=15.sp,lineHeight=21.sp)
            }
        }
        anchor?.let{point->
            Box(Modifier.offset{point}){
                DropdownMenu(expanded=true,onDismissRequest={anchor=null},containerColor=MaterialTheme.colorScheme.surface){
                    DropdownMenuItem(text={Text("Reply")},onClick={anchor=null;reply()})
                    if(post.mine)DropdownMenuItem(text={Text("Edit comment")},onClick={anchor=null;edit()})
                    if(post.canDelete)DropdownMenuItem(text={Text("Delete comment",color=IssueRed)},onClick={anchor=null;remove()})
                }
            }
        }
    }
}

@Composable
private fun Quote(name:String,message:String,cancel:(()->Unit)?=null){
    Surface(Modifier.fillMaxWidth().padding(vertical=4.dp),color=Foreground.copy(.07f),shape=RoundedCornerShape(10.dp)){
        Row(verticalAlignment=Alignment.CenterVertically){
            Column(Modifier.weight(1f).padding(8.dp)){
                Text(name,fontSize=12.sp,color=Muted)
                Text(message,fontSize=13.sp,maxLines=2,overflow=TextOverflow.Ellipsis)
            }
            if(cancel!=null)IconButton(onClick=cancel){Icon(Icons.Default.Close,"Cancel reply")}
        }
    }
}

@Composable
internal fun SharedDeckGrid(friends:List<GroupMember>,banner:(@Composable ()->Unit)?=null,
    footer:(@Composable ()->Unit)?=null,open:(ThreadKey)->Unit){
    var collapsed by remember{mutableStateOf(emptySet<String>())}
    val now=remember{System.currentTimeMillis()}
    LazyVerticalGrid(GridCells.Adaptive(144.dp),contentPadding=PaddingValues(bottom=20.dp),
        horizontalArrangement=Arrangement.spacedBy(10.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
        if(banner!=null)item(span={GridItemSpan(maxLineSpan)}){banner()}
        friends.forEach{friend->
            val decks=friend.decks.orEmpty()
            val handle=friend.handle
            item(key=handle,span={GridItemSpan(maxLineSpan)}){
                CategoryTitle(if(banner==null)friend.displayName else "Shared decks",decks.size,handle in collapsed){
                    collapsed=if(handle in collapsed)collapsed-handle else collapsed+handle
                }
            }
            if(handle !in collapsed && decks.isEmpty())item(span={GridItemSpan(maxLineSpan)}){
                Text("No shared decks yet",color=Muted,modifier=Modifier.padding(vertical=12.dp))
            }
            if(handle !in collapsed)items(decks,key={handle+"/"+it.id}){deck->
                val shelf=Shelf(deck.id,deck.name,deck.format,coverId=deck.coverId,bracket=deck.bracket,shareType=deck.shareType?:"friends")
                val caption=(deckFormats[deck.format]?:deck.format)+if(banner==null && deck.edited>0)" · "+editedAgo(deck.edited,now) else ""
                Artwork(now,shelf,null,true,null,false,caption,{open(ThreadKey(handle,deck.id))},{})
            }
        }
        if(footer!=null)item(span={GridItemSpan(maxLineSpan)}){footer()}
    }
}

@Composable
internal fun PlaygroupPage(account:AccountModel,cache:OfflineCards,folder:Boolean,invite:String?,open:(Copy)->Unit,close:()->Unit){
    val ctx=LocalContext.current
    val scope=rememberCoroutineScope()
    var data by remember{mutableStateOf<GroupReply?>(null)}
    var adding by remember{mutableStateOf(invite!=null)}
    var query by remember{mutableStateOf(invite.orEmpty())}
    var matches by remember{mutableStateOf<List<GroupMember>?>(null)}
    var target by remember{mutableStateOf<ThreadKey?>(null)}
    var profile by remember{mutableStateOf<GroupMember?>(null)}
    var trading by remember{mutableStateOf(false)}
    var directWants by remember{mutableStateOf(false)}
    DisposableEffect(account){
        account.viewingPlaygroup=true
        onDispose{account.viewingPlaygroup=false}
    }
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
                if(op=="request" || op=="accept"){adding=false;query=""}
                matches=if(op=="search" || op=="list" && invite!=null && adding)
                    account.group("search","query" to query.trim().removePrefix("@")).matches else null
            }catch(e:CancellationException){throw e}catch(_:Exception){error=true}
            finally{busy=false}
        }
    }
    LaunchedEffect(Unit){run()}
    // Status comes from the foreground alert check. Refresh the list only when
    // something changed, without interrupting an invitation, discussion or trade.
    val status=account.social
    val now by produceState(System.currentTimeMillis()){
        while(isActive){delay(15000);value=System.currentTimeMillis()}
    }
    fun currentPlayer(p:GroupMember)=p.copy(seen=maxOf(p.seen,status?.presence?.get(p.handle)?:0L))
    LaunchedEffect(status,adding,profile,target){
        val loaded=data
        if(loaded!=null && status!=null && !folder && !adding && profile==null && target==null &&
            (loaded.pending!=status.pending || loaded.trades!=status.trades || loaded.notices!=status.notices))run()
    }
    fun back(){
        if(target!=null){target=null;run()}
        else if(trading){trading=false;profile=null;run()}
        else if(profile!=null){profile=null;directWants=false}
        else close()
    }
    BackHandler{back()}
    Column(Modifier.fillMaxSize().pageInsets().then(if(target?.handle.isNullOrEmpty() && (target!=null || profile==null || trading))Modifier.statusBarsPadding() else Modifier).padding(horizontal=8.dp)){
        val t=target
        if(t!=null){
            if(t.handle.isEmpty()){
                MobileBar("Comments",::back)
                Discussion(account,t,0.dp)
            }else SharedPreview(cache,{requireNotNull(account.group("deck","handle" to t.handle,"deck" to t.deck).payload)},::back,open,t)
            return@Column
        }
        val playerInfo=profile?.let(::currentPlayer)
        if(playerInfo!=null){
            val inviteTrade=(status?:data)?.trades?.find{it.handle==playerInfo.handle}
            if(trading)FriendTrade(account,cache,playerInfo,inviteTrade,::back)
            else FriendProfile(account,playerInfo,cache,open,::back,{target=it},{trading=true},{confirm=playerInfo},directWants,now,inviteTrade!=null)
            return@Column
        }
        val populated=data?.let{!it.friends.isNullOrEmpty() || !it.incoming.isNullOrEmpty() || !it.outgoing.isNullOrEmpty()}==true
        MobileBar(if(folder)"Shared With Me" else "Playgroup",::back){
            if(!folder && populated)IconButton(onClick={adding=true}){Icon(Icons.Default.Add,"Add friends",tint=Foreground)}
        }
        if(busy)Loading(compact=true)
        if(error)TextButton(onClick={run()}){Text("Couldn’t complete request · Reload")}
        val group=data?:return@Column
        if(folder){
            val shared=group.friends.orEmpty().filter{!it.decks.isNullOrEmpty()}
            val nav=LocalGroup.current
            if(shared.isEmpty())Column(Modifier.fillMaxWidth().padding(top=40.dp),horizontalAlignment=Alignment.CenterHorizontally){
                Text("No decks shared yet",color=Muted)
                OutlinedButton(modifier=Modifier.padding(top=12.dp),onClick={nav?.go("friends")}){Text("Go to Playgroup")}
            }else SharedDeckGrid(shared){target=it}
            return@Column
        }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(8.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            @Composable fun player(p:GroupMember,action:String,label:String){
                Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                    Text(p.displayName,Modifier.weight(1f))
                    OutlinedButton(enabled=!busy,onClick={run(action,p.handle)}){Text(label)}
                    if(action=="accept")TextButton(onClick={run("remove",p.handle)}){Text("Decline")}
                }
            }
            @Composable fun addFriends(){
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
                    else Text(p.displayName+" is already connected or requested.")
                }
                Text("Your nickname · "+group.me?.handle,color=Muted,fontSize=13.sp)
                OutlinedButton(modifier=Modifier.fillMaxWidth(),onClick={
                    val link="https://mtgdeckhand.com/share?invite="+group.me?.handle
                    ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,link),"Invite a friend"))
                }){Text("Share invitation link")}
            }
            if(!populated)Frame("Add friends"){addFriends()}
            else if(adding)AlertDialog(onDismissRequest={adding=false},title={Text("Add friends")},text={
                Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    addFriends()
                    if(error)Text("Couldn’t complete request.",color=IssueRed)
                }
            },confirmButton={TextButton(onClick={adding=false}){Text("Close")}})
            group.notices?.forEach{note->HubRow(R.drawable.web_bell,note.name,"${note.count} new comments or reactions"){target=ThreadKey(note.handle.orEmpty(),note.deck)}}
            group.trades.orEmpty().forEach{offer->
                HubRow(R.drawable.web_bell,offer.name,when{offer.state=="active"->"Continue trade";offer.incoming->"Trade request";else->"Trade sent"}){
                    profile=group.friends?.find{it.handle==offer.handle}
                    trading=profile!=null
                }
            }
            if(!group.incoming.isNullOrEmpty())CategoryLabel("Friend requests")
            group.incoming?.forEach{player(it,"accept","Accept")}
            if(!group.outgoing.isNullOrEmpty())CategoryLabel("Sent requests")
            group.outgoing?.forEach{player(it,"remove","Cancel")}
            val friends=group.friends.orEmpty()
            if(friends.isEmpty())Text("Your friends will appear here.",color=Muted)
            if(friends.isNotEmpty())CategoryLabel("Friends · "+friends.size)
            friends.forEach{p->key(p.handle){
                FriendRow(currentPlayer(p),now,group.trades.orEmpty().any{it.handle==p.handle},
                    open={profile=p}, trade={profile=p;trading=true},
                    wants={profile=p;directWants=true}, remove={confirm=p})
            }}
        }
    }
    confirm?.let{p->AlertDialog(onDismissRequest={confirm=null},title={Text("Remove ${p.displayName} from your playgroup?")},
        confirmButton={TextButton(onClick={confirm=null;profile=null;directWants=false;run("remove",p.handle)}){Text("Remove")}},
        dismissButton={TextButton(onClick={confirm=null}){Text("Cancel")}})}
}
