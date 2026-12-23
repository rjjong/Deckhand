package com.mtgdeckhand.app

import android.os.Build
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.SubcomposeLayout
import androidx.compose.ui.text.font.*
import androidx.compose.ui.unit.*

@OptIn(androidx.compose.ui.text.ExperimentalTextApi::class)
internal val Cinzel=FontFamily(*listOf(FontWeight.Medium,FontWeight.SemiBold,FontWeight.Bold).map{
    Font(R.font.cinzel,weight=it,variationSettings=FontVariation.Settings(FontVariation.weight(it.weight)))
}.toTypedArray())

private val supportsBlur=Build.VERSION.SDK_INT>=31

// Record the artwork once. Reuse its display list for the frosted strips so
// the image crop never changes and text and controls stay sharp.
@Composable
internal fun Modifier.frost(top:Int,bottom:Int=0,radius:Dp=18.dp):Modifier{
    if(!supportsBlur || top+bottom==0)return this
    val original=rememberGraphicsLayer()
    val blurred=rememberGraphicsLayer()
    return drawWithCache{
        val blur=radius.toPx()
        blurred.renderEffect=BlurEffect(blur,blur,TileMode.Clamp)
        val upper=top.coerceAtMost(size.height.toInt())
        val lower=(size.height.toInt()-bottom).coerceAtLeast(upper)
        // Keep the offscreen buffer small for tall scrolling pages.
        val extent=if(bottom==0)minOf(size.height.toInt(),upper+(2*blur).toInt()) else size.height.toInt()
        onDrawWithContent{
            original.record{this@onDrawWithContent.drawContent()}
            blurred.record(size=IntSize(size.width.toInt(),extent)){drawLayer(original)}
            clipRect(top=upper.toFloat(),bottom=lower.toFloat()){drawLayer(original)}
            clipRect(bottom=upper.toFloat()){drawLayer(blurred)}
            if(bottom>0)clipRect(top=lower.toFloat()){drawLayer(blurred)}
        }
    }
}

@Composable
internal fun GlassPage(modifier:Modifier=Modifier,header:@Composable ColumnScope.()->Unit,body:@Composable (Dp)->Unit){
    val tint=MaterialTheme.colorScheme.surface.copy(if(supportsBlur).60f else .88f)
    SubcomposeLayout(modifier.fillMaxSize()){bounds->
        val bar=subcompose("header"){
            Column(Modifier.fillMaxWidth().drawBehind{
                val margin=8.dp.toPx()
                drawRect(tint,Offset(-margin,0f),Size(size.width+2*margin,size.height))
            }.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top)).pointerInput(Unit){},content=header)
        }.single().measure(bounds.copy(minHeight=0))
        val page=subcompose("page"){
            Box(Modifier.fillMaxSize().frost(bar.height).consumeWindowInsets(WindowInsets.safeDrawing.only(WindowInsetsSides.Top))){body(bar.height.toDp())}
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
