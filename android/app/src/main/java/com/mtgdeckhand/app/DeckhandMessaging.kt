package com.mtgdeckhand.app

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.os.Build
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.channels.Channel

internal const val REGISTER_PUSH=1392
private const val CHECK_PUSH=1393
internal val socialWake=Channel<Unit>(Channel.CONFLATED)

internal fun Context.registerPush(enabled:Boolean){
    if(FirebaseApp.getApps(this).isEmpty())return
    if(enabled)FirebaseMessaging.getInstance().register()
    else scheduleRegistration("")
}

private fun Context.scheduleRegistration(fid:String){
    val job=JobInfo.Builder(REGISTER_PUSH,ComponentName(this,SocialAlerts::class.java))
        .setExtras(android.os.PersistableBundle().apply{putString("fid",fid)})
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setOverrideDeadline(0).build()
    getSystemService(JobScheduler::class.java).schedule(job)
}

internal suspend fun sendPushRegistration(session:Session,kinds:String,device:String){
    if(device.isEmpty() && kinds.isNotEmpty())return
    accountApi.group(session.cookie,session.csrf,mapOf("op" to "android-push","device" to device,"kinds" to kinds))
}

class DeckhandMessaging:FirebaseMessagingService(){
    override fun onRegistered(fid:String){scheduleRegistration(fid)}

    override fun onMessageReceived(message:RemoteMessage){
        if(message.data["sync"]!="playgroup")return
        socialWake.trySend(Unit)
        // The payload contains no account data. Check the current session in a
        // scheduler job so the network request can outlive this callback.
        val jobs=getSystemService(JobScheduler::class.java)
        fun check(expedited:Boolean):JobInfo {
            val builder=JobInfo.Builder(CHECK_PUSH,ComponentName(this,SocialAlerts::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            if(expedited && Build.VERSION.SDK_INT>=31)builder.setExpedited(true)
            else builder.setOverrideDeadline(0)
            return builder.build()
        }
        if(jobs.schedule(check(true))==JobScheduler.RESULT_FAILURE)jobs.schedule(check(false))
    }
}
