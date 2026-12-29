package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class DeckPreviewTest {
    private val deck=Shelf("deck:1","Sample","commander").also{it.bracket=3;it.companion="Test"}
    private val card=Copy(deck.id,"abc","Island").also{it.eur=2.0}
    private val snapshot=Snapshot(7,listOf(deck),listOf(card,card.copy(foil=true),card.copy(shelf="all")))
    private fun edit(delta:Int)=PendingEdit("edit","{}",emptyList(),preview=DeckPreview(deck.id,card=card,delta=delta))
    private fun favorite(on:Boolean)=PendingEdit("fav","{}",emptyList(),preview=DeckPreview(deck.id,on))

    @Test fun basicLandProxyAdviceIsSpecificToRejectedDeckEdits(){
        val reason="Basic lands aren't tracked in binders."
        val single=PendingEdit("edit","""{"op":"edit","target":"deck:1","field":"proxy","value":true}""",emptyList())
        val bulk=single.copy(payload="""{"op":"bulk","target":"deck:1","action":"Proxies"}""")
        val binder=single.copy(payload="""{"op":"add","target":"binder:1"}""")
        assertTrue(single.reviewMessage(reason).contains("Apply change"))
        assertEquals(single.reviewMessage(reason),bulk.reviewMessage(reason))
        assertEquals(reason,binder.reviewMessage(reason))
        assertEquals("Concurrent edit",bulk.reviewMessage("Concurrent edit"))
        assertTrue(Transfer(card=card).containsBasicLand())
        assertTrue(Transfer(picks=listOf(card.copy(name="Snow-Covered Island"))).containsBasicLand())
        assertTrue(Transfer(scans=listOf(Scan(1,"xyz","Wastes",1.0,1,1))).containsBasicLand())
        assertFalse(Transfer(card=card.copy(name="Tropical Island")).containsBasicLand())
    }

    @Test fun changingOnePrintingPricesTheNewFinishImmediately(){
        val old=card.copy(qty=2).also{it.eur=2.0}
        val picked=old.copy(printing="xyz",foil=true).also{it.eur=7.5}
        val change=PendingEdit("printing","{}", emptyList(), preview=DeckPreview(deck.id,card=old,replacement=picked))
        val before=snapshot.copy(cards=listOf(old))
        val after=Workspace(before,listOf(change)).preview().cards!!
        assertEquals(listOf(1,1),after.map{it.qty})
        assertEquals(9.5,metrics(after,emptyMap(),true).price)
        assertEquals(2,old.qty)
    }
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
