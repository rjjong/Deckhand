package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.layout.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import kotlin.math.*

data class Trend(val day:String,val price:Double,val count:Int?)

internal data class ChartWindow(val start:Double=0.0,val span:Double=1.0){
    fun transform(anchor:Double,pan:Double,zoom:Double,days:Long):ChartWindow{
        val width=(span/zoom).coerceIn(1.0/days.coerceAtLeast(1),1.0)
        return ChartWindow((start+anchor*(span-width)-pan*width).coerceIn(0.0,1.0-width),width)
    }
}

internal fun nearestPoint(series:List<Pair<Long,Double>>,day:Double):Pair<Long,Double>{
    val index=series.binarySearch { it.first.toDouble().compareTo(day) }
    if(index>=0)return series[index]
    val next=-index-1
    if(next==0)return series.first()
    if(next==series.size)return series.last()
    return if(day-series[next-1].first <= series[next].first-day)series[next-1] else series[next]
}

@Composable
internal fun ValueChart(series:List<Pair<Long,Double>>,price:Boolean){
    var window by remember(series){mutableStateOf(ChartWindow())}
    var selected by remember(series){mutableStateOf(series.last())}
    val first=series.first().first
    val days=(series.last().first-first).coerceAtLeast(1)
    val from=first+window.start*days
    val span=window.span*days
    LaunchedEffect(window){
        if(selected.first<from || selected.first>from+span){
            selected=nearestPoint(series,from+span/2)
        }
    }
    val low=remember(series){series.minOf{it.second}}
    val high=remember(series){series.maxOf{it.second}}
    val margin=max(if(price).5 else 2.0,(high-low)*.08)
    val bottom=max(0.0,low-margin)
    val top=if(price)high+margin else bottom+max(4.0,ceil((high+margin-bottom)/4)*4)
    val color=if(price)Gold else Mint
    val ink=Muted
    val date=remember{DateTimeFormatter.ofPattern("d MMM")}
    fun format(n:Double)=if(price)"€%.2f".format(n) else n.roundToInt().toString()
    val density=androidx.compose.ui.platform.LocalDensity.current
    val labels=remember(bottom,top,price,java.util.Locale.getDefault()){
        (0..4).map{i->
            val n=bottom+(top-bottom)*i/4
            if(price && top-bottom>=5)"€%.0f".format(n) else format(n)
        }
    }
    val left=remember(labels,density){
        with(density){
            val paint=android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply{textSize=10.sp.toPx()}
            labels.maxOf{paint.measureText(it)}+7.dp.toPx()
        }
    }
    fun pick(x:Float){
        val day=first+(window.start+x.coerceIn(0f,1f)*window.span)*days
        selected=nearestPoint(series,day)
    }
    Canvas(Modifier.fillMaxWidth().height(220.dp).padding(top=10.dp,bottom=4.dp)
        .pointerInput(series,left){detectTransformGestures{center,pan,zoom,_->
            val width=(size.width-left-14.dp.toPx()).coerceAtLeast(1f)
            if(window.span==1.0 && zoom==1f)pick((center.x+pan.x-left)/width)
            else window=window.transform(((center.x-left)/width).coerceIn(0f,1f).toDouble(),
                pan.x.toDouble()/width,zoom.toDouble(),days)
        }}.pointerInput(series,left){detectTapGestures(onPress={tap->
            pick((tap.x-left)/(size.width-left-14.dp.toPx()).coerceAtLeast(1f))
        },onDoubleTap={tap->
            val anchor=(tap.x-left)/(size.width-left-14.dp.toPx()).coerceAtLeast(1f)
            window=if(window.span<1)ChartWindow() else window.transform(anchor.coerceIn(0f,1f).toDouble(),0.0,3.0,days)
        })}){
        val right=size.width-14.dp.toPx()
        val h=size.height-26.dp.toPx()
        val width=right-left
        val paint=android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply{
            textSize=10.sp.toPx();this.color=ink.toArgb()
        }
        val grid=ink.copy(alpha=.18f)
        for(i in 0..4){
            val y=h*(1-i/4f)
            drawLine(grid,Offset(left,y),Offset(right,y),1.dp.toPx())
            val label=labels[i]
            paint.textAlign=android.graphics.Paint.Align.RIGHT
            drawContext.canvas.nativeCanvas.drawText(label,left-6.dp.toPx(),y+3.dp.toPx(),paint)
        }
        val ticks=min(3,span.toInt().coerceAtLeast(1))
        for(i in 0..ticks){
            if(series.size==1 && i>0)break
            val day=(from+span*i/ticks).roundToLong()
            val x=if(series.size==1)left+width/2 else left+width*((day-from)/span).toFloat().coerceIn(0f,1f)
            drawLine(grid,Offset(x,0f),Offset(x,h),1.dp.toPx())
            val label=LocalDate.ofEpochDay(day).format(date)
            paint.textAlign=android.graphics.Paint.Align.CENTER
            drawContext.canvas.nativeCanvas.drawText(label,x.coerceIn(paint.measureText(label)/2,size.width-paint.measureText(label)/2),h+17.dp.toPx(),paint)
        }
        clipRect(left-5.dp.toPx(),-5.dp.toPx(),right+5.dp.toPx(),h+6.dp.toPx()){
            var last:Offset?=null
            for(item in series){
                val x=if(series.size==1)left+width/2 else left+width*((item.first-from)/span).toFloat()
                val pt=Offset(x,h*(1-(item.second-bottom)/(top-bottom)).toFloat())
                last?.let{drawLine(color,it,pt,2.dp.toPx())}
                if(item==selected){
                    drawLine(color.copy(.45f),Offset(x,0f),Offset(x,h),1.dp.toPx())
                    drawCircle(color,5.dp.toPx(),pt)
                }else if(series.size*window.span<45)drawCircle(color,2.5.dp.toPx(),pt)
                last=pt
            }
        }
    }
    HorizontalDivider(color=Foreground.copy(.12f))
    Row(Modifier.fillMaxWidth().height(48.dp),verticalAlignment=Alignment.CenterVertically){
        Text(LocalDate.ofEpochDay(selected.first).toString(),Modifier.weight(1f),fontSize=13.sp)
        Text(format(selected.second),color=color)
        if(window.span<1)TextButton(onClick={window=ChartWindow()}){Text("Reset")}
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CollectionValue(points:List<Trend>,cards:List<Copy>,summary:ShelfMetrics?,cloud:Boolean,close:()->Unit){
    var price by remember{mutableStateOf(true)}
    val total=summary?.price?:cards.sumOf{it.qty*(it.eur?:0.0)}
    val count=cards.sumOf{it.qty}
    val prefs=LocalContext.current.getSharedPreferences("localValue",0)
    val today=LocalDate.now().toString()
    val history=remember(points,cloud,total,count,today){
        if(cloud)points else prefs.all.mapNotNull{(day,v)->
            val pair=v.toString().split('|')
            Trend(day,pair.first().toDoubleOrNull()?:return@mapNotNull null,pair.last().toIntOrNull())
        }
    }
    LaunchedEffect(total,count,cloud,summary){
        if(!cloud && summary?.price!=null)prefs.edit().putString(today,"$total|$count").apply()
    }
    val series=remember(history,price,total,count){
        val entries=if(!cloud || history.none{it.day==today})history.filterNot{it.day==today}+Trend(today,total,count) else history
        entries.mapNotNull{p->
            val n=if(price)p.price else p.count?.toDouble()?:return@mapNotNull null
            val day=runCatching{LocalDate.parse(p.day).toEpochDay()}.getOrNull()?:return@mapNotNull null
            day to n
        }.sortedBy{it.first}
    }
    ToolPage("Collection value",close,subtitle="All cards"){
        Row(Modifier.fillMaxWidth().padding(top=8.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            for((label,value) in listOf("Collection value" to "€%.2f".format(total),"Cards owned" to count.toString())){
                Box(Modifier.weight(1f)){
                    Frame{
                        Text(label,fontSize=13.sp,color=Muted)
                        Text(value,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold,
                            color=if(label=="Cards owned")Mint else AccentText)
                    }
                }
            }
        }
        if(summary?.estimated==true)Text("Includes catalog estimates",fontSize=12.sp,color=Muted)
        Frame{
            val index=if(price)0 else 1
            PrimaryTabRow(index,containerColor=Color.Transparent,
                indicator={TabRowDefaults.PrimaryIndicator(Modifier.tabIndicatorOffset(index),
                    width=androidx.compose.ui.unit.Dp.Unspecified,color=Accent)}){
                listOf("Value","Card count").forEachIndexed{i,title->
                    Tab(selected=index==i,onClick={price=i==0},selectedContentColor=Foreground,unselectedContentColor=Muted){
                        Text(title,Modifier.padding(vertical=14.dp),fontSize=14.sp)
                    }
                }
            }
            if(series.isNotEmpty())ValueChart(series,price)
            else Text("No history yet",Modifier.padding(16.dp),color=Muted)
        }
        if(price)CollectionMovers(cards)
    }
}
