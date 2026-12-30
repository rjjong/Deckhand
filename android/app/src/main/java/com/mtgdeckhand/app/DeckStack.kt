package com.mtgdeckhand.app

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt

// The exposed strip doubles as the scroll distance between cards.
internal fun stackStep(widthPx:Float)=(widthPx*.22f).roundToInt().coerceAtLeast(1)

// Ease through each card boundary while keeping the stack anchored to the finger.
internal fun stackPosition(top:Int,available:Int,height:Int,step:Int,last:Int):Float {
    val line=(available-height).coerceAtLeast(0)*.82f
    val position=((line-top)/step).coerceIn(0f,last.toFloat())
    val index=position.toInt()
    val t=position-index
    return index+t*t*(3-2*t)
}

internal fun stackEdge(i:Int,focus:Float,height:Int,step:Int)=
    i*step+((i-focus).coerceIn(0f,1f)*(height-step)).roundToInt()

@Composable
internal fun DeckStack(state:LazyGridState,id:String,cards:List<Copy>,selection:Set<Copy>,highlight:Map<Copy,String>,highlightMatches:Boolean,
    select:((List<Copy>)->Unit)?,tap:(Copy)->Unit){
    val density=LocalDensity.current
    val space by remember(state){derivedStateOf{state.layoutInfo.viewportEndOffset}}
    BoxWithConstraints(Modifier.fillMaxWidth(),contentAlignment=Alignment.TopCenter){
        val width=minOf(maxWidth,300.dp,with(density){space.toDp()}*.55f).coerceAtLeast(1.dp)
        val height=with(density){(width/.715f).roundToPx()}
        val step=with(density){stackStep(width.toPx())}
        val readingSpace=space-with(density){56.dp.roundToPx()}
        val last=cards.lastIndex
        val top=remember(state,id,space){derivedStateOf{
            state.layoutInfo.visibleItemsInfo.firstOrNull{it.key==id}?.offset?.y ?: space
        }}
        val window by remember(state,top,space,height,step,last){derivedStateOf{
            val first=((state.layoutInfo.viewportStartOffset-top.value-height)/step-2).coerceAtLeast(0)
            val end=((space-top.value)/step+2).coerceAtMost(last)
            first..end
        }}
        val position=remember(top,readingSpace,height,step,last){derivedStateOf{
            stackPosition(top.value,readingSpace,height,step,last)
        }}
        // Only animate the final fraction when scrolling stops. Retargeting an
        // animation at every card made the reveal lag behind quick swipes.
        val settle=animateFloatAsState(
            if(state.isScrollInProgress)0f else position.value.let{it.roundToInt()-it},
            tween(155),label="Settle stack")
        val focus=remember(position,settle,last){derivedStateOf{
            (position.value+settle.value).coerceIn(0f,last.toFloat())
        }}
        Box(Modifier.width(width).height(with(density){(height+last*step).toDp()})){
            for(i in window)key(i){
                val card=cards[i]
                // Adjacent strips share their exact pixel edge. Read motion in
                // layout so the art and gestures don't recompose on every frame.
                val start=remember(focus,height,step){derivedStateOf{stackEdge(i,focus.value,height,step)}}
                val strip=remember(start){derivedStateOf{stackEdge(i+1,focus.value,height,step)-start.value}}
                Surface(modifier=Modifier.offset{IntOffset(0,start.value)}
                    .layout{measurable,constraints->
                        val h=strip.value
                        val child=measurable.measure(constraints.copy(minHeight=h,maxHeight=h))
                        layout(child.width,h){child.place(0,0)}
                    }.selectionShade(card in selection)
                    .combinedClickable(onClick={tap(card)},onLongClick=select?.let{pick->{pick(listOf(card))}}),
                    shape=RoundedCornerShape(8.dp),color=Glass,
                    border=if(card in selection || (highlightMatches && card in highlight))BorderStroke(2.dp,Gold) else BorderStroke(.7.dp,Accent.copy(.34f))){
                    Box(Modifier.clipToBounds().wrapContentHeight(Alignment.Top,unbounded=true)){
                        CardArt(card,compact=true,deck=true,location=highlight[card])
                    }
                }
            }
        }
    }
}
