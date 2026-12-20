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
                assertEquals(scan.copy(id=saved.id),saved)
                dao.remove(saved)
                assertTrue(dao.observe().first().isEmpty())
            }
        } finally { db.close() }
    }
}
