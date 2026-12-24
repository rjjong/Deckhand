package com.mtgdeckhand.app

import android.content.Intent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Surface
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class TradeUiTest {
    @Test fun activeFriendIsRevealedAfterManyDraftsAndCardCanBeInspected(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        val draft=Trade(emptyList(),emptyList(),null)
        val room=TradeInvite("Jamie Smith","j","active",false,"active")
        val item=TradeItem("Test print","tst","23",true,1,1.8,null)
        val inspected=java.util.concurrent.atomic.AtomicInteger(-1)
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{Column{
                    TradeTabs(draft.copy(drafts=List(8){draft}),listOf(room),room.id,true,{},{},{})
                    TradeSide(listOf(item),true,room.name,true,{},{},{},true,{inspected.set(it)},{_,_->})
                }}}}
            }
            repeat(60){
                val all=nodes(ui.rootInActiveWindow)
                if(all.any{it.isVisibleToUser && it.text?.toString()=="Jamie"}){
                    var card=all.first{it.text?.contains("Test print")==true}
                    while(!card.isClickable)card=requireNotNull(card.parent)
                    assertTrue(card.performAction(AccessibilityNodeInfo.ACTION_CLICK))
                    inst.waitForIdleSync()
                    assertEquals(0,inspected.get())
                    return
                }
                Thread.sleep(100)
            }
            error("The active trade was not visible")
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
