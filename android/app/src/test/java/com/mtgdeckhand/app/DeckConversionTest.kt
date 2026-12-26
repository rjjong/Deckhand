package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class DeckConversionTest {
    private val decks=listOf(Shelf("a","One","commander",virtual=true),Shelf("b","Two","modern"))
    private val virtual=listOf(Copy("a","other","Petal",proxy=true),Copy("a","other","Petal",section="Commander",proxy=true))

    @Test fun highlightsKeepFullyPlayedCopiesOwnedButNotSpare(){
        val stock=listOf(Copy("all","x","Petal",record="one"),Copy("all","x","Stone",qty=2,record="two"))
        stock[1].location="binder:1"
        val groups=mapOf("all" to stock,"playing" to stock.map{it.copy(qty=1)},
            "b" to listOf(Copy("b","x","Petal"),Copy("b","x","Stone")),
            "a" to virtual+listOf(Copy("a","y","Stone"),Copy("a","z","Missing")))
        fun names(mode:CollectionHighlight)=highlightLocations(mode,"a",decks+Shelf("binder:1","Trade"),groups,true)
        assertEquals(mapOf("stone" to "Binder: Trade"),names(CollectionHighlight.Spare))
        assertEquals(mapOf("petal" to "Deck: Two","stone" to "Binder: Trade · Deck: Two"),names(CollectionHighlight.Owned))
        assertEquals(mapOf("missing" to ""),names(CollectionHighlight.Missing))
        assertTrue(names(CollectionHighlight.Disabled).isEmpty())
    }

    @Test fun syncedCopiesUseTheRemainingQuantityInEachBinder(){
        val first=Copy("all","x","Petal",qty=3,record="one")
        val second=Copy("all","x","Petal",record="two")
        val groups=mapOf("all" to listOf(first,second),"playing" to listOf(first.copy(qty=2),second),"a" to virtual)
        assertEquals(listOf(AvailableCopy(first,1,2)),conversionChoices("a",decks,groups,true))
    }

    @Test fun localCopiesReserveKnownPrintingsBeforeMatchingNames(){
        val foil=Copy("binder","x","Petal",foil=true,qty=2)
        val regular=Copy("unsorted","z","Petal")
        val groups=mapOf("a" to virtual,"all" to listOf(foil,regular),
            "b" to listOf(Copy("b","older","Petal"),Copy("b","x","Petal",foil=true),Copy("b","x","Petal",proxy=true)))
        assertEquals(1,conversionChoices("a",decks,groups,false).sumOf{it.spare})
    }
}
