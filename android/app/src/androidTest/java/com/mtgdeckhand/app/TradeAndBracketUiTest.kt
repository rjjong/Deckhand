package com.mtgdeckhand.app

import android.content.Intent
import android.os.Bundle
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CopyOnWriteArrayList

class TradeAndBracketUiTest {
    private val inst=InstrumentationRegistry.getInstrumentation()
    private val ui=inst.uiAutomation
    private val actions=CopyOnWriteArrayList<String>()

    private fun withSheet(content:@Composable (close:()->Unit)->Unit,check:()->Unit){
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        try{
            inst.runOnMainSync{
                activity.enableEdgeToEdge()
                activity.setContent{GuildTheme{Surface(Modifier.fillMaxSize()){
                    var opened by remember{mutableStateOf(true)}
                    if(opened)content{actions.add("closed");opened=false}
                }}}
            }
            check()
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    private fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
        if(root==null)return emptyList()
        return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
    }

    private fun waitFor(label:String,match:(AccessibilityNodeInfo)->Boolean={it.text?.toString()==label}):AccessibilityNodeInfo{
        repeat(75){attempt->
            if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
            val all=nodes(ui.rootInActiveWindow)
            all.firstOrNull(match)?.let{return it}
            if(attempt%6==5 && all.firstOrNull{it.isScrollable}
                    ?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)==true)ui.waitForIdle(350,3000)
            Thread.sleep(80)
        }
        error("Missing $label")
    }

    private fun button(label:String,enabled:Boolean=true):AccessibilityNodeInfo{
        // The text field and the button can update on different accessibility frames.
        repeat(50){
            val control=generateSequence(waitFor(label)){it.parent}.firstOrNull{it.isClickable || !it.isEnabled}
            if(control!=null && control.isEnabled==enabled)return control
            Thread.sleep(80)
        }
        error("Missing $label with enabled=$enabled")
    }
    private fun tap(label:String){
        assertTrue(button(label).performAction(AccessibilityNodeInfo.ACTION_CLICK))
        inst.waitForIdleSync()
    }
    private fun partner(value:String){
        val input=waitFor("partner name field"){it.isEditable}
        assertTrue(input.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,Bundle().apply{
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,value)
        }))
        waitFor("updated partner name"){it.isEditable && it.text?.toString()==value.take(99)}
    }

    @Test fun namedTradeRequiresReadyAndNonBlankPartner(){
        val ready=mutableStateOf(false)
        withSheet({close->NewTradeDialog(ready.value,close,null){actions.add(it)}}){
            waitFor("New trade")
            ui.waitForIdle(400,3000)
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text=="Invite a friend"})
            partner("A".repeat(105))
            button("Start trade",enabled=false)
            inst.runOnMainSync{ready.value=true}
            button("Start trade")
            partner("   ")
            button("Start trade",enabled=false)
            partner("  Robin  ")
            tap("Start trade")
            assertEquals(listOf("closed","Robin"),actions)
        }
    }

    @Test fun friendInvitationDoesNotNeedAPartnerName(){
        withSheet({close->NewTradeDialog(true,close,{actions.add("invite")}){actions.add(it)}}){
            waitFor("New trade")
            ui.waitForIdle(500,3000)
            tap("Invite a friend")
            assertEquals(listOf("closed","invite"),actions)
        }
    }

    private val report=BracketReport(listOf("Ancient Tomb","Demonic Consultation","Thassa’s Oracle"),
        listOf("Ancient Tomb"),emptyList(),listOf("Time Warp"),false,0,3,1,
        listOf(DeckCombo("combo",listOf("Demonic Consultation","Thassa’s Oracle"),"Win the game")))

    @Test fun manualBracketKeepsTheEstimateAndEditAction(){
        withSheet({close->BracketDetails(report,3,{actions.add("edit")},close)}){
            waitFor("Set manually")
            waitFor("Estimated bracket 4")
            waitFor("• Ancient Tomb · Fast mana")
            waitFor("• Demonic Consultation + Thassa’s Oracle")
            waitFor("• Time Warp")
            tap("Edit bracket")
            assertEquals(listOf("closed","edit"),actions)
        }
    }

    @Test fun readOnlyReportScrollsThroughEveryCategory(){
        val names=List(24){"Game Changer ${it+1}"}
        val long=report.copy(changers=names,changerCount=names.size,fast=emptyList(),fastCount=0,
            denialCards=listOf("Winter Orb"),missing=2)
        withSheet({close->BracketDetails(long,null,null,close)}){
            waitFor("Estimated bracket 5")
            waitFor("Some card rules are unavailable. The estimate may change when they load.")
            waitFor("• Winter Orb")
            waitFor("• Time Warp")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text=="Edit bracket"})
        }
    }
}
