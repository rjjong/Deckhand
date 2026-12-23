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
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt

internal fun stackIndex(top:Int,available:Int,height:Int,step:Int,last:Int):Int {
    val line=(available-height).coerceAtLeast(0)*.82f
    return ((line-top)/step).roundToInt().coerceIn(0,last)
}

@Composable
internal fun DeckStack(state:LazyGridState,id:String,cards:List<Copy>,selection:Set<Copy>,
    select:((List<Copy>)->Unit)?,tap:(Copy)->Unit){
    val density=LocalDensity.current
    val space by remember(state){derivedStateOf{state.layoutInfo.viewportEndOffset}}
    BoxWithConstraints(Modifier.fillMaxWidth(),contentAlignment=Alignment.TopCenter){
        val width=minOf(maxWidth,300.dp,with(density){space.toDp()}*.55f).coerceAtLeast(1.dp)
        val height=with(density){(width/.715f).roundToPx()}
        val step=with(density){(width/6f).roundToPx().coerceAtLeast(1)}
        val readingSpace=space-with(density){56.dp.roundToPx()}
        val last=cards.lastIndex
        val window by remember(state,id,space,readingSpace,height,step,last){derivedStateOf{
            val layout=state.layoutInfo
            val top=layout.visibleItemsInfo.firstOrNull{it.key==id}?.offset?.y ?: space
            val active=stackIndex(top,readingSpace,height,step,last)
            val first=((layout.viewportStartOffset-top-height)/step-2).coerceAtLeast(0)
            val end=((space-top)/step+2).coerceAtMost(last)
            active to (first..end)
        }}
        // Share one expansion between adjacent cards. The grid never changes
        // height when focus moves, even when scrolling back up the stack.
        val focus by animateFloatAsState(window.first.toFloat(),tween(125),label="Stack focus")
        val extra=height-step
        fun y(i:Int)=i*step+((i-focus).coerceIn(0f,1f)*extra).roundToInt()
        Box(Modifier.width(width).height(with(density){(height+last*step).toDp()})){
            for(i in window.second)key(i){
                val card=cards[i]
                val strip=with(density){(y(i+1)-y(i)).toDp()}
                Surface(modifier=Modifier.offset{IntOffset(0,y(i))}.height(strip).selectionShade(card in selection)
                    .combinedClickable(onClick={tap(card)},onLongClick=select?.let{pick->{pick(listOf(card))}}),
                    shape=RoundedCornerShape(if(i==window.first)14.dp else 8.dp),color=Glass,
                    border=if(card in selection)BorderStroke(2.dp,Gold) else BorderStroke(.7.dp,Accent.copy(.34f))){
                    Box(Modifier.clipToBounds().wrapContentHeight(Alignment.Top,unbounded=true)){
                        CardArt(card,i!=window.first,true)
                    }
                }
            }
        }
    }
}
