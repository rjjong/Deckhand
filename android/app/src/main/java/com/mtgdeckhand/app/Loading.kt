package com.mtgdeckhand.app

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

// The build extracts these from WAIT_QUIPS so both clients use the same copy.
private var cachedQuips:List<String>?=null

@Composable
internal fun Loading(modifier:Modifier=Modifier,compact:Boolean=false){
    val assets=LocalContext.current.assets
    var line by remember{mutableStateOf("")}
    LaunchedEffect(Unit){
        delay(600)
        val waitQuips=cachedQuips?:withContext(Dispatchers.IO){
            assets.open("wait-quips.txt").bufferedReader().use{it.readLines()}
        }.also{cachedQuips=it}
        var index=waitQuips.indices.random()
        while(true){
            line=waitQuips[index]
            delay(2000)
            index=(index+1)%waitQuips.size
        }
    }
    val rotation=rememberInfiniteTransition(label="Loading").animateFloat(
        0f,360f,infiniteRepeatable(tween(700,easing=CubicBezierEasing(.45f,.15f,.55f,.85f))),label="Rotation")
    val accent=Accent
    val track=Foreground.copy(.15f)
    @Composable fun ring(){
        Canvas(Modifier.size(if(compact)22.dp else 40.dp).semantics{
            progressBarRangeInfo=ProgressBarRangeInfo.Indeterminate
        }.graphicsLayer{rotationZ=rotation.value}){
            val stroke=Stroke(if(compact)2.dp.toPx() else 3.dp.toPx())
            val diameter=size.minDimension-stroke.width
            val start=Offset(stroke.width/2,stroke.width/2)
            drawCircle(track,diameter/2,style=stroke)
            repeat(2){drawArc(accent,45f+180f*it,90f,false,start,Size(diameter,diameter),style=stroke)}
        }
    }
    @Composable fun caption(){
        val fade=remember{Animatable(0f)}
        LaunchedEffect(line){
            fade.snapTo(0f)
            if(line.isNotEmpty())fade.animateTo(1f,tween(450))
        }
        Text(line,Modifier.graphicsLayer{alpha=fade.value;translationY=3.dp.toPx()*(1f-fade.value)},
            fontStyle=FontStyle.Italic,fontSize=14.sp,lineHeight=19.sp,textAlign=TextAlign.Center,color=Foreground)
    }
    if(compact)Box(modifier.fillMaxWidth().padding(vertical=5.dp),contentAlignment=Alignment.Center){
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(9.dp)){
            ring()
            if(line.isNotEmpty())caption()
        }
    }else Column(modifier.fillMaxWidth().padding(16.dp),horizontalAlignment=Alignment.CenterHorizontally,
        verticalArrangement=Arrangement.spacedBy(12.dp,Alignment.CenterVertically)){
        ring()
        caption()
    }
}
