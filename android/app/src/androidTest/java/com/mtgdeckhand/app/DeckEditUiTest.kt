package com.mtgdeckhand.app

import android.content.Intent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.flow.first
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
                if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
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
            waitFor("Win rate —")
            waitFor("· 2 / 100")
            click("Add")
            click("Log a game")
            waitFor("Won")
            click("Save game")
            waitFor("Win rate 100%")
            assertEquals("W",runBlocking{db.shelves().first().single{it.id==deck.id}.playLog!!.single().res})
            click("Win rate 100%")
            click("Remove game")
            click("Remove")
            waitFor("Win rate —")
            waitFor("Bracket 4")
            val rate=android.graphics.Rect().also{waitFor("Win rate —").getBoundsInScreen(it)}
            val combo=android.graphics.Rect().also{waitFor("1 combo").getBoundsInScreen(it)}
            val bracket=android.graphics.Rect().also{waitFor("Bracket 4").getBoundsInScreen(it)}
            assertTrue(rate.right<=combo.left && rate.centerY()==combo.centerY())
            assertTrue(combo.right<=bracket.left)
            click("1 combo")
            waitFor("Deck combos · 1")
            click("Close")
            val initialView=android.graphics.Rect().also{waitFor("Card display: Tiles").getBoundsInScreen(it)}
            val window=android.graphics.Rect().also{ui.rootInActiveWindow.getBoundsInScreen(it)}
            assertTrue(initialView.centerX()>window.right-window.width()/5)
            // A wide screen can fit the whole banner. Don't scroll its parent pager.
            val banner=generateSequence(waitFor("1 combo")){it.parent}.firstOrNull{node->
                val bounds=android.graphics.Rect().also{node.getBoundsInScreen(it)}
                node.isScrollable && bounds.height() < combo.height()*4
            }
            if(banner!=null){
                assertTrue(banner.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD))
                Thread.sleep(500)
            }
            val view=android.graphics.Rect().also{waitFor("Card display: Tiles").getBoundsInScreen(it)}
            assertEquals(initialView,view)
            assertTrue(view.height()>0 && view.top<=combo.centerY() && view.bottom>=combo.centerY())
            val bannerText=nodes(ui.rootInActiveWindow).mapNotNull{it.text?.toString()}
            assertTrue("Cost" !in bannerText && bannerText.any{it.startsWith("€")})
            click("Card display: Tiles")
            click("Stacks")
            click("Card display: Stacks")
            click("List")
            click("Card display: List")
            click("Tiles")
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
            fun favorite():AccessibilityNodeInfo {
                var node=waitFor("Favorite")
                while(!node.isCheckable)node=requireNotNull(node.parent)
                return node
            }
            assertFalse(favorite().isChecked)
            click("Favorite")
            assertTrue(favorite().isChecked)
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text?.toString()?.startsWith("Virtual deck")==true})
            click("Save")
            assertTrue(runBlocking{db.shelves().first().single{it.id==deck.id}.fav})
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
