package com.mtgdeckhand.app

import android.Manifest
import android.app.*
import android.app.job.*
import android.content.*
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import java.time.*
import kotlinx.coroutines.*

data class SpoilerId(val id:String?,val name:String?)
data class SpoilerFeed(val cards:List<SpoilerId>?)
data class PreviewRelease(val code:Long,val version:String,val bytes:Long)
private const val JOB=1390
private const val CHANNEL="deckhand_daily"
private fun Context.alertPrefs()=getSharedPreferences("alerts",0)
private fun Context.releaseCode()=packageManager.getPackageInfo(packageName,0).longVersionCode
private fun Context.canNotify()=getSystemService(NotificationManager::class.java).areNotificationsEnabled()
private fun Context.download(){
    startActivity(Intent(Intent.ACTION_VIEW,Uri.parse("https://mtgdeckhand.com/android/Deckhand-preview.apk")))
}

internal fun nextCheck(now:ZonedDateTime):Long{
    val today=now.toLocalDate().atTime(13,0).atZone(now.zone)
    return Duration.between(now,if(today>now)today else today.plusDays(1)).toMillis()
}

private fun Context.scheduleAlerts(){
    val jobs=getSystemService(JobScheduler::class.java)
    val prefs=alertPrefs()
    if(listOf("spoilers","wants","updates").none{prefs.getBoolean(it,false)}){
        jobs.cancel(JOB)
        return
    }
    jobs.schedule(JobInfo.Builder(JOB,ComponentName(this,DailyAlerts::class.java))
        .setMinimumLatency(nextCheck(ZonedDateTime.now(ZoneId.of("Europe/Amsterdam"))))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build())
}

class DailyAlerts:JobService(){
    private var running:Job?=null
    override fun onStartJob(params:JobParameters):Boolean{
        running=CoroutineScope(Dispatchers.Main).launch{
            val prefs=alertPrefs()
            val manager=getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(NotificationChannel(CHANNEL,"Daily updates",NotificationManager.IMPORTANCE_DEFAULT))
            fun post(id:Int,text:String,update:Boolean=false){
                if(!canNotify())return
                val intent=if(update)Intent(Intent.ACTION_VIEW,Uri.parse("https://mtgdeckhand.com/android/Deckhand-preview.apk"))
                    else Intent(this@DailyAlerts,MainActivity::class.java).putExtra("screen",id)
                val tap=PendingIntent.getActivity(this@DailyAlerts,id,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                manager.notify(id,Notification.Builder(this@DailyAlerts,CHANNEL)
                    .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Deckhand").setContentText(text)
                    .setContentIntent(tap).setAutoCancel(true).build())
            }
            if(prefs.getBoolean("wants",false) && prefs.getInt("wanted",0)>0)post(1,"You have cards on your Wants list.")
            if(prefs.getBoolean("spoilers",false))try{
                val ids=api.spoilerIds().cards.orEmpty().distinctBy{it.name?.lowercase()}.mapNotNull{it.id}.toSet()
                val known=prefs.getStringSet("seen",null)
                if(known==null)prefs.edit().putStringSet("seen",ids).apply()
                else if(prefs.getBoolean("spoilers",false)){
                    val fresh=(ids-known).size
                    if(fresh>0)post(3,"New spoilers · $fresh")
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){}
            if(prefs.getBoolean("updates",false))try{
                val release=api.release()
                if(release.code>releaseCode() && release.code!=prefs.getLong("announced",0) && canNotify()){
                    post(5,"Android ${release.version} is available. Tap to download.",true)
                    prefs.edit().putLong("announced",release.code).apply()
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){}
            jobFinished(params,false)
            scheduleAlerts()
        }
        return true
    }
    override fun onStopJob(params:JobParameters):Boolean{running?.cancel();return true}
}

internal fun Context.sawSpoilers(ids:Set<String>){
    alertPrefs().edit().putStringSet("seen",ids).apply()
    getSystemService(NotificationManager::class.java).cancel(3)
}

@Composable
fun RememberWants(account:AccountModel){
    val context=LocalContext.current
    LaunchedEffect(account.active,account.snapshot.rev){
        if(!account.active && account.busy)return@LaunchedEffect
        val qty=account.snapshot.cards.orEmpty().filter{it.shelf=="wants"}.sumOf{it.qty}
        context.alertPrefs().edit().putInt("wanted",if(account.active)qty else 0).apply()
    }
}

@Composable
fun NotificationSettings(close:()->Unit){
    val context=LocalContext.current
    val prefs=context.alertPrefs()
    val choices=mapOf("updates" to "Android updates","spoilers" to "Unseen spoilers","wants" to "Wants reminders")
    var enabled by remember{mutableStateOf(choices.keys.filter{prefs.getBoolean(it,false)}.toSet())}
    var denied by remember{mutableStateOf(false)}
    fun save(){
        prefs.edit().also{editor->choices.keys.forEach{editor.putBoolean(it,it in enabled)}}.apply()
        context.scheduleAlerts()
        close()
    }
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){if(it)save() else denied=true}
    AlertDialog(onDismissRequest=close,title={Text("Notifications")},text={
        Column{
            Text("Daily check around 13:00 Amsterdam time. Android may delay delivery. Wants uses your last synced list.")
            choices.forEach{(key,label)->
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text(label,Modifier.weight(1f))
                    Switch(key in enabled,{enabled=if(it)enabled+key else enabled-key})
                }
            }
            if(denied)TextButton(onClick={
                context.startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,context.packageName))
            }){Text("Open Android notification settings")}
        }
    },confirmButton={TextButton(onClick={
        if(enabled.isEmpty() || context.canNotify())save()
        else if(Build.VERSION.SDK_INT>=33)permission.launch(Manifest.permission.POST_NOTIFICATIONS)
        else denied=true
    }){Text("Save")}},dismissButton={TextButton(onClick=close){Text("Cancel")}})
}

@Composable
fun Updates(){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var update by remember{mutableStateOf<PreviewRelease?>(null)}
    var label by remember{mutableStateOf("Check for updates")}
    TextButton(onClick={
        if(update!=null)context.download()
        else scope.launch {
            label="Checking…"
            try{
                val release=api.release()
                label=if(release.code>context.releaseCode()){
                    update=release
                    "Download ${release.version} · ${release.bytes/1000000} MB"
                }else "Up to date · ${release.version}"
            }catch(e:CancellationException){throw e}catch(_:Exception){label="Check failed · try again"}
        }
    }){Text(label)}
}
