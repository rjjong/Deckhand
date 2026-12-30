package com.mtgdeckhand.app

import android.Manifest
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
data class PreviewRelease(val code:Long,val version:String,val bytes:Long,val sha256:String)
private const val JOB=1390
private const val CHANNEL="deckhand_daily"
internal fun Context.alertPrefs()=getSharedPreferences("alerts",0)
internal fun Context.releaseCode()=packageManager.getPackageInfo(packageName,0).longVersionCode
private fun Context.canNotify()=getSystemService(NotificationManager::class.java).areNotificationsEnabled()
internal fun nextCheck(now:ZonedDateTime):Long{
    val today=now.toLocalDate().atTime(13,0).atZone(now.zone)
    return Duration.between(now,if(today>now)today else today.plusDays(1)).toMillis()
}

internal fun Context.scheduleSocialAlerts(){
    val jobs=getSystemService(JobScheduler::class.java)
    val prefs=alertPrefs()
    val enabled=canNotify() && socialTypes.keys.any{prefs.getBoolean(it,true)}
    registerPush(enabled)
    if(enabled){
        if(jobs.getPendingJob(1391)!=null)return
        jobs.schedule(JobInfo.Builder(1391,ComponentName(this,SocialAlerts::class.java))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).setPeriodic(900000L).build())
    }else jobs.cancel(1391)
}

@Composable
internal fun PlaygroupNotifications(active:Boolean){
    val context=LocalContext.current
    androidx.lifecycle.compose.LifecycleResumeEffect(active){
        if(active)context.scheduleSocialAlerts()
        onPauseOrDispose{}
    }
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){
        if(it)context.scheduleSocialAlerts()
    }
    LaunchedEffect(active){
        if(!active)return@LaunchedEffect
        val prefs=context.alertPrefs()
        val fresh=socialTypes.keys.filterNot{prefs.contains(it)}
        if(fresh.isNotEmpty()){
            val editor=prefs.edit()
            val now=System.currentTimeMillis()
            fresh.forEach{editor.putBoolean(it,true).putLong("since:$it",now)}
            editor.apply()
            if(!context.canNotify() && Build.VERSION.SDK_INT>=33)
                permission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        context.scheduleSocialAlerts()
    }
}

private fun Context.scheduleAlerts(){
    scheduleSocialAlerts()
    val jobs=getSystemService(JobScheduler::class.java)
    val prefs=alertPrefs()
    if(listOf("spoilers","updates").none{prefs.getBoolean(it,false)}){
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
                val intent=Intent(this@DailyAlerts,MainActivity::class.java).putExtra("screen",id).putExtra("update",update)
                val tap=PendingIntent.getActivity(this@DailyAlerts,id,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                manager.notify(id,Notification.Builder(this@DailyAlerts,CHANNEL)
                    .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Deckhand").setContentText(text)
                    .setContentIntent(tap).setAutoCancel(true).build())
            }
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
fun NotificationSettings(close:()->Unit){
    val context=LocalContext.current
    val prefs=context.alertPrefs()
    val choices=mapOf("updates" to "Android updates","spoilers" to "Unseen spoilers")+socialTypes
    val initial=remember{choices.keys.filter{prefs.getBoolean(it,it in socialTypes)}.toSet()}
    var enabled by remember{mutableStateOf(initial)}
    var denied by remember{mutableStateOf(false)}
    fun save(){
        prefs.edit().also{editor->choices.keys.forEach{key->
            if(key in enabled && !prefs.getBoolean(key,false))editor.putLong("since:$key",System.currentTimeMillis())
            editor.putBoolean(key,key in enabled)}}.apply()
        context.scheduleAlerts()
        close()
    }
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){denied=!it}
    SheetDialog(onDismissRequest={
        if(enabled!=initial)save() else close()
    },title={Text("Notifications")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            Text("Daily check around 13:00 Amsterdam time. Android may delay delivery.")
            choices.forEach{(key,label)->
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text(label,Modifier.weight(1f))
                    CompactSwitch(key in enabled,{
                        enabled=if(it)enabled+key else enabled-key
                        if(it && !context.canNotify()){
                            if(Build.VERSION.SDK_INT>=33 && !denied)permission.launch(Manifest.permission.POST_NOTIFICATIONS)
                            else denied=true
                        }
                    })
                }
            }
            if(denied)TextButton(onClick={
                context.startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,context.packageName))
            }){Text("Open Android notification settings")}
        }
    })
}

private val socialTypes=mapOf("friends" to "Friend requests","comments" to "Deck comments, replies and reactions","trades" to "Trade requests","events" to "Events")

internal fun Context.commentCursor(owner:String):String{
    val prefs=alertPrefs()
    return maxOf(prefs.getLong("seen:$owner:comments",0),prefs.getLong("since:comments",0)).toString()
}

@Synchronized
internal fun Context.socialAlerts(owner:String,reply:GroupReply){
    val events=reply.events.orEmpty()
    val prefs=alertPrefs()
    val manager=getSystemService(NotificationManager::class.java)
    socialTypes.keys.forEachIndexed{i,kind->
        val stamp=events[kind]?:return@forEachIndexed
        val key="seen:$owner:$kind"
        if(stamp<=prefs.getLong(key,0))return@forEachIndexed
        if(prefs.getBoolean(kind,true) && stamp>prefs.getLong("since:$kind",0) && canNotify()){
            val channel="playgroup_$kind"
            manager.createNotificationChannel(NotificationChannel(channel,socialTypes.getValue(kind),NotificationManager.IMPORTANCE_DEFAULT))
            if(kind=="events"){
                val since=maxOf(prefs.getLong(key,0),prefs.getLong("since:events",0))
                for(event in reply.eventAlerts.orEmpty().asReversed()){
                    if(event.stamp<=since || !prefs.getBoolean("limited:"+event.kind,true))continue
                    val intent=Intent(this,MainActivity::class.java)
                        .setAction(Intent.ACTION_VIEW).setData(Uri.parse("https://mtgdeckhand.com/g/draft-"+event.code))
                    val tap=PendingIntent.getActivity(this,74,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                    manager.notify(event.code,74,Notification.Builder(this,channel)
                        .setSmallIcon(android.R.drawable.ic_dialog_info)
                        .setContentTitle("Deckhand · Events").setContentText(event.body)
                        .setStyle(Notification.BigTextStyle().bigText(event.body)).setContentIntent(tap)
                        .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).build())
                }
                prefs.edit().putLong(key,stamp).apply()
                return@forEachIndexed
            }
            if(kind=="trades" && reply.trades!=null){
                val since=maxOf(prefs.getLong(key,0),prefs.getLong("since:trades",0))
                for(event in reply.tradeAlerts.orEmpty().asReversed()){
                    if(event.stamp<=since)continue
                    val intent=Intent(this,MainActivity::class.java)
                        .setAction("com.mtgdeckhand.TRADE."+event.room).putExtra("tradeRequest",event.room)
                    val tap=PendingIntent.getActivity(this,72,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                    manager.notify(event.room,72,Notification.Builder(this,channel)
                        .setSmallIcon(android.R.drawable.ic_dialog_info)
                        .setContentTitle("Deckhand · Trade").setContentText(event.body)
                        .setStyle(Notification.BigTextStyle().bigText(event.body)).setContentIntent(tap)
                        .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).build())
                }
                for(invite in reply.trades){
                    if(invite.remote)continue
                    if(!invite.incoming || invite.state!="pending" || (invite.requestedAt?:stamp)<=since)continue
                    val intent=Intent(this,MainActivity::class.java)
                        .setAction("com.mtgdeckhand.TRADE."+invite.id).putExtra("tradeRequest",invite.id)
                    val tap=PendingIntent.getActivity(this,72,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                    manager.notify(invite.id,72,Notification.Builder(this,channel)
                        .setSmallIcon(android.R.drawable.ic_dialog_info)
                        .setContentTitle("Deckhand · Trade request").setContentText(invite.name+" invited you to trade.")
                        .setContentIntent(tap).setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).build())
                }
                prefs.edit().putLong(key,stamp).apply()
                return@forEachIndexed
            }
            if(kind=="comments" && reply.activity!=null){
                val since=commentCursor(owner).toLong()
                for(event in reply.activity.asReversed()){
                    if(event.stamp<=since)continue
                    val intent=Intent(this,MainActivity::class.java)
                        .setAction("com.mtgdeckhand.COMMENT."+event.token)
                        .putExtra("commentEvent",event.token)
                    val tap=PendingIntent.getActivity(this,71,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                    manager.notify(event.token,71,Notification.Builder(this,channel)
                        .setSmallIcon(android.R.drawable.ic_dialog_info)
                        .setContentTitle("Deckhand · Comments").setContentText(event.body)
                        .setStyle(Notification.BigTextStyle().bigText(event.body))
                        .setVisibility(Notification.VISIBILITY_PRIVATE)
                        .setWhen(event.stamp).setContentIntent(tap).setAutoCancel(true).build())
                }
                prefs.edit().putLong(key,stamp).apply()
                return@forEachIndexed
            }
            val intent=Intent(this,MainActivity::class.java).putExtra("screen",7)
            val tap=PendingIntent.getActivity(this,70+i,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val message=when(kind){
                "friends"->"You have a new friend request."
                "trades"->"A friend requested a trade."
                else->"New deck comment, reply or reaction."
            }
            manager.notify(70+i,Notification.Builder(this,channel).setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("Deckhand · Playgroup").setContentText(message).setContentIntent(tap).setAutoCancel(true).build())
        }
        prefs.edit().putLong(key,stamp).apply()
    }
}

class SocialAlerts:JobService(){
    private val running=java.util.concurrent.ConcurrentHashMap<Int,Job>()
    override fun onStartJob(params:JobParameters):Boolean{
        val task=CoroutineScope(Dispatchers.IO).launch(start=CoroutineStart.LAZY){
            try{
                val store=WorkspaceStore(applicationContext)
                store.session()?.let{s->
                    if(params.jobId==REGISTER_PUSH){
                        val prefs=alertPrefs()
                        sendPushRegistration(s,socialTypes.keys.filter{canNotify() && prefs.getBoolean(it,true)}.joinToString(","),
                            params.extras.getString("fid").orEmpty())
                        return@let
                    }
                    val reply=accountApi.group(s.cookie,s.csrf,mapOf("op" to "alerts","federation" to "friends-v1","since" to commentCursor(s.owner)))
                    ensureActive()
                    if(store.session()?.owner==s.owner)socialAlerts(s.owner,reply)
                }
            }catch(e:CancellationException){throw e}catch(e:Exception){
                if(isActive)jobFinished(params,e is java.io.IOException || e is java.util.concurrent.TimeoutException ||
                    (e is retrofit2.HttpException && e.code()>=500))
                return@launch
            }
            if(isActive)jobFinished(params,false)
        }
        running.put(params.jobId,task)?.cancel()
        task.invokeOnCompletion{running.remove(params.jobId,task)}
        task.start()
        return true
    }
    override fun onStopJob(params:JobParameters):Boolean{running.remove(params.jobId)?.cancel();return true}
}
