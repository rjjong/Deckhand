package com.mtgdeckhand.app

import android.app.Application
import android.util.AtomicFile
import androidx.compose.runtime.*
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.gson.Gson
import java.io.File
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlin.random.Random

data class TurnEvent(val player:Int,val kind:String,val amount:Int=1,val from:Int=-1,val dungeon:String?=null,val room:String?=null)
data class Match(val names:List<String>,val start:Int,val started:Long=System.currentTimeMillis(),
    val events:List<TurnEvent> = emptyList(),val format:String?=null,
    val counters:Map<Int,Map<String,Int>>?=null,val active:Int=0,val turnSince:Long=0,
    val initial:List<Score>?=null,val elapsed:Long=0){
    fun resume(now:Long)=if(elapsed>0)copy(turnSince=now-elapsed,elapsed=0) else this
    fun checkpoint(now:Long):Map<String,Any> = mapOf(
        "op" to "saveGame","start" to start,"active" to active,"timer" to (turnSince>0),
        "elapsed" to if(turnSince>0)(now-turnSince).coerceAtLeast(0) else 0L,
        "format" to format.orEmpty(),"events" to events.takeLast(500),
        "players" to scores().mapIndexed{i,s->mapOf(
            "name" to names[i],"life" to s.life,"poison" to s.poison,"damage" to s.damage,
            "monarch" to s.monarch,"initiative" to s.initiative,"counters" to counts(i),
            "dungeon" to s.dungeon,"room" to s.room,"finished" to s.finished
        )})

    fun pass(now:Long)=copy(active=(active+1)%names.size,turnSince=now)
    fun counts(i:Int):Map<String,Int> = counters?.get(i) ?: if(format?.contains("Commander")==true) mapOf("Tax" to 0) else emptyMap()
    fun counter(i:Int,key:String,value:Int?):Match{
        require(i in names.indices)
        val next=if(value==null)counts(i)-key else counts(i)+(key to value.coerceIn(0,9999))
        return copy(counters=counters.orEmpty()+(i to next))
    }
    fun venture(i:Int,dungeon:String,room:String):Match{
        val paths=dungeons.getValue(dungeon)
        val current=scores()[i]
        require(if(current.dungeon==null) room==paths.keys.first()
            else current.dungeon==dungeon && room in paths.getValue(current.room!!))
        return change(TurnEvent(i,"Dungeon",dungeon=dungeon,room=room))
    }
    fun change(event:TurnEvent):Match{
        require(event.player in names.indices)
        if(event.kind=="Commander")require(event.from in names.indices)
        val last=events.lastOrNull()
        if(event==last && event.kind in listOf("Monarch","Initiative"))return this
        return copy(events=events+event)
    }
    fun undo()=copy(events=events.dropLast(1))
    fun scores():List<Score>{
        val players=initial?.map{it.copy(damage=it.damage.toMutableMap(),finished=it.finished.toMutableMap())}
            ?:names.map{Score(start)}
        for(e in events){
            val p=players[e.player]
            when(e.kind){
                "Dungeon"->{
                    if(dungeons[e.dungeon]?.get(e.room)?.isEmpty()==true){
                        p.dungeon=null;p.room=null
                        e.dungeon?.let{p.finished[it]=(p.finished[it]?:0)+1}
                    }else{p.dungeon=e.dungeon;p.room=e.room}
                }
                "Life"->p.life+=e.amount
                "Commander"->{p.life-=e.amount;p.damage[e.from]=(p.damage[e.from]?:0)+e.amount}
                "Poison"->p.poison+=e.amount
                "Monarch"->players.forEachIndexed{i,s->s.monarch=e.amount>0 && i==e.player}
                "Initiative"->players.forEachIndexed{i,s->s.initiative=e.amount>0 && i==e.player}
            }
        }
        return players
    }
}
data class Score(var life:Int,var poison:Int=0,var monarch:Boolean=false,var initiative:Boolean=false,
    val damage:MutableMap<Int,Int> = mutableMapOf(),var dungeon:String?=null,var room:String?=null,val finished:MutableMap<String,Int> = mutableMapOf()){
    val completed get()=finished.values.sum()
}
data class Games(val current:Match?=null,val previous:List<Match> = emptyList()){
    fun finish()=if(current==null)this else Games(null,(listOf(current)+previous).take(30))
    fun restore(game:Match)=Games(game,previous-game)
}

class GameStore(app:Application):AndroidViewModel(app){
    private val prefs=app.getSharedPreferences("players",0)
    var known by mutableStateOf(savedNames())
        private set
    private fun savedNames()=prefs.all.keys.filter{it.startsWith("use:")}.map{it.drop(4)}
        .sortedWith(compareByDescending<String>{prefs.getInt("use:$it",0)}.thenByDescending{prefs.getLong("time:$it",0)})
    fun rememberName(name:String){
        if(name.matches(Regex("Player [1-6]")))return
        prefs.edit().putInt("use:$name",prefs.getInt("use:$name",0)+1)
            .putLong("time:$name",System.currentTimeMillis()).apply()
        known=savedNames()
    }
    fun forgetName(name:String){
        prefs.edit().remove("use:$name").remove("time:$name").apply()
        known=savedNames()
    }
    private val file=AtomicFile(File(app.filesDir,"life-games.json"))
    private val gson=Gson()
    private val saves=Channel<Games>(Channel.CONFLATED)
    var games by mutableStateOf(Games())
        private set
    var loading by mutableStateOf(true)
        private set
    var error by mutableStateOf("")
        private set
    init {
        viewModelScope.launch {
            try {
                games=withContext(Dispatchers.IO){
                    if(!file.baseFile.exists())Games() else gson.fromJson(file.readFully().decodeToString(),Games::class.java)
                }
                loading=false
            }catch(_:Exception){error="Couldn’t open saved games.";return@launch}
            for(snapshot in saves){
                try{
                    withContext(Dispatchers.IO){
                        val output=file.startWrite()
                        try{output.write(gson.toJson(snapshot).toByteArray());file.finishWrite(output)}
                        catch(e:Exception){file.failWrite(output);throw e}
                    }
                    error=""
                }catch(_:Exception){error="Couldn’t save this game on your device."}
            }
        }
    }
    fun save(next:Games){games=next;saves.trySend(next)}
    fun play(match:Match)=save(games.copy(current=match))
    fun change(event:TurnEvent){games.current?.let{play(it.change(event))}}
}

fun roll(sides:Int,players:List<String>,random:Random=Random.Default):String {
    if(sides==2)return if(random.nextBoolean())"Heads" else "Tails"
    if(sides==0){
        val results=players.map{random.nextInt(1,21)}
        val winners=players.indices.filter{results[it]==results.max()}
        return (if(winners.size>1)"Tie" else players[winners.single()]+" wins")+"\n"+
            results.mapIndexed{i,n->players[i]+" · "+n}.joinToString("\n")
    }
    return random.nextInt(1,sides+1).toString()
}
