package com.mtgdeckhand.app

import android.content.Intent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Surface
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class TradeUiTest {
    @Test fun activeFriendIsRevealedAfterManyDraftsAndCardCanBeInspected(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        val draft=Trade(emptyList(),emptyList(),null)
        val room=TradeInvite("Jamie Smith","j","active",false,"active")
        val item=TradeItem("Test print","tst","23",true,1,1.8,null)
        val inspected=java.util.concurrent.atomic.AtomicInteger(-1)
        val profile=java.util.concurrent.atomic.AtomicBoolean()
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{Column{
                    TradeTabs(draft.copy(drafts=List(8){draft}),listOf(room),room.id,true,{},{},{})
                    TradeSide(listOf(item),true,room.name,false,{profile.set(true)},{},{},true,{inspected.set(it)},{_,_->})
                }}}}
            }
            repeat(60){
                val all=nodes(ui.rootInActiveWindow)
                if(all.any{it.isVisibleToUser && it.text?.toString()=="Jamie"}){
                    var name=all.first{it.text?.contains(room.name)==true}
                    while(!name.isClickable)name=requireNotNull(name.parent)
                    assertTrue(name.performAction(AccessibilityNodeInfo.ACTION_CLICK))
                    inst.waitForIdleSync()
                    assertTrue(profile.get())
                    var card=all.first{it.text?.contains("Test print")==true}
                    while(!card.isClickable)card=requireNotNull(card.parent)
                    assertTrue(card.performAction(AccessibilityNodeInfo.ACTION_CLICK))
                    inst.waitForIdleSync()
                    assertEquals(0,inspected.get())
                    return
                }
                Thread.sleep(100)
            }
            error("The active trade was not visible")
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun remoteOfferReviewAndCounterUseOnlyPrintingFields(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val s=Session(java.util.UUID.randomUUID().toString(),"test","","")
        val friend=GroupMember("0123456789abcdef@deckhand","Robin",0,0,null,remote=true,requestId="edge",canTrade=true)
        val offered=java.util.concurrent.atomic.AtomicReference<Map<String,String>>()
        val cancelled=java.util.concurrent.atomic.AtomicBoolean()
        val closed=java.util.concurrent.atomic.AtomicBoolean()
        val ring=PeerCard("Sol Ring",null,null,null,false,1,true)
        val lotus=PeerCard("Lotus Petal",null,null,null,true,1,false)
        val original=PeerOffer("one",true,"open",1,null,listOf(lotus),listOf(ring),"Friday",emptyList(),false,null,null)
        val owner=AccountModel(activity.application,{s},{_,req->
            val result=when(req["action"]){
                "catalog"->mapOf("peerCards" to listOf(ring),"tradeStock" to listOf(lotus))
                "counter"->{
                    offered.set(req)
                    mapOf("peerOffers" to listOf(original.copy(tradeId="two",incoming=false,give=listOf(lotus),want=listOf(ring))))
                }
                "withdraw"->{
                    cancelled.set(req["room"]=="two")
                    mapOf("peerOffers" to listOf(original.copy(tradeId="two",incoming=false,state="withdrawn")))
                }
                "view"->mapOf("peerOffers" to listOf(if(offered.get()==null)original else
                    original.copy(tradeId="two",incoming=false,state=if(cancelled.get())"withdrawn" else "open",sending="propose")))
                else->emptyMap()
            }
            val gson=com.google.gson.Gson()
            gson.fromJson(gson.toJson(result),GroupReply::class.java)
        }){_,_->Snapshot(1,emptyList(),emptyList())}
        fun find(n:AccessibilityNodeInfo?,label:String):AccessibilityNodeInfo?{
            if(n==null)return null
            if(n.text?.toString().equals(label,ignoreCase=true) || n.contentDescription?.toString()==label)return n
            for(i in 0 until n.childCount)find(n.getChild(i),label)?.let{return it}
            return null
        }
        fun node(label:String):AccessibilityNodeInfo{
            repeat(60){
                if(android.os.Build.VERSION.SDK_INT>=34)inst.uiAutomation.clearCache()
                find(inst.uiAutomation.rootInActiveWindow,label)?.let{return it}
                Thread.sleep(80)
            }
            error("Missing $label")
        }
        fun tap(label:String){
            var n=node(label)
            while(!n.isClickable)n=n.parent ?: error("No action for $label")
            assertTrue(n.performAction(AccessibilityNodeInfo.ACTION_CLICK))
        }
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{Column{
                    if(owner.active)PeerTrade(owner,friend,null,{},{},null,selected={closed.set(it==null)})
                }}}}
            }
            node("Incoming offer")
            node("Cards you give")
            node("Lotus Petal")
            node("Cards you receive")
            node("Sol Ring")
            tap("Counter")
            node("Counteroffer")
            node("On your Wants")
            tap("Send counteroffer")
            node("Offer sent")
            val sent=offered.get()
            assertEquals("edge",sent["requestId"])
            assertEquals("1",sent["revision"])
            assertEquals("one",sent["room"])
            val take=org.json.JSONArray(sent["want"]).getJSONObject(0)
            assertEquals("Sol Ring",take.getString("name"))
            assertTrue(take.has("scryfallId") && take.isNull("scryfallId"))
            assertFalse(take.has("needed"))
            assertTrue(org.json.JSONArray(sent["give"]).getJSONObject(0).getBoolean("foil"))
            tap("Cancel trade")
            node("Withdrawn")
            assertTrue(cancelled.get())
            assertTrue(closed.get())
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
