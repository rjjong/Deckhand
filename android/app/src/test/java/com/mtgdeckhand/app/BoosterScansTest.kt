package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class BoosterScansTest {
    private val one=Scan(printing="first",name="Island",score=.72,inferenceMs=0,lookupMs=0)
    @Test fun boosterFiltersReplaceExclusionsOnlyForThePack(){
        val saved=ScanOptions(filters=SetFilter(excludedSets=listOf("otj")),local=true)
        val effective=BoosterScans(0,14,"otj"){}.options(saved)
        assertEquals(SetFilter(false,false,boosterSet="otj"),effective.filters)
        assertTrue(effective.local)
        assertEquals(listOf("otj"),saved.filters.excludedSets)
        assertSame(saved,BoosterScans(0,14){}.options(saved))
    }
    @Test fun singleAndMultipleShareOnlyTheRemainingSlots(){
        var latest=emptyList<Scan>()
        val pack=BoosterScans(5,8){latest=it}
        pack.save(one)
        pack.savePage(listOf(one,one,one)){ids->assertEquals(listOf(2L,3L),ids)}
        assertEquals(3,latest.size)
        assertEquals(listOf(1L,2L,3L),latest.map{it.id})
        pack.save(one.copy(printing="unrelated"))
        assertTrue(latest.all{it.printing=="first"})
        val old=latest[1]
        pack.improve(old,old.copy(score=.96,printing="second")){assertTrue(it)}
        pack.improve(old,old.copy(score=.99,printing="stale")){assertFalse(it)}
        assertEquals(listOf("first","second","first"),latest.map{it.printing})
    }
    @Test fun activeCountAndReturnStatusRespectMembership(){
        val me=LimitedSeat("a","Alice","in",ghost=true,archive=listOf(PackRef("receipt",1)))
        val event=LimitedEvent(me="a",host="b",players=listOf(me),pack=1,phase="opening",status="in")
        assertTrue(event.readyToOpen)
        assertFalse(event.copy(kind="sealed",packs=2).readyToOpen)
        assertFalse(event.copy(pack=2).readyToOpen)
        assertEquals(1,listOf(event,event.copy(status="invited"),event.copy(phase="done"),
            event.copy(phase="lobby")).count{it.active})
        val finished=event.copy(phase="done")
        assertTrue(finished.awaitingReturn)
        assertFalse(finished.copy(players=listOf(me.copy(returned=true))).awaitingReturn)
    }
}
