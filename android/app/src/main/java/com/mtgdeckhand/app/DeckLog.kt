package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import java.text.DateFormat
import java.util.Date

data class Played(val t:Long,val res:String,val pod:Int,val opp:String,val note:String,val mana:String,
    val turns:Int?,val play:String,val mull:Int)

@Composable
fun DeckLog(deck:Shelf,close:()->Unit,submit:(Played,Boolean)->Unit){
    val entries=deck.playLog.orEmpty()
    val wins=entries.count{it.res=="W"}
    var add by remember{mutableStateOf(false)}
    var remove by remember{mutableStateOf<Played?>(null)}
    val multiplayer=commanderFormat(deck.format) && !deck.format.equals("duel",true)
    var won by remember{mutableStateOf(true)}
    var players by remember{mutableIntStateOf(if(multiplayer)4 else 2)}
    var play by remember{mutableStateOf("Play")}
    var opp by remember{mutableStateOf("")}
    var turns by remember{mutableStateOf("")}
    var mull by remember{mutableStateOf("")}
    var mana by remember{mutableStateOf("OK")}
    var note by remember{mutableStateOf("")}
    AlertDialog(onDismissRequest=close,title={Text(if(add)"Log a game" else "Deck log")},
        text={
            if(add)Column(Modifier.verticalScroll(rememberScrollState())){
                Row{
                    FilterChip(won,{won=true},{Text("Win")})
                    Spacer(Modifier.width(10.dp))
                    FilterChip(!won,{won=false},{Text("Loss")})
                }
                if(multiplayer)Choice("Players",(2..8).map{it.toString()},"$players"){players=it.toInt()}
                else Choice("Started",listOf("Play","Draw"),play){play=it}
                OutlinedTextField(opp,{opp=it.take(99)},singleLine=true,label={Text("Opponent or matchup")})
                Row{
                    OutlinedTextField(turns,{turns=it.filter(Char::isDigit).take(3)},Modifier.weight(1f),label={Text("Turns")})
                    OutlinedTextField(mull,{mull=it.filter(Char::isDigit).take(2)},Modifier.weight(1f),label={Text("Mulligans")})
                }
                Choice("Mana",listOf("OK","Screw","Flood"),mana){mana=it}
                OutlinedTextField(note,{note=it.take(2000)},label={Text("Notes")},maxLines=8)
            } else LazyColumn{
                item{
                    if(!deck.description.isNullOrBlank())Text(deck.description,Modifier.padding(bottom=10.dp))
                    Text("$wins wins · ${entries.size-wins} losses",color=Gold)
                    if(entries.isNotEmpty())Text("Win rate · ${wins*100/entries.size}%")
                }
                items(entries.asReversed()){entry->
                    HorizontalDivider(Modifier.padding(vertical=8.dp))
                    Text((if(entry.res=="W")"Win" else "Loss")+" · "+DateFormat.getDateInstance().format(Date(entry.t)),color=Mint)
                    Text(listOfNotNull(entry.opp.takeIf{it.isNotBlank()},"${entry.pod} players",
                        entry.play.takeIf{it.isNotBlank()},entry.turns?.let{"$it turns"},
                        "${entry.mull} mulligans","Mana ${entry.mana}").joinToString(" · "))
                    if(entry.note.isNotBlank())Text(entry.note)
                    TextButton(onClick={remove=entry}){Text("Remove")}
                }
            }
        },
        confirmButton={Button(onClick={
            if(!add)add=true else {
                submit(Played(System.currentTimeMillis(),if(won)"W" else "L",players,opp.trim(),note.trim(),
                    mana.lowercase(),turns.toIntOrNull(),if(multiplayer)"" else play.lowercase(),mull.toIntOrNull()?:0),false)
                close()
            }
        }){Text(if(add)"Save" else "Log game")}},
        dismissButton={TextButton(onClick={if(add)add=false else close()}){Text(if(add)"Cancel" else "Close")}})
    remove?.let{entry->
        AlertDialog(onDismissRequest={remove=null},title={Text("Remove this game from the log?")},
            confirmButton={TextButton(onClick={submit(entry,true);close()}){Text("Remove")}},
            dismissButton={TextButton(onClick={remove=null}){Text("Cancel")}})
    }
}
