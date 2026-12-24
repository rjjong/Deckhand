package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test
import kotlin.math.roundToInt

class DeckDisplayTest {
    @Test fun buildingTagsRespectAllLabelsAndKeepUntaggedCards(){
        val card=Copy("d","p","Test")
        val other=Copy("d","other","Other")
        val row=OracleRow("test","Test","p","Artifact","","","",oracleId="oracle")
        val groups=byBuildingTag(listOf(card,other),mapOf("test" to row),mapOf("oracle" to listOf("ramp","draw")))
        assertEquals(listOf(card),groups["Tag · ramp"])
        assertEquals(listOf(card),groups["Tag · draw"])
        assertEquals(listOf(other),groups["Tag · Untagged"])
    }
    @Test fun orderedTypes(){
        val types=listOf("Artifact Land","Planeswalker","Enchantment","Artifact","Instant","Sorcery","Artifact Creature","Creature // Land")
        val cards=types.map{Copy("d",it,it)}
        val rows=types.associate{it.lowercase() to OracleRow(it,it,it,it,"","","")}
        val groups=deckTypeGroups(cards,rows)
        assertEquals(listOf("Creatures","Sorceries","Instants","Artifacts","Enchantments","Planeswalkers","Lands"),groups.keys.toList())
        assertEquals(cards.takeLast(2),groups["Creatures"])
        assertEquals(listOf(cards.first()),groups["Lands"])
    }

    @Test fun stackProgress(){
        fun index(top:Int)=stackPosition(top,620,400,48,20).roundToInt()
        assertEquals(0,index(580))
        assertEquals((0..20).toList(),(0..20).map{index(180-it*48)})
        assertEquals(20,index(-1200))
    }

    @Test fun stackSharesExpansionContinuouslyWithoutGaps(){
        val focus=(0..480).map{stackPosition(164-it,600,400,48,10)}
        assertEquals(.5f,focus[24],.0001f)
        assertTrue(focus.zipWithNext().all{(a,b)->b>=a && b-a<.032f})
        for(f in focus){
            val edges=(0..11).map{stackEdge(it,f,400,48)}
            val heights=edges.zipWithNext{a,b->b-a}
            assertEquals(0,edges.first())
            assertEquals(400+10*48,edges.last())
            assertTrue(heights.all{it in 48..400})
            assertTrue(heights.count{it>48} in 1..2)
            if(f%1f==0f)assertEquals(400,heights[f.toInt()])
        }
    }

    @Test fun relativeTime(){
        fun ago(min:Long)=editedAgo(1L,min*60000+1)
        assertEquals("1 day ago",ago(1440))
        assertEquals("26 minutes ago",ago(26))
        assertEquals("2 weeks ago",ago(20160))
    }

    @Test fun brackets(){
        val d=Shelf(name="Test",format="Commander")
        val tomb=Copy("d","1","Ancient Tomb")
        assertEquals(4,bracket(d,listOf(tomb),emptyMap()))
        assertEquals(2,bracket(d,listOf(tomb.copy(section="Maybeboard")),emptyMap()))
        assertEquals(5,bracket(d,listOf(tomb.copy(name="Winter Orb")),emptyMap()))
        d.bracket=1
        assertEquals(1,bracket(d,listOf(tomb),emptyMap()))
        assertNull(bracket(d.copy(format="Modern"),listOf(tomb),emptyMap()))
    }

    @Test fun costsAndSources(){
        val card=Copy("d","1","Mana",qty=2)
        val row=OracleRow("1","Mana","mana","Artifact","","","",mana="{2}{U}{U}{B}",produces="WR")
        val (costs,sources)=manaDistribution(listOf(card,card.copy(section="Sideboard")),mapOf("mana" to row))
        assertTrue(matchesChart(row,"Mana costs · U"))
        assertTrue(matchesChart(row,"Mana production · W"))
        assertFalse(matchesChart(row,"Mana production · B"))
        assertTrue(matchesChart(row,"Card types · Artifact"))
        assertFalse(matchesChart(row,"Card types · Land"))
        assertEquals(4,costs["U"])
        assertEquals(2,costs["B"])
        assertEquals(2,sources["W"])
        assertEquals(2,sources["R"])
    }
}
