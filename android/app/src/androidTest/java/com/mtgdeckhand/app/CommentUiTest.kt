package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Rect
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.atomic.AtomicReference

class CommentUiTest {
    @Test fun notificationsKeepSeparateTapTargets(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val context=inst.targetContext
        val manager=context.getSystemService(android.app.NotificationManager::class.java)
        val stamp=System.currentTimeMillis()
        val tokens=listOf("a".repeat(24),"b".repeat(24))
        val owner="test-$stamp"
        val prefs=context.alertPrefs()
        val data=com.google.gson.Gson().fromJson("""
            {"events":{"comments":$stamp},"activity":[
              {"token":"${tokens[0]}","stamp":$stamp,"body":"Mage replied on Elves · Hi","handle":"","deck":"deck:one","comment":2,"posted":42},
              {"token":"${tokens[1]}","stamp":${stamp-1},"body":"Mage liked your comment on Elves · Hello","handle":"","deck":"deck:one","comment":1,"posted":31}
            ]}
        """,GroupReply::class.java)
        try{
            assertTrue(manager.areNotificationsEnabled())
            context.socialAlerts(owner,data)
            fun posted()=manager.activeNotifications.filter{it.tag in tokens}
            for(i in 1..40){
                if(posted().size==2)break
                Thread.sleep(100)
            }
            val alerts=posted()
            assertEquals(2,alerts.size)
            assertNotEquals(alerts[0].notification.contentIntent,alerts[1].notification.contentIntent)
            for(event in data.activity.orEmpty()){
                val notification=alerts.single{it.tag==event.token}.notification
                assertEquals(event.body,notification.extras.getString(android.app.Notification.EXTRA_BIG_TEXT))
            }
            assertEquals(stamp.toString(),context.commentCursor(owner))
        }finally{
            tokens.forEach{manager.cancel(it,71)}
            prefs.edit().remove("seen:$owner:comments").apply()
        }
    }

    @Test fun onlyIncomingPendingTradesGetSeparateTapTargets(){
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val manager=context.getSystemService(android.app.NotificationManager::class.java)
        val stamp=System.currentTimeMillis()
        val owner="test-$stamp"
        val ids=(1..4).map{"trade-$stamp-$it"}
        val data=com.google.gson.Gson().fromJson("""
            {"events":{"trades":$stamp},"trades":[
              {"name":"Alice","id":"${ids[0]}","incoming":true,"state":"pending","requestedAt":$stamp},
              {"name":"Bob","id":"${ids[1]}","incoming":true,"state":"pending","requestedAt":$stamp},
              {"name":"Charlie","id":"${ids[2]}","incoming":true,"state":"active"},
              {"name":"Dana","id":"${ids[3]}","incoming":false,"state":"pending"}
            ]}
        """,GroupReply::class.java)
        try{
            context.socialAlerts(owner,data)
            fun posted()=manager.activeNotifications.filter{it.tag in ids}
            for(i in 1..40){
                if(posted().size>=2)break
                Thread.sleep(100)
            }
            val alerts=posted()
            assertEquals(ids.take(2).toSet(),alerts.map{it.tag}.toSet())
            assertNotEquals(alerts[0].notification.contentIntent,alerts[1].notification.contentIntent)
            ids.forEach{manager.cancel(it,72)}
            context.socialAlerts(owner,data)
            Thread.sleep(200)
            assertTrue(posted().isEmpty())
        }finally{
            ids.forEach{manager.cancel(it,72)}
            context.alertPrefs().edit().remove("seen:$owner:trades").apply()
        }
    }

    @Test fun cardAndReplyAreSeparateTapTargets(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        fun tap(label:String){
            val node=(1..60).firstNotNullOfOrNull{
                Thread.sleep(100)
                nodes(ui.rootInActiveWindow).find{it.text?.toString()==label}
            }?:error("Missing $label")
            val box=Rect().also{node.getBoundsInScreen(it)}
            val now=SystemClock.uptimeMillis()
            for(action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)){
                val event=MotionEvent.obtain(now,SystemClock.uptimeMillis(),action,box.left+16f,box.exactCenterY(),0)
                event.source=InputDevice.SOURCE_TOUCHSCREEN
                ui.injectInputEvent(event,true)
                event.recycle()
            }
            Thread.sleep(250)
        }
        val clicked=AtomicReference("")
        val post=GroupComment("Mage","@Sol Ring",System.currentTimeMillis(),"1",null,false,false,null,null,null,null,true)
        try{
            val tags=runBlocking{cardMentions(post.message){listOf(OracleRow("ring","Sol Ring","sol ring","","","",""))}}
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface(Modifier.padding(40.dp)){
                    CommentRow(CommentLine(post,post.id,3,false),tags,{clicked.set(it.name)},true,{clicked.set("reply")},{},{},highlight=true,like={clicked.set("like")},toggle={clicked.set("toggle")})
                }}}
            }
            tap("0")
            assertEquals("like",clicked.get())
            tap("Reply")
            assertEquals("reply",clicked.get())
            tap("▾ See less replies (3)")
            assertEquals("toggle",clicked.get())
            val visible=nodes(ui.rootInActiveWindow)
            fun bounds(text:String)=Rect().also{box->visible.first{it.text?.toString()==text}.getBoundsInScreen(box)}
            val reply=bounds("Reply")
            val fold=bounds("▾ See less replies (3)")
            assertTrue("Thread control $fold should be next to Reply $reply",
                fold.right<=reply.left && kotlin.math.abs(fold.centerY()-reply.centerY())<=2)
            tap("@Sol Ring")
            assertEquals("Sol Ring",clicked.get())
        }finally{
            inst.runOnMainSync{activity.finish()}
        }
    }
}
