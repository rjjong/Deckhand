package com.mtgdeckhand.app

import android.content.Context
import android.graphics.Bitmap
import android.os.SystemClock.elapsedRealtime
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.compose.runtime.*
import androidx.core.content.ContextCompat
import kotlinx.coroutines.*
import java.util.concurrent.Executors

internal data class PocketHit(
    val index:Int, val scan:Scan, val photo:Bitmap, val candidates:List<ResultCard>,
    val symbol:FloatArray?, val flipped:Boolean, val uncertain:Boolean
)

internal class BinderSession {
    var outlines by mutableStateOf<Map<Int,List<Point>>>(emptyMap())
    var hits by mutableStateOf<List<PocketHit>>(emptyList())
    var status by mutableStateOf("Preparing scanner…")
    var failure by mutableStateOf(false)
    var reading by mutableStateOf(emptySet<Int>())
    var debug by mutableStateOf("")
    var guidance by mutableStateOf("")
    @Volatile var page=0

    fun next(){
        outlines=emptyMap()
        hits=emptyList()
        reading=emptySet()
        debug=""
        guidance=""
        page++
    }

}

private data class Work(val ticket:PocketTracker.Ticket,val crop:Crop,val pixels:IntArray,
                        val flip:Boolean,val card:CardRegion,val pass:Int)
private data class Embedded(val work:Work,val corners:List<Point>,val bends:List<Point>?,
                            val vector:FloatArray,val ms:Long,val fallback:Boolean)

/** Time the actual camera and inference executors on this device. Never queue a
 * second batch behind a slow one. Recheck moving pages on every sample. */
internal class BinderTiming {
    private fun smooth(old:Long,ms:Long)=if(old==0L)ms else (3*old+ms+2)/4
    private var detectMs=0L
    private var cropMs=0L
    private var batchMs=0L
    private var lookupMs=0L
    fun detection(ms:Long){detectMs=smooth(detectMs,ms)}
    fun crop(ms:Long){cropMs=smooth(cropMs,ms)}
    fun inference(ms:Long,lookup:Long){
        batchMs=smooth(batchMs,ms)
        lookupMs=smooth(lookupMs,lookup)
    }
    // When computation is cheap, look for newly exposed pockets more often.
    val reuseMs get()=(detectMs*4+batchMs/2).coerceIn(120L,300L)
    // On a slow device leave processing time for inference and the preview.
    // If the user set a longer scan interval we always respect that.
    fun interval(requested:Int,busy:Boolean):Long {
        val budget=if(busy)(2*detectMs+cropMs).coerceIn(40L,160L) else 40L
        return maxOf(budget,requested.toLong())
    }
    fun report()="Find $detectMs · Crop $cropMs · Match $batchMs (lookup $lookupMs) ms"
}

/** Sampling stays responsive while the previous batch is being identified.
 * The only data retained past ImageProxy.close() are up to three owned RGB crops. */
internal class BinderAnalyzer(
    private val context:Context, private val options:ScanOptions, private val session:BinderSession
):ImageAnalysis.Analyzer {
    val worker=Executors.newSingleThreadExecutor()
    private val main=ContextCompat.getMainExecutor(context)
    private val inference=Executors.newSingleThreadExecutor()
    private val downloads=CoroutineScope(SupervisorJob()+Dispatchers.IO)
    @Volatile private var closed=false
    @Volatile private var ready=false
    private var engine:Recognition?=null
    private lateinit var local:LocalMatch

    // Confined to worker. Buffers belong to inference only while busy is true.
    private val buffers=Array(3){IntArray(0)}
    private var busy=false
    private var nextSample=0L
    private var currentPage=-1
    private val detector=CardDetector()
    private var tracker=PocketTracker()
    private val timing=BinderTiming()
    private var regions=emptyMap<Int,CardRegion>()
    private var detectedAt=0L
    private var pageStart=0L
    private var firstMs=-1L
    private var bestCount=0
    private var bestMs=0L
    private var outlines=emptyMap<Int,List<Point>>()
    private val results=arrayOfNulls<PocketHit>(PocketTracker.LIMIT)
    private val pending=arrayOfNulls<PocketHit>(PocketTracker.LIMIT)

    private fun status(text:String,failure:Boolean=false) = main.execute {
        if(!closed && !session.failure){
            session.status=text
            session.failure=failure
        }
    }

    fun prepare() {
        downloads.launch {
            try {
                val file=context.catalogFile()
                fun open()=context.localScanner(options.filters)
                val existing=if(file.isFile)runCatching { open() }.getOrNull() else null
                local=existing ?: run {
                    status("Getting offline catalog…")
                    var last=-1
                    refreshScanner(context){
                        if(it!=last)status("Downloading catalog · $it%")
                        last=it
                    }
                    open()
                }
                ensureActive()
                if(!closed)inference.execute {
                    if(closed)return@execute
                    try{
                        engine=Recognition{context.assets.open(it).use { input->input.readBytes() }}
                        ready=true
                        status("Ready")
                    }catch(_:Exception){status("Couldn’t load recognition models",true)}
                }
            }catch(e:CancellationException){throw e}
            catch(_:Exception){status("Offline catalog unavailable. Check your connection.",true)}
        }
    }

    private fun publish(reading:Set<Int>?=null,debug:String?=null) {
        val page=currentPage
        val positions=outlines
        val snapshot=positions.keys.mapNotNull{results[it]}
        val hint=when{
            positions.any{(id,points)->results[id]==null && tracker.needsSpace(id) &&
                points.any{it.x<.01f || it.y<.01f || it.x>.99f || it.y>.99f}}->"Move back to include card edges"
            positions.keys.any{results[it]==null && tracker.needsTilt(it)}->"Tilt slightly to reduce glare"
            else->""
        }
        main.execute {
            if(!closed && session.page==page){
                session.outlines=positions
                session.hits=snapshot
                session.guidance=hint
                if(reading!=null)session.reading=reading
                if(debug!=null)session.debug=debug
            }
        }
    }

    override fun analyze(image:ImageProxy) {
        try {
            if(closed || !ready || elapsedRealtime()<nextSample)return
            val rect=image.cropRect
            fun plane(i:Int)=image.planes[i].let{BinderImage.Plane(it.buffer,it.rowStride,it.pixelStride)}
            val frame=BinderImage(Crop(rect.left,rect.top,rect.width(),rect.height()),
                image.imageInfo.rotationDegrees,plane(0),plane(1),plane(2))
            process(frame)
        }catch(_:Exception){status("Couldn’t read camera image",true)}
        finally{image.close()}
    }

    internal fun process(frame:BinderImage){
        val now=elapsedRealtime()
        nextSample=now+timing.interval(options.interval,busy)
        if(currentPage!=session.page){
            currentPage=session.page
            tracker=PocketTracker()
            regions=emptyMap()
            pageStart=0L
            firstMs=-1L
            bestCount=0
            results.fill(null)
            pending.fill(null)
        }
        if(now-detectedAt>=timing.reuseMs || !tracker.follow(regions,frame::sample)){
            regions=tracker.update(detector.locate(frame),frame::sample){id->
                results[id]=null
                pending[id]=null
            }
            outlines=regions.mapValues{(_,card)->
                card.corners.map{Point(it.x/frame.width,it.y/frame.height)}
            }
            detectedAt=now
            timing.detection(elapsedRealtime()-now)
            if(pageStart==0L && regions.isNotEmpty())pageStart=now
        }else if(busy)return
        val tickets=if(busy)emptyList() else tracker.nextBatch(now)
        publish(if(busy)null else tickets.map{it.index}.toSet())
        if(tickets.isEmpty())return
        val cropStart=elapsedRealtime()
        val work=tickets.mapIndexed { i,ticket->
            val card=regions.getValue(ticket.index)
            // Tight corners and reflections can confuse the model. Vary the
            // surrounding border on retries while keeping the score cutoff.
            val candidate=pending[ticket.index]
            val attempt=if(candidate==null)ticket.attempt else ticket.attempt-1
            val pass=if(candidate!=null && candidate.scan.score>=.68)2 else attempt/2%5
            val padding=when(pass){
                0->if(card.inferred).31f else .21f
                1->.31f
                3->.08f
                else->.14f
            }
            val cell=card.crop(frame.width,frame.height,padding)
            val count=cell.width*cell.height
            if(buffers[i].size<count)buffers[i]=IntArray(count)
            frame.read(cell,buffers[i])
            Work(ticket,cell,buffers[i],candidate?.flipped ?: (attempt%2==1),card,pass)
        }
        val started=elapsedRealtime()
        timing.crop(started-cropStart)
        val page=currentPage
        busy=true
        inference.execute {
            var lookupMs=0L
            val matches=try { recognize(work){lookupMs=it} }
            catch(_:Exception) {
                status("Couldn’t read these pockets",true)
                emptyMap()
            }
            val cost=elapsedRealtime()-started
            postToWorker {
                busy=false
                if(closed || page!=session.page || page!=currentPage)return@postToWorker
                timing.inference(cost,lookupMs)
                for(ticket in tickets){
                    val i=ticket.index
                    val hit=matches[i]
                    val old=pending[i]
                    // Weak matches need corroboration before an automatic save.
                    val repeated=old?.takeIf{it.scan.name==hit?.scan?.name}
                    val ambiguous=hit!=null && hit.scan.score<.80 && hit.candidates.drop(1).any{hit.scan.score-it.score<.08}
                    val winner=when{
                        repeated!=null && hit!=null->if(repeated.scan.score>hit.scan.score)repeated else hit
                        old!=null && old.scan.score>=.68 && hit==null->old
                        hit!=null && hit.scan.score>=.68 && (!ambiguous || ticket.attempt>=2)->hit
                        else->null
                    }
                    val previous=results[i]
                    val chosen=if(previous!=null && (winner==null || winner.scan.name!=previous.scan.name ||
                            previous.scan.score>=winner.scan.score))previous else winner
                    if(tracker.accept(ticket,elapsedRealtime(),hit!=null,chosen!=null,chosen?.uncertain==true)){
                        results[i]=chosen
                        pending[i]=if(chosen!=null)null else hit
                    }
                }
                val debug=if(options.debug) {
                    val hit=matches.values.firstOrNull()
                    val detail=if(hit==null)"" else " · %.2f".format(hit.scan.score)
                    val count=outlines.keys.count{results[it]!=null}
                    if(count>bestCount){
                        bestCount=count
                        bestMs=elapsedRealtime()-pageStart
                        if(firstMs<0)firstMs=bestMs
                    }
                    val elapsed=if(firstMs<0)"" else "\nFirst ${firstMs} ms · $bestCount cards ${bestMs} ms"
                    "Device · $count/${outlines.size}$detail\n${timing.report()}$elapsed"
                }else null
                publish(emptySet(),debug)
            }
        }
    }

    @Synchronized private fun postToWorker(block:()->Unit){
        if(!closed)worker.execute(block)
    }

    private fun recognize(work:List<Work>,measuredLookup:(Long)->Unit):Map<Int,PocketHit>{
        val model=engine?:return emptyMap()
        val inputs=work.mapNotNull { item->
            if(closed)return emptyMap()
            val start=elapsedRealtime()
            val w=item.crop.width
            val h=item.crop.height
            // Refine from the original pixels. If the single-card detector picked an
            // illustration or a neighbor, use the page detector's actual quadrilateral.
            val refine=item.pass==1 || item.pass==3
            if(refine)reduceGlare(item.pixels,w,h)
            val detected=if(item.pass==4)emptyList() else model.detect(item.pixels,w,h,options.corner)
            val ref=item.card.relativeTo(item.crop)
            val tolerance=if(item.card.inferred || item.ticket.attempt>=2).36f else .27f
            val fallback=detected.size!=4 || detected.any { p->
                ref.none { it.distance(p)<item.card.width*tolerance }
            }
            val initial=if(fallback)ref else detected
            val surface=if(refine)CardSurface.fit(item.pixels,w,h,initial) else null
            val points=surface?.corners?:initial
            val vector=model.embed(item.pixels,w,h,points,item.flip,surface?.bends)?:return@mapNotNull null
            Embedded(item,points,surface?.bends,vector,elapsedRealtime()-start,fallback)
        }
        if(inputs.isEmpty() || closed)return emptyMap()
        val start=elapsedRealtime()
        val hits=local.candidates(inputs.map{it.vector})
        val lookup=elapsedRealtime()-start
        measuredLookup(lookup)
        return buildMap {
            for((i,input) in inputs.withIndex()){
                val top=hits[i].firstOrNull()?.takeIf{it.valid(options.threshold)}?:continue
                val id=top.cardId!!.removeSuffix("_back")
                val scan=Scan(printing=id,name=top.cardName!!,score=top.score,inferenceMs=input.ms,lookupMs=lookup)
                val candidates=hits[i].filter{it.valid(0f) && it.cardName==top.cardName}
                    .distinctBy{it.cardId?.removeSuffix("_back")}
                val (ticket,cell,pixels,flipped)=input.work
                val thumb=model.thumbnail(pixels,cell.width,cell.height,input.corners,flipped,input.bends)?:continue
                val photo=Bitmap.createBitmap(thumb,160,224,Bitmap.Config.RGB_565)
                val symbol=if(candidates.size>1)model.symbol(pixels,cell.width,cell.height,input.corners,flipped,input.bends) else null
                val uncertain=input.fallback || input.work.card.inferred || top.score<.82 ||
                    hits[i].drop(1).any{top.score-it.score<.10}
                put(ticket.index,PocketHit(ticket.index,scan,photo,candidates,symbol,flipped,uncertain))
            }
        }
    }

    @Synchronized fun stop(){
        closed=true
        downloads.cancel()
        worker.execute {
            inference.execute { engine?.close() }
            inference.shutdown()
        }
        worker.shutdown()
    }
}
