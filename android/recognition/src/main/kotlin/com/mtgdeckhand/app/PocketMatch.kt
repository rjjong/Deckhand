// SPDX-License-Identifier: AGPL-3.0-or-later
package com.mtgdeckhand.app

import java.nio.ShortBuffer

data class Candidate(val row:Int,val score:Float)

/** Score up to three visible pockets per pass, sharing catalog reads and half conversions. */
fun matchPockets(matrix:ShortBuffer, offsets:IntArray, half:FloatArray, batch:ShortArray,
                 queries:List<FloatArray>,limit:Int=5):List<List<Candidate>> {
    require(queries.size in 1..3 && queries.all { it.size==128 } && limit>0)
    val ids=Array(queries.size){ IntArray(limit){-1} }
    val scores=Array(queries.size){ FloatArray(limit){Float.NEGATIVE_INFINITY} }
    val first=queries[0]
    val second=queries.getOrNull(1)
    val third=queries.getOrNull(2)
    val sums=FloatArray(3)
    matrix.position(0)
    for(start in offsets.indices step (batch.size/128)){
        val rows=minOf(offsets.size-start,batch.size/128)
        matrix.get(batch,0,rows*128)
        for(i in 0 until rows){
            if(offsets[start+i]==0)continue
            val base=i*128
            var a=0f
            var b=0f
            var c=0f
            for(k in 0 until 128){
                val v=half[batch[base+k].toInt() and 65535]
                a+=v*first[k]
                if(second!=null)b+=v*second[k]
                if(third!=null)c+=v*third[k]
            }
            sums[0]=a; sums[1]=b; sums[2]=c
            for(q in queries.indices){
                val best=scores[q]
                val s=sums[q]
                if(s<=best[limit-1])continue
                val indices=ids[q]
                var j=limit-1
                while(j>0 && s>best[j-1]){
                    best[j]=best[j-1]
                    indices[j]=indices[j-1]
                    j--
                }
                best[j]=s
                indices[j]=start+i
            }
        }
    }
    return ids.mapIndexed { q,list ->
        list.indices.filter{list[it]>=0}.map{Candidate(list[it],scores[q][it])}
    }
}

/** Compare a conventional set mark against templates, allowing a few pixels of drift. */
object SetSymbol {
    // All coordinates refer to a perspective-corrected, 305 x 425 card.
    const val WIDTH=305
    const val HEIGHT=425

    // A symbol distinguishes sets, not two treatments in the same set. Wait
    // for every competitor so the first cached thumbnail cannot win by default.
    fun winner(ids:List<String>,sets:List<String?>,matches:Map<String,Float>,scores:List<Double>):String? {
        if(ids.size<2 || ids.any{it !in matches} || sets.any{it.isNullOrBlank()})return null
        val ranked=ids.indices.sortedByDescending{matches.getValue(ids[it])}
        val best=ranked.first()
        val strength=matches.getValue(ids[best])
        if(strength<.74f || strength-matches.getValue(ids[ranked[1]])<.12f)return null
        if(sets.count{it==sets[best]}>1 || scores.first()-scores[best]>.1)return null
        return ids[best]
    }

    fun patch(pixels:IntArray, margin:Int):FloatArray {
        require(pixels.size==WIDTH*HEIGHT)
        val w=22+2*margin
        return FloatArray(w*(20+2*margin)){i->
            val rgb=pixels[(241-margin+i/w)*WIDTH+263-margin+i%w]
            ((rgb shr 16 and 255)*.299f+(rgb shr 8 and 255)*.587f+(rgb and 255)*.114f)
        }
    }

    fun correlation(area:FloatArray,reference:FloatArray):Float {
        require(area.size==34*32 && reference.size==22*20)
        val mean=reference.average().toFloat()
        val patch=FloatArray(reference.size){reference[it]-mean}
        val energy=patch.sumOf{(it*it).toDouble()}
        if(energy<patch.size*64)return 0f
        var best=0f
        for(y in 0..12)for(x in 0..12){
            var total=0.0
            var square=0.0
            var dot=0.0
            for(j in 0 until 20)for(i in 0 until 22){
                val value=area[(y+j)*34+x+i]
                total+=value
                square+=value*value
                dot+=value*patch[j*22+i]
            }
            val variance=square-total*total/patch.size
            if(variance>patch.size*64)best=maxOf(best,(dot/kotlin.math.sqrt(variance*energy)).toFloat())
        }
        return best
    }
}
