package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class TradeExportTest {
    @Test fun tradeBalanceUsesTheCurrentPlayersPerspective(){
        val card=TradeItem("Test",null,null,false,2,3.55,null)
        val both=listOf(card)
        val single=listOf(card.copy(qty=1))
        val price="€%.2f".format(3.55)
        assertEquals("Pay $price",Trade(both,single,null).balanceLabel())
        assertEquals("Get $price",Trade(single,both,null).balanceLabel())
        assertEquals("Even trade",Trade(both,both,null).balanceLabel())
        assertEquals("Price missing",Trade(both,listOf(card.copy(eur=null)),null).balanceLabel())
    }
    @Test fun preserveQuantityAndExpansion(){
        val card=Copy("wants","name:Test","Test",qty=3).apply{expansion="Modern Masters"}
        assertEquals("3 Test",wantsBatches(listOf(card),false).single().single())
        assertEquals("3 Test (Modern Masters)",wantsBatches(listOf(card),true).single().single())
        assertEquals(listOf(150,150,1),wantsBatches(List(301){card},true).map{it.size})
    }
    @Test fun keepSavedPriceUnlessWrongFinish(){
        val id="0000419b-0bba-4488-8f7a-6194544ce91e"
        val card=TradeItem("Test",null,null,true,2,7.0,"https://cards.scryfall.io/normal/front/0/0/$id.jpg")
        assertEquals(TradeKey("","",true,id),card.key())
        assertEquals(7.0,card.priced(TradeQuote(null,null)).eur)
        assertNull(card.priced(TradeQuote(null,null,true)).eur)
        assertEquals(5.5,card.priced(TradeQuote(5.5,null)).eur)
    }
}
