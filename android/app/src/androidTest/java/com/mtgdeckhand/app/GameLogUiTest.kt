package com.mtgdeckhand.app

import android.content.Intent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference

class GameLogUiTest {
    @Test fun optionalFriendDeckAndWinnerStayInMyLog() {
        val inst=InstrumentationRegistry.getInstrumentation()
        val app=inst.targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val activity=inst.startActivitySync(Intent(app,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo> =
            if(root==null)emptyList() else listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        fun enter(text:String){
            repeat(60){
                if(android.os.Build.VERSION.SDK_INT>=34)ui.clearCache()
                val field=nodes(ui.rootInActiveWindow).firstOrNull{it.isEditable}
                if(field!=null && field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,android.os.Bundle().apply{
                    putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,text)
                }))return
                Thread.sleep(100)
            }
            error("Missing name field")
        }
        fun waitFor(label:String){
            repeat(60){
                if(android.os.Build.VERSION.SDK_INT>=34)ui.clearCache()
                if(nodes(ui.rootInActiveWindow).any{it.text?.toString()==label})return
                Thread.sleep(100)
            }
            error("Missing $label")
        }
        fun click(label:String) {
            repeat(60){
                if(android.os.Build.VERSION.SDK_INT>=34)ui.clearCache()
                val visible=nodes(ui.rootInActiveWindow)
                var node=visible.firstOrNull{it.text?.toString()==label || it.contentDescription?.toString()==label}
                while(node!=null && !node.isClickable)node=node.parent
                if(node!=null && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)){
                    Thread.sleep(330)
                    return
                }
                Thread.sleep(100)
            }
            error("Missing $label")
        }
        val alice=GroupMember("alice","Alice",0,0,null,remote=true,requestId="request")
        val bob=GroupMember("bob","Bob",0,0,emptyList())
        val deck=Shelf("deck:test","Test deck","commander")
        val current=Snapshot(10,listOf(deck),emptyList())
        val saved=AtomicReference<Played>()
        val proceed=CompletableDeferred<Unit>()
        lateinit var account:AccountModel
        try{
            store.save(owner,Workspace(current))
            inst.runOnMainSync{
                account=AccountModel(app,{Session(owner,"test","","")},groupRequest={_,data->
                    val reply=GroupReply(null,0,null,listOf(alice,bob),null,null,null,null,null,null,null,null,null,null)
                    if(data["op"]=="list")reply else {
                        check(data["handle"]==alice.handle && data["requestId"]=="request")
                        reply.copy(decks=listOf(GroupDeck("Merfolk","deck:blue","commander",0,null,null,null)))
                    }
                }){_,data->
                    if(data["op"]=="read")current else {
                        proceed.await()
                        current.copy(rev=11,shelves=listOf(deck.copy(playLog=listOf(saved.get()))))
                    }
                }
                activity.setContent{GuildTheme{
                    if(account.active)DeckLog(deck,account,false,{}){game,remove->
                        account.log(deck,game,remove){saved.set(game)}
                    }
                }}
            }
            click("Log a game")
            click("Lost")
            click("Add friend")
            waitFor("1 shared deck")
            waitFor("0 shared decks")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text?.toString() in setOf("alice","bob")})
            click("Alice")
            click("Merfolk")
            click("Winner")
            click("Add friend")
            click("Bob")
            waitFor("No shared decks yet")
            click("None of these")
            click("Bob")
            click("Enter deck name")
            enter("  Cats  ")
            click("Add deck")
            waitFor("Cats")
            click("Add friend")
            click("Enter name")
            enter("  Chris  ")
            click("Add player")
            waitFor("Guest · Choose deck")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text=="Opponent or matchup"})
            click("Save game")
            val game=requireNotNull(saved.get())
            assertEquals("L",game.res)
            assertEquals("alice",game.winner)
            val participants=requireNotNull(game.participants)
            assertEquals(GameParticipant("alice","Alice","deck:blue","Merfolk"),participants.first())
            assertEquals("Bob",participants[1].name)
            assertEquals("Cats",participants[1].deckName)
            assertTrue(participants[1].deckId!!.startsWith("manual:"))
            assertEquals(3,participants.size)
            assertTrue(participants.last().handle.startsWith("guest:"))
            assertEquals("Chris",participants.last().name)
            assertNull(participants.last().deckId)
            assertEquals("0%",account.displaySnapshot.shelves!!.single().playLog!!.winRateLabel())
            proceed.complete(Unit)
            runBlocking{withTimeout(5000){while(account.busy)delay(20)}}
            assertEquals(game,store.load(owner).snapshot.shelves!!.single().playLog!!.single())
        }finally{
            proceed.complete(Unit)
            inst.runOnMainSync{activity.finish()}
            store.erase(owner)
        }
    }
}
