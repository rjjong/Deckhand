package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.animation.core.tween
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class DestinationUiTest {
    @Test fun scanHistoryOffersNewAndExistingDecks(){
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
        fun click(node:AccessibilityNodeInfo){
            var action=node
            while(!action.isClickable)action=requireNotNull(action.parent)
            assertTrue(action.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            Thread.sleep(300)
        }

        val created=java.util.concurrent.atomic.AtomicReference<Shelf>()
        val existing=Shelf("deck:first","First","commander")
        val scan=Scan(5,"0000419b-0bba-4488-8f7a-6194544ce91e","Island",.96,15,2)
        try{
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                Destination(Transfer(scans=listOf(scan)),listOf(existing),emptyMap(),null,{},
                    cloud=true,newScanDeck={created.set(it)},newWantList={}){_,_,_->error("Wrong destination")}
            }}}}
            waitFor("First")
            click(waitFor("New deck"))
            val field=nodes(ui.rootInActiveWindow).first{it.isEditable}
            assertTrue(field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,android.os.Bundle().apply{
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,"Second")
            }))
            click(waitFor("Favorite"))
            // Text input and enabling the submit button happen on separate frames.
            ui.waitForIdle(200,3000)
            click(waitFor("Create"))
            assertEquals("Second",created.get().name)
            assertTrue(created.get().fav)
            assertEquals("commander",created.get().format)
            assertEquals("friends",created.get().shareType)
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun namedWantListHoldMenu(){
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
        fun click(node:AccessibilityNodeInfo){
            var action=node
            while(!action.isClickable)action=requireNotNull(action.parent)
            assertTrue(action.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            Thread.sleep(300)
        }

        val changed=java.util.concurrent.atomic.AtomicReference<WantList>()
        val removed=java.util.concurrent.atomic.AtomicBoolean()
        try {
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    var list by remember{mutableStateOf(WantList("test","Draft"))}
                    var pressed by remember{mutableStateOf<androidx.compose.ui.unit.IntOffset?>(null)}
                    Artwork(0,list.folder(),null,true,null,false,open={},edit={pressed=it})
                    pressed?.let{at->WantListMenu(list,listOf(list),at,close={pressed=null},
                        save={list=it;changed.set(it)},delete={removed.set(true)})}
                }}}
            }
            fun hold(){
                var tile=waitFor("Draft")
                while(!tile.isLongClickable)tile=requireNotNull(tile.parent)
                assertTrue(tile.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK))
                waitFor("Rename")
            }
            hold()
            click(waitFor("Share type"))
            click(waitFor("Private"))
            dismissSheet()
            assertEquals("private",changed.get()?.visibility)
            hold()
            click(waitFor("Rename"))
            waitFor("Rename want list")
            dismissSheet()
            hold()
            click(waitFor("Delete want list"))
            dismissSheet()
            assertFalse(removed.get())
            hold()
            click(waitFor("Delete want list"))
            click(waitFor("Delete"))
            assertTrue(removed.get())
        }finally{inst.runOnMainSync{activity.finish()}}
    }
    @Test fun moveAndProxyDestinationsThenScrollAndTapStack(){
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
        fun click(node:AccessibilityNodeInfo){
            var action=node
            while(!action.isClickable)action=requireNotNull(action.parent)
            assertTrue(action.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            Thread.sleep(300)
        }
        val cards=List(64){Copy("deck","name:$it","Spell $it")}
        val red=Shelf("deck","Dragons","Commander")
        val bind=Shelf("binder","Treasures")
        val metrics=mapOf("deck" to ShelfMetrics(null,false,"UR"))
        val scrolled=java.util.concurrent.CountDownLatch(1)
        val tapped=java.util.concurrent.atomic.AtomicReference<String>()
        try{
            inst.runOnMainSync{
                activity.setContent{
                    GuildTheme{Surface{
                        var step by remember{mutableIntStateOf(0)}
                        if(step<4){
                            val card=if(step==0)Copy("unsorted","name:Test","Test") else Copy("","aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee","Test")
                            Destination(Transfer(picks=listOf(card),moving=step==0,wantsOnly=step==3),listOf(bind,red,Shelf("deck:two","Wizards","Commander")),metrics,null,{},allowWants=true,
                                wantLists=if(step==3)listOf(WantList("test","Cube picks")) else emptyList(),
                                searchDeck=if(step==2)red.id else null,newWantList={}){dest,proxy,foil->
                                if(!foil && ((step==0 && dest==bind && !proxy) || (step==1 && dest.id=="wants" && !proxy) || (step==2 && dest==red && proxy) || (step==3 && dest.id=="want-list:test" && !proxy)))step++
                            }
                        }else{
                            val grid=rememberLazyGridState()
                            CardGrid(cards,state=grid,stack=true,deckStyle=true){tapped.set(it.name)}
                            LaunchedEffect(grid){
                                withFrameNanos{}
                                val h=grid.layoutInfo.viewportEndOffset.toFloat()
                                grid.animateScrollBy(h*1.6f,tween(300))
                                grid.animateScrollBy(-h*.8f,tween(450))
                                scrolled.countDown()
                            }
                        }
                    }}
                }
            }
            waitFor("Move Cards To")
            waitFor("Test")
            waitFor("BINDERS")
            waitFor("COLLECTION")
            waitFor("Current location")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text=="Proxy"})
            click(waitFor("Treasures"))
            waitFor("Add Cards To")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text=="Foil"})
            click(waitFor("Add to Wants"))
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text=="Wizards" || it.text=="Add to Wants" || it.text=="Treasures"})
            click(waitFor("OTHER DECKS · 1"))
            waitFor("Wizards")
            click(waitFor("Proxy"))
            waitFor("DECKS")
            waitFor("Blue, Red")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text=="Commander" || it.text=="Treasures"})
            click(waitFor("Dragons"))
            click(waitFor("Cube picks"))
            assertTrue(scrolled.await(8,java.util.concurrent.TimeUnit.SECONDS))
            Thread.sleep(500)
            val strips=nodes(ui.rootInActiveWindow).filter{it.text?.startsWith("Spell ")==true}
            val expanded=strips.single{node->
                val bounds=Rect().also{node.parent.getBoundsInScreen(it)}
                bounds.height()>bounds.width()
            }
            val bounds=Rect().also{expanded.parent.getBoundsInScreen(it)}
            val start=android.os.SystemClock.uptimeMillis()
            for(action in listOf(android.view.MotionEvent.ACTION_DOWN,android.view.MotionEvent.ACTION_UP)){
                val event=android.view.MotionEvent.obtain(start,android.os.SystemClock.uptimeMillis(),action,
                    bounds.exactCenterX(),bounds.exactCenterY(),0)
                event.source=android.view.InputDevice.SOURCE_TOUCHSCREEN
                try{assertTrue(ui.injectInputEvent(event,true))}finally{event.recycle()}
            }
            inst.waitForIdleSync()
            assertEquals(expanded.text.toString(),tapped.get())
            val finishes=java.util.concurrent.CopyOnWriteArrayList<Boolean>()
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    val printing=CardData("test","Test",null,null,"Regular or foil","1",null,
                        mapOf("eur" to "0.20","eur_foil" to "1.25"),finishes=listOf("nonfoil","foil"))
                    Printings(Copy("","test","Test",foil=true),{},chooseFinish={_,foil->finishes.add(foil)},
                        load={_,page->
                            if(page==1)Results(listOf(printing,
                                printing.copy(id="premium",set_name="Premium",finishes=listOf("foil")),
                                printing.copy(id="plain",set_name="Plain",finishes=listOf("nonfoil")))+
                                List(20){printing.copy(id="another$it",set_name="Edition $it")},true)
                            else Results(listOf(printing.copy(id="last",set_name="Last printing")),false)
                        })
                }}}
            }
            fun rect(node:AccessibilityNodeInfo)=Rect().also{node.getBoundsInScreen(it)}
            waitFor("Current printing")
            fun settledTitle():Rect {
                ui.waitForIdle(600,5000)
                if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
                return rect(waitFor("Change printing"))
            }
            val title=settledTitle()
            val density=activity.resources.displayMetrics.density
            val status=activity.window.decorView.rootWindowInsets?.systemWindowInsetTop ?: 0
            assertTrue("Allow room above the printing picker",title.top-status>=80*density)
            val subtitle=rect(nodes(ui.rootInActiveWindow).first{it.text?.toString()=="Test"})
            val list=rect(nodes(ui.rootInActiveWindow).first{it.isScrollable})
            val next=rect(waitFor("Next"))
            assertTrue(title.top<subtitle.top && subtitle.bottom<=list.top)
            assertTrue(list.height()>(next.top-title.top)*.75)
            waitFor("€0.20")
            waitFor("€1.25")
            click(waitFor("Foil"))
            click(waitFor("Nonfoil"))
            click(waitFor("Foil only"))
            // On shorter screens the third finish is below the fold. Scroll
            // to its row without moving the title or the pagination controls.
            if(nodes(ui.rootInActiveWindow).none{it.text?.toString()=="Nonfoil only"}){
                ui.touchSheet(list.centerX(),list.centerY()+list.height()/4,list.centerY()-list.height()/4)
                assertEquals(title,settledTitle())
                assertEquals(next,rect(waitFor("Next")))
            }
            click(waitFor("Nonfoil only"))
            assertEquals(listOf(true,false,true,false),finishes)
            click(waitFor("Next"))
            waitFor("Last printing")
            click(waitFor("Previous"))
            waitFor("Premium")
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
