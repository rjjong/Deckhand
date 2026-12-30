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
import android.content.Intent
import android.provider.CalendarContract
import android.graphics.BitmapFactory
import android.util.Base64

@Composable
internal fun EventConfirm(title:String,details:String,positive:String,cancel:()->Unit,accept:()->Unit){
    SheetDialog(onDismissRequest=cancel,title={Text(title)},text={Text(details)},
        confirmButton={TextButton(onClick={cancel();accept()}){Text(positive)}})
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun EventHeader(e:LimitedEvent,inset:androidx.compose.ui.unit.Dp){
    Box(Modifier.deckBleed().fillMaxWidth().background(Brush.linearGradient(listOf(Accent.copy(.64f),Ink)))){
        e.art?.let{AsyncImage(photo(it,"art_crop"),null,Modifier.matchParentSize().blur(2.dp),
            contentScale=ContentScale.Crop,alignment=Alignment.TopCenter)}
        Box(Modifier.matchParentSize().background(Brush.verticalGradient(
            0f to Color.Transparent,.48f to Color.Black.copy(.56f),1f to Color(0xf2100f0f))))
        Column(Modifier.fillMaxWidth().padding(start=16.dp,end=16.dp,top=inset+if(e.active)16.dp else 42.dp,bottom=16.dp),
            verticalArrangement=Arrangement.spacedBy(6.dp)){
            val title=if(e.constructed)e.formatName+if(e.requiredBracket>0)" · Bracket ${e.requiredBracket}" else ""
                else e.setName.ifBlank{"Mixed sets"}
            Text(title,color=Color.White,fontWeight=FontWeight.Bold,fontSize=23.sp,lineHeight=28.sp)
            FlowRow(horizontalArrangement=Arrangement.spacedBy(14.dp),verticalArrangement=Arrangement.spacedBy(3.dp)){
                Text(eventDate(e.startAt),color=Color.White,fontSize=14.sp)
                if(e.location.isNotBlank())Row(verticalAlignment=Alignment.CenterVertically){
                    Icon(Icons.Default.LocationOn,null,Modifier.size(16.dp),tint=Color.White)
                    Text(e.location,Modifier.padding(start=3.dp),color=Color.White,fontSize=14.sp)
                }
            }
            Text("Hosted by "+e.organizer+if(e.constructed)" · ${e.capacity} players" else "",color=Color.LightGray,fontSize=13.sp)
        }
    }
}

@Composable
internal fun LimitedRoom(e:LimitedEvent,c:LimitedController,account:AccountModel,edit:()->Unit){
    var invite by remember{mutableStateOf(false)}
    var cancel by remember{mutableStateOf(false)}
    var finish by remember{mutableStateOf(false)}
    if(e.finished)GhostPacks(e,c)
    if(!e.managing && e.status!="in"){
        var ghost by remember{mutableStateOf(false)}
        if(e.phase!="lobby"){Text("This event is closed.");return}
        if(e.requiredBracket>0 && e.status in listOf("invited","visitor"))
            Text("By joining, you confirm you’ll bring a bracket ${e.requiredBracket} deck.",color=AccentText)
        when(e.status){
            "invited"->{
                if(e.ghosting){
                    EventToggle("Play as ghost",ghost){ghost=it}
                    Text(ghostRules,color=Muted)
                }
                EventAction("Accept invitation",!c.busy){c.action("accept","ghost" to ghost,"bracket" to e.requiredBracket)}
                OutlinedButton(onClick={c.action("decline")},modifier=Modifier.fillMaxWidth()){Text("Decline")}
            }
            "requested"->{
                Text("Waiting for the organizer to approve your seat.",color=AccentText)
                OutlinedButton(onClick={c.action("decline")}){Text("Withdraw request")}
            }
            "declined"->Text("You declined this invitation.")
            else->if(c.loggedIn)EventAction("Request a seat",!c.busy){c.action("join","bracket" to e.requiredBracket)}
            else{
                var username by rememberSaveable(e.id){mutableStateOf(c.guestName)}
                OutlinedTextField(username,{username=it.take(32)},Modifier.fillMaxWidth(),
                    singleLine=true,label={Text("Your name")})
                EventAction("Request a seat",!c.busy && username.isNotBlank()){
                    c.action("join","username" to username.trim(),"bracket" to e.requiredBracket)
                }
            }
        }
        return
    }
    if(!e.finished && !e.casual){
        val stages=when{
            e.constructed->listOf("Lobby","Rounds")
            e.draft->listOf("Lobby","Seats","Draft","Build","Play")
            else->listOf("Lobby","Open","Build","Play")
        }
        val index=when(e.phase){"lobby"->0;"seating"->1;"build"->stages.lastIndex-1;"round"->stages.lastIndex;else->if(e.draft)2 else 1}
        Row(Modifier.fillMaxWidth().padding(vertical=5.dp)){
            stages.forEachIndexed{i,name->
                Column(Modifier.weight(1f),horizontalAlignment=Alignment.CenterHorizontally){
                    Text(name,color=if(index==i)Foreground else Muted,fontWeight=FontWeight.Bold,fontSize=12.sp)
                    HorizontalDivider(Modifier.padding(top=6.dp),color=if(i<=index)Accent else Foreground.copy(.15f),thickness=2.dp)
                }
            }
        }
    }
    if(e.casual && e.phase!="lobby"){
        Frame(e.phaseName){
            if(!e.finished)Text("Choose your matchups at the table and play at your own pace.",color=Muted)
            e.roster.forEach{EventMember(it,e,c)}
        }
        if(e.managing && !e.finished)EventAction("Finish event",!c.busy){finish=true}
    }else when(e.phase){
        "lobby"->{
            EventCalendarPrompt(e)
            if(e.casual)Text("Bring your deck and choose who to play when you arrive.",color=Muted)
            else if(e.constructed){
                val rounds=if(e.rounds==0)"Automatic rounds" else if(e.rounds==1)"1 round" else "${e.rounds} rounds"
                Text("$rounds · ${e.roundMinutes} min · "+if(e.pods)"Multiplayer pods" else "Best of ${e.bestOf}",color=Muted)
                if(e.pendingBracket.any{it.id==e.me})
                    EventAction("Confirm my bracket ${e.requiredBracket} deck",!c.busy){c.action("bracket","bracket" to e.requiredBracket)}
            }
            if(e.ghosting && e.own?.status=="in"){
                EventToggle("Play as ghost",e.own?.ghost==true){c.action("ghost","seat" to e.me,"ghost" to it)}
                Text(ghostRules,color=Muted,fontSize=13.sp,lineHeight=18.sp)
            }
            Frame("Participants · ${e.roster.size} / ${e.capacity}"){
                e.players.forEach{p->EventMember(p,e,c)}
            }
            if(e.managing){
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(onClick={invite=true},modifier=Modifier.weight(1f)){Text("Invite players")}
                    OutlinedButton(onClick=edit,modifier=Modifier.weight(1f)){Text("Settings")}
                }
                if(e.pendingBracket.isNotEmpty())Text("Waiting for players to confirm their deck bracket.",color=Muted)
                EventAction("Start event",!c.busy && (e.casual || e.roster.size>=2 && e.pendingBracket.isEmpty())){c.action("start")}
            }else OutlinedButton(onClick={c.action("decline")}){Text("Leave event")}
        }
        "seating"->{
            Seating(e)
            if(e.managing){
                EventAction("Open first booster",!c.busy){c.action("next")}
            }
        }
        "opening"->{
            Text(e.phaseName,fontSize=23.sp,fontWeight=FontWeight.Bold)
            if(e.draft)Text("Keep your booster at your seat until the organizer starts the first pick.",color=Muted)
            GhostPacks(e,c)
            if(!e.readyToOpen)Text("Waiting for ghost players to record all cards.",color=AccentText)
            else if(!e.managing)Text("Waiting for the organizer to start.",color=AccentText)
            if(e.managing)EventAction(if(e.draft)"Start drafting" else "Start deck construction",!c.busy && e.readyToOpen){
                c.action("next")
            }
            if(e.draft)EventSection("Seat order"){SeatList(e)}
        }
        "pick","review","build"->{
            Frame{
                Column(Modifier.fillMaxWidth().padding(vertical=8.dp),horizontalAlignment=Alignment.CenterHorizontally,
                    verticalArrangement=Arrangement.spacedBy(8.dp)){
                    Text(e.phaseName,fontSize=21.sp,fontWeight=FontWeight.Bold)
                    if(e.ends>0 || e.remaining>0)EventClock(e)
                    if(e.phase=="pick"){
                        val left=e.pack%2==1
                        Text(if(left)"←  Pass left" else "Pass right  →",color=AccentText,fontWeight=FontWeight.Bold,fontSize=22.sp)
                        val i=e.seats.indexOf(e.me)
                        if(i>=0){
                            val step=if(left)1 else -1
                            Text("Receive from "+e.player(e.seats[(i-step).mod(e.seats.size)]))
                            Text("Pass to "+e.player(e.seats[(i+step).mod(e.seats.size)]))
                        }
                        if(e.pickTimer){
                            val connected=e.roster.count{!it.guest}
                            if(connected>0)Text("${e.ready.size} / $connected ready",color=Muted)
                            if(e.managing && connected<e.roster.size && e.autoReady)
                                Text("Check with guests before advancing early.",color=Muted,fontSize=13.sp)
                            if(i>=0)EventAction(if(e.me in e.ready)"Ready ✓ · Undo" else "Ready",!c.busy && e.ends>0){
                                c.action("ready","pack" to e.pack,"pick" to e.pick,"ready" to (e.me !in e.ready))
                            }
                        }
                    }
                    if(e.phase=="build"){
                        Text("40 cards minimum · Start with 17 lands",color=Muted)
                        if(e.own?.ghost==true)Text("Return every card you opened to the organizer after play.",color=AccentText)
                    }
                }
            }
            if(e.managing){
                EventControls(e,c)
                EventAction(when(e.phase){
                    "build"->"Start round 1"
                    "review"->"Open next booster"
                    else->if(e.pickTimer)"Next pick" else if(e.pack<e.packs)"Open next booster" else "Start deck construction"
                },!c.busy){c.action(if(e.phase=="build")"round" else "next")}
            }
            if(e.draft)EventSection("Seat order"){SeatList(e)}
        }
        "round","done"->EventMatches(e,c)
        "cancelled"->Text("Event cancelled",color=IssueRed)
    }
    if(e.active && e.phase!="opening" && e.phase!="pick" && e.players.any{it.hasPacks})
        EventSection("Opened boosters"){GhostPacks(e,c)}
    if(e.managing && !e.finished){
        EventSection("Organizer"){
            if(!e.casual && e.phase!="lobby")e.roster.forEach{EventMember(it,e,c)}
            OutlinedButton(onClick={cancel=true},modifier=Modifier.fillMaxWidth(),border=BorderStroke(1.dp,IssueRed)){
                Text("Cancel event",color=IssueRed)
            }
        }
    }
    if(finish)EventConfirm("Finish event?","Move this meetup to event history.","Finish",{finish=false}){c.action("finish")}
    if(cancel)EventConfirm("Cancel event?","Participants will see the cancellation."+
        if(e.ghosting)" Ghost players still need to return any opened cards." else "","Cancel event",{cancel=false}){c.action("cancel")}
    if(invite)InviteEvent(e,c,account){invite=false}
}

@Composable
private fun EventCalendarPrompt(e:LimitedEvent){
    if(e.status!="in" || e.me.isBlank() || e.startAt<=0 || (!e.casual && e.calendarEnd<=e.startAt))return
    val context=LocalContext.current
    val prefs=context.getSharedPreferences("event-calendar",0)
    var visible by remember(e.me,e.startAt){mutableStateOf(prefs.getLong(e.me,0)!=e.startAt)}
    fun dismiss(){
        prefs.edit().putLong(e.me,e.startAt).apply()
        visible=false
    }
    if(!visible)return
    Frame("Add this event to your calendar?"){
        Text(eventDate(e.startAt),color=Muted)
        Row(verticalAlignment=Alignment.CenterVertically){
            Button(onClick={
                try{
                    context.startActivity(eventCalendarIntent(e))
                    dismiss()
                }catch(_:android.content.ActivityNotFoundException){
                    android.widget.Toast.makeText(context,"No calendar app found.",android.widget.Toast.LENGTH_LONG).show()
                }
            }){Text("Add to calendar")}
            TextButton(onClick=::dismiss){Text("Not now")}
        }
    }
}

internal fun eventCalendarIntent(e:LimitedEvent)=Intent(Intent.ACTION_INSERT,CalendarContract.Events.CONTENT_URI).apply{
    val kind=e.kindName+when{
        !e.constructed->" · ${e.setName}"
        e.requiredBracket>0->" · Bracket ${e.requiredBracket}"
        else->""
    }
    putExtra(CalendarContract.Events.TITLE,e.name)
    putExtra(CalendarContract.Events.EVENT_LOCATION,e.location)
    putExtra(CalendarContract.Events.DESCRIPTION,"$kind\nhttps://mtgdeckhand.com/g/draft-${e.id}")
    putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME,e.startAt)
    if(!e.casual)putExtra(CalendarContract.EXTRA_EVENT_END_TIME,e.calendarEnd)
}

@Composable
private fun EventMember(p:LimitedSeat,e:LimitedEvent,c:LimitedController){
    var expanded by remember(p.id){mutableStateOf(false)}
    var confirm by remember(p.id){mutableStateOf("")}
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
        Box(Modifier.size(35.dp).background(Accent.copy(.16f),CircleShape),contentAlignment=Alignment.Center){
            Text(p.name.take(1).uppercase(),fontWeight=FontWeight.Bold,color=Accent)
        }
        Column(Modifier.weight(1f).padding(horizontal=10.dp,vertical=5.dp)){
            Text(p.name,fontWeight=FontWeight.SemiBold)
            Text(when{
                p in e.pendingBracket->"Confirm bracket"
                p.id==e.host->"Organizer"
                p.accountless && p.status=="requested"->"Guest · Requested a seat"
                p.guest || p.accountless->"Guest"
                p.status=="in"->"Playing"
                p.status=="requested"->"Requested a seat"
                else->p.status.replaceFirstChar{it.uppercase()}
            }+if(p.ghost)"  ·  👻 Ghost" else "",color=if(p.ghost)AccentText else Muted,fontSize=12.sp)
        }
        if(e.managing && !e.finished && p.id!=e.host){
            if(p.status=="requested")TextButton(onClick={c.action("approve","seat" to p.id)}){Text("Accept")}
            Box{
                IconButton(onClick={expanded=true}){Icon(Icons.Default.MoreVert,"Options for "+p.name)}
                DropdownMenu(expanded,{expanded=false}){
                    if(e.phase=="lobby"){
                        if(e.ghosting && p.guest && p.status=="in")
                            DropdownMenuItem({Text(if(p.ghost)"Stop ghosting" else "Play as ghost")},{
                                expanded=false;c.action("ghost","seat" to p.id,"ghost" to !p.ghost)
                            })
                        DropdownMenuItem({Text("Remove",color=IssueRed)},{expanded=false;confirm="remove"})
                    }
                    if(!p.guest && !p.accountless && p.status=="in")DropdownMenuItem({Text("Make organizer")},{expanded=false;confirm="transfer"})
                    if(e.phase=="round")DropdownMenuItem({Text("Drop from next round")},{expanded=false;confirm="drop"})
                }
            }
        }
    }
    if(confirm.isNotEmpty()){
        val op=confirm
        val title=when(op){"remove"->"Remove player";"transfer"->"Transfer organizer controls";else->"Drop player"}
        EventConfirm(title+"?",if(op=="transfer")"${p.name} will control the event." else p.name,title,
            {confirm=""}){c.action(op,"seat" to p.id)}
    }
}

@Composable
private fun InviteEvent(e:LimitedEvent,c:LimitedController,account:AccountModel,close:()->Unit){
    var friends by remember{mutableStateOf<List<GroupMember>?>(null)}
    var name by remember{mutableStateOf("")}
    var ghost by remember{mutableStateOf(false)}
    var qr by remember{mutableStateOf<ImageBitmap?>(null)}
    val context=LocalContext.current
    LaunchedEffect(e.id){
        launch{friends=runCatching{account.group("list").friends.orEmpty().filterNot{it.remote}}.getOrDefault(emptyList())}
        launch{
            qr=runCatching{
                val data=c.request(mapOf("op" to "qr","id" to e.id)).qr!!
                val bytes=Base64.decode(data.substringAfter(','),Base64.DEFAULT)
                BitmapFactory.decodeByteArray(bytes,0,bytes.size).asImageBitmap()
            }.getOrNull()
        }
    }
    SheetDialog(onDismissRequest=close,title={Text("Invite players")},text={
        Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(6.dp)){
            qr?.let{Image(it,"Event QR code",Modifier.align(Alignment.CenterHorizontally).size(174.dp))}
            Text(e.id,Modifier.align(Alignment.CenterHorizontally),fontSize=22.sp,letterSpacing=3.sp,color=AccentText)
            OutlinedButton(onClick={context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply{
                type="text/plain";putExtra(Intent.EXTRA_TEXT,"${e.name}\nhttps://mtgdeckhand.com/g/draft-${e.id}")
            },"Invite players"))},modifier=Modifier.fillMaxWidth()){Text("Share link")}
            if(c.problem.isNotBlank())Text(c.problem,color=IssueRed)
            if(e.guests){
                if(e.requiredBracket>0)Text("Only add guests with a bracket ${e.requiredBracket} deck.",color=Muted)
                OutlinedTextField(name,{name=it.take(32)},label={Text("Guest name")},singleLine=true)
                if(e.ghosting && name.isNotBlank())EventToggle("Play as ghost",ghost){ghost=it}
                TextButton(enabled=!c.busy && name.isNotBlank(),onClick={
                    c.action("guest","name" to name,"ghost" to ghost){name="";ghost=false}
                }){Text("Add guest")}
            }
            CategoryLabel("Playgroup")
            if(friends==null)Text("Loading friends…",color=Muted)
            if(friends?.isEmpty()==true)Text("Share the link to invite other Deckhand players.",color=Muted)
            friends?.forEach{friend->
                val invited=e.players.any{it.handle==friend.handle}
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text(friend.displayName,Modifier.weight(1f))
                    TextButton(onClick={c.action("invite","handle" to friend.handle)},enabled=!invited && !c.busy){
                        Text(if(invited)"Invited" else "Invite")
                    }
                }
            }
        }
    })
}

@Composable
private fun Seating(e:LimitedEvent){
    Frame("Seating order"){
        val seat=e.seats.indexOf(e.me)
        if(seat>=0)Text("Your seat · "+(seat+1),fontWeight=FontWeight.Bold,color=AccentText,fontSize=21.sp)
        if(e.seats.size<=12){
            BoxWithConstraints(Modifier.fillMaxWidth().aspectRatio(1.3f),contentAlignment=Alignment.Center){
                Box(Modifier.fillMaxWidth(.7f).fillMaxHeight(.62f).clip(CircleShape).background(Accent.copy(.12f))
                    .border(1.dp,Accent.copy(.5f),CircleShape),contentAlignment=Alignment.Center){
                    Text("TABLE",color=Muted,fontFamily=Cinzel)
                }
                e.seats.forEachIndexed{i,id->
                    val angle=i*2*Math.PI/e.seats.size
                    Box(Modifier.offset(maxWidth*.4f*kotlin.math.sin(angle).toFloat(),maxHeight*(-.4f)*kotlin.math.cos(angle).toFloat())
                        .size(38.dp).background(if(id==e.me)ButtonGold else MaterialTheme.colorScheme.surfaceContainerHighest,CircleShape),
                        contentAlignment=Alignment.Center){
                        Text((i+1).toString(),fontWeight=FontWeight.Bold,color=if(id==e.me)Color.Black else Foreground)
                    }
                }
            }
        }
        SeatList(e)
    }
}

@Composable
private fun SeatList(e:LimitedEvent){
    e.seats.forEachIndexed{i,id->
        Text("${i+1}     "+e.player(id),color=if(id==e.me)AccentText else Foreground)
    }
}
