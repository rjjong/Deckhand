package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Settings
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import java.text.DateFormat

@Composable
fun Life(account:AccountModel,cache:OfflineCards,menu:()->Unit,store:GameStore=viewModel(),event:LimitedEvent?=null,returnToRound:(()->Unit)?=null){
    var panel by rememberSaveable {mutableStateOf("")}
    var selected by rememberSaveable {mutableIntStateOf(0)}
    val games=store.games
    val game=games.current?.takeIf{store.tableOpen}
    if(game!=null){
        val activity=androidx.activity.compose.LocalActivity.current
        val view=androidx.compose.ui.platform.LocalView.current
        DisposableEffect(activity,view){
            val previousOrientation=activity?.requestedOrientation
            val previousAwake=view.keepScreenOn
            view.keepScreenOn=true
            activity?.requestedOrientation=android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LOCKED
            onDispose{
                view.keepScreenOn=previousAwake
                if(activity!=null && previousOrientation!=null)activity.requestedOrientation=previousOrientation
            }
        }
    }
    val scores=remember(game){game?.scores().orEmpty()}
    val close={panel=""}
    val prefs=androidx.compose.ui.platform.LocalContext.current.getSharedPreferences("navigation",0)
    var poison by remember{mutableStateOf(prefs.getBoolean("trackPoison",true))}
    var damage by remember{mutableStateOf(prefs.getBoolean("trackDamage",true))}
    var auto by remember{mutableStateOf(prefs.getBoolean("autoKill",true))}
    fun leaveTable(){store.tableOpen=false;returnToRound?.invoke()}
    BackHandler(game!=null && panel.isEmpty()){leaveTable()}
    BackHandler(panel.isNotEmpty(),onBack=close)
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal=if(game==null)8.dp else 2.dp)){
        if(store.error.isNotEmpty())Text(store.error,color=AccentText)
        if(store.loading)return@Column
        if(panel=="Judge"){
            Judge(account,cache,close)
            return@Column
        }
        if(panel=="Timeline" && game!=null){
            Timeline(game,store,close)
            return@Column
        }
        if(game==null){
            if(event==null)Setup(games,store,account,menu)
        }else{
            androidx.lifecycle.compose.LifecycleStartEffect(game.started){
                store.update(game.started){it.resume(System.currentTimeMillis())}
                onStopOrDispose{store.update(game.started){it.pause(System.currentTimeMillis())}}
            }
            var roll by remember(game.started){mutableStateOf(
                if(store.opening==game.started)TableRoll(0,game.active,true) else null)}
            var highlight by remember(game.started){mutableStateOf<Int?>(null)}
            Box(Modifier.fillMaxSize()){
                LifeTable(game,scores,store,poison,damage,auto,
                    {index,action->selected=index;panel=action},{if(event==null){selected=it;panel="Name"}},{if(event!=null && it=="End")leaveTable() else panel=it},highlight,roll?.seatRoll==true,
                    blocked=roll!=null || panel.isNotEmpty(),roundEvent=event)
                roll?.let{attempt->
                    key(attempt){
                        TableRollOverlay(game,attempt,{highlight=it},{
                            if(attempt.first){
                                store.opening=null
                                store.update(game.started){if(it.turnSince>0)it.copy(turnSince=System.currentTimeMillis()) else it}
                            }
                        },{roll=drawRoll(attempt.sides,game.names.size)},{highlight=null;roll=null})
                    }
                }
            }
            when(panel){
                "Settings"->AlertDialog(onDismissRequest=close,title={Text("Game settings")},text={
                    Column(Modifier.verticalScroll(rememberScrollState())){
                        if(event!=null)Text("Hold the round timer to turn it toward the other player.",color=Muted)
                        else Row(verticalAlignment=Alignment.CenterVertically){
                            Text("Turn timer",Modifier.weight(1f))
                            CompactSwitch(game.turnSince>0,{enabled->store.update(game.started){
                                it.copy(turnSince=if(enabled)System.currentTimeMillis() else 0,elapsed=0)
                            }})
                        }
                        @Composable fun toggle(key:String,title:String,value:Boolean,change:(Boolean)->Unit){
                            Row(verticalAlignment=Alignment.CenterVertically){
                                Text(title,Modifier.weight(1f))
                                CompactSwitch(value,{change(it);prefs.edit().putBoolean(key,it).apply()})
                            }
                        }
                        toggle("autoKill","Auto-kill",auto){auto=it}
                        if(game.commanderDamageLimit>0)toggle("trackDamage","Commander damage",damage){damage=it}
                        toggle("trackPoison","Track poison",poison){poison=it}
                        if(game.turnSince>0){
                            Text("Hold the timer to pass the turn.",color=Muted,fontSize=13.sp)
                        }
                    }
                },confirmButton={TextButton(onClick=close){Text("Done")}})
                "Dice"->Dice(close){close();roll=drawRoll(it,game.names.size)}
                "Name"->if(selected in scores.indices)PlayerName(game,selected,store,close)
                "Dungeon"->if(selected in scores.indices)DungeonSheet(game,selected,scores,store,close)
                "End","Restart"->AlertDialog(onDismissRequest=close,title={Text("$panel game?")},
                    text={Text("This game will be saved on this device.")},
                    confirmButton={Button(colors=goldButtonColors(),onClick={
                        if(panel=="End")store.save(store.games.finish())
                        else store.start(Match(game.names,game.start,format=game.format,layout=game.layout,turnSince=if(game.turnSince>0)System.currentTimeMillis() else 0,eventTable=game.eventTable))
                        close()
                    }){Text(panel)}},dismissButton={TextButton(onClick=close){Text("Resume")}})
            }
        }
    }
}

@Composable
private fun ColumnScope.Setup(games:Games,store:GameStore,account:AccountModel,menu:()->Unit){
    var layout by rememberSaveable { mutableStateOf("4q") }
    val players=layout.first().digitToInt()
    var start by rememberSaveable { mutableIntStateOf(40) }
    var mode by rememberSaveable { mutableStateOf("Commander") }
    val prefs=androidx.compose.ui.platform.LocalContext.current.getSharedPreferences("navigation",0)
    var timer by rememberSaveable { mutableStateOf(prefs.getBoolean("timer",false)) }
    var section by rememberSaveable{mutableStateOf("")}
    BackHandler(section.isNotEmpty()){section=""}
    val duel=mode=="Duel Commander" || mode=="60 cards"
    var clear by remember { mutableStateOf(false) }
    var settings by remember{mutableStateOf(false)}
    if(settings)AlertDialog(onDismissRequest={settings=false},title={Text("Life Tracker")},text={
        Row(verticalAlignment=Alignment.CenterVertically){
            Text("Turn timer for new games",Modifier.weight(1f))
            CompactSwitch(timer,{timer=it;prefs.edit().putBoolean("timer",it).apply()})
        }
    },confirmButton={TextButton(onClick={settings=false}){Text("Done")}})
    if(section.isEmpty()){
        PageBar("Life tracker",menu){
            HeaderIconButton(onClick={settings=true}){Icon(Icons.Default.Settings,"Settings")}
        }
        Column(Modifier.verticalScroll(rememberScrollState())){
            Intro("Ready when you are","Gather your table.","Choose your seats, track every turn, and keep your focus on the game.")
            games.current?.let{match->
                HubRow(R.drawable.web_heart,"Resume game","${match.names.size} players · ${match.format.orEmpty()}"+if(match.elapsed>0 || match.turnSince>0)" · Turn ${match.turn}" else ""){store.tableOpen=true}
            }
            HubRow(R.drawable.web_heart,"New game","Pick a format and a table layout"){section="New game"}
            HubRow(R.drawable.web_history,"Saved games","Resume a game from your device or account"){section="Saved games"}
            Text("Life totals stay with you. Games save as you play.",Modifier.fillMaxWidth().padding(12.dp),textAlign=androidx.compose.ui.text.style.TextAlign.Center,fontSize=12.sp,color=Muted)
        }
        return
    }
    MobileBar(section,{section=""})
    if(section=="New game"){
        val formats=linkedMapOf("Commander" to 40,"Pauper Commander" to 30,"Duel Commander" to 20,"60 cards" to 20)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(top=8.dp)){
            Frame("Format"){
                for(pair in formats.keys.chunked(2)){
                    Row(Modifier.height(IntrinsicSize.Max),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        for(label in pair){
                            val chosen=mode==label
                            Surface(onClick={mode=label;start=formats.getValue(label)},modifier=Modifier.weight(1f).fillMaxHeight(),
                                shape=RoundedCornerShape(14.dp),color=if(chosen)Accent.copy(.14f) else Glass,
                                border=BorderStroke(1.dp,if(chosen)Accent else Foreground.copy(.15f))){
                                Column(Modifier.padding(10.dp)){
                                    Text(label,fontWeight=FontWeight.Bold,fontSize=14.sp,lineHeight=18.sp)
                                    Text("${formats[label]} starting life",
                                        color=Muted,fontSize=12.sp,lineHeight=17.sp)
                                }
                            }
                        }
                    }
                }
            }
            if(!duel)Frame("Table layout"){
                for(batch in seatLayouts.chunked(3)){
                    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(7.dp)){
                        for(plan in batch){
                            val chosen=layout==plan.id
                            Surface(onClick={layout=plan.id},modifier=Modifier.weight(1f),shape=RoundedCornerShape(12.dp),
                                color=if(chosen)Accent.copy(.16f) else Glass,border=BorderStroke(1.dp,if(chosen)Accent else Foreground.copy(.15f))){
                                Column(Modifier.fillMaxWidth().padding(7.dp),horizontalAlignment=Alignment.CenterHorizontally,
                                    verticalArrangement=Arrangement.spacedBy(5.dp)){
                                    LayoutPreview(plan,start)
                                    Text("${plan.angles.size} players",fontSize=12.sp,maxLines=1)
                                }
                            }
                        }
                    }
                }
            }
            Frame{
                Choice("Starting life",listOf("20","25","30","40"),start.toString()){start=it.toInt()}
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text("Turn timer",Modifier.weight(1f))
                    CompactSwitch(timer,{timer=it})
                }
            }
        }
        Button(modifier=Modifier.fillMaxWidth().padding(vertical=7.dp).heightIn(min=56.dp),
            colors=ButtonDefaults.buttonColors(containerColor=ButtonGold,contentColor=Ink),
            shape=RoundedCornerShape(16.dp),onClick={
            store.start(Match(List(if(duel)2 else players){"Player ${it+1}"},start,format=mode,layout=if(duel)"2f" else layout,
                turnSince=if(timer)System.currentTimeMillis() else 0))
            section=""
        }){
            Icon(painterResource(R.drawable.die_6),null,Modifier.size(25.dp))
            Text("Start game",Modifier.padding(horizontal=10.dp),fontWeight=FontWeight.Bold,fontSize=18.sp)
            Text("${if(duel)2 else players} players · $start life",fontSize=13.sp)
        }
        return
    }
    LazyColumn(contentPadding=PaddingValues(vertical=10.dp)){
        val accountGames=account.snapshot.games.orEmpty()
        if(games.previous.isEmpty() && accountGames.isEmpty())item{
            Intro("Saved games","No games yet.","Finish a game to see it here.")
        }
        if(games.previous.isNotEmpty()){
            item{Row(verticalAlignment=Alignment.CenterVertically){
                Box(Modifier.weight(1f)){CategoryLabel("On this device")}
                IconButton(onClick={clear=true}){Icon(painterResource(R.drawable.web_trash),"Clear local history",tint=Foreground)}
            }}
            items(games.previous){match->SavedTable(match){
                store.save(games.finish().restore(match));store.tableOpen=true;section=""
            }}
        }
        if(accountGames.isNotEmpty()){
            item{CategoryLabel("Account")}
            items(accountGames){match->SavedTable(match){
                store.save(games.finish());store.play(match.resume(System.currentTimeMillis()));store.tableOpen=true;section=""
            }}
        }
    }
    if(clear)AlertDialog(onDismissRequest={clear=false},title={Text("Delete saved games from this device?")},
        confirmButton={TextButton(onClick={store.save(games.copy(previous=emptyList()));clear=false}){Text("Delete")}},
        dismissButton={TextButton(onClick={clear=false}){Text("Cancel")}})
}

@Composable
private fun SavedTable(match:Match,resume:()->Unit){
    val scores=remember(match){match.scores()}
    Surface(onClick=resume,modifier=Modifier.fillMaxWidth().padding(vertical=5.dp),shape=RoundedCornerShape(17.dp),
        color=Glass,border=BorderStroke(.8.dp,Foreground.copy(.15f))){
        Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Row(verticalAlignment=Alignment.CenterVertically){
                Column(Modifier.weight(1f)){
                    Text(match.format.orEmpty().ifBlank{"Game"}+" · ${match.names.size} players",fontWeight=FontWeight.Bold)
                    Text(DateFormat.getDateTimeInstance(DateFormat.MEDIUM,DateFormat.SHORT).format(java.util.Date(match.started)),fontSize=12.sp,color=Muted)
                }
                Text("Resume  ›",color=AccentText,fontWeight=FontWeight.Bold,fontSize=13.sp)
            }
            HorizontalDivider(color=Accent.copy(.35f))
            for(pair in match.names.indices.chunked(2)){
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    for(i in pair)Row(Modifier.weight(1f).background(Color(seatColors[i]),RoundedCornerShape(10.dp)).padding(8.dp),verticalAlignment=Alignment.CenterVertically){
                        Text(match.names[i],Modifier.weight(1f),color=Color.White,fontSize=12.sp,maxLines=1,overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                        Text(scores[i].life.toString(),color=Color.White,fontWeight=FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@Composable
private fun PlayerName(game:Match,i:Int,store:GameStore,close:()->Unit){
    var name by remember {mutableStateOf(game.names[i])}
    AlertDialog(onDismissRequest=close,title={Text("Rename player")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            OutlinedTextField(name,{name=it.take(24)},singleLine=true,label={Text("Player name")})
            if(store.known.isNotEmpty())Row(Modifier.horizontalScroll(rememberScrollState())){
                store.known.forEach{saved->
                    TextButton(onClick={name=saved}){Text(saved)}
                    IconButton(onClick={store.forgetName(saved)}){Text("×")}
                }
            }
        }
    },confirmButton={TextButton(onClick={
        val next=name.trim()
        if(next.isNotEmpty())store.update(game.started){current->
            if(current.names[i]==next)return@update current
            store.rememberName(next)
            current.copy(names=current.names.toMutableList().apply{set(i,next)})
        }
        close()
    }){Text("Done")}})
}

@Composable
private fun Timeline(game:Match,store:GameStore,close:()->Unit){
    MobileBar("History",close,actionWidth=96.dp){
        Row{
            HeaderIconButton(enabled=game.events.isNotEmpty(),onClick={store.update(game.started){it.undo()}}){
                Icon(painterResource(R.drawable.life_undo),"Undo")
            }
            HeaderIconButton(enabled=!game.redoEvents.isNullOrEmpty(),onClick={store.update(game.started){it.redo()}}){
                Icon(painterResource(R.drawable.life_undo),"Redo",Modifier.scale(-1f,1f))
            }
        }
    }
    var detail by remember{mutableStateOf<String?>(null)}
    val state=rememberLazyListState()
    val history=remember(game.events){game.events.timeline()}
    LaunchedEffect(game.events.size){state.scrollToItem(history.size)}
    BoxWithConstraints(Modifier.fillMaxSize()){
        val width=maxWidth/minOf(4,game.names.size)
        Column(Modifier.horizontalScroll(rememberScrollState()).width(width*game.names.size)){
            Row{game.names.forEach{Text(it,Modifier.width(width).padding(4.dp),fontSize=13.sp,color=AccentText,maxLines=1,textAlign=TextAlign.Center,overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis)}}
            LazyColumn(state=state){
                item{Row{game.names.indices.forEach{i->Text("${game.initial?.getOrNull(i)?.life?:game.start}",Modifier.width(width).padding(6.dp),textAlign=TextAlign.Center)}}}
                items(history){event->
                    HorizontalDivider()
                    Row{
                        for(i in game.names.indices){
                            val symbol=when(event.kind){
                                "Dungeon"->"◇";"Monarch"->"♛";"Initiative"->"🔥";"Commander"->"⚔ ${event.amount}"
                                "Poison"->"☠ ${event.amount}";else->"♥ "+if(event.amount>0)"+${event.amount}" else event.amount.toString()
                            }
                            if(i==event.player)Text(symbol,Modifier.width(width).clickable{
                                val change=when(event.kind){
                                    "Dungeon"->if(event.room==null)"Left ${event.dungeon}" else "${event.dungeon} · ${event.room}"
                                    "Commander"->"${event.amount} commander damage from ${game.names[event.from]}"
                                    "Monarch","Initiative"->(if(event.amount>0)"Took " else "Lost ")+event.kind.lowercase()
                                    else->"${event.kind} ${if(event.amount>0)"+" else ""}${event.amount}"
                                }
                                detail=game.names[i]+" · "+change
                            }.padding(vertical=10.dp,horizontal=5.dp),color=Mint,textAlign=TextAlign.Center)
                            else Spacer(Modifier.width(width))
                        }
                    }
                }
            }
        }
    }
    detail?.let{AlertDialog(onDismissRequest={detail=null},text={Text(it)},confirmButton={TextButton(onClick={detail=null}){Text("Close")}})}
}

@Composable
private fun Dice(close:()->Unit,choose:(Int)->Unit){
    AlertDialog(onDismissRequest=close,title={Text("Dice & coins")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            val dice=linkedMapOf(4 to R.drawable.die_4,6 to R.drawable.die_6,8 to R.drawable.die_8,10 to R.drawable.die_10,
                12 to R.drawable.die_12,20 to R.drawable.die_20,2 to R.drawable.die_coin,0 to R.drawable.die_bottle)
            for(row in dice.keys.chunked(2)){
                Row(Modifier.fillMaxWidth().padding(vertical=4.dp),horizontalArrangement=Arrangement.spacedBy(7.dp)){
                    for(n in row)Surface(onClick={choose(n)},modifier=Modifier.weight(1f),
                        shape=RoundedCornerShape(13.dp),color=Glass,
                        border=BorderStroke(1.dp,Foreground.copy(.15f))){
                        Row(Modifier.padding(9.dp).heightIn(min=36.dp),verticalAlignment=Alignment.CenterVertically){
                            Icon(painterResource(dice.getValue(n)),null,Modifier.size(24.dp),tint=Gold)
                            Text(when(n){0->"Highest roll";2->"Coin";else->"D$n"},Modifier.padding(start=6.dp),
                                fontWeight=FontWeight.Bold,fontSize=13.sp,lineHeight=16.sp)
                        }
                    }
                }
            }
        }
    },confirmButton={TextButton(onClick=close){Text("Done")}})
}
