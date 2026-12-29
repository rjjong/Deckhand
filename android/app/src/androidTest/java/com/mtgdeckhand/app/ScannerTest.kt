package com.mtgdeckhand.app

import android.graphics.BitmapFactory
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class ScannerTest {
    @Test fun sampleMatchesLiveCatalogAndRoundTripsInRoom() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val image = instrumentation.context.assets.open("mtg-sample.jpg").use { BitmapFactory.decodeStream(it) }
        val w = image.width
        val h = image.height
        val pixels = IntArray(w*h)
        image.getPixels(pixels,0,w,0,0,w,h)
        image.recycle()
        val result = Recognition { context.assets.open(it).use { stream -> stream.readBytes() } }.use { engine ->
            val corners = engine.detect(pixels,w,h)
            assertEquals(4,corners.size)
            val vector = requireNotNull(engine.embed(pixels,w,h,corners,false))
            requireNotNull(catalog.match(Lookup(vector)).execute().body()?.match)
        }
        assertEquals("Scrying Glass",result.cardName)
        assertTrue(result.score > .6)
        val db = Room.inMemoryDatabaseBuilder(context,ScannerDb::class.java).build()
        try {
            runBlocking {
                val dao = db.history()
                val scan = Scan(printing=requireNotNull(result.cardId),name=requireNotNull(result.cardName),
                    score=result.score,inferenceMs=100,lookupMs=50)
                dao.add(scan)
                val saved = dao.observe().first().single()
                val pack=BoosterScans(0,14){}
                pack.save(scan)
                assertEquals(scan.printing,pack.scans.value.single().printing)
                assertEquals(scan.copy(id=saved.id),saved)
                assertEquals(listOf(saved),dao.observe().first())
                dao.remove(saved)
                assertTrue(dao.observe().first().isEmpty())
            }
        } finally { db.close() }
    }
}

class LocalScannerTest {
    @Test fun exactMatchesAndFilters() {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val file=java.io.File.createTempFile("sample",".bin",ctx.cacheDir)
        try {
            file.outputStream().use { out->
                out.write("DH1\t$MILO\t1\t3\n".toByteArray())
                val bytes=java.nio.ByteBuffer.allocate(3*256).order(java.nio.ByteOrder.LITTLE_ENDIAN)
                for(i in 0..2) bytes.putShort(i*256,android.util.Half.toHalf(1f-i*.1f))
                out.write(bytes.array())
                out.write("1\tplst\ta\t\tList\n2\tp20\tb\t\tPromo\n0\tuds\tc\t\tScrying Glass\n".toByteArray())
            }
            val q=FloatArray(128).also{it[0]=1f}
            val local=LocalMatch(file,SetFilter())
            assertEquals("c",local.match(q)?.cardId)
            assertEquals(.8,local.match(q)!!.score,.001)
            assertEquals("a",LocalMatch(file,SetFilter(false,false)).match(q)?.cardId)
            assertEquals("b",LocalMatch(file,SetFilter(true,false)).match(q)?.cardId)
            assertNull(LocalMatch(file,SetFilter(excludedSets=listOf("uds"))).match(q))
            val filters=BoosterScans(0,14,"otj"){}.options(ScanOptions()).filters
            val pool=ctx.boosterRows().useLines{lines->lines.first{it.startsWith("otj\t")}.substringAfterLast('\t').split(',').toSet()}
            assertTrue("fbd897e0-0f6b-4a35-9f33-a16d85ddfad8" in pool)
            assertFalse("ddec615b-537a-4fef-a2a7-9bdf74c0192a" in pool)
            assertEquals("b",LocalMatch(file,filters,setOf("b")).match(q)?.cardId)
            assertNull(LocalMatch(file,filters,pool).match(q))
            assertEquals("c",LocalMatch(file,filters.copy(boosterSet="uds")).match(q)?.cardId)
            file.appendText("trailing")
            assertTrue(runCatching{ LocalMatch(file,SetFilter()) }.isFailure)
        } finally {file.delete()}
    }
}

class FullCatalogTest {
    @Test fun compareDeviceAndServer(){
        org.junit.Assume.assumeTrue(InstrumentationRegistry.getArguments().getString("fullCatalog")=="true")
        val env=InstrumentationRegistry.getInstrumentation()
        val ctx=env.targetContext
        val image=env.context.assets.open("mtg-sample.jpg").use { BitmapFactory.decodeStream(it) }
        val w=image.width
        val h=image.height
        val pixels=IntArray(w*h)
        image.getPixels(pixels,0,w,0,0,w,h)
        image.recycle()
        val vector=Recognition { ctx.assets.open(it).use { input->input.readBytes() } }.use {
            requireNotNull(it.embed(pixels,w,h,it.detect(pixels,w,h),false))
        }
        runBlocking { refreshScanner(ctx) }
        val local=LocalMatch(ctx.catalogFile(),SetFilter())
        val remote=requireNotNull(catalog.match(Lookup(vector)).execute().body()?.match)
        val hit=requireNotNull(local.match(vector))
        assertEquals("Scrying Glass",hit.cardName)
        assertEquals(remote.cardId,hit.cardId)
        assertEquals(remote.score,hit.score,.0001)
        val start=android.os.SystemClock.elapsedRealtime()
        repeat(5){assertEquals(hit.cardId,local.match(vector)?.cardId)}
        android.util.Log.i("DeckhandPerf","Catalog ${local.version}, mean lookup ${(android.os.SystemClock.elapsedRealtime()-start)/5} ms")
    }
}
