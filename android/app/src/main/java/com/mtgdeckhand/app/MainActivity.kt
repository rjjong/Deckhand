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
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest

val Gold = Color(0xFFFFCF70)
val Ink = Color(0xFF131211)
val Glass = Color(0xDE201E1C)
val Mint = Color(0xFF8EE6C0)

class MainActivity : ComponentActivity() {
    private val account by viewModels<AccountModel>()
    override fun onNewIntent(intent:Intent) {
        super.onNewIntent(intent)
        intent.data?.let(account::finishGoogle)
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        intent.data?.let(account::finishGoogle)
        intent.data=null
        coil.Coil.setImageLoader(coil.ImageLoader.Builder(applicationContext)
            .okHttpClient { okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val request = chain.request().newBuilder()
                    .header("User-Agent","DeckhandAndroid/0.9.0 (+https://mtgdeckhand.com)")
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
                Surface(Modifier.fillMaxSize()) { Deckhand() }
            }
        }
    }
}

@Composable
fun Scanner(model: ScanModel, transfer: (List<Scan>) -> Unit) {
    val context = LocalContext.current
    fun permitted() = context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
    var granted by remember { mutableStateOf(permitted()) }
    var requested by rememberSaveable { mutableStateOf(false) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted = it }
    LifecycleResumeEffect(Unit) {
        granted = permitted()
        onPauseOrDispose {}
    }
    val scans by model.scans.collectAsStateWithLifecycle()
    var history by rememberSaveable { mutableStateOf(false) }
    var camera by remember { mutableStateOf<Camera?>(null) }
    var frame by remember { mutableStateOf(Frame(message = "Preparing scanner…")) }
    var latest by remember { mutableStateOf<Scan?>(null) }
    var torch by remember { mutableStateOf(false) }
    LaunchedEffect(model) {
        model.accepted.collectLatest {
            latest = it
            context.getSystemService(Vibrator::class.java)?.vibrate(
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
            if (showLog) HistoryPage(scans, model, transfer)
            else if (!granted) {
                Column(Modifier.fillMaxSize().padding(28.dp), verticalArrangement = Arrangement.Center) {
                    Text("Scan with your camera", style = MaterialTheme.typography.headlineSmall)
                    Spacer(Modifier.height(12.dp))
                    Text("Photos stay on this phone. Deckhand sends a card fingerprint to mtgdeckhand.com for matching.")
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
            } else Box(Modifier.fillMaxSize().background(Color.Black)) {
                CameraFeed(Modifier.fillMaxSize(), { camera = it }, { frame = it }, model::save)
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
                        Surface(shape = RoundedCornerShape(18.dp), color = Glass) { ScanRow(scan) }
                        Spacer(Modifier.height(12.dp))
                    }
                    Surface(shape = RoundedCornerShape(22.dp),color = Glass) {
                        Text(frame.message,Modifier.padding(horizontal=16.dp,vertical=10.dp),fontSize=14.sp)
                    }
                }
            }
        }
        Text("Experimental scanner  ·  CollectorVision", Modifier.align(Alignment.CenterHorizontally)
            .padding(vertical = 10.dp), color=Color.LightGray,fontSize=12.sp)
    }
}

@Composable
private fun ScanRow(scan: Scan, remove: (() -> Unit)? = null) {
    val id = scan.printing
    Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically) {
        AsyncImage(model="https://cards.scryfall.io/small/front/${id[0]}/${id[1]}/$id.jpg",
            contentDescription=null,modifier=Modifier.size(58.dp,81.dp))
        Column(Modifier.weight(1f).padding(horizontal=12.dp)) {
            Text(scan.name,fontWeight=FontWeight.Bold)
            Text("Match %.3f".format(scan.score),color=Mint,fontSize=13.sp)
            Text("${scan.inferenceMs} ms local  ·  ${scan.lookupMs} ms lookup",fontSize=12.sp,color=Color.LightGray)
        }
        if (remove != null) TextButton(onClick = remove) { Text("Remove") }
    }
}

@Composable
private fun HistoryPage(scans: List<Scan>, model: ScanModel, transfer: (List<Scan>) -> Unit) {
    val context = LocalContext.current
    var confirm by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf(setOf<Long>()) }
    val picked = scans.filter { it.id in selected }
    Column(Modifier.fillMaxSize().padding(horizontal=14.dp)) {
        if (scans.isEmpty()) {
            Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center) { Text("No scans yet") }
            return@Column
        }
        Text("Tap scans to select them",color=Color.LightGray,modifier=Modifier.padding(8.dp))
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(8.dp)) {
            items(scans,key={it.id}) { scan ->
                Surface(onClick={ selected = if(scan.id in selected) selected-scan.id else selected+scan.id },shape=RoundedCornerShape(16.dp),color=if(scan.id in selected) Color(0xFF514125) else Glass) {
                    ScanRow(scan) { model.remove(scan) }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(vertical=8.dp),horizontalArrangement=Arrangement.SpaceBetween) {
            TextButton(onClick={confirm=true}) { Text("Clear all") }
            Button(onClick={ transfer(picked.ifEmpty { scans }) }) { Text(if(picked.isEmpty()) "Save all" else "Save ${picked.size}") }
            Button(onClick={
                val list = scans.groupingBy { it.name }.eachCount().entries.joinToString("\n") { "${it.value} ${it.key}" }
                val intent = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,list)
                context.startActivity(Intent.createChooser(intent,"Share card list"))
            }) { Text("Share") }
        }
    }
    if (confirm) AlertDialog(onDismissRequest={confirm=false},title={ Text("Clear scan history?") },
        text={ Text("This removes all scans saved on this device.") },
        confirmButton={ TextButton(onClick={confirm=false; model.clear()}) { Text("Clear") } },
        dismissButton={ TextButton(onClick={confirm=false}) { Text("Cancel") } })
}
