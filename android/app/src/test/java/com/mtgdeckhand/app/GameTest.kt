package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test
import com.google.gson.Gson
import kotlin.random.Random

class GameTest{
    @Test fun timerAndTurn(){
        val g=Match(listOf("A","B","C","D"),40,turnSince=1000)
        val stopped=g.pause(5000)
        assertEquals(4000L,stopped.pause(9000).elapsed)
        val resumed=stopped.resume(15000)
        assertEquals(11000L,resumed.turnSince)
        assertEquals(2,resumed.pass(18000).checkpoint(19000)["turnNum"])
        assertEquals(225f,nearestTurnAngle(135f,-135f),.001f)
        assertEquals(405f,nearestTurnAngle(315f,45f),.001f)
        assertEquals(0L,g.copy(turnSince=0).pause(1).resume(3).turnSince)
    }
    @Test fun redoRestoresEachTapInOrderUntilANewChange(){
        val hit=TurnEvent(0,"Life",-1,at=1000)
        val both=game.change(hit).change(hit.copy(at=1100))
        val undone=both.undo().undo()
        assertEquals(40,undone.scores()[0].life)
        assertEquals(39,undone.redo().scores()[0].life)
        assertEquals(both,undone.redo().redo())
        assertNull(undone.change(TurnEvent(1,"Poison")).redoEvents)
        assertNull(Games(undone).withoutHistory().current?.redoEvents)
        assertSame(game,game.redo())
    }
    @Test fun timelineOnlyGroupsAdjacentTaps(){
        val hit=TurnEvent(0,"Life",-1,at=1000,turn=1)
        val taps=listOf(hit,hit.copy(at=2500),hit.copy(at=4000),hit.copy(at=6000),
            hit.copy(amount=1,at=6100),hit.copy(player=1,at=6400),hit.copy(turn=2,at=6500))
        assertEquals(listOf(-3,-1,1,-1,-1),taps.timeline().map{it.amount})
        assertEquals(-2,game.copy(events=taps.take(3)).undo().events.timeline().single().amount)
        val damage=TurnEvent(0,"Commander",1,1,at=100)
        val two=game.change(damage).change(damage.copy(at=200,from=2))
        assertEquals(2,two.events.timeline().size)
        assertNull(two.scores()[0].damageLeader())
        assertEquals(1,two.undo().scores()[0].damageLeader())
    }
    @Test fun dungeonMapAndLeave(){
        assertEquals(dungeons.keys,dungeonPrints.keys)
        assertEquals(dungeons.values.flatMap{it.keys}.toSet(),roomCenters.keys)
        val entered=game.venture(0,"Undercity","Secret Entrance")
        val left=entered.change(TurnEvent(0,"Dungeon",dungeon="Undercity"))
        assertNull(left.scores()[0].room)
        assertEquals(0,left.scores()[0].completed)
        assertEquals("Secret Entrance",left.undo().scores()[0].room)
    }
    @Test fun passFollowsTableEdges(){
        val table=Match(listOf("A","B","C","D"),40,layout="4q")
        assertEquals(listOf(0,1,3,2,0),generateSequence(table){it.pass(10)}.take(5).map{it.active}.toList())
        assertEquals(3,table.pass(10,setOf(1)).active)
        assertEquals(table,table.pass(10,setOf(1,2,3)))
        for(plan in seatLayouts){
            val game=Match(plan.angles.indices.map{it.toString()},40,layout=plan.id)
            assertEquals(game.names.indices.toSet(),generateSequence(game){it.pass(10)}.take(game.names.size).map{it.active}.toSet())
        }
    }
    @Test fun clearEventsPreservesGames(){
        val game=Match(listOf("A","B"),40).change(TurnEvent(0,"Life",-2))
            .change(TurnEvent(0,"Commander",3,1)).counter(0,"U",4)
        val clean=Games(game,listOf(game)).withoutHistory()
        for(table in listOf(clean.current!!,clean.previous.single())){
            assertTrue(table.events.isEmpty())
            assertEquals(game.scores(),table.scores())
            assertEquals(4,table.counts(0)["U"])
            assertEquals(36,table.change(TurnEvent(0,"Life",1)).scores()[0].life)
        }
    }
    @Test fun tableShapes(){
        assertEquals(12,seatLayouts.size)
        seatLayouts.forEach{
            assertEquals(it.angles.indices.toList(),it.rows.flatMap{row->row.toList()})
            assertEquals(it.angles.size,it.id.first().digitToInt())
        }
    }
    val game=Match(listOf("Alice","Bob","Charlie"),40)
    @Test fun commanderDamageAndUndo(){
        val g=game.change(TurnEvent(0,"Commander",1,1)).change(TurnEvent(0,"Commander",1,2))
        assertEquals(38,g.scores()[0].life)
        assertEquals(mapOf(1 to 1,2 to 1),g.scores()[0].damage)
        assertEquals(39,g.undo().scores()[0].life)
        assertEquals(40,g.undo().undo().scores()[0].life)
    }
    @Test fun restore(){
        val g=game.change(TurnEvent(1,"Monarch")).change(TurnEvent(0,"Monarch"))
            .change(TurnEvent(2,"Initiative")).change(TurnEvent(0,"Poison"))
        val archived=Games(g).finish()
        val saved=Gson().fromJson(Gson().toJson(archived),Games::class.java)
        val restored=saved.restore(saved.previous.single())
        assertEquals(Games(g),restored)
        val players=restored.current!!.scores()
        assertTrue(players[0].monarch)
        assertFalse(players[1].monarch)
        assertTrue(players[2].initiative)
        assertEquals(1,players[0].poison)
    }
    @Test fun timerAndCounters(){
        val g=game.copy(format="Commander").counter(0,"Tax",2).counter(1,"U",1)
        assertTrue(g.events.isEmpty())
        assertEquals(2,g.counts(0)["Tax"])
        assertEquals(0,g.counts(2)["Tax"])
        assertEquals(1,g.counts(1)["U"])
        assertFalse("Tax" in g.counter(0,"Tax",null).counts(0))
        assertEquals(0,g.pass(10).pass(20).pass(30).active)
        assertEquals(g,Gson().fromJson(Gson().toJson(g),Match::class.java))
    }
    @Test fun dungeonPaths(){
        assertEquals(4,dungeons.size)
        val d="Undercity"
        val first=game.venture(0,d,"Secret Entrance")
        assertTrue(runCatching{first.venture(0,d,"Stash")}.isFailure)
        val end=first.venture(0,d,"Lost Well").venture(0,d,"Stash").venture(0,d,"Catacombs")
            .venture(0,d,"Throne of the Dead Three")
        assertEquals(1,end.scores()[0].completed)
        assertNull(end.scores()[0].room)
        assertEquals("Catacombs",end.undo().scores()[0].room)
    }
    @Test fun syncedTable(){
        val json="""{"names":["One","Two"],"initial":[{"life":35,"damage":{"1":5},"finished":{}},{"life":40,"damage":{},"finished":{}}],"start":40,"started":1,"events":[{"kind":"Commander","player":0,"amount":3,"from":1}],"counters":{"0":{"Tax":4},"1":{}},"elapsed":7000,"active":1}"""
        val g=Gson().fromJson(json,Match::class.java).resume(10000)
        assertEquals(3000L,g.turnSince)
        assertEquals(4,g.counts(0)["Tax"])
        repeat(2){
            assertEquals(32,g.scores()[0].life)
            assertEquals(8,g.scores()[0].damage[1])
            assertEquals(35,g.undo().scores()[0].life)
        }
        assertEquals(7000L,g.checkpoint(10000)["elapsed"])
    }
    @Test fun checksObserveAmsterdamClock(){
        val before=java.time.ZonedDateTime.parse("2026-03-28T13:00:00+01:00[Europe/Amsterdam]")
        assertEquals(23*3600000L,nextCheck(before))
        assertEquals(30000L,nextCheck(before.minusSeconds(30)))
    }
    @Test fun dice(){
        val rng=Random(81)
        for(sides in listOf(4,6,8,10,12,20,100))repeat(100){assertTrue(drawRoll(sides,4,rng).value in 1..sides)}
        repeat(50){assertTrue(drawRoll(2,4,rng).value in 1..2)}
        for(plan in seatLayouts){
            val seats=plan.angles.indices
            val table=Match(seats.map{"Player $it"},40,layout=plan.id)
            for(seat in seats){
                val frames=table.spinSteps(seat,2)
                assertEquals(seat,frames.last().first)
                assertEquals(84L,frames.first().second)
                assertTrue(frames.all{it.second<=576L})
                assertEquals(seats.toSet(),frames.take(seats.count()).map{it.first}.toSet())
                assertTrue(frames.last().second>frames.first().second)
                assertTrue(drawRoll(0,seats.count(),rng).value in seats)
            }
        }
    }
    @Test fun judgeStream(){
        val lines="""event: progress
data: {"answer":"Y"}

: keep-alive

event: result
data: {"answer":"Yes","confident":true,"left":2}
"""
        val parts=mutableListOf<String>()
        val answer=readRuling(lines.reader().buffered(),true){parts.add(it.answer!!)}
        assertEquals(listOf("Y"),parts)
        assertEquals("Yes",answer.answer)
        val cached=readRuling("""{"error":"cooldown","retryAfter":9}""".reader().buffered(),false){}
        assertEquals(9,cached.retryAfter)
        val rules=listOf(Rule("100.1","Something else"),Rule("702.9","Flying"))
        assertEquals("702.9",excerpts("How does flying work?",rules).first().n)
        assertEquals("100.1",excerpts("Explain 100.1",rules).first().n)
        val flying=rules+Rule("702.9b","Blocking restriction")+Rule("702.90a","Different ability")
        assertEquals(listOf("702.9","702.9b"),excerpts("How does flying work?",flying).map{it.n})
    }
}
