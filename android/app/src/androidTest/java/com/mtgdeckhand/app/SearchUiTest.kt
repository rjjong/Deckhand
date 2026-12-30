package com.mtgdeckhand.app

import android.content.Intent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

// Compose can expose a section label on the heading itself or as its child.
internal fun assertFilterHeading(title:String){
    val ui=InstrumentationRegistry.getInstrumentation().uiAutomation
    fun find(node:AccessibilityNodeInfo?,inHeading:Boolean=false):Boolean{
        if(node==null)return false
        val heading=inHeading || node.isHeading
        if(heading && node.text?.toString()==title)return true
        return (0 until node.childCount).any{find(node.getChild(it),heading)}
    }
    assertTrue("Missing filter heading $title",(1..30).any{
        if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
        if(find(ui.rootInActiveWindow))true else {Thread.sleep(100);false}
    })
}

class SearchUiTest {
    @Test fun clearFiltersAndOpenShareSheet(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        fun tap(label:String){
            repeat(60){
                val all=nodes(ui.rootInActiveWindow)
                var node=all.find{it.text?.toString()==label || it.contentDescription?.toString()==label}
                while(node!=null){
                    if(node.isClickable){
                        assertTrue(node.performAction(AccessibilityNodeInfo.ACTION_CLICK))
                        Thread.sleep(400)
                        return
                    }
                    node=node.parent
                }
                if(label=="Share app" && it%5==0)all.firstOrNull{n->n.isScrollable}?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
                Thread.sleep(100)
            }
            error("Cannot find $label")
        }
        val chooser=inst.addMonitor(android.content.IntentFilter(Intent.ACTION_CHOOSER),null,true)
        try{
            inst.runOnMainSync{
                val cache=androidx.lifecycle.ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{Search(cache,{},{},null,{_,_->},{})}}}
            }
            tap("Advanced search")
            assertFilterHeading("CARD PROPERTIES")
            tap("Any")
            tap("Creature")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.contentDescription?.toString() in listOf("Apply filters","Back")})
            dismissSheet()
            tap("Clear filters")
            assertTrue("Clear filters should disappear after resetting", (1..50).any{
                Thread.sleep(100)
                nodes(ui.rootInActiveWindow).none{it.contentDescription=="Clear filters"}
            })
            tap("Advanced search")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text?.toString()=="Creature"})
            dismissSheet()
            inst.runOnMainSync{
                val models=androidx.lifecycle.ViewModelProvider(activity)
                val cache=models[OfflineCards::class.java]
                val account=models[AccountModel::class.java]
                activity.setContent{GuildTheme{Surface{MobileHub(account,cache,"Menu",{},{},{},{})}}}
            }
            tap("Share app")
            assertEquals(1,chooser.hits)
        }finally{
            inst.removeMonitor(chooser)
            inst.runOnMainSync{activity.finish()}
        }
    }

    @Test fun selectAcrossPages(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        fun tap(label:String,hold:Boolean=false){
            val action=if(hold)AccessibilityNodeInfo.ACTION_LONG_CLICK else AccessibilityNodeInfo.ACTION_CLICK
            repeat(45){
                var node=nodes(ui.rootInActiveWindow).find{if(label.toIntOrNull()!=null)it.text?.toString()==label else it.text?.contains(label)==true || it.contentDescription==label}
                while(node!=null){
                    if(node.actionList.any{it.id==action}){
                        assertTrue(node.performAction(action))
                        Thread.sleep(350)
                        return
                    }
                    node=node.parent
                }
                Thread.sleep(100)
            }
            error("Cannot press $label")
        }
        val added=java.util.concurrent.CopyOnWriteArrayList<Pair<List<Copy>,Boolean>>()
        val requests=java.util.concurrent.atomic.AtomicInteger()
        val cards=(1..30).map{Copy("","name:$it","Result $it.")}
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    var more by remember{mutableStateOf(true)}
                    SearchResults(if(more)cards.take(22) else cards,more,{
                        requests.incrementAndGet()
                        more=false
                    },0.dp,{items,deck->added.add(items to deck)},{error("Opened instead of selecting")})
                }}}
            }
            tap("Result 1.",true)
            assertEquals(0,requests.get())
            for(i in 1..25){
                val all=nodes(ui.rootInActiveWindow)
                if(all.any{it.text?.contains("Result 30.")==true})break
                all.firstOrNull{it.isScrollable}?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
                Thread.sleep(320)
            }
            assertFalse(nodes(ui.rootInActiveWindow).any{it.contentDescription=="Back to top"})
            tap("Result 30.")
            assertEquals(1,requests.get())
            tap("2")
            tap("Add to binder")
            assertEquals(listOf(cards.first(),cards.last()) to false,added.single())
            tap("Result 30.",true)
            tap("1")
            tap("Add to deck")
            assertEquals(listOf(cards.last()) to true,added.last())
            tap("Back to top")
            assertTrue((1..30).any{
                Thread.sleep(100)
                nodes(ui.rootInActiveWindow).any{it.text?.contains("Result 1.")==true}
            })
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
