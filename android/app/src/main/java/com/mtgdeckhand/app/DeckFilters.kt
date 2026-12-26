package com.mtgdeckhand.app

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal data class DeckFilters(
    val highlight:Boolean=true,
    val collection:CollectionHighlight=CollectionHighlight.Disabled,
    val board:String="All",
    val finish:String="Any",
    val name:String="",
    val type:String="",
    val text:String="",
    val tag:String="",
    val colorMode:String="Color identity",
    val colors:String="",
    val mana:String="",
    val curveOnly:Boolean=false,
    val chart:String=""
):java.io.Serializable {
    val active get()=collection!=CollectionHighlight.Disabled || board!="All" || finish!="Any" ||
        name.isNotBlank() || type.isNotBlank() || text.isNotBlank() || tag.isNotBlank() ||
        colors.isNotEmpty() || mana.isNotBlank() || curveOnly || chart.isNotEmpty()

    fun matches(card:Copy,row:OracleRow?,userTags:List<String>,buildingTags:List<String>):Boolean {
        if(board!="All" && board!=card.section.ifEmpty{"Main"})return false
        if(!card.name.contains(name.trim(),true))return false
        if(when(finish){
            "Proxy"->!card.proxy
            "Physical"->card.proxy
            "Foil"->!card.foil
            "Nonfoil"->card.foil
            else->false
        })return false
        if(tag.isNotBlank() && (userTags+buildingTags).none{it.contains(tag.trim(),true)})return false
        if(chart.isNotEmpty() && (!card.inDeck() || row==null || !matchesChart(row,chart)))return false
        if(curveOnly && (!card.inDeck() || row?.mv==null || row.land()))return false
        if(type.isNotBlank() && row?.type?.contains(type.trim(),true)!=true)return false
        if(text.isNotBlank() && row?.rules?.contains(text.trim(),true)!=true)return false
        if(mana.isNotBlank()){
            val mv=row?.mv?:return false
            val target=mana.trim().trimStart('=','<','>').replace(',','.').toDoubleOrNull()?:return false
            val ok=when {
                mana.startsWith(">=")->mv>=target
                mana.startsWith("<=")->mv<=target
                mana.startsWith(">")->mv>target
                mana.startsWith("<")->mv<target
                else->mv==target
            }
            if(!ok)return false
        }
        if(colors.isEmpty())return true
        row?:return false
        return when(colorMode){
            "Mana symbols"->{
                val pips=row.mana.orEmpty().split('{','}','/')
                colors.all{it.toString() in pips}
            }
            "Mana production"->colors.all{it in row.produces.orEmpty()}
            else->if(colors=="C")row.identity=="" else colors.all{it in row.identity.orEmpty()}
        }
    }
}

// Keep the finish and board in the key. Two copies of the same name can match differently.
internal fun deckMatches(cards:List<Copy>,filters:DeckFilters,rows:Map<String,OracleRow>,
    tags:Map<String,List<String>>,building:Map<String,List<String>>,locations:Map<String,String>):Map<Copy,String>{
    if(!filters.active)return emptyMap()
    return buildMap {
        for(card in cards){
            val location=if(filters.collection==CollectionHighlight.Disabled)""
                else locations[inventoryName(card.name)]?:continue
            val row=rows[card.name.lowercase()]
            if(filters.matches(card,row,tags[card.name].orEmpty(),building[row?.oracleId].orEmpty()))put(card,location)
        }
    }
}

@Composable
internal fun DeckFilterPage(current:DeckFilters,virtual:Boolean,readOnly:Boolean,
    count:@Composable (DeckFilters)->Int,close:()->Unit,apply:(DeckFilters)->Unit){
    var draft by rememberSaveable{mutableStateOf(current)}
    val total=count(draft)
    ToolPage("Deck filters",close,reset={draft=DeckFilters()},apply={apply(draft)},
        subtitle=if(total==1)"1 matching card" else "$total matching cards"){
        Frame {
            FilterSwitch("Highlight matches instead of hiding other cards",draft.highlight){draft=draft.copy(highlight=it)}
            if(draft.chart.isNotEmpty())InputChip(true,{draft=draft.copy(chart="")},{Text(draft.chart+"  ×")})
            if(!readOnly){
                val modes=CollectionHighlight.entries.filter{virtual || it!=CollectionHighlight.Spare}
                Choice("Collection",modes.map{it.label},draft.collection.label){choice->
                    draft=draft.copy(collection=modes.first{it.label==choice})
                }
                if(draft.collection==CollectionHighlight.Spare)
                    Text("Copies outside Playing, including other printings.",color=Muted,fontSize=12.sp)
            }
            Choice("Board",listOf("All","Main","Commander","Companion","Sideboard","Maybeboard"),draft.board){
                draft=draft.copy(board=it)
            }
            Choice("Finish",listOf("Any","Proxy","Physical","Foil","Nonfoil"),draft.finish){draft=draft.copy(finish=it)}
            HorizontalDivider(color=Foreground.copy(.12f))
            FilterField("Card name",draft.name){draft=draft.copy(name=it)}
            FilterField("Type or subtype",draft.type){draft=draft.copy(type=it)}
            FilterField("Oracle text",draft.text){draft=draft.copy(text=it)}
            FilterField(if(readOnly)"Building tag" else "Building or user tag",draft.tag){draft=draft.copy(tag=it)}
            Choice("Color matching",listOf("Color identity","Mana symbols","Mana production"),draft.colorMode){
                draft=draft.copy(colorMode=it,colors="")
            }
            Symbols("Colors",draft.colors,exclusiveColorless=draft.colorMode=="Color identity"){draft=draft.copy(colors=it)}
            FilterField("Mana value · e.g. <=3",draft.mana,numeric=true){draft=draft.copy(mana=it,curveOnly=false)}
        }
    }
}
