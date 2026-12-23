package com.mtgdeckhand.app

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.res.imageResource
import androidx.compose.ui.text.*
import androidx.compose.ui.unit.*

private val symbolPattern=Regex("""\{([A-Z0-9/½∞]+)\}""")

@Composable
internal fun ManaSymbol(key:String,modifier:Modifier=Modifier.size(20.dp)){
    val image=ImageBitmap.imageResource(R.drawable.oracle_symbols)
    val index=symbolNames.indexOf(key)
    if(index<0){Text(key);return}
    Canvas(modifier){
        drawImage(image,srcOffset=IntOffset(index%12*64,index/12*64),srcSize=IntSize(64,64),
            dstSize=IntSize(size.width.toInt(),size.height.toInt()))
    }
}

@Composable
internal fun OracleText(rules:String,compact:Boolean=false){
    val (text,symbols)=remember(rules){
        val icons=mutableMapOf<String,InlineTextContent>()
        val body=buildAnnotatedString{
            var pos=0
            for(match in symbolPattern.findAll(rules)){
                val key=match.groupValues[1]
                if(key !in symbolNames)continue
                append(rules.substring(pos,match.range.first))
                appendInlineContent(key,match.value)
                icons.getOrPut(key){
                    InlineTextContent(Placeholder(1.em,1.em,PlaceholderVerticalAlign.TextCenter)){
                        ManaSymbol(key)
                    }
                }
                pos=match.range.last+1
            }
            append(rules.substring(pos))
        }
        body to icons
    }
    Text(text,inlineContent=symbols,fontSize=if(compact)14.sp else TextUnit.Unspecified,
        lineHeight=if(compact)20.sp else TextUnit.Unspecified)
}
