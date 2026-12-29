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
    @Test fun scansCreateDeckAtomically()=runBlocking {
        val db=Room.inMemoryDatabaseBuilder(InstrumentationRegistry.getInstrumentation().targetContext,ScannerDb::class.java).build()
        try {
            val lib=db.library()
            val history=db.history()
            repeat(3){history.add(Scan(0,"0000419b-0bba-4488-8f7a-6194544ce91e","Island",.94,10,30))}
            val scans=history.observe().first()
            val deck=Shelf("new","New","commander")
            lib.createFromScans(deck,scans.take(2))
            assertEquals(2,lib.cards(listOf(deck.id)).first().single().qty)
            assertTrue(runCatching{lib.createFromScans(deck.copy(id="other"),scans.reversed())}.isFailure)
            assertEquals(listOf(scans.last()),history.observe().first())
            assertEquals("new",lib.shelves().first().single().id)
        } finally { db.close() }
    }

    @Test fun scanTransfersConsumeOnlySelectedScansOnce() = runBlocking {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val db=Room.inMemoryDatabaseBuilder(ctx,ScannerDb::class.java).build()
        try {
            val lib=db.library()
            val history=db.history()
            val sample=Scan(printing="0000419b-0bba-4488-8f7a-6194544ce91e",name="Island",score=.94,inferenceMs=10,lookupMs=30)
            repeat(5){history.add(sample)}
            val scans=history.observe().first()
            val targets=listOf(Shelf("test-deck","Deck","Commander"),Shelf("test-binder","Binder"),
                Shelf("test-virtual","Virtual","Commander",virtual=true))
            for((index,target) in targets.withIndex()){
                lib.create(target)
                val selected=if(index==0)scans.take(2) else listOf(scans[index+1])
                repeat(2){lib.move(selected,target,target.virtual,false)}
                val saved=lib.cards(listOf(target.id)).first().single()
                assertEquals(selected.size,saved.qty)
                assertEquals(target.virtual,saved.proxy)
            }
            assertEquals(listOf(scans.last()),history.observe().first())
            assertTrue(runCatching{lib.move(listOf(scans.last()),Shelf("missing","Deleted"),false,false)}.isFailure)
            assertEquals(listOf(scans.last()),history.observe().first())
        } finally { db.close() }
    }

    @Test fun moveSelectedCopies() = runBlocking {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val db=Room.inMemoryDatabaseBuilder(ctx,ScannerDb::class.java).build()
        try{
            val lib=db.library()
            val binder=Shelf(name="Trade")
            lib.create(binder)
            val foil=Copy(unsorted.id,"printing","Sample",foil=true,qty=3)
            val existing=foil.copy(shelf=binder.id,qty=1)
            val normal=foil.copy(foil=false)
            lib.addBatch(listOf(foil,normal,existing))
            assertTrue(runCatching{lib.moveCollection(listOf(foil,normal.copy(qty=9)),binder.id)}.isFailure)
            assertEquals(setOf(foil,normal,existing),lib.allCopies().toSet())
            lib.moveCollection(listOf(foil,existing),binder.id)
            assertEquals(setOf(normal,existing.copy(qty=4)),lib.allCopies().toSet())
        }finally{db.close()}
    }

    @Test fun removeSelectedCopies() = runBlocking {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val db=Room.inMemoryDatabaseBuilder(ctx,ScannerDb::class.java).build()
        try{
            val lib=db.library()
            val one=Copy("unsorted","id","Card",qty=3)
            val foil=one.copy(foil=true)
            lib.addBatch(listOf(one,foil))
            assertTrue(runCatching{lib.removeCollection(listOf(one,foil.copy(qty=7)))}.isFailure)
            assertEquals(6,lib.allCopies().sumOf{it.qty})
            lib.removeCollection(listOf(one))
            assertEquals(listOf(foil),lib.allCopies())
            assertNotEquals(one.copy(record="a"),one.copy(record="b"))
        }finally{db.close()}
    }
    @Test fun binderRules() = runBlocking {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val db=Room.inMemoryDatabaseBuilder(ctx,ScannerDb::class.java).build()
        try {
            val lib=db.library()
            val rules=BinderRules(finish=listOf("foil"))
            val binder=Shelf(name="Shiny",binderSettings=BinderSettings(listOf("foil"),rules=rules))
            val card=Copy(unsorted.id,"printing","Sample",foil=true,qty=3)
            lib.add(card)
            lib.add(card.copy(foil=false))
            lib.configureBinder(binder,true,emptyMap())
            assertEquals(rules,lib.shelves().first().single().binderSettings?.rules)
            assertEquals(3,lib.cards(listOf(binder.id)).first().single().qty)
            assertEquals(3,lib.cards(listOf(unsorted.id)).first().single().qty)
            lib.delete(binder)
            assertEquals(6,lib.cards(listOf(unsorted.id)).first().sumOf{it.qty})
        } finally { db.close() }
    }

    @Test fun duplicateDeck() = runBlocking {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val db=Room.inMemoryDatabaseBuilder(ctx,ScannerDb::class.java).build()
        try {
            val lib=db.library()
            val source=Shelf(name="Original",format="Commander",fav=true,description="Keep this",bracket=4)
            lib.create(source)
            val card=Copy(source.id,"id","Card","Maybeboard",proxy=true,qty=3)
            lib.add(card)
            assertEquals("Added 3 × Card · Maybeboard",lib.journal(source.id).first().single().name)
            lib.duplicate(source.id,"Variant")
            val copy=lib.shelves().first().single{it.name=="Variant"}
            assertFalse(copy.fav)
            assertEquals(source.description,copy.description)
            assertEquals(4,copy.bracket)
            assertEquals(card.copy(shelf=copy.id),lib.cards(listOf(copy.id)).first().single())
            lib.delete(copy)
            assertEquals(card,lib.cards(listOf(source.id)).first().single())
        } finally { db.close() }
    }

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
                val edited=lib.shelves().first().first{it.deck}
                assertTrue(edited.updatedAt>0)
                assertEquals(options,edited.copy(updatedAt=options.updatedAt))
                lib.add(card.copy(shelf=deck.id))
                val virtual=lib.cards(listOf(deck.id)).first()
                assertEquals(3,virtual.sumOf{it.qty})
                assertTrue(virtual.all{it.proxy && !it.foil})
                val backup=ByteArrayOutputStream()
                writeLibrary(backup,lib.shelves().first(),lib.allCopies(),false)
                val bytesSaved=backup.toByteArray()
                assertEquals(31, bytesSaved.first().toInt())
                val restored=readBackup(bytesSaved.inputStream())
                bytesSaved[bytesSaved.lastIndex]=(bytesSaved.last().toInt() xor 1).toByte()
                assertTrue(runCatching{readBackup(bytesSaved.inputStream())}.isFailure)
                assertEquals(7,restored.cards.sumOf{it.qty})
                assertEquals(options.copy(id=restored.shelves.first{it.deck}.id),restored.shelves.first{it.deck}.copy(updatedAt=options.updatedAt))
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
