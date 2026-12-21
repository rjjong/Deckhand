package com.mtgdeckhand.app

import java.io.File
import javax.imageio.ImageIO
import org.junit.Test
import org.junit.Assert.*

class RecognitionTest {
    @Test fun recognizesSample() {
        val root = File("../../assets/scanner/generated")
        val bundle = File(root,"6138910aedad/assets")
        val image = ImageIO.read(File(bundle,"samples/mtg-sample.jpg"))
        val w = image.width
        val h = image.height
        val pixels = image.getRGB(0,0,w,h,null,0,w)
        val reference = File("../../tests/fixtures/scrying-glass-milo1.json")
            .readText().trim().trim('[',']').split(',').map {
                java.lang.Float.float16ToFloat(it.trim().toInt().toShort())
            }
        Recognition { File(if(it=="milo.onnx") File(bundle,"models") else root,it).readBytes() }.use { engine ->
            val corners = engine.detect(pixels,w,h)
            assertEquals(4,corners.size)
            val scores = listOf(false,true).map { flip ->
                val thumbnail=engine.thumbnail(pixels,w,h,corners,flip)!!
                assertEquals(160*224,thumbnail.size)
                assertTrue(thumbnail.distinct().size>100)
                if(flip)assertArrayEquals(engine.thumbnail(pixels,w,h,corners,false)!!.reversedArray(),thumbnail)
                val query = engine.embed(pixels,w,h,corners,flip)!!
                assertEquals(1.0,query.sumOf { (it*it).toDouble() },0.001)
                query.indices.sumOf { (query[it]*reference[it]).toDouble() }
            }
            println("Scrying Glass similarity: "+scores)
            assertTrue(scores.max() >= .6)
        }
    }
}
