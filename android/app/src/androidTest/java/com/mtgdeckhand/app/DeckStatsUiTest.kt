package com.mtgdeckhand.app

import android.content.Intent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.test.platform.app.InstrumentationRegistry
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.Column
import org.junit.Assert.*
import org.junit.Test

class DeckStatsUiTest {
    @Test fun bracketAndStats(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val app=inst.targetContext
        val activity=inst.startActivitySync(Intent(app,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        fun waitFor(label:String):AccessibilityNodeInfo{
            repeat(80){
                nodes(ui.rootInActiveWindow).find{it.text?.toString()==label || it.contentDescription?.toString()==label}?.let{return it}
                Thread.sleep(100)
            }
            error("Missing $label")
        }
        fun click(label:String){
            var action=waitFor(label)
            while(!action.isClickable)action=requireNotNull(action.parent)
            assertTrue(action.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            Thread.sleep(450)
        }
        val deck=Shelf("1","Demo","Commander")
        val cards=listOf(Copy("1","name:Ancient Tomb","Ancient Tomb"),Copy("1","name:Wizard","Wizard"))
        val rows=mapOf("wizard" to OracleRow("wizard","wizard","Wizard","Creature — Elf Wizard","","","",2.0,"U",null,"legal","llllrllll","common").copy(mana="{1}{U}"))
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    DeckBanner(0.dp,deck,cards,ShelfMetrics(null,false,"U"),rows,false,{},
                        likes={LikeCount("deck",7,false,false,true){}})
                }}}
            }
            val like=android.graphics.Rect().also{waitFor("Like deck").getBoundsInScreen(it)}
            val rate=android.graphics.Rect().also{waitFor("Win rate —").getBoundsInScreen(it)}
            assertTrue(like.right<=rate.left && like.centerY() in rate.top..rate.bottom)
            click("Bracket 4")
            waitFor("Estimated bracket 4")
            waitFor("• Ancient Tomb · Fast mana")
            dismissSheet()
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{Column{
                    ManaCurve(analyze(deck,cards,rows),cards,rows){}
                    TopSubtypes(cards,rows)
                }}}}
            }
            waitFor("Blue")
            waitFor("Elf")
            fun creatureLabels()=nodes(ui.rootInActiveWindow).count{it.text?.toString()=="Creature"}
            val before=creatureLabels()
            click("Type")
            ui.waitForIdle(500,5000)
            if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text?.toString()=="Blue"})
            assertEquals(before+1,creatureLabels())
            click("Color")
            waitFor("Blue")
            val changes=listOf(
                DeckChange("1",3,"addMaybe","Wizard",null),
                DeckChange("1",2,"removeMaybe","Ancient Tomb",null),
                DeckChange("1",1,"bulk","Added 2 × Wizard to Maybeboard",null)
            )
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{StatsHistory(changes,cards){}}}}
            }
            waitFor("Added · Maybe · Wizard")
            waitFor("Removed · Maybe · Ancient Tomb")
            waitFor("Added · Maybe · 2 × Wizard")
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
