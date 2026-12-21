package com.mtgdeckhand.app

import android.content.Context
import android.os.SystemClock.elapsedRealtime
import android.util.Size
import android.view.MotionEvent
import androidx.camera.core.*
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.view.doOnLayout
import androidx.lifecycle.compose.LocalLifecycleOwner
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.Body
import retrofit2.http.POST
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import retrofit2.Call

private val PRINTING = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}",RegexOption.IGNORE_CASE)
data class Lookup(val embedding: FloatArray, val model: String = MILO, val filters:SetFilter=SetFilter())
data class ResultCard(val cardId: String?, val cardName: String?, val score: Double, val secondaryId: String?)
data class Reply(val match: ResultCard?)
interface Catalog {
    @POST("api/scanner/lookup") fun match(@Body query: Lookup): Call<Reply>
}

internal val catalog by lazy {
    Retrofit.Builder().baseUrl("https://mtgdeckhand.com/")
        .client(OkHttpClient.Builder().callTimeout(4,TimeUnit.SECONDS).build())
        .addConverterFactory(GsonConverterFactory.create()).build().create(Catalog::class.java)
}

data class Frame(val border: List<Point> = emptyList(), val message: String = "Ready",val fps:Int=0)

private class Analyzer(
    private val context: Context,
    private val options:ScanOptions,
    private val update: (Frame) -> Unit,
    private val save: (Scan,android.graphics.Bitmap?) -> Unit
) : ImageAnalysis.Analyzer {
    val worker = Executors.newSingleThreadExecutor()
    private val main = ContextCompat.getMainExecutor(context)
    @Volatile private var closed = false
    @Volatile private var pending: Call<Reply>? = null
    private var engine: Recognition? = null
    private var local:LocalMatch?=null
    private var pixels = IntArray(0)
    private var previous: FloatArray? = null
    private var lastId: String? = null
    private var lostSince = 0L
    private var next = 0L
    private var flipped = false
    private var fpsAt=0L
    private var frames=0
    private var fps=0


    private fun report(frame: Frame) = main.execute { if (!closed) update(frame.copy(fps=fps)) }

    fun prepare() = worker.execute {
        try {
            if(options.local) local=LocalMatch(context.catalogFile(),options.filters)
            engine = Recognition { context.assets.open(it).use { stream -> stream.readBytes() } }
            report(Frame())
        } catch (_: Exception) {
            report(Frame(message = "Scanner unavailable · reopen to retry"))
        }
    }

    override fun analyze(image: ImageProxy) {
        try {
            val model = engine ?: return
            val start = elapsedRealtime()
            if (closed || start < next) return
            if(options.debug){
                if(fpsAt==0L)fpsAt=start
                if(start-fpsAt>=1000){fps=(1000*frames/(start-fpsAt)).toInt();fpsAt=start;frames=0}
                frames++
            }
            next=start+options.interval
            val crop = image.cropRect
            val w = crop.width()
            val h = crop.height()
            if (pixels.size != w*h) pixels = IntArray(w*h)
            val bitmap = image.toBitmap()
            try { bitmap.getPixels(pixels,0,w,crop.left,crop.top,w,h) }
            finally { bitmap.recycle() }

            val corners = model.detect(pixels,w,h,options.corner)
            if (corners.isEmpty()) {
                if (lostSince == 0L) lostSince = start
                if (start - lostSince > 300) { previous = null; lastId = null }
                report(Frame())
                return
            }
            lostSince = 0
            val border = corners.map { Point(it.x/w,it.y/h) }
            val vector = model.embed(pixels,w,h,corners,flipped) ?: return
            val infer = elapsedRealtime() - start
            val similar = previous?.let { old -> vector.indices.sumOf { (vector[it]*old[it]).toDouble() } > .95 } == true
            if (similar) {
                report(Frame(border,"Scanned · move to the next card"))
                next = maxOf(next,elapsedRealtime()+70)
                return
            }
            if (closed) return
            report(Frame(border, "Reading card…"))
            val lookup = elapsedRealtime()
            val hit = if(options.local) requireNotNull(local).match(vector) else {
                val request = catalog.match(Lookup(vector,filters=options.filters))
                pending = request
                val response = request.execute()
                pending = null
                if (!response.isSuccessful) {
                    next = elapsedRealtime()+2000
                    report(Frame(border,"Catalog busy · retrying"))
                    return
                }
                response.body()?.match
            }
            val id = hit?.cardId?.removeSuffix("_back")
            if (hit == null || id == null || !PRINTING.matches(id) || hit.cardName.isNullOrBlank() ||
                hit.score !in options.threshold.toDouble()..1.01 || hit.cardName.equals("Blank Card",true) ||
                hit.secondaryId == "d3e7bc24-c2b0-4be3-b9d9-8a8d23b93bc7") {
                flipped = !flipped
                report(Frame(border,"Looking for a match…"))
                return
            }
            previous = vector
            if (lastId != id) {
                lastId = id
                val scan = Scan(printing=id,name=hit.cardName,score=hit.score,
                    inferenceMs=infer,lookupMs=elapsedRealtime()-lookup)
                val thumbnail=model.thumbnail(pixels,w,h,corners,flipped)?.let{
                    android.graphics.Bitmap.createBitmap(it,160,224,android.graphics.Bitmap.Config.RGB_565)
                }
                main.execute { if (!closed) save(scan,thumbnail) }
            }
            report(Frame(border,"Scanned · move to the next card"))
        } catch (_: java.io.IOException) {
            next = elapsedRealtime()+2000
            report(Frame(message="Check connection · retrying"))
        } catch (_: Exception) {
            next = elapsedRealtime()+1000
            report(Frame(message="Couldn’t read frame · retrying"))
        } finally { image.close() }
    }

    fun stop() {
        closed = true
        pending?.cancel()
        worker.execute { engine?.close() }
        worker.shutdown()
    }
}

@Composable
fun CameraFeed(modifier: Modifier, options:ScanOptions, history:()->Unit, ready: (Camera?) -> Unit, update: (Frame) -> Unit, save: (Scan,android.graphics.Bitmap?) -> Unit) {
    val lifecycle = LocalLifecycleOwner.current
    val context = androidx.compose.ui.platform.LocalContext.current
    val view = remember(context) { PreviewView(context).apply {
        implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        scaleType = PreviewView.ScaleType.FILL_CENTER
    } }
    AndroidView(factory = { view }, modifier = modifier)
    DisposableEffect(view,lifecycle,options) {
        val scanner = Analyzer(context.applicationContext,options,update,save)
        scanner.prepare()
        var disposed = false
        var provider: ProcessCameraProvider? = null
        val preview = Preview.Builder().build()
        val analysis = ImageAnalysis.Builder()
            .setResolutionSelector(ResolutionSelector.Builder().setResolutionStrategy(
                ResolutionStrategy(Size(1280,720), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)
            ).build())
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
            .setOutputImageRotationEnabled(true).build()
        val future = ProcessCameraProvider.getInstance(context)
        future.addListener({
            view.doOnLayout {
                if (disposed) return@doOnLayout
                try {
                    val source = future.get()
                    provider = source
                    val rotation = view.display.rotation
                    preview.targetRotation = rotation
                    analysis.targetRotation = rotation
                    preview.surfaceProvider = view.surfaceProvider
                    analysis.setAnalyzer(scanner.worker, scanner)
                    val group = UseCaseGroup.Builder().addUseCase(preview).addUseCase(analysis)
                        .setViewPort(requireNotNull(view.viewPort)).build()
                    val camera = source.bindToLifecycle(lifecycle,CameraSelector.DEFAULT_BACK_CAMERA,group)
                    ready(camera)
                    var downY=0f
                    val threshold=72*context.resources.displayMetrics.density
                    view.setOnTouchListener { _, e ->
                        if(e.action==MotionEvent.ACTION_DOWN) downY=e.y
                        if(e.action==MotionEvent.ACTION_UP && downY-e.y>threshold) history()
                        else if (e.action == MotionEvent.ACTION_UP && kotlin.math.abs(downY-e.y)<threshold/3) {
                            val focus = view.meteringPointFactory.createPoint(e.x,e.y)
                            camera.cameraControl.startFocusAndMetering(FocusMeteringAction.Builder(focus).build())
                            view.performClick()
                        }
                        true
                    }
                } catch (_: Exception) { update(Frame(message="Couldn’t open rear camera")) }
            }
        },ContextCompat.getMainExecutor(context))
        onDispose {
            disposed = true
            ready(null)
            analysis.clearAnalyzer()
            provider?.unbind(preview,analysis)
            scanner.stop()
        }
    }
}
