package com.mtgdeckhand.app

import android.content.res.AssetManager
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import coil.compose.SubcomposeAsyncImage
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.gson.Gson
import kotlinx.coroutines.*
import java.io.InputStream

internal data class DeckCombo(val id:String,val cards:List<String>,val result:String)
private data class ComboPool(val cards:Set<Int>)
private data class ComboData(val names:List<String>,val pools:Map<Int,ComboPool>,
                             val effects:List<String>,val groups:Map<Int,String>)

private fun comboName(value:String)=value.trim().lowercase().replace('’','\'')

// The compressed index is shipped with each release. Parse only the groups
// anchored by cards in this deck. See scripts/build-deck-combos.mjs.
internal class ComboCatalog(input:InputStream){
    private val data=input.bufferedReader().use{Gson().fromJson(it,ComboData::class.java)}
    private val names=buildMap {
        data.names.forEachIndexed{i,name->put(comboName(name),i)}
        data.names.forEachIndexed{i,name->if(" // " in name)putIfAbsent(comboName(name.substringBefore(" // ")),i)}
    }
    fun matches(cards:List<Copy>,commander:Boolean,pairsOnly:Boolean=false):List<DeckCombo>{
        val held=mutableMapOf<Int,Int>()
        val leaders=mutableSetOf<Int>()
        for(card in cards){
            if(!card.inDeck() || card.qty<=0)continue
            val index=names[comboName(card.name)]?:continue
            held[index]=(held[index]?:0)+card.qty
            if(card.section=="Commander")leaders.add(index)
        }
        val matches=mutableMapOf<Pair<String,List<Int>>,DeckCombo>()
        for(index in held.keys){
            val group=data.groups[index]?:continue
            for(line in group.lineSequence()){
                if(pairsOnly && line.count{it==' '}!=5)continue
                val fields=line.split(' ')
                if(fields[3]=="example" || commander && fields[3]=="banned")continue
                val slots=IntArray(fields.size-4){fields[it+4].toInt()}
                if(slots.any{it>=0 && it !in held})continue
                val mask=fields[2].toInt()
                val chosen=IntArray(slots.size)
                fun fill(i:Int):Boolean{
                    if(i==slots.size)return true
                    val slot=slots[i]
                    val options=if(slot<0)held.keys else listOf(slot)
                    for(n in options){
                        if(slot<0 && data.pools[-slot]?.cards?.contains(n)!=true)continue
                        if(mask and (1 shl i)!=0 && n !in leaders)continue
                        val left=held[n]?:continue
                        if(left==0)continue
                        held[n]=left-1
                        chosen[i]=n
                        val ok=fill(i+1)
                        held[n]=left
                        if(ok)return true
                    }
                    return false
                }
                if(fill(0)){
                    val key=fields[1] to chosen.sorted()
                    if(key !in matches || slots.all{it>=0})
                        matches[key]=DeckCombo(fields[0],chosen.map{data.names[it]},data.effects[fields[1].toInt()])
                }
            }
        }
        return matches.values.sortedWith(compareBy<DeckCombo>{it.cards.size}.thenBy{it.cards.first()})
    }
}

private var cachedCombos:ComboCatalog?=null
// Android's resource packager expands .gz assets and removes the suffix.
@Synchronized internal fun combos(assets:AssetManager):ComboCatalog? {
    cachedCombos?.let{return it}
    return try {
        ComboCatalog(assets.open("deck-combos.json")).also{cachedCombos=it}
    } catch (e:Exception) {
        android.util.Log.w("DeckCombos","Combo catalog unavailable",e)
        null
    }
}

@Composable
internal fun ComboDialog(matches:List<DeckCombo>,cards:List<Copy>,rows:Map<String,OracleRow>,close:()->Unit){
    val printings=remember(cards){cards.filter{it.inDeck()}.associateBy{comboName(it.name)}}
    val links=LocalUriHandler.current
    AlertDialog(onDismissRequest=close,title={Text("Deck combos · ${matches.size}")},text={
        LazyColumn{
            items(matches,key={it.id}){combo->
                Column(Modifier.fillMaxWidth().clickable{
                    links.openUri("https://commanderspellbook.com/combo/${combo.id}/")
                }.padding(vertical=12.dp)){
                    BoxWithConstraints(Modifier.fillMaxWidth().padding(bottom=8.dp)){
                        val columns=combo.cards.size.coerceIn(2,3)
                        val cardWidth=(maxWidth-6.dp*(columns-1))/columns
                        Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                            for(name in combo.cards){
                                val key=comboName(name)
                                val card=printings[key] ?: printings[key.substringBefore(" // ")]
                                val url=photo(card?.printing.orEmpty(),"normal")
                                    ?: photo(rows[card?.name?.lowercase() ?: key]?.id.orEmpty(),"normal")
                                SubcomposeAsyncImage(model=url,contentDescription=name,
                                    modifier=Modifier.width(cardWidth).aspectRatio(488f/680).clip(RoundedCornerShape(6.dp)),
                                    error={Text(name,fontSize=12.sp,color=Muted)})
                            }
                        }
                    }
                    Text(combo.cards.joinToString(" + "),fontWeight=FontWeight.Bold)
                    Text(combo.result,fontSize=13.sp,color=Muted)
                }
                HorizontalDivider()
            }
        }
    },confirmButton={TextButton(onClick=close){Text("Close")}})
}
