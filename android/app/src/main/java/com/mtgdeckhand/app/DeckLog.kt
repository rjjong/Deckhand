package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import java.text.DateFormat
import java.util.Date
import java.util.UUID
import kotlin.math.roundToInt

data class GameParticipant(val handle:String,val name:String,val deckId:String?=null,val deckName:String?=null)
data class Played(val t:Long,val res:String,val pod:Int,val opp:String,val note:String,val mana:String,
    val turns:Int?,val play:String,val mull:Int,val participants:List<GameParticipant>?=null,val winner:String?=null)

internal fun List<Played>.winRateLabel()=if(isEmpty())"—" else
    (count{it.res=="W"}*100.0/size).roundToInt().toString()+"%"

internal fun List<Played>.changeGame(game:Played,remove:Boolean)=
    if(remove)filterNot{it.t==game.t} else this+game

// Guest IDs are local to the game, including when a guest is marked the winner.
private val GroupMember.guest get()=handle.startsWith("guest:")

@Composable
private fun GameNameDialog(label:String,action:String,limit:Int,close:()->Unit,
                           duplicate:(String)->Boolean={false},save:(String)->Unit){
    var value by remember{mutableStateOf("")}
    val name=value.trim()
    val taken=duplicate(name)
    val focus=remember{FocusRequester()}
    AlertDialog(onDismissRequest=close,title={Text(label)},text={
        Column{
            OutlinedTextField(value,{value=it.take(limit)},Modifier.fillMaxWidth().focusRequester(focus),
                singleLine=true,label={Text(label)},isError=taken)
            if(taken)Text("This player is already in the game.",color=IssueRed)
            LaunchedEffect(Unit){focus.requestFocus()}
        }
    },confirmButton={
        TextButton(enabled=name.isNotBlank() && !taken,onClick={save(name)}){Text(action)}
    },dismissButton={TextButton(onClick=close){Text("Cancel")}})
}

@Composable
private fun FriendPicker(account:AccountModel?,selected:List<GroupMember>,close:()->Unit,pick:(GroupMember)->Unit){
    var entering by remember{mutableStateOf(false)}
    var attempt by remember{mutableIntStateOf(0)}
    var friends by remember(attempt){mutableStateOf<List<GroupMember>?>(null)}
    var failed by remember(attempt){mutableStateOf(false)}
    val now=remember{System.currentTimeMillis()}
    LaunchedEffect(account,attempt){
        if(account==null)return@LaunchedEffect
        try{
            friends=account.group("list").friends.orEmpty().filter{friend->selected.none{it.handle==friend.handle}}
                .map{if(it.name.isBlank() || it.name==it.handle)it.copy(name="Deckhand player") else it}
                .sortedBy{it.displayName.lowercase()}
        }catch(e:CancellationException){throw e}
        catch(_:Exception){failed=true}
    }
    ToolPage("Add friend",close,subtitle="Participants",scrollable=false,apply={entering=true},addLabel="Enter name"){
        if(entering)GameNameDialog("Player name","Add player",60,{entering=false},
            duplicate={name->selected.any{it.guest && it.name.equals(name,true)}}){name->
            pick(GroupMember("guest:"+UUID.randomUUID(),name,0,0,null))
        }
        val options=friends
        when{
            account==null || options?.isEmpty()==true->Text("Tap + to enter a player’s name.",Modifier.padding(16.dp),color=Muted)
            failed->TextButton(onClick={attempt++}){Text("Couldn’t load friends. Retry")}
            options==null->Loading()
            else->LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){
                items(options,key={it.handle}){friend->
                    val section=friendDeckSection(account,friend)
                    val count=section.member.decks.orEmpty().size
                    PlayerRow(friend,now,Modifier.clickable{pick(section.member)},
                        detail=section.status ?: if(count==1)"1 shared deck" else "$count shared decks")
                }
            }
        }
    }
}

@Composable
private fun GameParticipants(account:AccountModel?,limit:Int,won:Boolean,players:List<GroupMember>,
                             decks:MutableMap<String,GroupDeck>,winner:String?,selectWinner:(String?)->Unit,
                             add:(GroupMember)->Unit,remove:(GroupMember)->Unit){
    var choosing by remember{mutableStateOf(false)}
    var picking by remember{mutableStateOf<GroupMember?>(null)}
    Frame("Participants"){
        players.forEach{friend->
            val deck=decks[friend.handle]
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                val choose=Modifier.clickable(onClickLabel="Choose deck"){picking=friend}
                Column(Modifier.weight(1f).then(choose).padding(vertical=8.dp)){
                    Text(friend.displayName,fontWeight=FontWeight.SemiBold)
                    Text(deck?.name ?: if(friend.guest)"Guest · Choose deck" else "Choose deck · Optional",
                        color=Accent,fontSize=13.sp)
                }
                if(!won)FilterChip(selected=friend.handle==winner,onClick={
                    selectWinner(friend.handle.takeUnless{it==winner})
                },label={Text("Winner")})
                IconButton(onClick={remove(friend)}){
                    Icon(Icons.Default.Close,"Remove "+friend.displayName,tint=Muted)
                }
            }
        }
        if(players.size<limit)OutlinedButton(onClick={choosing=true},modifier=Modifier.fillMaxWidth()){
            Text("Add friend")
        }
    }
    if(choosing)FriendPicker(account,players,{choosing=false}){friend->
        choosing=false
        add(friend)
        if(!friend.guest)picking=friend
    }
    picking?.let{friend->
        var entering by remember(friend.handle){mutableStateOf(false)}
        ToolPage("Shared decks",{picking=null},subtitle=friend.displayName,scrollable=false,
            apply={entering=true},addLabel="Enter deck name"){
            if(entering)GameNameDialog("Deck name","Add deck",99,{entering=false}){name->
                decks[friend.handle]=GroupDeck(name,"manual:"+UUID.randomUUID(),"",0,null,null,null)
                picking=null
            }
            OutlinedButton(onClick={decks.remove(friend.handle);picking=null},modifier=Modifier.fillMaxWidth()){
                Text("None of these")
            }
            if(account!=null && !friend.guest)
                SharedDeckGrid(account,listOf(friend),pick={deck->decks[friend.handle]=deck;picking=null})
            else Text("Tap + to enter a deck name.",Modifier.padding(16.dp),color=Muted)
        }
    }
}

@Composable
private fun GameHistory(entries:List<Played>,remove:(Played)->Unit){
    val wins=entries.count{it.res=="W"}
    Frame{
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceEvenly){
            for((name,value) in listOf("Wins" to wins.toString(),"Losses" to (entries.size-wins).toString(),"Win rate" to entries.winRateLabel())){
                Column(horizontalAlignment=Alignment.CenterHorizontally){
                    Text(value,fontWeight=FontWeight.Bold,color=Accent,fontSize=21.sp)
                    Text(name,color=Muted,fontSize=12.sp)
                }
            }
        }
    }
    LazyColumn(Modifier.fillMaxWidth()){
        items(entries.asReversed()){entry->
            Frame{
                Row(verticalAlignment=Alignment.CenterVertically){
                    val won=entry.res=="W"
                    Text(if(won)"Won" else "Lost",fontWeight=FontWeight.Bold,color=if(won)Mint else IssueRed)
                    Text(DateFormat.getDateInstance().format(Date(entry.t)),Modifier.weight(1f).padding(start=12.dp),fontSize=13.sp,color=Muted)
                    IconButton(onClick={remove(entry)}){Icon(Icons.Default.Close,"Remove game",tint=Muted)}
                }
                entry.participants.orEmpty().forEach{player->
                    val winner=player.handle==entry.winner
                    Text(listOfNotNull(if(winner)"Winner" else null,player.name,player.deckName).joinToString(" · "),
                        fontWeight=FontWeight.SemiBold,color=if(winner)AccentText else Foreground)
                }
                Text(listOfNotNull(entry.opp.takeIf{it.isNotBlank() && entry.participants.orEmpty().none{p->p.deckName==it}},
                    "${entry.pod} players",entry.play.takeIf{it.isNotBlank()},entry.turns?.let{"$it turns"},
                    "${entry.mull} mulligans","Mana ${entry.mana}").joinToString(" · "),color=Muted,fontSize=13.sp)
                if(entry.note.isNotBlank())Text(entry.note)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DeckLog(deck:Shelf,account:AccountModel?,newGame:Boolean,close:()->Unit,submit:(Played,Boolean)->Unit){
    val entries=deck.playLog.orEmpty()
    var add by remember{mutableStateOf(newGame)}
    var remove by remember{mutableStateOf<Played?>(null)}
    val multiplayer=commanderFormat(deck.format) && !deck.format.equals("duel",true)
    var won by remember{mutableStateOf(true)}
    var players by remember{mutableIntStateOf(if(multiplayer)4 else 2)}
    var play by remember{mutableStateOf("Play")}
    var turns by remember{mutableStateOf("")}
    var mull by remember{mutableStateOf("")}
    var mana by remember{mutableStateOf("OK")}
    var note by remember{mutableStateOf("")}
    val friends=remember{mutableStateListOf<GroupMember>()}
    val decks=remember{mutableStateMapOf<String,GroupDeck>()}
    var winner by remember{mutableStateOf<String?>(null)}
    ToolPage(if(add)"Log a game" else "Game log",{if(add && !newGame)add=false else close()},subtitle=deck.name,
        scrollable=false,apply=if(add)null else {{add=true}},addLabel="Log a game"){
        if(!add)GameHistory(entries){remove=it}
        else {
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState())){
                Frame("Result"){
                    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()){
                        listOf("Won","Lost").forEachIndexed{i,label->
                            SegmentedButton(selected=won==(i==0),onClick={won=i==0;if(won)winner=null},
                                shape=SegmentedButtonDefaults.itemShape(i,2)){Text(label)}
                        }
                    }
                    if(multiplayer)Choice("Players",((friends.size+1).coerceAtLeast(2)..8).map{it.toString()},"$players"){players=it.toInt()}
                    else Choice("Started",listOf("Play","Draw"),play){play=it}
                }
                GameParticipants(account,if(multiplayer)7 else 1,won,friends,decks,winner,{winner=it},
                    add={friend->friends.add(friend);players=maxOf(players,friends.size+1)},
                    remove={friend->friends.remove(friend);decks.remove(friend.handle);if(winner==friend.handle)winner=null})
                Frame("Game details"){
                    Row(horizontalArrangement=Arrangement.spacedBy(10.dp)){
                        val numbers=KeyboardOptions(keyboardType=KeyboardType.Number)
                        OutlinedTextField(turns,{turns=it.filter(Char::isDigit).take(3)},Modifier.weight(1f),
                            singleLine=true,keyboardOptions=numbers,label={Text("Turns")})
                        OutlinedTextField(mull,{mull=it.filter(Char::isDigit).take(2)},Modifier.weight(1f),
                            singleLine=true,keyboardOptions=numbers,label={Text("Mulligans")})
                    }
                    Choice("Mana",listOf("OK","Screw","Flood"),mana){mana=it}
                    OutlinedTextField(note,{note=it.take(2000)},Modifier.fillMaxWidth(),label={Text("Notes")},minLines=2,maxLines=8)
                }
            }
            Button(onClick={
                val participants=friends.map{friend->
                    val selected=decks[friend.handle]
                    GameParticipant(friend.handle,friend.displayName,selected?.id,selected?.name)
                }
                val opponent=if(multiplayer)"" else participants.firstOrNull()?.deckName.orEmpty().take(99)
                submit(Played(System.currentTimeMillis(),if(won)"W" else "L",players,opponent,note.trim(),
                    mana.lowercase(),turns.toIntOrNull(),if(multiplayer)"" else play.lowercase(),mull.toIntOrNull()?:0,
                    participants.takeIf{it.isNotEmpty()},winner.takeUnless{won}),false)
            },modifier=Modifier.fillMaxWidth().padding(top=8.dp).heightIn(min=48.dp),
                colors=ButtonDefaults.buttonColors(containerColor=ButtonGold,contentColor=Ink)){Text("Save game")}
        }
    }
    remove?.let{entry->
        AlertDialog(onDismissRequest={remove=null},title={Text("Remove this game from the log?")},
            confirmButton={TextButton(onClick={submit(entry,true);remove=null}){Text("Remove")}},
            dismissButton={TextButton(onClick={remove=null}){Text("Cancel")}})
    }
}
