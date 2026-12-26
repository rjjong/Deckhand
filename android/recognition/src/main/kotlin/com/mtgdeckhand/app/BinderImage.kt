// SPDX-License-Identifier: AGPL-3.0-or-later
package com.mtgdeckhand.app

import java.nio.ByteBuffer

/** Read only the visible pixels needed for a pocket. No full-frame rotation or Bitmap. */
class BinderImage(private val crop:Crop, private val rotation:Int,
                  private val y:Plane, private val u:Plane, private val v:Plane) {
    class Plane(private val buffer:ByteBuffer,private val stride:Int,private val step:Int){
        private val offset=buffer.position()
        operator fun get(x:Int,y:Int)=buffer.get(offset+y*stride+x*step).toInt() and 255
    }
    val width=if(rotation%180==0)crop.width else crop.height
    val height=if(rotation%180==0)crop.height else crop.width

    private fun sx(i:Int,j:Int)=crop.x+when(rotation) {
        90->j
        180->crop.width-i-1
        270->crop.width-j-1
        else->i
    }
    private fun sy(i:Int,j:Int)=crop.y+when(rotation) {
        90->crop.height-i-1
        180->crop.height-j-1
        270->i
        else->j
    }

    /** Downsample only the visible luma plane, preserving the preview orientation. */
    fun preview(out:IntArray,w:Int,h:Int){
        val dx=if(width>=w*2)1 else 0
        val dy=if(height>=h*2)1 else 0
        var index=0
        for(j in 0 until h){
            val row=((2*j+1)*height/h-dy)/2
            for(i in 0 until w){
                val col=((2*i+1)*width/w-dx)/2
                val u=sx(col,row)
                val v=sy(col,row)
                val x=sx(col+dx,row+dy)
                val z=sy(col+dx,row+dy)
                out[index++]=(y[u,v]+y[x,v]+y[u,z]+y[x,z])/4
            }
        }
    }

    // On colored sleeves the paper frame and the pocket border can have almost
    // equal luminance. The camera already supplies color at half resolution.
    fun neutralMask(mask:IntArray,w:Int,h:Int,bit:Int):Boolean {
        var colored=0
        for(j in 1 until h-1){
            val row=(2*j+1)*height/(2*h)
            for(i in 1 until w-1){
                val col=(2*i+1)*width/(2*w)
                val a=sx(col,row)/2
                val b=sy(col,row)/2
                val du=u[a,b]-128
                val dv=v[a,b]-128
                if(du*du+dv*dv<28*28){
                    val pos=j*w+i
                    mask[pos]=mask[pos] or bit
                }else colored++
            }
        }
        return colored>w*h/40
    }

    fun sample(card:CardRegion):PocketSample {
        val values=IntArray(12*16)
        // Average a small patch so moving text and fine detail don't continuously
        // reset the pockets during normal hand movement.
        val step=(card.width/40).toInt().coerceAtLeast(1)
        val (a,b,c,d)=card.corners
        for(j in 0 until 16)for(i in 0 until 12){
            val u=(i+2)/15f
            val v=(j+2)/19f
            val x=((1-v)*(a.x+u*(b.x-a.x))+v*(d.x+u*(c.x-d.x))).toInt().coerceIn(step,width-step-1)
            val h=((1-v)*(a.y+u*(b.y-a.y))+v*(d.y+u*(c.y-d.y))).toInt().coerceIn(step,height-step-1)
            val wx=sx(x,h)
            val wy=sy(x,h)
            var total=0
            for(row in -1..1)for(col in -1..1)total+=y[wx+col*step,wy+row*step]
            values[j*12+i]=total/9
        }
        return PocketSample(values)
    }

    fun read(rect:Crop,pixels:IntArray){
        var pos=0
        for(j in rect.y until rect.y+rect.height)for(i in rect.x until rect.x+rect.width){
            val x=sx(i,j)
            val h=sy(i,j)
            val l=298*(y[x,h]-16)+128
            val cb=u[x/2,h/2]-128
            val cr=v[x/2,h/2]-128
            val r=((l+409*cr) shr 8).coerceIn(0,255)
            val g=((l-100*cb-208*cr) shr 8).coerceIn(0,255)
            val b=((l+516*cb) shr 8).coerceIn(0,255)
            pixels[pos++]= (r shl 16) or (g shl 8) or b
        }
    }
}
