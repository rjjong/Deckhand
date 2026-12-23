package com.mtgdeckhand.app

import kotlin.math.*

// Android reports gravity in the device's natural orientation, even in landscape.
internal class FoilMotion {
    var x=0f
        private set
    var y=0f
        private set
    private var last=0L

    fun sample(gx:Float,gy:Float,gz:Float,rotation:Int,time:Long) {
        val magnitude=sqrt(gx*gx+gy*gy+gz*gz)
        if(!magnitude.isFinite() || magnitude<1f)return
        val across=when(rotation){1->-gy;2->-gx;3->gy;else->gx}/magnitude
        val up=when(rotation){1->gx;2->-gy;3->-gx;else->gy}/magnitude
        // A mid-angle phone centers the reflection. Keep pitch responsive even near vertical.
        val pitch=atan2(up,gz/magnitude)
        val targetX=tanh(across*2.15f)
        // A second reflection band keeps the highlight moving around upright.
        val targetY=.46f*tanh((pitch-.66f)*1.6f)+.54f*tanh((pitch-1.42f)*3.1f)
        val dt=time-last
        val amount=if(last==0L || dt<=0 || dt>500_000_000L)1f else 1f-exp(-dt/75_000_000f)
        last=time
        x+=(targetX-x)*amount
        y+=(targetY-y)*amount
    }
}
