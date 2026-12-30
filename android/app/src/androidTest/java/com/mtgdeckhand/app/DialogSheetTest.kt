package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Rect
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.OutlinedTextField
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.*
import org.junit.Test

internal fun dismissSheet() {
    val ui=InstrumentationRegistry.getInstrumentation().uiAutomation
    val sheetId=requireNotNull(ui.rootInActiveWindow).windowId
    assertTrue(ui.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK))
    // Material calls the dismiss callback only after the hide animation.
    // The accessibility tree can become idle before the dialog detaches.
    assertTrue("The sheet should have closed",(1..60).any{
        Thread.sleep(80)
        if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
        ui.rootInActiveWindow?.windowId?.let{id->id!=sheetId}==true
    })
    ui.waitForIdle(180,5000)
}

internal fun android.app.UiAutomation.touchSheet(x:Int,start:Int,end:Int=start,fast:Boolean=false){
    val down=SystemClock.uptimeMillis()
    fun send(action:Int,y:Int){
        val e=MotionEvent.obtain(down,SystemClock.uptimeMillis(),action,x.toFloat(),y.toFloat(),0)
        e.source=InputDevice.SOURCE_TOUCHSCREEN
        try{assertTrue("Could not inject action $action at ($x,$y)",injectInputEvent(e,true))}finally{e.recycle()}
    }
    send(MotionEvent.ACTION_DOWN,start)
    val steps=if(fast)5 else 16
    if(start!=end)for(i in 1..steps){
        SystemClock.sleep(if(fast)6 else 12)
        send(MotionEvent.ACTION_MOVE,start+(end-start)*i/steps)
    }
    if(!fast)SystemClock.sleep(50)
    send(MotionEvent.ACTION_UP,end)
}

class DialogSheetTest {
    private val inst=InstrumentationRegistry.getInstrumentation()
    private val ui=inst.uiAutomation
    private val status=AtomicInteger()
    private val events=LinkedBlockingQueue<String>()
    private val list=LazyListState(firstVisibleItemIndex=60)

    private fun bounds(text:String,scrollToText:Boolean=false):Rect {
        fun find(node:AccessibilityNodeInfo?):Rect? {
            if(node==null)return null
            if(node.text?.toString().equals(text,ignoreCase=true))return Rect().also{node.getBoundsInScreen(it)}
            return (0 until node.childCount).firstNotNullOfOrNull{find(node.getChild(it))}
        }
        fun scroll(node:AccessibilityNodeInfo?):Boolean {
            if(node==null)return false
            if(node.isScrollable && node.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD))return true
            return (0 until node.childCount).any{scroll(node.getChild(it))}
        }
        repeat(70){attempt->
            if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
            find(ui.rootInActiveWindow)?.let { if(!it.isEmpty)return it }
            if(scrollToText && attempt%12==10 && scroll(ui.rootInActiveWindow))Thread.sleep(400)
            Thread.sleep(80)
        }
        error("Missing $text")
    }

    private fun withSheet(check:(Rect,Int,Int)->Unit){
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        try {
            inst.runOnMainSync{
                activity.enableEdgeToEdge()
                activity.setContent{GuildTheme{
                    var open by remember{mutableStateOf(true)}
                    fun close(action:String){events.add(action);open=false}
                    status.set(WindowInsets.safeDrawing.getTop(LocalDensity.current))
                    Canvas(Modifier.fillMaxSize()){
                        // Solid red under the left side, narrow stripes under the right.
                        drawRect(Color.Red)
                        val band=4.dp.toPx()
                        for(n in 0..(size.width/(4*band)).toInt()){
                            drawRect(Color.Blue,Offset(size.width/2+n*2*band,0f),Size(band,size.height))
                        }
                    }
                    if(open) SheetDialog(
                        onDismissRequest={close("dismiss")},
                        title={Text("Test editor")},
                        text={
                            LazyColumn(Modifier.fillMaxSize(),state=list){
                                items(120){Text("Row $it",Modifier.fillMaxWidth().height(52.dp))}
                            }
                        }
                    )
                }}
            }
            bounds("Test editor")
            // The accessibility tree can appear before the opening transition
            // and the new dialog window have finished taking input focus.
            ui.waitForIdle(650,6000)
            val screen=activity.window.decorView
            check(bounds("Test editor"),screen.width,screen.height)
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    private fun expect(action:String){
        assertEquals(action,events.poll(4,TimeUnit.SECONDS))
        inst.waitForIdleSync()
        Thread.sleep(350)
        assertTrue("Dismissal should run once",events.isEmpty())
    }

    private fun contrast(image:Bitmap,y:Int):Int{
        val values=(image.width*6/10..image.width*8/10).map{android.graphics.Color.red(image.getPixel(it,y))}
        return values.max()-values.min()
    }

    @Test fun keyboardLeavesTheFocusedFieldVisibleAtTheEndOfALongEditor(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        val focused=java.util.concurrent.atomic.AtomicBoolean()
        val keyboard=AtomicInteger()
        val focus=FocusRequester()
        val interaction=MutableInteractionSource()
        lateinit var field:androidx.compose.ui.layout.LayoutCoordinates
        fun fieldBounds()=Rect().also{rect->
            inst.runOnMainSync{
                // Read the current animated sheet offset after the transition.
                val pos=field.positionInWindow()
                val x=pos.x.toInt()
                val y=pos.y.toInt()
                rect.set(x,y,x+field.size.width,y+field.size.height)
            }
        }
        try{
            inst.runOnMainSync{
                activity.enableEdgeToEdge()
                activity.setContent{GuildTheme{
                    SheetDialog(onDismissRequest={},title={Text("Test editor")},text={
                        focused.set(interaction.collectIsFocusedAsState().value)
                        keyboard.set(WindowInsets.ime.getBottom(LocalDensity.current))
                        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState(Int.MAX_VALUE))){
                            Spacer(Modifier.height(1400.dp))
                            OutlinedTextField("Target",{},singleLine=true,interactionSource=interaction,
                                modifier=Modifier.fillMaxWidth().focusRequester(focus)
                                    .onGloballyPositioned{field=it})
                        }
                    })
                }}
            }
            bounds("Test editor")
            ui.waitForIdle(500,5000)
            val before=fieldBounds()
            inst.runOnMainSync{focus.requestFocus()}
            val active=(1..60).any{Thread.sleep(50);focused.get() && keyboard.get()>0}
            assertTrue("Expected a focused field at $before and an open keyboard (focus ${focused.get()}, IME ${keyboard.get()})",active)
            ui.waitForIdle(650,5000)
            val after=fieldBounds()
            val bottom=activity.window.decorView.height-keyboard.get()
            assertTrue("The field should be entirely above the keyboard ($after, limit $bottom)",after.bottom<=bottom+1)
            assertTrue("The field should be below the title",after.top>=bounds("Test editor").bottom)
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun scannerSwipePersistsTheLatestChangeWhenReopened(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        val prefs=activity.scannerPrefs()
        val before=prefs.getString("options",null)
        val open=mutableStateOf(true)
        var options=ScanOptions()
        try {
            inst.runOnMainSync{
                activity.enableEdgeToEdge()
                activity.setContent{GuildTheme{
                    if(open.value)ScanSettings(options,{open.value=false;events.add("cancel")}){
                        open.value=false
                        events.add("save")
                    } else Text("Scanner closed")
                }}
            }
            fun slider(node:AccessibilityNodeInfo?):AccessibilityNodeInfo?{
                if(node==null)return null
                if(node.contentDescription?.toString()=="Same name cooldown")return node
                return (0 until node.childCount).firstNotNullOfOrNull{slider(node.getChild(it))}
            }
            bounds("Card scanner")
            ui.waitForIdle(500,5000)
            bounds("Same name cooldown  0 ms",scrollToText=true)
            val control=requireNotNull(slider(ui.rootInActiveWindow))
            assertTrue(control.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SET_PROGRESS.id,android.os.Bundle().apply{
                putFloat(AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE,750f)
            }))
            bounds("Same name cooldown  750 ms",scrollToText=true)
            val screen=activity.window.decorView
            ui.touchSheet(screen.width/2,bounds("Card scanner").centerY(),screen.height*9/10)
            expect("save")
            bounds("Scanner closed")
            inst.runOnMainSync{options=activity.scanOptions();open.value=true}
            assertEquals(750,options.nameCooldownMs)
            bounds("Same name cooldown  750 ms",scrollToText=true)
        } finally {
            inst.runOnMainSync{activity.finish()}
            prefs.edit().putString("options",before).apply()
        }
    }

    @Test fun exposedBackdropDismissesAndRestoresSharpContent()=withSheet{title,width,_->
        val before=ui.takeScreenshot()
        val y=try{
            val first=status.get()+3
            val below=(first until title.top).firstOrNull{row->
                val color=before.getPixel(width/3,row)
                android.graphics.Color.red(color)-android.graphics.Color.green(color)<50
            }?:title.top
            assertTrue("No exposed backdrop below the status bar ($first..$below)",below-first>8)
            val middle=(first+below)/2
            if(supportsBlur)assertTrue("Backdrop should blur the stripes",contrast(before,middle)<24)
            middle
        }finally{before.recycle()}
        ui.touchSheet(width/3,y)
        expect("dismiss")
        val after=ui.takeScreenshot()
        try{assertTrue("Dismissal should clear the blur",contrast(after,y)>210)}
        finally{after.recycle()}
    }

    @Test fun draggingTheTitleDownDismissesTheSheet()=withSheet{title,width,height->
        ui.touchSheet(width/2,title.centerY(),height*8/10)
        expect("dismiss")
    }

    private fun expectRestingTitle(title:Rect){
        // A spring returning the sheet to its anchor can continue after
        // accessibility reports idle. Check its actual screen coordinates.
        repeat(30){
            Thread.sleep(80)
            assertTrue("The sheet was dismissed",events.isEmpty())
            if(bounds("Test editor")==title)return
        }
        assertEquals(title,bounds("Test editor"))
    }

    @Test fun shortFlickReturnsToRestAndBackdropStillWorks()=withSheet{title,width,height->
        ui.touchSheet(width/2,title.centerY(),title.centerY()+height/10,fast=true)
        ui.waitForIdle(600,4000)
        assertTrue("A quick short flick should not dismiss the sheet",events.isEmpty())
        expectRestingTitle(title)
        ui.touchSheet(width/2,status.get()+4)
        expect("dismiss")
    }

    @Test fun reachingTheFirstRowNeedsANewLongPullToDismiss(){
        list.requestScrollToItem(1)
        withSheet{title,width,height->
            val start=height/3
            ui.touchSheet(width/2,start,height*9/10)
            ui.waitForIdle(600,4000)
            assertFalse(list.canScrollBackward)
            assertTrue("A swipe ending at the top must stay in the list",events.isEmpty())
            expectRestingTitle(title)
            ui.touchSheet(width/2,start,start+height/10,fast=true)
            ui.waitForIdle(600,4000)
            assertTrue("Short flicks at the top should not close the sheet",events.isEmpty())
            expectRestingTitle(title)
            ui.touchSheet(width/2,start,height*9/10)
            expect("dismiss")
        }
    }

    @Test fun scrolledListConsumesDownwardDragAndSystemBackDismisses()=withSheet{title,width,height->
        ui.touchSheet(width/2,height*4/10,height*6/10)
        inst.waitForIdleSync()
        Thread.sleep(400)
        assertTrue("The list should scroll towards its start",list.firstVisibleItemIndex in 1..59)
        assertTrue("Scrolling must leave the editor open",events.isEmpty())
        assertEquals(title,bounds("Test editor"))
        dismissSheet()
        expect("dismiss")
    }
}
