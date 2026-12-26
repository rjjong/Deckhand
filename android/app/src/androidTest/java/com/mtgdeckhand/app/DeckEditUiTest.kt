package com.mtgdeckhand.app

import android.content.Intent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class DeckEditUiTest {
    @Test fun comboFilterAndDetailsStayInSync(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        fun waitFor(label:String):AccessibilityNodeInfo{
            repeat(60){
                nodes(ui.rootInActiveWindow).find{it.text?.toString()?.trim()==label || it.contentDescription?.toString()==label}?.let{return it}
                Thread.sleep(100)
            }
            error("Missing $label. Visible: "+nodes(ui.rootInActiveWindow).mapNotNull{it.text}.take(20))
        }
        fun click(label:String){
            var action=waitFor(label)
            while(!action.isClickable)action=requireNotNull(action.parent)
            assertTrue(action.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            Thread.sleep(350)
        }
        val deck=Shelf(name="A combo test",format="commander")
        val card=Copy(deck.id,"name:Exquisite Blood","Exquisite Blood")
        lateinit var db:Library
        try{
            inst.runOnMainSync{
                val model=ViewModelProvider(activity)[ScanModel::class.java]
                db=model.library
                activity.setContent{GuildTheme{Surface{Deckhand(model,webPage="decks")}}}
            }
            runBlocking{
                db.create(deck)
                db.add(card)
                db.add(Copy(deck.id,"name:Sanguine Bond","Sanguine Bond"))
            }
            click(deck.name)
            waitFor("Bracket 4")
            val combo=android.graphics.Rect().also{waitFor("1 combo").getBoundsInScreen(it)}
            val bracket=android.graphics.Rect().also{waitFor("Bracket 4").getBoundsInScreen(it)}
            assertTrue(combo.right<=bracket.left)
            click("1 combo")
            waitFor("Deck combos · 1")
            click("Close")
            click("Filters")
            click("Any")
            click("Proxy")
            click("Apply filters")
            waitFor("0 highlighted")
            click("Reset filters")
            click(card.name)
            click("Proxy")
            fun expectCount(qty:Int){
                waitFor("Card options")
                waitFor(qty.toString())
                val copies=runBlocking{db.allCopies()}.filter{it.shelf==deck.id && it.name==card.name}
                assertEquals(qty,copies.sumOf{it.qty})
                assertTrue(copies.all{it.proxy})
            }
            expectCount(1)
            click("+")
            expectCount(2)
            click("−")
            click("−")
            expectCount(0)
            click("+")
            expectCount(1)
            ui.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
            Thread.sleep(600)
            fun openActions(){
                val action=nodes(ui.rootInActiveWindow).first{it.contentDescription?.toString()?.startsWith("Deck actions")==true}
                click(action.contentDescription.toString())
                waitFor("Deck actions")
                nodes(ui.rootInActiveWindow).firstOrNull{it.isScrollable}
                    ?.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
                Thread.sleep(500)
            }
            openActions()
            click("Deck settings")
            waitFor("House rules")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text?.toString()?.startsWith("Virtual deck")==true})
            click("Cancel")
            openActions()
            click("Convert to virtual deck")
            click("Convert to virtual")
            waitFor("Commander · Virtual")
            openActions()
            click("Convert to normal deck")
            click("Convert")
            waitFor("Commander")
        }finally{
            runBlocking{db.delete(deck)}
            inst.runOnMainSync{activity.finish()}
        }
    }
}
