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

class PlayTestUiTest {
    @Test fun deckActionsOpensAnIndependentPracticeTable(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        fun waitFor(label:String):AccessibilityNodeInfo{
            repeat(80){
                if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
                val visible=nodes(ui.rootInActiveWindow)
                dismissPlayHint(visible)
                visible.find{
                    it.text?.toString()?.trim()==label || it.contentDescription?.toString()==label ||
                        (label=="Deck actions" && it.contentDescription?.startsWith("Deck actions ·")==true)
                }?.let{return it}
                Thread.sleep(100)
            }
            error("Missing $label. Visible controls: "+nodes(ui.rootInActiveWindow).mapNotNull{it.text ?: it.contentDescription}.take(28))
        }
        fun click(label:String,hold:Boolean=false){
            var action=waitFor(label)
            while(if(hold)!action.isLongClickable else !action.isClickable)action=requireNotNull(action.parent)
            assertTrue(action.performAction(if(hold)AccessibilityNodeInfo.ACTION_LONG_CLICK else AccessibilityNodeInfo.ACTION_CLICK))
            Thread.sleep(350)
        }
        val deck=Shelf(name="Practice table",format="commander")
        lateinit var db:Library
        try{
            inst.runOnMainSync{
                val model=ViewModelProvider(activity)[ScanModel::class.java]
                db=model.library
                activity.setContent{GuildTheme{Surface{Deckhand(model,webPage="decks")}}}
            }
            val saved=runBlocking{
                db.create(deck)
                db.add(Copy(deck.id,"name:Forest","Forest",qty=12))
                db.add(Copy(deck.id,"name:Omnath","Omnath","Commander"))
                db.add(Copy(deck.id,"name:Swamp","Swamp","Sideboard"))
                db.cards(listOf(deck.id)).first()
            }
            click(deck.name)
            waitFor("· 13 / 100")
            click("Deck actions")
            click("Play test")
            waitFor("Opening hand")
            click("Mulligan")
            waitFor("Keep 7")
            click("Mulligan")
            click("Hand, Forest")
            click("Keep 6")
            waitFor("Command zone · 1")
            waitFor("Library · 6")
            click("Hand, Forest")
            click("Play to battlefield")
            waitFor("Hand · 5")
            click("Battlefield, Forest")
            waitFor("Battlefield, Forest, Tapped")
            click("Next turn")
            waitFor("Turn 2")
            waitFor("Battlefield, Forest")
            waitFor("Hand · 6")
            click("Undo")
            waitFor("Battlefield, Forest, Tapped")
            click("Battlefield, Forest, Tapped",hold=true)
            click("Increase counters")
            click("Increase counters")
            click("Untap")
            click("Battlefield, Forest, +2",hold=true)
            click("Graveyard")
            waitFor("Graveyard · 1")
            click("Draw")
            waitFor("Library · 5")
            click("Library · 5")
            click("Mill one")
            waitFor("Graveyard · 2")
            click("Command zone · 1")
            click("Command zone, Omnath")
            click("Play to battlefield")
            waitFor("Battlefield, Omnath")
            click("Decrease life")
            waitFor("39")
            click("Reset")
            click("Restart")
            click("Keep 7")
            waitFor("40")
            waitFor("Graveyard · 0")
            dismissSheet()
            click("End test")
            waitFor("· 13 / 100")
            runBlocking{
                assertEquals(saved,db.cards(listOf(deck.id)).first())
                assertNull(db.shelves().first().single{it.id==deck.id}.playLog)
            }
            inst.runOnMainSync{
                val catalog=ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{
                    DeckTools(deck,saved,catalog,emptyMap(),null,emptyList(),{_,_->},{},
                        {error("Unexpected deck command")},{_,_->error("Unexpected edit")},readOnly=true){}
                }}}
            }
            click("Shared deck actions")
            click("Play test")
            click("Keep 7")
            waitFor("Hand · 7")
            waitFor("Library · 5")
        }finally{
            runBlocking{db.delete(deck)}
            inst.runOnMainSync{activity.finish()}
        }
    }
}
