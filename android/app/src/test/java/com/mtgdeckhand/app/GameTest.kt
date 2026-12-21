package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test
import com.google.gson.Gson
import kotlin.random.Random

class GameTest{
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
        for(sides in listOf(4,6,8,10,12,20,100))repeat(100){assertTrue(roll(sides,game.names,rng).toInt() in 1..sides)}
        assertTrue(roll(2,game.names,rng) in listOf("Heads","Tails"))
        val high=roll(0,game.names,rng)
        assertTrue(game.names.all{it in high})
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
