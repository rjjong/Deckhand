package com.mtgdeckhand.app

import android.content.Intent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.*
import androidx.test.platform.app.InstrumentationRegistry
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import org.junit.Assert.*
import org.junit.Test

class PublicDeckUiTest {
    @Test fun publicDeckGridPagesAndOpensSelection(){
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
            error("Missing $label. Visible controls: "+nodes(ui.rootInActiveWindow).mapNotNull{it.text}.take(15))
        }
        fun click(label:String){
            var action=waitFor(label)
            while(!action.isClickable)action=requireNotNull(action.parent)
            assertTrue(action.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            Thread.sleep(450)
        }
        val calls=java.util.concurrent.atomic.AtomicInteger()
        val picked=java.util.concurrent.atomic.AtomicReference("")
        val deck=PublicDeck("abc","Goblins","Mage","commander",bracket=4,likes=17)
        val feed=PublicDeckFeed{cursor->
            when(calls.incrementAndGet()){
                1->error("Temporary failure")
                2->PublicDeckPage(listOf(deck),"m1")
                else->{
                    assertEquals("m1",cursor)
                    PublicDeckPage(listOf(deck,deck.copy(name="Merfolk",id="mx-test")),null)
                }
            }
        }
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    Column{
                        var liked by remember{mutableStateOf(false)}
                        SearchPill("",{},"Deck, commander or username…"){
                            DeckFeedSort(liked){liked=it;picked.set(if(it)"likes" else "newest")}
                        }
                        PublicDeckGrid(feed,rememberLazyGridState(),0.dp){picked.set(it)}
                    }
                }}}
            }
            click("Sort")
            click("Most liked")
            assertEquals("likes",picked.get())
            click("Couldn’t load public decks · Retry")
            waitFor("Likes")
            waitFor("17")
            waitFor("  B4")
            click("Goblins")
            assertEquals("abc",picked.get())
            click("Merfolk")
            assertEquals("mx-test",picked.get())
            assertEquals(2,feed.decks.size)
            assertEquals(3,calls.get())
            val applied=java.util.concurrent.atomic.AtomicReference<InspirationOptions>()
            inst.runOnMainSync{
                val cache=androidx.lifecycle.ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{
                    Inspiration(cache,false,emptyList(),emptyList(),{},{},
                        applyFilter={decks,value->if(decks)applied.set(value)},add={_,_->})
                }}}
            }
            click("Decks")
            waitFor("Deck, commander or username…")
            click("Filters")
            click("All formats")
            waitFor("Duel Commander")
            nodes(ui.rootInActiveWindow).first{it.isScrollable}.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
            Thread.sleep(400)
            click("Modern")
            click("All dates")
            click("This month")
            click("All decks")
            click("Complete only")
            click("White")
            click("Green")
            click("Apply filters")
            assertEquals("modern",applied.get()?.format)
            assertEquals("month",applied.get()?.date)
            assertEquals("GW",applied.get()?.combo)
            assertEquals("complete",applied.get()?.completion)
            inst.runOnMainSync{
                val cache=androidx.lifecycle.ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{
                    CompositionLocalProvider(LocalDeckImport provides DeckImport(false){_,_,_->}){
                        SharedPreview(cache,{SharedList("Shared sample","modern",null,null,null,emptyList(),null,emptyList(),by="Riley",ds="Deck description")},{},{})
                    }
                }}}
            }
            waitFor("Deck description")
            val title=android.graphics.Rect().also{waitFor("Shared sample").getBoundsInScreen(it)}
            val author=android.graphics.Rect().also{waitFor("Modern · Riley").getBoundsInScreen(it)}
            assertTrue(author.top>=title.bottom)
            assertTrue(kotlin.math.abs(title.centerX()-author.centerX())<3)
            assertFalse(nodes(ui.rootInActiveWindow).any{it.contentDescription=="Add"})
            click("View format violations")
            waitFor("0 of at least 60 cards")
            click("Close")
            click("Shared deck actions")
            waitFor("Import deck")
            click("Copy deck list")
            val pickedCards=java.util.concurrent.atomic.AtomicReference<Transfer>()
            inst.runOnMainSync{
                val cache=androidx.lifecycle.ViewModelProvider(activity)[OfflineCards::class.java]
                val cards=listOf(Copy("","name:Test","Test"))
                activity.setContent{GuildTheme{Surface{
                    CompositionLocalProvider(LocalCardTransfer provides {pickedCards.set(it)}){
                        DeckTools(Shelf("preview","Shared test","Modern"),cards,cache,emptyMap(),null,emptyList(),
                            {_,_->},{},{},{_,_->},readOnly=true,open={})
                    }
                }}}
            }
            waitFor("Shared test")
            repeat(60){
                if(nodes(ui.rootInActiveWindow).none{it.isLongClickable})Thread.sleep(100)
            }
            val tile=nodes(ui.rootInActiveWindow).last{it.isLongClickable}
            assertTrue(tile.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK))
            Thread.sleep(400)
            click("1")
            waitFor("Add to binder")
            waitFor("Add to deck")
            click("Add to want list")
            assertEquals("Test",pickedCards.get().picks.single().name)
            assertTrue(pickedCards.get().wantsOnly)
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
