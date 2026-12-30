package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class BinderPageTest {
    private val page=BinderPage()
    private val seen=mutableSetOf<String>()
    private val history=mutableListOf<Scan>()
    private val ring=Scan(printing="ring",name="Sol Ring",score=.84,inferenceMs=1,lookupMs=1)
    private val other=ring.copy(printing="ring2")
    private val bolt=ring.copy(printing="bolt",name="Lightning Bolt")

    @Test fun cooldownGroupsDifferentPrintingsWithoutExtendingOrBlockingOtherCards(){
        var now=100L
        val cooldown=ScanNameCooldown(500){now}
        assertEquals(0L,cooldown.acceptOrWait(ring.name))
        now+=100
        assertEquals(0L,cooldown.acceptOrWait(bolt.name))
        assertEquals(400L,cooldown.acceptOrWait(other.name))
        now+=399
        assertEquals(1L,cooldown.acceptOrWait("  SOL RING "))
        now++
        assertEquals(0L,cooldown.acceptOrWait(other.name))
        assertEquals(100L,cooldown.acceptOrWait(bolt.name))
    }

    @Test fun separatePocketsWaitForCooldownWithoutLosingCopies(){
        var now=0L
        val cooldown=ScanNameCooldown(500){now}
        fun add()=page.add(listOf(ring,other,bolt),true,seen,{batch,done->
            done(batch.map{history.add(it);history.size.toLong()})
        },{_,_->},cooldown)
        assertEquals(500L,add())
        assertEquals(listOf(ring,bolt),history)
        now=499
        assertEquals(1L,add())
        now=500
        assertEquals(0L,add())
        assertEquals(listOf(ring,bolt,other),history)
        assertEquals(0L,add())
        assertEquals(3,page.count)
    }

    @Test fun timingUsesLocalMeasurementsAndKeepsTheUserInterval(){
        val fast=BinderTiming()
        val busy=BinderTiming()
        fast.detection(9)
        fast.crop(2)
        fast.inference(45,10)
        busy.detection(83)
        busy.crop(12)
        busy.inference(350,55)
        assertTrue(fast.reuseMs<busy.reuseMs)
        assertEquals(100L,fast.interval(100,true))
        assertEquals(160L,busy.interval(100,true))
        assertEquals(100L,busy.interval(100,false))
        assertEquals(300L,busy.interval(300,true))
    }

    private fun show(vararg cards:Scan,unique:Boolean=false){
        page.add(cards.toList(),unique,seen,{batch,done->
            done(batch.map{history.add(it);history.size.toLong()})
        },{index,id->assertEquals(cards[index],history[id.toInt()-1])})
    }

    @Test fun changingAnglesAndPrintingPredictionsDoesNotAddExtraCopies(){
        show(ring)
        show()
        show(bolt,other)
        show(other,ring,bolt)
        assertEquals(listOf(ring,bolt,other),history)
        assertEquals(listOf(3L,1L,2L),page.existing(listOf(other,ring,bolt)).map{it?.id})
        show(ring,ring)
        assertEquals(3,page.count)
        page.next()
        show(ring,ring)
        assertEquals(2,page.count)
        assertEquals(5,history.size)
    }

    @Test fun sessionPreferenceAppliesToDuplicatesAndPageTurns(){
        show(ring,ring,other,unique=true)
        page.next()
        show(ring,bolt,unique=true)
        assertEquals(listOf(ring,other,bolt),history)
    }

    @Test fun failedOrPendingWriteCannotClaimACard(){
        lateinit var finish:(List<Long>?)->Unit
        page.add(listOf(bolt),true,seen,{_,done->finish=done},{_,_->fail()})
        assertTrue(page.writing)
        show(bolt)
        finish(null)
        assertTrue(page.failed)
        assertTrue(seen.isEmpty())
        show(bolt)
        assertEquals(0,page.count)
        page.retry()
        show(bolt)
        assertEquals(listOf(bolt),history)
    }

    @Test fun betterPrintingReplacesOnlyASingleUnreviewedCopy(){
        val weak=other.copy(score=.64)
        fun improve(candidate:Scan,reliable:Boolean=true){
            page.improve(listOf(candidate),false,seen,{reliable},{old,updated,done->
                assertEquals(old.id,updated.id)
                history[(old.id-1).toInt()]=updated.copy(id=0)
                done(true)
            },{_,_->})
        }
        show(weak)
        improve(ring,false)
        improve(ring.copy(score=.68))
        assertEquals(listOf(weak),history)
        improve(ring)
        assertEquals(listOf(ring),history)
        assertEquals(1L,page.existing(listOf(ring)).single()?.id)
        page.review(1)
        improve(other.copy(score=.99))
        assertEquals(listOf(ring),history)
        page.next()
        show(weak,weak)
        improve(ring)
        assertEquals(listOf(ring,weak,weak),history)
    }
}
