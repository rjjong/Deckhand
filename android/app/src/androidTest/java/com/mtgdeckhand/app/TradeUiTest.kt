package com.mtgdeckhand.app

import android.content.Intent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.test.platform.app.InstrumentationRegistry
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.Column
import org.junit.Assert.*
import org.junit.Test

class TradeUiTest {
    @Test fun tradeTabsAndBadges(){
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
        val friend=TradeInvite("Bea","mage-test","shared",false,"active")
        val other=Trade(emptyList(),emptyList(),"Sam")
        val draft=Trade(emptyList(),emptyList(),"Alex",drafts=listOf(other))
        val picked=java.util.concurrent.atomic.AtomicReference("")
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{Column{
                    TradeTabs(draft,listOf(friend),null,true,
                        {picked.set(it?.id.orEmpty())},{picked.set("draft$it")},{picked.set("new")})
                    androidx.compose.foundation.layout.Box{TradeBadge(true,false)}
                    androidx.compose.foundation.layout.Box{TradeBadge(false,true)}
                }}}}
            }
            click("Sam")
            assertEquals("draft0",picked.get())
            click("Bea")
            assertEquals("shared",picked.get())
            click("New trade")
            assertEquals("new",picked.get())
            waitFor("Available in your collection")
            waitFor("A friend has a spare copy")
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
