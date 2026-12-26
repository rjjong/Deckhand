package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.lifecycle.ViewModelProvider
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class InspirationUiTest {
    @Test fun catalogSearchRestrictsCommanders(){
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val db=Room.inMemoryDatabaseBuilder(context,OracleDb::class.java).build()
        try{
            runBlocking{
                fun row(name:String,type:String,legal:String="legal")=
                    OracleRow(name,name,name.lowercase(),type,"","","",commander=legal)
                val dao=db.cards()
                dao.insert(listOf(row("Test leader","Legendary Creature"),row("Test spell","Sorcery"),
                    row("Test banned","Legendary Creature","banned"),row("Other","Legendary Creature")))
                assertEquals(listOf("Test leader"),dao.inspiration("test",true).map{it.name})
                assertEquals(listOf("Test leader","Test spell"),dao.inspiration("test",false).map{it.name})
            }
        }finally{db.close()}
    }

    @Test fun printingIsBesideCollectionAndInspirationOpensForTheCurrentCard(){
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
                nodes(ui.rootInActiveWindow).find{it.text?.toString()==label || it.contentDescription?.toString()==label}?.let{return it}
                Thread.sleep(100)
            }
            error("Missing $label")
        }
        fun click(label:String){
            var action=waitFor(label)
            while(!action.isClickable)action=requireNotNull(action.parent)
            assertTrue(action.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            Thread.sleep(350)
        }
        val pick=java.util.concurrent.atomic.AtomicReference<Copy>()
        val card=Copy("","name:Test","Test with a much longer card name that wraps").apply{edition="Tempest · #294"}
        try{
            inst.runOnMainSync{
                val cache=ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{
                    Details(cache,card,listOf(card),{},false,false,false,false,false,true,0,
                        emptyList(),null,{},{},{},{},{},inspire={pick.set(it)})
                }}}
            }
            waitFor("Card options")
            waitFor("Tempest · #294")
            Thread.sleep(450)
            val change=Rect().also{waitFor("Change printing").getBoundsInScreen(it)}
            val add=Rect().also{waitFor("Add to…").getBoundsInScreen(it)}
            val collection=Rect().also{waitFor("In collection  0").getBoundsInScreen(it)}
            assertTrue(change.centerX()>collection.centerX())
            assertTrue(change.centerY()>add.centerY())
            assertTrue(kotlin.math.abs(change.centerY()-collection.centerY())<=2)
            click("Card options")
            click("Inspiration")
            assertEquals(card,pick.get())
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
