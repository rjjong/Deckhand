package com.mtgdeckhand.app

import android.graphics.*
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import java.io.OutputStream

// A4, nine 63 × 88 mm playtest inserts, using only the installed Oracle data.
internal fun proxySheet(output:OutputStream,cards:List<Copy>,rows:Map<String,OracleRow>){
    val proxies=cards.filter{it.proxy}
    val total=proxies.sumOf{it.qty.toLong()}
    require(total in 1..300)
    val entries=proxies.flatMap{c->List(c.qty){c}}
    val doc=PdfDocument()
    try{
        entries.chunked(9).forEachIndexed{page,group->
            val sheet=doc.startPage(PdfDocument.PageInfo.Builder(595,842,page+1).create())
            try{
                val canvas=sheet.canvas
                val paint=TextPaint(Paint.ANTI_ALIAS_FLAG)
                val width=63f*72/25.4f
                val height=88f*72/25.4f
                group.forEachIndexed{i,c->
                    canvas.save()
                    canvas.translate((595-3*width)/2+i%3*width,(842-3*height)/2+i/3*height)
                    paint.style=Paint.Style.STROKE
                    paint.strokeWidth=.5f
                    canvas.drawRect(0f,0f,width,height,paint)
                    paint.style=Paint.Style.FILL
                    paint.textSize=7f
                    canvas.drawText("DECKHAND   /   PLAYTEST PROXY",8f,height-9,paint)
                    canvas.translate(8f,8f)
                    val row=rows[c.name.lowercase()]
                    val body=listOfNotNull(c.name,row?.mana,row?.type,row?.rules?:"Oracle text unavailable").joinToString("\n\n")
                    fun layout(size:Float):StaticLayout{
                        paint.textSize=size
                        return StaticLayout.Builder.obtain(body,0,body.length,paint,(width-16).toInt())
                            .setAlignment(Layout.Alignment.ALIGN_NORMAL).build()
                    }
                    var size=11f
                    var text=layout(size)
                    while(text.height>height-34 && size>4f){size-=.5f;text=layout(size)}
                    if(text.height>height-34)canvas.scale(1f,(height-34)/text.height)
                    text.draw(canvas)
                    canvas.restore()
                }
            }finally{doc.finishPage(sheet)}
        }
        doc.writeTo(output)
    }finally{doc.close()}
}
