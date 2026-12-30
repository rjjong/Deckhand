package com.mtgdeckhand.app

import android.content.Intent
import android.net.Uri
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList

class ShareLinksTest {
    private val local="mage-a0123456789b"
    private val remote="abcdef0123456789@deckhand"
    private val deck="sAb_C-0123456789DefGhIJ"
    private val origin="https://mtgdeckhand.com"
    private val peer="https://deckhand.stefvandervelden.workers.dev"
    private fun destination(path:String)=Uri.parse(origin+path).deckhandDestination()

    @Test fun strictShareTargets(){
        assertEquals("invite:$local",destination("/share?invite=$local").shared)
        for(value in listOf(remote,Uri.encode(remote),"ABCDEF0123456789@deckhand"))
            assertEquals("invite:$remote",destination("/share?invite=$value").shared)
        assertEquals("$peer/d/$local",peerShareUrl(local))
        assertNull(peerShareUrl(remote))
        assertEquals(deck.drop(1),destination("/share?deck=$deck&utm_medium=test").shared)
        assertEquals("$peer/?ds=$deck",peerShareUrl(deck))
        for(value in listOf(remote+"x","0"+remote,remote.drop(1),remote.replace("a","z"),
            remote+"@deckhand",remote+".example","$local%0a","$local@deckhand",local.dropLast(1),
            " $local","$local&invite=$remote","$local&%69nvite=$local","$local&deck=$deck")){
            assertNull(value,destination("/share?invite=$value").shared)
            assertNull(peerShareUrl(value))
        }
        for(value in listOf(deck+"%2f",deck+"%0A",deck.drop(1),deck.dropLast(1),deck+"Z",
            deck.replace('_','+'),"$deck&deck=$deck","$deck&invite=$remote")){
            assertNull(destination("/share?deck=$value").shared)
            assertNull(peerShareUrl(value))
        }
        assertEquals("1 A+B & C\n2 Island",destination("/?share_text=1+A%2BB+%26+C%0A2+Island").importText)
        for(value in listOf("","%20","%00","foo&share_text=bar","x".repeat(65537)))
            assertNull(destination("/?share_text=$value").importText)
    }

    private val inst=InstrumentationRegistry.getInstrumentation()
    private fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
        if(root==null)return emptyList()
        return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
    }
    private fun visible()=nodes(inst.uiAutomation.rootInActiveWindow).mapNotNull{it.text?.toString()}
    private fun tap(label:String,long:Boolean=false){
        repeat(70){
            var item=nodes(inst.uiAutomation.rootInActiveWindow).find{
                it.contentDescription?.toString()==label || it.text?.toString()==label
            }
            while(item!=null && !(if(long)item.isLongClickable else item.isClickable))item=item.parent
            if(item?.performAction(if(long)AccessibilityNodeInfo.ACTION_LONG_CLICK else AccessibilityNodeInfo.ACTION_CLICK)==true)return
            Thread.sleep(100)
        }
        fail("Missing action $label")
    }
    private fun expectText(text:String){
        repeat(100){
            if(visible().any{it.contains(text)})return
            Thread.sleep(100)
        }
        fail("Missing $text")
    }

    @Test fun flipButtonIsOnTheCardAndOnlyForSeparateFaces(){
        assertFalse(hasCardBack("split"))
        assertFalse(hasCardBack("adventure"))
        assertFalse(hasCardBack("normal"))
        assertTrue(hasCardBack("transform"))
        assertTrue(hasCardBack("modal_dfc"))
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val card=Copy("","name:Test","Test")
        try{
            inst.runOnMainSync{activity.setContent{GuildTheme{
                var back by remember{mutableStateOf(false)}
                CardCarousel(listOf(card),card,null,back,{},{},flip={back=!back}){
                    androidx.compose.material3.Text("Details")
                }
            }}}
            expectText("Details")
            Thread.sleep(400)
            val button=nodes(inst.uiAutomation.rootInActiveWindow).first{it.contentDescription?.toString()=="Show back"}
            val bounds=android.graphics.Rect().also{button.getBoundsInScreen(it)}
            val display=activity.resources.displayMetrics
            assertTrue(bounds.centerX()<display.widthPixels*.4)
            assertTrue(bounds.centerY().toDouble() in (display.heightPixels*.25)..(display.heightPixels*.5))
            tap("Show back")
            tap("Show front")
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun collectionSelectionOffersOnlySpareCards(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val one=Copy("all","a","Sol Ring",qty=2,record="one")
        val two=Copy("all","b","Lotus Petal",record="two")
        val offered=CopyOnWriteArrayList<Copy>()
        try{
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                androidx.compose.foundation.layout.Box {
                    var selected by remember{mutableStateOf(setOf(one))}
                    if(selected.isNotEmpty())CollectionSelection(selected,{_,_->},listOf(one.copy(shelf="playing",qty=1)),
                        remove={},selectAll={selected=setOf(one,two)},trade={offered.addAll(it)}){selected=emptySet()}
                }
            }}}}
            tap("1")
            expectText("Add to deck…")
            expectText("Add to binder…")
            tap("Select all")
            tap("2")
            tap("Add to trade")
            inst.waitForIdleSync()
            assertEquals(listOf(one.copy(qty=1),two),offered.toList())
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun privacyComesBeforeProfileArtwork(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        try {
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                ProfileActions(true,0,false,{},{},{},{},{},{})
            }}}}
            expectText("Change avatar")
            val labels=visible()
            val privacy=labels.indexOf("Hide my activity")
            assertTrue(privacy>=0 && privacy<labels.indexOf("Change avatar"))
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun federatedFriendIntroductions(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        try{
            val friend=GroupMember(remote,"Robin",0,0,null,remote=true,requestId="original")
            val calls=CopyOnWriteArrayList<Triple<String,String,String?>>()
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                var show by remember{mutableStateOf(false)}
                var count by remember{mutableStateOf<Int?>(null)}
                ProfileActions(false,count,false,{show=true},{},{},{},{},{},remote=true)
                if(show)FriendConnections(friend,{show=false},{count=it},{}){op,handle,id->
                    calls.add(Triple(op,handle,id))
                    val result=if(op=="connections")"""{"connections":[
                        {"name":"Myself","handle":"mage-aaaaaaaaaaaa","status":"self"},
                        {"name":"Kim","handle":"$local","status":"available"},
                        {"name":"Noor","handle":"1111111111111111@deckhand","remote":true,"status":"incoming","requestId":"other"}]}"""
                    else """{"friends":[{"handle":"1111111111111111@deckhand","name":"Noor"}]}"""
                    com.google.gson.Gson().fromJson(result,GroupReply::class.java)
                }
            }}}}
            tap("View friends")
            expectText("You")
            tap("Add friend")
            expectText("Request sent")
            tap("Accept")
            expectText("Friends")
            dismissSheet()
            expectText("3 friends")
            assertEquals(listOf(Triple("connections",remote,"original"),Triple("request",local,null),
                Triple("accept","1111111111111111@deckhand","other")),calls.toList())
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun remoteBinderAndDiscussion(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        try {
            val cache=ViewModelProvider(activity)[OfflineCards::class.java]
            val friend=GroupMember(remote,"Robin",0,1700000000000,null,remote=true,requestId="original")
            val calls=CopyOnWriteArrayList<Map<String,String>>()
            val owner=UUID.randomUUID().toString()
            val account=AccountModel(activity.application,{Session(owner,"fixture","","")},{_,params->
                calls.add(params)
                val response=when(params["op"]){
                    "decks"->"""{"decks":[]}"""
                    "binders"->"""{"binders":[{"id":"binder:trades","name":"Trading","qty":2001}]}"""
                    "binder"->"""{"complete":false,"binderCards":[{"name":"Island","printing":"7286819f-6c57-4503-898c-528786ad86e9","qty":1,"listIds":["binder:trades"]}]}"""
                    "comments"->if(params["deck"]?.startsWith("public:stef-")==true)
                        """{"comments":[],"publicThread":true,"threadRevision":"v1"}"""
                    else """{"comments":[{"id":"opaque.42","name":"Robin","message":"Great combo","posted":42}]}"""
                    else->"{}"
                }
                com.google.gson.Gson().fromJson(response,GroupReply::class.java)
            }){_,_->Snapshot(1,emptyList(),emptyList())}
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                if(account.active)FriendProfile(account,friend,cache,{},{},{},{},{},false,System.currentTimeMillis(),false,false,{},{},{})
            }}}}
            tap("Profile actions")
            tap("View binders")
            expectText("Trading")
            assertFalse(calls.any{it["op"]=="binder"})
            tap("Trading")
            expectText("First 2,000 entries")
            assertEquals("binder:trades",calls.single{it["op"]=="binder"}["binderId"])
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                Discussion(account,ThreadKey(remote,"d1",requestId="original"),androidx.compose.ui.unit.Dp(0f),cache,{})
            }}}}
            expectText("Great combo")
            for(op in listOf("binders","binder","comments")){
                val params=calls.single{it["op"]==op}
                assertEquals(remote,params["handle"])
                assertEquals("original",params["requestId"])
            }
            val publication="public:stef-"+"a".repeat(32)
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                Discussion(account,ThreadKey("",publication),androidx.compose.ui.unit.Dp(0f),cache,{})
            }}}}
            expectText("Add a public comment…")
            assertEquals(publication,calls.last{it["op"]=="comments"}["deck"])
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun tradePickerDisablesOpenTradesAndOffersAvailableFriends(){
        val context=inst.targetContext
        val owner=UUID.randomUUID().toString()
        val activity=inst.startActivitySync(Intent(context,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        try{
            val picked=CopyOnWriteArrayList<String>()
            val account=AccountModel(activity.application,{Session(owner,"fixture","","")},{_,params->
                assertEquals("list",params["op"])
                com.google.gson.Gson().fromJson("""{"friends":[
                    {"handle":"$local","name":"Alex"},
                    {"handle":"$remote","name":"Jamie","remote":true,"canTrade":true},
                    {"handle":"mage-111111111111","name":"Robin","nickname":"Friday pod"}],
                    "trades":[{"handle":"$local","state":"active"},{"handle":"$remote","state":"pending"}]}""",
                    GroupReply::class.java)
            }){_,_->Snapshot(1,emptyList(),emptyList())}
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                if(account.active)TradeFriends(account,{}){picked.add(it.name)}
            }}}}
            expectText("Trade already open")
            expectText("Trade request pending")
            for(name in listOf("Alex","Jamie")){
                val label=nodes(inst.uiAutomation.rootInActiveWindow).first{it.text?.toString()==name}
                assertTrue(generateSequence(label){it.parent}.any{!it.isEnabled})
            }
            tap("Friday pod")
            inst.waitForIdleSync()
            assertEquals(listOf("Robin"),picked)
        }finally{
            inst.runOnMainSync{activity.finish()}
            WorkspaceStore(context).erase(owner)
        }
    }

    @Test fun tradeLinksToPartnerProfileAndSharedBinders(){
        val context=inst.targetContext
        val owner=UUID.randomUUID().toString()
        val activity=inst.startActivitySync(Intent(context,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        try {
            val cache=ViewModelProvider(activity)[OfflineCards::class.java]
            val invite=TradeInvite("Jamie Smith",local,"room",false,"active")
            val offers=CopyOnWriteArrayList<Map<String,String>>()
            val account=AccountModel(activity.application,{Session(owner,"fixture","","")},{_,params->
                if(params["action"]=="offer")offers.add(params)
                val response=when(params["op"]){
                    "wants"->"""{"trades":[{"name":"Jamie Smith","handle":"$local","id":"room","state":"active","revision":2}],
                        "wants":[{"name":"Sol Ring","qty":3,"available":true,"printing":"7286819f-6c57-4503-898c-528786ad86e9"}]}"""
                    "trade"->"""{"room":{"id":"room","revision":2,"state":"active","give":[],"receive":[]}}"""
                    "binders"->{
                        assertEquals(local,params["handle"])
                        """{"binders":[{"id":"a","name":"Trade picks"}],"binderCards":[]}"""
                    }
                    else->"""{"friends":[{"name":"Jamie Smith","handle":"$local","joined":1700000000000,"decks":[]}],
                        "trades":[{"name":"Jamie Smith","handle":"$local","id":"room","state":"active"}]}"""
                }
                com.google.gson.Gson().fromJson(response,GroupReply::class.java)
            }){_,_->Snapshot(1,emptyList(),emptyList())}
            val wants=CopyOnWriteArrayList<Transfer>()
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                var detail by remember{mutableStateOf<Pair<Copy,FriendWantActions>?>(null)}
                var picking by remember{mutableStateOf(false)}
                CompositionLocalProvider(LocalFriendWantOpen provides {card,options->detail=card to options},
                    LocalCardTransfer provides {wants.add(it)}){
                    if(account.active)TradeWindow(account,cache,invite,open={}){}
                }
                detail?.let{(card,options)->
                    Details(cache,card,listOf(card),{},false,false,false,false,false,false,1,emptyList(),
                        account,{},{},{detail=null},{picking=true},{},allowFriendAdd=true)
                    if(picking)Destination(Transfer(card=card),emptyList(),emptyMap(),null,{picking=false},
                        allowWants=true,tradeAction=options.forCard(card){picking=false;detail=null},newWantList={}){_,_,_->}
                }
            }}}}
            expectText("Cards you receive")
            tap("Jamie Smith")
            expectText("Joined")
            tap("Profile actions")
            tap("View binders")
            expectText("Trade picks")
            tap("Back")
            expectText("Joined")
            tap("Profile actions")
            tap("View wants")
            expectText("3")
            assertFalse(visible().any{it.contains("× Sol Ring")})
            tap("Sol Ring",long=true)
            tap("Add")
            expectText("Add to trade (1)")
            tap("Add to Wants…")
            assertEquals("Sol Ring",wants.single().wantCards().single().name)
            tap("Sol Ring",long=true)
            tap("Add")
            tap("Add to trade (1)")
            expectText("Cards you receive")
            assertEquals("Sol Ring",offers.single()["offerNames"])
            assertEquals("room",offers.single()["room"])
            tap("Jamie Smith")
            tap("Profile actions")
            tap("View wants")
            tap("Sol Ring")
            tap("Add to…")
            tap("Add to trade")
            expectText("Cards you receive")
            assertEquals(2,offers.size)
            assertEquals("Sol Ring",offers.last()["offerNames"])
        }finally{
            inst.runOnMainSync{activity.finish()}
            WorkspaceStore(context).erase(owner)
        }
    }

    @Test fun creatorRequiresAnExplicitFriendRequest(){
        val context=inst.targetContext
        val owner=UUID.randomUUID().toString()
        val calls=CopyOnWriteArrayList<Map<String,String>>()
        val activity=inst.startActivitySync(Intent(context,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        try{
            val cache=ViewModelProvider(activity)[OfflineCards::class.java]
            val account=AccountModel(activity.application,{Session(owner,"fixture","","")},{_,params->
                calls.add(params)
                val outgoing=if(params["op"]=="request")"""[{"handle":"$local","name":"Builder"}]""" else "[]"
                com.google.gson.Gson().fromJson("""{"me":{"handle":"mage-111111111111","name":"Me"},
                    "friends":[],"outgoing":$outgoing}""",GroupReply::class.java)
            }){_,_->Snapshot(1,emptyList(),emptyList())}
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                if(account.active)DeckCreatorPage(account,cache,"test",null,{},{
                    GroupMember(local,"Builder",0,0,listOf(GroupDeck("Fire","red","modern",0,null,"public",null)),publicOnly=true)
                }){}
            }}}}
            expectText("Fire")
            expectText("PUBLIC DECKS · 1")
            assertFalse(visible().contains("Last online"))
            assertEquals(listOf("list"),calls.map{it["op"]})
            tap("Add friend")
            expectText("Friend request sent")
            assertEquals(local,calls.last()["handle"])
            assertEquals(listOf("list","request"),calls.map{it["op"]})
        }finally{
            inst.runOnMainSync{activity.finish()}
            WorkspaceStore(context).erase(owner)
        }
    }

    @Test fun playgroupNotificationsAreACompactSheet(){
        val context=inst.targetContext
        val owner=UUID.randomUUID().toString()
        val calls=CopyOnWriteArrayList<Map<String,String>>()
        val activity=inst.startActivitySync(Intent(context,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        try{
            val cache=ViewModelProvider(activity)[OfflineCards::class.java]
            val account=AccountModel(activity.application,{Session(owner,"fixture","","")},{_,params->
                calls.add(params)
                val response=when(params["op"]){
                    "list"->"""{"me":{"handle":"mage-111111111111","name":"Tester"},"friends":[
                        {"handle":"$local","name":"Robin","decks":[]}]}"""
                    "notifications"->"""{"notifications":[{"sequence":42,"body":"Robin accepted","stamp":1700000000000,
                        "unseen":true,"handle":"$local"}]}"""
                    "seen-notifications"->"{}"
                    else->error("Unexpected request")
                }
                com.google.gson.Gson().fromJson(response,GroupReply::class.java)
            }){_,_->Snapshot(1,emptyList(),emptyList())}
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                if(account.active)PlaygroupPage(account,cache,false,null,{},{})
            }}}}
            expectText("Robin")
            val window=ui.rootInActiveWindow.windowId
            tap("Notifications")
            expectText("Robin accepted")
            Thread.sleep(450)
            assertNotEquals(window,ui.rootInActiveWindow.windowId)
            val sheet=nodes(ui.rootInActiveWindow)
            val bounds=android.graphics.Rect().also{rect->sheet.first{it.text?.toString()=="Notifications"}.getBoundsInScreen(rect)}
            assertTrue(bounds.top>activity.resources.displayMetrics.heightPixels/2)
            assertFalse(sheet.any{it.contentDescription?.toString() in listOf("Back","Close")})
            assertTrue(calls.any{it["op"]=="seen-notifications" && it["through"]=="42"})
            tap("Robin accepted")
            expectText("Last online")
            assertEquals(window,ui.rootInActiveWindow.windowId)
            tap("Back")
            expectText("Robin accepted")
            Thread.sleep(450)
            ui.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
            expectText("Playgroup")
            assertEquals(window,ui.rootInActiveWindow.windowId)
        }finally{
            inst.runOnMainSync{activity.finish()}
            WorkspaceStore(context).erase(owner)
        }
    }

    @Test fun peerDecksOnProfileAndSharedWithMe(){
        val context=inst.targetContext
        val owner=UUID.randomUUID().toString()
        val edge=UUID.randomUUID().toString()
        val calls=CopyOnWriteArrayList<Map<String,String>>()
        val activity=inst.startActivitySync(Intent(context,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        try{
            val cache=ViewModelProvider(activity)[OfflineCards::class.java]
            val account=AccountModel(activity.application,{Session(owner,"fixture","","")},{_,params->
                calls.add(params)
                val response=when(params["op"]){
                    "list"->"""{"me":{"handle":"mage-111111111111","name":"Tester"},"friends":[
                        {"handle":"$remote","name":"Robin","remote":true,"requestId":"$edge","joined":1700000000000,"decks":[]}]}"""
                    "decks"->{
                        if(calls.count{it["op"]=="decks"}==1)error("Offline")
                        """{"decks":[{"id":"a","name":"Latest","edited":200,"format":"commander","colors":"RG","bracket":3,"shareType":"public"},
                            {"id":"b","name":"Ruby","edited":100,"format":"modern","colors":"R"}]}"""
                    }
                    "deck"->"""{"payload":{"n":"Ruby","by":"Robin","ds":"Shared description","c":["Mountain"],"m":[],"s":[],"f":"modern"}}"""
                    else->error("Unexpected request")
                }
                com.google.gson.Gson().fromJson(response,GroupReply::class.java)
            }){_,_->Snapshot(1,emptyList(),emptyList())}
            for(folder in listOf(false,true)){
                inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                    if(account.active)key(folder){
                        CompositionLocalProvider(LocalGroup provides GroupNav(account){}){
                            PlaygroupPage(account,cache,folder,null,{},{})
                        }
                    }
                }}}}
                if(!folder){
                    expectText("Robin")
                    tap("Robin")
                    expectText("Shared decks are temporarily unavailable")
                    assertTrue(visible().contains("Robin"))
                    tap("Retry")
                    expectText("Last edited deck")
                }else expectText("Shared With Me")
                expectText("Ruby")
                expectText("B3")
                assertTrue(nodes(inst.uiAutomation.rootInActiveWindow).any{it.contentDescription?.toString()?.contains("public")==true})
                tap("Ruby")
                expectText("Search this deck")
                expectText("Shared description")
                assertFalse(visible().contains("Comments"))
                assertEquals("b",calls.last()["deck"])
                tap("Shared deck actions")
                tap("View profile")
                expectText("Last edited deck")
                expectText("Ruby")
                assertFalse(visible().contains("Add friend"))
            }
            assertEquals(2,calls.count{it["op"]=="deck"})
            calls.filter{it["op"]!="list"}.forEach{
                assertEquals(edge,it["requestId"])
                assertEquals(remote,it["handle"])
                assertEquals("friends-v1",it["federation"])
            }
            assertTrue(account.social?.friends?.first()?.decks.isNullOrEmpty())
        }finally{
            inst.runOnMainSync{activity.finish()}
            WorkspaceStore(context).erase(owner)
        }
    }

    @Test fun guestAndSignedInScreens(){
        val context=inst.targetContext
        val owner=UUID.randomUUID().toString()
        val calls=CopyOnWriteArrayList<Map<String,String>>()
        val activity=inst.startActivitySync(Intent(context,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse("$origin/share?invite=$local"))) as MainActivity
        val store=context.getSharedPreferences("pending-playgroup",0)
        fun send(path:String){
            context.startActivity(Intent(context,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .setAction(Intent.ACTION_VIEW).setData(Uri.parse(origin+path)))
        }
        try{
            expectText("Open in Deckhand")
            assertEquals(local,store.getString("invite",null))
            send("/share?invite=$remote")
            repeat(60){if(store.getString("invite",null)!=remote)Thread.sleep(50)}
            assertEquals(remote,store.getString("invite",null))
            inst.waitForIdleSync()
            expectText("Account & Sync")
            // Both invitations use this heading. Wait for the previous sheet to leave.
            repeat(40){if(visible().contains("Open in Deckhand"))Thread.sleep(50)}
            assertFalse(visible().contains("Open in Deckhand"))
            send("/?share_text=1+Island%0A2+Forest")
            expectText("Format unspecified")
            expectText("Search this deck")
            assertFalse(visible().contains("Import deck"))
            tap("Shared deck actions")
            tap("Import deck")
            expectText("Import deck")
            expectText("2 Forest")
            expectText("Choose a format")
            dismissSheet()
            expectText("Search this deck")
            assertNull(store.getString("invite",null))
            val cache=ViewModelProvider(activity)[OfflineCards::class.java]
            val account=AccountModel(activity.application,{Session(owner,"fixture","","")},{_,params->
                calls.add(params)
                val response=when(params["op"]){
                    "list"->"""{"me":{"handle":"mage-111111111111","name":"Tester"},"friends":[{"handle":"mage-222222222222","name":"Friend"}]}"""
                    "search"->"""{"matches":[{"handle":"${params["query"]}","name":"Invited player"}]}"""
                    else->error("Unexpected request")
                }
                com.google.gson.Gson().fromJson(response,GroupReply::class.java)
            }){_,_->Snapshot(1,emptyList(),emptyList())}
            fun render(content:@Composable ()->Unit){
                inst.runOnMainSync{activity.setContent{GuildTheme{Surface{content()}}}}
            }
            for(id in listOf(remote,local)){
                calls.clear()
                val link=destination("/share?invite=$id")
                render {
                    if(account.active)key(id){ PlaygroupPage(account,cache,false,link.shared?.substringAfter(':'),{},{}) }
                }
                expectText("Invited player")
                expectText(id)
                expectText("Add")
                assertEquals(listOf("list","search"),calls.map{it["op"]})
                assertEquals(id,calls.last()["query"])
                assertEquals("friends-v1",calls.last()["federation"])
                assertEquals(id==local,visible().contains("Open in Deckhand"))
            }
            for(signed in listOf(true,false)){
                val list=requireNotNull(destination("/?share_text=Commander%0A1+Talrand%2C+Sky+Summoner%0A%0ADeck%0A2+Island").importText)
                render{
                    CompositionLocalProvider(LocalDeckImport provides DeckImport(signed){_,_,_->fail("Unexpected import")}){
                        SharedPreview(cache,{requireNotNull(sharedTextDeck(list))},{},{})
                    }
                }
                expectText("Shared deck")
                expectText("Search this deck")
                assertFalse(visible().contains("Import deck"))
                tap("Shared deck actions")
                tap("Import deck")
                expectText("2 Island")
                dismissSheet()
                render{
                    CompositionLocalProvider(LocalDeckImport provides DeckImport(signed){_,_,_->fail("Unexpected import")}){
                        SharedPreview(cache,{SharedList("Linked deck","modern",null,null,null,emptyList(),null,emptyList())},
                            {},{},shareCode=deck)
                    }
                }
                expectText("Search this deck")
                expectText("Open in Deckhand")
            }
        }finally{
            inst.runOnMainSync{activity.finish()}
            store.edit().remove("invite").apply()
            WorkspaceStore(context).erase(owner)
        }
    }
}
