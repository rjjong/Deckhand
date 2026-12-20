package com.mtgdeckhand.app

import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import java.io.ByteArrayOutputStream
import java.util.zip.GZIPOutputStream
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class LibraryTest {
    @Test fun upgradeAndMove() {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val file="upgrade-test.db"
        ctx.deleteDatabase(file)
        ctx.openOrCreateDatabase(file,0,null).use {
            it.execSQL("CREATE TABLE Scan (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, printing TEXT NOT NULL, name TEXT NOT NULL, score REAL NOT NULL, inferenceMs INTEGER NOT NULL, lookupMs INTEGER NOT NULL)")
            it.execSQL("INSERT INTO Scan VALUES(1,'id','Test',0.98,60,30)")
            it.version=1
        }
        val db=Room.databaseBuilder(ctx,ScannerDb::class.java,file).build()
        try {
            runBlocking {
                val lib=db.library()
                val scans=db.history().observe().first()
                assertEquals("Test",scans.single().name)
                val binder=Shelf(name="Blue")
                lib.create(binder)
                repeat(2){ lib.move(scans,binder,false,true) }
                assertTrue(db.history().observe().first().isEmpty())
                val flow=lib.cards(listOf(binder.id))
                val card=flow.first().single()
                assertTrue(card.foil)
                assertEquals(1,card.qty)
                lib.add(card)
                assertEquals(2,flow.first().single().qty)
                lib.subtract(card)
                assertEquals(1,flow.first().single().qty)
                val json="""{"app":"deckhand","decks":[{"name":"Robots","admiral":{"name":"Silas"},"cards":[{"name":"Sol Ring","proxy":true}]}],"ls":{"admiral_app:collection":"{\"binders\":[{\"id\":1,\"name\":\"Red\"}],\"items\":[{\"binder\":1,\"qty\":3,\"name\":\"Bolt\"}]}"}}"""
                val bytes=ByteArrayOutputStream()
                GZIPOutputStream(bytes).use{ it.write(json.toByteArray()) }
                val batch=readBackup(bytes.toByteArray().inputStream())
                assertEquals(2,batch.shelves.size)
                assertEquals(5,batch.cards.sumOf{it.qty})
                lib.importBackup(batch)
                assertEquals(6,lib.totals().first().sumOf{it.total})
            }
        } finally { db.close();ctx.deleteDatabase(file) }
    }
}
