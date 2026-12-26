package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Surface
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class TradeFooterUiTest {
    @Test fun balanceIsCenteredBetweenActionsOnNarrowScreens(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        fun bounds(label:String):Rect{
            repeat(60){
                val node=nodes(ui.rootInActiveWindow).firstOrNull{it.text?.toString()?.contains(label)==true}
                if(node!=null)return Rect().also{node.getBoundsInScreen(it)}
                Thread.sleep(100)
            }
            error("Missing $label")
        }
        val card=TradeItem("Test",null,null,false,1,3.55,null)
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){
                        Column(Modifier.width(304.dp)){
                            TradeFooter(Trade(emptyList(),listOf(card),null),true,true,{},{})
                        }
                    }
                }}}
            }
            val balance=bounds("Get")
            val cancel=bounds("Cancel trade")
            val confirm=bounds("Confirm trade")
            val screen=Rect().also{ui.rootInActiveWindow.getBoundsInScreen(it)}
            assertTrue(kotlin.math.abs(balance.centerX()-screen.centerX())<4)
            assertTrue(cancel.right<=balance.left && balance.right<=confirm.left)
            assertTrue(balance.centerY() in cancel.top..cancel.bottom)
            assertTrue(balance.centerY() in confirm.top..confirm.bottom)
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
