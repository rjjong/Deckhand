package com.mtgdeckhand.app

import com.google.gson.Gson
import org.junit.Assert.*
import org.junit.Test

class ConstructedEventsTest {
    @Test fun scheduledEventsCountOnlyUpcomingConfirmedSeatsAndOrganizers(){
        val seat=LimitedEvent(id="player",host="host",me="player",status="in",startAt=200L)
        val host=seat.copy(id="organizer",kind="constructed",me="host",status="observer",startAt=300L)
        val events=listOf(seat,host,
            seat.copy(id="invite",status="invited"),seat.copy(id="request",status="requested"),
            seat.copy(id="visitor",me="",status="visitor"),seat.copy(id="declined",status="declined"),
            seat.copy(id="cancelled",phase="cancelled"),seat.copy(id="done",phase="done"),
            seat.copy(id="active",phase="pick"),seat.copy(id="now",startAt=100L))
        assertEquals(LimitedMenuCounts(1,1,2,200L),limitedMenuCounts(events,100L))
        assertEquals(LimitedMenuCounts(1,1,1,300L),limitedMenuCounts(events,200L))
        assertEquals(LimitedMenuCounts(1,1,0,null),limitedMenuCounts(events,300L))
        assertEquals(LimitedMenuCounts(0,0,0,null),limitedMenuCounts(emptyList(),100L))
    }

    @Test fun casualAndLegacyEventsHaveDifferentDefaults(){
        val casual=Gson().fromJson("""{"kind":"constructed","mode":"casual","format":"modern","phase":"done"}""",LimitedEvent::class.java)
        assertTrue(casual.casual)
        assertEquals("Casual · Modern",casual.kindName)
        assertEquals("Finished",casual.phaseName)
        assertEquals(0,casual.requiredBracket)
        val old=Gson().fromJson("""{"kind":"sealed","phase":"done"}""",LimitedEvent::class.java)
        assertFalse(old.casual)
        assertEquals("Sealed",old.kindName)
        assertEquals("Final standings",old.phaseName)
    }

    @Test fun multiplayerResultsAndLifeIncludeEveryPodMember(){
        val e=Gson().fromJson("""{
          "kind":"constructed","mode":"professional","format":"commander","bracket":3,
          "phase":"round","me":"d","status":"in","players":[
            {"id":"a","name":"Alice","status":"in","bracket":3},
            {"id":"b","name":"Ben","status":"in","bracket":3},
            {"id":"c","name":"Chloe","status":"in","bracket":3},
            {"id":"d","name":"Dee","status":"in","bracket":3}
          ],"matches":[[{"id":"pod","a":"a","b":"b","pod":["a","b","c","d"],"result":{"winner":"c"}}]]
        }""",LimitedEvent::class.java)
        val table=requireNotNull(e.table)
        assertEquals("c",table.result?.winner)
        val game=eventGame(e,table,"key")
        assertEquals(listOf("Alice","Ben","Chloe","Dee"),game.names)
        assertEquals(40,game.start)
        assertEquals(21,game.commanderDamageLimit)
        assertEquals("4q",game.layout)
        assertTrue(e.pendingBracket.isEmpty())
        assertEquals(4,e.copy(bracket=4).pendingBracket.size)
        assertEquals(30,eventGame(e.copy(format="paupercommander"),table,"key").start)
        val duel=e.copy(format="duel",me="b")
        assertFalse(duel.pods)
        assertEquals(0,duel.requiredBracket)
        assertEquals(20,eventGame(duel,table.copy(pod=null),"key").start)
    }
}
