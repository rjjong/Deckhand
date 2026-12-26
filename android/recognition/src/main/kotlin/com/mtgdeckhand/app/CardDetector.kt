// SPDX-License-Identifier: AGPL-3.0-or-later
package com.mtgdeckhand.app

import kotlin.math.*

/** A card in upright preview pixels. Corners wind clockwise starting on a short edge. */
data class CardRegion(val corners:List<Point>,val inferred:Boolean=false) {
    val cx=corners.sumOf{it.x.toDouble()}.toFloat()/4
    val cy=corners.sumOf{it.y.toDouble()}.toFloat()/4
    val width=(corners[0].distance(corners[1])+corners[2].distance(corners[3]))*.5f
    val height=(corners[0].distance(corners[3])+corners[1].distance(corners[2]))*.5f
    val angle=atan2(corners[1].y-corners[0].y,corners[1].x-corners[0].x)

    fun crop(w:Int,h:Int,padding:Float=.14f):Crop {
        // Leave the actual outer border visible to the single-card corner model,
        // even when we found the inner frame on a black album page.
        val pad=width*padding
        val x=(corners.minOf{it.x}-pad).toInt().coerceAtLeast(0)
        val y=(corners.minOf{it.y}-pad).toInt().coerceAtLeast(0)
        val right=(corners.maxOf{it.x}+pad).roundToInt().coerceAtMost(w)
        val bottom=(corners.maxOf{it.y}+pad).roundToInt().coerceAtMost(h)
        return Crop(x,y,right-x,bottom-y)
    }

    fun relativeTo(crop:Crop)=corners.map{Point(it.x-crop.x,it.y-crop.y)}

    fun distance(other:CardRegion)=hypot(cx-other.cx,cy-other.cy)/min(width,other.width)

    companion object {
        // Keep reading order independent of the order in which the detector found borders.
        fun readingOrder(cards:List<CardRegion>):List<CardRegion>{
            if(cards.size<2)return cards
            val angle=cards.map{it.angle}.sorted()[cards.size/2]
            val c=cos(angle)
            val s=sin(angle)
            fun row(card:CardRegion)=card.cy*c-card.cx*s
            val sorted=cards.sortedBy{row(it)}
            return buildList {
                var i=0
                while(i<sorted.size){
                    val first=sorted[i]
                    var end=i+1
                    while(end<sorted.size && row(sorted[end])-row(first)<first.height*.48f)end++
                    addAll(sorted.subList(i,end).sortedBy{it.cx*c+it.cy*s})
                    i=end
                }
            }
        }
    }
}

/**
 * Locate individual frames, without assuming that a page fills the viewfinder,
 * that all pockets are occupied, or even that the page has a particular shape.
 * Sample brightness and color at preview size. Only selected cards need full-resolution RGB.
 */
class CardDetector {
    private var luma=IntArray(0)
    private var mask=IntArray(0)
    private var queue=IntArray(0)
    private var left=IntArray(0)
    private var right=IntArray(0)
    private var w=0
    private var h=0
    private data class Proposal(val card:CardRegion,val score:Float)
    private val found=ArrayList<Proposal>()
    private val hull=ArrayList<Point>()

    fun locate(frame:BinderImage):List<CardRegion> {
        val scale=min(1f, 824f/max(frame.width,frame.height))
        w=(frame.width*scale).roundToInt()
        h=(frame.height*scale).roundToInt()
        if(min(w,h)<50)return emptyList()
        if(luma.size<w*h){
            luma=IntArray(w*h)
            mask=IntArray(w*h)
            queue=IntArray(w*h)
        }
        if(left.size<h){
            left=IntArray(h)
            right=IntArray(h)
        }
        frame.preview(luma,w,h)
        found.clear()
        // Connected edge clusters work on both black and white pages. Separate
        // brightness masks also recover cards when a sleeve bridges several edges.
        for(y in 1 until h-1)for(i in y*w+1 until (y+1)*w-1){
            val light=luma[i]
            val edge=max(abs(luma[i-1]-luma[i+1]),abs(luma[i-w]-luma[i+w]))
            mask[i]=(if(edge>=18)1 else 0) or (if(edge>=44)2 else 0) or
                (if(light>=64)4 else 0) or (if(light<65)8 else 0)
        }
        for(i in 0 until w){mask[i]=0;mask[w*(h-1)+i]=0}
        for(y in 0 until h){mask[y*w]=0;mask[y*w+w-1]=0}
        val minWidth=max(27,min(w,h)/11)
        val color=frame.neutralMask(mask,w,h,16)
        for(bit in intArrayOf(1,2,4,8,16)){
            if(bit==16 && !color)continue
            for(i in w until w*(h-1))if(mask[i] and bit!=0)component(i,bit,minWidth)
        }
        // Suppress nested art boxes and repeated detections of the same sleeve.
        val accepted=ArrayList<CardRegion>()
        // A connected sleeve seam can outline the entire page with the same
        // aspect ratio as one card. Prefer the disjoint card frames inside it.
        val proposals=found.sortedByDescending{it.score}
        for((card,_) in proposals){
            if(containsCards(card,proposals))continue
            if(accepted.any{other->
                hypot(card.cx-other.cx,card.cy-other.cy)<max(card.width,other.width)*.78f
            })continue
            accepted+=card
            if(accepted.size==PocketTracker.LIMIT)break
        }
        val sx=frame.width.toFloat()/w
        val sy=frame.height.toFloat()/h
        recoverGaps(accepted)
        return CardRegion.readingOrder(accepted.map { card->
            CardRegion(card.corners.map{Point(it.x*sx,it.y*sy)},card.inferred)
        })
    }

    private fun containsCards(card:CardRegion,proposals:List<Proposal>):Boolean {
        var first:CardRegion?=null
        for((part,_) in proposals){
            val rotated=abs(sin(part.angle-card.angle))>.85f
            val limit=if(rotated).82f else .62f
            if(part.width !in card.width*.15f..card.width*limit ||
                hypot(part.cx-card.cx,part.cy-card.cy)>card.width*.82f)continue
            if(first==null)first=part
            else if(part.distance(first)>1.05f)return true
        }
        return false
    }

    /** Three neighboring cards describe the local spacing and tilt. Predict only
     * the opposite corner of such a group. Empty predictions still need texture
     * and a catalog match before they can become scans. */
    private fun recoverGaps(cards:MutableList<CardRegion>) {
        if(cards.size<3)return
        // A seam can obscure two adjacent cards. An inferred center may be the
        // origin for another prediction, but both directions need real neighbors.
        val anchors=cards.toList()
        var index=0
        while(index<cards.size){
            val a=cards[index++]
            val c=cos(a.angle)
            val s=sin(a.angle)
            val across=ArrayList<CardRegion>(2)
            val along=ArrayList<CardRegion>(2)
            for(b in anchors){
                if(b==a || b.width/a.width !in .74f..1.34f ||
                    b.height/a.height !in .74f..1.34f || abs(sin(a.angle-b.angle))>.32f)continue
                val dx=b.cx-a.cx
                val dy=b.cy-a.cy
                val x=abs(dx*c+dy*s)/a.width
                val y=abs(dy*c-dx*s)/a.height
                if(x in .87f..1.48f && y<.22f)across.add(b)
                if(y in .87f..1.45f && x<.3f)along.add(b)
            }
            for(b in across)for(d in along){
                val x=b.cx+d.cx-a.cx
                val y=b.cy+d.cy-a.cy
                if(x<a.width*.4f || y<a.height*.4f || x>w-a.width*.4f || y>h-a.height*.4f)continue
                if(cards.any{hypot(x-it.cx,y-it.cy)<a.width*.6f})continue
                val corners=d.corners.map{Point(it.x+x-d.cx,it.y+y-d.cy)}
                if(corners.any{it.x<0 || it.y<0 || it.x>w || it.y>h})continue
                if(cards.size>=PocketTracker.LIMIT)return
                cards+=CardRegion(corners,true)
            }
        }
    }

    private fun component(first:Int,bit:Int,minWidth:Int) {
        var head=0
        var size=1
        val clear=bit.inv()
        queue[0]=first
        mask[first]=mask[first] and clear
        val top=first/w
        var bottom=top
        left[top]=w
        right[top]=0
        var minX=w
        var maxX=0
        while(head<size){
            val i=queue[head++]
            val y=i/w
            val x=i-y*w
            if(y>bottom){
                bottom=y
                left[y]=w
                right[y]=0
            }
            if(x<left[y])left[y]=x
            if(x>right[y])right[y]=x
            if(x<minX)minX=x
            if(x>maxX)maxX=x
            for(pos in i-w..i+w step w){
                for(j in pos-1..pos+1){
                    if(mask[j] and bit==0)continue
                    mask[j]=mask[j] and clear
                    queue[size++]=j
                }
            }
        }
        if(maxX-minX<minWidth || bottom-top<minWidth || size<minWidth*3)return
        // A table edge and the shadow below a page can form a large apparent
        // card from one side of the preview to the other.
        if((minX==1 && maxX==w-2) || (top==1 && bottom==h-2))return
        if((maxX-minX)*(bottom-top)>w*h*.8f)return
        if((maxX-minX)*3<bottom-top || (bottom-top)*3<maxX-minX)return
        // Monotone convex hull of each row's two extremes.
        hull.clear()
        for(y in top..bottom)append(Point(right[y]+.5f,y+.5f),1)
        val join=hull.size
        for(y in bottom downTo top)append(Point(left[y]+.5f,y+.5f),join)
        if(hull.size<4)return
        // Trim little corner bevels and pixel noise. Keep the four strongest turns.
        var lost=0f
        while(hull.size>4){
            var smallest=Float.MAX_VALUE
            var remove=0
            val n=hull.size
            for(i in 0 until n){
                val area=abs(cross(hull[(i+n-1)%n],hull[i],hull[(i+1)%n]))
                if(area<smallest){smallest=area;remove=i}
            }
            lost+=smallest
            hull.removeAt(remove)
        }
        val sides=FloatArray(4){i->hull[i].distance(hull[(i+1)%4])}
        val start=if(sides[0]+sides[2]<sides[1]+sides[3])0 else 1
        val firstCorner=if(hull[start].x<hull[start+1].x)start else start+2
        val card=CardRegion(List(4){hull[(it+firstCorner)%4]})
        val area=card.width*card.height
        if(card.width<minWidth || card.width/card.height !in .54f.. .88f ||
            lost>area*.34f || size<card.width*4 || area>w*h*.70f)return
        var quality=1f
        for(i in 0..3){
            val turn=cross(hull[i],hull[(i+1)%4],hull[(i+2)%4])/(sides[i]*sides[(i+1)%4])
            if(!turn.isFinite() || turn<.86f || sides[i]<.63f*sides[(i+2)%4])return
            quality=min(quality,turn)
        }
        val shape=1-abs(card.width/card.height-.715f)
        found+=Proposal(card,area*quality*shape*(1-lost/(2*area)))
    }

    private fun append(point:Point,base:Int){
        while(hull.size>base && cross(hull[hull.size-2],hull.last(),point)<=0f)hull.removeAt(hull.lastIndex)
        hull.add(point)
    }

    private fun cross(a:Point,b:Point,c:Point)=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
}
