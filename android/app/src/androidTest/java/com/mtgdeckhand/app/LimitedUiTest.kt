package com.mtgdeckhand.app

import android.content.Intent
import android.net.Uri
import android.provider.CalendarContract
import androidx.activity.ComponentActivity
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
    @Test fun eventsButtonUpdatesScheduledCountAndRemainsClickable(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val event=LimitedEvent(id="a",me="a",host="a",status="in",startAt=System.currentTimeMillis()+60000)
        val rows=mutableStateOf(listOf(event,event.copy(id="b")))
        val opened=java.util.concurrent.atomic.AtomicBoolean()
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    val offset=remember{System.currentTimeMillis()-android.os.SystemClock.elapsedRealtime()}
                    EventMenuRow(rows.value,offset){opened.set(true)}
                }}}
            }
            node("2 scheduled events")
            inst.runOnMainSync{rows.value=listOf(event,event.copy(id="b",phase="cancelled"))}
            tap("1 scheduled event")
            inst.waitForIdleSync()
            assertTrue(opened.get())
            inst.runOnMainSync{rows.value=listOf(event.copy(phase="done"),event.copy(id="b",host="b",status="invited"))}
            node("1 invitation")
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"1 scheduled event"))
        }finally{inst.runOnMainSync{activity.finish()}}
    }
    @Test fun constructedSetupSwitchesBetweenMeetupAndTournament(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val request=java.util.concurrent.atomic.AtomicReference<Map<String,Any>>()
        try{
            inst.runOnMainSync{
                val account=ViewModelProvider(activity)[AccountModel::class.java]
                val cards=ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{
                    val scope=rememberCoroutineScope()
                    val controller=remember{LimitedController(Session("test","","",""),scope,{}){_,args->
                        request.set(args)
                        LimitedReply(System.currentTimeMillis(),event=LimitedEvent(id="ABCDEF24",kind="constructed",
                            mode="professional",format="commander",bracket=3,me="a",host="a",status="in",
                            name="Commander tournament",organizer="Alex",players=listOf(LimitedSeat("a","Alex","in",bracket=3))))
                    }}
                    LimitedPage(account,cards,controller){}
                }}}
            }
            tap("Constructed")
            node("Casual")
            node("Commander")
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"Required Commander bracket"))
            tap("Professional")
            node("Required Commander bracket")
            tap("Create")
            node("Commander · Bracket 3")
            val sent=request.get()
            assertEquals("professional",sent["mode"])
            assertEquals("commander",sent["format"])
            assertEquals(3,sent["bracket"])
            assertFalse(sent.containsKey("packs"))
            assertFalse(sent.containsKey("buildMinutes"))
            assertFalse(sent.containsKey("ghosting"))
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun constructedBannerPreservesArtworkAndAcceptsRandomOrSearchedCards(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        val db=androidx.room.Room.inMemoryDatabaseBuilder(inst.targetContext,OracleDb::class.java).build()
        val original=LimitedEvent(id="ABL4ZJ38",name="Club",kind="constructed",art=java.util.UUID.randomUUID().toString())
        val random=OracleRow(java.util.UUID.randomUUID().toString(),"Forest","forest","Land","","Set","1",commander="legal")
        val picked=OracleRow(java.util.UUID.randomUUID().toString(),"Island","island","Land","","Set","2")
        val saves=java.util.concurrent.LinkedBlockingQueue<Map<String,Any>>()
        fun save():Map<String,Any>{
            tap("Back")
            return requireNotNull(saves.poll(4,java.util.concurrent.TimeUnit.SECONDS))
        }
        try{
            kotlinx.coroutines.runBlocking{db.cards().insert(listOf(random,picked))}
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    val scope=rememberCoroutineScope()
                    val c=remember{LimitedController(Session("test","","",""),scope,{},initialCode=original.id){_,req->
                        if(req["op"]=="settings")saves.add(req)
                        LimitedReply(System.currentTimeMillis(),event=original)
                    }}
                    LimitedSetup(original,"constructed",db.cards(),c){}
                }}}
            }
            tap("Back")
            inst.waitForIdleSync()
            assertTrue("Closing unchanged settings should not submit anything",saves.isEmpty())
            tap("Change banner")
            tap("Random card")
            assertEquals(random.id,save()["art"])
            tap("Change banner")
            node("Event banner")
            val field=checkNotNull(editable(inst.uiAutomation.rootInActiveWindow))
            assertTrue(field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,android.os.Bundle().apply{
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,"island")
            }))
            tap("Island")
            assertEquals(picked.id,save()["art"])
        }finally{
            inst.runOnMainSync{activity.finish()}
            db.close()
        }
    }

    @Test fun professionalPodIncludesTheFourthPlayerAndAcceptsTheirResult(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val players=listOf("Alex","Chris","Robin","Sam").map{LimitedSeat(it,it,"in",bracket=3)}
        val pod=LimitedTable("table","Alex","Chris",0,null,null,players.map{it.id})
        val event=LimitedEvent(id="ABCDEF24",name="Club",kind="constructed",format="commander",
            mode="professional",bracket=3,me="Sam",host="Alex",status="in",phase="round",
            ends=System.currentTimeMillis()+3600000,totalRounds=1,players=players,matches=listOf(listOf(pod)))
        val result=java.util.concurrent.atomic.AtomicReference<Map<String,Any>>()
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    val scope=rememberCoroutineScope()
                    val controller=remember{LimitedController(Session("test","","",""),scope,{}){_,args->
                        result.set(args)
                        LimitedReply(System.currentTimeMillis(),event=event)
                    }}
                    Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState())){
                        EventMatches(event,controller)
                    }
                }}}
            }
            node("Alex · Chris · Robin · Sam")
            tap("Enter result")
            awaitButton("Submit result",false)
            tap("Sam")
            tap("Submit result")
            inst.waitForIdleSync()
            assertEquals("score",result.get()["op"])
            assertEquals("Sam",result.get()["winner"])
            assertEquals("table",result.get()["match"])
            assertFalse(result.get().containsKey("a"))
        }finally{inst.runOnMainSync{activity.finish()}}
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
            dismissSheet()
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
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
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
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        val prefs=activity.getSharedPreferences("guest-test",0)
        prefs.edit().remove("name").apply()
        val visitor=LimitedEvent(id="ABL4ZJ38",name="Prerelease",kind="sealed",host="host",status="visitor")
        val subject=java.util.concurrent.atomic.AtomicReference<LimitedController>()
        val entered=java.util.concurrent.atomic.AtomicReference<String>()
        try{
            inst.runOnMainSync{
                val account=ViewModelProvider(activity)[AccountModel::class.java]
                val cards=ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{
                    val scope=rememberCoroutineScope()
                    val c=remember{LimitedController(null,scope,{},initialCode=visitor.id,guestPrefs=prefs){session,req->
                        check(session==null)
                        if(req["op"]=="join")entered.set(req["username"].toString())
                        val e=if(req["id"]!=visitor.id)visitor.copy(id="ABCD2345",kind="draft")
                            else if(entered.get()==null)visitor else visitor.copy(status="requested")
                        LimitedReply(System.currentTimeMillis(),event=e)
                    }.also{subject.set(it)}}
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
            assertEquals("Ada",prefs.getString("name",null))
            tap("Back")
            node("Join event")
            inst.runOnMainSync{
                val c=subject.get()
                c.open("ABCD2345")
                c.action("get")
            }
            awaitButton("Request a seat",true)
            assertEquals("Ada",editable(inst.uiAutomation.rootInActiveWindow)?.text?.toString())
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"Local draft"))
        }finally{prefs.edit().remove("name").apply();inst.runOnMainSync{activity.finish()}}
    }

    @Test fun confirmedGuestCanDismissCalendarAndClearHistory(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        val me=java.util.UUID.randomUUID().toString()
        val e=LimitedEvent(id="ABL4ZJ38",kind="sealed",name="Store prerelease",location="Shop",
            startAt=1800000000000L,calendarEnd=1800012000000L,me=me,status="in",host="host",
            players=listOf(LimitedSeat(me,"Robin","in",accountless=true)))
        val intent=eventCalendarIntent(e)
        val meetup=eventCalendarIntent(e.copy(kind="constructed",format="modern",mode="casual"))
        assertFalse(meetup.hasExtra(CalendarContract.EXTRA_EVENT_END_TIME))
        assertTrue(meetup.getStringExtra(CalendarContract.Events.DESCRIPTION)!!.startsWith("Casual · Modern\n"))
        assertEquals(Intent.ACTION_INSERT,intent.action)
        assertEquals(CalendarContract.Events.CONTENT_URI,intent.data)
        assertEquals(e.name,intent.getStringExtra(CalendarContract.Events.TITLE))
        assertEquals(e.location,intent.getStringExtra(CalendarContract.Events.EVENT_LOCATION))
        assertEquals(e.startAt,intent.getLongExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME,0))
        assertEquals(e.calendarEnd,intent.getLongExtra(CalendarContract.EXTRA_EVENT_END_TIME,0))
        val link="https://mtgdeckhand.com/g/draft-"+e.id
        assertTrue(intent.getStringExtra(CalendarContract.Events.DESCRIPTION)!!.contains(link))
        assertEquals("limited:"+e.id,Uri.parse(link).deckhandDestination().page)
        assertEquals("limited:"+e.id,Uri.parse("https://mtgdeckhand.com/?event="+e.id+"#limited").deckhandDestination().page)
        val subject=java.util.concurrent.atomic.AtomicReference<LimitedController>()
        val cleared=java.util.concurrent.atomic.AtomicBoolean()
        val cancelled=java.util.concurrent.atomic.AtomicBoolean()
        try{
            inst.runOnMainSync{
                val account=ViewModelProvider(activity)[AccountModel::class.java]
                val cards=ViewModelProvider(activity)[OfflineCards::class.java]
                activity.setContent{GuildTheme{Surface{
                    val scope=rememberCoroutineScope()
                    val c=remember{LimitedController(null,scope,{},initialCode=e.id){session,req->
                        check(session==null)
                        when(req["op"]){
                            "get"->LimitedReply(System.currentTimeMillis(),event=if(cancelled.get())e.copy(phase="cancelled") else e)
                            "clear-history"->{
                                cleared.set(true)
                                LimitedReply(System.currentTimeMillis(),events=emptyList())
                            }
                            else->error("unexpected operation")
                        }
                    }.also{subject.set(it)}}
                    LaunchedEffect(c){c.action("get")}
                    LimitedPage(account,cards,c){}
                }}}
            }
            node("Add to calendar")
            tap("Not now")
            inst.waitForIdleSync()
            cancelled.set(true)
            inst.runOnMainSync{subject.get().action("get")}
            node("Event cancelled")
            tap("Back")
            tap("Event preferences")
            tap("Clear event history")
            assertFalse(cleared.get())
            tap("Clear history")
            inst.waitForIdleSync()
            assertTrue(cleared.get())
            assertTrue(subject.get().events.isEmpty())
        }finally{
            activity.getSharedPreferences("event-calendar",0).edit().remove(me).apply()
            inst.runOnMainSync{activity.finish()}
        }
    }

    @Test fun editSetAndScheduleFromPinnedHeader(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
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
                    LimitedSetup(original,"draft",cards.dao,c){}
                }}}
            }
            node("Back")
            tap("Mixed sets")
            tap("Commander Legends")
            tap("Start now")
            node("Event date")
            tap("Next")
            node("Start time")
            // TimeInput can focus the hour field automatically. Allow its sheet
            // to settle and dismiss the keyboard before exercising system back.
            inst.uiAutomation.waitForIdle(500,5000)
            inst.uiAutomation.rootInActiveWindow.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
                ?.performAction(AccessibilityNodeInfo.ACTION_CLEAR_FOCUS)
            inst.uiAutomation.waitForIdle(400,5000)
            dismissSheet()
            node("Reset to start now")
            assertNull(find(inst.uiAutomation.rootInActiveWindow,"Shuffle seats"))
            var scroll=node("Event name")
            while(!scroll.isScrollable)scroll=scroll.parent?:break
            scroll.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)
            inst.waitForIdleSync()
            assertTrue(node("Back").isVisibleToUser)
            tap("Back")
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
            val limited=rect("Events")
            val trade=rect("Trade")
            val lands=rect("Land Calculator")
            val news=rect("News")
            assertTrue(group.top<limited.top && limited.top<trade.top && trade.top<lands.top && lands.top<news.top)
            assertTrue(rect("5").right<group.left)
            val active=rect("1 active event")
            assertTrue(active.right<limited.left)
            assertTrue(rect("5").top<active.top)
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
