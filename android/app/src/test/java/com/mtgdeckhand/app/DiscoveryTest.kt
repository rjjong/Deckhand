package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class DiscoveryTest {
    private val id="8ee443cc-e17a-493b-9c93-1f9e141a30e4"
    private val sample=Suggestion(id,"Sol Ring",1.0)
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
    @Test fun categories(){
        val lists=listOf(Category("New",listOf(sample),null),Category("Top",listOf(sample,sample.copy(name="Arcane Signet")),null))
        val page=Feed(Container(Rankings(lists)),null,null,null)
        val groups=page.picks("commanders/example.json",true).groups
        assertEquals("Arcane Signet",groups["Top"]!!.single().name)
        val preview=Feed(null,null,null,listOf(sample.copy(set_name="Preview")))
        assertEquals(id,preview.picks("spoilers").groups["Preview"]!!.single().printing)
    }
}
