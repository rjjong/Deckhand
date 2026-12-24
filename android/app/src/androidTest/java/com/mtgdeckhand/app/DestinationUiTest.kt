package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.animation.core.tween
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class DestinationUiTest {
    @Test fun moveAndProxyDestinationsThenScrollAndTapStack(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val app=inst.targetContext
        val activity=inst.startActivitySync(Intent(app,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        fun waitFor(label:String):AccessibilityNodeInfo{
            repeat(80){
                nodes(ui.rootInActiveWindow).find{it.text?.toString()==label || it.contentDescription?.toString()==label}?.let{return it}
                Thread.sleep(100)
            }
            error("Missing $label")
        }
        fun click(node:AccessibilityNodeInfo){
            var action=node
            while(!action.isClickable)action=requireNotNull(action.parent)
            assertTrue(action.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            Thread.sleep(300)
        }
        val cards=List(64){Copy("deck","name:$it","Spell $it")}
        val red=Shelf("deck","Dragons","Commander")
        val bind=Shelf("binder","Treasures")
        val metrics=mapOf("deck" to ShelfMetrics(null,false,"UR"))
        val scrolled=java.util.concurrent.CountDownLatch(1)
        val tapped=java.util.concurrent.atomic.AtomicReference<String>()
        try{
            inst.runOnMainSync{
                activity.setContent{
                    GuildTheme{Surface{
                        var step by remember{mutableIntStateOf(0)}
                        if(step<4){
                            val card=if(step==0)Copy("unsorted","name:Test","Test") else Copy("","aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee","Test")
                            Destination(Transfer(picks=listOf(card),moving=step==0,wantsOnly=step==3),listOf(bind,red),metrics,null,{},allowWants=true,
                                wantLists=if(step==3)listOf(WantList("test","Cube picks")) else emptyList()){dest,proxy,foil->
                                if(!foil && ((step==0 && dest==bind && !proxy) || (step==1 && dest.id=="wants" && !proxy) || (step==2 && dest==red && proxy) || (step==3 && dest.id=="want-list:test" && !proxy)))step++
                            }
                        }else{
                            val grid=rememberLazyGridState()
                            CardGrid(cards,state=grid,stack=true,deckStyle=true){tapped.set(it.name)}
                            LaunchedEffect(grid){
                                withFrameNanos{}
                                val h=grid.layoutInfo.viewportEndOffset.toFloat()
                                grid.animateScrollBy(h*1.6f,tween(300))
                                grid.animateScrollBy(-h*.8f,tween(450))
                                scrolled.countDown()
                            }
                        }
                    }}
                }
            }
            waitFor("Move Cards To")
            waitFor("Test")
            waitFor("BINDERS")
            waitFor("COLLECTION")
            waitFor("Current location")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text=="Proxy"})
            click(waitFor("Treasures"))
            waitFor("Add Cards To")
            click(waitFor("Proxy"))
            click(waitFor("Add to Wants"))
            waitFor("DECKS")
            waitFor("Blue, Red")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text=="Commander" || it.text=="Treasures"})
            click(waitFor("Dragons"))
            click(waitFor("Cube picks"))
            assertTrue(scrolled.await(8,java.util.concurrent.TimeUnit.SECONDS))
            Thread.sleep(500)
            val strips=nodes(ui.rootInActiveWindow).filter{it.text?.startsWith("Spell ")==true}
            val expanded=strips.single{node->
                val bounds=Rect().also{node.parent.getBoundsInScreen(it)}
                bounds.height()>bounds.width()
            }
            val bounds=Rect().also{expanded.parent.getBoundsInScreen(it)}
            val start=android.os.SystemClock.uptimeMillis()
            for(action in listOf(android.view.MotionEvent.ACTION_DOWN,android.view.MotionEvent.ACTION_UP)){
                val event=android.view.MotionEvent.obtain(start,android.os.SystemClock.uptimeMillis(),action,
                    bounds.exactCenterX(),bounds.exactCenterY(),0)
                event.source=android.view.InputDevice.SOURCE_TOUCHSCREEN
                try{assertTrue(ui.injectInputEvent(event,true))}finally{event.recycle()}
            }
            inst.waitForIdleSync()
            assertEquals(expanded.text.toString(),tapped.get())
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
