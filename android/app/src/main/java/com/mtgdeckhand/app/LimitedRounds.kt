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
import android.app.Application
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel

class LimitedLifeStore(app:Application):GameStore(app,"limited-life.json")

internal fun eventGame(e:LimitedEvent,match:LimitedTable,key:String):Match{
    val names=(match.members.filter{it!=e.me}+e.me).map(e::player)
    val (format,life)=when{
        !e.constructed->"Limited" to 20
        e.format=="paupercommander"->"Pauper Commander" to 30
        e.pods->"Commander" to 40
        else->e.formatName to 20
    }
    val layout=seatLayouts.first{it.angles.size==names.size}.id
    return Match(names,life,format=format,layout=layout,eventTable=key)
}

@Composable
internal fun EventLife(e:LimitedEvent,account:AccountModel,cache:OfflineCards,close:()->Unit){
    val match=e.table ?:return
    val store:LimitedLifeStore=viewModel()
    val key=account.accountId+":"+match.id
    LaunchedEffect(key,store.loading){
        if(!store.loading){
            if(store.games.current?.eventTable!=key){
                store.start(eventGame(e,match,key))
            }else store.tableOpen=true
        }
    }
    BackHandler{close()}
    if(store.games.current?.eventTable==key && store.tableOpen)
        Life(account,cache,close,store,e,close)
    else if(store.error.isNotBlank())Text(store.error,Modifier.safeDrawingPadding())
}

@Composable
internal fun eventRemaining(e:LimitedEvent,extra:Long=0,c:LimitedController?=LocalLimited.current):Long{
    val offset=c?.offset?:0L
    fun clock()=e.timeLeft(c?.now()?:System.currentTimeMillis(),extra)
    var left by remember(e.ends,e.remaining,extra,offset){mutableLongStateOf(clock())}
    LaunchedEffect(e.ends,e.remaining,extra,offset){
        while(e.ends>0 && left>0){
            delay((left%1000L).takeIf{it>0}?:1000)
            left=clock()
        }
        if(e.ends>0 && (e.phase=="pick" || e.phase=="review"))c?.reload()
    }
    return left
}

@Composable
internal fun EventWarnings(c:LimitedController){
    val context=LocalContext.current
    val lifecycle=LocalLifecycleOwner.current.lifecycle
    val e=c.current?:return
    val extra=e.table?.extra?:0
    if(e.ends==0L)return
    LaunchedEffect(c,e.ends,extra,lifecycle){
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED){
            val prefs=context.alertPrefs()
            var previous=e.timeLeft(c.now(),extra)
            while(previous>0){
                delay(minOf(1000L,previous))
                val left=e.timeLeft(c.now(),extra)
                val warning=e.phase in listOf("round","build") && previous>60000 && left<=60000
                if((left==0L||warning) && prefs.getBoolean("limited:warnings",true)){
                    val length=when{warning->120;e.phase=="pick"->70;else->400}
                    if(prefs.getBoolean("limited:vibrate",true))runCatching{
                        context.getSystemService(Vibrator::class.java).vibrate(VibrationEffect.createOneShot(length.toLong(),VibrationEffect.DEFAULT_AMPLITUDE))
                    }
                    if(prefs.getBoolean("limited:sound",true)){
                        val tone=runCatching{ToneGenerator(AudioManager.STREAM_MUSIC,65)}.getOrNull()
                        try{tone?.startTone(ToneGenerator.TONE_PROP_BEEP,length);delay(length.toLong())}
                        finally{tone?.release()}
                    }
                }
                previous=left
            }
        }
    }
}

@Composable
internal fun EventClock(e:LimitedEvent,extra:Long=0){
    val left=eventRemaining(e,extra)
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.Center,verticalAlignment=Alignment.CenterVertically){
        Text(if(left==0L)"Time called" else eventTime(left),
            fontSize=if(left==0L)32.sp else 46.sp,lineHeight=54.sp,textAlign=TextAlign.Center,
            fontWeight=FontWeight.Bold,color=if(left<=60000 && e.phase!="pick")AccentText else Foreground)
        if(e.remaining>0 && e.phase=="pick")
            Icon(painterResource(R.drawable.event_pause),"Paused",Modifier.padding(start=6.dp).size(32.dp),tint=Gold)
    }
    if(e.remaining>0 && e.phase!="pick")Text("Paused",color=AccentText)
}

@Composable
internal fun EventControls(e:LimitedEvent,c:LimitedController){
    if(e.remaining>0 || e.ends>0)Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
        val paused=e.remaining>0
        OutlinedButton(modifier=Modifier.weight(1f),enabled=!c.busy && (paused||c.now()<e.ends),onClick={
            c.action(if(paused)"resume" else "pause")
        }){Text(if(paused)"Resume" else "Pause")}
        OutlinedButton(modifier=Modifier.weight(1f),enabled=!c.busy,onClick={c.action("extend","minutes" to 1)}){
            Text("+1 min")
        }
    }
}

private fun LimitedResult.label(e:LimitedEvent)=when(winner){
    null->"$a–$b"+if(d>0)" · $d drawn" else ""
    "draw"->"Draw"
    else->"Winner · "+e.player(winner)
}

private fun LimitedTable.summary(e:LimitedEvent)=if(pod!=null)
    members.joinToString(" · "){e.player(it)}+result?.let{"\n"+it.label(e)}.orEmpty()
    else e.player(a)+"  "+(result?.label(e)?:"vs")+"  "+e.player(b)

@Composable
internal fun EventMatches(e:LimitedEvent,c:LimitedController){
    var editing by remember{mutableStateOf("")}
    var swapping by remember{mutableStateOf("")}
    var finishing by remember{mutableStateOf(false)}
    val mine=e.table
    val ready=e.round.all{it.result!=null}
    val final=e.matches.size==e.totalRounds || e.roster.size<2
    if(!e.finished){
        Frame(e.phaseName){
            Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally){
                EventClock(e,mine?.extra?:0L)
                if(mine!=null){
                    if(mine.b==null)Text("You have a bye this round.",color=AccentText)
                    else{
                        Text("TABLE "+(e.round.indexOf(mine)+1),fontWeight=FontWeight.Bold,color=AccentText,letterSpacing=2.sp)
                        if(mine.pod!=null){
                            Text(mine.members.joinToString(" · "){e.player(it)},Modifier.padding(vertical=12.dp),
                                textAlign=TextAlign.Center,fontWeight=FontWeight.Bold)
                        }else Row(verticalAlignment=Alignment.CenterVertically,modifier=Modifier.padding(vertical=12.dp)){
                            for(id in listOf(mine.a,mine.b)){
                                if(id==mine.b)Text("vs",color=Muted)
                                Column(Modifier.weight(1f),horizontalAlignment=Alignment.CenterHorizontally){
                                    Box(Modifier.size(54.dp).clip(CircleShape).background(Accent.copy(.16f)),contentAlignment=Alignment.Center){
                                        Text(e.player(id).take(1).uppercase(),fontWeight=FontWeight.Bold,color=Accent,fontSize=24.sp)
                                    }
                                    Text(e.player(id),textAlign=TextAlign.Center,fontWeight=FontWeight.Bold)
                                }
                            }
                        }
                        if(mine.result==null){
                            EventAction("Life Tracker"){c.fullTable=mine.id}
                            OutlinedButton(modifier=Modifier.fillMaxWidth(),onClick={editing=mine.id}){Text(if(mine.proposed!=null)"Correct result" else "Enter result")}
                        }else Text((if(mine.pod==null)"Final score · " else "")+mine.result.label(e),color=AccentText)
                        Proposed(e,c,mine)
                    }
                }else if(e.own?.dropped==true)Text("You dropped from the remaining rounds.",color=Muted)
            }
        }
        if(e.managing){
            EventControls(e,c)
            EventAction(if(final)"Finish event" else "Start round ${e.matches.size+1}",!c.busy && ready){
                if(final)finishing=true else c.action("round")
            }
            if(!final && ready)TextButton(onClick={finishing=true}){Text("Finish early")}
        }
        EventSection("Tables · ${e.round.count{it.result!=null}} / ${e.round.size}",e.managing||mine==null){
            e.round.forEachIndexed{i,m->
                Text("Table ${i+1}     "+(m.pod?.joinToString(" · "){e.player(it)}?:(e.player(m.a)+"  –  "+e.player(m.b))),fontWeight=FontWeight.Bold)
                Text(m.result?.label(e)?:m.proposed?.let{"Pending · "+it.label(e)}?:"Playing",color=Muted)
                if(e.managing){
                    if(m!==mine)Proposed(e,c,m)
                    if(m.b!=null)Row{
                        TextButton(onClick={editing=m.id}){Text(if(m.result==null)"Set score" else "Override")}
                        if(m.result==null)TextButton(onClick={c.action("extend","match" to m.id,"minutes" to 5)}){
                            Text("+5 min · "+eventTime(eventRemaining(e,m.extra)))
                        }
                    }
                    if(!e.constructed && (m.b==null || m.result==null && m.proposed==null) && e.round.size>1)Row{
                        for(id in listOfNotNull(m.a,m.b)){
                            TextButton(onClick={when(swapping){
                                ""->swapping=id
                                id->swapping=""
                                else->{c.action("swap","first" to swapping,"second" to id);swapping=""}
                            }},modifier=Modifier.weight(1f)){
                                Text(if(swapping==id)"Cancel" else "Swap "+e.player(id),maxLines=1,overflow=TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
                HorizontalDivider(color=Foreground.copy(.12f))
            }
        }
    }else if(e.standings.isNotEmpty()){
        Frame("Podium"){
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.Bottom){
                for(rank in listOf(2,1,3)){
                    val row=e.standings.getOrNull(rank-1)?:continue
                    Column(Modifier.weight(1f),horizontalAlignment=Alignment.CenterHorizontally){
                        Text(e.player(row.id),textAlign=TextAlign.Center,fontWeight=FontWeight.SemiBold)
                        Text("${row.pts} pts",color=Muted,fontSize=12.sp)
                        Box(Modifier.fillMaxWidth().padding(3.dp).height((100-19*rank).dp)
                            .background((if(rank==1)ButtonGold else Accent).copy(.2f),RoundedCornerShape(8.dp)),contentAlignment=Alignment.Center){
                            Text(rank.toString(),fontFamily=Cinzel,fontSize=26.sp,fontWeight=FontWeight.Bold,color=if(rank==1)AccentText else Foreground)
                        }
                    }
                }
            }
        }
    }
    EventSection("Standings",e.finished){
        var expanded by remember{mutableStateOf("")}
        e.standings.forEachIndexed{i,r->
            Row(Modifier.fillMaxWidth().clickable{expanded=if(expanded==r.id)"" else r.id}.padding(vertical=9.dp)){
                Text("${i+1}   "+e.player(r.id),Modifier.weight(1f),color=if(r.id==e.me)AccentText else Foreground)
                Text("${r.w}–${r.l}–${r.d}     ${r.pts} pts")
            }
            if(expanded==r.id){
                e.matches.forEachIndexed{round,tables->
                    tables.find{it.has(r.id)}?.let{m->
                        Text("R${round+1} · "+m.summary(e),color=Muted,fontSize=13.sp)
                    }
                }
            }
        }
    }
    val history=if(e.finished)e.matches else e.matches.dropLast(1)
    if(history.isNotEmpty())EventSection("Match history"){
        history.forEachIndexed{i,matches->
            CategoryLabel("Round "+(i+1))
            for(m in matches){
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text(m.summary(e),Modifier.weight(1f))
                    if(!e.finished && e.managing && m.b!=null)TextButton(onClick={editing=m.id}){Text("Override")}
                }
            }
        }
    }
    if(finishing)EventConfirm("Finish event?","Lock all results and publish the final standings."+
        if(e.ghosting)" Collect any cards from ghost players." else "","Finish",{finishing=false}){c.action("finish")}
    if(!e.finished)e.matches.flatten().find{it.id==editing}?.let{ScoreEntry(e,c,it){editing=""}}
}

@Composable
private fun Proposed(e:LimitedEvent,c:LimitedController,m:LimitedTable){
    val proposal=m.proposed?:return
    Text(e.player(proposal.by)+" submitted "+proposal.label(e),color=AccentText)
    if(proposal.by!=e.me || e.managing)OutlinedButton(onClick={
        c.action("confirm","match" to m.id,"token" to proposal.token.orEmpty())
    }){Text("Confirm result")}
}

@Composable
private fun ScoreEntry(e:LimitedEvent,c:LimitedController,m:LimitedTable,close:()->Unit){
    val initial=m.result?:m.proposed
    var winner by remember(m.id){mutableStateOf(initial?.winner)}
    var a by remember{mutableIntStateOf(initial?.a?:0)}
    var b by remember{mutableIntStateOf(initial?.b?:0)}
    var d by remember{mutableIntStateOf(initial?.d?:0)}
    val wins=(e.bestOf+1)/2
    SheetDialog(onDismissRequest=close,title={Text(if(m.result==null)"Enter result" else "Override result")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            if(m.pod!=null){
                Text("Winner",color=Muted)
                for(id in m.pod+"draw"){
                    Row(Modifier.fillMaxWidth().clickable{winner=id}.heightIn(min=48.dp),
                        verticalAlignment=Alignment.CenterVertically){
                        RadioButton(selected=winner==id,onClick={winner=id})
                        Text(if(id=="draw")"Draw" else e.player(id))
                    }
                }
            }else{
                EventCounter(e.player(m.a),a,0..wins){a=it}
                EventCounter(e.player(m.b),b,0..wins){b=it}
                EventCounter("Draws",d,0..9){d=it}
            }
            if(c.problem.isNotBlank())Text(c.problem,color=IssueRed)
        }
    },confirmButton={TextButton(enabled=!c.busy && (if(m.pod!=null)winner!=null else minOf(a,b)<wins),onClick={
        if(m.pod!=null)c.action("score","match" to m.id,"winner" to requireNotNull(winner),completed=close)
        else c.action("score","match" to m.id,"a" to a,"b" to b,"d" to d,completed=close)
    }){Text(if(e.managing)"Record result" else "Submit result")}})
}
