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
        val step=stackStep(300f)
        assertEquals(66,step)
        fun index(top:Int)=stackPosition(top,620,400,step,20).roundToInt()
        assertEquals(0,index(580))
        assertEquals(0,index(180-30))
        assertEquals(1,index(180-35))
        assertEquals((0..20).toList(),(0..20).map{index(180-it*step)})
        assertEquals(20,index(-1500))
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

    @Test fun productionRespectsBothCommanders(){
        val cards=listOf(Copy("d","1","First","Commander"),Copy("d","2","Second","Commander"),Copy("d","3","Rock"))
        val row=OracleRow("1","First","first","Creature","","","",identity="U")
        val facts=mapOf("first" to row,"second" to row.copy(identity="W"),"rock" to row.copy(produces="WUBRGC"))
        assertEquals(setOf("U","W","C"),manaDistribution(cards,facts,true).second.keys)
        assertEquals(6,manaDistribution(cards,facts,false).second.size)
    }

    @Test fun listsShareOneWantAndPreserveProxyDemand(){
        val card=Copy("d","1","Gifts",proxy=true,qty=2)
        val a=WantList("a","Draft")
        val b=WantList("b","Cube")
        val lists=listOf(a,b)
        val local=LocalWants(lists).update(listOf(card),"a").update(listOf(card),"b")
        val groups=wantGroups(local.cards(listOf(Shelf("d","Test","Modern")),mapOf("d" to listOf(card))),lists)
        for(id in listOf("wants","proxies","want-list:a","want-list:b")) assertEquals(2,groups.getValue(id).single().qty)
        assertEquals(setOf("b"),local.update(listOf(card),"a",true).manual.single().lists)
        assertEquals("friends",a.folder().shareType)
        assertEquals("private",a.copy(shareType="private").folder().shareType)
        val ordinary=Copy("","name:Other","Other")
        val removed=local.update(listOf(card,ordinary),null).update(listOf(ordinary),"a").delete("a")
        assertEquals(listOf(b),removed.lists)
        assertEquals(LocalWant("Gifts","1",setOf("b"),false),removed.manual.single())
        assertEquals(emptyList<LocalWant>(),removed.delete("b").manual)
        val mixed=local.update(listOf(card),null).update(listOf(card),"a",true).update(listOf(card),"b",true)
        assertTrue(mixed.manual.single().unlisted)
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
