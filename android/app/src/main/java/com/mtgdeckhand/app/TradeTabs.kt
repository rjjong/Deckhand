package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.*

data class TradeMatch(val name:String,val friends:List<GroupMember>)

@Composable
internal fun BoxScope.TradeBadge(mine:Boolean,friend:Boolean,small:Boolean=false){
    if(!mine && !friend)return
    val modifier=Modifier.align(Alignment.BottomStart).padding(if(small)1.dp else 6.dp)
        .size(if(small)18.dp else 27.dp)
        .background(if(mine)Color(0xFF126741) else Color(0xff183c69),CircleShape)
        .border(1.dp,Color.White.copy(.65f),CircleShape).padding(if(small)2.dp else 4.dp)
    if(mine)Icon(Icons.Default.Check,"Available in your collection",modifier,tint=Color.White)
    else Icon(painterResource(R.drawable.web_friends),"A friend has a spare copy",modifier,tint=Color.White)
}

@Composable
internal fun WantedTradeOptions(account:AccountModel,name:String,friends:List<GroupMember>,open:(TradeInvite)->Unit){
    var selected by remember{mutableStateOf<GroupMember?>(null)}
    var sending by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf("")}
    val scope=rememberCoroutineScope()
    HorizontalDivider(color=Foreground.copy(.12f))
    Text("Available for trade",fontSize=13.sp,color=Muted)
    Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(8.dp)){
        friends.forEach{friend->
            OutlinedButton(onClick={selected=friend;error=""}){
                Icon(painterResource(R.drawable.web_friends),null,Modifier.size(18.dp),tint=Accent)
                Text(friend.displayName,Modifier.padding(start=6.dp))
            }
        }
    }
    selected?.let{friend->
        val existing=account.social?.trades.orEmpty().any{it.handle==friend.handle}
        AlertDialog(onDismissRequest={if(!sending)selected=null},
            title={Text(if(existing)"Add to trade" else "Request trade")},
            text={Column{
                Text("Ask ${friend.displayName} for $name? They choose the printing to offer. Both of you must confirm the trade.")
                if(error.isNotBlank())Text(error,color=IssueRed)
            }},
            confirmButton={Button(colors=goldButtonColors(),enabled=!sending,onClick={
                sending=true
                scope.launch{
                    try{
                        val room=requireNotNull(account.group("trade","action" to "request","handle" to friend.handle,"want" to name).room)
                        open(TradeInvite(friend.displayName,friend.handle,room.id,room.incoming,room.state))
                    }catch(e:CancellationException){throw e}
                    catch(e:Exception){
                        error=when((e as? retrofit2.HttpException)?.code()){
                            422->"This card is no longer available for trade."
                            else->"Couldn’t send the request. Try again."
                        }
                    }finally{sending=false}
                }
            }){Text(if(existing)"Add to trade" else "Request trade")}},
            dismissButton={TextButton(enabled=!sending,onClick={selected=null}){Text("Cancel")}})
    }
}

internal fun Trade.occupied()=a.isNotEmpty() || b.isNotEmpty() || !partnerName.isNullOrBlank()

@Composable
internal fun TradeTabs(draft:Trade?,rooms:List<TradeInvite>,current:String?,ready:Boolean,
                       select:(TradeInvite?)->Unit,switch:(Int)->Unit,create:()->Unit){
    val saved=draft?.drafts.orEmpty()
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
        Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
            @Composable fun tab(name:String,active:Boolean,friend:Boolean=false,click:()->Unit){
                val reveal=remember{BringIntoViewRequester()}
                LaunchedEffect(active,name){if(active){withFrameNanos{};reveal.bringIntoView()}}
                FilterChip(active,click,modifier=Modifier.bringIntoViewRequester(reveal),enabled=ready || current!=null,label={
                    Text(if(friend)name.trim().substringBefore(' ') else name,maxLines=1,overflow=TextOverflow.Ellipsis,modifier=Modifier.widthIn(max=132.dp))
                },leadingIcon=if(friend){{Icon(painterResource(R.drawable.web_friends),null,Modifier.size(16.dp))}}else null)
            }
            val active=draft?.activeTab?.coerceIn(0,saved.size)?:0
            for(position in 0..saved.size){
                val fallback=if(position==0)"My trade" else "Trade ${position+1}"
                if(position==active){
                    tab(draft?.partnerName.orEmpty().ifBlank{fallback},current==null){select(null)}
                }else{
                    val index=if(position<active)position else position-1
                    tab(saved[index].partnerName.orEmpty().ifBlank{fallback},false){switch(index)}
                }
            }
            rooms.forEach{room->tab(room.name,room.id==current,true){select(room)}}
        }
        IconButton(enabled=ready,onClick=create){
            Icon(Icons.Default.Add,"New trade",tint=Gold)
        }
    }
}
