package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class ToolsTest{
    @Test fun crossAppDeckPreview(){
        val deck=requireNotNull(sharedTextDeck("Commander\r\n1 Alpha\r\n1 Beta\r\n\r\nDeck\r\n2 Island\r\n1 Fire // Ice"))
        assertEquals("commander",deck.f)
        assertEquals(listOf("Alpha","Beta"),deck.boards()["Commander"])
        assertEquals(listOf("Island","Island","Fire // Ice"),deck.c)
        assertEquals(deck,sharedTextDeck(deck.exportText()))
        assertEquals("",sharedTextDeck("4 Lightning Bolt\n20 Mountain")?.f)
        assertEquals(listOf("A+B & C"),sharedTextDeck("1 A+B & C")?.c)
        for(raw in listOf("1 Island\nunknown line","Commander\n1 Sol Ring","Commander\n3 Island\nDeck\n2 Mountain",
            "0 Island","999999999999999 Island","299 Forest\n2 Plains","1 <script>","1 https://example.test","Admiral\n1 A\nDeck\n1 B"))
            assertNull(raw,sharedTextDeck(raw))
    }
    @Test fun shareOnlyRecentCardChanges(){
        val log=(1L..40L).map{DeckChange("private",it,"add","Island",null)}
        val recent=(log+DeckChange("private",41,"created","Deck",null)).sharedChanges()
        assertEquals(30,recent.size)
        assertEquals(40L,recent.first().ts)
        assertEquals(11L,recent.last().ts)
        val gson=com.google.gson.Gson()
        val share=gson.toJson(SharedList("Deck","modern",null,null,null,listOf("Island"),null,emptyList(),journal=recent))
        assertFalse(share.contains("private"))
        assertEquals("preview",gson.fromJson(share,SharedList::class.java).journal!!.first().preview().deck)
    }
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
