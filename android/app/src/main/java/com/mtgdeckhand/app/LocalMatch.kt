package com.mtgdeckhand.app

import android.content.Context
import android.util.Half
import com.google.gson.Gson
import com.google.gson.JsonParser
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.*
import java.nio.ByteOrder
import java.nio.channels.FileChannel
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

data class SetFilter(val excludeTheList:Boolean=true,val excludePromoSets:Boolean=true,
                     val excludedSets:List<String> = emptyList(),val boosterSet:String?=null)
data class ScanOptions(val filters:SetFilter=SetFilter(),val threshold:Float=.6f,val corner:Float=.02f,
                       val interval:Int=100,val unique:Boolean=false,val debug:Boolean=false,
                       val vibrate:Boolean=true,val local:Boolean=false,val nameCooldownMs:Int=0)

fun Context.scannerPrefs()=getSharedPreferences("scanner",Context.MODE_PRIVATE)
internal fun decodeScanOptions(json:String?):ScanOptions=runCatching {
    val obj=JsonParser.parseString(requireNotNull(json)).asJsonObject
    // The old checkbox meant exactly 500 ms. A saved slider always wins.
    if(!obj.has("nameCooldownMs") && obj.get("nameCooldown")?.asBoolean==true)
        obj.addProperty("nameCooldownMs",500)
    val opts=Gson().fromJson(obj,ScanOptions::class.java)
    opts.copy(nameCooldownMs=opts.nameCooldownMs.coerceIn(0,1000))
}.getOrNull() ?: ScanOptions()
fun Context.scanOptions()=decodeScanOptions(scannerPrefs().getString("options",null))
fun Context.catalogFile()=File(noBackupFilesDir,"scanner.dh1")

internal fun Context.boosterRows()=assets.open("booster-pools.tsv").bufferedReader()

internal fun Context.localScanner(filters:SetFilter):LocalMatch {
    val pool=filters.boosterSet?.let{code->
        boosterRows().useLines{rows->
            rows.firstOrNull{it.startsWith("$code\t")}?.substringAfterLast('\t')?.split(',')?.toHashSet()
        }
    }
    return LocalMatch(catalogFile(),filters,pool)
}

// Keep the large matrix file-backed. Only the offsets and allowed rows are
// resident on the heap. Decode the winning card's metadata after scoring.
class LocalMatch(file:File,filters:SetFilter,pool:Set<String>?=null) {
    private val data=FileInputStream(file).channel.use {
        require(it.size() in 1..220_000_000L)
        it.map(FileChannel.MapMode.READ_ONLY,0,it.size()).order(ByteOrder.LITTLE_ENDIAN)
    }
    private fun line():String {
        val start=data.position()
        while(data.get()!=10.toByte()) require(data.position()-start<4096)
        val count=data.position()-start-1
        data.position(start)
        val bytes=ByteArray(count)
        data.get(bytes)
        data.get()
        return String(bytes,Charsets.UTF_8)
    }
    private val head=line().split('\t')
    val version=head[2].toLong()
    private val rows=head[3].toInt().also { require(it in 1..500000 && head[0]=="DH1" && head[1]==MILO) }
    private val matrix=data.asShortBuffer()
    private val offsets=IntArray(rows)
    private val half=FloatArray(65536){Half.toFloat(it.toShort())}
    init {
        data.position(data.position()+rows*256)
        val excluded=filters.excludedSets.toSet()
        val mask=(if(filters.excludeTheList) 1 else 0) or (if(filters.excludePromoSets) 2 else 0)
        for(i in offsets.indices) {
            val start=data.position()
            val flags=data.get().toInt()-48
            require(flags in 0..3 && data.get()==9.toByte())
            while(data.get()!=9.toByte()) require(data.position()-start<64)
            val skip=if(pool!=null){
                // The printing ID follows the set code. Both faces use the front ID in MTGJSON.
                val idStart=data.position()
                while(data.get()!=9.toByte())require(data.position()-idStart<80)
                val bytes=ByteArray(data.position()-idStart-1)
                data.position(idStart)
                data.get(bytes)
                String(bytes,Charsets.UTF_8).removeSuffix("_back") !in pool
            }else if(excluded.isEmpty() && filters.boosterSet==null) false else {
                val n=data.position()-start-3
                data.position(start+2)
                val code=ByteArray(n)
                data.get(code)
                data.get()
                val set=String(code,Charsets.UTF_8).lowercase()
                if(filters.boosterSet!=null)set!=filters.boosterSet else set in excluded
            }
            if(!skip && (flags and mask)==0) offsets[i]=start
            while(data.get()!=10.toByte()) require(data.position()-start<4096)
        }
        require(!data.hasRemaining())
    }
    private val batch=ShortArray(128*512)
    fun match(query:FloatArray):ResultCard? = candidates(listOf(query),1).single().firstOrNull()

    fun candidates(queries:List<FloatArray>,limit:Int=5):List<List<ResultCard>> =
        matchPockets(matrix,offsets,half,batch,queries,limit).map { matches ->
            matches.map { candidate ->
                data.position(offsets[candidate.row])
                val fields=line().split('\t',limit=5)
                ResultCard(fields[2],fields[4],candidate.score.toDouble(),fields[3],fields[1])
            }
        }

}

private val downloadLock=Mutex()
private val downloads=OkHttpClient.Builder().callTimeout(3,TimeUnit.MINUTES).build()
private data class CatalogState(val mobile:Mobile?)
private data class Mobile(val sha256:String,val size:Long,val version:Long)

internal suspend fun syncScannerCatalog(context:Context,download:Boolean,progress:(Int)->Unit):Long?=withContext(Dispatchers.IO){
    downloadLock.withLock {
        val target=context.catalogFile()
        val prefs=context.scannerPrefs()
        fun request(path:String)=downloads.newCall(Request.Builder().url("https://mtgdeckhand.com/api/scanner/"+path).build()).execute()
        val info=request("status").use {
            require(it.isSuccessful)
            requireNotNull(Gson().fromJson(it.body!!.string(),CatalogState::class.java).mobile)
        }
        require(info.size in 1..220_000_000L)
        if(target.length()==info.size && prefs.getString("digest","")==info.sha256) return@withLock info.version
        if(!download)return@withLock null
        progress(0)
        val temp=File.createTempFile("scanner",".part",context.noBackupFilesDir)
        try {
            val digest=MessageDigest.getInstance("SHA-256")
            request("mobile").use { res ->
                require(res.isSuccessful)
                val input=res.body!!.byteStream()
                temp.outputStream().use { out ->
                    var count=0L
                    val buf=ByteArray(65536)
                    while(true){
                        ensureActive()
                        val n=input.read(buf)
                        if(n<0) break
                        count+=n
                        require(count<=info.size)
                        out.write(buf,0,n)
                        digest.update(buf,0,n)
                        progress((100*count/info.size).toInt())
                    }
                    require(count==info.size)
                }
            }
            require(digest.digest().joinToString(""){"%02x".format(it)}==info.sha256)
            require(LocalMatch(temp,SetFilter()).version==info.version)
            ensureActive()
            android.system.Os.rename(temp.path,target.path)
            prefs.edit().putString("digest",info.sha256).putLong("version",info.version).apply()
            info.version
        } finally { temp.delete() }
    }
}
