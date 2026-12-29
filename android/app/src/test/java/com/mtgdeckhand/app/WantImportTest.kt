package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class WantImportTest {
    @Test fun duplicateScansKeepQuantitiesAndIgnoreBasics(){
        val first=Scan(1,"0000419b-0bba-4488-8f7a-6194544ce91e","Sol Ring",.9,1,1)
        val scans=listOf(first,first.copy(id=2,name="SOL RING"),first.copy(id=3,name="Island"))
        val picks=Transfer(scans=scans).wantCards()
        assertEquals(2,picks.single().qty)
        assertEquals(2,LocalWants().update(picks,null,importQuantities=true).manual.single().qty)
    }

    @Test fun changedWantListOrStockRequiresReview(){
        val before=Snapshot(10,emptyList(),emptyList(),wantLists=listOf(WantList("test","Test")))
        val want=PendingEdit("Want","""{"op":"want","listId":"test","cards":[{"name":"Sample"}]}""",emptyList())
        assertTrue(want.canRetryAfter(before,before.copy(rev=11)))
        assertFalse(want.canRetryAfter(before,before.copy(rev=11,wantLists=emptyList())))
        assertFalse(want.canRetryAfter(before,before.copy(rev=11,cards=listOf(Copy("wants","a","Sample")))))
        val add=PendingEdit("Add","""{"op":"add","target":"unsorted","ids":["a"]}""",emptyList())
        assertTrue(add.canRetryAfter(before,before.copy(rev=11)))
        assertFalse(add.canRetryAfter(before,before.copy(rev=11,cards=listOf(Copy("all","a","Sample")))))
        assertFalse(add.copy(payload="""{"op":"add","target":"unsorted","ids":["a"],"acquire":true}""")
            .canRetryAfter(before,before.copy(rev=11)))
    }

    @Test fun listAndCsv(){
        assertEquals(mapOf("sol ring" to 4,"arcane signet" to 1),
            parseWantImport("Deck\n2x Sol Ring (CMM) 1 *F*\n2 SOL RING\nArcane Signet"))
        assertEquals(mapOf("ashiok, dream render" to 3),
            parseWantImport("\uFEFFCount,Name,Set Code\r\n3,\"Ashiok, Dream Render\",WAR"))
        for(bad in listOf("0 Sol Ring","300 Sol Ring\nSol Ring","Name,Qty\nBolt,abc",(1..301).joinToString("\n"){"Card "+it}))
            assertThrows(IllegalArgumentException::class.java){parseWantImport(bad)}
    }
    @Test fun importingAgainKeepsLargerCountAndSeparatesProxies(){
        val card=Copy("","first","Sol Ring",qty=4)
        val wants=LocalWants().update(listOf(card),"a",importQuantities=true)
            .update(listOf(card.copy(qty=2,printing="other")),"a",importQuantities=true)
        assertEquals("first",wants.manual.single().printing)
        val deck=Shelf(name="Deck",format="commander")
        val cards=wants.cards(listOf(deck),mapOf(deck.id to listOf(card.copy(proxy=true,qty=1))))
        val folders=wantGroups(cards,listOf(WantList("a","Picks")))
        assertEquals(4,folders.getValue("want-list:a").single().qty)
        assertEquals(1,folders.getValue("proxies").single().qty)
    }
}
