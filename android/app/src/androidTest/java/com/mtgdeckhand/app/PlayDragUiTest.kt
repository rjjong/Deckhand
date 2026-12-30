package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Rect
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

// Android can present its one-time immersive mode hint over the play table
// on a fresh device. Dismiss only that system prompt, never app content.
internal fun dismissPlayHint(nodes:List<AccessibilityNodeInfo>){
    if(nodes.any{it.text?.toString()=="Viewing full screen"}){
        nodes.firstOrNull{it.text?.toString()=="Got it" && it.packageName?.startsWith("com.mtgdeckhand")==false}
            ?.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }
}

class PlayDragUiTest {
    private val inst=InstrumentationRegistry.getInstrumentation()
    private val ui=inst.uiAutomation

    private fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
        if(root==null)return emptyList()
        return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
    }

    private fun find(label:String):AccessibilityNodeInfo{
        repeat(60){
            if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
            val visible=nodes(ui.rootInActiveWindow)
            dismissPlayHint(visible)
            visible.firstOrNull{
                it.text?.toString()==label || it.contentDescription?.toString()==label
            }?.let{return it}
            Thread.sleep(100)
        }
        error("Missing $label in "+nodes(ui.rootInActiveWindow).mapNotNull{it.text ?: it.contentDescription})
    }

    // Use real touch events for taps and drags. Accessibility actions alone
    // never exercise gesture arbitration with the scrollable card strips.
    private fun touch(from:String,to:String=from,pause:Long=0){
        ui.waitForIdle(250,3000)
        val source=Rect().also{find(from).getBoundsInScreen(it)}
        val dest=Rect().also{find(to).getBoundsInScreen(it)}
        val start=SystemClock.uptimeMillis()
        fun send(action:Int,progress:Float){
            val event=MotionEvent.obtain(start,SystemClock.uptimeMillis(),action,
                source.centerX()+(dest.centerX()-source.centerX())*progress,
                source.centerY()+(dest.centerY()-source.centerY())*progress,0)
            event.source=InputDevice.SOURCE_TOUCHSCREEN
            try{assertTrue(ui.injectInputEvent(event,true))}finally{event.recycle()}
        }
        send(MotionEvent.ACTION_DOWN,0f)
        if(pause>0)Thread.sleep(pause)
        if(from!=to)for(i in 1..16){
            Thread.sleep(14)
            send(MotionEvent.ACTION_MOVE,i/16f)
        }
        send(MotionEvent.ACTION_UP,1f)
    }

    @Test fun moveCopiesBetweenAllZonesAndReturnACommander(){
        val deck=Shelf("deck:test","Test deck","commander")
        val copies=listOf(Copy(deck.id,"name:Forest","Forest",qty=12),
            Copy(deck.id,"name:Omnath","Omnath","Commander"),Copy(deck.id,"name:Partner","Partner","Commander"))
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        try{
            inst.runOnMainSync{
                activity.enableEdgeToEdge()
                activity.setContent{GuildTheme{DeckPlayTest(deck,copies,emptyMap()) {}}}
            }
            touch("Keep 7")
            find("Command zone, Partner")
            touch("Hand, Forest","Battlefield")
            find("Hand · 6")
            touch("Battlefield, Forest")
            touch("Battlefield, Forest, Tapped","Graveyard · 0",180)
            find("Graveyard · 1")
            touch("Command zone, Omnath","Graveyard · 1")
            find("Command zone · 1")
            touch("Library · 5","Exile · 0")
            find("Library · 4")
            touch("Exile · 1","Hand · 6")
            find("Hand · 7")
            touch("Graveyard · 2")
            touch("Graveyard, Forest","Battlefield",180)
            find("Battlefield, Forest")
            touch("Graveyard · 1","Command zone · 1")
            find("Command zone, Omnath")
            find("Command zone, Partner")
            touch("Battlefield, Forest","Library · 4",180)
            touch("Library bottom")
            find("Library · 5")
            touch("Undo")
            find("Battlefield, Forest")
            find("Library · 4")
            touch("Command zone, Partner","Library · 4")
            touch("Library bottom")
            touch("Library · 5")
            find("Library, Forest")
            touch("Search library")
            val search=generateSequence(find("Find a card")){it.parent}.first{it.isEditable}
            assertTrue(search.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,android.os.Bundle().apply{
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,"partner")
            }))
            touch("Library, Partner","Exile · 0",180)
            find("Exile · 1")
            find("Library · 4")
            touch("Exile · 1","Command zone · 1")
            find("Command zone, Partner")
            // A non-commander has no valid drop in this area.
            touch("Battlefield, Forest","Command zone · 2",180)
            find("Move cancelled")
            find("Battlefield, Forest")
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
