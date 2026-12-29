package com.mtgdeckhand.app

import android.content.Intent
import android.net.Uri
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class LimitedUiTest {
    private val inst=InstrumentationRegistry.getInstrumentation()
    private fun find(node:AccessibilityNodeInfo?,label:String):AccessibilityNodeInfo? {
        if(node==null)return null
        if(node.text?.toString()?.trim()==label || node.contentDescription?.toString()==label)return node
        for(i in 0 until node.childCount)find(node.getChild(i),label)?.let{return it}
        return null
    }
    private fun node(label:String):AccessibilityNodeInfo {
        repeat(55){
            if(android.os.Build.VERSION.SDK_INT>=34)inst.uiAutomation.clearCache()
            find(inst.uiAutomation.rootInActiveWindow,label)?.let{return it}
            Thread.sleep(80)
        }
        error("Missing $label")
    }
    private fun button(label:String):AccessibilityNodeInfo{
        var child=node(label)
        while(child.isEnabled && !child.isClickable)child=child.parent ?: break
        return child
    }
    // Compose can publish the new text to accessibility a frame before the
    // enclosing button's enabled flag. Wait for both parts of the transition.
    private fun awaitButton(label:String,enabled:Boolean):AccessibilityNodeInfo {
        repeat(24){
            val target=button(label)
            if(target.isEnabled==enabled && (!enabled || target.isClickable))return target
            Thread.sleep(60)
        }
        error("Button $label did not reach enabled=$enabled")
    }
    private fun tap(label:String){
        assertTrue("Cannot press $label",awaitButton(label,true).performAction(AccessibilityNodeInfo.ACTION_CLICK))
    }
    @Test fun ghostCheckpointReadinessAndReturn(){
        val link="https://mtgdeckhand.com/g/draft-ABL4ZJ38"
        assertEquals("limited:ABL4ZJ38",Uri.parse(link).deckhandDestination().page)
        assertEquals("ABL4ZJ38",eventCode(link))
        assertNull(eventCode("ABL4ZJ30"))
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val alice=LimitedSeat("a","Alice","in")
        val bob=LimitedSeat("b","Bob","in",ghost=true)
        val lobby=LimitedEvent(id="ABL4ZJ38",rev=1,host="a",me="a",status="in",phase="opening",pack=1,
            players=listOf(alice,bob),seats=listOf("a","b"),name="Draft night",ghosting=true)
        val room=mutableStateOf(lobby)
        val uploaded=lobby.copy(players=listOf(alice,bob.copy(archive=listOf(PackRef("receipt",1)))))
        val picked=uploaded.copy(me="b",phase="pick",pickTimer=true,pick=1,ends=System.currentTimeMillis()+90000)
        val returned=java.util.concurrent.atomic.AtomicBoolean()
        try {
            inst.runOnMainSync{
                val account=ViewModelProvider(activity)[AccountModel::class.java]
                activity.setContent{GuildTheme{Surface{
                    val scope=rememberCoroutineScope()
                    val c=remember{LimitedController(Session("test","","",""),scope,{}){_,request->
                        if(request["op"]=="returned" && request["seat"]=="b")returned.set(true)
                        LimitedReply(System.currentTimeMillis(),event=room.value)
                    }}
                    Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState())){
                        LimitedRoom(room.value,c,account,{})
                    }
                }}}
            }
            node("Waiting for ghost players to record all cards.")
            awaitButton("Start drafting",false)
            inst.runOnMainSync{room.value=lobby.copy(me="b")}
            node("Record cards")
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"Take photo"))
            inst.runOnMainSync{room.value=uploaded}
            node("View cards")
            awaitButton("Start drafting",true)
            inst.runOnMainSync{room.value=picked}
            node("Ready")
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"OPENED BOOSTERS"))
            inst.runOnMainSync{room.value=picked.copy(ends=0,remaining=30000)}
            node("00:30")
            assertEquals("Paused",node("Paused").contentDescription.toString())
            inst.runOnMainSync{room.value=picked.copy(pickTimer=false,ends=0)}
            node("Pack 1 of 3")
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"Ready"))
            val match=LimitedTable("match","a","b",0,null,null)
            val round=uploaded.copy(phase="round",matches=listOf(listOf(match)),totalRounds=1)
            inst.runOnMainSync{room.value=round}
            tap("Enter result")
            node("Draws")
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"2–0"))
            tap("Cancel")
            inst.runOnMainSync{room.value=round.copy(phase="done",matches=listOf(listOf(match.copy(result=LimitedResult(2,1,0)))))}
            tap("MATCH HISTORY")
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"Override"))
            tap("Confirm cards returned")
            node("All cards returned?")
            tap("Confirm return")
            inst.waitForIdleSync()
            assertTrue(returned.get())
        } finally {inst.runOnMainSync{activity.finish()}}
    }

    private fun editable(node:AccessibilityNodeInfo?):AccessibilityNodeInfo?{
        if(node==null || node.isEditable)return node
        for(i in 0 until node.childCount)editable(node.getChild(i))?.let{return it}
        return null
    }

    @Test fun recordBySearchReviewDuplicatesAndReopenAfterReturn(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val db=androidx.room.Room.inMemoryDatabaseBuilder(inst.targetContext,OracleDb::class.java).build()
        val island=BoosterCard("f74e199a-1408-470c-b1e2-90e0f3731674","Test Island","Test set","12")
        val alice=LimitedSeat("a","Alice","in",ghost=true)
        val slot=PackSlot("ABL4ZJ38","a",1)
        val e=LimitedEvent(id=slot.event,me="a",host="h",players=listOf(alice),pack=1,phase="opening",status="in",size=8)
        val saved=java.util.concurrent.atomic.AtomicReference<List<*>?>()
        try{
            kotlinx.coroutines.runBlocking{
                db.cards().insert(listOf(OracleRow(island.id,island.name,"test island","Land","",island.setName,island.number)))
            }
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    val scope=rememberCoroutineScope()
                    val controller=remember{LimitedController(Session("test","","",""),scope,{},initialCode=e.id,initialPack=slot){_,req->
                        when(req["op"]){
                            "record"->{saved.set(req["cards"] as List<*>);LimitedReply(System.currentTimeMillis(),event=e)}
                            "pack"->LimitedReply(System.currentTimeMillis(),cards=List(8){island})
                            else->error("unexpected operation")
                        }
                    }.apply{drafts[slot]=List(6){island}}}
                    val archived=e.copy(phase="done",me="h",players=listOf(alice.copy(returned=true,archive=listOf(PackRef("saved",1)))))
                    val target=controller.booster
                    if(target==null)Column(Modifier.safeDrawingPadding()){GhostPacks(archived,controller)}
                    else key(target){
                        Box(Modifier.fillMaxSize().imePadding()){
                            BoosterEditor(if(target==slot)e else archived,controller,target,db.cards()){controller.booster=null}
                        }
                    }
                }}}
            }
            node("2 more to record")
            tap("Scan cards")
            node("Pack 1 · 6 / 8")
            tap("Back")
            node("2 more to record")
            val field=checkNotNull(editable(inst.uiAutomation.rootInActiveWindow))
            assertTrue(field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,android.os.Bundle().apply{
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,"test island")
            }))
            tap("Add Test Island")
            node("1 more to record")
            tap("Another copy of Test Island")
            awaitButton("Save pack · 8 cards",true)
            tap("Remove Test Island")
            awaitButton("1 more to record",false)
            tap("Another copy of Test Island")
            tap("Save pack · 8 cards")
            tap("View cards")
            node("Test Island")
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"Edit pack"))
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"Scan cards"))
            assertEquals(8,saved.get()?.size)
        }finally{inst.runOnMainSync{activity.finish()};db.close()}
    }

    @Test fun eventTitleAndSetAppearInSeparateRows(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val event=LimitedEvent(id="ABL4ZJ38",name="Friday night",setName="Test set",location="Studio",startAt=1800000000000,
            phase="lobby",organizer="Charlie",status="in",me="a",host="a",
            players=listOf(LimitedSeat("a","Charlie","in")))
        try{
            inst.runOnMainSync{
                val account=ViewModelProvider(activity)[AccountModel::class.java]
                val cards=ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{
                    val scope=rememberCoroutineScope()
                    val c=remember{LimitedController(Session("test","","",""),scope,{}){_,_->
                        LimitedReply(System.currentTimeMillis(),event=event)
                    }}
                    LaunchedEffect(Unit){c.action("get")}
                    LimitedPage(account,cards,c){}
                }}}
            }
            fun rect(label:String)=android.graphics.Rect().also{node(label).getBoundsInScreen(it)}
            assertTrue(rect("Friday night").bottom<=rect("Booster Draft").bottom)
            assertTrue(rect("Booster Draft").bottom<rect("Test set").top)
            assertEquals(rect(eventDate(event.startAt)).top,rect("Studio").top)
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun guestNeedsUsernameToRequestSeat(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val visitor=LimitedEvent(id="ABL4ZJ38",name="Draft",host="host",status="visitor")
        val entered=java.util.concurrent.atomic.AtomicReference<String>()
        try{
            inst.runOnMainSync{
                val account=ViewModelProvider(activity)[AccountModel::class.java]
                val cards=ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{
                    val scope=rememberCoroutineScope()
                    val c=remember{LimitedController(null,scope,{},initialCode=visitor.id){session,req->
                        check(session==null)
                        if(req["op"]=="join")entered.set(req["username"].toString())
                        LimitedReply(System.currentTimeMillis(),event=if(entered.get()==null)visitor else visitor.copy(status="requested"))
                    }}
                    LaunchedEffect(c){c.action("get")}
                    LimitedPage(account,cards,c){}
                }}}
            }
            awaitButton("Request a seat",false)
            val field=checkNotNull(editable(inst.uiAutomation.rootInActiveWindow))
            assertTrue(field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,android.os.Bundle().apply{
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,"  Ada  ")
            }))
            tap("Request a seat")
            node("Waiting for the organizer to approve your seat.")
            assertEquals("Ada",entered.get())
            tap("Back")
            node("Join event")
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"Local draft"))
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun editSetAndScheduleFromPinnedHeader(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val original=LimitedEvent(id="ABL4ZJ38",name="Friday",setName="Mixed sets",size=12)
        val saved=java.util.concurrent.atomic.AtomicReference<Map<String,Any>>()
        try{
            inst.runOnMainSync{
                val cards=ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{
                    val scope=rememberCoroutineScope()
                    val c=remember{LimitedController(Session("test","","",""),scope,{},initialCode=original.id){_,req->
                        if(req["op"]=="settings")saved.set(req)
                        LimitedReply(System.currentTimeMillis(),sets=listOf(LimitedSet("Commander Legends","cmr",20)),event=original)
                    }}
                    LimitedSetup(original,true,cards,c){}
                }}}
            }
            node("Save")
            tap("Mixed sets")
            tap("Commander Legends")
            tap("Start now")
            node("Event date")
            tap("Next")
            node("Start time")
            tap("Set time")
            node("Reset to start now")
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"Shuffle seats"))
            var scroll=node("Event name")
            while(!scroll.isScrollable)scroll=scroll.parent?:break
            scroll.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
            inst.waitForIdleSync()
            assertTrue(node("Save").isVisibleToUser)
            tap("Save")
            inst.waitForIdleSync()
            assertEquals("cmr",saved.get()["setCode"])
            assertEquals(20,saved.get()["size"])
            assertEquals(false,saved.get()["pickTimer"])
            assertTrue(saved.get()["startAt"] as Long>0)
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun menuOrdersToolsAndShowsSeparateCounts(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val s=Session(java.util.UUID.randomUUID().toString(),"test","","")
        val owner=AccountModel(activity.application,{s},{_,_->
            com.google.gson.Gson().fromJson("""{"me":{"handle":"me","name":"Player"},"unseen":5}""",GroupReply::class.java)
        }){_,_->Snapshot(1,emptyList(),emptyList())}
        try{
            inst.runOnMainSync{
                val cards=ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{
                    if(owner.active){
                        val scope=rememberCoroutineScope()
                        val c=remember{LimitedController(s,scope,{}){_,_->
                            LimitedReply(System.currentTimeMillis(),event=LimitedEvent(id="ABCDEF24",me="me",status="in",phase="build"))
                        }}
                        LaunchedEffect(c){c.action("get");owner.group("status")}
                        CompositionLocalProvider(LocalLimited provides c){
                            MobileHub(owner,cards,"Menu",{},{},{},{})
                        }
                    }
                }}}
            }
            fun rect(label:String)=android.graphics.Rect().also{node(label).getBoundsInScreen(it)}
            val group=rect("Playgroup")
            val limited=rect("Limited Events")
            val trade=rect("Trade")
            val lands=rect("Land Calculator")
            val news=rect("News")
            assertTrue(group.top<limited.top && limited.top<trade.top && trade.top<lands.top && lands.top<news.top)
            assertTrue(rect("5").right<group.left)
            assertTrue(rect("1").right<limited.left)
            assertTrue(rect("5").top<rect("1").top)
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
