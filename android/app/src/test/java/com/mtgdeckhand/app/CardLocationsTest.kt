package com.mtgdeckhand.app

import com.google.gson.Gson
import org.junit.Assert.*
import org.junit.Test

class CardLocationsTest {
    private val binder=Shelf("binder:mono","Monocolor")
    private val deck=Shelf("deck:a","Vampires","commander")
    private val virtual=Shelf("deck:v","Preview","modern",virtual=true)
    private val name="Bloodghast"
    private val item=Copy("all","p1",name,record="collection-item:mono")
    private val filed=item.copy(shelf=binder.id).apply{inUse=true}
    private val playing=item.copy(shelf="playing")
    private val slot=Copy(deck.id,"p2",name,foil=true)
    private fun snapshot(vararg cards:Copy)=Snapshot(1,listOf(binder,deck,virtual),cards.toList())

    @Test fun locationsGroupByEditionAndFinishBeforeFallingBackToArtworkId(){
        val imported=CardLocation(binder.id,"name:$name","pdft #77p",false,1)
        val known=imported.copy(printing="p1",edition=" PDFT  #77p ")
        assertEquals(imported.printingKey(),known.printingKey())
        assertNotEquals(imported.printingKey(),imported.copy(edition="ima #82").printingKey())
        assertNotEquals(imported.printingKey(),imported.copy(foil=true).printingKey())
        assertNotEquals(known.copy(edition="pdft").printingKey(),known.copy(edition="pdft",printing="p2").printingKey())
        assertEquals(known.copy(edition="pdft").printingKey(),known.copy(edition=null).printingKey())
    }

    @Test fun onlyBinderCanChangeThePrintingOfAnAllocatedInventoryRecord(){
        assertTrue(filed.canChangePrinting(true))
        assertFalse(filed.canChangePrinting(false))
        for(shelf in listOf("unsorted","all","playing")){
            assertFalse(filed.copy(shelf=shelf).apply{inUse=true}.canChangePrinting(true))
        }
        assertFalse(filed.copy(record=null).apply{inUse=true}.canChangePrinting(true))
        assertFalse(filed.copy(qty=0).canChangePrinting(true))
    }

    @Test fun allocationRetainsDeckPrintingAndDoesNotInflateWithExtraDemand(){
        playing.separateQty=1
        playing.playedBy=listOf(PlayingDeck(deck.id,slot.printing,"ima #82",true,1))
        val state=snapshot(item,filed,playing,slot.copy(qty=3),slot.copy(proxy=true),slot.copy(shelf=virtual.id))
            .copy(placementMetadata=true)
        val restored=Gson().fromJson(Gson().toJson(state),Snapshot::class.java)
        assertTrue(restored.placementMetadata)
        assertEquals(1,restored.cards!!.single{it.shelf=="playing"}.separateQty)
        assertEquals(listOf(
            CardLocation(binder.id,"p1",null,false,1),
            CardLocation(deck.id,"p2","ima #82",true,1)
        ),restored.cardLocations(name))
    }

    @Test fun movingOneOfThreeMatchingCopiesOutOfBinderStillCountsThree(){
        val first=item.copy(shelf=deck.id,record=null)
        val second=first.copy(shelf="deck:b")
        val third=first.copy(shelf="deck:c")
        val loose=item.copy(record="collection-item:loose")
        val loosePlaying=loose.copy(shelf="playing")
        val filedPlaying=playing.copy(qty=2)
        val state=snapshot(item.copy(qty=2),filed.copy(qty=2),filedPlaying,loose,loosePlaying,first,second,third)
        assertEquals(3,state.cardLocations(name).sumOf{it.qty})
        filedPlaying.separateQty=0
        filedPlaying.playedBy=listOf(first,second).map{PlayingDeck(it.shelf,it.printing,null,false,1)}
        loosePlaying.separateQty=0
        loosePlaying.playedBy=listOf(PlayingDeck(third.shelf,third.printing,null,false,1))
        val locations=state.copy(placementMetadata=true).cardLocations(name)
        assertEquals(listOf(deck.id,second.shelf,third.shelf),locations.map{it.shelf})
        assertEquals(3,locations.sumOf{it.qty})
        assertTrue(filed.canChangePrinting(true))
    }

    @Test fun fullyReservedBinderOnlyAddsCopiesForDifferentPrintingsOrFinishes(){
        val exact=slot.copy(printing=item.printing,foil=false)
        val foil=exact.copy(shelf="deck:b",foil=true)
        val different=slot.copy(shelf="deck:c",foil=false)
        val assigned=playing.copy(qty=3)
        val state=snapshot(item.copy(qty=3),filed.copy(qty=3),assigned,exact,foil,different)
        val cached=state.cardLocations(name)
        assertEquals(2,cached.single{it.shelf==binder.id}.qty)
        assertEquals(5,cached.sumOf{it.qty})
        assigned.playedBy=listOf(exact,foil,different).map{PlayingDeck(it.shelf,it.printing,null,it.foil,1)}
        assigned.separateQty=2
        assertEquals(cached,state.copy(placementMetadata=true).cardLocations(name))
    }

    @Test fun unknownCachedPrintingAndExplicitZeroDoNotImplyAnotherCopy(){
        val unknown=slot.copy(printing="name:$name",foil=false)
        assertEquals(1,snapshot(item,filed,playing,unknown).cardLocations(name).sumOf{it.qty})
        playing.playedBy=listOf(PlayingDeck(deck.id,"other-id",null,false,1))
        playing.separateQty=0
        val state=snapshot(item,filed,playing,unknown).copy(placementMetadata=true)
        assertEquals(deck.id,state.cardLocations(name).single().shelf)
    }

    @Test fun partialBinderStackAlreadyIncludesItsAllocatedDeckCopy(){
        val state=snapshot(item.copy(qty=2),filed.copy(qty=2),playing,slot)
        val expected=listOf(CardLocation(binder.id,"p1",null,false,1),CardLocation(deck.id,"p2",null,true,1))
        assertEquals(expected,state.cardLocations(name))
        playing.playedBy=listOf(PlayingDeck(deck.id,slot.printing,null,true,1))
        assertEquals(expected,state.copy(placementMetadata=true).cardLocations(name))
    }

    @Test fun separatedStockAndUnfiledRemainderEachCountOnce(){
        val changed=filed.copy(printing="p3")
        val separate=Copy("all","p2",name,foil=true,qty=3,record="collection-item:free")
        val allocated=separate.copy(shelf="playing",qty=1).apply{
            playedBy=listOf(PlayingDeck(deck.id,"p2",null,true,1))
        }
        val state=snapshot(changed.copy(shelf="all"),changed,slot,separate,allocated,
            separate.copy(shelf="unsorted",qty=2)).copy(placementMetadata=true)
        assertEquals(listOf(
            CardLocation(binder.id,"p3",null,false,1),
            CardLocation("unsorted","p2",null,true,2),
            CardLocation(deck.id,"p2",null,true,1)
        ),state.cardLocations(name))
    }

    @Test fun oldCacheUsesPlayingCountsAndOnlyAnUnambiguousPhysicalDeck(){
        val state=snapshot(item,filed,playing,slot,slot.copy(proxy=true),slot.copy(shelf=virtual.id))
        assertEquals(listOf(
            CardLocation(binder.id,"p1",null,false,1),
            CardLocation(deck.id,"p2",null,true,1)
        ),state.cardLocations(name))
        val ambiguous=snapshot(item,filed,playing,slot,slot.copy(shelf="deck:b"))
        assertEquals(listOf(binder.id,"playing"),ambiguous.cardLocations(name).map{it.shelf})
        val unbacked=snapshot(item,filed,slot,slot.copy(proxy=true),slot.copy(shelf=virtual.id))
        assertEquals(1,unbacked.cardLocations(name).sumOf{it.qty})
    }
}
