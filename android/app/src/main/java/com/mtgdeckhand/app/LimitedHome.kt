package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.*
import java.time.*
import java.time.format.DateTimeFormatter

internal fun eventDate(time:Long)=Instant.ofEpochMilli(time).atZone(ZoneId.systemDefault())
    .format(DateTimeFormatter.ofPattern("EEE d MMM yyyy · HH:mm"))
internal fun eventCode(value:String):String? {
    val raw=value.trim()
    val code=if(raw.startsWith("https://mtgdeckhand.com/g/draft-"))raw.substringAfter("draft-") else raw
    return code.uppercase().takeIf{it.matches(Regex("[A-HJ-NP-Z2-9]{8}"))}
}

@Composable
internal fun EventStrip(e:LimitedEvent,c:LimitedController,click:()->Unit){
    Surface(onClick=click,modifier=Modifier.fillMaxWidth(),color=Accent.copy(.14f)){
        Row(Modifier.padding(horizontal=14.dp,vertical=10.dp),verticalAlignment=Alignment.CenterVertically){
            Icon(painterResource(R.drawable.web_draft),null,tint=Accent,modifier=Modifier.size(21.dp))
            Text(if(e.status=="invited")"Invitation · "+e.name else e.phaseName+" · "+e.name,
                Modifier.weight(1f).padding(horizontal=10.dp),fontWeight=FontWeight.Bold,maxLines=1,overflow=TextOverflow.Ellipsis)
            if(e.ends>0 || e.remaining>0)Text(eventTime(eventRemaining(e,e.table?.extra?:0,c)),color=AccentText)
            Icon(Icons.Default.KeyboardArrowRight,null)
        }
    }
}

@Composable
internal fun LimitedPage(account:AccountModel,cache:OfflineCards,c:LimitedController,close:()->Unit){
    var form by rememberSaveable{mutableStateOf("")}
    var dialog by remember{mutableStateOf("")}
    val e=c.selected
    fun back(){
        if(form.isNotEmpty())form=""
        else if(c.code.isNotEmpty())c.home()
        else close()
    }
    BackHandler{back()}
    if(form.isNotEmpty() && (form!="edit" || e!=null)){
        LimitedSetup(if(form=="edit")e else null,if(form=="edit")requireNotNull(e).kind else form,cache.dao,c){form=""}
        return
    }
    val view=androidx.compose.ui.platform.LocalView.current
    DisposableEffect(e?.active,e?.casual,view){
        val old=view.keepScreenOn
        if(e?.active==true && !e.casual)view.keepScreenOn=true
        onDispose{view.keepScreenOn=old}
    }
    val slot=c.booster
    if(slot!=null && e!=null && slot.event==e.id){
        key(slot){BoosterEditor(e,c,slot,cache.dao){c.booster=null}}
        return
    }
    Column(Modifier.fillMaxSize().pageInsets()){
        GlassPage(header={
            Column(Modifier.padding(horizontal=8.dp)){
                MobileBar(e?.name?:"Events",::back,e?.kindName){
                    HeaderIconButton(onClick={dialog="settings"}){Icon(Icons.Default.Settings,"Event preferences")}
                }
            }
        }){inset->
            key(c.code,e?.phase,e?.matches?.size){
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal=8.dp)
                    .padding(top=if(e==null)inset+10.dp else 0.dp,bottom=20.dp),
                    verticalArrangement=Arrangement.spacedBy(8.dp)){
                    if(e!=null)EventHeader(e,inset)
                    if(c.problem.isNotBlank())Text(c.problem,Modifier.fillMaxWidth().clickable{c.problem="";c.reload()},color=IssueRed)
                    if((c.loggedIn || c.code.isNotEmpty()) && !c.connected)Text(if(e==null)"Connecting to events…" else "Reconnecting… Timers may be out of date.",color=Muted)
                    if(e!=null){
                        if(!c.loggedIn && e.status=="visitor" && !e.guests){
                            Text("The organizer requires an account for this event.",color=Muted)
                            EventAction("Sign in"){dialog="account"}
                        }else LimitedRoom(e,c,account,{form="edit"})
                    }else if(c.code.isNotEmpty()){
                        if(c.problem.isBlank())Text("Opening event…")
                        else OutlinedButton(onClick={c.reload()}){Text("Retry")}
                    }else{
                        fun choose(kind:String){if(c.loggedIn)form=kind else dialog="account"}
                        ConstructedTile{choose("constructed")}
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                            CreateTile(true){choose("draft")}
                            CreateTile(false){choose("sealed")}
                        }
                        OutlinedButton(onClick={dialog="join"},modifier=Modifier.fillMaxWidth()){
                            Icon(Icons.Default.Add,null)
                            Text("Join event",Modifier.padding(start=6.dp))
                        }
                        if(!c.loggedIn)Text("Join an event with your name. Sign in to host.",color=Muted,fontSize=13.sp)
                        val list=c.events
                        EventCategory("Invitations",list.filter{it.status=="invited"},c)
                        EventCategory("Active events",list.filter{it.active},c)
                        EventCategory("Upcoming events",list.filter{it.phase=="lobby"&&it.status!="invited"}.sortedBy{it.startAt},c)
                        EventCategory("Cards to return",list.filter{it.awaitingReturn},c)
                        EventCategory("Event history",list.filter{it.finished && !it.awaitingReturn},c,true)
                    }
                }
            }
        }
    }
    if(dialog=="settings")LimitedPreferences(c){dialog=""}
    if(dialog=="join"){
        var value by remember{mutableStateOf("")}
        SheetDialog(onDismissRequest={dialog=""},title={Text("Join event")},text={
            Column{
                Text("Scan the organizer’s QR code with your phone camera or enter the event code here.",color=Muted)
                OutlinedTextField(value,{value=it.take(100)},singleLine=true,label={Text("Event code or link")})
            }
        },confirmButton={TextButton(enabled=eventCode(value)!=null,onClick={c.open(eventCode(value)!!);dialog=""}){Text("Open")}})
    }
    if(dialog=="account" && !account.active && !account.busy)
        AccountSheet(account,{},close={dialog=""})
}

@Composable
private fun ConstructedTile(click:()->Unit){
    Surface(onClick=click,modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(18.dp),color=Glass,
        border=BorderStroke(1.dp,Accent.copy(.48f))){
        Row(Modifier.background(Brush.horizontalGradient(listOf(Accent.copy(.24f),Color.Transparent))).padding(14.dp),
            verticalAlignment=Alignment.CenterVertically){
            Box(Modifier.width(90.dp).height(72.dp),contentAlignment=Alignment.Center){
                for(i in listOf(-1,1,0)){
                    Box(Modifier.offset((i*18).dp).rotate(i*9f).size(42.dp,64.dp)
                        .clip(RoundedCornerShape(5.dp)).background(Brush.radialGradient(listOf(Accent,Color(0xff131828))))
                        .border(1.dp,Color.White.copy(.65f),RoundedCornerShape(5.dp)),contentAlignment=Alignment.Center){
                        Icon(painterResource(R.drawable.rarity),null,tint=Color.White,modifier=Modifier.size(24.dp))
                    }
                }
            }
            Column(Modifier.weight(1f).padding(start=14.dp)){
                Text("Constructed",fontWeight=FontWeight.Bold,fontSize=18.sp)
                Text("Bring a deck for casual or professional play",fontSize=13.sp,color=Muted)
            }
            Icon(Icons.Default.KeyboardArrowRight,null,tint=AccentText)
        }
    }
}

@Composable
private fun RowScope.CreateTile(draft:Boolean,click:()->Unit){
    val tint=if(draft)Accent else ButtonGold
    Surface(onClick=click,modifier=Modifier.weight(1f),shape=RoundedCornerShape(18.dp),color=Glass,
        border=BorderStroke(1.dp,tint.copy(.48f))){
        Column(Modifier.background(Brush.verticalGradient(listOf(tint.copy(.21f),Color.Transparent))).padding(10.dp),
            horizontalAlignment=Alignment.CenterHorizontally){
            Box(Modifier.fillMaxWidth().height(107.dp),contentAlignment=Alignment.Center){
                if(draft){
                    for(i in listOf(-1,1,0)){
                        Box(Modifier.offset((i*24).dp,(kotlin.math.abs(i)*6).dp).rotate(i*18f)
                            .width(48.dp).height(78.dp).clip(RoundedCornerShape(4.dp))
                            .background(Brush.linearGradient(listOf(Color(0xff171b27),tint,Color(0xff13111f))))
                            .border(1.dp,Color.White.copy(.46f),RoundedCornerShape(4.dp)),contentAlignment=Alignment.Center){
                            Icon(painterResource(R.drawable.rarity),null,tint=Color.White,modifier=Modifier.size(28.dp))
                            for(alignment in listOf(Alignment.TopCenter,Alignment.BottomCenter)){
                                Row(Modifier.align(alignment).fillMaxWidth().background(Color.Black.copy(.35f)).padding(2.dp),
                                    horizontalArrangement=Arrangement.SpaceEvenly){
                                    repeat(12){Spacer(Modifier.size(1.dp,5.dp).background(Color.White.copy(.44f)))}
                                }
                            }
                        }
                    }
                }else{
                    Box(Modifier.width(90.dp).height(73.dp).rotate(-7f).clip(RoundedCornerShape(7.dp))
                        .background(Brush.linearGradient(listOf(Color(0xff41311e),Color(0xff19141b))))
                        .border(1.dp,tint,RoundedCornerShape(7.dp)),contentAlignment=Alignment.Center){
                        Spacer(Modifier.align(Alignment.TopCenter).fillMaxWidth().height(15.dp).background(tint))
                        Icon(painterResource(R.drawable.web_draft),null,Modifier.padding(top=10.dp).size(36.dp),tint=tint)
                    }
                }
            }
            Text(if(draft)"Booster Draft" else "Sealed",fontWeight=FontWeight.Bold,fontSize=17.sp)
            Text(if(draft)"Pick and pass" else "Prerelease & more",fontSize=12.sp,color=Muted)
        }
    }
}

@Composable
private fun EventCategory(title:String,events:List<LimitedEvent>,c:LimitedController,collapsed:Boolean=false){
    if(events.isEmpty())return
    var open by rememberSaveable(title){mutableStateOf(!collapsed)}
    Row(Modifier.fillMaxWidth().clickable{open=!open}.padding(vertical=10.dp),verticalAlignment=Alignment.CenterVertically){
        CategoryLabel("$title · ${events.size}")
        Icon(if(open)Icons.Default.KeyboardArrowDown else Icons.Default.KeyboardArrowRight,null)
    }
    if(open)events.forEach{e->
        Surface(onClick={c.open(e.id)},shape=RoundedCornerShape(15.dp),color=Glass,border=BorderStroke(1.dp,Foreground.copy(.13f))){
            Box(Modifier.fillMaxWidth()){
                e.art?.let{AsyncImage(photo(it,"art_crop"),null,Modifier.matchParentSize().alpha(.48f),contentScale=ContentScale.Crop)}
                Column(Modifier.fillMaxWidth().background(Brush.horizontalGradient(listOf(Color(0xe5101013),Color(0x75121216)))).padding(15.dp)){
                    Text(e.name,color=Color.White,fontWeight=FontWeight.Bold,fontSize=18.sp)
                    Text(e.kindName+" · "+eventDate(e.startAt),fontSize=13.sp,color=Color.LightGray)
                    Text(when{
                        e.status=="invited"->"Invited by "+e.organizer
                        e.awaitingReturn->if(e.managing)"Review opened boosters" else "Return cards to "+e.organizer
                        else->e.phaseName
                    },color=AccentOnDark,fontWeight=FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
internal fun EventToggle(name:String,value:Boolean,change:(Boolean)->Unit){
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
        Text(name,Modifier.weight(1f))
        CompactSwitch(value,change)
    }
}

@Composable
private fun LimitedPreferences(c:LimitedController,close:()->Unit){
    val ctx=LocalContext.current
    val prefs=ctx.alertPrefs()
    var confirm by remember(c){mutableStateOf(false)}
    if(confirm){
        EventConfirm("Clear event history?",
            "Remove completed and cancelled events from your history only? Other players and outstanding card returns are unaffected.",
            "Clear history",{confirm=false}){
            close()
            c.action("clear-history")
        }
        return
    }
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){ctx.scheduleSocialAlerts()}
    SheetDialog(onDismissRequest=close,title={Text("Event preferences")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            val notifications=if(c.loggedIn)listOf("events" to "Event notifications","limited:invite" to "Invitations",
                "limited:start" to "Event starting","limited:round" to "Round and matchup",
                "limited:result" to "Result requests") else emptyList()
            val timers=listOf("limited:warnings" to "Timer warnings","limited:vibrate" to "Vibrations","limited:sound" to "Timer sounds")
            for((key,title) in notifications+timers){
                var enabled by remember(key){mutableStateOf(prefs.getBoolean(key,true))}
                EventToggle(title,enabled){
                    enabled=it
                    prefs.edit().putBoolean(key,it).apply()
                    if(key=="events"){
                        if(it && android.os.Build.VERSION.SDK_INT>=33)permission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
                        ctx.scheduleSocialAlerts()
                    }
                }
            }
            ClearHistoryButton("Clear event history",!c.busy && c.events.any{it.finished && !it.awaitingReturn}){
                confirm=true
            }
        }
    })
}
