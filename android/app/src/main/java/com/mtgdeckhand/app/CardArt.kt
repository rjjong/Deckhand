package com.mtgdeckhand.app

import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import coil.compose.AsyncImage

// All visible foils share one listener. No sensor work for a non-foil grid.
internal class FoilLight(private val sensors:SensorManager){
    var tilt by mutableStateOf(Offset.Zero)
        private set
    private val motion=FoilMotion()
    private var display:android.view.Display?=null
    private var users=0
    private val listener=object:SensorEventListener{
        override fun onAccuracyChanged(sensor:Sensor?,accuracy:Int){}
        override fun onSensorChanged(event:SensorEvent){
            val v=event.values
            motion.sample(v[0],v[1],v[2],display?.rotation?:0,event.timestamp)
            val next=Offset(motion.x,motion.y)
            if((next-tilt).getDistanceSquared()>.000016f)tilt=next
        }
    }
    fun acquire(screen:android.view.Display?){
        display=screen
        if(++users!=1)return
        val sensor=sensors.getDefaultSensor(Sensor.TYPE_GRAVITY)
            ?:sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return
        sensors.registerListener(listener,sensor,SensorManager.SENSOR_DELAY_GAME)
    }
    fun release(){if(--users==0)sensors.unregisterListener(listener)}
}

internal val LocalFoil=staticCompositionLocalOf<FoilLight?>{null}

@Composable
internal fun Modifier.foil(c:Copy):Modifier{
    if(!c.foil)return this
    val light=LocalFoil.current
    val view=LocalView.current
    LifecycleResumeEffect(light,view){
        light?.acquire(view.display)
        onPauseOrDispose{light?.release()}
    }
    return drawWithCache{
        val seed=c.printing.hashCode()
        val slope=if(seed and 1==0)1f else -1f
        val phase=((seed ushr 1) and 255)/255f
        val w=size.width
        val h=size.height
        val center=Offset(w*(.42f+.16f*phase),h*.5f)
        val axis=Offset(w*(.37f+phase*.14f),slope*h*.21f)
        val spectrum=Brush.linearGradient(listOf(Color(0xffff89ce),Color(0xff70deff),
            Color(0xfff7f881),Color(0xffff89ce)),center-axis,center+axis,TileMode.Repeated)
        val gleam=Brush.linearGradient(listOf(Color.Transparent,Color.White.copy(.24f),
            Color.Transparent),center-axis*.63f,center+axis*.63f)
        // Cache the shaders and translate each layer independently in the draw pass.
        val origin=Offset(-w,-h)
        val area=Size(3*w,3*h)
        onDrawWithContent{
            drawContent()
            val tilt=light?.tilt?:Offset.Zero
            clipRect{
                translate(-tilt.x*w*.56f,-tilt.y*h*.42f){
                    drawRect(spectrum,origin,area,alpha=.155f)
                }
                translate(tilt.x*w*.60f,tilt.y*h*.44f){
                    drawRect(gleam,origin,area)
                }
            }
        }
    }
}

@Composable
internal fun CardArt(c:Copy,compact:Boolean,deck:Boolean,location:String?=null){
    var attempt by remember(c.printing){mutableIntStateOf(0)}
    val corners=if(compact)RoundedCornerShape(8.dp) else RoundedCornerShape(6)
    Box(Modifier.fillMaxWidth().aspectRatio(.715f).clip(corners)){
        var loaded by remember(c.printing){mutableStateOf(false)}
        if(!loaded)Text(c.name,Modifier.align(if(compact)Alignment.TopStart else Alignment.Center).padding(top=if(compact)8.dp else 0.dp,start=6.dp,end=if(deck && c.qty>1)54.dp else 6.dp),maxLines=if(compact)1 else 5,
            fontFamily=androidx.compose.ui.text.font.FontFamily.Serif,color=AccentText,fontSize=15.sp)
        if(attempt<2 && photo(c.printing)!=null){
            AsyncImage(photo(c.printing,if(attempt==0)"normal" else "small"),c.name,
                Modifier.fillMaxSize().foil(c),alignment=Alignment.TopCenter,contentScale=ContentScale.Crop,
                onSuccess={loaded=true},onError={loaded=false;attempt++})
        }
        if(deck){
            val badge=Modifier.padding(5.dp).background(Color.Black.copy(.82f),RoundedCornerShape(8.dp))
                .padding(horizontal=6.dp,vertical=2.dp)
            if(c.qty>1)Text("×${c.qty}",Modifier.align(Alignment.TopEnd).then(badge),color=Color.White,fontSize=12.sp)
            if(c.proxy)ProxyIcon(Modifier.align(Alignment.BottomStart).then(badge))
            if(!location.isNullOrEmpty())Text(location,
                Modifier.align(Alignment.BottomCenter).padding(bottom=30.dp).then(badge),
                color=AccentOnDark,fontSize=12.sp,lineHeight=16.sp,maxLines=2,
                overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        }
    }
}
