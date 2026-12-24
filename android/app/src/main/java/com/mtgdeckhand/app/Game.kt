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

data class TurnEvent(val player:Int,val kind:String,val amount:Int=1,val from:Int=-1,val dungeon:String?=null,val room:String?=null,
    val at:Long=0,val turn:Int=0)

// Group display rows only. Undo still operates on individual taps.
internal fun List<TurnEvent>.timeline():List<TurnEvent>{
    val rows=mutableListOf<TurnEvent>()
    for(event in this){
        val last=rows.lastOrNull()
        if(last!=null && last.at>0 && event.at-last.at in 0L..1999L &&
            event.turn==last.turn && event.player==last.player && event.from==last.from &&
            event.kind==last.kind && event.kind in listOf("Life","Poison","Commander") &&
            (event.amount>0)==(last.amount>0)){
            rows[rows.lastIndex]=event.copy(amount=last.amount+event.amount)
        }else rows.add(event)
    }
    return rows
}

data class Match(val names:List<String>,val start:Int,val started:Long=System.currentTimeMillis(),
    val events:List<TurnEvent> = emptyList(),val format:String?=null,
    val counters:Map<Int,Map<String,Int>>?=null,val active:Int=0,val turnSince:Long=0,
    val initial:List<Score>?=null,val elapsed:Long=0,val layout:String?=null,val turnNum:Int=1,
    val redoEvents:List<TurnEvent>?=null){
    val turn get()=turnNum.coerceAtLeast(1)
    fun pause(now:Long)=if(turnSince>0)copy(elapsed=(now-turnSince).coerceAtLeast(1),turnSince=0) else this
    fun resume(now:Long)=if(elapsed>0)copy(turnSince=now-elapsed,elapsed=0) else this
    fun checkpoint(now:Long):Map<String,Any> = mapOf(
        "op" to "saveGame","layout" to layout.orEmpty(),"start" to start,"active" to active,"turnNum" to turn,"timer" to (turnSince>0 || elapsed>0),
        "elapsed" to if(turnSince>0)(now-turnSince).coerceAtLeast(0) else elapsed,
        "format" to format.orEmpty(),"events" to events.timeline().takeLast(500),
        "players" to scores().mapIndexed{i,s->mapOf(
            "name" to names[i],"life" to s.life,"poison" to s.poison,"damage" to s.damage,
            "monarch" to s.monarch,"initiative" to s.initiative,"counters" to counts(i),
            "dungeon" to s.dungeon,"room" to s.room,"finished" to s.finished
        )})

    private fun seatOrder():List<Int>{
        val rows=(seatLayouts.find{it.id==layout && it.angles.size==names.size}
            ?:seatLayouts.firstOrNull{it.angles.size==names.size}?:return names.indices.toList()).rows
        return (rows.map{it.last}+rows.asReversed().map{it.first}).distinct()
    }
    fun spinSteps(winner:Int,loops:Int):List<Pair<Int,Long>>{
        val order=seatOrder()
        val steps=order.size*loops+order.indexOf(winner)+1
        var ms=84.0
        return List(steps){step->
            val frame=order[step%order.size] to ms.toLong()
            ms=if(steps-step<=order.size)minOf(576.0,ms*1.35) else minOf(168.0,ms*1.06)
            frame
        }
    }
    fun pass(now:Long,defeated:Set<Int> = emptySet()):Match{
        val order=seatOrder()
        val current=order.indexOf(active)
        val next=(1 until order.size).map{order[(current+it)%order.size]}.firstOrNull{it !in defeated}?:return this
        return copy(active=next,turnSince=now,elapsed=0,turnNum=turn+1)
    }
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
        return copy(events=events+event,redoEvents=null)
    }
    fun undo():Match {
        val last=events.lastOrNull()?:return this
        return copy(events=events.dropLast(1),redoEvents=redoEvents.orEmpty()+last)
    }
    fun redo():Match {
        val stack=redoEvents.orEmpty()
        val last=stack.lastOrNull()?:return this
        return copy(events=events+last,redoEvents=stack.dropLast(1).ifEmpty{null})
    }
    fun scores():List<Score>{
        val players=initial?.map{it.copy(damage=it.damage.toMutableMap(),finished=it.finished.toMutableMap())}
            ?:names.map{Score(start)}
        for(e in events){
            val p=players[e.player]
            when(e.kind){
                "Dungeon"->{
                    if(e.room==null){
                        p.dungeon=null;p.room=null
                    }else if(dungeons[e.dungeon]?.get(e.room)?.isEmpty()==true){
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
internal fun defeatedSeats(scores:List<Score>,auto:Boolean,poison:Boolean,commander:Boolean):Set<Int> =
    scores.indices.filterTo(mutableSetOf()){i->
        val s=scores[i]
        auto && (s.life<=0 || poison && s.poison>=10 || commander && s.damage.values.any{it>=21})
    }

data class Score(var life:Int,var poison:Int=0,var monarch:Boolean=false,var initiative:Boolean=false,
    val damage:MutableMap<Int,Int> = mutableMapOf(),var dungeon:String?=null,var room:String?=null,val finished:MutableMap<String,Int> = mutableMapOf()){
    fun damageLeader():Int?{
        val high=damage.values.maxOrNull()?:return null
        return damage.entries.singleOrNull{high>0 && it.value==high}?.key
    }
    val completed get()=finished.values.sum()
}
data class Games(val current:Match?=null,val previous:List<Match> = emptyList()){
    fun withoutHistory():Games{
        fun clear(game:Match)=if(game.events.isEmpty() && game.redoEvents.isNullOrEmpty())game else game.copy(initial=game.scores(),events=emptyList(),redoEvents=null)
        return Games(current?.let(::clear),previous.map(::clear))
    }
    fun finish()=if(current==null)this else Games(null,(listOf(current.pause(System.currentTimeMillis()))+previous).take(30))
    fun restore(game:Match)=Games(game,previous-game)
}

class GameStore(app:Application):AndroidViewModel(app){
    private val prefs=app.getSharedPreferences("players",0)
    var tableOpen by mutableStateOf(false)
    var opening:Long?=null
    fun start(match:Match){
        val newGame=match.copy(active=Random.nextInt(match.names.size))
        opening=newGame.started
        save(games.finish().copy(current=newGame))
        tableOpen=true
    }
    var known by mutableStateOf(savedNames())
        private set
    private fun savedNames()=prefs.all.keys.filter{it.startsWith("use:")}.map{it.drop(4)}
        .sortedWith(compareByDescending<String>{prefs.getInt("use:$it",0)}.thenByDescending{prefs.getLong("time:$it",0)})
    fun rememberName(name:String){
        if(name.matches(Regex("Player [1-8]")))return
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
    fun change(event:TurnEvent){games.current?.let{
        val timed=event.kind in listOf("Life","Poison","Commander")
        play(it.change(if(timed)event.copy(at=System.currentTimeMillis(),turn=it.turn) else event))
    }}
}

internal fun drawRoll(sides:Int,players:Int,random:Random=Random.Default):TableRoll =
    TableRoll(sides,if(sides==0)random.nextInt(players) else random.nextInt(1,sides+1))
