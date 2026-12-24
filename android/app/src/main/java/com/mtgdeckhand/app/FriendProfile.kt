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
    val shared=decks.orEmpty()
    return shared.filter{it.commanderId!=null}.maxByOrNull{it.edited}?.commanderId
        ?: shared.filter{it.coverId!=null}.maxByOrNull{it.edited}?.coverId
}

@Composable
private fun FriendName(player:GroupMember,now:Long,banner:Boolean){
    val online=player.isOnline(now)
    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
        Text(player.displayName,Modifier.weight(1f,fill=false),fontWeight=FontWeight.Bold,
            fontSize=if(banner)24.sp else 16.sp,lineHeight=if(banner)30.sp else 21.sp,
            color=if(banner)Color.White else Foreground,maxLines=2,overflow=TextOverflow.Ellipsis)
        Box(Modifier.size(12.dp).semantics{contentDescription=if(online)"Online" else "Offline"}
            .background(if(online)Color(0xff42dc88) else Color(0xff949699),CircleShape)
            .border(1.dp,Color.Black.copy(.35f),CircleShape))
    }
}

@Composable
internal fun FriendRow(player:GroupMember,now:Long,hasTrade:Boolean,open:()->Unit,
                       trade:()->Unit,wants:()->Unit,remove:()->Unit){
    var menu by remember{mutableStateOf(false)}
    var point by remember{mutableStateOf(IntOffset.Zero)}
    Box {
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Glass)
            .border(1.dp,Foreground.copy(.14f),RoundedCornerShape(16.dp))
            .pointerInput(Unit){awaitEachGesture{
                point=awaitFirstDown(false,PointerEventPass.Initial).position.round()
            }}.combinedClickable(onClick=open,onLongClickLabel="Friend options",onLongClick={menu=true})
            .padding(14.dp),verticalAlignment=Alignment.CenterVertically){
            Box(Modifier.size(40.dp).background(ButtonGold.copy(.12f),CircleShape),contentAlignment=Alignment.Center){
                Text(player.displayName.take(1).uppercase(),fontWeight=FontWeight.Bold,color=Gold,fontSize=18.sp)
            }
            Column(Modifier.weight(1f).padding(horizontal=12.dp)){
                FriendName(player,now,false)
                Text(if(player.isOnline(now))"Online" else "Last online "+lastSeen(player.seen,now),
                    color=Muted,fontSize=12.sp,lineHeight=17.sp)
            }
            Text("›",fontSize=22.sp)
        }
        if(menu)Box(Modifier.offset{point}){
            DropdownMenu(expanded=true,onDismissRequest={menu=false},containerColor=MaterialTheme.colorScheme.surface){
                @Composable fun action(text:String,icon:Int,fn:()->Unit,danger:Boolean=false){
                    DropdownMenuItem(text={Text(text,color=if(danger)IssueRed else Foreground)},
                        leadingIcon={Icon(painterResource(icon),null,Modifier.size(19.dp),tint=if(danger)IssueRed else Accent)},
                        onClick={menu=false;fn()})
                }
                action(if(hasTrade)"Open trade" else "Request trade",R.drawable.web_trade,trade)
                action("View Wants",R.drawable.web_heart,wants)
                HorizontalDivider()
                action("Remove friend",R.drawable.web_trash,remove,true)
            }
        }
    }
}

@Composable
internal fun FriendBanner(inset:Dp,player:GroupMember,now:Long,hasTrade:Boolean,wants:()->Unit,trade:()->Unit,
                          friendCount:Int,showFriends:()->Unit){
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
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                Box(Modifier.weight(1f)){FriendName(player,now,true)}
                OutlinedButton(onClick=showFriends,contentPadding=PaddingValues(horizontal=12.dp,vertical=5.dp),
                    border=BorderStroke(1.dp,Color.White.copy(.45f)),
                    colors=ButtonDefaults.outlinedButtonColors(contentColor=Color.White,containerColor=Color.Black.copy(.24f))){
                    Text(if(friendCount==1)"1 friend" else "$friendCount friends",fontSize=13.sp)
                    Text("  ›",fontSize=18.sp)
                }
            }
            @Composable fun fact(label:String,value:String){
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                    Text(label,Modifier.weight(.42f),color=Color.White.copy(.77f),fontSize=13.sp,lineHeight=18.sp)
                    Text(value,Modifier.weight(.58f),color=Color.White,fontWeight=FontWeight.Medium,
                        fontSize=13.sp,lineHeight=18.sp,textAlign=androidx.compose.ui.text.style.TextAlign.End)
                }
            }
            fact("Joined",friendDate(player.joined))
            fact("Last online",lastSeen(player.seen,now))
            fact("Last edited deck",latest?.name?:"—")
            Row(Modifier.fillMaxWidth().padding(top=8.dp),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                OutlinedButton(onClick=wants,modifier=Modifier.weight(1f),contentPadding=PaddingValues(8.dp),
                    border=BorderStroke(1.dp,Color.White.copy(.55f)),colors=ButtonDefaults.outlinedButtonColors(contentColor=Color.White)){
                    Icon(painterResource(R.drawable.web_heart),null,Modifier.size(17.dp))
                    Text(" Wants",fontSize=14.sp)
                }
                Button(onClick=trade,modifier=Modifier.weight(1.35f),contentPadding=PaddingValues(8.dp),
                    colors=ButtonDefaults.buttonColors(containerColor=ButtonGold,contentColor=Ink)){
                    Icon(painterResource(R.drawable.web_trade),null,Modifier.size(17.dp))
                    Text(if(hasTrade)" Open trade" else " Request trade",fontSize=14.sp)
                }
            }
        }
    }
}

@Composable
internal fun FriendConnections(player:GroupMember,close:()->Unit,count:(Int)->Unit,
                               updated:(GroupReply)->Unit,group:suspend (String,String)->GroupReply){
    var people by remember{mutableStateOf<List<FriendConnection>?>(null)}
    var error by remember{mutableStateOf("")}
    var pending by remember{mutableStateOf<String?>(null)}
    var attempt by remember{mutableIntStateOf(0)}
    val scope=rememberCoroutineScope()
    LaunchedEffect(player.handle,attempt){
        error=""
        try{
            val rows=requireNotNull(group("connections",player.handle).connections)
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
                val reply=group(op,person.handle)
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
                                if(person.name!=person.handle)Text(person.handle,color=Muted,fontSize=11.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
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
