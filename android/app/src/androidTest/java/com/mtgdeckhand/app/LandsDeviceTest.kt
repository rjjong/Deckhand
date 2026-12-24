package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class LandsDeviceTest {
    @Test fun hybridColors(){
        val row=OracleRow("a","Test","test","Creature","","","",3.0,"WR","{1}{W/R}{R}")
        assertTrue(hybridFits(row,setOf('R')))
        assertFalse(hybridFits(row,setOf('W')))
        val facts=landFacts(listOf(Copy("1","a","Test")),mapOf("test" to row),emptyMap(),true)
        assertEquals(.5,facts.pips[0],.001)
        assertEquals(1.5,facts.pips[3],.001)
        assertEquals("Test",parseList("1 Test (ABC) 42").single().name)
    }
}
