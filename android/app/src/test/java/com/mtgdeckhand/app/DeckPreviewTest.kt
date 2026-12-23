package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class DeckPreviewTest {
    private val deck=Shelf("deck:1","Sample","commander").also{it.bracket=3;it.companion="Test"}
    private val card=Copy(deck.id,"abc","Island").also{it.eur=2.0}
    private val snapshot=Snapshot(7,listOf(deck),listOf(card,card.copy(foil=true),card.copy(shelf="all")))
    private fun edit(delta:Int)=PendingEdit("edit","{}",emptyList(),preview=DeckPreview(deck.id,card=card,delta=delta))
    private fun favorite(on:Boolean)=PendingEdit("fav","{}",emptyList(),preview=DeckPreview(deck.id,on))

    @Test fun rapidTapsAndPartialAcknowledgement(){
        val edits=listOf(edit(1),edit(1),edit(-1),edit(1))
        val shown=Workspace(snapshot,edits).preview()
        assertEquals(listOf(3,1,1),shown.cards!!.map{it.qty})
        assertEquals(2.0,shown.cards.first().eur)
        assertEquals(1,card.qty)
        val ack=Snapshot(8,listOf(deck),listOf(card.copy(qty=2)))
        assertEquals(3,Workspace(ack,edits.drop(1)).preview().cards!!.single().qty)
        assertTrue(Workspace(snapshot,listOf(edit(-1))).preview().cards!!.none{it.sameSlot(card)})
    }
    @Test fun latestFavoriteWinsAndConflictRestoresServerState(){
        val pending=Workspace(snapshot,listOf(favorite(true),favorite(false),favorite(true),edit(1)))
        val shown=pending.preview().shelves!!.single()
        assertTrue(shown.fav)
        assertEquals(3,shown.bracket)
        assertEquals("Test",shown.companion)
        assertFalse(deck.fav)
        assertSame(snapshot,pending.copy(conflict="Changed elsewhere").preview())
    }
}
