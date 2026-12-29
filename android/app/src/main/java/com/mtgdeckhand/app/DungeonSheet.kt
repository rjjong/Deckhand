package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil.compose.AsyncImage

// Scryfall front faces and room positions in percent, as in pages/life/model.js.
internal val dungeonPrints=mapOf(
    "Lost Mine of Phandelver" to "59b11ff8-f118-4978-87dd-509dc0c8c932",
    "Tomb of Annihilation" to "70b284bd-7a8f-4b60-8238-f746bdc5b236",
    "Dungeon of the Mad Mage" to "6f509dbe-6ec7-4438-ab36-e20be46c9922",
    "Undercity" to "2c65185b-6cf0-451d-985e-56aa45d9a57d"
)
internal val roomCenters=mapOf(
    "Cave Entrance" to (50 to 19),
    "Goblin Lair" to (28 to 41),
    "Mine Tunnels" to (72 to 41),
    "Storeroom" to (18 to 63),
    "Dark Pool" to (50 to 63),
    "Fungi Cavern" to (82 to 63),
    "Temple of Dumathoin" to (50 to 85),
    "Trapped Entry" to (50 to 19),
    "Veils of Fear" to (30 to 41),
    "Oubliette" to (72 to 52),
    "Sandfall Cell" to (30 to 63),
    "Cradle of the Death God" to (50 to 85),
    "Yawning Portal" to (50 to 17),
    "Dungeon Level" to (50 to 29),
    "Goblin Bazaar" to (28 to 41),
    "Twisted Caverns" to (72 to 41),
    "Lost Level" to (50 to 53),
    "Runestone Caverns" to (28 to 65),
    "Muiral's Graveyard" to (72 to 65),
    "Deep Mines" to (50 to 77),
    "Mad Wizard's Lair" to (50 to 89),
    "Secret Entrance" to (50 to 23),
    "Forge" to (28 to 34),
    "Lost Well" to (72 to 34),
    "Trap!" to (18 to 51),
    "Arena" to (50 to 51),
    "Stash" to (82 to 51),
    "Archives" to (30 to 68),
    "Catacombs" to (70 to 68),
    "Throne of the Dead Three" to (50 to 85),
)

@Composable
internal fun DungeonSheet(game:Match,initial:Int,scores:List<Score>,store:GameStore,close:()->Unit){
    var player by rememberSaveable{mutableIntStateOf(initial)}
    var view by rememberSaveable{mutableStateOf(scores[player].dungeon)}
    val score=scores[player]
    val current=view
    val choices=when{
        current==null->emptyList()
        score.dungeon==null->listOf(dungeons.getValue(current).keys.first())
        score.dungeon==current->dungeons.getValue(current)[score.room].orEmpty()
        else->emptyList()
    }
    fun venture(room:String){
        if(current==null || room !in choices)return
        store.update(game.started){
            val latest=it.scores()[player]
            if(latest.dungeon!=score.dungeon || latest.room!=score.room)return@update it
            if(dungeons.getValue(current).getValue(room).isEmpty())view=null
            it.venture(player,current,room)
        }
    }
    Dialog(onDismissRequest={if(view!=null)view=null else close()},properties=DialogProperties(usePlatformDefaultWidth=false)){
        Surface(Modifier.padding(8.dp).widthIn(max=500.dp).fillMaxWidth(),shape=RoundedCornerShape(24.dp)){
            Column(Modifier.padding(horizontal=12.dp,vertical=6.dp)){
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                    if(current!=null)IconButton(onClick={view=null}){
                        Icon(Icons.AutoMirrored.Filled.ArrowBack,"All dungeons",tint=Foreground)
                    }
                    Spacer(Modifier.weight(1f))
                    IconButton(onClick=close){Icon(Icons.Default.Close,"Close")}
                }
                Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    game.names.forEachIndexed{i,name->
                        FilterChip(i==player,{player=i;view=scores[i].dungeon},label={Text(name)},leadingIcon={PlayerDot(i)})
                    }
                }
                key(current,player){
                    Column(Modifier.weight(1f,false).verticalScroll(rememberScrollState()),horizontalAlignment=Alignment.CenterHorizontally){
                        if(current==null){
                            for(pair in dungeons.keys.chunked(2)){
                                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                                    for(name in pair)Column(Modifier.weight(1f).clickable{view=name}){
                                        DungeonArt(name,scores,emptyList(),{})
                                        val count=score.finished[name]?:0
                                        Text(name+if(count>0)"  ✓ $count" else "",Modifier.padding(vertical=5.dp),fontSize=13.sp,lineHeight=16.sp)
                                    }
                                }
                            }
                        }else{
                            DungeonArt(current,scores,choices,::venture)
                            Text(current,Modifier.padding(top=6.dp),fontFamily=Cinzel,fontSize=15.sp)
                            if(score.dungeon!=null && score.dungeon!=current){
                                TextButton(onClick={view=score.dungeon}){Text("Return to ${score.dungeon}")}
                            }else{
                                score.room?.let{Text(it,color=Muted,fontSize=13.sp)}
                                for(room in choices)OutlinedButton(onClick={venture(room)},modifier=Modifier.fillMaxWidth()){Text(room)}
                            }
                        }
                    }
                }
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(10.dp),verticalAlignment=Alignment.CenterVertically){
                    FilterChip(score.initiative,{store.update(game.started){
                        it.change(TurnEvent(player,"Initiative",if(it.scores()[player].initiative)-1 else 1))
                    }},
                        label={Text("Initiative")},leadingIcon={Icon(painterResource(R.drawable.life_initiative),null,Modifier.size(21.dp))})
                    Spacer(Modifier.weight(1f))
                    if(score.dungeon!=null)OutlinedButton(onClick={
                        store.update(game.started){it.change(TurnEvent(player,"Dungeon",dungeon=score.dungeon))}
                        view=null
                    }){Text("Leave")}
                }
            }
        }
    }
}

@Composable
private fun PlayerDot(index:Int){
    Box(Modifier.size(14.dp).background(Color(seatColors[index]),CircleShape).border(1.dp,Color.White,CircleShape))
}

@Composable
private fun DungeonArt(name:String,scores:List<Score>,choices:List<String>,venture:(String)->Unit){
    var failed by remember(name){mutableStateOf(false)}
    BoxWithConstraints(Modifier.widthIn(max=340.dp).fillMaxWidth().aspectRatio(.715f)
        .clip(RoundedCornerShape(10.dp)).background(Glass),contentAlignment=Alignment.Center){
        if(failed)Icon(painterResource(R.drawable.life_dungeon),null,Modifier.size(44.dp),tint=Muted)
        else{
            AsyncImage(photo(dungeonPrints.getValue(name),"normal"),name,Modifier.fillMaxSize(),onError={failed=true})
            for(room in dungeons.getValue(name).keys){
                val occupants=scores.indices.filter{scores[it].dungeon==name && scores[it].room==room}
                val (x,y)=roomCenters.getValue(room)
                val position=Modifier.offset(maxWidth*((x-50)/100f),maxHeight*((y-50)/100f))
                if(room in choices)Box(position.size(40.dp).clip(CircleShape).background(ButtonGold.copy(.24f))
                    .border(3.dp,ButtonGold,CircleShape).clickable(onClickLabel=room){venture(room)})
                if(occupants.isNotEmpty())Row(position,horizontalArrangement=Arrangement.spacedBy((-4).dp)){
                    occupants.forEach{PlayerDot(it)}
                }
            }
        }
    }
}
