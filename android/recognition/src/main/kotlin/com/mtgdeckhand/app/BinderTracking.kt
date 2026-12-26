// SPDX-License-Identifier: AGPL-3.0-or-later
package com.mtgdeckhand.app

import kotlin.math.abs

data class Crop(val x:Int,val y:Int,val width:Int,val height:Int)

/** A sparse luminance sample is much cheaper than running two networks on every frame. */
class PocketSample(val values:IntArray) {
    private val mean = values.sum()/values.size
    private val contrast = values.sumOf { abs(it-mean) }/values.size
    // A shiny empty pocket can have plenty of contrast but very little print
    // detail. Bound each contribution so one sleeve seam cannot pass the test.
    private val detail=run {
        var energy=0
        for(y in 1..14)for(x in 1..10){
            val i=y*12+x
            energy+=minOf(180,abs(4*values[i]-values[i-1]-values[i+1]-values[i-12]-values[i+12]))
        }
        energy/140
    }
    val usable = contrast>=9 && mean in 24..236 && detail>=12
    private val clipped = values.count{it>=231}
    val glare = clipped>=3 || (detail<35 && mean>136)
    val clarity = detail - clipped.coerceAtMost(30)

    fun stationary(other:PocketSample):Boolean {
        var error=0
        for(i in values.indices)error+=abs(values[i]-other.values[i])
        return other.usable && error<=values.size*6
    }

    fun resembles(other:PocketSample):Boolean {
        val exposure = (mean-other.mean).coerceIn(-28,28)
        var diff=0
        for(i in values.indices) diff+=abs(values[i]-other.values[i]-exposure)
        val tolerance=((contrast+other.contrast)*.55f).coerceIn(12f,25f)
        if(diff < values.size*tolerance)return true
        // If a border flickers between the printed frame and the outer sleeve,
        // fine details shift. Require strong agreement in the larger features.
        if(diff>=values.size*40)return false
        var energy=0f
        var otherEnergy=0f
        var dot=0f
        for(j in 0 until 16 step 2)for(i in 0 until 12 step 2){
            val k=j*12+i
            val a=block(k)
            val b=other.block(k)
            energy+=a*a
            otherEnergy+=b*b
            dot+=a*b
        }
        return dot>0 && dot*dot>.68f*energy*otherEnergy
    }

    private fun block(i:Int)=(values[i]+values[i+1]+values[i+12]+values[i+13])*.25f-mean
}

/** Only the camera thread owns these slots. Late inferences must still belong to this pocket. */
class PocketTracker {
    companion object { const val LIMIT=24 }
    data class Ticket(val index:Int,val generation:Int,val attempt:Int)
    private class Slot {
        var generation=0
        var sample:PocketSample?=null
        var stable=0
        var attempts=0
        var next=0L
        var done=false
        var revisit=false
        var clarity=0
        var card:CardRegion?=null
        var missing=0
    }
    private val slots=List(LIMIT){Slot()}

    fun needsTilt(id:Int)=slots[id].let{ it.attempts>=2 && it.sample?.glare==true }
    fun needsSpace(id:Int)=slots[id].attempts>=2

    /** Reuse geometry briefly only if every patch is still in place. Compare
     * with the last actual detection, so small movements cannot accumulate. */
    fun follow(cards:Map<Int,CardRegion>,sample:(CardRegion)->PocketSample):Boolean {
        if(cards.isEmpty())return false
        for((id,card) in cards){
            val slot=slots[id]
            if(slot.missing!=0 || slot.sample?.stationary(sample(card))!=true)return false
        }
        for(id in cards.keys)slots[id].stable++
        return true
    }

    /** Match by position before allocating new IDs. IDs must survive changes in
     * reading order when another card comes into view or a sleeve reflects light. */
    fun update(cards:List<CardRegion>,sample:(CardRegion)->PocketSample,clear:(Int)->Unit):Map<Int,CardRegion> {
        val visible=cards.mapNotNull { card->
            val patch=sample(card)
            if(patch.usable)card to patch else null
        }
        val assigned=IntArray(visible.size){-1}
        val used=BooleanArray(LIMIT)
        for((i,entry) in visible.withIndex()){
            val card=entry.first
            var best=.43f
            for((id,slot) in slots.withIndex()){
                val old=slot.card?:continue
                if(used[id] || card.width/old.width !in .73f..1.37f)continue
                val distance=card.distance(old)
                if(distance<best){
                    assigned[i]=id
                    best=distance
                }
            }
            if(assigned[i]>=0)used[assigned[i]]=true
        }
        for((id,slot) in slots.withIndex()){
            if(slot.card==null || used[id])continue
            slot.missing++
            if(slot.missing>2 || visible.isEmpty()){
                slot.card=null
                slot.sample=null
                slot.generation++
                slot.stable=0
                clear(id)
            }
        }
        val active=linkedMapOf<Int,CardRegion>()
        for((i,entry) in visible.withIndex()){
            val (card,patch)=entry
            val id=if(assigned[i]>=0)assigned[i] else slots.indexOfFirst{it.card==null}
            if(id<0)continue
            val slot=slots[id]
            slot.missing=0
            slot.card=card
            if(observe(id,patch))clear(id)
            active[id]=card
        }
        // A brief reflection can erase a contour. Keep its label for up to two
        // samples only while the same artwork is still visible in that position.
        for((id,slot) in slots.withIndex()){
            val previous=slot.card?:continue
            if(slot.missing==0 || slot.stable==0 || active.values.any{it.distance(previous)<.65f})continue
            val patch=sample(previous)
            if(patch.usable && slot.sample?.resembles(patch)==true)active[id]=previous
        }
        if(active.size==visible.size)return active
        val byCard=active.entries.associate{it.value to it.key}
        return CardRegion.readingOrder(active.values.toList()).associateBy{byCard.getValue(it)}
    }

    // Return true when the previous card and its displayed result have been displaced.
    fun observe(index:Int,sample:PocketSample):Boolean {
        val slot=slots[index]
        if(sample.usable && slot.sample?.resembles(sample)==true){
            // A tilt may move a reflection off an ambiguous frame. Keep the
            // original label until this sharper sample has been checked.
            if(slot.done && slot.revisit && sample.clarity>=slot.clarity+8){
                slot.done=false
                slot.attempts=0
                slot.next=0L
            }
            slot.stable++
            slot.sample=sample
            return false
        }
        if(!sample.usable && slot.sample==null)return false
        slot.generation++
        slot.sample=sample.takeIf { it.usable }
        slot.stable=0
        slot.next=0
        slot.attempts=0
        slot.done=false
        slot.revisit=false
        return true
    }
    fun nextBatch(now:Long,limit:Int=3):List<Ticket> =
        slots.indices.filter { i ->
            val s=slots[i]
            !s.done && s.missing==0 && s.stable>=1 && now>=s.next
        }.sortedBy { slots[it].attempts }.take(limit).map { i ->
            val slot=slots[i]
            Ticket(i,slot.generation,slot.attempts++)
        }

    fun accept(ticket:Ticket,now:Long,matched:Boolean,confirmed:Boolean,revisit:Boolean=false):Boolean {
        val slot=slots[ticket.index]
        if(slot.generation!=ticket.generation)return false
        slot.done=confirmed
        slot.revisit=revisit
        slot.clarity=slot.sample?.clarity?:0
        // Give a late candidate a quick second look, even after several misses.
        slot.next=now+if(matched || slot.attempts<4) 150L else 1250L
        return true
    }
}
