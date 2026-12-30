package com.mtgdeckhand.app

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.lazy.grid.LazyGridItemInfo
import androidx.compose.foundation.lazy.grid.LazyGridLayoutInfo
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.zIndex
import kotlin.math.roundToInt

private object CategoryHeader

internal class CategoryHeaders(val state:LazyGridState,val insetPx:Int,val label:GraphicsLayer){
    var left by mutableIntStateOf(0)

    fun toggle(key:String,collapsed:Set<String>,hasNext:Boolean):Set<String>{
        if(key in collapsed)return collapsed-key
        val layout=state.layoutInfo
        val edge=layout.viewportStartOffset+insetPx
        val pinned=layout.pinned(edge)
        if(pinned!=null && pinned.key=="category/$key"){
            // After collapse the next heading immediately follows this one.
            // Anchor that row on the next measure, independent of how many
            // cards or stack rows disappear. The last heading anchors itself.
            state.requestScrollToItem(if(hasNext)pinned.index+1 else pinned.index,-edge)
        }
        return collapsed+key
    }
}

@Composable
internal fun rememberCategoryHeaders(state:LazyGridState,inset:Dp):CategoryHeaders {
    val label=rememberGraphicsLayer()
    val insetPx=with(LocalDensity.current){inset.roundToPx()}
    return remember(state,insetPx,label){CategoryHeaders(state,insetPx,label)}
}

private fun LazyGridLayoutInfo.pinned(edge:Int)=visibleItemsInfo.lastOrNull{
    it.contentType===CategoryHeader && it.offset.y<=edge
}

private fun LazyGridLayoutInfo.shift(here:LazyGridItemInfo,edge:Int):Int{
    val distance=edge-here.offset.y
    if(distance<=0)return 0
    val next=visibleItemsInfo.firstOrNull{it.index>here.index && it.contentType===CategoryHeader}
    val room=next?.let{it.offset.y-here.offset.y-here.size.height} ?: distance
    return minOf(distance,room.coerceAtLeast(0))
}

// A pager may have two visible grids during a swipe. Keep their labels aligned
// with their own columns and discard each registration as its page leaves.
internal val LocalCategoryGrids=staticCompositionLocalOf<MutableList<CategoryHeaders>?>{null}

@Composable
internal fun Modifier.frostCategories(headers:CategoryHeaders):Modifier {
    val grids=LocalCategoryGrids.current
    // Standalone pickers have no overlaid page title.
    if(grids==null || headers.insetPx==0)return frostHeader(0,listOf(headers))
    DisposableEffect(grids,headers){
        grids.add(headers)
        onDispose{grids.remove(headers)}
    }
    return onGloballyPositioned{headers.left=it.positionInRoot().x.roundToInt()}
}

internal data class PinnedLabel(val layer:GraphicsLayer,val x:Int,val y:Int,val width:Int,val height:Int)

internal fun pinnedLabel(headers:CategoryHeaders,origin:Int):PinnedLabel? {
    val layout=headers.state.layoutInfo
    val edge=layout.viewportStartOffset+headers.insetPx
    val here=layout.pinned(edge) ?: return null
    val x=headers.left-origin+(layout.viewportSize.width-here.size.width)/2
    val y=here.offset.y+layout.shift(here,edge)-layout.viewportStartOffset
    return PinnedLabel(headers.label,x,y,here.size.width,here.size.height)
}

// GlassPage draws the title and tabs over the grid. Native sticky headers pin
// at the very top of the grid, so move the active one below that overlay.
// Read the geometry during placement to avoid recomposing cards on scroll.
internal fun LazyGridScope.categoryHeader(
    headers:CategoryHeaders, key:String, content:@Composable ()->Unit
){
    stickyHeader(key="category/$key",contentType=CategoryHeader){index->
        Box(Modifier.fillMaxWidth().zIndex(1f).offset{
            val layout=headers.state.layoutInfo
            val here=layout.visibleItemsInfo.firstOrNull{it.index==index} ?: return@offset IntOffset.Zero
            IntOffset(0,layout.shift(here,layout.viewportStartOffset+headers.insetPx))
        }.drawWithContent{
            val layout=headers.state.layoutInfo
            val pinned=layout.pinned(layout.viewportStartOffset+headers.insetPx)
            if(pinned?.index!=index)drawContent()
            else headers.label.record{this@drawWithContent.drawContent()}
        }){content()}
    }
}
