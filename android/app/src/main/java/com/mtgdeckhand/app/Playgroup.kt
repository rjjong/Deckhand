package com.mtgdeckhand.app

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.ui.text.*
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextDecoration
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
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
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

data class ThreadKey(val handle:String,val deck:String,val focus:String?=null,val posted:Long?=null,val requestId:String?=null)
internal suspend fun AccountModel.friendDeck(key:ThreadKey):SharedList{
    val fields=mutableListOf("handle" to key.handle,"deck" to key.deck)
    key.requestId?.let{fields.add("requestId" to it)}
    return requireNotNull(group("deck",*fields.toTypedArray()).payload)
}
data class CommentEvent(val token:String,val body:String,val handle:String,val deck:String,val comment:String,val posted:Long,val stamp:Long,val requestId:String?=null){
    fun thread()=ThreadKey(handle,deck,comment,posted,requestId)
}
data class AvatarOption(val name:String,val id:String)
data class GroupMember(val handle:String,val name:String,val seen:Long,val joined:Long,val decks:List<GroupDeck>?,val friendCount:Int=0,val banner:String?=null,
    val avatar:String?=null,val avatarId:String?=null,val avatarOptions:List<AvatarOption>?=null,
    val nickname:String?=null,val activityLabel:String?=null,val remote:Boolean=false,val requestId:String?=null,
    val publicOnly:Boolean=false,val hideActivity:Boolean=false,val canTrade:Boolean=false,
    val canViewWants:Boolean=false)
data class FriendConnection(val handle:String,val name:String,val status:String,val remote:Boolean=false,val requestId:String?=null)
data class GroupDeck(val name:String,val id:String,val format:String,val edited:Long,val coverId:String?,val shareType:String?,val bracket:Int?,val commanderId:String?=null,val colors:String?=null)
data class GroupNote(val handle:String?,val deck:String,val name:String,val count:Int,val target:CommentEvent?=null)
data class GroupComment(val name:String,val message:String,val posted:Long,val id:String,val avatar:String?,val canDelete:Boolean,val mine:Boolean,val edited:Long?,
    val replyName:String?,val replyMessage:String?,val branches:List<Boolean>?,val hasReplies:Boolean,val likes:Int=0,val liked:Boolean=false,val replyTo:String?=null)

internal data class CommentLine(val post:GroupComment,val head:String,val replyCount:Int,val last:Boolean)

// Keep the server's parent-first order. An absent parent (deleted or outside
// the loaded page) starts another visible conversation.
internal fun List<GroupComment>.threadLines():List<CommentLine>{
    val heads=mutableMapOf<String,String>()
    val counts=mutableMapOf<String,Int>()
    val ends=mutableMapOf<String,String>()
    for(post in this){
        val head=heads[post.replyTo]?:post.id
        heads[post.id]=head
        if(head!=post.id){
            counts[head]=(counts[head]?:0)+1
            ends[head]=post.id
        }
    }
    return map { post->
        val head=heads.getValue(post.id)
        CommentLine(post,head,counts[post.id]?:0,ends[head]==post.id)
    }
}

internal fun List<CommentLine>.visibleReplies(collapsed:Set<String>)=
    filter{it.head==it.post.id || it.head !in collapsed}

internal val GroupMember.displayName get()=nickname?.takeIf{it.isNotBlank()} ?: name.ifBlank{handle}
data class GroupNotification(val sequence:Long,val body:String,val stamp:Long,val unseen:Boolean,
    val target:CommentEvent?,val deck:String?,val handle:String?,val room:String?)
data class TradeCancellation(val room:String,val name:String,val declined:Boolean)
data class GroupReply(val me:GroupMember?,val pending:Int,val notices:List<GroupNote>?,
    val friends:List<GroupMember>?,val incoming:List<GroupMember>?,val outgoing:List<GroupMember>?,
    val matches:List<GroupMember>?,val comments:List<GroupComment>?,val payload:SharedList?,
    val events:Map<String,Long>?,val trades:List<TradeInvite>?,val room:FriendRoom?,val stock:List<TradeItem>?,val wants:List<FriendWant>?,val presence:Map<String,Long>?=null,
    val available:List<TradeMatch>?=null,val likes:Int=0,val liked:Boolean=false,val mine:Boolean=false,
    val activity:List<CommentEvent>?=null,val target:CommentEvent?=null,val connections:List<FriendConnection>?=null,val cancellation:TradeCancellation?=null,
    val binders:List<SharedBinder>?=null,val binderCards:List<FriendWant>?=null,
    val wantLists:List<WantList>?=null,val activities:Map<String,String>?=null,
    val avatar:String?=null,val nickname:String?=null,
    val unseen:Int?=null,val notifications:List<GroupNotification>?=null,
    val remoteRevision:String?=null,val profile:GroupMember?=null,val unavailable:List<String>?=null,
    val decks:List<GroupDeck>?=null,val unsupported:Boolean=false,val complete:Boolean?=null,
    val peerOffers:List<PeerOffer>?=null,val tradeStock:List<PeerCard>?=null,val peerCards:List<PeerCard>?=null,
    val tradeBinders:List<SharedBinder>?=null,val tradeAlerts:List<PeerTradeAlert>?=null,
    val eventAlerts:List<LimitedAlert>?=null,val reason:String?=null,val publicThread:Boolean=false,val threadRevision:String?=null)
internal data class GroupNav(val account:AccountModel,val go:(String)->Unit)
internal val LocalGroup=staticCompositionLocalOf<GroupNav?>{null}
internal fun GroupReply?.badgeCount()=this?.let{it.unseen ?: (it.pending+it.trades.orEmpty().count{t->t.incoming && t.state=="pending"}+it.notices.orEmpty().sumOf{n->n.count})}
    ?:0
internal fun GroupReply?.badge()=badgeCount().takeIf{it>0}?.let{" ($it)"}.orEmpty()


@Composable
internal fun ShareChoice(value:String,change:(String)->Unit){
    Choice("Share type",listOf("Private","Friends","Public"),value.replaceFirstChar{it.uppercase()},icon={option->
        val image=when(option){"Friends"->R.drawable.deck_friends;"Public"->R.drawable.deck_public;else->R.drawable.deck_private}
        Icon(androidx.compose.ui.res.painterResource(image),null,Modifier.padding(start=8.dp).size(18.dp),tint=Foreground)
    }){change(it.lowercase())}
}

@Composable
internal fun GroupAlerts(account:AccountModel,snack:SnackbarHostState,openComment:(String)->Unit,screen:String,editingDeck:String?=null){
    val currentDeck by rememberUpdatedState(editingDeck)
    val currentScreen by rememberUpdatedState(screen)
    PlaygroupNotifications(account.active)
    val context=LocalContext.current
    val lifecycle=LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle,account.email){
        if(account.active)lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){
            while(isActive){
                val old=account.social.badge()
                val last=account.social?.events?.get("comments")?:0L
                try{
                    val owner=account.accountId ?: break
                    val status=account.group("status","screen" to currentScreen,
                        "editingDeck" to (if(currentScreen=="edit")currentDeck.orEmpty() else ""),
                        "since" to context.commentCursor(owner))
                    if(account.accountId==owner)context.socialAlerts(owner,status)
                    val badge=status.badge()
                    val latest=status.notices.orEmpty().mapNotNull{it.target}.maxByOrNull{it.stamp}
                    if(latest!=null && latest.stamp>last && context.alertPrefs().getBoolean("comments",true)){
                        if(snack.showSnackbar(latest.body,"Open",duration=SnackbarDuration.Short)==SnackbarResult.ActionPerformed)
                            openComment(latest.token)
                    }else if(latest==null && status.trades.orEmpty().none{it.incoming && it.state=="pending"} && old!=badge && badge.isNotEmpty())snack.showSnackbar("Playgroup · New activity$badge")
                }catch(e:CancellationException){throw e}catch(_:Exception){}
                withTimeoutOrNull(10000){socialWake.receive()}
            }
        }
    }
}

@Composable
internal fun Discussion(account:AccountModel,key:ThreadKey,inset:Dp,cache:OfflineCards,open:(Copy)->Unit){
    var reply by remember(key){mutableStateOf<GroupComment?>(null)}
    var draft by remember(key){mutableStateOf(TextFieldValue())}
    var collapsed by remember(key){mutableStateOf(emptySet<String>())}
    var pendingPost by remember(key){mutableStateOf<Triple<String,String?,String>?>(null)}
    val peerPublication=key.deck.startsWith("public:stef-")
    var unavailable by remember(key){mutableStateOf<String?>(null)}
    var revision by remember(key){mutableStateOf<String?>(null)}
    var publicThread by remember(key){mutableStateOf(false)}
    var posts by remember(key){mutableStateOf<List<CommentLine>?>(null)}
    var error by remember(key){mutableStateOf(false)}
    var busy by remember(key){mutableStateOf(true)}
    val scope=rememberCoroutineScope()
    var remove by remember(key){mutableStateOf<GroupComment?>(null)}
    var editing by remember(key){mutableStateOf<GroupComment?>(null)}
    var editText by remember(key){mutableStateOf(TextFieldValue())}
    val focus=remember{FocusRequester()}
    val scroll=androidx.compose.foundation.lazy.rememberLazyListState()
    var focused by remember(key){mutableStateOf(false)}
    suspend fun load(send:Boolean=false,deleting:GroupComment?=null,updating:GroupComment?=null,like:GroupComment?=null){
        busy=true
        error=false
        try{
            val fields=mutableListOf("deck" to key.deck,"handle" to key.handle,"threaded" to "1")
            revision?.let{fields.add("threadRevision" to it)}
            key.focus?.let{fields.add("focus" to it)}
            key.requestId?.let{fields.add("requestId" to it)}
            val operation=when{
                like!=null->{
                    fields.add("comment" to like.id.toString())
                    fields.add("posted" to like.posted.toString())
                    fields.add("like" to if(like.liked)"no" else "yes")
                    "react"
                }
                deleting!=null || updating!=null->{
                    val post=deleting?:requireNotNull(updating)
                    fields.add("comment" to post.id.toString())
                    fields.add("posted" to post.posted.toString())
                    if(updating!=null){
                        fields.add("message" to editText.text.trim())
                        "edit-comment"
                    }else "delete-comment"
                }
                send->{
                    val message=draft.text.trim()
                    fields.add("message" to message)
                    if(key.requestId!=null || peerPublication){
                        val pending=pendingPost?.takeIf{it.first==message && it.second==reply?.id}
                            ?:Triple(message,reply?.id,java.util.UUID.randomUUID().toString())
                        pendingPost=pending
                        fields.add("postId" to pending.third)
                    }
                    reply?.let{fields.add("replyTo" to it.id.toString())}
                    "comment"
                }
                else->"comments"
            }
            val result=account.group(operation,*fields.toTypedArray())
            revision=result.threadRevision
            publicThread=result.publicThread
            if(result.unsupported){
                unavailable=when(result.reason){
                    "friends-only"->"Only friends of the creator can comment here for now."
                    "unmatched"->"Couldn’t match this deck to a single public deck in your friend’s profile."
                    else->"Comments are unavailable on this server."
                }
                return
            }
            posts=requireNotNull(result.comments).threadLines()
            if(send)pendingPost=null
            if(!focused && key.focus!=null){
                val index=posts.orEmpty().indexOfFirst{it.post.id==key.focus && (key.requestId!=null || it.post.posted==key.posted)}
                if(index>=0)scroll.requestScrollToItem(index)
                focused=true
            }
            if(updating!=null)editing=null
            if(send){
                draft=TextFieldValue()
                posts?.find{it.post.id==reply?.id}?.let{collapsed=collapsed-it.head}
                reply=null
                val visible=posts.orEmpty().visibleReplies(collapsed)
                val newest=visible.indexOf(visible.maxByOrNull{it.post.posted})
                scroll.requestScrollToItem(newest.coerceAtLeast(0))
            }else reply=posts.orEmpty().find{it.post.id==reply?.id}?.post
            account.group("status")
        }catch(e:CancellationException){throw e}catch(_:Exception){error=true}
        finally{busy=false}
    }
    LaunchedEffect(key){load()}
    LaunchedEffect(reply){if(reply!=null)focus.requestFocus()}
    Column(Modifier.fillMaxSize().padding(top=inset).padding(horizontal=12.dp,vertical=6.dp)){
        unavailable?.let{
            Text(it,color=Muted)
            return@Column
        }
        if(busy && posts==null)Loading(compact=true)
        if(focused && posts.orEmpty().none{it.post.id==key.focus && (key.requestId!=null || it.post.posted==key.posted)})
            Text("This comment was removed.",color=Muted)
        if(error)TextButton(onClick={scope.launch{load()}}){Text("Couldn’t update comments · Reload")}
        LazyColumn(Modifier.weight(1f).fillMaxWidth(),state=scroll,contentPadding=PaddingValues(vertical=6.dp)){
            if(posts?.isEmpty()==true)item{Text("No comments yet",color=Muted)}
            items(posts.orEmpty().visibleReplies(collapsed),key={it.post.id}){line->
                val post=line.post
                val tags = key(post.message){
                    produceState(emptyList<CardMention>(),cache.edition,cache.supplements){
                        value=cardMentions(post.message){cache.dao.facts(it)}
                    }
                }
                CommentRow(line,tags.value,open,!busy,{reply=post},{remove=post},{
                    editing=post
                    editText=TextFieldValue(post.message,TextRange(post.message.length))
                    error=false
                },highlight=post.id==key.focus && (key.requestId!=null || post.posted==key.posted),like={scope.launch{load(like=post)}},
                    collapsed=post.id in collapsed,toggle={
                        collapsed=if(post.id in collapsed)collapsed-post.id else collapsed+post.id
                    })
            }
        }
        if(peerPublication && posts==null)return@Column
        if(!busy && editing==null)CommentSuggestions(draft,cache){draft=it}
        reply?.let{Quote(it.name,it.message){reply=null}}
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
            BasicTextField(draft,{if(it.text.length<=1000)draft=it},Modifier.weight(1f).focusRequester(focus)
                .border(1.dp,Foreground.copy(.25f),RoundedCornerShape(21.dp))
                .heightIn(min=42.dp).padding(horizontal=14.dp,vertical=9.dp),
                textStyle=MaterialTheme.typography.bodyMedium.copy(color=Foreground,fontSize=15.sp,lineHeight=22.sp),
                cursorBrush=SolidColor(Accent),readOnly=busy,maxLines=5,decorationBox={input->
                    Box(contentAlignment=Alignment.CenterStart){
                        if(draft.text.isEmpty())Text(if(reply!=null)"Reply…" else if(publicThread)"Add a public comment…" else "Add a comment…",color=Muted,fontSize=15.sp,lineHeight=22.sp)
                        input()
                    }
                })
            FilledIconButton(enabled=!busy && draft.text.isNotBlank(),onClick={scope.launch{load(true)}},
                modifier=Modifier.size(42.dp),colors=IconButtonDefaults.filledIconButtonColors(containerColor=ButtonGold,contentColor=Ink)){
                Icon(Icons.AutoMirrored.Filled.Send,"Post comment",Modifier.size(21.dp))
            }
        }
    }
    editing?.let{post->
        SheetDialog(onDismissRequest={
            if(!busy){
                val value=editText.text.trim()
                if(value.isNotEmpty() && value!=post.message && !error)scope.launch{load(updating=post)}
                else editing=null
            }
        },title={Text("Edit comment")},text={
            Column(Modifier.verticalScroll(rememberScrollState())) {
                if(!busy)CommentSuggestions(editText,cache){editText=it}
                OutlinedTextField(editText,{if(it.text.length<=1000){editText=it;error=false}},Modifier.fillMaxWidth(),
                    enabled=!busy,minLines=3,maxLines=8,label={Text("Comment")})
                if(error)Text("Couldn’t save changes. Please try again.",color=IssueRed)
                if(error)TextButton(onClick={scope.launch{load(updating=post)}}){Text("Retry")}
            }
        })
    }
    remove?.let{post->
        SheetDialog(onDismissRequest={remove=null},title={Text("Delete comment?")},
            text={Text(post.message,maxLines=4,overflow=TextOverflow.Ellipsis)},
            confirmButton={TextButton(onClick={remove=null;scope.launch{load(deleting=post)}}){Text("Delete",color=IssueRed)}})
    }
}

@Composable
internal fun CommentRow(thread:CommentLine,tags:List<CardMention>,open:(Copy)->Unit,enabled:Boolean,reply:()->Unit,remove:()->Unit,edit:()->Unit,
    highlight:Boolean=false,like:()->Unit={},collapsed:Boolean=false,toggle:()->Unit={}){
    var anchor by remember{mutableStateOf<IntOffset?>(null)}
    val post=thread.post
    val isReply=thread.head!=post.id
    val line=Foreground.copy(.22f)
    val indent=22.dp
    val highlightStyle=if(highlight)Modifier.background(Accent.copy(.08f),RoundedCornerShape(12.dp))
        .border(1.dp,Accent.copy(.25f),RoundedCornerShape(12.dp)) else Modifier
    // Keep the thread guides aligned across the highlighted row and its replies.
    Box(Modifier.fillMaxWidth().then(highlightStyle).padding(horizontal=10.dp).drawBehind{
        val y=27.dp.toPx()
        val step=indent.toPx()
        val stroke=1.2.dp.toPx()
        val x=16.dp.toPx()
        if(isReply){
            drawLine(line,Offset(x,0f),Offset(x,if(thread.last)y else size.height),stroke)
            drawLine(line,Offset(x,y),Offset(step,y),stroke)
        }else if(thread.replyCount>0 && !collapsed){
            drawLine(line,Offset(x,y+17.dp.toPx()),Offset(x,size.height),stroke)
        }
    }.padding(start=if(isReply)indent else 0.dp)){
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
                if(post.replyName!=null && post.replyTo!=thread.head)
                    Text("↳ @"+post.replyName,color=Muted,fontSize=12.sp)
                val message=buildAnnotatedString{
                    append(post.message)
                    for(tag in tags){
                        val card=tag.card
                        addLink(LinkAnnotation.Clickable(card.id,
                            TextLinkStyles(SpanStyle(textDecoration=TextDecoration.Underline))){
                            open(Copy("",card.id,card.name))
                        },tag.start,tag.end)
                    }
                }
                Text(message,Modifier.padding(top=4.dp),fontSize=15.sp,lineHeight=21.sp)
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                    if(!post.mine || post.likes>0)LikeCount("comment",post.likes,post.liked,post.mine,enabled,like)
                    Box(Modifier.weight(1f)){
                        if(thread.replyCount>0)Text(
                            (if(collapsed)"▸ See more replies" else "▾ See less replies")+" (${thread.replyCount})",
                            Modifier.clickable(onClick=toggle).heightIn(min=48.dp).wrapContentHeight().padding(end=5.dp),
                            fontWeight=FontWeight.SemiBold,color=AccentText,fontSize=13.sp,lineHeight=17.sp)
                    }
                    Text("Reply",Modifier.clickable(enabled=enabled,onClick=reply).heightIn(min=48.dp)
                        .wrapContentHeight().padding(horizontal=5.dp),
                        fontWeight=FontWeight.SemiBold,fontSize=13.sp)
                }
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

internal data class FriendDeckSection(val member:GroupMember,val status:String?=null,val retry:(()->Unit)?=null)

// Keep peer results scoped to the visible profile or folder, separate from account.social.
@Composable
internal fun friendDeckSection(account:AccountModel,friend:GroupMember):FriendDeckSection {
    if(!friend.remote || friend.publicOnly)return FriendDeckSection(friend)
    var attempt by remember{mutableIntStateOf(0)}
    var reply by remember{mutableStateOf<GroupReply?>(null)}
    var failed by remember{mutableStateOf(false)}
    val lifecycle=LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle,attempt){
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED){
            try{
                while(isActive){
                    failed=false
                    reply=null
                    reply=account.group("decks","handle" to friend.handle,"requestId" to requireNotNull(friend.requestId))
                    delay(290_000)
                }
            }catch(e:CancellationException){throw e}
            catch(_:Exception){failed=true}
            finally{reply=null}
        }
    }
    val result=reply
    val member=friend.copy(decks=result?.decks?.takeUnless{result.unsupported})
    return when{
        failed->FriendDeckSection(member,"Shared decks are temporarily unavailable."){attempt++}
        result==null->FriendDeckSection(member,"Loading shared decks…")
        result.unsupported->FriendDeckSection(member,"This server doesn’t support deck sharing yet.")
        else->FriendDeckSection(member)
    }
}

@Composable
internal fun SharedDeckGrid(account:AccountModel,friends:List<GroupMember>,inset:androidx.compose.ui.unit.Dp=0.dp,banner:(@Composable (GroupMember)->Unit)?=null,
    footer:(@Composable ()->Unit)?=null,pick:((GroupDeck)->Unit)?=null,open:(ThreadKey)->Unit={}){
    var collapsed by remember{mutableStateOf(emptySet<String>())}
    val now=remember{System.currentTimeMillis()}
    val sections=friends.map{friend->
        // The game picker may already have loaded the shared decks to display the count.
        if(pick!=null && friend.decks!=null)FriendDeckSection(friend)
        else key(account.accountId,friend.handle,friend.requestId){friendDeckSection(account,friend)}
    }
    val scroll=rememberLazyGridState()
    val headers=rememberCategoryHeaders(scroll,inset)
    LazyVerticalGrid(GridCells.Adaptive(144.dp),state=scroll,modifier=Modifier.frostCategories(headers),
        contentPadding=PaddingValues(top=if(banner==null)inset else 0.dp,bottom=20.dp),
        horizontalArrangement=Arrangement.spacedBy(10.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
        if(banner!=null)item(span={GridItemSpan(maxLineSpan)}){banner(sections.first().member)}
        sections.forEach{section->
            val friend=section.member
            val decks=friend.decks.orEmpty()
            val handle=friend.handle
            categoryHeader(headers,handle){
                val title=when {
                    banner==null -> friend.displayName
                    !friend.publicOnly -> "Shared decks"
                    friend.handle.isEmpty() -> "Public decks under this name"
                    else -> "Public decks"
                }
                if(section.status!=null)CategoryLabel(title)
                else CategoryTitle(title,decks.size,handle in collapsed){
                    collapsed=headers.toggle(handle,collapsed,hasNext=handle!=sections.last().member.handle)
                }
            }
            if(section.status!=null || (handle !in collapsed && decks.isEmpty()))item(span={GridItemSpan(maxLineSpan)}){
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text(section.status?:"No shared decks yet",color=Muted,modifier=Modifier.weight(1f).padding(vertical=12.dp))
                    section.retry?.let{retry->TextButton(onClick=retry){Text("Retry")}}
                }
            }
            if(handle !in collapsed)items(decks,key={handle+"/"+it.id}){deck->
                val shelf=Shelf(deck.id,deck.name,deck.format,coverId=deck.coverId,bracket=deck.bracket,shareType=deck.shareType?:"friends")
                val caption=(deckFormats[deck.format]?:deck.format)+if(banner==null && deck.edited>0)" · "+editedAgo(deck.edited,now) else ""
                val metrics=ShelfMetrics(null,false,deck.colors?.ifBlank{"C"}.orEmpty(),deck.bracket)
                Artwork(now,shelf,null,true,metrics,false,caption,{
                    if(pick!=null)pick(deck)
                    else open(ThreadKey(handle,deck.id,requestId=friend.requestId.takeIf{friend.remote}))
                },{})
            }
        }
        if(footer!=null)item(span={GridItemSpan(maxLineSpan)}){footer()}
    }
}

@Composable
private fun NotificationHistory(account:AccountModel,now:Long,open:(GroupNotification)->Unit){
    var items by remember{mutableStateOf<List<GroupNotification>?>(null)}
    var attempt by remember{mutableIntStateOf(0)}
    var failed by remember{mutableStateOf(false)}
    LaunchedEffect(attempt){
        failed=false
        try{
            val rows=account.group("notifications").notifications.orEmpty()
            items=rows
            if(rows.any{it.unseen}){
                account.group("seen-notifications","through" to rows.first().sequence.toString())
                socialWake.trySend(Unit)
            }
        }catch(e:CancellationException){throw e}
        catch(_:Exception){failed=true}
    }
    if(failed)TextButton(onClick={attempt++}){Text("Couldn’t update notifications · Retry")}
    val rows=items
    if(rows==null){if(!failed)Loading(compact=true);return}
    if(rows.isEmpty())Text("No notifications yet.",color=Muted,modifier=Modifier.padding(16.dp))
    LazyColumn(verticalArrangement=Arrangement.spacedBy(6.dp)){
        items(rows,key={it.sequence}){note->
            if(note.sequence!=rows.first().sequence) HorizontalDivider(color=Foreground.copy(.14f),modifier=Modifier.padding(bottom=6.dp))
            val shape=RoundedCornerShape(14.dp)
            val highlight=if(note.unseen)Modifier.background(Accent.copy(.12f)).border(1.dp,Accent.copy(.4f),shape) else Modifier
            Column(Modifier.fillMaxWidth().clip(shape).then(highlight).clickable{open(note)}.padding(14.dp)){
                Text(note.body,fontSize=14.sp)
                Text((if(note.unseen)"New · " else "")+lastSeen(note.stamp,now),fontSize=12.sp,color=Muted)
            }
        }
    }
}

@Composable
internal fun PlaygroupList(back:()->Unit,count:Int,populated:Boolean,notifications:()->Unit,add:()->Unit,
                           rows:@Composable ColumnScope.()->Unit){
    GlassPage(modifier=Modifier.deckBleed(),header={
        MobileBar("Playgroup",back,actionWidth=if(populated)88.dp else 48.dp){
            Row{
                HeaderIconButton(onClick=notifications,modifier=Modifier.size(44.dp)){
                    BadgedBox(badge={if(count>0)Badge{Text(count.toString())}}){
                        Icon(androidx.compose.ui.res.painterResource(R.drawable.web_bell),"Notifications",Modifier.size(23.dp))
                    }
                }
                if(populated)HeaderIconButton(onClick=add,modifier=Modifier.size(44.dp)){Icon(Icons.Default.Add,"Add friends")}
            }
        }
    }){inset->
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top=inset+8.dp,bottom=8.dp)
            .padding(horizontal=16.dp),verticalArrangement=Arrangement.spacedBy(10.dp),content=rows)
    }
}

@Composable
internal fun PlaygroupPage(account:AccountModel,cache:OfflineCards,folder:Boolean,invite:String?,open:(Copy)->Unit,close:()->Unit,
                           tradeProfile:String?=null){
    val ctx=LocalContext.current
    val scope=rememberCoroutineScope()
    var data by remember{mutableStateOf<GroupReply?>(null)}
    var adding by remember{mutableStateOf(invite!=null)}
    var notifications by remember{mutableStateOf(false)}
    var query by remember{mutableStateOf(invite.orEmpty())}
    var matches by remember{mutableStateOf<List<GroupMember>?>(null)}
    var target by remember{mutableStateOf<ThreadKey?>(null)}
    var profile by remember{mutableStateOf<GroupMember?>(null)}
    var offeredTrade by remember{mutableStateOf<TradeInvite?>(null)}
    var trading by remember{mutableStateOf(false)}
    var directWants by remember{mutableStateOf(false)}
    DisposableEffect(account){
        account.viewingPlaygroup=true
        onDispose{account.viewingPlaygroup=false}
    }
    var editing by remember{mutableStateOf<GroupMember?>(null)}
    var confirm by remember{mutableStateOf<GroupMember?>(null)}
    editing?.let{player->
        FriendNicknameDialog(player,{editing=null}){value->
            val result=account.group("friend-nickname","handle" to player.handle,"nickname" to value,"requestId" to player.requestId.orEmpty())
            fun renamed(p:GroupMember)=if(p.handle==player.handle)p.copy(nickname=result.nickname) else p
            data=data?.copy(friends=data?.friends?.map(::renamed))
            profile=profile?.let(::renamed)
            editing=null
        }
    }
    var busy by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf(false)}
    var peerOffline by remember{mutableStateOf(false)}
    fun run(op:String="list",handle:String="",requestId:String?=null){
        if(busy)return
        busy=true
        error=false
        scope.launch{
            try{
                if(op!="search"){
                    data=if(requestId!=null)account.group(op,"handle" to handle,"requestId" to requestId)
                        else account.group(op,"handle" to handle)
                    if(tradeProfile!=null)profile=data?.friends?.find{it.handle==tradeProfile}
                    peerOffline=false
                }
                if(op=="request" || op=="accept"){adding=false;query=""}
                if(op=="search" || op=="list" && invite!=null && adding){
                    val entered=query
                    val result=account.group("search","query" to entered.trim().removePrefix("@"))
                    if(query==entered){
                        peerOffline=!result.unavailable.isNullOrEmpty()
                        matches=result.matches
                    }
                }else matches=null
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
    fun currentPlayer(p:GroupMember):GroupMember {
        val seen=status?.presence?.get(p.handle) ?: return p
        return p.copy(seen=if(p.remote)seen else maxOf(p.seen,seen),activityLabel=status.activities?.get(p.handle))
    }
    // A just-accepted request can precede the first list refresh.
    LaunchedEffect(profile?.requestId){
        val friend=profile ?: return@LaunchedEffect
        if(!friend.remote || friend.joined>0)return@LaunchedEffect
        try{
            val details=account.group("profile","handle" to friend.handle,"requestId" to requireNotNull(friend.requestId)).profile
            if(details!=null && profile?.requestId==friend.requestId){
                val updated=details.copy(nickname=profile?.nickname,canTrade=friend.canTrade,canViewWants=friend.canViewWants)
                profile=updated
                data=data?.copy(friends=data?.friends?.map{if(it.requestId==friend.requestId)updated else it})
            }
        }catch(e:CancellationException){throw e}
        catch(_:Exception){ /* Keep nickname and removal available when the peer is offline. */ }
    }
    LaunchedEffect(status,adding,profile,target){
        val loaded=data
        if(loaded!=null && status!=null && !folder && !adding && profile==null && target==null &&
            (loaded.remoteRevision!=status.remoteRevision || loaded.pending!=status.pending || loaded.trades!=status.trades || loaded.notices!=status.notices))run()
    }
    fun back(){
        if(target!=null){target=null;run()}
        else if(trading){trading=false;profile=null;offeredTrade=null;run()}
        else if(tradeProfile!=null)close()
        else if(profile!=null){profile=null;directWants=false}
        else if(notifications){notifications=false;run()}
        else close()
    }
    BackHandler{back()}
    if(trading && profile!=null){
        val friend=requireNotNull(profile)
        val room=offeredTrade ?: (status?:data)?.trades?.find{it.handle==friend.handle}
        TradeWindow(account,cache,room,friend,open,::back)
        return
    }
    if(tradeProfile!=null && profile==null){
        Column(Modifier.fillMaxSize().pageInsets().statusBarsPadding().padding(horizontal=8.dp)){
            MobileBar("Profile",close)
            when {
                busy || (data==null && !error)->Loading(compact=true)
                error->OutlinedButton(onClick={run()}){Text("Retry")}
                else->Text("This friend profile is no longer available.")
            }
        }
        return
    }
    val glassList=target==null && profile==null
    val needsStatusPadding=!glassList && target?.handle.isNullOrEmpty() && target?.focus==null &&
        (target!=null || profile==null || trading)
    Column(Modifier.fillMaxSize().pageInsets().then(if(needsStatusPadding)Modifier.statusBarsPadding() else Modifier).padding(horizontal=8.dp)){
        val t=target
        if(t!=null){
            if(!notifications && t.handle.isEmpty() && t.focus==null){
                MobileBar("Comments",::back)
                Discussion(account,t,0.dp,cache,open)
            }else SharedPreview(cache,{account.friendDeck(t)},::back,open,thread=t)
            return@Column
        }
        val playerInfo=profile?.let(::currentPlayer)
        if(playerInfo!=null){
            val inviteTrade=(status?:data)?.trades?.find{it.handle==playerInfo.handle}
            FriendProfile(account,playerInfo,cache,open,::back,{target=it},{offer->
                if(tradeProfile!=null)close() else {offeredTrade=offer;trading=true}
            },{confirm=playerInfo},directWants,now,inviteTrade!=null,
                own=playerInfo.handle==data?.me?.handle,nickname={editing=playerInfo},onProfile={updated->
                    profile=updated
                    data=data?.copy(me=profile)
                }){data=it}
            return@Column
        }
        if(notifications)ToolPage("Notifications",::back,scrollable=false){
            NotificationHistory(account,now){note->
                val friend=data?.friends?.find{it.handle==note.handle}
                when{
                    note.target!=null->target=note.target.thread()
                    note.deck!=null->target=ThreadKey("",note.deck)
                    friend!=null->{
                        profile=friend
                        trading=note.room!=null && (friend.remote || data?.trades?.any{it.id==note.room}==true)
                    }
                    else->back()
                }
            }
        }
        @Composable fun progress(){
            if(busy)Loading(compact=true)
            if(error)TextButton(onClick={run()}){Text("Couldn’t complete request · Reload")}
        }
        if(folder){
            GlassPage(modifier=Modifier.deckBleed(),header={
                MobileBar("Shared With Me",::back)
                progress()
            }){inset->
                val group=data?:return@GlassPage
                val shared=group.friends.orEmpty().filter{it.remote || !it.decks.isNullOrEmpty()}
                val nav=LocalGroup.current
                if(shared.isEmpty())Column(Modifier.fillMaxWidth().padding(top=inset+40.dp),horizontalAlignment=Alignment.CenterHorizontally){
                    Text("No decks shared yet",color=Muted)
                    OutlinedButton(modifier=Modifier.padding(top=12.dp),onClick={nav?.go("friends")}){Text("Go to Playgroup")}
                }else Box(Modifier.padding(horizontal=8.dp)){
                    SharedDeckGrid(account,shared,inset=inset){target=it}
                }
            }
            return@Column
        }
        val populated=data?.let{!it.friends.isNullOrEmpty() || !it.incoming.isNullOrEmpty() || !it.outgoing.isNullOrEmpty()}==true
        PlaygroupList(::back,(status?:data)?.unseen?:0,populated,{notifications=true},{adding=true}){
            progress()
            val group=data?:return@PlaygroupList
            if(!group.unavailable.isNullOrEmpty())Text("Peer connection pending. Some changes may take longer.",color=Muted)
            group.me?.let{me->
                PlayerRow(me,now,Modifier.clickable{directWants=false;profile=me},own=true)
            }
            LocalLimited.current?.let { controller->
                val active=controller.events.filter{it.active || it.status=="invited"}
                if(active.isNotEmpty())CategoryLabel("Events · "+active.size)
                active.forEach{e->EventStrip(e,controller){controller.open(e.id)}}
            }
            val trades=group.trades.orEmpty().filter{it.state=="active"}.distinctBy{it.handle}
            if(trades.isNotEmpty())CategoryLabel("Open trades · "+trades.size)
            trades.forEach{offer->
                group.friends?.find{it.handle==offer.handle}?.let{friend->
                    PlayerRow(currentPlayer(friend),now,Modifier.clickable{
                        profile=friend
                        trading=true
                    },detail=offer.summary())
                }
            }
            @Composable fun player(p:GroupMember,action:String,label:String){
                Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                    Column(Modifier.weight(1f)){
                        Text(p.displayName)
                        if(p.remote)Text(p.handle,fontSize=12.sp,color=Muted)
                    }
                    OutlinedButton(enabled=!busy,onClick={run(action,p.handle,p.requestId)}){Text(label)}
                    if(action=="accept")TextButton(onClick={run("remove",p.handle,p.requestId)}){Text("Decline")}
                }
            }
            @Composable fun addFriends(){
                val own=query.trim().removePrefix("@").equals(group.me?.handle,true)
                fun search(){if(!own && query.isNotBlank())run("search")}
                SearchPill(query,{query=it.take(50);matches=null},"User id or username",submit=::search){
                    TextButton(enabled=!own && query.isNotBlank() && !busy,onClick=::search){Text("Find")}
                }
                if(own)Text("This is your User id.",color=Muted)
                else if(peerOffline)Text("Couldn’t check @deckhand. Try again later.",color=Muted)
                else if(matches?.isEmpty()==true)Text("No player found.",color=Muted)
                matches?.filter{it.handle!=group.me?.handle}?.forEach{p->
                    if((group.incoming.orEmpty()+group.outgoing.orEmpty()+group.friends.orEmpty()).none{it.handle==p.handle})
                        player(p,"request","Add")
                    else Text(p.displayName+" is already connected or requested.")
                }
                if(query==invite)PeerShareButton(invite,Modifier.fillMaxWidth())
                group.me?.handle?.let { handle ->
                    val userId=handle+"@mtgdeckhand"
                    Row(Modifier.fillMaxWidth().border(1.dp,Muted.copy(alpha=.35f),RoundedCornerShape(12.dp))
                        .padding(start=12.dp,end=4.dp,top=6.dp,bottom=6.dp),verticalAlignment=Alignment.CenterVertically){
                        Column(Modifier.weight(1f)){
                            Text("Your User ID",color=Muted,fontSize=12.sp)
                            Text(userId,fontSize=14.sp)
                        }
                        IconButton(onClick={
                            ctx.getSystemService(android.content.ClipboardManager::class.java)
                                .setPrimaryClip(android.content.ClipData.newPlainText("User ID",userId))
                            if(android.os.Build.VERSION.SDK_INT<33)
                                android.widget.Toast.makeText(ctx,"User ID copied.",android.widget.Toast.LENGTH_SHORT).show()
                        }){
                            Icon(androidx.compose.ui.res.painterResource(R.drawable.web_copy),"Copy User ID",Modifier.size(21.dp),tint=Accent)
                        }
                    }
                }
                OutlinedButton(modifier=Modifier.fillMaxWidth(),onClick={
                    val link="https://mtgdeckhand.com/share?invite="+group.me?.handle
                    ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,link),"Invite a friend"))
                }){Text("Share invitation link")}
            }
            if(!populated)Frame("Add friends"){addFriends()}
            else if(adding)SheetDialog(onDismissRequest={adding=false},title={Text("Add friends")},text={
                Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    addFriends()
                    if(error)Text("Couldn’t complete request.",color=IssueRed)
                }
            })
            group.trades.orEmpty().filter{it.state=="pending"}.forEach{offer->
                HubRow(R.drawable.web_bell,offer.name,if(offer.incoming)"Trade request" else "Trade sent"){
                    offeredTrade=offer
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
                    wants={profile=p;directWants=true}, remove={confirm=p},nickname={editing=p})
            }}
        }
    }
    confirm?.let{p->SheetDialog(onDismissRequest={confirm=null},title={Text("Remove ${p.displayName} from your playgroup?")},
        confirmButton={TextButton(onClick={confirm=null;profile=null;directWants=false;run("remove",p.handle,p.requestId)}){Text("Remove")}})}
}

@Composable
private fun CommentSuggestions(field:TextFieldValue,cache:OfflineCards,change:(TextFieldValue)->Unit){
    val fragment=activeMention(field) ?: return
    if(fragment.isBlank()){
        Text("Type a card name…",Modifier.padding(8.dp),color=Muted)
        return
    }
    key(fragment){
        val matches by produceState(emptyList<OracleRow>(),cache.edition,cache.supplements){
            delay(85)
            value=cache.dao.find(fragment.lowercase(),0).take(8)
        }
        if(matches.isNotEmpty())Surface(Modifier.fillMaxWidth().heightIn(max=144.dp),shape=RoundedCornerShape(14.dp),tonalElevation=4.dp){
            Column(Modifier.verticalScroll(rememberScrollState())){
                matches.forEach{card->
                    val completed=insertMention(field,card.name)
                    Text(card.name,Modifier.fillMaxWidth().clickable(enabled=completed.text.length<=1000){change(completed)}
                        .padding(horizontal=14.dp,vertical=11.dp),fontSize=14.sp)
                }
            }
        }
    }
}

@Composable
internal fun LikeCount(kind:String,count:Int,liked:Boolean,mine:Boolean,enabled:Boolean,toggle:()->Unit){
    Row(Modifier.clip(CircleShape).clickable(enabled=enabled && !mine,onClick=toggle)
        .defaultMinSize(minWidth=44.dp,minHeight=40.dp).padding(horizontal=6.dp),
        horizontalArrangement=Arrangement.spacedBy(5.dp,Alignment.CenterHorizontally),verticalAlignment=Alignment.CenterVertically){
        val label=when{mine->"Likes";liked->"Unlike $kind";else->"Like $kind"}
        Icon(if(liked)Icons.Default.Favorite else Icons.Default.FavoriteBorder,label,Modifier.size(18.dp),
            tint=if(liked)Accent else Foreground)
        Text(count.toString(),fontSize=13.sp,color=Foreground,fontWeight=FontWeight.SemiBold)
    }
}

@Composable
internal fun rememberDeckLikes(account:AccountModel,thread:ThreadKey?,publication:PublicDeck?,changed:(Int)->Unit):@Composable ()->Unit{
    val scope=rememberCoroutineScope()
    var result by remember{mutableStateOf<GroupReply?>(null)}
    var busy by remember{mutableStateOf(false)}
    val context=LocalContext.current
    suspend fun update(toggle:Boolean){
        if(!account.active){
            android.widget.Toast.makeText(context,"Sign in to like decks.",android.widget.Toast.LENGTH_SHORT).show()
            return
        }
        busy=true
        try{
            val fields=if(publication!=null)mutableListOf("publicId" to publication.id)
                else mutableListOf("deck" to requireNotNull(thread).deck,"handle" to thread.handle)
            if(toggle)fields.add("like" to if(result?.liked==true)"no" else "yes")
            val data=account.group(if(toggle)"like-deck" else "deck-likes",*fields.toTypedArray())
            result=data
            changed(data.likes)
        }catch(e:CancellationException){throw e}
        catch(_:Exception){
            if(toggle)android.widget.Toast.makeText(context,"Couldn’t update likes. Try again.",android.widget.Toast.LENGTH_SHORT).show()
        }finally{busy=false}
    }
    LaunchedEffect(account.accountId){if(account.active)update(false)}
    return {
        val state=result
        LikeCount("deck",state?.likes?:publication?.likes?:0,state?.liked==true,state?.mine==true,!busy){
            scope.launch{update(state!=null || !account.active)}
        }
    }
}

@Composable
internal fun CommentDestination(account:AccountModel,cache:OfflineCards,token:String,back:()->Unit,
                                open:(Copy)->Unit,own:(ThreadKey)->Unit){
    var target by remember{mutableStateOf<ThreadKey?>(null)}
    var error by remember{mutableStateOf(false)}
    var retry by remember{mutableIntStateOf(0)}
    LaunchedEffect(retry){
        error=false
        try{
            val thread=requireNotNull(account.group("open-alert","token" to token).target).thread()
            if(thread.handle.isEmpty() && account.displaySnapshot.shelves.orEmpty().any{
                    it.id==thread.deck && it.shareType in listOf("friends","public")
                })own(thread)
            else target=thread
        }catch(e:CancellationException){throw e}
        catch(_:Exception){error=true}
    }
    val thread=target
    if(thread!=null){
        SharedPreview(cache,{account.friendDeck(thread)},
            back,open,thread)
    }else Column(Modifier.statusBarsPadding()){
        MobileBar("Comments",back)
        if(error)TextButton(onClick={retry++}){Text("Comment unavailable · Retry")}else Loading()
    }
}
