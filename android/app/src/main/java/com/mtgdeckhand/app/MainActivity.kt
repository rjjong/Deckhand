package com.mtgdeckhand.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.viewModels
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.SystemBarStyle
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.compose.animation.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.collectLatest

val Gold = Color(0xFFFFCF70)
val Ink = Color(0xFF131211)
val Glass = Color(0xDE201E1C)
val Mint = Color(0xFF8EE6C0)

class MainActivity : ComponentActivity() {
    private var screen by mutableIntStateOf(0)
    private fun receiveAlert(intent:Intent){
        screen=intent.getIntExtra("screen",0).takeIf{it==1 || it==3}?:0
        intent.removeExtra("screen")
    }
    private val account by viewModels<AccountModel>()
    override fun onNewIntent(intent:Intent) {
        super.onNewIntent(intent)
        receiveAlert(intent)
        intent.data?.let(account::finishGoogle)
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        receiveAlert(intent)
        intent.data?.let(account::finishGoogle)
        intent.data=null
        coil.Coil.setImageLoader(coil.ImageLoader.Builder(applicationContext)
            .okHttpClient { okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val request = chain.request().newBuilder()
                    .header("User-Agent","DeckhandAndroid/0.16.0 (+https://mtgdeckhand.com)")
                    .header("Accept","image/*").build()
                chain.proceed(request)
            }.build() }.build())
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.BLACK)
        )
        setContent {
            MaterialTheme(colorScheme = darkColorScheme(primary = Gold, background = Ink, surface = Ink,
                secondaryContainer = Color(0xFF322B1D), onSecondaryContainer = Gold)) {
                Surface(Modifier.fillMaxSize()) { Deckhand(screen=screen,consumed={screen=0}) }
            }
        }
    }
}

@Composable
fun Scanner(model: ScanModel, owned:Map<String,Int>,destination:String?,reset:()->Unit, transfer: (List<Scan>) -> Unit) {
    val context = LocalContext.current
    var options by remember { mutableStateOf(context.scanOptions()) }
    var settings by remember { mutableStateOf(false) }
    val photos=remember { mutableStateMapOf<Long,android.graphics.Bitmap>() }
    val seen=remember { mutableSetOf<String>() }
    var ignored by remember { mutableStateOf<Scan?>(null) }
    LaunchedEffect(ignored){delay(1400);ignored=null}
    if(settings) ScanSettings(options,{settings=false}){options=it;settings=false}
    fun permitted() = context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
    var granted by remember { mutableStateOf(permitted()) }
    var requested by rememberSaveable { mutableStateOf(false) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted = it }
    LifecycleResumeEffect(Unit) {
        granted = permitted()
        onPauseOrDispose {}
    }
    val scans by model.scans.collectAsStateWithLifecycle()
    var history by remember { mutableStateOf(false) }
    var camera by remember { mutableStateOf<Camera?>(null) }
    var frame by remember { mutableStateOf(Frame(message = "Preparing scanner…")) }
    var latest by remember { mutableStateOf<Scan?>(null) }
    var torch by remember { mutableStateOf(false) }
    LaunchedEffect(model) {
        model.accepted.collectLatest {
            latest = it
            if(options.vibrate) context.getSystemService(Vibrator::class.java)?.vibrate(
                VibrationEffect.createOneShot(85, VibrationEffect.DEFAULT_AMPLITUDE))
            delay(2600)
            latest = null
        }
    }
    BackHandler(history) { history = false }
    Column(Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("DECKHAND", color = Gold, fontSize = 11.sp, letterSpacing = 2.sp)
                Text(if (history) "Scan history" else "Scan cards", fontSize = 23.sp, fontWeight = FontWeight.Bold)
            }
            TextButton(onClick={settings=true;torch=false}){Text("Settings")}
            FilledTonalButton(onClick = { history = !history; latest = null; torch = false }) {
                Text(if (history) "Camera" else "History  ·  ${scans.size}")
            }
        }
        AnimatedContent(history, modifier = Modifier.weight(1f), label = "History",
            transitionSpec = {
                val direction = if (targetState) 1 else -1
                slideInVertically { direction*it } + fadeIn() togetherWith
                    slideOutVertically { -direction*it/3 } + fadeOut()
            }) { showLog ->
            if(settings) Box(Modifier.fillMaxSize())
            else if (showLog) HistoryPage(scans, model, options.debug, photos, owned, destination, reset, {history=false}, transfer)
            else if (!granted) {
                Column(Modifier.fillMaxSize().padding(28.dp), verticalArrangement = Arrangement.Center) {
                    Text("Scan with your camera", style = MaterialTheme.typography.headlineSmall)
                    Spacer(Modifier.height(12.dp))
                    if(options.local) Text("Matching runs on your phone.") else Text("Photos stay on this phone. Deckhand sends a card fingerprint to mtgdeckhand.com for matching.")
                    Spacer(Modifier.height(20.dp))
                    Button(onClick = {
                        if (requested && (context as? ComponentActivity)?.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) == false) {
                            context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:"+context.packageName)))
                        } else {
                            requested = true
                            permission.launch(Manifest.permission.CAMERA)
                        }
                    }) { Text(if (requested) "Enable camera" else "Allow camera") }
                }
            } else Box(Modifier.fillMaxSize().clipToBounds().background(Color.Black)) {
                CameraFeed(Modifier.fillMaxSize(),options, {history=true;latest=null;torch=false}, { camera = it }, { frame = it }) { scan,photo ->
                    if(!seen.add(scan.printing) && options.unique) ignored=scan
                    else {
                        ignored=null
                        model.save(scan){id->
                            if(photo!=null){
                                if(photos.size>=120)photos.keys.minOrNull()?.let{photos.remove(it)}
                                photos[id]=photo
                            }
                        }
                    }
                }
                if(options.debug) Text((if(options.local) "Device" else "Server")+" · ${frame.fps} fps",
                    Modifier.align(Alignment.TopStart).padding(10.dp).background(Glass).padding(8.dp))
                Canvas(Modifier.fillMaxSize()) {
                    val points = frame.border
                    for (i in points.indices) {
                        val a = points[i]
                        val b = points[(i+1)%points.size]
                        drawLine(Mint,Offset(a.x*size.width,a.y*size.height),
                            Offset(b.x*size.width,b.y*size.height),3.dp.toPx())
                    }
                }
                if (camera?.cameraInfo?.hasFlashUnit() == true) {
                    Button(onClick = { torch = !torch; camera?.cameraControl?.enableTorch(torch) },
                        modifier = Modifier.align(Alignment.TopEnd).padding(14.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = if (torch) Gold else Glass,
                            contentColor = if (torch) Ink else Color.White)) {
                        Text(if (torch) "Light on" else "Light off")
                    }
                }
                Column(Modifier.align(Alignment.BottomCenter).padding(14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally) {
                    latest?.let { scan ->
                        Surface(shape = RoundedCornerShape(18.dp), color = Glass) { ScanRow(scan,options.debug,owned=owned[scan.name]?:0) }
                        Spacer(Modifier.height(12.dp))
                    }
                    Surface(shape = RoundedCornerShape(22.dp),color = Glass) {
                        Text(if(ignored!=null) "Already scanned this printing" else frame.message,Modifier.padding(horizontal=16.dp,vertical=10.dp),fontSize=14.sp)
                    }
                }
            }
        }
        Text("Experimental scanner  ·  CollectorVision", Modifier.align(Alignment.CenterHorizontally)
            .padding(vertical = 10.dp), color=Color.LightGray,fontSize=12.sp)
    }
}

@Composable
private fun ScanRow(scan: Scan, debug:Boolean, image:android.graphics.Bitmap?=null, owned:Int?=null, printing: (() -> Unit)? = null) {
    val id = scan.printing
    Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically) {
        if(image!=null)Image(image.asImageBitmap(),"Scanned image",Modifier.size(52.dp,73.dp))
        AsyncImage(model="https://cards.scryfall.io/small/front/${id[0]}/${id[1]}/$id.jpg",
            contentDescription=null,modifier=Modifier.size(58.dp,81.dp))
        Column(Modifier.weight(1f).padding(horizontal=6.dp)) {
            Text(scan.name,fontWeight=FontWeight.Bold)
            if(owned!=null)Text("Owned · $owned",color=Mint,fontSize=12.sp)
            if(debug) Text("Match %.3f".format(scan.score),color=Mint,fontSize=13.sp)
            if(debug) Text("${scan.inferenceMs} ms local  ·  ${scan.lookupMs} ms lookup",fontSize=12.sp,color=Color.LightGray)
        }
        if (printing != null) TextButton(onClick = printing) { Text("Review") }
    }
}

@Composable
private fun HistoryPage(scans: List<Scan>, model: ScanModel, debug:Boolean, photos:Map<Long,android.graphics.Bitmap>, owned:Map<String,Int>, destination:String?,reset:()->Unit, camera:()->Unit, transfer: (List<Scan>) -> Unit) {
    val context = LocalContext.current
    var confirm by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf(setOf<Long>()) }
    var review by remember { mutableStateOf<Scan?>(null) }
    val scope=rememberCoroutineScope()
    review?.let { scan ->
        var printing by remember(scan.id){mutableStateOf(scan.printing)}
        var choose by remember{mutableStateOf(false)}
        AlertDialog(onDismissRequest={review=null},title={Text(scan.name)},text={
            Column(Modifier.verticalScroll(rememberScrollState())){
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    photos[scan.id]?.let{Image(it.asImageBitmap(),"Scanned image",Modifier.weight(1f).aspectRatio(.715f))}
                    AsyncImage(photo(printing,"normal"),"Scryfall printing",Modifier.weight(1f).aspectRatio(.715f))
                }
                TextButton(onClick={choose=true}){Text("Change printing")}
                if(debug)Text("Original match %.3f".format(scan.score))
                Text(destination?.let{"Save to $it"}?:"Choose foil and proxy options when saving.")
            }
        },confirmButton={TextButton(onClick={
            if(printing!=scan.printing)model.correct(scan.copy(printing=printing))
            review=null
        }){Text("Done")}},dismissButton={TextButton(onClick={
            val changed=scan.copy(printing=printing)
            if(changed!=scan)model.correct(changed)
            review=null
            transfer(listOf(changed))
        }){Text(if(destination==null)"Save to…" else "Save")}})
        if(choose)Printings(Copy("",printing,scan.name),{choose=false}){printing=it;choose=false}
    }
    val picked = scans.filter { it.id in selected }
        val scroll=androidx.compose.foundation.lazy.rememberLazyListState()
        val swipe=Modifier.pointerInput(scroll){
            awaitEachGesture {
                var down=0f
                val atTop=!scroll.canScrollBackward
                do{
                    val event=awaitPointerEvent(androidx.compose.ui.input.pointer.PointerEventPass.Initial)
                    val point=event.changes.first()
                    down+=point.position.y-point.previousPosition.y
                }while(event.changes.any{it.pressed})
                if(atTop && down>84.dp.toPx())camera()
            }
        }
    Column(Modifier.fillMaxSize().padding(horizontal=14.dp)) {
        if (scans.isEmpty()) {
            Box(Modifier.fillMaxSize().then(swipe),contentAlignment=Alignment.Center) { Text("No scans yet") }
            return@Column
        }
        if(destination!=null)Row(verticalAlignment=Alignment.CenterVertically){
            Text("Save to $destination",Modifier.weight(1f),maxLines=2,color=Mint)
            TextButton(onClick=reset){Text("Change")}
        }
        val all=picked.size==scans.size
        TextButton(onClick={selected=if(all) emptySet() else scans.map{it.id}.toSet()}){
            Text(if(all) "Deselect all" else "Select all · ${scans.size}")
        }
        LazyColumn(Modifier.weight(1f).then(swipe),state=scroll,verticalArrangement=Arrangement.spacedBy(8.dp)) {
            items(scans,key={it.id}) { scan ->
                Surface(onClick={ selected = if(scan.id in selected) selected-scan.id else selected+scan.id },shape=RoundedCornerShape(16.dp),color=if(scan.id in selected) Color(0xFF514125) else Glass) {
                    ScanRow(scan,debug,photos[scan.id],owned[scan.name]?:0) { review=scan }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(vertical=8.dp),horizontalArrangement=Arrangement.SpaceBetween) {
            TextButton(enabled=picked.isNotEmpty(),onClick={confirm=true}) { Text("Remove") }
            Button(enabled=picked.isNotEmpty(),onClick={ transfer(picked) }) { Text("Save ${picked.size}") }
            Button(onClick={
                val list = picked.ifEmpty { scans }.groupingBy { it.name }.eachCount().entries.joinToString("\n") { "${it.value} ${it.key}" }
                val intent = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,list)
                context.startActivity(Intent.createChooser(intent,"Share card list"))
            }) { Text("Share") }
        }
    }
    if (confirm) AlertDialog(onDismissRequest={confirm=false},title={ Text("Remove selected scans?") },
        text={ Text("Remove ${picked.size} from history on this device?") },
        confirmButton={ TextButton(onClick={confirm=false; scope.launch{model.consume(picked)}; selected=emptySet()}) { Text("Remove") } },
        dismissButton={ TextButton(onClick={confirm=false}) { Text("Cancel") } })
}
