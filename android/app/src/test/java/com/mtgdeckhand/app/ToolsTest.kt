package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class ToolsTest{
    @Test fun listRoundTrip(){
        val cards=listOf(Copy("a","1","Leader","Commander"),Copy("a","2","Island",qty=9),
            Copy("a","3","Other","Companion"),Copy("a","4","Maybe","Maybeboard"),Copy("a","5","Side","Sideboard"))
        val decoded=parseList(sharedList(Shelf("a","Test","Commander"),cards).exportText())
        assertEquals(cards.associate{it.name to it.qty},decoded.groupingBy{it.name}.eachCount())
        cards.forEach{c->assertEquals(c.section,decoded.first{it.name==c.name}.board)}
        assertTrue(runCatching{parseList("301 Island")}.isFailure)
    }
    @Test fun landPlan(){
        val f=LandFacts(doubleArrayOf(1.0,9.0,0.0,0.0,0.0,0.0))
        f.sources.addAll(listOf("WU","W"))
        val result=distribute(f,17)
        assertEquals(1,result[0])
        assertEquals(14,result[1])
        assertEquals(15,result.sum())
    }
    @Test fun draft(){
        val d=DraftState(listOf("a","b","c","d","e"))
        val r=d.nextRound()
        assertTrue(r.rounds.single().contains(Pairing("a","c")))
        assertEquals(3,r.points("e"))
        val later=r.nextRound().rounds.last()
        assertEquals(5,later.flatMap{listOfNotNull(it.a,it.b)}.distinct().size)
        assertNotEquals("e",later.first{it.b==null}.a)
        assertEquals(60,d.copy(step=13).seconds)
        assertEquals(2,d.copy(step=13).advance(0).pack)
    }
}
