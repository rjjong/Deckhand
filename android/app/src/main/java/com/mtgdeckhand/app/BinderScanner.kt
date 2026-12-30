package com.mtgdeckhand.app

import android.graphics.Bitmap
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.roundToInt

private val cameraGlass=Color(0xDB131313)
private val mint=Color(0xff8ee6c0)

@Composable
internal fun ScannerSwitch(multiple:Boolean,select:(Boolean)->Unit) {
    val target=if(multiple)1f else 0f
    var drag by remember { mutableStateOf<Float?>(null) }
    val progress by animateFloatAsState(drag?:target,label="Scanner mode")
    val callback by rememberUpdatedState(select)
    Surface(shape=CircleShape,color=cameraGlass,border=BorderStroke(1.dp,Color.White.copy(.24f))) {
        BoxWithConstraints(Modifier.widthIn(max=262.dp).fillMaxWidth().padding(4.dp)
            .pointerInput(multiple) {
                detectHorizontalDragGestures(
                    onDragStart={drag=target},
                    onDragCancel={drag=null},
                    onDragEnd={callback((drag?:target)>=.5f);drag=null}
                ){change,amount->
                    change.consume()
                    drag=((drag?:target)+amount*2/size.width).coerceIn(0f,1f)
                }
            }){
            val half=maxWidth/2
            Box(Modifier.offset{IntOffset((half.toPx()*progress).roundToInt(),0)}
                .width(half).height(44.dp).background(Accent.copy(.34f),CircleShape)
                .border(1.dp,Accent,CircleShape))
            Row(Modifier.selectableGroup()){
                listOf("Single","Multiple").forEachIndexed { index,name->
                    val active=multiple==(index==1)
                    Box(Modifier.weight(1f).height(44.dp).clip(CircleShape)
                        .selectable(active,role=Role.RadioButton){select(index==1)},contentAlignment=Alignment.Center){
                        Text(name,color=Color.White.copy(if(active)1f else .74f),
                            fontWeight=if(active)FontWeight.Bold else FontWeight.Medium,fontSize=15.sp)
                    }
                }
            }
        }
    }
}

@Composable
internal fun BinderOverlay(session:BinderSession,header:Dp,controls:Dp,review:(Int)->Unit) {
    BoxWithConstraints(Modifier.fillMaxSize()){
        val width=maxWidth
        val height=maxHeight
        val outlines=session.outlines
        val hits=session.hits.associateBy{it.index}
        val reading=session.reading
        Canvas(Modifier.matchParentSize()){
            for((id,points) in outlines){
                val hit=hits[id]
                val tint=when {
                    hit!=null && hit.uncertain->ButtonGold
                    hit!=null->mint
                    id in reading->Color.White
                    else->Color.White.copy(.46f)
                }
                val path=androidx.compose.ui.graphics.Path()
                for((i,p) in points.withIndex()){
                    val x=size.width*p.x
                    val y=size.height*p.y
                    if(i==0)path.moveTo(x,y) else path.lineTo(x,y)
                }
                path.close()
                drawPath(path,Color.Black.copy(.48f),style=androidx.compose.ui.graphics.drawscope.Stroke(3.dp.toPx()))
                drawPath(path,tint,style=androidx.compose.ui.graphics.drawscope.Stroke(
                    if(hit==null)1.dp.toPx() else 2.dp.toPx()))
            }
        }
        // Only move the tappable labels out from under the title, cutouts and
        // mode switch. The outlines above must follow the actual camera crop.
        val safe=WindowInsets.safeDrawing.asPaddingValues()
        val start=safe.calculateLeftPadding(LocalLayoutDirection.current)
        val end=(width-safe.calculateRightPadding(LocalLayoutDirection.current)).coerceAtLeast(start)
        val labelMax=minOf(end-start,170.dp)
        val lastY=(height-controls-38.dp).coerceAtLeast(header)
        for((id,hit) in hits)key(id){
            val points=outlines.getValue(id)
            val left=points.minOf{it.x}
            val right=points.maxOf{it.x}
            val top=points.minOf{it.y}
            val bottom=points.maxOf{it.y}
            val labelWidth=(width*((right-left)*.9f)).coerceIn(minOf(44.dp,labelMax),labelMax)
            val x=(width*((left+right)*.5f)-labelWidth/2).coerceIn(start,(end-labelWidth).coerceAtLeast(start))
            val y=(height*(top+(bottom-top)*.77f)-15.dp).coerceIn(header,lastY)
            val mark=if(hit.uncertain)"? " else "✓ "
            Text(mark+hit.scan.name,modifier=Modifier.absoluteOffset(x,y).width(labelWidth)
                .clip(RoundedCornerShape(6.dp)).background(cameraGlass)
                .clickable{review(id)}.padding(4.dp),color=if(hit.uncertain)AccentOnDark else mint,
                maxLines=2,overflow=TextOverflow.Ellipsis,fontSize=11.sp,lineHeight=14.sp,fontWeight=FontWeight.Bold)
        }
    }
}

internal fun BinderSession.alreadyScanned(page:BinderPage)=
    status=="Ready" && !page.failed && page.count==0 && !page.writing && hits.isNotEmpty()

@Composable
internal fun BinderActions(session:BinderSession,page:BinderPage,retry:()->Unit){
    val ready=session.status=="Ready"
    val duplicate=session.alreadyScanned(page)
    if(duplicate && session.guidance.isBlank())return
    Surface(color=cameraGlass,shape=RoundedCornerShape(20.dp)){
        Row(verticalAlignment=Alignment.CenterVertically,modifier=Modifier.padding(horizontal=12.dp,vertical=4.dp)){
            val text=when{
                page.failed->"Couldn’t save to history"
                !ready->session.status
                page.count>0->"${page.count} saved to history"
                page.writing->"Saving…"
                duplicate->null
                session.reading.isNotEmpty()->"Reading cards…"
                else->"Keep whole cards in view"
            }
            if(!ready && !session.failure){
                CircularProgressIndicator(Modifier.size(18.dp),color=Accent,strokeWidth=2.dp)
                Spacer(Modifier.width(10.dp))
            }
            Column(Modifier.weight(1f,false).padding(vertical=6.dp)){
                if(text!=null)Text(text,color=Color.White,fontSize=13.sp,lineHeight=16.sp)
                if(ready && !page.failed && session.guidance.isNotBlank())
                    Text(session.guidance,color=AccentOnDark,fontSize=12.sp,lineHeight=15.sp)
            }
            when {
                page.failed->TextButton(onClick=page::retry){Text("Retry",color=AccentOnDark)}
                session.failure->TextButton(onClick=retry){Text("Retry",color=AccentOnDark)}
                page.count>0->TextButton(enabled=!page.writing,onClick={page.next();session.next()}){
                    Text("Next page",color=AccentOnDark)
                }
            }
        }
    }
}

// Only the images already shown in review can supply set references. Live
// recognition stays offline and never waits for a thumbnail request.
@Composable
internal fun CandidateRow(hit:PocketHit,chosen:String,allowAutomatic:Boolean,selectSymbol:(String)->Unit,choose:(String)->Unit) {
    val context=LocalContext.current
    val scores=remember(hit){mutableStateMapOf<String,Float>()}
    val symbol=hit.symbol
    Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(8.dp)){
        hit.candidates.forEach { candidate->
            val id=requireNotNull(candidate.cardId).removeSuffix("_back")
            val active=id==chosen
            val request=remember(id){ ImageRequest.Builder(context).data(photo(id,"normal"))
                .allowHardware(false).size(SetSymbol.WIDTH,SetSymbol.HEIGHT).build() }
            val scope=rememberCoroutineScope()
            Column(Modifier.width(76.dp).clip(RoundedCornerShape(8.dp))
                .border(if(active)2.dp else 1.dp,if(active)Accent else Muted.copy(.4f),RoundedCornerShape(8.dp))
                .selectable(active,role=Role.RadioButton){choose(id)}.padding(4.dp),
                horizontalAlignment=Alignment.CenterHorizontally){
                AsyncImage(model=request,contentDescription=candidate.setCode,
                    modifier=Modifier.fillMaxWidth().aspectRatio(.715f),
                    onSuccess={state->
                        val bitmap=(state.result.drawable as? android.graphics.drawable.BitmapDrawable)?.bitmap
                        if(symbol!=null && bitmap!=null && id !in scores && !candidate.cardId.endsWith("_back")){
                            scope.launch {
                                val score=withContext(Dispatchers.Default){
                                    val w=SetSymbol.WIDTH
                                    val h=SetSymbol.HEIGHT
                                    val pixels=IntArray(w*h)
                                    Bitmap.createScaledBitmap(bitmap,w,h,true).getPixels(pixels,0,w,0,0,w,h)
                                    SetSymbol.correlation(symbol,SetSymbol.patch(pixels,0))
                                }
                                scores[id]=score
                            }
                        }
                    })
                Text((if(active)"✓ " else "")+candidate.setCode.orEmpty().uppercase(),fontSize=12.sp,maxLines=1)
            }
        }
    }
    val best=SetSymbol.winner(hit.candidates.map{it.cardId!!.removeSuffix("_back")},
        hit.candidates.map{it.setCode},scores,hit.candidates.map{it.score})
    if(best!=null){
        LaunchedEffect(best,allowAutomatic){if(allowAutomatic && hit.uncertain)selectSymbol(best)}
        val set=hit.candidates.first{it.cardId==best}.setCode
        if(!set.isNullOrBlank())Text("Set symbol matches ${set.uppercase()}",color=Muted,fontSize=13.sp)
    }
}

