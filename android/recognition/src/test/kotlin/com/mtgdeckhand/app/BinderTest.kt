package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ShortBuffer

class BinderTest {
    @Test fun rotatedPreviewCropHonoursPaddedYuvPlanes() {
        // A 6x4 sensor with two pixels of row padding, cropped to the middle four columns.
        val luma=BinderImage.Plane(ByteBuffer.wrap(ByteArray(32){(16+it*6).toByte()}),8,1)
        val neutral=BinderImage.Plane(ByteBuffer.wrap(ByteArray(16){128.toByte()}),8,2)
        for((rotation,indices) in mapOf(0 to listOf(1,4,25,28),90 to listOf(25,1,28,4),
            180 to listOf(28,25,4,1),270 to listOf(4,28,1,25))){
            val image=BinderImage(Crop(1,0,4,4),rotation,luma,neutral,neutral)
            val pixels=IntArray(16)
            image.read(Crop(0,0,4,4),pixels)
            assertEquals(indices.map{(298*it*6+128) shr 8},listOf(0,3,12,15).map{pixels[it] and 255})
        }
    }

    // A tilted binder with seams, an offset, and an empty corner. No coordinates
    // from the detector are used when constructing these images.
    private fun page(cols:Int,rows:Int,dx:Int=0):BinderImage {
        val w=610
        val h=960
        val luma=ByteArray(w*h){i->
            val x=(i%w)-112-dx
            val y=(i/w)-130
            val u=(x*.99+y*.12).toInt()
            val v=(y*.99-x*.12).toInt()
            val ink=when {
                u !in 0 until 111*cols || v !in 0 until 150*rows->26
                u%111<2 || v%150<2->110
                u%111 !in 7..104 || v%150 !in 7..143->27
                u<111 && v<150->27
                u%111 in 13..98 && v%150 in 16..135->75+((u/11+v/9)%2)*100
                else->207
            }
            ink.toByte()
        }
        val plane=BinderImage.Plane(ByteBuffer.wrap(luma),w,1)
        return BinderImage(Crop(0,0,w,h),0,plane,plane,plane)
    }

    @Test fun varyingLayoutsTiltAndEmptyPockets(){
        val detector=CardDetector()
        for((cols,rows) in listOf(2 to 2,3 to 2,3 to 3,4 to 3,4 to 4,1 to 3)){
            val image=page(cols,rows)
            val cards=PocketTracker().update(detector.locate(image),image::sample){}
            assertEquals("$cols x $rows",cols*rows-1,cards.size)
            for(cell in cards.values){
                val crop=cell.crop(image.width,image.height)
                assertTrue(crop.x>=0 && crop.y>=0 && crop.x+crop.width<=image.width && crop.y+crop.height<=image.height)
                assertEquals(.12,cell.angle.toDouble(),.12)
            }
        }
        val empty=page(1,1)
        assertTrue(PocketTracker().update(detector.locate(empty),empty::sample){}.isEmpty())
    }

    @Test fun followsHandMotionAndDropsOldInferences(){
        val detector=CardDetector()
        val tracker=PocketTracker()
        fun update(image:BinderImage)=tracker.update(detector.locate(image),image::sample){}
        val first=update(page(3,3))
        val shifted=update(page(3,3,14))
        assertEquals(first.keys.toList(),shifted.keys.toList())
        val batch=tracker.nextBatch(0)
        assertEquals(3,batch.size)
        assertTrue(update(page(1,1)).isEmpty())
        assertFalse(tracker.accept(batch.first(),10,true,true))
    }

    @Test fun briefLossOfAnEdgeRetainsOnlyVerifiedArtwork(){
        val image=page(3,3)
        val detected=CardDetector().locate(image).filter{image.sample(it).usable}
        val tracker=PocketTracker()
        val original=tracker.update(detected,image::sample){}
        tracker.update(detected,image::sample){}
        val partial=detected.drop(1)
        assertEquals(original.keys.toList(),tracker.update(partial,image::sample){}.keys.toList())
        val empty=PocketSample(IntArray(192){30})
        val remaining=tracker.update(partial,{if(it==detected.first())empty else image.sample(it)}){}
        assertEquals(original.keys.drop(1),remaining.keys.toList())
        assertEquals(remaining,tracker.update(partial,image::sample){})
    }

    @Test fun stablePocketsAreIndependentEvenForIdenticalArt(){
        val tracker=PocketTracker()
        val card=PocketSample(IntArray(192){if(it%2==0)60 else 160})
        val other=PocketSample(IntArray(192){if(it%2!=0)60 else 160})
        val blank=PocketSample(IntArray(192){50})
        repeat(2){for(i in 0..8)tracker.observe(i,if(i==2)blank else card)}
        val tickets=tracker.nextBatch(0)
        assertEquals(listOf(0,1,3),tickets.map{it.index})
        // Slot 1 changed while inference was running. Other results remain usable.
        tracker.observe(1,other)
        assertTrue(tracker.accept(tickets[0],0,true,true))
        assertFalse(tracker.accept(tickets[1],0,true,true))
        assertTrue(tracker.accept(tickets[2],0,true,true))
        tracker.observe(1,other)
        assertEquals(listOf(1,4,5,6,7,8),tracker.nextBatch(2000,9).map{it.index})
        assertFalse(tracker.observe(0,card))
        assertTrue(tracker.observe(0,blank))
    }

    @Test fun missesBackOffButLateMatchesStillGetAConfirmationFrame(){
        val tracker=PocketTracker()
        repeat(2){tracker.observe(0,PocketSample(IntArray(192){it%3*70}))}
        repeat(4){i->
            val ticket=tracker.nextBatch(i*200L).single()
            assertEquals(i,ticket.attempt)
            tracker.accept(ticket,i*200L,false,false)
        }
        assertTrue(tracker.nextBatch(800).isEmpty())
        tracker.accept(tracker.nextBatch(2000).single(),2000,true,false)
        tracker.accept(tracker.nextBatch(2200).single(),2200,true,true)
        assertTrue(tracker.nextBatch(5000).isEmpty())
    }

    @Test fun smoothReflectionsInEmptySleevesDoNotUseInferenceSlots(){
        val gradient=PocketSample(IntArray(192){i->30+(i/12)*(i/12)/2})
        assertFalse(gradient.usable)
        assertTrue(PocketSample(IntArray(192){i->50+if(i%5==1)90 else 0}).usable)
    }

    @Test fun fastPathRejectsMovementAndRechecksARevealedCard(){
        val tracker=PocketTracker()
        val region=CardRegion(listOf(Point(0f,0f),Point(80f,0f),Point(80f,112f),Point(0f,112f)))
        val hazy=PocketSample(IntArray(192){if(it%2==0)110 else 138})
        val clear=PocketSample(IntArray(192){if(it%2==0)102 else 146})
        val positions=tracker.update(listOf(region),{hazy}){}
        assertTrue(tracker.follow(positions){hazy})
        tracker.accept(tracker.nextBatch(0).single(),0,true,true,true)
        assertTrue(tracker.nextBatch(800).isEmpty())
        assertFalse(tracker.follow(positions){clear})
        assertFalse(tracker.observe(0,clear))
        assertEquals(1,tracker.nextBatch(900).size)
    }

    @Test fun bentRimFitsTheCardButNotAnIsolatedReflection(){
        val points=listOf(Point(20f,20f),Point(200f,20f),Point(200f,272f),Point(20f,272f))
        fun fit(bow:Int)=CardSurface.fit(IntArray(220*292){i->
            val x=i%220
            val y=i/220
            val u=(x-20)/180f
            if(x !in 20..200 || y<20+4*bow*u*(1-u) || y>272 || x in 108..112)0xeeeeee else 0x121212
        },220,292,points)
        assertEquals(0f,fit(0).bends[0].y,0f)
        assertTrue(fit(8).bends[0].y>=5f)
    }

    @Test fun veilCorrectionRestoresContrastWithoutTouchingClearTiles(){
        val clear=IntArray(100*160){if(it%2==0)0x161616 else 0xaaaaaa}
        val copy=clear.copyOf()
        assertFalse(reduceGlare(copy,100,160))
        assertArrayEquals(clear,copy)
        val hazy=IntArray(clear.size){if(it%2==0)0x808080 else 0xcccccc}
        assertTrue(reduceGlare(hazy,100,160))
        assertTrue((hazy[1] and 255)-(hazy[0] and 255)>100)
    }

    @Test fun batchedCatalogPreservesFiltersAndOrderAcrossChunks(){
        val half=FloatArray(65536){it.toFloat()}
        val matrix=ShortBuffer.wrap(ShortArray(7*128))
        for(i in 0..6)matrix.put(i*128+i%3,(i+1).toShort())
        val queries=List(3){i->FloatArray(128).also{it[i]=1f}}
        for(n in 1..3){
            val result=matchPockets(matrix,intArrayOf(1,1,1,1,1,1,0),half,ShortArray(2*128),queries.take(n),2)
            assertEquals(n,result.size)
            for(i in 0 until n){
                assertEquals(listOf(i+3,i),result[i].map{it.row})
                assertEquals((i+4).toFloat(),result[i].first().score)
            }
        }
    }

    @Test fun symbolsNeedAllCandidatesAndCannotChooseBetweenTwoTreatments(){
        val ids=listOf("a","b","c")
        val sets=listOf("set1","set2","set3")
        val scores=listOf(.75,.72,.56)
        val refs=mapOf("a" to .51f,"b" to .83f,"c" to .53f)
        assertEquals("b",SetSymbol.winner(ids,sets,refs,scores))
        assertNull(SetSymbol.winner(ids,sets,refs-"c",scores))
        assertNull(SetSymbol.winner(ids,listOf("same","same","set3"),refs,scores))
        assertNull(SetSymbol.winner(ids,sets,refs+("a" to .76f),scores))
        assertNull(SetSymbol.winner(ids,sets,refs,listOf(.91,.70,.65)))
    }

    @Test fun symbolComparisonHandlesSmallShiftsAndRejectsBlankPatches(){
        val card=IntArray(305*425)
        for(x in 269..278)for(y in 244..256)card[x+305*y]=0xffffff
        val shifted=IntArray(card.size){i->card[(i-305*2+3).coerceAtLeast(0)]}
        val real=SetSymbol.patch(card,0)
        assertTrue(SetSymbol.correlation(SetSymbol.patch(shifted,6),real)>.99f)
        assertEquals(0f,SetSymbol.correlation(FloatArray(34*32),real),0f)
    }
}
