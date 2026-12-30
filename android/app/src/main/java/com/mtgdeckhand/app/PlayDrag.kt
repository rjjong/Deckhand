package com.mtgdeckhand.app

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.ScrollableState
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.roundToInt

// All targets, the moving card and the pile browser share one window. Keep
// the source in place until release so a cancelled drag never changes a game.
@Stable
internal class PlayDrag(val drop:(PlayCard,PlayZone?)->Unit){
    val targets=mutableMapOf<PlayZone,LayoutCoordinates>()
    var source by mutableStateOf<PlayCard?>(null)
    var hidden by mutableStateOf(false)
    var point by mutableStateOf(Offset.Zero)
    var over by mutableStateOf<PlayZone?>(null)

    fun track(at:Offset){
        point=at
        over=targets.entries.firstOrNull{(_,layout)->layout.isAttached && at in layout.boundsInRoot()}?.key
    }

    fun clear(){
        source=null
        over=null
        hidden=false
    }
}

@Composable
internal fun Modifier.playTarget(drag:PlayDrag,zone:PlayZone):Modifier{
    val active=drag.source?.canMoveTo(zone)==true
    val focused=active && drag.over==zone
    val frame=if(!active)this else border(if(focused)2.dp else 1.dp,
        if(focused)Mint else AccentText.copy(.55f),RoundedCornerShape(14.dp))
    return frame.onGloballyPositioned{drag.targets[zone]=it}
}

// A quick horizontal swipe pans the strip. Drag vertically, or pause briefly
// before moving sideways. A stationary long press retains the old hold action.
internal fun Modifier.playPiece(
    drag:PlayDrag,piece:PlayCard,pan:ScrollableState?=null,hidden:Boolean=false,
    holdLabel:String?=null,hold:(()->Unit)?=null,tap:()->Unit,
):Modifier=composed{
    var layout by remember{mutableStateOf<LayoutCoordinates?>(null)}
    val currentTap by rememberUpdatedState(tap)
    val currentHold by rememberUpdatedState(hold)
    val haptic=LocalHapticFeedback.current
    this.onGloballyPositioned{layout=it}
        .graphicsLayer{alpha=if(drag.source?.id==piece.id).48f else 1f}
        .semantics(mergeDescendants=true){
            role=Role.Button
            onClick{tap();true}
            if(hold!=null)onLongClick(holdLabel){hold();true}
        }.pointerInput(piece,pan,hidden,drag){
            awaitEachGesture{
                val down=awaitFirstDown(requireUnconsumed=false,pass=PointerEventPass.Initial)
                if(down.isConsumed || drag.source!=null)return@awaitEachGesture
                var moving=false
                try{
                    while(true){
                        val event=awaitPointerEvent(PointerEventPass.Initial)
                        val pointer=event.changes.singleOrNull() ?: break
                        val coordinates=layout?.takeIf{it.isAttached} ?: break
                        if(pointer.id!=down.id || pointer.isConsumed)break
                        val elapsed=pointer.uptimeMillis-down.uptimeMillis
                        val delta=pointer.position-down.position
                        if(!moving && delta.getDistance()>viewConfiguration.touchSlop){
                            if(pan!=null && elapsed<160 && abs(delta.x)>2*abs(delta.y) &&
                                (if(delta.x<0)pan.canScrollForward else pan.canScrollBackward))break
                            moving=true
                            drag.source=piece
                            drag.hidden=hidden
                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        }
                        if(moving){
                            pointer.consume()
                            drag.track(coordinates.localToRoot(pointer.position))
                        }
                        if(!pointer.pressed){
                            pointer.consume()
                            when{
                                moving->drag.drop(piece,drag.over)
                                elapsed>=viewConfiguration.longPressTimeoutMillis && currentHold!=null->currentHold?.invoke()
                                else->currentTap()
                            }
                            break
                        }
                        if(!moving && awaitPointerEvent(PointerEventPass.Final).changes.any{it.isConsumed})break
                    }
                }finally{
                    if(moving)drag.clear()
                }
            }
        }
}

@Composable
internal fun DragPreview(drag:PlayDrag,rows:Map<String,OracleRow>){
    val piece=drag.source ?: return
    val target=drag.over?.takeIf{piece.canMoveTo(it)}
    var origin by remember{mutableStateOf(Offset.Zero)}
    BoxWithConstraints(Modifier.fillMaxSize().onGloballyPositioned{origin=it.positionInRoot()}.clearAndSetSemantics{}){
        val area=constraints
        val tint=if(target!=null)Mint else AccentText
        val shape=RoundedCornerShape(9.dp)
        Column(Modifier.offset{
            val point=drag.point-origin
            val width=104.dp.roundToPx()
            val height=130.dp.roundToPx()
            val gap=18.dp.roundToPx()
            val y=if(point.y>height+gap)point.y.roundToInt()-height-gap else point.y.roundToInt()+gap
            IntOffset((point.x.roundToInt()-width/2).coerceIn(0,(area.maxWidth-width).coerceAtLeast(0)),
                y.coerceIn(0,(area.maxHeight-height).coerceAtLeast(0)))
        }.width(104.dp),horizontalAlignment=Alignment.CenterHorizontally){
            Box(Modifier.width(68.dp).aspectRatio(.715f).clip(shape).background(MaterialTheme.colorScheme.surface)
                .border(2.dp,tint,shape),contentAlignment=Alignment.Center){
                if(drag.hidden || piece.token)Icon(painterResource(if(drag.hidden)R.drawable.web_library else R.drawable.binder_token),
                    null,Modifier.size(34.dp),tint=tint)
                else CardArt(piece.art(rows[piece.card.name.lowercase()]),compact=false,deck=false)
            }
            if(target!=null)Text(if(piece.token)"Remove" else target.label,
                Modifier.background(tint,shape).padding(horizontal=8.dp,vertical=4.dp),
                color=MaterialTheme.colorScheme.surface,style=MaterialTheme.typography.labelMedium,fontWeight=FontWeight.Bold)
        }
    }
}
