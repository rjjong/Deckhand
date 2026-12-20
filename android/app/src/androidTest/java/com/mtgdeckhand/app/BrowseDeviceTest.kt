package com.mtgdeckhand.app

import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class BrowseDeviceTest {
    @Test fun filtersWithoutName(){
        val db=Room.inMemoryDatabaseBuilder(InstrumentationRegistry.getInstrumentation().targetContext,OracleDb::class.java).build()
        try {
            runBlocking {
                val dao=db.cards()
                val row=OracleRow("a","Example","example","Creature","Draw a card","","",7.0,"UR",null,"legal","nnlnnnnnn","rare")
                dao.insert(listOf(row,row.copy(id="b",identity=""),row.copy(id="c",mv=6.0)))
                assertNotEquals("a",dao.random("a")!!.id)
                assertEquals(listOf(row),dao.browse("","Creature","U",7,"rare","draw","modern",3,0))
                assertEquals("b",dao.browse("","Any","C",-1,"any","","commander",0,0).single().id)
                assertTrue(dao.browse("","Any","",-1,"any","","standard",1,0).isEmpty())
            }
        }finally{db.close()}
    }
}
