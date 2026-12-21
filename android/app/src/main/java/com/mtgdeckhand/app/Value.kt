package com.mtgdeckhand.app

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.unit.dp
import java.time.LocalDate

data class Trend(val day:String,val price:Double,val count:Int?)

@Composable
fun CollectionValue(points:List<Trend>,cards:List<Copy>,close:()->Unit){
    var price by remember{mutableStateOf(true)}
    val series=remember(points,price){
        points.mapNotNull{p->
            val n=if(price)p.price else p.count?.toDouble()?:return@mapNotNull null
            val day=runCatching{LocalDate.parse(p.day).toEpochDay()}.getOrNull()?:return@mapNotNull null
            day to n
        }
    }
    val total=remember(cards){cards.sumOf{it.qty*(it.eur?:0.0)}}
    val missing=remember(cards){cards.sumOf{if((it.eur?:0.0)<=0)it.qty else 0}}
    AlertDialog(onDismissRequest=close,title={Text("Collection value")},text={
        Column{
            Text("€%.2f · %d cards".format(total,cards.sumOf{it.qty}),style=MaterialTheme.typography.titleLarge)
            Text("Saved prices · $missing unpriced",style=MaterialTheme.typography.bodySmall)
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                FilterChip(price,{price=true},{Text("Value")})
                FilterChip(!price,{price=false},{Text("Cards")})
            }
            if(series.isEmpty())Text("No synced history yet. Open Collection Value on the web to record a point.")
            else{
                val low=series.minOf{it.second}
                val high=series.maxOf{it.second}
                val from=series.first().first
                val days=(series.last().first-from).coerceAtLeast(1)
                val color=if(price)Gold else Mint
                Canvas(Modifier.fillMaxWidth().height(116.dp).padding(10.dp)){
                    var last:Offset?=null
                    series.forEach{(day,n)->
                        val x=size.width*(day-from)/days
                        val y=if(low==high)size.height/2 else size.height*(1-(n-low)/(high-low)).toFloat()
                        val pt=Offset(x,y)
                        last?.let{drawLine(color,it,pt,2.dp.toPx())}
                        drawCircle(color,3.dp.toPx(),pt)
                        last=pt
                    }
                }
                LazyColumn(Modifier.heightIn(max=260.dp)){
                    items(series.asReversed()){(day,n)->
                        Row(Modifier.fillMaxWidth().padding(vertical=6.dp)){
                            Text(LocalDate.ofEpochDay(day).toString(),Modifier.weight(1f))
                            Text(if(price)"€%.2f".format(n) else n.toInt().toString(),color=color)
                        }
                    }
                }
            }
        }
    },confirmButton={TextButton(onClick=close){Text("Close")}})
}
