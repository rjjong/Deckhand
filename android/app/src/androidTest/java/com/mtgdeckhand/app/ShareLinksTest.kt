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
    private fun tap(label:String){
        repeat(70){
            var item=nodes(inst.uiAutomation.rootInActiveWindow).find{
                it.contentDescription?.toString()==label || it.text?.toString()==label
            }
            while(item!=null && !item.isClickable)item=item.parent
            if(item?.performAction(AccessibilityNodeInfo.ACTION_CLICK)==true)return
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
            tap("Cancel")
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
                tap("Cancel")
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
