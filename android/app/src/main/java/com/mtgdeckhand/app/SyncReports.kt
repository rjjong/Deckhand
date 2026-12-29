package com.mtgdeckhand.app

import android.app.Application
import com.google.gson.Gson
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import retrofit2.HttpException

// No request bodies, account identifiers, exception messages or card data.
data class SyncDiagnostic(
    val version:String, val stage:String, val operation:String, val reason:String,
    val type:String, val status:Int, val pending:Int, val revision:Long, val trace:String,
    val ref:String?=null, val at:Long=System.currentTimeMillis(), val platform:String="android"
)

private val syncOperations=("read sync probe create add edit rename duplicate cover delete import bulk "+
    "moveCollection removeCollection tag want createWantList editWantList deleteWantList saveGame "+
    "logGame clearLifeHistory trade").split(' ').toSet()
private val allowedFrame=Regex("""[\w.$]{1,120} \([\w.-]{1,80}\.(kt|java):\d{1,8}\)""")

internal fun syncFrames(error:Throwable, caller:Throwable):String {
    // Retrofit can supply only framework frames. Retain the application catch site as well.
    val frames=listOfNotNull(error.cause,error,caller).flatMap { it.stackTrace.asList() }
    return frames.sortedByDescending { it.className.startsWith("com.mtgdeckhand.app.") }
        .map { it.className.substringAfterLast('.')+"."+it.methodName+" ("+it.fileName+":"+it.lineNumber+")" }
        .filter { allowedFrame.matches(it) }.distinct().take(18).joinToString("\n")
}

internal class SyncReports(
    private val app:Application, private val scope:CoroutineScope,
    private val send:suspend (Session,SyncDiagnostic)->Int
) {
    private val gson=Gson()
    private val storage by lazy { app.getSharedPreferences("sync-diagnostics",0) }
    private val version by lazy { app.packageManager.getPackageInfo(app.packageName,0).versionName ?: "0.0.0" }
    private val lock=Mutex()
    private val sending=mutableSetOf<String>()
    private val retryAt=mutableMapOf<String,Long>()
    private val seen=mutableMapOf<String,Long>()

    fun failure(s:Session,stage:String,error:Exception,operation:String,revision:Long,pending:Int,reason:String?=null) {
        if(error is CancellationException)return
        val caller=Throwable()
        background {
            val http=error as? HttpException
            val code=http?.code() ?: 0
            val cause=reason ?: when {
                stage=="persist" || stage=="load" -> "local_storage"
                code==409 -> "conflict"
                code==413 -> "size"
                code==401 || code==403 -> "session"
                code>=500 -> "server"
                code>=400 -> "rejected"
                error is java.io.InterruptedIOException -> "sync_timeout"
                error is java.io.IOException -> "network"
                stage=="read" || stage=="write" -> "sync_response"
                else -> "sync_failed"
            }
            val diagnostic=SyncDiagnostic(version,stage,operation.takeIf{it in syncOperations} ?: "sync",
                cause,error.javaClass.simpleName.ifEmpty{"Exception"},code,pending,revision.coerceAtLeast(0),
                syncFrames(error,caller),http?.response()?.headers()?.get("x-deckhand-sync-ref")
                    ?.takeIf { it.matches(Regex("[0-9a-f-]{36}")) })
            val key=listOf(s.owner,stage,diagnostic.operation,cause,code).joinToString("/")
            lock.withLock {
                if((seen[key] ?: 0L) <= diagnostic.at-3600000){
                    save(s.owner,(read(s.owner)+diagnostic).takeLast(6))
                    seen[key]=diagnostic.at
                }
            }
            drain(s)
        }
    }

    fun retry(s:Session)=background { drain(s) }

    private fun background(block:suspend ()->Unit){
        scope.launch(Dispatchers.IO){
            try { block() } catch(e:CancellationException){throw e}
            catch(_:Exception){ /* Diagnostics never change the outcome of an edit. */ }
        }
    }
    private fun read(owner:String):List<SyncDiagnostic>{
        val saved=storage.getString(owner,null) ?: return emptyList()
        val now=System.currentTimeMillis()
        val valid=try{gson.fromJson(saved,Array<SyncDiagnostic>::class.java).filter{now-it.at in 0..86399999L}}
            catch(_:Exception){emptyList()}
        if(valid.isEmpty())save(owner,emptyList())
        return valid
    }
    private fun save(owner:String,items:List<SyncDiagnostic>){
        val edit=storage.edit()
        if(items.isEmpty())edit.remove(owner) else edit.putString(owner,gson.toJson(items))
        edit.apply()
    }
    // Serialize only the outbox operations. Neither a slow provider nor a
    // pending upload can hold the library write lock or the UI thread.
    private suspend fun drain(s:Session) {
        val owner=s.owner
        lock.withLock {
            if((retryAt[owner] ?: 0L)>System.currentTimeMillis() || !sending.add(owner))return
        }
        try {
            while(true){
                val next=lock.withLock {
                    read(owner).firstOrNull() ?: run { sending.remove(owner); return }
                }
                val status=withTimeoutOrNull(12000){send(s,next)}
                if(status!=202 && status!=400 && status!=413)throw java.io.IOException()
                lock.withLock { save(owner,read(owner).filterNot { it==next }) }
            }
        } catch(e:Exception) {
            withContext(NonCancellable){lock.withLock {
                sending.remove(owner)
                retryAt[owner]=System.currentTimeMillis()+60000
            }}
            throw e
        }
    }
}
