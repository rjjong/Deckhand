package com.mtgdeckhand.app

import android.content.Intent
import android.os.Bundle
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class WantImportUiTest {
    @Test fun reviewThenImportIntoNamedList(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val db=Room.inMemoryDatabaseBuilder(inst.targetContext,OracleDb::class.java).build()
        runBlocking {
            db.cards().insert(listOf(OracleRow("a","Sol Ring","sol ring","Artifact","","","")))
        }
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        val saved=java.util.concurrent.LinkedBlockingQueue<List<Copy>>()
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        fun waitFor(predicate:(AccessibilityNodeInfo)->Boolean):AccessibilityNodeInfo{
            repeat(70){
                nodes(ui.rootInActiveWindow).find(predicate)?.let{return it}
                Thread.sleep(100)
            }
            error("Import control missing")
        }
        fun click(label:String){
            val action=waitFor{node->node.isEnabled && node.isClickable &&
                nodes(node).any{it.text?.toString()==label}}
            assertTrue(action.performAction(AccessibilityNodeInfo.ACTION_CLICK))
        }
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{ImportWants("Draft picks",db.cards(),{}){saved.add(it)}}}
            }
            waitFor{it.text?.toString()=="Draft picks"}
            assertTrue(waitFor{it.isEditable}.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,Bundle().apply{
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,"2x Sol Ring\nSol Ring\nUnknown")
            }))
            click("Review")
            waitFor{it.text?.toString()?.contains("3 cards")==true}
            waitFor{it.text?.toString()?.contains("Skipped")==true}
            assertTrue(saved.isEmpty())
            click("Import")
            assertEquals(listOf(Copy("","a","Sol Ring",qty=3)),saved.poll(2,java.util.concurrent.TimeUnit.SECONDS))
        }finally{
            inst.runOnMainSync{activity.finish()}
            db.close()
        }
    }
}
