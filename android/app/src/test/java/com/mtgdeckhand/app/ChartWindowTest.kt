package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test
import androidx.compose.ui.unit.*

class ChartWindowTest {
    @Test fun nearestSampleAccountsForMissingDays(){
        val series=listOf(1L to 4.0, 7L to 5.0, 9L to 2.0)
        assertEquals(1L,nearestPoint(series,-3.0).first)
        assertEquals(1L,nearestPoint(series,4.0).first)
        assertEquals(7L,nearestPoint(series,4.1).first)
        assertEquals(9L,nearestPoint(series,15.0).first)
    }

    @Test fun menuFollowsTrailingEdgeAndFlipsAtBottom(){
        val menu=MenuPlacement(true,4)
        val window=IntSize(360,680)
        val popup=IntSize(140,200)
        fun position(y:Int)=menu.calculatePosition(IntRect(10,y,350,y+40),window,LayoutDirection.Ltr,popup)
        assertEquals(IntOffset(210,144),position(100))
        assertEquals(IntOffset(210,396),position(600))
    }

    @Test fun zoomKeepsFocusAndPanStopsAtEnds(){
        val view=ChartWindow().transform(.4,0.0,4.0,60)
        assertEquals(.25,view.span,1e-8)
        assertEquals(.4,view.start+.4*view.span,1e-8)
        assertEquals(.75,view.transform(.5,-5.0,1.0,60).start,1e-8)
        assertEquals(0.0,view.transform(.5,5.0,1.0,60).start,1e-8)
        assertEquals(ChartWindow(),view.transform(.4,.1,.1,60))
        assertEquals(ChartWindow(),ChartWindow().transform(.5,.2,3.0,1))
    }

    @Test fun anySelectedRarityMatches(){
        val card=OracleRow("a","Example","example","Artifact","","","",rarity="rare")
        val filter=Criteria().toggleRarity("Rare").toggleRarity("Mythic")
        assertEquals("(r:rare OR r:mythic)",filter.query(""))
        assertTrue(filter.matches(card))
        assertTrue(filter.matches(card.copy(rarity="mythic")))
        assertFalse(filter.matches(card.copy(rarity="uncommon")))
        assertFalse(filter.matches(card.copy(rarity=null)))
        val mythic=filter.toggleRarity("Rare")
        assertEquals("r:mythic",mythic.query(""))
        assertFalse(mythic.matches(card))
        assertFalse(mythic.toggleRarity("Mythic").active)
    }

    @Test fun filtersByLocalFacts(){
        val card=OracleRow("a","Example","example","Artifact Creature","Draw a card","","",mana="{U}",identity="U",mv=1.0,commander="legal")
        val filter=Criteria(type="Artifact",color="Blue",text="draw",format="Commander",cost="1")
        assertTrue(filter.matches(card))
        assertFalse(filter.copy(color="Red").matches(card))
        assertFalse(filter.copy(cost="7+").matches(card))
        assertFalse(filter.matches(null))
    }
}
