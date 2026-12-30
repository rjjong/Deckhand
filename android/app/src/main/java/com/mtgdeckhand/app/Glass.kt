package com.mtgdeckhand.app

import android.os.Build
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.SubcomposeLayout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.text.font.*
import androidx.compose.ui.unit.*
import kotlin.math.roundToInt

@OptIn(androidx.compose.ui.text.ExperimentalTextApi::class)
internal val Cinzel=FontFamily(*listOf(FontWeight.Medium,FontWeight.SemiBold,FontWeight.Bold).map{
    Font(R.font.cinzel,weight=it,variationSettings=FontVariation.Settings(FontVariation.weight(it.weight)))
}.toTypedArray())

internal val supportsBlur=Build.VERSION.SDK_INT>=31
// Frost the title, tabs and pinned categories together. A nested blur would
// sample the already tinted category and its lettering along the title edge.
@Composable
internal fun Modifier.frostHeader(top:Int,grids:List<CategoryHeaders>):Modifier {
    val tint=MaterialTheme.colorScheme.surface.copy(if(supportsBlur).60f else .88f)
    var origin by remember{mutableIntStateOf(0)}
    val page=if(supportsBlur)rememberGraphicsLayer() else null
    val blurred=if(supportsBlur)rememberGraphicsLayer() else null
    val aligned=if(top==0)this else onGloballyPositioned{origin=it.positionInRoot().x.roundToInt()}
    return aligned.drawWithCache{
        val blur=18.dp.toPx()
        val margin=8.dp.roundToPx().toFloat()
        val glass=Path()
        val right=size.width+margin
        val title=top.toFloat().coerceAtMost(size.height)
        blurred?.renderEffect=BlurEffect(blur,blur,TileMode.Clamp)
        onDrawWithContent{
            val labels=grids.mapNotNull{pinnedLabel(it,origin)}
            if(top==0 && labels.isEmpty())return@onDrawWithContent drawContent()
            glass.reset()
            if(title>0)glass.addRect(Rect(-margin,0f,right,title))
            var bottom=title
            for(label in labels){
                val left=maxOf(-margin,label.x-margin)
                val end=minOf(right,label.x+label.width+margin)
                val edge=(label.y+label.height).toFloat().coerceAtMost(size.height)
                if(end<=left || edge<=title)continue
                glass.addRect(Rect(left,title,end,edge))
                bottom=maxOf(bottom,edge)
            }
            if(page!=null && blurred!=null){
                page.record{this@onDrawWithContent.drawContent()}
                // Include the gutters and a little content below the header for the blur kernel.
                val extent=minOf(size.height,bottom+2*blur).toInt()
                blurred.record(size=IntSize((size.width+2*margin).toInt(),extent)){
                    translate(left=margin){drawLayer(page)}
                }
                clipPath(glass,ClipOp.Difference){drawLayer(page)}
            }else drawContent()
            clipPath(glass){
                if(blurred!=null)translate(left=-margin){drawLayer(blurred)}
                drawRect(tint,Offset(-margin,0f),Size(size.width+2*margin,bottom))
            }
            // Text stays sharp and slides out behind the title during a handoff.
            clipRect(top=title){
                for(label in labels)translate(label.x.toFloat(),label.y.toFloat()){drawLayer(label.layer)}
            }
        }
    }
}

@Composable
internal fun Modifier.frostFooter(bottom:Int):Modifier{
    if(!supportsBlur || bottom==0)return this
    val original=rememberGraphicsLayer()
    val blurred=rememberGraphicsLayer()
    return drawWithCache{
        val blur=7.dp.toPx()
        blurred.renderEffect=BlurEffect(blur,blur,TileMode.Clamp)
        val lower=(size.height-bottom).coerceAtLeast(0f)
        onDrawWithContent{
            original.record{this@onDrawWithContent.drawContent()}
            blurred.record{drawLayer(original)}
            clipRect(bottom=lower){drawLayer(original)}
            clipRect(top=lower){drawLayer(blurred)}
        }
    }
}

@Composable
internal fun GlassPage(modifier:Modifier=Modifier,header:@Composable ColumnScope.()->Unit,body:@Composable (Dp)->Unit){
    val grids=remember{mutableStateListOf<CategoryHeaders>()}
    SubcomposeLayout(modifier.fillMaxSize()){bounds->
        val bar=subcompose("header"){
            Column(Modifier.fillMaxWidth()
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top)).pointerInput(Unit){},content=header)
        }.single().measure(bounds.copy(minHeight=0))
        val page=subcompose("page"){
            CompositionLocalProvider(LocalCategoryGrids provides grids){
                Box(Modifier.fillMaxSize().frostHeader(bar.height,grids)
                    .consumeWindowInsets(WindowInsets.safeDrawing.only(WindowInsetsSides.Top))){body(bar.height.toDp())}
            }
        }.single().measure(bounds)
        layout(bounds.maxWidth,bounds.maxHeight){
            page.place(0,0)
            bar.place(0,0)
        }
    }
}

@Composable
internal fun tileTint()=if(Foreground.luminance()<.5f)
    Color.White.copy(if(supportsBlur).72f else .9f)
else Color(0xff090d12).copy(if(supportsBlur).62f else .88f)

@Composable
fun Modifier.pageInsets()=windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal+WindowInsetsSides.Bottom))
