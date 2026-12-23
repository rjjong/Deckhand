package com.mtgdeckhand.app

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.io.File
import java.util.zip.GZIPInputStream
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlin.math.*

internal data class Mover(val card:Copy,val before:Int,val now:Int){
    val change get()=now-before
}
internal data class Movers(val day:String,val previous:String,val up:List<Mover>,val down:List<Mover>)

internal fun rankMovers(cards:List<Copy>,lines:Sequence<String>):Movers {
    val owned=cards.filterNot{it.proxy}.groupBy{it.printing}
    val changes=mutableListOf<Mover>()
    val rows=lines.iterator()
    val dates=rows.next().split('\t')
    val previous=dates.getOrNull(1).orEmpty()
    for(line in rows){
        val id=line.substringBefore('\t')
        val matches=owned[id]?:continue
        val row=line.split('\t')
        for(card in matches.sortedByDescending{it.addedAt}.distinctBy{it.foil}){
            val column=if(card.foil)2 else 1
            val now=row[column].toInt()
            val old=if(previous.isEmpty())card.eur?.let{(it*100).roundToInt()}?:0 else row[column+2].toInt()
            if(now>0 && old>0 && now!=old)changes.add(Mover(card,old,now))
        }
    }
    return Movers(dates.first(),previous,
        changes.filter{it.change>0}.sortedByDescending{it.change}.take(5),
        changes.filter{it.change<0}.sortedBy{it.change}.take(5))
}

private val priceLock=Mutex()
private suspend fun loadMovers(dir:File,cards:List<Copy>):Movers=withContext(Dispatchers.IO){
    val file=File(dir,"printing-prices.tsv.gz")
    fun read(source:File)=GZIPInputStream(source.inputStream().buffered()).bufferedReader().useLines{rankMovers(cards,it)}
    priceLock.withLock{
        if(System.currentTimeMillis()-file.lastModified()>6*3600000L){
            val tmp=File(dir,file.name+".tmp")
            try{
                api.printingPrices().use{body->tmp.outputStream().use{body.byteStream().copyTo(it)}}
                val result=read(tmp)
                tmp.renameTo(file)
                return@withLock result
            }catch(e:CancellationException){throw e}
            catch(e:Exception){if(!file.exists())throw e}
            finally{tmp.delete()}
        }
        read(file)
    }
}

@Composable
internal fun CollectionMovers(cards:List<Copy>){
    if(cards.isEmpty())return
    val dir=LocalContext.current.cacheDir
    var retry by remember{mutableIntStateOf(0)}
    val result by produceState<Result<Movers>?>(null,cards,retry){
        value=null
        value=try{Result.success(loadMovers(dir,cards))}catch(e:CancellationException){throw e}
        catch(e:Exception){Result.failure(e)}
    }
    val data=result?.getOrNull()
    if(data==null){
        if(result==null)LinearProgressIndicator(Modifier.fillMaxWidth())
        else TextButton(onClick={retry++}){Text("Couldn’t load price changes. Retry")}
        return
    }
    Text("Per copy · "+data.previous.ifBlank{"Saved prices"}+" → "+data.day,fontSize=12.sp,color=Muted)
    for((title,rows) in listOf("Top 5 gainers" to data.up,"Top 5 losers" to data.down)){
        Frame(title){
            if(rows.isEmpty())Text(if(data.previous.isEmpty())"Waiting for comparable prices." else "No changes in this direction.",color=Muted)
            for(m in rows){
                Row(Modifier.fillMaxWidth().padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically){
                    PrintingArt(m.card.printing,m.card.name,Modifier.width(38.dp))
                    Column(Modifier.weight(1f).padding(horizontal=8.dp)){
                        Text(m.card.name,fontWeight=FontWeight.SemiBold,fontSize=14.sp)
                        Text(listOfNotNull(m.card.edition,"Foil".takeIf{m.card.foil},
                            "€%.2f → €%.2f".format(m.before/100.0,m.now/100.0)).joinToString(" · "),color=Muted,fontSize=12.sp)
                    }
                    val up=m.change>0
                    val dark=Foreground.luminance()>.5f
                    Text((if(up)"+" else "−")+"€%.2f".format(abs(m.change)/100.0),fontWeight=FontWeight.Bold,
                        color=if(!up)MaterialTheme.colorScheme.error else if(dark)Color(0xFF79DE97) else Color(0xFF146534))
                }
            }
        }
    }
}
