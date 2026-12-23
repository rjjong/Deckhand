package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.*
import androidx.compose.ui.window.*

internal class MenuPlacement(private val end:Boolean,private val gap:Int,
    private val top:Int=0,private val bottom:Int=0,private val limit:(Int)->Unit={}):PopupPositionProvider {
    override fun calculatePosition(anchorBounds:IntRect,windowSize:IntSize,layoutDirection:LayoutDirection,popupContentSize:IntSize):IntOffset {
        val right=end==(layoutDirection==LayoutDirection.Ltr)
        val x=if(right)anchorBounds.right-popupContentSize.width else anchorBounds.left
        val below=windowSize.height-bottom-anchorBounds.bottom
        val above=anchorBounds.top-top
        // Keep tall menus on one side of the control and scroll their contents.
        limit((maxOf(above,below)-gap*2).coerceAtLeast(1))
        val y=if(below>=popupContentSize.height+gap || below>=above)anchorBounds.bottom+gap
            else anchorBounds.top-popupContentSize.height-gap
        return IntOffset(x.coerceIn(0,(windowSize.width-popupContentSize.width).coerceAtLeast(0)),
            y.coerceIn(0,(windowSize.height-popupContentSize.height).coerceAtLeast(0)))
    }
}

@Composable
internal fun AnchoredMenu(expanded:Boolean,dismiss:()->Unit,alignEnd:Boolean=true,content:@Composable ColumnScope.()->Unit){
    if(!expanded)return
    val density=LocalDensity.current
    val gap=with(density){4.dp.roundToPx()}
    val top=WindowInsets.safeDrawing.getTop(density)
    val bottom=WindowInsets.safeDrawing.getBottom(density)
    var available by remember{mutableIntStateOf(Int.MAX_VALUE)}
    val height=with(LocalDensity.current){minOf(320.dp,available.toDp())}
    Popup(popupPositionProvider=remember(alignEnd,gap,top,bottom){MenuPlacement(alignEnd,gap,top,bottom){available=it}},
        onDismissRequest=dismiss,properties=PopupProperties(focusable=true)){
        Surface(shape=RoundedCornerShape(16.dp),shadowElevation=8.dp,
            border=BorderStroke(.8.dp,Foreground.copy(.15f))){
            Column(Modifier.width(IntrinsicSize.Max).heightIn(max=height)
                .verticalScroll(rememberScrollState()).padding(vertical=6.dp),content=content)
        }
    }
}
