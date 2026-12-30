package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.atomic.AtomicReference

class CardLocationsUiTest {
    private val inst=InstrumentationRegistry.getInstrumentation()
    private val ui=inst.uiAutomation
    private val mono=Shelf("binder:mono","Monocolor")
    private val deck=Shelf("deck:a","Vampires of Innistrad","commander")
    private val promo=CardLocation(mono.id,"first","pdft #77p",true,1)
    private val regular=CardLocation(deck.id,"second","ima #82",false,1)

    private fun find(node:AccessibilityNodeInfo?,label:String):AccessibilityNodeInfo?{
        if(node==null || node.text?.toString()==label)return node
        return (0 until node.childCount).firstNotNullOfOrNull{find(node.getChild(it),label)}
    }

    private fun scroll(node:AccessibilityNodeInfo?):Boolean{
        if(node==null)return false
        if(node.isScrollable && node.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD))return true
        return (0 until node.childCount).any{scroll(node.getChild(it))}
    }

    private fun waitFor(label:String):AccessibilityNodeInfo{
        repeat(75){attempt->
            if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
            find(ui.rootInActiveWindow,label)?.let{return it}
            if(attempt%6==5 && scroll(ui.rootInActiveWindow))ui.waitForIdle(350,3000)
            Thread.sleep(80)
        }
        error("Missing $label")
    }

    private fun checkSheet(locations:List<CardLocation>,summary:String,open:Shelf){
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        val destination=AtomicReference<String>()
        try{
            inst.runOnMainSync{
                activity.enableEdgeToEdge()
                activity.setContent{GuildTheme{Surface(Modifier.fillMaxSize()){
                    var expanded by remember{mutableStateOf(true)}
                    if(expanded)CardLocationsSheet("Bloodghast",locations,listOf(mono,deck),{expanded=false},destination::set)
                }}}
            }
            waitFor(summary)
            ui.waitForIdle(500,4000)
            for((version,label) in listOf(promo to "PDFT #77p",regular to "IMA #82")){
                val copy=locations.firstOrNull{it.edition==version.edition} ?: continue
                waitFor(label)
                waitFor(if(copy.foil)"Foil" else "Nonfoil")
            }
            val row=generateSequence(waitFor(open.name)){it.parent}.first{it.isClickable}
            val bounds=Rect().also{row.getBoundsInScreen(it)}
            val density=activity.resources.displayMetrics.density
            assertTrue(bounds.height()>=48*density)
            assertTrue(bounds.width()>=minOf(580*density,activity.resources.displayMetrics.widthPixels-52*density))
            assertTrue(row.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            inst.waitForIdleSync()
            assertEquals(open.id,destination.get())
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun printingDetailsAndWholeDeckLink(){
        checkSheet(listOf(promo,regular),"2 copies · 2 locations",deck)
    }

    @Test fun importedCopiesWithoutArtworkKeepDistinctEditionHeaders(){
        val placeholder="name:Bloodghast"
        checkSheet(listOf(promo.copy(printing=placeholder,foil=false),regular.copy(printing=placeholder)),
            "2 copies · 2 locations",deck)
    }

    @Test fun oneLocationAcrossTwoPrintingsAndUnsortedStock(){
        checkSheet(listOf(promo,regular.copy(shelf=mono.id,qty=2),regular.copy(shelf="unsorted")),
            "4 copies · 2 locations",unsorted)
    }

    @Test fun singularSummaryAndBinderLink(){
        checkSheet(listOf(promo),"1 copy · 1 location",mono)
    }

    @Test fun lastPrintingRemainsReachableWhenTheListScrolls(){
        val editions=List(8){promo.copy(printing="version$it",edition="pdft #$it")}
        checkSheet(editions+regular,"9 copies · 2 locations",deck)
    }
}
