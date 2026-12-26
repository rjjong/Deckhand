package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class DeckFiltersTest {
    private val card=Copy("deck:1","p","Test")
    private val row=OracleRow("p","Test","test","Artifact","Draw a card","","",3.0,"WU","{1}{W/U}",produces="UR",oracleId="o")

    @Test fun combinedFiltersRespectBoardAndFinish(){
        val proxy=card.copy(proxy=true)
        val variants=listOf(card,proxy,proxy.copy(section="Maybeboard"),card.copy(foil=true))
        val filter=DeckFilters(finish="Proxy",board="Main",mana="<=3",colors="UW",type="art",text="draw",tag="Ramp")
        fun hits(f:DeckFilters)=deckMatches(variants,f,mapOf("test" to row),emptyMap(),mapOf("o" to listOf("ramp")),emptyMap()).keys
        assertEquals(setOf(proxy),hits(filter))
        assertEquals(hits(filter),hits(filter.copy(highlight=false)))
        assertTrue(hits(filter.copy(mana=">3")).isEmpty())
        assertEquals(setOf(proxy),hits(filter.copy(colorMode="Mana symbols")))
        assertTrue(hits(filter.copy(colorMode="Mana production")).isEmpty())
        assertEquals(setOf(proxy),hits(filter.copy(colorMode="Mana production",colors="UR")))
        assertFalse(DeckFilters().active)
    }
    @Test fun galleryPreservesRemovedCopyAndSeparateBinderRows(){
        val original=card.copy(record="collection-item:1").apply{location="A";edition="Alpha"}
        val other=card.copy(record="collection-item:2")
        val gallery=listOf(original,other)
        val slides=detailSlides(gallery,listOf(other.copy(qty=2)))
        assertEquals(listOf(0,2),slides.map{it.qty})
        assertEquals("Alpha",slides.first().edition)
        assertEquals("A",slides.first().location)
        assertEquals(gallery,detailSlides(slides,gallery))
        assertEquals(0,detailSlides(listOf(card),listOf(card.copy(proxy=true))).single().qty)
    }
}
