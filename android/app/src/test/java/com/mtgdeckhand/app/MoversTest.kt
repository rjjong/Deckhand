package com.mtgdeckhand.app
import org.junit.Assert.*
import org.junit.Test

class MoversTest {
    @Test fun rankByPrintingAndFinish(){
        val cards=(1..7).flatMap{n->listOf(Copy("all","$n","A"),Copy("all","$n","A",foil=true))}
        val lines=sequenceOf("2026-12-22\t2026-12-21")+(1..7).asSequence().map{"$it\t${100+it}\t${100-it}\t100\t100"}
        val result=rankMovers(cards+cards,lines)
        assertEquals(listOf(7,6,5,4,3),result.up.map{it.change})
        assertEquals(listOf(-7,-6,-5,-4,-3),result.down.map{it.change})
        assertTrue(result.down.all{it.card.foil})
        assertTrue(rankMovers(cards,sequenceOf("today\tyesterday","1\t30\t0\t0\t200")).up.isEmpty())
    }
    @Test fun noGrouping(){
        val cards=listOf(Copy("all","b","B"),Copy("all","a","A",foil=true))
        assertEquals(listOf("A","B"),arrange(cards,emptyMap(),emptyMap(),"","Name","None","Any").getValue("").map{it.name})
    }
}
