package com.mtgdeckhand.app

import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.os.SystemClock.elapsedRealtime
import android.view.accessibility.AccessibilityNodeInfo
import android.content.Intent
import android.view.TextureView
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.test.platform.app.InstrumentationRegistry
import androidx.room.Room
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.nio.ByteBuffer

class BinderScannerTest {
    private fun bounds(name:String):Rect {
        val ui=InstrumentationRegistry.getInstrumentation().uiAutomation
        fun find(node:AccessibilityNodeInfo?):Rect? {
            if(node==null)return null
            if(node.text?.toString()==name || node.contentDescription?.toString()==name)
                return Rect().also{node.getBoundsInScreen(it)}
            return (0 until node.childCount).firstNotNullOfOrNull{find(node.getChild(it))}
        }
        val until=System.currentTimeMillis()+8000
        while(System.currentTimeMillis()<until){
            find(ui.rootInActiveWindow)?.let{return it}
            Thread.sleep(100)
        }
        error("Missing $name")
    }

    @Test fun fullScreenScannerFrostsOnlyTheTitleAndKeepsControlsClear(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        val edge=java.util.concurrent.atomic.AtomicInteger()
        lateinit var preview:TextureView
        try {
            inst.runOnMainSync{
                activity.enableEdgeToEdge()
                activity.setContent{GuildTheme{
                    ScannerFrame(false,"Example deck",{},{}){inset->
                        edge.set(with(LocalDensity.current){inset.roundToPx()})
                        Box(Modifier.fillMaxSize()){
                            // CameraX COMPATIBLE uses a TextureView. Draw a test frame
                            // into the same kind of surface without camera permission.
                            AndroidView(factory={TextureView(it).also{v->preview=v}},modifier=Modifier.fillMaxSize())
                            ScannerTopControls(null,0,false,emptyMap(),false,{},{},inset=inset)
                            Box(Modifier.align(Alignment.BottomCenter).pageInsets().padding(8.dp)){
                                ScannerSwitch(false){}
                            }
                        }
                    }
                }}
            }
            val history=bounds("Scan history")
            assertTrue(bounds("Scanner settings").bottom<=edge.get())
            assertTrue(bounds("Example deck").bottom<=edge.get())
            assertTrue(history.top>=edge.get())
            assertTrue(history.bottom<bounds("Flashlight").top)
            inst.runOnMainSync{
                val location=IntArray(2)
                preview.getLocationInWindow(location)
                assertArrayEquals(intArrayOf(0,0),location)
                assertEquals(activity.window.decorView.height,preview.height)
                assertEquals(activity.window.decorView.width,preview.width)
                val canvas=requireNotNull(preview.lockCanvas())
                try {
                    val paint=Paint()
                    for(x in 0 until canvas.width step 10){
                        paint.color=if(x<canvas.width/3 || (x<2*canvas.width/3 && x%20==0))Color.RED else Color.BLUE
                        canvas.drawRect(x.toFloat(),0f,x+10f,canvas.height.toFloat(),paint)
                    }
                }finally{preview.unlockCanvasAndPost(canvas)}
            }
            inst.waitForIdleSync()
            Thread.sleep(500)
            val shot=inst.uiAutomation.takeScreenshot()
            try{
                val w=shot.width
                val y=edge.get()-4
                fun red(x:Int,row:Int)=Color.red(shot.getPixel(x,row))
                fun stripes(row:Int):Int{
                    val values=(w*4/10..w*6/10).map{red(it,row)}
                    return values.max()-values.min()
                }
                assertTrue("The camera should remain sharp",stripes(shot.height/2)>205)
                if(supportsBlur){
                    assertTrue("Camera colors should show behind the title",red(w/5,y)-red(w*4/5,y) in 60..145)
                    assertTrue("Only the header should soften the stripes",stripes(y)<26)
                }
                assertTrue(bounds("Multiple").bottom<shot.height)
            }finally{shot.recycle()}
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun duplicateNoticeAboveLastScan(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        val scan=Scan(5,"0000419b-0bba-4488-8f7a-6194544ce91e","Island",.96,15,2)
        val message="Already scanned this printing"
        try{
            inst.runOnMainSync{activity.setContent{GuildTheme{
                ScannerTopControls(scan,1,false,emptyMap(),false,{},{},notice=message)
            }}}
            val notice=bounds(message)
            val history=bounds("Scan history")
            assertTrue(notice.right<=history.left)
            assertTrue(notice.top<history.bottom)
            assertTrue(notice.bottom<=bounds(scan.name).top)
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    // Optional local replay. Fixtures live only in the debug application's cache.
    @Test fun replaySamePageAtSeveralAngles(){
        assumeTrue(InstrumentationRegistry.getArguments().getString("binderAngles")=="true")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val folder=context.cacheDir.resolve("binder-angles")
        val expected=folder.resolve("expected.txt").readLines().sorted()
        val session=BinderSession()
        val analyzer=BinderAnalyzer(context,ScanOptions(debug=true),session)
        val page=BinderPage()
        val seen=mutableSetOf<String>()
        val db=Room.inMemoryDatabaseBuilder(context,ScannerDb::class.java).build()
        try{
            analyzer.prepare()
            val until=System.currentTimeMillis()+180000
            while(session.status!="Ready" && !session.failure && System.currentTimeMillis()<until)Thread.sleep(100)
            assertEquals("Ready",session.status)
            val frames=folder.listFiles()!!.filter{it.extension=="jpg"}.sorted()
            assertTrue(frames.size>=2)
            val benchmark=InstrumentationRegistry.getArguments().getString("benchmark")=="true"
            val prints=folder.resolve("prints.txt").takeIf{it.isFile}?.readLines().orEmpty().toSet()
            val timings=mutableListOf<Long>()
            val inferences=mutableListOf<Long>()
            val lookups=mutableListOf<Long>()
            for((index,file) in frames.withIndex()){
                val src=BitmapFactory.decodeFile(file.path)
                val h=1920
                val w=(src.width.toFloat()/src.height*h/2).toInt()*2
                val photo=android.graphics.Bitmap.createScaledBitmap(src,w,h,true)
                if(photo!==src)src.recycle()
                val pixels=IntArray(w*h)
                photo.getPixels(pixels,0,w,0,0,w,h)
                photo.recycle()
                val y=ByteArray(w*h)
                val u=ByteArray(w*h/4)
                val v=ByteArray(w*h/4)
                for(i in pixels.indices){
                    val r=pixels[i] shr 16 and 255
                    val g=pixels[i] shr 8 and 255
                    val b=pixels[i] and 255
                    y[i]=(16+((66*r+129*g+25*b) shr 8)).toByte()
                    val j=i/w/2*(w/2)+i%w/2
                    u[j]=(128+((-38*r-74*g+112*b) shr 8)).toByte()
                    v[j]=(128+((112*r-94*g-18*b) shr 8)).toByte()
                }
                val frame=BinderImage(Crop(0,0,w,h),0,BinderImage.Plane(ByteBuffer.wrap(y),w,1),
                    BinderImage.Plane(ByteBuffer.wrap(u),w/2,1),BinderImage.Plane(ByteBuffer.wrap(v),w/2,1))
                if(benchmark)InstrumentationRegistry.getInstrumentation().runOnMainSync{session.next()}
                val start=elapsedRealtime()
                var first=-1L
                var almost=-1L
                var complete=-1L
                repeat(if(benchmark)48 else 32){
                    val tick=elapsedRealtime()
                    analyzer.worker.submit{analyzer.process(frame)}.get()
                    timings.add(elapsedRealtime()-tick)
                    Thread.sleep((100-(elapsedRealtime()-tick)).coerceAtLeast(1))
                    val elapsed=elapsedRealtime()-start
                    if(first<0 && session.hits.isNotEmpty())first=elapsed
                    if(almost<0 && session.hits.size>=expected.size-1)almost=elapsed
                    if(complete<0 && session.hits.size>=expected.size)complete=elapsed
                    page.add(session.hits.map{it.scan},false,seen,{scans,done->
                        done(runBlocking{ db.history().addPage(scans.reversed()).reversed() })
                    },{_,_->})
                    val hits=session.hits
                    page.improve(hits.map{it.scan},false,seen,{i->
                        hits[i].candidates.drop(1).none{hits[i].scan.score-it.score<.06}
                    },{old,new,done->
                        done(runBlocking{db.history().improve(old.id,old.printing,new.printing,new.score,new.inferenceMs,new.lookupMs)}==1)
                    },{_,_->})
                }
                val scans=session.hits.map{it.scan}
                if(scans.isNotEmpty()){
                    assertTrue(session.debug.contains("First "))
                    assertTrue(session.debug.contains("lookup"))
                }
                inferences.addAll(scans.map{it.inferenceMs})
                lookups.addAll(scans.map{it.lookupMs})
                val exact=scans.count{it.printing in prints}
                android.util.Log.i("BinderReplay","angle $index: ${scans.size} visible, ${page.count} saved, $exact exact, ms to first/near/full=$first/$almost/$complete")
            }
            fun median(values:List<Long>)=values.sorted().getOrNull(values.size/2)
            android.util.Log.i("BinderReplay","medians ms: detect+crop=${median(timings)}, infer/card=${median(inferences)}, lookup/batch=${median(lookups)}")
            val history=runBlocking{db.history().observe().first()}
            assertEquals(expected,history.map{it.name}.sorted())
            if(prints.isNotEmpty())assertEquals(prints.sorted(),history.map{it.printing}.sorted())
        }finally{
            analyzer.stop()
            db.close()
        }
    }

    @Test fun livePageWithCopiesAndEmptyPockets() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("fullCatalog")=="true")
        val inst=InstrumentationRegistry.getInstrumentation()
        val context=inst.targetContext
        val image=inst.context.assets.open("mtg-sample.jpg").use { BitmapFactory.decodeStream(it) }
        val w=960
        val h=1800
        val y=ByteArray(w*h){32}
        val u=ByteArray(w*h/4){128.toByte()}
        val v=u.copyOf()
        val session=BinderSession()
        // Optional external test fixtures, supplied to the debug app's cache only.
        val full=InstrumentationRegistry.getArguments().getString("binderSamples")=="true"
        val expected=if(full)(0..8).toList() else listOf(0,1,3,4,5,7,8)
        // Place the supplied Scrying Glass photograph into seven pockets. The last is inverted.
        for(index in expected){
            val source=if(full)requireNotNull(BitmapFactory.decodeFile(
                context.cacheDir.resolve("binder-test-$index.jpg").path)) else image
            for(row in 0 until 380)for(col in 0 until 272){
                val x=38+index%3*295+col
                val j=173+index/3*414+row
                val sx=(if(index==8)271-col else col)/272f
                val sy=(if(index==8)379-row else row)/380f
                val rgb=if(full)source.getPixel((sx*source.width).toInt(),(sy*source.height).toInt())
                    else image.getPixel(((.296f+.377f*sx)*image.width).toInt(),((.106f+.72f*sy)*image.height).toInt())
                val r=rgb shr 16 and 255
                val g=rgb shr 8 and 255
                val b=rgb and 255
                y[j*w+x]=(16+((66*r+129*g+25*b) shr 8)).toByte()
                u[j/2*w/2+x/2]=(128+((-38*r-74*g+112*b) shr 8)).toByte()
                v[j/2*w/2+x/2]=(128+((112*r-94*g-18*b) shr 8)).toByte()
            }
        }
        val frame=BinderImage(Crop(0,0,w,h),0,BinderImage.Plane(ByteBuffer.wrap(y),w,1),
            BinderImage.Plane(ByteBuffer.wrap(u),w/2,1),BinderImage.Plane(ByteBuffer.wrap(v),w/2,1))
        val analyzer=BinderAnalyzer(context,ScanOptions(),session)
        val db=Room.inMemoryDatabaseBuilder(context,ScannerDb::class.java).build()
        try{
            analyzer.prepare()
            val until=System.currentTimeMillis()+180000
            while(session.status!="Ready" && !session.failure && System.currentTimeMillis()<until)Thread.sleep(100)
            assertEquals("Ready",session.status)
            val deadline=System.currentTimeMillis()+12000
            while(session.hits.size<expected.size && System.currentTimeMillis()<deadline){
                analyzer.worker.submit{analyzer.process(frame)}.get()
                Thread.sleep(100)
            }
            val hits=session.hits
            assertEquals(hits.map{it.scan.name}.toString(),expected.size,hits.size)
            assertEquals(expected.size,hits.map{it.index}.distinct().size)
            val page=BinderPage()
            val seen=mutableSetOf<String>()
            fun save(count:Int,unique:Boolean=false){
                page.add(hits.take(count).map{it.scan},unique,seen,{scans,done->
                    done(runBlocking{ db.history().addPage(scans.reversed()).reversed() })
                },{_,_->})
            }
            save(3)
            save(hits.size)
            save(hits.size)
            assertEquals(expected.size,page.count)
            assertEquals(expected.size,runBlocking{db.history().observe().first().size})
            if(full){
                assertEquals(listOf("Sol Ring","Lightning Bolt","Llanowar Elves","Swords to Plowshares",
                    "Counterspell","Swamp","Arcane Signet","Scrying Glass","Delver of Secrets"),
                    hits.map{it.scan.name.substringBefore(" // ")})
                val activity=inst.startActivitySync(Intent(context,MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
                try {
                    inst.runOnMainSync {
                        activity.setContent { GuildTheme {
                            BinderActions(session,page){}
                        } }
                    }
                    bounds("9 saved to history")
                    inst.runOnMainSync {
                        activity.setContent { GuildTheme {
                            ScannerTopControls(hits.first().scan,9,false,emptyMap(),false,{},{})
                        } }
                    }
                    val history=bounds("Scan history")
                    val flash=bounds("Flashlight")
                    val recognized=bounds("Sol Ring")
                    assertEquals(history.centerX(),flash.centerX())
                    assertTrue(history.bottom<=flash.top)
                    assertTrue(recognized.right<=history.left && recognized.bottom<=flash.bottom)
                }finally {inst.runOnMainSync{activity.finish()}}
            }else{
                assertTrue(hits.map{it.scan.name}.toString(),hits.all{it.scan.name=="Scrying Glass"})
                page.next()
                save(hits.size,true)
                assertEquals(0,page.count)
                seen.clear()
                save(hits.size,true)
                assertEquals(1,page.count)
            }
            inst.runOnMainSync {session.next()}
            analyzer.worker.submit{analyzer.process(frame)}.get()
            assertTrue(session.hits.isEmpty())
            if(full){
                // Vary perspective and card size within a second page, without
                // restarting the analyzer or telling it the number of columns.
                val cards=List(9){id->
                    val original=BitmapFactory.decodeFile(context.cacheDir.resolve("binder-test-$id.jpg").path)
                    val reduced=android.graphics.Bitmap.createScaledBitmap(original,168,235,true)
                    IntArray(168*235).also { reduced.getPixels(it,0,168,0,0,168,235) }
                }
                y.fill(32)
                u.fill(128.toByte())
                v.fill(128.toByte())
                for(j in 0 until h)for(i in 0 until w){
                    val x=i-460
                    val z=j-830
                    val along=z*.99-x*.14
                    val scale=1/(1-along*.15/h)
                    val col=(x*.99+z*.14)*scale+380
                    val row=along*scale+388
                    if(col !in 0.0..<760.0 || row !in 0.0..<777.0)continue
                    val sx=col.toInt()%190-11
                    val sy=row.toInt()%259-12
                    if(sx !in 0..167 || sy !in 0..234)continue
                    val id=row.toInt()/259*4+col.toInt()/190
                    val pixel=cards[id%9][sy*168+sx]
                    val r=pixel shr 16 and 255
                    val g=pixel shr 8 and 255
                    val b=pixel and 255
                    y[j*w+i]=(16+((66*r+129*g+25*b) shr 8)).toByte()
                    u[j/2*w/2+i/2]=(128+((-38*r-74*g+112*b) shr 8)).toByte()
                    v[j/2*w/2+i/2]=(128+((112*r-94*g-18*b) shr 8)).toByte()
                }
                val finish=System.currentTimeMillis()+18000
                while(session.hits.size<12 && System.currentTimeMillis()<finish){
                    analyzer.worker.submit{analyzer.process(frame)}.get()
                    Thread.sleep(100)
                }
                assertEquals(List(12){hits[it%9].scan.name},session.hits.map{it.scan.name})
            }
        }finally{
            analyzer.stop()
            db.close()
        }
    }
}
