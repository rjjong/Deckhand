package com.mtgdeckhand.app

import android.content.Context
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

internal sealed interface ScannerUpdate {
    data object Idle:ScannerUpdate
    data object Checking:ScannerUpdate
    data object Current:ScannerUpdate
    data object Available:ScannerUpdate
    data class Downloading(val percent:Int):ScannerUpdate
    data object Failed:ScannerUpdate
}

// A scanner, a pack and the settings sheet can all request the same file.
// The application owns the transfer. Disposing any one of these views only
// cancels its wait for the result.
internal class ScannerCatalogUpdates(
    private val scope:CoroutineScope,
    private val sync:suspend (download:Boolean,progress:(Int)->Unit)->Long?
) {
    private val status=MutableStateFlow<ScannerUpdate>(ScannerUpdate.Idle)
    val state=status.asStateFlow()
    private var running:Deferred<Long?>?=null
    private var installing=false

    @Synchronized fun start(download:Boolean):Deferred<Long?> {
        val existing=running?.takeIf{it.isActive}
        if(existing!=null && (!download || installing))return existing
        installing=download
        return scope.async {
            try {
                // A first scan can arrive during an update check. If the file
                // is already current, reuse that check instead of fetching twice.
                existing?.await()?.let{return@async it}
                status.value=ScannerUpdate.Checking
                val version=sync(download){status.value=ScannerUpdate.Downloading(it)}
                status.value=if(version==null)ScannerUpdate.Available else ScannerUpdate.Current
                version
            }catch(cancel:CancellationException){throw cancel}
            catch(e:Exception){status.value=ScannerUpdate.Failed;throw e}
        }.also{running=it}
    }
}

private var updates:ScannerCatalogUpdates?=null

@Synchronized
internal fun Context.scannerCatalogUpdates():ScannerCatalogUpdates{
    val app=applicationContext
    return updates ?: ScannerCatalogUpdates(CoroutineScope(SupervisorJob()+Dispatchers.IO)){download,progress->
        syncScannerCatalog(app,download,progress)
    }.also{updates=it}
}

suspend fun refreshScanner(context:Context,progress:(Int)->Unit={}):Long=coroutineScope{
    val updater=context.scannerCatalogUpdates()
    val job=updater.start(download=true)
    val observe=launch {
        updater.state.collect{if(it is ScannerUpdate.Downloading)progress(it.percent)}
    }
    try { requireNotNull(job.await()) } finally { observe.cancel() }
}

internal suspend fun Context.openScannerCatalog(filters:SetFilter,status:(String)->Unit):LocalMatch{
    if(catalogFile().isFile)runCatching{localScanner(filters)}.getOrNull()?.let{return it}
    status("Getting offline catalog…")
    refreshScanner(this){status("Downloading catalog · $it%")}
    currentCoroutineContext().ensureActive()
    return localScanner(filters)
}
