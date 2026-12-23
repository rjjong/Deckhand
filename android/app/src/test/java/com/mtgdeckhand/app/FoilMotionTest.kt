package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class FoilMotionTest {
    @Test fun tiltAxesAndRotation(){
        fun sample(x:Float,y:Float,z:Float,rotation:Int=0)=FoilMotion().apply{sample(x,y,z,rotation,1L)}
        val portrait=sample(2f,7f,7f)
        val landscape=sample(7f,-2f,7f,1)
        assertEquals(portrait.x,landscape.x,.001f)
        assertEquals(portrait.y,landscape.y,.001f)
        assertTrue(portrait.x>0 && sample(-2f,7f,7f).x<0)
        assertTrue(sample(0f,9f,1f).y>sample(0f,9f,3f).y)
        assertTrue(sample(0f,0f,10f).y<0)
    }
    @Test fun smoothingUsesElapsedTime(){
        fun move(samples:Int)=FoilMotion().apply{
            sample(0f,7f,7f,0,1L)
            for(i in 1..samples)sample(5f,7f,7f,0,1L+i*100_000_000L/samples)
        }
        val fast=move(10)
        assertEquals(move(2).x,fast.x,.001f)
        assertTrue(fast.x in .2f.. .7f)
        val before=fast.x
        fast.sample(Float.NaN,0f,0f,0,200_000_000L)
        assertEquals(before,fast.x,0f)
    }
}
