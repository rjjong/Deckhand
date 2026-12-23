package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test
import org.junit.Rule
import org.junit.rules.TemporaryFolder

class LibraryMetricsTest {
    @get:Rule val folder=TemporaryFolder()

    @Test fun commanderColorsAndFoilEstimates(){
        val cards=listOf(Copy("d","1","Leader","Commander").apply{eur=4.0},
            Copy("d","2","Other",foil=true,qty=2))
        val rows=mapOf("leader" to PriceIdentity("leader","GW",1.0,null),
            "other" to PriceIdentity("other","R",2.0,3.0))
        assertEquals(ShelfMetrics(10.0,true,"WG"),metrics(cards,rows,true))
        assertEquals(ShelfMetrics(4.0,false,""),metrics(cards.take(1),rows,false))
        assertNull(metrics(cards.drop(1),emptyMap(),false).price)
    }

    @Test fun updateRequiresExactLengthAndDigest(){
        val release=PreviewRelease(21L,"0.21.0",3L,"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        val apk=folder.newFile()
        fun verify(value:String)=verifyDownload(value.byteInputStream(),apk,release){}
        verify("abc")
        assertEquals("abc",apk.readText())
        for(value in listOf("ab","abcd","abd"))assertThrows(IllegalStateException::class.java){verify(value)}
    }
}
