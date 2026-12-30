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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Settings
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.collectLatest

class MainActivity : ComponentActivity() {
    private var sharedId by mutableStateOf<String?>(null)
    private var webLink by mutableStateOf<LinkDestination?>(null)
    private val pendingInvite by lazy { getSharedPreferences("pending-playgroup",MODE_PRIVATE) }
    private fun forgetInvite(){ pendingInvite.edit().remove("invite").apply() }
    private fun receiveLink(intent:Intent){
        val uri=intent.data?:return
        intent.data=null
        if(uri.scheme=="com.mtgdeckhand.app.preview"){account.finishGoogle(uri);return}
        if(!uri.isDeckhandLink())return
        if(uri.browserOnly()){
            try{openDeckhandBrowser(uri.buildUpon().scheme("https").build())}
            catch(_:android.content.ActivityNotFoundException){
                android.widget.Toast.makeText(this,"A browser is required for this link.",android.widget.Toast.LENGTH_LONG).show()
            }
            return
        }
        val link=uri.deckhandDestination()
        sharedId=link.shared
        webLink=link.takeIf{it.page!=null}
        // Google sign-in may return to a new process. Keep only the validated ID.
        val invite=link.shared?.removePrefix("invite:")?.takeIf{it.isPlaygroupInvite()}
        pendingInvite.edit().putString("invite",invite).apply()
        tradeRequest=link.trade
    }
    private var tradeRequest by mutableStateOf<String?>(null)
    private var screen by mutableIntStateOf(0)
    private var updateRequest by mutableIntStateOf(0)
    private fun receiveAlert(intent:Intent){
        if(intent.getBooleanExtra("update",false))updateRequest++
        intent.removeExtra("update")
        screen=intent.getIntExtra("screen",0).takeIf{it==1 || it==3 || it==7}?:0
        intent.removeExtra("screen")
        intent.getStringExtra("tradeRequest")?.takeIf{it.matches(Regex("[a-f0-9-]{36}"))}?.let{tradeRequest=it}
        intent.removeExtra("tradeRequest")
        val token=intent.getStringExtra("commentEvent")
        intent.removeExtra("commentEvent")
        if(token!=null && token.matches(Regex("[a-f0-9]{24}")))sharedId="comment:$token"
    }
    private val account by viewModels<AccountModel>()
    override fun onSaveInstanceState(outState:Bundle){
        outState.putString("deckLink",sharedId)
        super.onSaveInstanceState(outState)
    }
    override fun onNewIntent(intent:Intent) {
        super.onNewIntent(intent)
        receiveAlert(intent)
        receiveLink(intent)
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        sharedId=savedInstanceState?.getString("deckLink") ?: pendingInvite.getString("invite",null)
            ?.takeIf{it.isPlaygroupInvite()}?.let{"invite:$it"}
        receiveAlert(intent)
        receiveLink(intent)
        coil.Coil.setImageLoader(coil.ImageLoader.Builder(applicationContext)
            .okHttpClient { okhttp3.OkHttpClient.Builder().addInterceptor { chain ->
                val request = chain.request().newBuilder()
                    .header("User-Agent","DeckhandAndroid/${BuildConfig.VERSION_NAME} (+https://mtgdeckhand.com)")
                    .header("Accept","image/*").build()
                chain.proceed(request)
            }.build() }.build())
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.BLACK)
        )
        if(android.os.Build.VERSION.SDK_INT>=29)window.isStatusBarContrastEnforced=false
        setContent {
            GuildTheme {
                UpdatePrompt(updateRequest)
                LaunchedEffect(sharedId,account.active){
                    if(account.active && sharedId?.startsWith("invite:")==true)forgetInvite()
                }
                Surface(Modifier.fillMaxSize()) {
                    Deckhand(webPage=webLink?.page,importText=webLink?.importText,consumePage={webLink=null},
                        screen=screen,tradeRequest=tradeRequest,consumeTrade={tradeRequest=null},consumed={screen=0},
                        sharedId=sharedId,dismissShare={sharedId=null;forgetInvite()},openComment={sharedId="comment:$it"})
                }
            }
        }
    }
}

@Composable
fun Scanner(model: ScanTarget, owned:Map<String,Int>,destination:String?, transfer: (List<Scan>) -> Unit) {
    val context = LocalContext.current
    val pack=model as? BoosterScans
    var savedOptions by remember { mutableStateOf(context.scanOptions()) }
    val options=pack?.options(savedOptions)?:savedOptions
    var settings by remember { mutableStateOf(false) }
    var preview by remember { mutableStateOf<androidx.camera.view.PreviewView?>(null) }
    var backdrop by remember { mutableStateOf<android.graphics.Bitmap?>(null) }
    fun closeSettings(){
        settings=false
        backdrop=null
    }
    val photos=remember { mutableStateMapOf<Long,android.graphics.Bitmap>() }
    val details=remember { mutableStateMapOf<Long,PocketHit>() }
    val page=remember { BinderPage() }
    var reviewId by remember { mutableStateOf<Long?>(null) }
    val seen=remember { mutableSetOf<String>() }
    val cooldown=remember(options.nameCooldownMs){options.nameCooldownMs.takeIf{it>0}?.let{ScanNameCooldown(it)}}
    var multiple by rememberSaveable { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }
    fun storePhoto(id:Long,photo:android.graphics.Bitmap){
        if(photos.size>=120 && id !in photos)photos.keys.minOrNull()?.let{photos.remove(it);details.remove(it)}
        photos[id]=photo
    }
    var ignored by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(ignored){delay(1400);ignored=null}
    if(settings) ScanSettings(savedOptions,{closeSettings()},boosterSet=options.filters.boosterSet){savedOptions=it;closeSettings()}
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
    fun review(){
        if(pack!=null)transfer(pack.scans.value) else history=true
    }
    BackHandler(pack!=null){review()}
    LaunchedEffect(pack,scans.size){
        if(pack!=null && scans.size>=pack.limit)review()
    }
    LaunchedEffect(history){if(!history)reviewId=null}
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
    val view=androidx.compose.ui.platform.LocalView.current
    if(granted && !history && !settings)LifecycleResumeEffect(view){
        val previous=view.keepScreenOn
        view.keepScreenOn=true
        onPauseOrDispose{view.keepScreenOn=previous}
    }
    BackHandler(history) { history = false }
    val dispatcher=androidx.activity.compose.LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher
    val subtitle=if(pack==null)destination else "$destination · ${pack.base+scans.size} / ${pack.size}"
    ScannerFrame(history,subtitle,{dispatcher?.onBackPressed()},{
        // Release CameraX while editing. Keep only a temporary thumbnail for
        // the glass backdrop, never a scan or an entry in the user's history.
        if(!history)backdrop=try {
            preview?.bitmap?.let{image->
                android.graphics.Bitmap.createScaledBitmap(image,128,(128*image.height/image.width).coerceAtLeast(1),true)
            }
        } catch (_: IllegalStateException) { null } // The preview may already be detached.
        settings=true
        torch=false
    }){inset->
        AnimatedContent(history, modifier = Modifier.fillMaxSize(), label = "History",
            transitionSpec = {
                val direction = if (targetState) 1 else -1
                slideInVertically { direction*it } + fadeIn() togetherWith
                    slideOutVertically { -direction*it/3 } + fadeOut()
            }) { showLog ->
            if (showLog && model is ScanModel) Column(Modifier.fillMaxSize().pageInsets()){
                Box(Modifier.weight(1f)){
                    HistoryPage(scans, model, options.debug, photos, details, reviewId, page::review, owned, destination, inset, {history=false}, transfer)
                }
                Text("Experimental scanner  ·  CollectorVision",Modifier.align(Alignment.CenterHorizontally)
                    .padding(vertical=6.dp),color=Muted,fontSize=12.sp)
            }
            else if (!granted) {
                Column(Modifier.fillMaxSize().pageInsets().padding(top=inset).verticalScroll(rememberScrollState()).padding(28.dp),
                    verticalArrangement = Arrangement.Center) {
                    TextButton(onClick=::review){Text(if(pack==null)"Scan history · ${scans.size}" else "Review pack")}
                    Text("Scan with your camera", style = MaterialTheme.typography.headlineSmall)
                    Spacer(Modifier.height(12.dp))
                    if(options.local) Text("Matching runs on your phone.") else Text("Photos stay on this phone. Deckhand sends a card fingerprint to mtgdeckhand.com for matching.")
                    Spacer(Modifier.height(20.dp))
                    Button(colors=goldButtonColors(),onClick = {
                        if (requested && (context as? ComponentActivity)?.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) == false) {
                            context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:"+context.packageName)))
                        } else {
                            requested = true
                            permission.launch(Manifest.permission.CAMERA)
                        }
                    }) { Text(if (requested) "Enable camera" else "Allow camera") }
                }
            } else if(settings) {
                Box(Modifier.fillMaxSize()){
                    backdrop?.let{Image(it.asImageBitmap(),null,Modifier.fillMaxSize(),
                        contentScale=androidx.compose.ui.layout.ContentScale.Crop)}
                }
            } else BoxWithConstraints(Modifier.fillMaxSize().clipToBounds().background(Color.Black)) {
                val binder=remember(multiple,options,retry,maxWidth,maxHeight){
                    if(multiple)BinderSession() else null
                }
                if(binder!=null && !history){
                    val hits=binder.hits
                    LaunchedEffect(binder,hits,page.writing,page.failed,page.count){
                        var notified=false
                        val found=hits.map{it.scan}
                        fun saveHit(index:Int,id:Long){
                            val hit=hits[index]
                            storePhoto(id,hit.photo)
                            details[id]=hit
                            if(options.vibrate && !notified){
                                notified=true
                                context.getSystemService(Vibrator::class.java)?.vibrate(
                                    VibrationEffect.createOneShot(60,VibrationEffect.DEFAULT_AMPLITUDE))
                            }
                        }
                        // A second pocket can genuinely contain another copy. Check
                        // again only while these same cards are still in view.
                        while(true){
                            val wait=page.add(found,options.unique,seen,model::savePage,::saveHit,cooldown)
                            if(wait==0L)break
                            delay(wait)
                        }
                        page.improve(found,options.unique,seen,{i->
                            hits[i].candidates.drop(1).none{found[i].score-it.score<.06}
                        },model::improve){index,id->
                            storePhoto(id,hits[index].photo)
                            details[id]=hits[index]
                        }
                    }
                }
                // CameraX derives the analysis crop from the full preview. Keep
                // the outlines in that coordinate space, including behind the bar.
                key(maxWidth,maxHeight){
                    CameraFeed(Modifier.fillMaxSize(),options,binder, {review();latest=null;torch=false}, { device, surface -> camera=device;preview=surface }, { frame = it }) { scan,photo ->
                        if(options.unique && scan.printing in seen) ignored="Already scanned this printing"
                        else if((cooldown?.acceptOrWait(scan.name) ?: 0L)>0L) ignored="Same name within ${options.nameCooldownMs} ms · ignored"
                        else {
                            seen.add(scan.printing)
                            ignored=null
                            model.save(scan){id->
                                if(photo!=null)storePhoto(id,photo)
                            }
                        }
                    }
                }
                var controlsHeight by remember{mutableIntStateOf(0)}
                if(binder!=null) {
                    BinderOverlay(binder,inset,with(LocalDensity.current){controlsHeight.toDp()}){id->
                        val hits=binder.hits
                        reviewId=page.existing(hits.map{it.scan}).getOrNull(hits.indexOfFirst{it.index==id})?.id
                        review()
                        torch=false
                    }
                }else {
                    if(frame.message=="Preparing scanner…"){
                        Surface(Modifier.align(Alignment.Center).padding(horizontal=32.dp),shape=RoundedCornerShape(18.dp),color=Glass){
                            Loading()
                        }
                    }
                    Canvas(Modifier.fillMaxSize()) {
                        val points = frame.border
                        for (i in points.indices) {
                            val a = points[i]
                            val b = points[(i+1)%points.size]
                            drawLine(Color(0xff8ee6c0),Offset(a.x*size.width,a.y*size.height),
                                Offset(b.x*size.width,b.y*size.height),3.dp.toPx())
                        }
                    }
                }
                ScannerTopControls(if(binder==null)latest else null,scans.size,options.debug,owned,
                    if(camera?.cameraInfo?.hasFlashUnit()==true)torch else null,
                    openHistory={review();latest=null;torch=false},
                    toggleTorch={torch=it;camera?.cameraControl?.enableTorch(it)},
                    notice=if(binder?.alreadyScanned(page)==true)"Already scanned" else ignored,
                    binderDebug=binder?.debug,inset=inset)
                Column(Modifier.align(Alignment.BottomCenter).onSizeChanged{controlsHeight=it.height}
                    .pageInsets().padding(horizontal=14.dp,vertical=8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(6.dp)) {
                    if(binder!=null){
                        BinderActions(binder,page){retry++;torch=false}
                    }else {
                        if(options.debug) Text((if(options.local) "Device" else "Server")+" · ${frame.fps} fps",
                            Modifier.background(Glass,RoundedCornerShape(8.dp)).padding(8.dp))
                        if(ignored==null && (options.debug || frame.message !in setOf("Preparing scanner…","Ready","Scanned · move to the next card","Reading card…","Looking for a match…")))
                        Surface(shape = RoundedCornerShape(22.dp),color = Glass) {
                            Text(frame.message,Modifier.padding(horizontal=16.dp,vertical=10.dp),fontSize=14.sp)
                        }
                    }
                    if(pack!=null)Button(onClick=::review,
                        colors=ButtonDefaults.buttonColors(containerColor=ButtonGold,contentColor=Color.Black)){
                        Text("Review pack · ${pack.base+scans.size} / ${pack.size}")
                    }
                    ScannerSwitch(multiple){value->
                        if(value!=multiple){
                            latest=null
                            ignored=null
                            torch=false
                            frame=Frame(message="Preparing scanner…")
                            multiple=value
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun ScannerFrame(history:Boolean,subtitle:String?,back:()->Unit,settings:()->Unit,
                          body:@Composable (Dp)->Unit){
    GlassPage(header={
        Column(Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal))
            .padding(horizontal=8.dp)){
            MobileBar(if(history)"Scan history" else "Scan cards",back,subtitle){
                HeaderIconButton(onClick=settings){Icon(Icons.Default.Settings,"Scanner settings")}
            }
        }
    },body=body)
}

@Composable
internal fun ScannerTopControls(latest:Scan?,count:Int,debug:Boolean,owned:Map<String,Int>,
                                torch:Boolean?,openHistory:()->Unit,toggleTorch:(Boolean)->Unit,
                                notice:String?=null,binderDebug:String?=null,inset:Dp=0.dp) {
    Row(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal))
        .padding(top=inset).padding(10.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)){
        Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(6.dp)){
            if(notice!=null)Text(notice,Modifier.background(Color.Black.copy(.82f),RoundedCornerShape(12.dp))
                .padding(horizontal=12.dp,vertical=8.dp),color=AccentOnDark,fontSize=14.sp)
            if(debug && !binderDebug.isNullOrBlank())Text(binderDebug,Modifier.background(Glass,RoundedCornerShape(8.dp))
                .padding(5.dp),color=Color.White,fontSize=11.sp)
            if(latest!=null){
                Surface(shape=RoundedCornerShape(18.dp),color=Glass.copy(.86f),
                    border=BorderStroke(1.dp,Foreground.copy(.22f))){
                    ScanRow(latest,debug,owned=owned[latest.name]?:0)
                }
            }
        }
        Surface(shape=RoundedCornerShape(18.dp),color=Color.Black.copy(.64f),
            border=BorderStroke(1.dp,Color.White.copy(.24f))){
            Column{
                IconButton(onClick=openHistory){
                    BadgedBox(badge={if(count>0)Badge(containerColor=ButtonGold,contentColor=Ink){Text(count.toString())}}){
                        Icon(painterResource(R.drawable.web_history),"Scan history",tint=Color.White)
                    }
                }
                if(torch!=null){
                    HorizontalDivider(Modifier.width(48.dp),color=Color.White.copy(.2f))
                    IconToggleButton(checked=torch,onCheckedChange=toggleTorch){
                        Icon(painterResource(R.drawable.web_flash),"Flashlight",tint=if(torch)ButtonGold else Color.White)
                    }
                }
            }
        }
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
            if(debug) Text("${scan.inferenceMs} ms local  ·  ${scan.lookupMs} ms lookup",fontSize=12.sp,color=Muted)
        }
        if(printing!=null)IconButton(onClick=printing){
            Icon(androidx.compose.ui.res.painterResource(R.drawable.web_edit),"Review scan",Modifier.size(20.dp),tint=Accent)
        }
    }
}

@Composable
private fun HistoryPage(scans: List<Scan>, model: ScanModel, debug:Boolean, photos:Map<Long,android.graphics.Bitmap>,
                        details:Map<Long,PocketHit>, reviewId:Long?, firstReview:(Long)->Boolean, owned:Map<String,Int>, destination:String?,
                        inset:Dp,camera:()->Unit, transfer: (List<Scan>) -> Unit) {
    var confirm by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf(setOf<Long>()) }
    LaunchedEffect(scans){
        // Successful saves consume scans asynchronously, including cloud saves.
        selected=selected.intersect(scans.map{it.id}.toSet())
    }
    var review by remember { mutableStateOf(scans.find{it.id==reviewId}) }
    val scope=rememberCoroutineScope()
    review?.let { scan ->
        var automatic by remember(scan.id){mutableStateOf(false)}
        LaunchedEffect(scan.id){automatic=firstReview(scan.id)}
        var printing by remember(scan.id){mutableStateOf(scan.printing)}
        var choose by remember{mutableStateOf(false)}
        var edited by remember(scan.id){mutableStateOf(false)}
        fun select(id:String){
            automatic=false
            edited=true
            printing=id
        }
        fun finish(){
            if(printing!=scan.printing)model.correct(scan.copy(printing=printing))
            review=null
        }
        SheetDialog(onDismissRequest={if(edited)finish() else review=null},title={Text(scan.name)},text={
            Column(Modifier.verticalScroll(rememberScrollState())){
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    photos[scan.id]?.let{Image(it.asImageBitmap(),"Scanned image",Modifier.weight(1f).aspectRatio(.715f))}
                    AsyncImage(photo(printing,"normal"),"Scryfall printing",Modifier.weight(1f).aspectRatio(.715f))
                }
                details[scan.id]?.let{hit->
                    if(hit.uncertain)Text("Check printing",color=AccentText,fontSize=13.sp)
                    if(hit.candidates.size>1)CandidateRow(hit,printing,automatic && scan.printing==hit.scan.printing,
                        {if(automatic)printing=it},::select)
                }
                TextButton(onClick={automatic=false;choose=true}){Text("Change printing")}
                if(debug)Text("Original match %.3f".format(scan.score))
                destination?.let{Text("Save to $it")}
            }
        },confirmButton={TextButton(onClick={
            val changed=scan.copy(printing=printing)
            if(changed!=scan)model.correct(changed)
            review=null
            transfer(listOf(changed))
        }){Text(if(destination==null)"Add to…" else "Add")}})
        if(choose)Printings(Copy("",printing,scan.name),{choose=false}){select(it);choose=false}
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
            Column(Modifier.fillMaxSize().padding(top=inset).then(swipe),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){
                Icon(androidx.compose.ui.res.painterResource(R.drawable.web_camera),null,Modifier.size(44.dp),tint=Accent)
                Text("No scans yet",Modifier.padding(12.dp),fontWeight=FontWeight.Bold)
                TextButton(onClick=camera){Text("Open camera")}
            }
            return@Column
        }
        val all=picked.size==scans.size
        LazyColumn(Modifier.weight(1f).then(swipe),state=scroll,contentPadding=PaddingValues(top=inset+8.dp),
            verticalArrangement=Arrangement.spacedBy(8.dp)) {
            items(scans,key={it.id}) { scan ->
                fun toggle(){selected=if(scan.id in selected)selected-scan.id else selected+scan.id}
                Surface(modifier=Modifier.selectionShade(scan.id in selected).combinedClickable(onClick={if(selected.isEmpty())review=scan else toggle()},
                    onLongClick={toggle()}),shape=RoundedCornerShape(16.dp),
                    border=BorderStroke(1.dp,if(scan.id in selected)Accent else Foreground.copy(.13f)),
                    color=if(scan.id in selected)MaterialTheme.colorScheme.secondaryContainer else Glass){
                    ScanRow(scan,debug,photos[scan.id],owned[scan.name]?:0) { review=scan }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(vertical=8.dp),verticalAlignment=Alignment.CenterVertically,
            horizontalArrangement=Arrangement.spacedBy(10.dp)) {
            val active=picked.isNotEmpty()
            val removeTint=IssueRed.copy(alpha=if(active)1f else .45f)
            OutlinedIconButton(enabled=active,onClick={confirm=true},modifier=Modifier.size(48.dp),
                border=BorderStroke(1.dp,removeTint)){
                Icon(painterResource(R.drawable.web_trash),"Remove selected scans",Modifier.size(25.dp),tint=removeTint)
            }
            Text(if(active)"${picked.size} selected" else if(scans.size==1)"1 scan" else "${scans.size} scans",Modifier.weight(1f),
                fontSize=13.sp,color=Muted)
            OutlinedIconToggleButton(checked=all,onCheckedChange={check->
                selected=if(check)scans.map{it.id}.toSet() else emptySet()
            },modifier=Modifier.size(48.dp),border=BorderStroke(1.dp,if(all)Gold else Foreground.copy(.5f)),
                colors=IconButtonDefaults.outlinedIconToggleButtonColors(checkedContainerColor=Gold.copy(.12f),checkedContentColor=Gold)){
                Icon(painterResource(R.drawable.web_select_all),if(all)"Deselect all" else "Select all",Modifier.size(23.dp))
            }
            FilledIconButton(enabled=active,onClick={transfer(picked)},modifier=Modifier.size(48.dp),
                colors=IconButtonDefaults.filledIconButtonColors(containerColor=ButtonGold,contentColor=Ink)){
                Icon(painterResource(R.drawable.web_plus),destination?.let{"Add ${picked.size} to $it"}?:"Save ${picked.size} scans")
            }
        }
    }
    if (confirm) SheetDialog(onDismissRequest={confirm=false},title={ Text("Remove selected scans?") },
        text={ Text("Remove ${picked.size} from history on this device?") },
        confirmButton={ TextButton(onClick={confirm=false; scope.launch{model.consume(picked)}; selected=emptySet()}) { Text("Remove") } })
}
