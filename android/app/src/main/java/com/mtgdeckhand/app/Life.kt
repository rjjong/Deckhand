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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import java.text.DateFormat

@Composable
fun Life(account:AccountModel,cache:OfflineCards,menu:()->Unit,store:GameStore=viewModel()){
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
    BackHandler(game!=null && panel.isEmpty()){store.tableOpen=false}
    BackHandler(panel.isNotEmpty(),onBack=close)
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal=if(game==null)8.dp else 2.dp)){
        if(store.error.isNotEmpty())Text(store.error,color=Gold)
        if(store.loading)return@Column
        if(panel=="Judge"){
            Judge(account,cache,close)
            return@Column
        }
        if(panel=="Timeline" && game!=null){
            Timeline(game,{store.play(game.undo())},close)
            return@Column
        }
        if(game==null){
            Setup(games,store,account,menu)
        }else{
            androidx.lifecycle.compose.LifecycleStartEffect(game.started){
                fun transition(update:(Match)->Match){
                    val current=store.games.current
                    if(current!=null && current.started==game.started){
                        val changed=update(current)
                        if(changed!==current)store.play(changed)
                    }
                }
                transition{it.resume(System.currentTimeMillis())}
                onStopOrDispose{transition{it.pause(System.currentTimeMillis())}}
            }
            var roll by remember(game.started){mutableStateOf(
                if(store.opening==game.started)TableRoll(0,game.active,true) else null)}
            var highlight by remember(game.started){mutableStateOf<Int?>(null)}
            Box(Modifier.fillMaxSize()){
                LifeTable(game,scores,store,poison,damage,auto,
                    {index,action->selected=index;panel=action},{selected=it;panel="Name"},{panel=it},highlight,roll?.seatRoll==true)
                roll?.let{attempt->
                    key(attempt){
                        TableRollOverlay(game,attempt,{highlight=it},{
                            if(attempt.first){
                                store.opening=null
                                if(game.turnSince>0)store.play(game.copy(turnSince=System.currentTimeMillis()))
                            }
                        },{roll=drawRoll(attempt.sides,game.names.size)},{roll=null})
                    }
                }
            }
            when(panel){
                "Settings"->AlertDialog(onDismissRequest=close,title={Text("Game settings")},text={
                    Column(Modifier.verticalScroll(rememberScrollState())){
                        Row(verticalAlignment=Alignment.CenterVertically){
                            Text("Turn timer",Modifier.weight(1f))
                            CompactSwitch(game.turnSince>0,{store.play(game.copy(turnSince=if(it)System.currentTimeMillis() else 0))})
                        }
                        @Composable fun toggle(key:String,title:String,value:Boolean,change:(Boolean)->Unit){
                            Row(verticalAlignment=Alignment.CenterVertically){
                                Text(title,Modifier.weight(1f))
                                CompactSwitch(value,{change(it);prefs.edit().putBoolean(key,it).apply()})
                            }
                        }
                        toggle("autoKill","Auto-kill",auto){auto=it}
                        if(game.format?.contains("Commander")==true)toggle("trackDamage","Commander damage",damage){damage=it}
                        toggle("trackPoison","Track poison",poison){poison=it}
                        if(game.turnSince>0){
                            Text("Hold the timer to pass the turn.",color=Muted,fontSize=13.sp)
                            TextButton(onClick={store.play(game.pass(System.currentTimeMillis(),defeatedSeats(scores,auto,poison,damage && game.format?.contains("Commander")==true)));close()}){Text("Pass turn")}
                        }
                        TextButton(enabled=game.events.isNotEmpty(),onClick={store.play(game.undo());close()}){Text("Undo last change")}
                        if(account.active)TextButton(onClick={panel="Save"}){Text("Save to account")}
                        TextButton(onClick={panel="End"}){Text("End game")}
                    }
                },confirmButton={TextButton(onClick=close){Text("Done")}})
                "Save"->AlertDialog(onDismissRequest=close,title={Text("Save a game copy?")},
                    text={Text("Save this table, player names and recent history to ${account.email}. The current game stays on this device.")},
                    confirmButton={TextButton(enabled=account.active && !account.busy,onClick={account.saveGame(game);close()}){Text("Save")}},
                    dismissButton={TextButton(onClick=close){Text("Cancel")}})
                "Dice"->Dice(close){close();roll=drawRoll(it,game.names.size)}
                "Name"->if(selected in scores.indices)PlayerName(game,selected,store,close)
                "Dungeon"->if(selected in scores.indices)DungeonSheet(game,selected,scores,store,close)
                "End","Restart"->AlertDialog(onDismissRequest=close,title={Text("$panel game?")},
                    text={Text("This game will be saved on this device.")},
                    confirmButton={Button(onClick={
                        if(panel=="End")store.save(games.finish())
                        else store.start(Match(game.names,game.start,format=game.format,layout=game.layout,turnSince=if(game.turnSince>0)System.currentTimeMillis() else 0))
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
            IconButton(onClick={settings=true}){Icon(Icons.Default.Settings,"Settings",tint=Foreground)}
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
                                Column(Modifier.padding(7.dp),horizontalAlignment=Alignment.CenterHorizontally){
                                    LayoutPreview(plan,Modifier.fillMaxWidth().height(78.dp))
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
                Text("Resume  ›",color=Gold,fontWeight=FontWeight.Bold,fontSize=13.sp)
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
        val current=store.games.current
        if(name.isNotBlank() && name.trim()!=game.names[i])store.rememberName(name.trim())
        if(current!=null && name.isNotBlank())store.play(current.copy(names=current.names.toMutableList().apply{set(i,name.trim())}))
        close()
    }){Text("Done")}})
}

@Composable
private fun Timeline(game:Match,undo:()->Unit,close:()->Unit){
    MobileBar("History",close){TextButton(enabled=game.events.isNotEmpty(),onClick=undo,contentPadding=PaddingValues(0.dp)){Text("Undo")}}
    var detail by remember{mutableStateOf<String?>(null)}
    val state=rememberLazyListState()
    val history=remember(game.events){game.events.timeline()}
    LaunchedEffect(game.events.size){state.scrollToItem(history.size)}
    BoxWithConstraints(Modifier.fillMaxSize()){
        val width=maxWidth/minOf(4,game.names.size)
        Column(Modifier.horizontalScroll(rememberScrollState()).width(width*game.names.size)){
            Row{game.names.forEach{Text(it,Modifier.width(width).padding(4.dp),fontSize=13.sp,color=Gold,maxLines=1)}}
            LazyColumn(state=state){
                item{Row{game.names.indices.forEach{i->Text("${game.initial?.getOrNull(i)?.life?:game.start}",Modifier.width(width).padding(6.dp))}}}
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
                            }.padding(vertical=10.dp,horizontal=5.dp),color=Mint)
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
