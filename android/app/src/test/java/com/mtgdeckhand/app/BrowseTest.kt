package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class BrowseTest {
    @Test fun proxyDestinationsPreserveDeckNamesAcrossPrintings(){
        val decks=listOf(Shelf("a","One","commander"),Shelf("b","Two","modern",virtual=true))
        val copies=mapOf("a" to listOf(Copy("a","x","Petal",proxy=true),Copy("a","y","Petal",proxy=true)),
            "b" to listOf(Copy("b","z","Petal")))
        val wants=LocalWants().cards(decks,copies)
        val card=wantGroups(wants,emptyList()).getValue("proxies").single()
        assertEquals(3,card.qty)
        assertEquals("One, Two",card.section)
    }

    @Test fun queries(){
        assertFalse(Criteria().active)
        assertEquals("t:Land id:c mv=0",Criteria(type="Land",color="Colorless",cost="0").query(""))
        assertEquals("(bolt or shock) id>=R mv>=7 f:modern",Criteria(color="Red",cost="7+",format="Modern").query("bolt or shock"))
    }
    @Test fun groupAndPrice(){
        val a=Copy("all","a","A",qty=2)
        val b=Copy("all","b","B",foil=true).apply{eur=4.0}
        val c=Copy("all","c","C").apply{eur=2.0}
        val cards=listOf(a,b,c)
        val tags=mapOf("A" to listOf("Ramp"))
        fun result(order:String,group:String="None",query:String="",finish:String="Any")=
            arrange(cards,emptyMap(),tags,query,order,group,finish)
        assertEquals(listOf(c,b,a),result("Lowest price")[""])
        assertEquals(listOf(b,c,a),result("Highest price")[""])
        assertEquals(listOf(a),result("Name","Finish","ramp")["Regular"])
        assertEquals(listOf(b),result("Name","Finish","","Foil")["Foil"])
    }
}
