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
                val deck=batch.shelves.first{it.deck}
                val options=deck.copy(virtual=true,fav=true,houseRules=mapOf("allowBannedDeckCards" to true))
                lib.rename(options)
                assertEquals(options,lib.shelves().first().first{it.deck})
                lib.add(card.copy(shelf=deck.id))
                val virtual=lib.cards(listOf(deck.id)).first()
                assertEquals(3,virtual.sumOf{it.qty})
                assertTrue(virtual.all{it.proxy && !it.foil})
                val backup=ByteArrayOutputStream()
                writeLibrary(backup,lib.shelves().first(),lib.allCopies(),false)
                val restored=readBackup(backup.toByteArray().inputStream())
                assertEquals(7,restored.cards.sumOf{it.qty})
                assertEquals(options.copy(id=restored.shelves.first{it.deck}.id),restored.shelves.first{it.deck})
                assertFalse(restored.shelves.any{it.id==deck.id})
                lib.rename(options.copy(virtual=false))
                assertEquals(virtual,lib.cards(listOf(deck.id)).first())
                val pdf=ByteArrayOutputStream()
                proxySheet(pdf,virtual,emptyMap())
                assertEquals("%PDF",pdf.toByteArray().decodeToString(0,4))
                lib.bulk(deck.id,virtual,"Maybeboard")
                assertTrue(lib.cards(listOf(deck.id)).first().all{it.section=="Maybeboard"})
                assertTrue(runCatching{lib.bulk(deck.id,virtual,"Remove")}.isFailure)
                assertEquals(3,lib.cards(listOf(deck.id)).first().sumOf{it.qty})
            }
        } finally { db.close();ctx.deleteDatabase(file) }
    }
}
