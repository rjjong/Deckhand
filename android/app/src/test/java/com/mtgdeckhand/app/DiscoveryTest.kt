package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class DiscoveryTest {
    private val id="8ee443cc-e17a-493b-9c93-1f9e141a30e4"
    private val sample=Suggestion(id,"Sol Ring",1.0)
    @Test fun trustedDeckLinks(){
        val token="1234567890123456789012"
        assertEquals(token,sharedDeckId("https://mtgdeckhand.com/share?deck=s$token"))
        assertEquals(token,sharedDeckId("https://mtgdeckhand.com/?deck=s$token"))
        assertNull(sharedDeckId("https://mtgdeckhand.com.evil.example/share?deck=s$token"))
        assertNull(sharedDeckId("https://mtgdeckhand.com/share?deck=s123"))
    }
    @Test fun previewKeepsBoardsAndQuantities(){
        val deck=SharedList("Test","commander","Commander","Partner","Companion",listOf("Plains","Plains"),listOf("Side"),listOf("Companion","Maybe"))
        val groups=deck.boards()
        assertEquals(listOf("Commander","Partner"),groups["Commander"])
        assertEquals(listOf("Companion"),groups["Companion"])
        assertEquals(listOf("Maybe"),groups["Maybeboard"])
        assertEquals(2,groups["Main deck"]!!.size)
    }
    @Test fun similarNames(){
        val feed=Feed(null,null,null,null,listOf("Sol Ring","Mana Vault"))
        assertEquals(feed.similar,feed.picks("cards/example.json",true).similar)
    }
    @Test fun partnersAndFaces(){
        assertEquals(listOf("commanders/yshtola-nights-blessed-ludevic.json",
            "commanders/ludevic-yshtola-nights-blessed.json","commanders/yshtola-nights-blessed.json"),
            commanderPaths(listOf("Y’shtola, Night's Blessed","Ludévic // Back")))
    }
    @Test fun rankings(){
        val rows=listOf(sample,sample,sample.copy(name="Cold",trend_zscore=-1.0),sample.copy(id="bad",name="Invalid"))
        val page=Feed(null,rows,"top/week-more-1.json",null)
        val trending=page.picks("top/week.json")
        assertEquals(listOf("Sol Ring"),trending.groups[""]!!.map{it.name})
        assertEquals(page.more,trending.next)
        assertNull(page.picks("commanders/week.json").next)
        assertEquals(2,page.picks("commanders/week.json").groups[""]!!.size)
        assertNull(page.copy(more="top/../test.json").picks("top/week.json").next)
        assertNull(page.copy(more="top/week.json").picks("top/week.json").next)
    }
    @Test fun deckInspirationKeepsOverlappingRankedLists(){
        val creature=sample.copy(name="Cloudfin Raptor")
        val other=creature.copy(id="1ee443cc-e17a-493b-9c93-1f9e141a30e4")
        val lists=listOf(Category("New Cards",listOf(creature),null),
            Category("Top Cards",listOf(sample,other),null),
            Category("High Synergy Cards",listOf(other,creature,sample),null),
            Category("Creatures",listOf(other),null))
        val page=Feed(Container(Rankings(lists)),listOf(sample),null,null)
        val groups=page.picks("commanders/example.json",ideas=true,deckIdeas=true).groups
        assertEquals(listOf("New Cards","Popular","High Synergy Cards","Creatures"),groups.keys.toList())
        assertEquals(listOf("Sol Ring","Cloudfin Raptor"),groups["Popular"]!!.map{it.name})
        assertEquals(listOf("Cloudfin Raptor","Sol Ring"),groups["High Synergy Cards"]!!.map{it.name})
        assertEquals(groups["New Cards"],groups["Creatures"])
        assertEquals(2,groups.values.flatten().toSet().size)
    }
    @Test fun categories(){
        val lists=listOf(Category("New",listOf(sample),null),Category("Top",listOf(sample,sample.copy(name="Arcane Signet")),null))
        val page=Feed(Container(Rankings(lists)),null,null,null)
        val groups=page.picks("commanders/example.json",true).groups
        assertEquals("Arcane Signet",groups["Top"]!!.single().name)
        val preview=Feed(null,null,null,listOf(sample.copy(set_name="Preview")))
        assertEquals(id,preview.picks("spoilers").groups["Preview"]!!.single().printing)
    }
}
