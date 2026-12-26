// SPDX-License-Identifier: AGPL-3.0-or-later
package com.mtgdeckhand.app

import kotlin.math.*

/** Per-card refinement. A page bowed near the spine need not have one vanishing
 * point, or even one consistent direction of bend, across all of its pockets. */
class CardSurface private constructor(val corners:List<Point>,val bends:List<Point>) {
    companion object {
        // Fit each outer edge independently. Look for an outside-to-dark transition
        // over most of the edge, so foil streaks and rounded corners get little say.
        private fun edge(rgb:IntArray,w:Int,h:Int,a:Point,b:Point,width:Float):FloatArray {
            val length=a.distance(b)
            val nx=(a.y-b.y)/length
            val ny=(b.x-a.x)/length
            val step=max(1f,width/180)
            val support=Array(13){FloatArray(33)}
            for(i in 0..12){
                val t=(i+2)/16f
                val x=a.x+(b.x-a.x)*t
                val y=a.y+(b.y-a.y)*t
                fun color(k:Int):Int{
                    val px=(x+nx*step*k).roundToInt().coerceIn(0,w-1)
                    val py=(y+ny*step*k).roundToInt().coerceIn(0,h-1)
                    return rgb[py*w+px]
                }
                for(k in -16..16){
                    val out=color(k-2)
                    val inside=color(k+2)
                    val r=(out shr 16 and 255)-(inside shr 16 and 255)
                    val g=(out shr 8 and 255)-(inside shr 8 and 255)
                    val blue=(out and 255)-(inside and 255)
                    // Coloured pockets sometimes have the same luminance as black ink.
                    val contrast=max((r+2*g+blue)/4,maxOf(r,g,blue)-minOf(r,g,blue))
                    support[i][k+16]=(contrast-18).coerceIn(0,90).toFloat()
                }
            }
            var best=13*22f
            val fit=FloatArray(3)
            // Piecewise boundary of a Coons patch: endpoint shifts and a small
            // parabolic displacement midway along each side. Prefer a straight
            // side if there is no consistent evidence for curvature.
            for(bow in intArrayOf(0,3,-3,6,-6,9,-9))for(start in -12..12 step 2)for(end in -12..12 step 2){
                if(abs(end-start)>16)continue
                var score=-9f*abs(bow)-6f*(abs(start)+abs(end))
                var votes=0
                for(i in 0..12){
                    val t=(i+2)/16f
                    val k=(start+(end-start)*t+4*bow*t*(1-t)).roundToInt()
                    if(k !in -16..16)continue
                    val weight=support[i][16+k]
                    score+=weight
                    if(weight>15)votes++
                }
                if(score>best && votes>=8){
                    fit[0]=start*step
                    fit[1]=end*step
                    fit[2]=bow*step
                    best=score
                }
            }
            return fit
        }

        fun fit(rgb:IntArray,w:Int,h:Int,points:List<Point>):CardSurface {
            val width=(points[0].distance(points[1])+points[2].distance(points[3]))*.5f
            val edges=List(4){i->edge(rgb,w,h,points[i],points[(i+1)%4],width)}
            fun normal(i:Int,offset:Float):Point {
                val a=points[i]
                val b=points[(i+1)%4]
                val scale=offset/a.distance(b)
                return Point((a.y-b.y)*scale,(b.x-a.x)*scale)
            }
            val corners=List(4){i->
                val j=(i+3)%4
                val before=normal(j,edges[j][1])
                val after=normal(i,edges[i][0])
                Point(points[i].x+before.x+after.x,points[i].y+before.y+after.y)
            }
            return CardSurface(corners,List(4){i->normal(i,edges[i][2])})
        }
    }
}

/** Estimate the white veil from the darkest channel in neighboring tiles.
 * Apply only on a retry. Clipped reflections cannot be restored from one view. */
fun reduceGlare(pixels:IntArray,w:Int,h:Int):Boolean {
    val step=max(8,min(w,h)/9)
    val cols=(w+step-1)/step
    val rows=(h+step-1)/step
    val floor=IntArray(cols*rows){255}
    for(y in 0 until h step 2)for(x in 0 until w step 2){
        val rgb=pixels[y*w+x]
        val i=y/step*cols+x/step
        floor[i]=min(floor[i],minOf(rgb shr 16 and 255,rgb shr 8 and 255,rgb and 255))
    }
    val veil=IntArray(cols*rows){i->
        val x=i%cols
        val y=i/cols
        var low=255
        for(j in max(0,y-1)..min(y+1,rows-1))for(k in max(0,x-1)..min(x+1,cols-1))
            low=min(low,floor[j*cols+k])
        ((low-12)*.88f).toInt().coerceIn(0,162)
    }
    if(veil.none{it>35})return false
    for(y in 0 until h){
        val v=(y.toFloat()/step-.5f).coerceIn(0f,rows-1f)
        val a=v.toInt()*cols
        val b=min(a+cols,veil.size-cols)
        val dy=v-v.toInt()
        for(x in 0 until w){
            val u=(x.toFloat()/step-.5f).coerceIn(0f,cols-1f)
            val l=u.toInt()
            val r=min(l+1,cols-1)
            val dx=u-l
            val left=veil[a+l]+(veil[b+l]-veil[a+l])*dy
            val right=veil[a+r]+(veil[b+r]-veil[a+r])*dy
            val haze=(left+(right-left)*dx).toInt()
            if(haze<=0)continue
            val i=y*w+x
            val rgb=pixels[i]
            val scale=255*256/(255-haze)
            val red=max(0,(rgb shr 16 and 255)-haze)*scale shr 8
            val green=max(0,(rgb shr 8 and 255)-haze)*scale shr 8
            val blue=max(0,(rgb and 255)-haze)*scale shr 8
            pixels[i]=(red shl 16) or (green shl 8) or blue
        }
    }
    return true
}
