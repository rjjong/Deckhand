package com.mtgdeckhand.app

import android.content.Intent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.test.platform.app.InstrumentationRegistry
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import org.junit.Assert.*
import org.junit.Test

class PublicDeckUiTest {
    @Test fun publicDeckGridPagesAndOpensSelection(){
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
        fun click(label:String){
            var action=waitFor(label)
            while(!action.isClickable)action=requireNotNull(action.parent)
            assertTrue(action.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            Thread.sleep(450)
        }
        val calls=java.util.concurrent.atomic.AtomicInteger()
        val picked=java.util.concurrent.atomic.AtomicReference("")
        val deck=PublicDeck("abc","Goblins","Mage","commander")
        val feed=PublicDeckFeed{cursor->
            when(calls.incrementAndGet()){
                1->error("Temporary failure")
                2->PublicDeckPage(listOf(deck),"m1")
                else->{
                    assertEquals("m1",cursor)
                    PublicDeckPage(listOf(deck,deck.copy(name="Merfolk",id="mx-test")),null)
                }
            }
        }
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    PublicDeckGrid(feed,rememberLazyGridState(),0.dp){picked.set(it)}
                }}}
            }
            click("Couldn’t load public decks · Retry")
            click("Goblins")
            assertEquals("abc",picked.get())
            click("Merfolk")
            assertEquals("mx-test",picked.get())
            assertEquals(2,feed.decks.size)
            assertEquals(3,calls.get())
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
