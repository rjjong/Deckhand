package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import java.util.concurrent.atomic.AtomicBoolean
import org.junit.Assert.*
import org.junit.Test

class BinderAndImportUiTest {
    private val inst=InstrumentationRegistry.getInstrumentation()
    private val ui=inst.uiAutomation

    private fun withActivity(test:(ComponentActivity)->Unit){
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        try{test(activity)}finally{inst.runOnMainSync{activity.finish()}}
    }

    private fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo> =
        if(root==null)emptyList() else listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}

    private fun control(label:String,checked:Boolean?=null):AccessibilityNodeInfo{
        repeat(60){attempt->
            if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
            val tree=nodes(ui.rootInActiveWindow)
            val text=tree.firstOrNull{it.text?.toString()==label}
            val button=generateSequence(text){it.parent}.firstOrNull{it.isClickable}
            if(button!=null && (checked==null || (button.isCheckable && button.isChecked==checked)))return button
            if(text==null && attempt%8==7)tree.firstOrNull{it.isScrollable}
                ?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
            Thread.sleep(100)
        }
        error("Missing control $label with checked=$checked")
    }

    @Test fun binderDeleteIsInTheFooterAndRequiresConfirmation()=withActivity{activity->
        val deleted=AtomicBoolean(false)
        inst.runOnMainSync{
            activity.setContent{GuildTheme{Surface{
                BinderEditor(Shelf("binder:one","Archive"),emptyList(),{},{},{deleted.set(true)})
            }}}
        }
        control("Delete binder")
        ui.waitForIdle(400,3000)
        val remove=control("Delete binder")
        val a=Rect().also{remove.getBoundsInScreen(it)}
        val b=Rect().also{control("Clear rules").getBoundsInScreen(it)}
        assertTrue(a.centerY() in b.top..b.bottom)
        assertTrue(remove.performAction(AccessibilityNodeInfo.ACTION_CLICK))
        val confirm=control("Delete")
        assertFalse(deleted.get())
        assertTrue(confirm.performAction(AccessibilityNodeInfo.ACTION_CLICK))
        inst.waitForIdleSync()
        assertTrue(deleted.get())
    }

    @Test fun importProxyIconRemainsACheckbox()=withActivity{activity->
        inst.runOnMainSync{
            val catalog=ViewModelProvider(activity)[OfflineCards::class.java]
            activity.setContent{GuildTheme{Surface{
                ImportDeck(catalog,true,{}){_,_,_->fail("Changing the proxy switch must not import a deck")}
            }}}
        }
        val label="Import as proxies"
        assertTrue(control(label,true).performAction(AccessibilityNodeInfo.ACTION_CLICK))
        assertTrue(control(label,false).performAction(AccessibilityNodeInfo.ACTION_CLICK))
        control(label,true)
    }
}
