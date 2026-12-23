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
                val rich=row.copy(id="d",power="3",setCode="uds",colors="U",eur=1.56,identity="UR",mv=4.0)
                dao.insert(listOf(rich))
                val extra=SearchExtras(power=">=3",identity="UR",identityMatch="Exactly",min="1.55",set="uds",colors="U")
                val dir=InstrumentationRegistry.getInstrumentation().targetContext.cacheDir
                assertEquals(listOf(rich),dao.advanced("exam",Criteria(extra=extra),0,dir))
                assertTrue(dao.advanced("",Criteria(extra=extra.copy(max="1.55")),0,dir).isEmpty())
                assertNotEquals("a",dao.random("a")!!.id)
                assertEquals(listOf(row),dao.browse("","Creature","U",7,"rare","draw","modern",3,0))
                assertEquals("b",dao.browse("","Any","C",-1,"any","","commander",0,0).single().id)
                assertTrue(dao.browse("","Any","",-1,"any","","standard",1,0).isEmpty())
            }
        }finally{db.close()}
    }
}
