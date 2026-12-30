package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Rect
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class FriendProfileUiTest {
    @Test fun playgroupHeaderStaysAboveScrollingFriends(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        fun waitFor(predicate:(AccessibilityNodeInfo)->Boolean):AccessibilityNodeInfo{
            repeat(60){
                nodes(ui.rootInActiveWindow).find(predicate)?.let{return it}
                Thread.sleep(100)
            }
            error("Playgroup control missing")
        }
        fun bounds(name:String)=Rect().also{rect->
            waitFor{it.text?.toString()==name || it.contentDescription?.toString()==name}.getBoundsInScreen(rect)
        }
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface(Modifier.padding(horizontal=8.dp)){
                    PlaygroupList({},2,true,{},{}) {
                        repeat(70){androidx.compose.material3.Text("Friend $it",Modifier.padding(12.dp))}
                    }
                }}}
            }
            val title=bounds("Playgroup")
            assertTrue(bounds("Friend 0").top>title.bottom)
            val bell=bounds("Notifications")
            assertTrue(bell.right<=bounds("Add friends").left)
            assertTrue(waitFor{it.isScrollable}.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD))
            // Wait for a later row to enter the viewport. Compose can keep
            // scrolled-off nodes in the accessibility tree during animation.
            val screen=activity.resources.displayMetrics.heightPixels
            waitFor{node->node.text?.toString()=="Friend 18" && Rect().also(node::getBoundsInScreen).let{
                it.top>=title.bottom && it.bottom<=screen && !it.isEmpty
            }}
            val first=nodes(ui.rootInActiveWindow).find{it.text?.toString()=="Friend 0" && it.isVisibleToUser}
            if(first!=null){
                val rect=Rect().also(first::getBoundsInScreen)
                assertTrue("First friend still visible at $rect",rect.isEmpty || rect.bottom<=0)
            }
            assertEquals(title,bounds("Playgroup"))
            assertEquals(bell,bounds("Notifications"))
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun viewFriendsAndConnect(){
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
                nodes(ui.rootInActiveWindow).find{it.text?.toString()?.contains(label)==true}?.let{return it}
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
        val friend=GroupMember("a","Alex",1,1,emptyList(),3)
        val reply=com.google.gson.Gson().fromJson("""{"connections":[
          {"name":"My profile","handle":"b","status":"self"},
          {"name":"Chris","handle":"000000000000000c@deckhand","remote":true,"status":"available"},
          {"name":"Drew","handle":"000000000000000d@deckhand","remote":true,"status":"incoming","requestId":"own-request"}
        ]}""",GroupReply::class.java)
        val calls=java.util.concurrent.CopyOnWriteArrayList<String>()
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    var show by remember{mutableStateOf(false)}
                    ProfileActions(false,3,false,{show=true},{},{},{},{},art={})
                    if(show)FriendConnections(friend,{show=false},{},{} ){op,handle,requestId->
                        calls.add(op+handle+requestId.orEmpty())
                        if(op=="accept")reply.copy(friends=listOf(friend.copy(handle=handle))) else reply
                    }
                }}}
            }
            waitFor("Nickname")
            click("3 friends")
            waitFor("You")
            click("Add friend")
            waitFor("Request sent")
            click("Accept")
            waitFor("Friends")
            dismissSheet()
            waitFor("3 friends")
            assertEquals(listOf("connectionsa","request000000000000000c@deckhand","accept000000000000000d@deckhandown-request"),calls)
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    var editing by remember{mutableStateOf(false)}
                    var player by remember{mutableStateOf(friend.copy(nickname="Friday pod",activityLabel="Searching cards"))}
                    FriendRow(player,1,false,{},{},{},{},{editing=true})
                    if(editing)FriendNicknameDialog(player,{editing=false}){value->
                        player=player.copy(nickname=value)
                        editing=false
                    }
                }}}
            }
            waitFor("Searching cards")
            var row=waitFor("Friday pod")
            while(!row.isLongClickable)row=requireNotNull(row.parent)
            assertTrue(row.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK))
            click("Edit nickname")
            click("Clear")
            waitFor("Alex")
            val peer=friend.copy(handle="0123456789abcdef@deckhand",remote=true,seen=0)
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{FriendBanner(0.dp,peer,10)}}}
            }
            waitFor("Not shared")
            waitFor("Alex")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text?.toString() in listOf(peer.handle,"User ID")})
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    FriendBanner(0.dp,peer.copy(seen=10,activityLabel="Trading cards"),10)
                }}}
            }
            waitFor("Trading cards")
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    ProfileActions(false,0,false,{},{},{},{},{},art={},remote=true)
                }}}
            }
            waitFor("Nickname")
            waitFor("Remove friend")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text?.toString()=="Request trade"})
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    ProfileActions(true,0,false,{},{},{},{},{},art={})
                }}}
            }
            waitFor("Hide my activity")
            waitFor("View wants")
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text?.toString()?.contains("Share Wants with Deckhand friends")==true})
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
