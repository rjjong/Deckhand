package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Rect
import android.os.Bundle
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material3.Text
import androidx.compose.runtime.mutableStateOf
import androidx.test.platform.app.InstrumentationRegistry
import com.google.gson.Gson
import java.io.File
import org.junit.Assert.*
import org.junit.Test

class ScannerSetPickerTest {
    private val inst=InstrumentationRegistry.getInstrumentation()
    private val ui=inst.uiAutomation
    private fun find(node:AccessibilityNodeInfo?,match:(AccessibilityNodeInfo)->Boolean):AccessibilityNodeInfo? {
        if(node==null || match(node))return node
        return (0 until node.childCount).firstNotNullOfOrNull{find(node.getChild(it),match)}
    }
    private fun byLabel(label:String)=find(ui.rootInActiveWindow){
        it.text?.toString()?.equals(label,true)==true || it.contentDescription?.toString()==label
    }
    private fun bounds(label:String,scroll:Boolean=false):Rect {
        repeat(60){attempt->
            if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
            byLabel(label)?.let{node->
                val bounds=Rect().also{node.getBoundsInScreen(it)}
                if(!bounds.isEmpty)return bounds
            }
            if(scroll && attempt%10==8){
                find(ui.rootInActiveWindow){it.isScrollable}?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
                ui.waitForIdle(400,3000)
            }
            Thread.sleep(80)
        }
        error("Missing $label")
    }
    private fun assertHidden(label:String){
        // The previous accessibility snapshot can outlive a Compose frame.
        repeat(30){
            if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
            if(ui.rootInActiveWindow!=null && byLabel(label)==null)return
            Thread.sleep(80)
        }
        assertNull("Still visible: $label",byLabel(label))
    }
    private fun tap(label:String,scroll:Boolean=false){
        bounds(label,scroll)
        ui.waitForIdle(500,5000)
        var target=requireNotNull(byLabel(label))
        while(!target.isClickable && target.parent!=null)target=target.parent
        assertTrue("Click $label",target.performAction(AccessibilityNodeInfo.ACTION_CLICK))
        ui.waitForIdle(450,3000)
    }
    private fun search(query:String){
        val field=requireNotNull(find(ui.rootInActiveWindow){it.isEditable})
        assertTrue(field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,Bundle().apply{
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,query)
        }))
        ui.waitForIdle(300,3000)
    }

    @Test fun matchingToggleControlsCatalogAndPickerStagesChangesWithoutDroppingCustomCodes(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        val cache=File(activity.cacheDir,"scanner-sets.json")
        val backup=cache.takeIf{it.exists()}?.readBytes()
        val prefs=activity.scannerPrefs()
        val before=prefs.getString("options",null)
        val open=mutableStateOf(true)
        val booster=mutableStateOf<String?>(null)
        val options=ScanOptions(filters=SetFilter(excludedSets=listOf("m20","z00")))
        try{
            cache.writeText(Gson().toJson(ScannerSetList(listOf(
                ScannerSet("m20","Core Set 2020"),
                ScannerSet("pm20","Core Set 2020 Promos","https://svgs.scryfall.io/sets/m20.svg"),
                ScannerSet("mid","Innistrad: Midnight Hunt"),
                ScannerSet("lea","Limited Edition Alpha"),
                ScannerSet("plst","The List"),
                ScannerSet("uds","Urza’s Destiny"),
                ScannerSet("ymid","Alchemy: Innistrad",digital=true)
            ))))
            inst.runOnMainSync{
                activity.enableEdgeToEdge()
                activity.setContent{GuildTheme{
                    if(open.value)ScanSettings(options,{open.value=false},booster.value){open.value=false}
                    else Text("Scanner closed")
                }}
            }
            bounds("Card scanner")
            ui.waitForIdle(500,5000)
            assertHidden("Check for catalog updates")
            tap("Match on this device")
            val refresh=bounds("Check for catalog updates")
            val toggle=Rect().also{rect->requireNotNull(find(ui.rootInActiveWindow){
                it.contentDescription=="Match on this device"
            }).getBoundsInScreen(rect)}
            assertTrue(refresh.centerX()<toggle.left)
            assertTrue(kotlin.math.abs(refresh.centerY()-toggle.centerY())<6)
            assertTrue(bounds("Downloads the recognition catalog for local matching.").top>=refresh.bottom)
            tap("Match on this device")
            assertHidden("Check for catalog updates")
            assertHidden("Downloads the recognition catalog for local matching.")
            tap("Choose sets",scroll=true)
            bounds("6 sets")
            tap("Innistrad: Midnight Hunt")
            bounds("3 selected")
            tap("Cancel")
            tap("Choose sets",scroll=true)
            bounds("2 selected")
            search("M20")
            bounds("2 sets")
            tap("Core Set 2020")
            tap("Core Set 2020 Promos")
            search("destiny")
            tap("Urza’s Destiny")
            bounds("3 selected")
            tap("Apply")
            bounds("Card scanner")
            dismissSheet()
            bounds("Scanner closed")
            assertEquals(options.filters.copy(excludedSets=listOf("z00","pm20","uds")),activity.scanOptions().filters)
            inst.runOnMainSync{booster.value="uds";open.value=true}
            bounds("Booster filter",scroll=true)
            assertHidden("Choose sets")
            assertHidden("Exclude set codes")
        }finally{
            inst.runOnMainSync{activity.finish()}
            prefs.edit().putString("options",before).apply()
            if(backup==null)cache.delete() else cache.writeBytes(backup)
        }
    }
}
