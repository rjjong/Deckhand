package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import coil.compose.AsyncImage
import androidx.compose.ui.draw.blur
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val joinedDate = DateTimeFormatter.ofPattern("dd MMMM yyyy",Locale.ENGLISH)
internal fun friendDate(at:Long,zone:ZoneId=ZoneId.systemDefault()):String =
    if(at<=0)"—" else joinedDate.format(Instant.ofEpochMilli(at).atZone(zone))

internal fun lastSeen(at:Long,now:Long):String = when {
    at<=0 -> "—"
    now-at in 86_400_000L until 172_800_000L -> "yesterday"
    else -> editedAgo(at,now).lowercase(Locale.ENGLISH)
}

internal fun GroupMember.isOnline(now:Long)=seen>0 && now-seen<120_000L
internal fun GroupMember.bannerId():String? {
    banner?.let{return it}
    val shared=decks.orEmpty()
    return shared.filter{it.commanderId!=null}.maxByOrNull{it.edited}?.commanderId
        ?: shared.filter{it.coverId!=null}.maxByOrNull{it.edited}?.coverId
        ?: avatarId.takeIf{remote}
}

@Composable
internal fun FriendNicknameDialog(player:GroupMember,close:()->Unit,save:suspend (String)->Unit){
    var value by remember(player.handle){mutableStateOf(player.nickname.orEmpty())}
    var saving by remember{mutableStateOf(false)}
    var failed by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    fun submit(name:String){
        saving=true
        scope.launch{
            try{save(name)}
            catch(e:CancellationException){throw e}
            catch(_:Exception){failed=true}
            finally{saving=false}
        }
    }
    AlertDialog(onDismissRequest=close,title={Text("Nickname for ${player.name}")},
        text={OutlinedTextField(value,{value=it.take(40)},singleLine=true,enabled=!saving,
            label={Text("Nickname")},placeholder={Text(player.name)},isError=failed,
            supportingText={Text(if(failed)"Couldn’t save. Try again." else "Only visible to you.")})},
        confirmButton={TextButton(enabled=!saving,onClick={submit(value.trim())}){Text("Save")}},
        dismissButton={Row{
            if(!player.nickname.isNullOrBlank())TextButton(enabled=!saving,onClick={submit("")}){Text("Clear")}
            TextButton(onClick=close){Text("Cancel")}
        }})
}

@Composable
private fun PlayerAvatar(player:GroupMember,now:Long,showStatus:Boolean=true){
    val online=player.isOnline(now)
    Box{
    Box(Modifier.size(42.dp).clip(CircleShape).background(Ink).background(Accent.copy(.14f)),contentAlignment=Alignment.Center){
        val name=player.name.ifBlank{player.handle}
        Text(name.take(Character.charCount(name.codePointAt(0))).uppercase(),fontWeight=FontWeight.Bold,color=Accent,fontSize=18.sp)
        player.avatar?.let{AsyncImage(it,null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop)}
    }
        if(showStatus && !player.publicOnly && (!player.remote || player.seen>0))Box(Modifier.align(Alignment.BottomEnd).size(12.dp).semantics{contentDescription=if(online)"Online" else "Offline"}
            .background(if(online)Color(0xff42dc88) else Color(0xff949699),CircleShape)
            .border(1.dp,Color.Black.copy(.35f),CircleShape))
    }
}

@Composable
private fun FriendName(player:GroupMember,now:Long,banner:Boolean){
    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
        if(banner)PlayerAvatar(player,now)
        Text(player.displayName,Modifier.weight(1f,fill=false),fontWeight=FontWeight.Bold,
            fontSize=if(banner)24.sp else 16.sp,lineHeight=if(banner)30.sp else 21.sp,
            color=if(banner)Color.White else Foreground,maxLines=2,overflow=TextOverflow.Ellipsis)

    }
}

@Composable
internal fun PlayerRow(player:GroupMember,now:Long,action:Modifier,own:Boolean=false,detail:String?=null){
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Glass)
        .border(1.dp,Foreground.copy(.14f),RoundedCornerShape(16.dp))
        .then(action)
        .padding(14.dp),verticalAlignment=Alignment.CenterVertically){
        PlayerAvatar(player,now,!own)
        Column(Modifier.weight(1f).padding(horizontal=12.dp)){
            FriendName(player,now,false)
            Text(detail ?: if(own)"My Profile" else if(player.remote && player.seen<=0)"Status not shared" else if(player.isOnline(now))player.activityLabel?:"Online" else "Last online "+lastSeen(player.seen,now),
                color=Muted,fontSize=12.sp,lineHeight=17.sp)
        }
        Text("›",fontSize=22.sp)
    }
}

@Composable
internal fun FriendRow(player:GroupMember,now:Long,hasTrade:Boolean,open:()->Unit,
                       trade:()->Unit,wants:()->Unit,remove:()->Unit,nickname:()->Unit){
    var menu by remember{mutableStateOf(false)}
    var point by remember{mutableStateOf(IntOffset.Zero)}
    Box {
        PlayerRow(player,now,Modifier.pointerInput(Unit){awaitEachGesture{
                point=awaitFirstDown(false,PointerEventPass.Initial).position.round()
            }}.combinedClickable(onClick=open,onLongClickLabel="Friend options",onLongClick={menu=true}))
        if(menu)Box(Modifier.offset{point}){
            DropdownMenu(expanded=true,onDismissRequest={menu=false},containerColor=MaterialTheme.colorScheme.surface){
                @Composable fun action(text:String,icon:Int,fn:()->Unit,danger:Boolean=false){
                    DropdownMenuItem(text={Text(text,color=if(danger)IssueRed else Foreground)},
                        leadingIcon={Icon(painterResource(icon),null,Modifier.size(19.dp),tint=if(danger)IssueRed else Accent)},
                        onClick={menu=false;fn()})
                }
                if(!player.remote || player.canTrade)action(if(hasTrade)"Open trade" else "Request trade",R.drawable.web_trade,trade)
                if(!player.remote || player.canViewWants)action("View Wants",R.drawable.web_heart,wants)
                action(if(player.nickname.isNullOrBlank())"Add nickname" else "Edit nickname",R.drawable.web_edit,nickname)
                HorizontalDivider()
                action("Remove friend",R.drawable.web_trash,remove,true)
            }
        }
    }
}

@Composable
internal fun FriendBanner(inset:Dp,player:GroupMember,now:Long){
    val latest=player.decks.orEmpty().maxByOrNull{it.edited}
    Box(Modifier.deckBleed().fillMaxWidth().background(Ink)){
        val art=player.bannerId()
        if(art!=null)AsyncImage(photo(art,"art_crop"),null,Modifier.matchParentSize().blur(2.dp),
            contentScale=ContentScale.Crop,alignment=Alignment.TopCenter)
        else Box(Modifier.matchParentSize().background(Brush.linearGradient(listOf(Accent.copy(.7f),Ink))))
        Box(Modifier.matchParentSize().background(Brush.verticalGradient(
            0f to Color.Transparent,.38f to Color.Black.copy(.62f),1f to Ink)))
        Column(Modifier.fillMaxWidth().padding(start=16.dp,end=16.dp,top=inset+36.dp,bottom=16.dp),
            verticalArrangement=Arrangement.spacedBy(6.dp)){
            FriendName(player,now,true)
            if(player.publicOnly)return@Column
            @Composable fun fact(label:String,value:String){
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                    Text(label,Modifier.weight(.42f),color=Color.White.copy(.77f),fontSize=13.sp,lineHeight=18.sp)
                    Text(value,Modifier.weight(.58f),color=Color.White,fontWeight=FontWeight.Medium,
                        fontSize=13.sp,lineHeight=18.sp,textAlign=androidx.compose.ui.text.style.TextAlign.End)
                }
            }
            if(!player.nickname.isNullOrBlank())fact("Username",player.name)
            if(player.isOnline(now))player.activityLabel?.let{fact("Online",it)}
            if(player.joined>0)fact("Joined",if(player.remote)friendDate(player.joined,ZoneId.of("UTC")) else friendDate(player.joined))
            if(player.remote && player.seen<=0)fact("Status",if(player.joined>0)"Not shared" else "Unavailable")
            else fact("Last online",lastSeen(player.seen,now))
            if(!player.remote || player.decks!=null)fact("Last edited deck",latest?.name?:"—")
        }
    }
}

@Composable
internal fun ProfileActions(own:Boolean,friendCount:Int?,hasTrade:Boolean,showFriends:()->Unit,wants:()->Unit,binders:()->Unit,
                            trade:()->Unit,remove:()->Unit,art:()->Unit,avatar:()->Unit={},nickname:()->Unit={},remote:Boolean=false,hideActivity:Boolean=false,privacy:(Boolean)->Unit={},
                            canTrade:Boolean=false,canViewWants:Boolean=false,sharePeerWants:Boolean=false,sharing:(Boolean)->Unit={}){
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal=8.dp,vertical=4.dp)){
        if(own)Row(Modifier.fillMaxWidth().padding(14.dp),verticalAlignment=Alignment.CenterVertically){
            Column(Modifier.weight(1f)){
                Text("Hide my activity",fontWeight=FontWeight.Bold)
                Text("Friends can still see when you’re online.",color=Muted,fontSize=12.sp,lineHeight=16.sp)
            }
            CompactSwitch(hideActivity,privacy)
        }
        if(own)Row(Modifier.fillMaxWidth().padding(14.dp),verticalAlignment=Alignment.CenterVertically){
            Column(Modifier.weight(1f)){
                Text("Share Wants with Deckhand friends",fontWeight=FontWeight.Bold)
                Text("Unfiled Wants and lists set to Friends. Private lists and automatic deck needs stay hidden.",color=Muted,fontSize=12.sp,lineHeight=16.sp)
            }
            CompactSwitch(sharePeerWants,sharing)
        }
        if(own)HubRow(R.drawable.web_artwork,"Change avatar","Choose card art or restore your default avatar",avatar)
        else HubRow(R.drawable.web_edit,"Nickname","Only visible to you",nickname)
        if(own)HubRow(R.drawable.web_artwork,"Change banner art","Choose artwork or restore the automatic banner",art)
        if(!remote || canViewWants)HubRow(R.drawable.web_heart,"View wants","Wanted cards",wants)
        HubRow(R.drawable.web_binder,"View binders","Binders shared with friends",binders)
        if((!remote || canTrade) && !own)HubRow(R.drawable.web_trade,if(hasTrade)"Open trade" else "Request trade","Trade cards with this player",trade)
        val count=when(friendCount){null->"Playgroup";1->"1 friend";else->"$friendCount friends"}
        HubRow(R.drawable.web_friends,"View friends",count,showFriends)
        if(!own){
            Spacer(Modifier.weight(1f))
            OutlinedButton(onClick=remove,modifier=Modifier.fillMaxWidth(),
                border=BorderStroke(1.dp,IssueRed),colors=ButtonDefaults.outlinedButtonColors(contentColor=IssueRed)){
                Icon(painterResource(R.drawable.web_trash),null,Modifier.size(18.dp))
                Text("  Remove friend")
            }
        }
    }
}

@Composable
internal fun FriendConnections(player:GroupMember,close:()->Unit,count:(Int)->Unit,
                               updated:(GroupReply)->Unit,group:suspend (String,String,String?)->GroupReply){
    var people by remember{mutableStateOf<List<FriendConnection>?>(null)}
    var error by remember{mutableStateOf("")}
    var pending by remember{mutableStateOf<String?>(null)}
    var attempt by remember{mutableIntStateOf(0)}
    val scope=rememberCoroutineScope()
    LaunchedEffect(player.handle,attempt){
        error=""
        try{
            val result=group("connections",player.handle,player.requestId.takeIf{player.remote})
            if(result.unsupported){
                error="This server doesn’t support sharing friend lists yet."
                return@LaunchedEffect
            }
            val rows=requireNotNull(result.connections)
            people=rows
            count(rows.size)
        }catch(e:CancellationException){throw e}
        catch(_:Exception){error="Couldn’t load friends."}
    }
    fun connect(person:FriendConnection){
        if(pending!=null)return
        pending=person.handle
        error=""
        scope.launch{
            try{
                val op=if(person.status=="incoming")"accept" else "request"
                val reply=group(op,person.handle,person.requestId)
                updated(reply)
                val status=when{
                    reply.friends.orEmpty().any{it.handle==person.handle}->"friend"
                    reply.incoming.orEmpty().any{it.handle==person.handle}->"incoming"
                    else->"outgoing"
                }
                people=people?.map{if(it.handle==person.handle)it.copy(status=status) else it}
            }catch(e:CancellationException){throw e}
            catch(e:Exception){
                error=if((e as? retrofit2.HttpException)?.code()==429)"Request limit reached. Try again later."
                    else "Couldn’t update the request. Please try again."
            }finally{pending=null}
        }
    }
    AlertDialog(onDismissRequest=close,title={
        Text(player.displayName+"’s friends",maxLines=2,overflow=TextOverflow.Ellipsis)
    },text={
        Column{
            if(error.isNotEmpty())Text(error,color=IssueRed)
            val rows=people
            when{
                rows==null && error.isNotEmpty()->TextButton(onClick={attempt++}){Text("Retry")}
                rows==null->Loading(compact=true)
                rows.isEmpty()->Text("No friends yet.",color=Muted)
                else->LazyColumn(Modifier.fillMaxWidth().heightIn(max=420.dp)){
                    items(rows,key={it.handle}){person->
                        Row(Modifier.fillMaxWidth().heightIn(min=56.dp),verticalAlignment=Alignment.CenterVertically,
                            horizontalArrangement=Arrangement.spacedBy(8.dp)){
                            Column(Modifier.weight(1f)){
                                Text(person.name,color=Foreground,fontWeight=FontWeight.SemiBold,maxLines=2,overflow=TextOverflow.Ellipsis)
                                if(!person.remote && person.name!=person.handle)Text(person.handle,color=Muted,fontSize=11.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                            }
                            when(person.status){
                                "available","incoming"->OutlinedButton(enabled=pending==null,onClick={connect(person)},
                                    contentPadding=PaddingValues(horizontal=12.dp)){
                                    Text(if(person.status=="incoming")"Accept" else "Add friend",fontSize=13.sp)
                                }
                                "self"->Text("You",color=Muted)
                                "friend"->Text("Friends",color=Muted)
                                "outgoing"->Text("Request sent",color=Muted,fontSize=13.sp)
                            }
                        }
                    }
                }
            }
        }
    },confirmButton={TextButton(onClick=close){Text("Close")}})
}
