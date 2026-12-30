package com.mtgdeckhand.app

import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import java.io.File
import java.io.InputStream
import java.security.MessageDigest
import kotlinx.coroutines.*
import okhttp3.OkHttpClient
import okhttp3.Request

internal fun verifyDownload(input:InputStream,file:File,release:PreviewRelease,progress:(Float)->Unit){
    require(release.bytes in 1..250_000_000L)
    val digest=MessageDigest.getInstance("SHA-256")
    var written=0L
    file.outputStream().buffered().use{out->
        val buffer=ByteArray(65536)
        while(true){
            val n=input.read(buffer)
            if(n<0)break
            written+=n
            check(written<=release.bytes)
            digest.update(buffer,0,n)
            out.write(buffer,0,n)
            progress(written.toFloat()/release.bytes)
        }
    }
    check(written==release.bytes && digest.digest().joinToString(""){"%02x".format(it)}==release.sha256)
}

internal class AppUpdate(app:Application):AndroidViewModel(app){
    private val file=File(app.cacheDir,"updates/Deckhand.apk")
    private val client=OkHttpClient.Builder().followRedirects(false).build()
    var checking by mutableStateOf(false)
    var available by mutableStateOf<PreviewRelease?>(null)
    var progress by mutableStateOf<Float?>(null)
    var message by mutableStateOf("")
    var ready by mutableStateOf(false)
    var prompt by mutableStateOf(false)
    private var permissionRequested=false
    fun resume(context:Context){
        if(waiting || permissionRequested && context.packageManager.canRequestPackageInstalls())install(context)
    }
    var waiting by mutableStateOf(false)
    fun checkNow(){
        if(checking || progress!=null)return
        checking=true
        message=""
        viewModelScope.launch{
            try{
                val release=api.release()
                if(release.code>getApplication<Application>().releaseCode()){
                    if(available!=release)ready=false
                    available=release
                    prompt=true
                }else message="Up to date"
            }catch(e:CancellationException){throw e}
            catch(_:Exception){message="Couldn’t check for updates. Try again."}
            finally{checking=false}
        }
    }
    fun download(){
        val release=available?:return
        if(progress!=null)return
        progress=0f
        message=""
        viewModelScope.launch{
            try{
                withContext(Dispatchers.IO){
                    file.parentFile!!.mkdirs()
                    val request=Request.Builder().url("https://mtgdeckhand.com/android/Deckhand.apk").build()
                    client.newCall(request).execute().use{response->
                        check(response.isSuccessful)
                        verifyDownload(response.body!!.byteStream(),file,release){p->ensureActive();progress=p}
                    }
                    val app=getApplication<Application>()
                    val pm=app.packageManager
                    val flags=PackageManager.GET_SIGNING_CERTIFICATES
                    val apk=requireNotNull(pm.getPackageArchiveInfo(file.path,flags))
                    val installed=pm.getPackageInfo(app.packageName,flags)
                    check(apk.packageName==app.packageName && apk.longVersionCode==release.code && release.code>installed.longVersionCode)
                    check(requireNotNull(apk.signingInfo).apkContentsSigners.toSet()==
                        requireNotNull(installed.signingInfo).apkContentsSigners.toSet())
                }
                ready=true
                waiting=true
            }catch(e:CancellationException){throw e}
            catch(_:Exception){file.delete();message="Download or verification failed. Check your connection and try again."}
            finally{progress=null}
        }
    }
    fun install(context:Context){
        waiting=false
        permissionRequested=false
        try{
            if(!context.packageManager.canRequestPackageInstalls()){
                permissionRequested=true
                message="Allow updates from Deckhand, then return here."
                context.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+context.packageName)))
                return
            }
            val uri=FileProvider.getUriForFile(context,context.packageName+".updates",file)
            context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            prompt=false
            message="Update available"
        }catch(_:Exception){message="Couldn’t open the installer. Try again."}
    }
    override fun onCleared(){client.dispatcher.cancelAll()}
}

@Composable
internal fun UpdatePrompt(request:Int,model:AppUpdate=viewModel()){
    val context=LocalContext.current
    LaunchedEffect(request){
        if(request>0 || context.alertPrefs().getBoolean("updates",true))model.checkNow()
    }
    val release=model.available?:return
    if(!model.prompt)return
    val progress=model.progress
    LifecycleResumeEffect(model.waiting){
        model.resume(context)
        onPauseOrDispose{}
    }
    AlertDialog(onDismissRequest={model.prompt=false},title={Text("Update Deckhand")},
        text={Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text("Version ${release.version} · ${release.bytes/1_000_000} MB")
            if(progress!=null){
                LinearProgressIndicator(progress={progress},modifier=Modifier.fillMaxWidth())
                Text("Downloading · ${(progress*100).toInt()}%")
            }
            if(model.message.isNotEmpty())Text(model.message)
        }},confirmButton={Button(colors=goldButtonColors(),enabled=progress==null,onClick={
            if(model.ready)model.install(context) else model.download()
        }){Text(if(model.ready)"Install" else "Update")}},
        dismissButton={TextButton(onClick={model.prompt=false}){Text(if(progress==null)"Later" else "Hide")}})
}

@Composable
internal fun Updates(model:AppUpdate=viewModel()){
    TextButton(enabled=!model.checking,onClick={if(model.available!=null)model.prompt=true else model.checkNow()}){
        Text(when{
            model.checking->"Checking…"
            model.progress!=null->"Downloading update…"
            model.available!=null->"Update to ${model.available?.version}"
            model.message.isNotEmpty()->model.message
            else->"Check for updates"
        })
    }
}
