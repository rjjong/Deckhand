package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import java.text.DateFormat
import kotlinx.coroutines.delay

@Composable
fun Life(account:AccountModel,cache:OfflineCards,store:GameStore=viewModel()){
    var panel by rememberSaveable {mutableStateOf("")}
    var selected by rememberSaveable {mutableIntStateOf(0)}
    val games=store.games
    val game=games.current
    val scores=remember(game){game?.scores().orEmpty()}
    val close={panel=""}
    BackHandler(panel.isNotEmpty(),onBack=close)
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal=10.dp)){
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
        if(game!=null && game.turnSince>0){
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                Box(Modifier.weight(1f)){TurnTimer(game){store.play(game.pass(System.currentTimeMillis()))}}
                TextButton(onClick={panel="Judge"}){Text("Judge")}
                TextButton(onClick={panel="End"}){Text("End")}
            }
        } else Header("Life tracker"){
            TextButton(onClick={panel="Judge"}){Text("Judge")}
            if(game!=null)TextButton(onClick={panel="End"}){Text("End")}
        }
        if(game==null){
            Setup(games,store,account)
        }else{
            val colors=listOf(0xff64343b,0xff264c50,0xff3d4266,0xff64512b,0xff3a5639,0xff533956,0xff543626,0xff20546a)
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()){
            val nRows=(scores.size+1)/2
            val rowHeight=maxOf(maxHeight/nRows,if(scores.any{it.room!=null || it.monarch || it.initiative || it.poison>0 || it.damage.isNotEmpty()})138.dp else 100.dp)
            Column(Modifier.verticalScroll(rememberScrollState())){
            for(row in 0 until nRows) Row(Modifier.height(rowHeight).fillMaxWidth()){
                for(i in 2*row until minOf(scores.size,2*row+2)){
                    val score=scores[i]
                    Column(Modifier.weight(1f).fillMaxHeight().padding(3.dp)
                        .then(if(game.turnSince>0 && game.active==i)Modifier.border(3.dp,Gold,RoundedCornerShape(16.dp)) else Modifier)
                        .background(Color(colors[i]),RoundedCornerShape(16.dp))
                        .clickable{selected=i;panel="Player"}.padding(3.dp),
                        horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){
                        Text(game.names[i]+" ⋯",maxLines=1,fontSize=14.sp)
                        score.room?.let { Text(it,maxLines=1,fontSize=11.sp) }
                        val flags=listOfNotNull("♛".takeIf{score.monarch},"🔥".takeIf{score.initiative},
                            "☠ ${score.poison}".takeIf{score.poison>0},score.damage.values.maxOrNull()?.takeIf{it>0}?.let{"⚔ $it"})
                        if(flags.isNotEmpty())Text(flags.joinToString(" "),color=Gold,fontSize=12.sp,maxLines=1)
                        Row(verticalAlignment=Alignment.CenterVertically){
                            for(n in listOf(-1,1)){
                                if(n==1)Text(score.life.toString(),fontSize=30.sp,fontWeight=FontWeight.Bold,maxLines=1)
                                Box(Modifier.weight(1f).heightIn(min=38.dp).clickable{store.change(TurnEvent(i,"Life",n))},
                                    contentAlignment=Alignment.Center){Text(if(n<0)"−" else "+",fontSize=27.sp)}
                            }
                        }
                        if(game.counts(i).isNotEmpty()){
                            Row(Modifier.horizontalScroll(rememberScrollState())){
                                game.counts(i).forEach{(key,value)->
                                    Text("$key $value",Modifier.combinedClickable(
                                        onClick={store.play(game.counter(i,key,value+if(key=="Tax")2 else 1))},
                                        onLongClick={store.play(game.counter(i,key,0))}
                                    ).padding(horizontal=8.dp,vertical=5.dp),fontSize=12.sp,color=Gold)
                                }
                            }
                        }
                    }
                }
            }
            }
            }
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.SpaceEvenly){
                if(account.active)TextButton(onClick={panel="Save"}){Text("Save")}
                TextButton(enabled=game.events.isNotEmpty(),onClick={store.play(game.undo())}){Text("Undo")}
                TextButton(onClick={panel="Timeline"}){Text("History")}
                TextButton(onClick={panel="Dice"}){Text("Dice")}
                TextButton(onClick={panel="Restart"}){Text("Restart")}
            }
            when(panel){
                "Save"->AlertDialog(onDismissRequest=close,title={Text("Save a game copy?")},
                    text={Text("Save this table, player names and recent history to ${account.email}. The current game stays on this device.")},
                    confirmButton={TextButton(enabled=account.active && !account.busy,onClick={account.saveGame(game);close()}){Text("Save")}},
                    dismissButton={TextButton(onClick=close){Text("Cancel")}})
                "Dice"->Dice(game.names,close)
                "Player"->if(selected in scores.indices)PlayerOptions(game,selected,scores[selected],store,close)
                "End","Restart"->AlertDialog(onDismissRequest=close,title={Text("$panel game?")},
                    text={Text("This game will be saved on this device.")},
                    confirmButton={Button(onClick={
                        val next=games.finish()
                        store.save(if(panel=="End")next else next.copy(current=Match(game.names,game.start,format=game.format,turnSince=if(game.turnSince>0)System.currentTimeMillis() else 0)))
                        close()
                    }){Text(panel)}},dismissButton={TextButton(onClick=close){Text("Resume")}})
            }
        }
    }
}

@Composable
private fun Setup(games:Games,store:GameStore,account:AccountModel){
    var players by rememberSaveable { mutableIntStateOf(4) }
    var start by rememberSaveable { mutableIntStateOf(40) }
    var mode by rememberSaveable { mutableStateOf("Commander") }
    var timer by rememberSaveable { mutableStateOf(false) }
    val duel=mode=="Duel Commander" || mode=="60 cards"
    var clear by remember { mutableStateOf(false) }
    LazyColumn{
        item{
            Choice("Format",listOf("Commander","Duel Commander","60 cards","Pauper Commander","Custom"),mode){
                mode=it
                start=when(it){"Commander"->40;"Pauper Commander"->30;else->20}
            }
            if(!duel){
            Text("Players")
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                for(n in 2..6) FilterChip(players==n,{players=n},{Text("$n")})
            }
            }
            Text("Starting life",Modifier.padding(top=16.dp))
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                for(n in listOf(20,25,30,40)) FilterChip(start==n,{start=n},{Text("$n")})
            }
            Row(verticalAlignment=Alignment.CenterVertically){
                Text("Turn timer",Modifier.weight(1f))
                Switch(timer,{timer=it})
            }
            Button(onClick={store.play(Match(List(if(duel)2 else players){"Player ${it+1}"},start,format=mode,
                turnSince=if(timer)System.currentTimeMillis() else 0))},
                modifier=Modifier.fillMaxWidth().padding(vertical=16.dp)){Text("Start game")}
        }
        if(account.active && !account.snapshot.games.isNullOrEmpty()){
            item{Text("Account games · resume a local copy",color=Gold)}
            items(account.snapshot.games.orEmpty()){match->
                TextButton(onClick={store.play(match.resume(System.currentTimeMillis()))}){
                    Text(DateFormat.getDateTimeInstance().format(java.util.Date(match.started))+"\n"+
                        match.names.zip(match.scores()).joinToString(" · "){"${it.first} ${it.second.life}"})
                }
            }
        }
        item{
            if(games.previous.isNotEmpty())Row(verticalAlignment=Alignment.CenterVertically){
                Text("Saved games",Modifier.weight(1f),color=Gold)
                TextButton(onClick={clear=true}){Text("Clear history")}
            }
        }
        items(games.previous){match->
            Surface(onClick={store.save(games.restore(match))},color=Glass,shape=RoundedCornerShape(12.dp),
                modifier=Modifier.fillMaxWidth().padding(vertical=4.dp)){
                Column(Modifier.padding(12.dp)){
                    Text("Resume · "+DateFormat.getDateTimeInstance().format(java.util.Date(match.started)),color=Mint)
                    Text(match.names.joinToString(" · "))
                }
            }
        }
    }
    if(clear)AlertDialog(onDismissRequest={clear=false},title={Text("Delete saved games from this device?")},
        confirmButton={TextButton(onClick={store.save(Games());clear=false}){Text("Delete")}},
        dismissButton={TextButton(onClick={clear=false}){Text("Cancel")}})
}

@Composable
private fun PlayerOptions(game:Match,i:Int,score:Score,store:GameStore,close:()->Unit){
    var name by remember {mutableStateOf(game.names[i])}
    AlertDialog(onDismissRequest=close,title={Text("Player options")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            OutlinedTextField(name,{name=it.take(24)},singleLine=true,label={Text("Player name")})
            if(store.known.isNotEmpty())Row(Modifier.horizontalScroll(rememberScrollState())){
                store.known.forEach{saved->
                    TextButton(onClick={name=saved}){Text(saved)}
                    IconButton(onClick={store.forgetName(saved)}){Text("×")}
                }
            }
            Row(horizontalArrangement=Arrangement.spacedBy(6.dp)){
                for(kind in listOf("Monarch","Initiative")){
                    val active=if(kind=="Monarch")score.monarch else score.initiative
                    FilterChip(active,{if(!active)store.change(TurnEvent(i,kind))},{Text(kind)})
                }
            }
            @Composable fun counter(kind:String,label:String,value:Int,source:Int=-1){
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text(label,Modifier.weight(1f))
                    IconButton(enabled=value>0,onClick={store.change(TurnEvent(i,kind,-1,source))}){Text("−")}
                    Text("$value")
                    IconButton(onClick={store.change(TurnEvent(i,kind,1,source))}){Text("+")}
                }
            }
            counter("Poison","Poison",score.poison)
            var counters by remember{mutableStateOf(false)}
            var rooms by remember{mutableStateOf(false)}
            TextButton(onClick={counters=!counters}){Text("# Counters")}
            if(counters){
                Text("Tap on the board to add. Hold to reset.",fontSize=12.sp)
                for(group in listOf(listOf("Tax","Storm"),listOf("Energy","XP"),listOf("W","U","B","R","G","C"))){
                    Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(4.dp)){
                        group.forEach{key->
                            val on=key in game.counts(i)
                            FilterChip(on,{store.play(game.counter(i,key,if(on)null else 0))},{Text(if(key=="Tax")"Tax +2" else key)})
                        }
                    }
                }
            }
            TextButton(onClick={rooms=!rooms}){Text("Dungeon · ${score.room ?: "Choose"} · ${score.completed} completed")}
            if(rooms) for((dungeon,paths) in dungeons){
                if(score.dungeon!=null && score.dungeon!=dungeon) continue
                Text(dungeon,color=Mint)
                for(room in score.room?.let{paths[it]} ?: listOf(paths.keys.first())){
                    TextButton(onClick={store.play(game.venture(i,dungeon,room));rooms=false}){Text(room)}
                }
            }
            Text("Commander damage from",color=Gold)
            game.names.forEachIndexed{j,n->counter("Commander",n,score.damage[j]?:0,j)}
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
    Header("History"){TextButton(enabled=game.events.isNotEmpty(),onClick=undo){Text("Undo")};TextButton(onClick=close){Text("Back")}}
    var detail by remember{mutableStateOf<String?>(null)}
    val state=rememberLazyListState()
    LaunchedEffect(game.events.size){state.scrollToItem(game.events.size)}
    BoxWithConstraints(Modifier.fillMaxSize()){
        val width=maxWidth/minOf(4,game.names.size)
        Column(Modifier.horizontalScroll(rememberScrollState()).width(width*game.names.size)){
            Row{game.names.forEach{Text(it,Modifier.width(width).padding(4.dp),fontSize=13.sp,color=Gold,maxLines=1)}}
            LazyColumn(state=state){
                item{Row{game.names.indices.forEach{i->Text("${game.initial?.getOrNull(i)?.life?:game.start}",Modifier.width(width).padding(6.dp))}}}
                items(game.events){event->
                    HorizontalDivider()
                    Row{
                        for(i in game.names.indices){
                            val symbol=when(event.kind){
                                "Dungeon"->"◇";"Monarch"->"♛";"Initiative"->"🔥";"Commander"->"⚔ ${event.amount}"
                                "Poison"->"☠ ${event.amount}";else->"♥ "+if(event.amount>0)"+${event.amount}" else event.amount.toString()
                            }
                            if(i==event.player)Text(symbol,Modifier.width(width).clickable{
                                val change=when(event.kind){
                                    "Dungeon"->"${event.dungeon} · ${event.room}"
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
private fun Dice(names:List<String>,close:()->Unit){
    var sides by remember{mutableIntStateOf(6)}
    var result by remember{mutableStateOf("")}
    var attempt by remember{mutableIntStateOf(0)}
    var rolling by remember{mutableStateOf(false)}
    LaunchedEffect(attempt){
        if(attempt>0){
            rolling=true
            repeat(8){result=roll(if(sides==0)20 else sides,names);delay(55)}
            result=roll(sides,names)
            rolling=false
        }
    }
    AlertDialog(onDismissRequest=close,title={Text("Dice & coins")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            for(row in listOf(listOf(4,6,8,10),listOf(12,20,100,2),listOf(0))){
                Row{for(n in row)TextButton(enabled=!rolling,modifier=Modifier.weight(1f),onClick={sides=n;attempt++},
                    contentPadding=PaddingValues(2.dp)){Text(when(n){0->"Highest roll";2->"Coin";else->"d$n"},color=if(n==sides)Gold else Mint)}}
            }
            if(result.isNotBlank()) Text(result,fontSize=if(sides==0)18.sp else 32.sp,color=Gold)
        }
    },confirmButton={TextButton(enabled=!rolling,onClick={attempt++}){Text("Roll again")}},
        dismissButton={TextButton(onClick=close){Text("Done")}})
}

@Composable
private fun TurnTimer(game:Match,pass:()->Unit){
    var now by remember{mutableLongStateOf(System.currentTimeMillis())}
    LaunchedEffect(game.turnSince){while(true){now=System.currentTimeMillis();delay(1000)}}
    val seconds=((now-game.turnSince)/1000).coerceAtLeast(0)
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
        Text(game.names[game.active],Modifier.weight(1f),maxLines=1,color=Gold)
        Text("%02d:%02d".format(seconds/60,seconds%60))
        TextButton(onClick=pass){Text("Pass turn")}
    }
}
