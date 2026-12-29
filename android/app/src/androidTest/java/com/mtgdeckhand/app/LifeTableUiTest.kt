package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Rect
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class LifeTableUiTest {
    private val inst=InstrumentationRegistry.getInstrumentation()
    private lateinit var store:GameStore
    private fun find(node:AccessibilityNodeInfo?,label:String):AccessibilityNodeInfo? {
        if(node==null)return null
        if(node.text?.toString()==label || node.contentDescription?.toString()==label)return node
        for(i in 0 until node.childCount)find(node.getChild(i),label)?.let{return it}
        return null
    }
    private fun bounds(label:String):Rect {
        repeat(50){
            val node=find(inst.uiAutomation.rootInActiveWindow,label)
            if(node!=null)return Rect().also{node.getBoundsInScreen(it)}
            Thread.sleep(60)
        }
        error("Missing $label")
    }
    private fun absent(label:String){
        inst.waitForIdleSync()
        val automation=inst.uiAutomation
        if(android.os.Build.VERSION.SDK_INT>=34)automation.clearCache()
        val node=find(automation.rootInActiveWindow,label)
        if(node!=null){
            val now=System.currentTimeMillis()
            val ages=store.games.current!!.lastChanges().mapValues{now-it.value.at}
            fail("Still showing $label at ages $ages")
        }
    }
    private fun touch(label:String,hold:Long=0) {
        val box=bounds(label)
        val start=SystemClock.uptimeMillis()
        fun send(action:Int){
            val event=MotionEvent.obtain(start,SystemClock.uptimeMillis(),action,box.exactCenterX(),box.exactCenterY(),0)
            event.source=InputDevice.SOURCE_TOUCHSCREEN
            inst.sendPointerSync(event)
            event.recycle()
        }
        send(MotionEvent.ACTION_DOWN)
        Thread.sleep(hold.coerceAtLeast(36))
        send(MotionEvent.ACTION_UP)
        inst.waitForIdleSync()
    }
    private val lastSeat=androidx.compose.runtime.mutableStateOf<Int?>(null)
    private fun table(match:Match=Match(listOf("Alice","Bob"),40,format="Commander",layout="2f"),
                      roll:TableRoll?=null,event:LimitedEvent?=null,test:()->Unit){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        inst.runOnMainSync{store=ViewModelProvider(activity)[GameStore::class.java]}
        try{
            val timeout=SystemClock.uptimeMillis()+5000
            while(store.loading && SystemClock.uptimeMillis()<timeout)Thread.sleep(60)
            assertFalse(store.loading)
            val previous=store.games
            try{
                inst.runOnMainSync{
                    store.play(match)
                    activity.setContent{GuildTheme{Surface{
                        val game=store.games.current ?: return@Surface
                        LifeTable(game,game.scores(),store,true,true,true,{_,_->},{},{},lastSeat.value,roll!=null,roundEvent=event)
                        if(roll!=null)TableRollOverlay(game,roll,{lastSeat.value=it},{},{},{})
                    }}}
                }
                if(roll==null)bounds("Bob gain life")
                test()
            }finally{inst.runOnMainSync{store.save(previous)}}
        }finally{inst.runOnMainSync{activity.finish()}}
    }
    private fun bob()=store.games.current!!.scores()[1]

    @Test fun roundReopensTheSameGameAndLeavesRegularLifeAlone(){
        val activity=inst.startActivitySync(Intent(inst.targetContext,MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val match=LimitedTable(java.util.UUID.randomUUID().toString(),"a","b",0,null,null)
        val room=LimitedEvent(id="ABL4ZJ38",phase="round",me="b",host="a",status="in",totalRounds=1,
            players=listOf(LimitedSeat("a","Alice","in"),LimitedSeat("b","Bob","in")),
            matches=listOf(listOf(match)),remaining=482000)
        try{
            inst.runOnMainSync{
                val models=ViewModelProvider(activity)
                val account=models[AccountModel::class.java]
                val cards=models[OfflineCards::class.java]
                store=models[GameStore::class.java]
                activity.setContent{GuildTheme{Surface{
                    val scope=rememberCoroutineScope()
                    val controller=remember{LimitedController(null,scope,{})}
                    if(controller.fullTable!=null)EventLife(room,account,cards){controller.fullTable=null}
                    else Column{EventMatches(room,controller)}
                }}}
            }
            bounds("Life Tracker")
            val previous=store.games.current
            touch("Life Tracker")
            touch("Skip animation")
            touch("Dismiss roll")
            bounds("08:02")
            touch("Bob gain life")
            bounds("21")
            touch("Round timer facing left")
            touch("Return to round")
            bounds("Enter result")
            touch("Life Tracker")
            bounds("21")
            bounds("08:02")
            assertEquals(previous,store.games.current)
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun eventTimerTurnsWithoutPassingTheTurnOrChangingLife()=table(
        Match(listOf("Alice","Bob"),20,format="Limited",layout="2f",eventTable="demo"),
        event=LimitedEvent(phase="round",ends=System.currentTimeMillis()+900000)
    ){
        val initial=store.games.current
        touch("Round timer facing left",800)
        touch("Round timer facing right",800)
        assertEquals(initial,store.games.current)
        touch("Round timer facing left")
        bounds("Return to round")
    }

    @Test fun skippedHighRollHighlightsItsWinnerWithoutChangingActiveSeatOrLife()=table(roll=TableRoll(0,1)){
        touch("Skip animation")
        bounds("Highest roll")
        bounds("Bob")
        assertEquals(1,lastSeat.value)
        assertEquals(0,store.games.current!!.active)
        assertEquals(40,bob().life)
    }

    @Test fun aNewTurnDropsAdjustmentsAndCancelsAHeldButton()=table {
        val box=bounds("Bob lose life")
        val start=SystemClock.uptimeMillis()
        fun send(action:Int){
            val event=MotionEvent.obtain(start,SystemClock.uptimeMillis(),action,box.exactCenterX(),box.exactCenterY(),0)
            event.source=InputDevice.SOURCE_TOUCHSCREEN
            inst.sendPointerSync(event)
            event.recycle()
        }
        send(MotionEvent.ACTION_DOWN)
        try{
            bounds("−10")
            inst.runOnMainSync{
                val old=store.games.current!!
                store.update(old.started){it.pass(System.currentTimeMillis())}
            }
            Thread.sleep(800)
        }finally{send(MotionEvent.ACTION_UP)}
        absent("−10")
        assertEquals(30,bob().life)
        assertEquals(2,store.games.current!!.turn)
    }

    // Pass -e rollSamples 1000000 to collect distributions on the Android runtime.
    // Only structural properties belong in assertions on an unseeded draw.
    @Test fun samplePlayerDraws(){
        val trials=InstrumentationRegistry.getArguments().getString("rollSamples")?.toInt() ?: 1000
        for(players in 2..8)for(mode in listOf("first","high")){
            val game=Match(List(players){"Player ${it+1}"},40)
            val counts=IntArray(players)
            var last=-1
            var repeats=0
            repeat(trials){
                val winner=if(mode=="first")game.withRandomStarter().active else drawRoll(0,players).value
                val loops=kotlin.random.Random.nextInt(2,4)
                if(it<100)assertEquals(winner,game.spinSteps(winner,loops).last().first)
                counts[winner]++
                if(winner==last)repeats++
                last=winner
            }
            assertEquals(trials,counts.sum())
            inst.sendStatus(2,android.os.Bundle().apply{
                putString("stream","\nAndroid $mode $players $repeats ${counts.joinToString(" ")}\n")
            })
        }
    }

    @Test fun twoPlayersCanTapAndHoldIndependently()=table {
        val boxes=listOf(bounds("Alice gain life"),bounds("Bob lose life"))
        val start=SystemClock.uptimeMillis()
        fun send(action:Int,vararg ids:Int){
            val props=ids.map{i->MotionEvent.PointerProperties().apply{
                id=i
                toolType=MotionEvent.TOOL_TYPE_FINGER
            }}.toTypedArray()
            val coords=ids.map{i->MotionEvent.PointerCoords().apply{
                x=boxes[i].exactCenterX()
                y=boxes[i].exactCenterY()
                pressure=1f
                size=1f
            }}.toTypedArray()
            val event=MotionEvent.obtain(start,SystemClock.uptimeMillis(),action,ids.size,props,coords,
                0,0,1f,1f,0,0,InputDevice.SOURCE_TOUCHSCREEN,0)
            inst.sendPointerSync(event)
            event.recycle()
        }
        send(MotionEvent.ACTION_DOWN,0)
        send(MotionEvent.ACTION_POINTER_DOWN or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT),0,1)
        send(MotionEvent.ACTION_POINTER_UP or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT),0,1)
        Thread.sleep(1150)
        send(MotionEvent.ACTION_UP,0)
        inst.waitForIdleSync()
        val game=store.games.current!!
        assertEquals(39,bob().life)
        assertTrue(game.scores()[0].life>=60)
        assertTrue(game.events.filter{it.player==0}.all{it.amount==10})
        Thread.sleep(550)
        assertEquals(game,store.games.current)
    }

    @Test fun successiveActionsUseTheLatestGame()=table{
        inst.runOnMainSync{
            val start=store.games.current!!.started
            store.update(start){it.adjust(ScoreTarget(1,"Life"),-2,100)}
            store.update(start){it.counter(0,"Tax",2)}
            store.update(start){it.pass(1000)}
            store.update(start-1){it.adjust(ScoreTarget(1,"Life"),-10,200)}
            assertEquals(38,bob().life)
            assertEquals(2,store.games.current!!.turn)
            assertEquals(2,store.games.current!!.counts(0)["Tax"])
        }
    }

    @Test fun poisonAndCommanderUseCurrentModeAndActualCount()=table {
        touch("BOB")
        touch("Bob gain poison")
        assertEquals(40,bob().life)
        assertEquals(1,bob().poison)
        touch("Bob lose poison",750)
        assertEquals(0,bob().poison)
        assertEquals(40,bob().life)
        touch("Alice gain commander")
        assertEquals(39,bob().life)
        assertEquals(1,bob().damage[0])
        touch("Alice lose commander",750)
        assertEquals(40,bob().life)
        assertEquals(0,bob().damage[0])
        touch("Done")
        touch("Bob lose life")
        assertEquals(39,bob().life)
        assertEquals(0,bob().poison)
    }

    @Test fun rotatedSeatsKeepTheRecipientWhenSwitchingPlayers()=table(
        Match(listOf("Alice","Bob","Carol","Dave"),40,format="Commander",layout="4q")
    ){
        touch("Carol lose life")
        touch("CAROL")
        touch("Carol gain poison")
        touch("Bob gain commander")
        touch("Done")
        touch("BOB")
        touch("Bob gain poison")
        touch("Carol gain commander")
        touch("Done")
        val scores=store.games.current!!.scores()
        assertEquals(listOf(40,39,38,40),scores.map{it.life})
        assertEquals(listOf(0,1,1,0),scores.map{it.poison})
        assertEquals(mapOf(1 to 1),scores[2].damage)
        assertEquals(mapOf(2 to 1),scores[1].damage)
    }

    @Test fun runningAmountsSurviveFocusThenExpireWithoutMoreTaps()=table {
        touch("Bob lose life")
        touch("Alice gain life")
        touch("Bob lose life")
        bounds("−2")
        touch("BOB")
        touch("Done")
        bounds("−2")
        bounds("+1")
        Thread.sleep(2800)
        absent("−2")
        absent("+1")
        touch("BOB")
        touch("Done")
        absent("−2")
        touch("Bob lose life")
        bounds("−1")
        assertEquals(listOf(41,37),store.games.current!!.scores().map{it.life})
    }

    @Test fun poisonAndCommanderExpireIndependentlyAndDoNotResurface()=table{
        touch("BOB")
        touch("Bob gain poison")
        bounds("+1")
        Thread.sleep(1500)
        touch("Alice gain commander")
        touch("Alice gain commander")
        bounds("+2")
        Thread.sleep(1050)
        absent("+1")
        bounds("+2")
        Thread.sleep(1600)
        absent("+2")
        touch("Done")
        absent("−2")
        assertEquals(38,bob().life)
        assertEquals(1,bob().poison)
        assertEquals(2,bob().damage[0])
    }
}
