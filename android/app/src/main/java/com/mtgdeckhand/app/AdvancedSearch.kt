package com.mtgdeckhand.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.sp
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import androidx.sqlite.db.SimpleSQLiteQuery
import java.io.File

data class SearchExtras(
    val subtype:String="",val keywords:String="",val tags:String="",val mana:String="",
    val colors:String="",val identity:String="",val colorMatch:String="Includes",val identityMatch:String="Includes",
    val value:String="",val power:String="",val toughness:String="",val loyalty:String="",
    val set:String="",val artist:String="",val flavor:String="",val number:String="",
    val min:String="",val max:String="",val produces:String="",val layout:String="Any"
):java.io.Serializable

@Composable
internal fun FilterSection(title:String,content:@Composable ColumnScope.()->Unit){
    Column(Modifier.fillMaxWidth().padding(horizontal=8.dp,vertical=10.dp),
        verticalArrangement=Arrangement.spacedBy(6.dp)){
        Column(Modifier.fillMaxWidth().semantics(mergeDescendants=true){heading()},
            verticalArrangement=Arrangement.spacedBy(6.dp)){
            CategoryLabel(title)
            HorizontalDivider(color=Foreground.copy(.18f))
        }
        content()
    }
}

@Composable
internal fun FilterLabel(title:String,modifier:Modifier=Modifier){
    Text(title,modifier,fontSize=14.sp,fontWeight=FontWeight.Medium)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun FilterField(title:String,value:String,modifier:Modifier=Modifier.fillMaxWidth(),numeric:Boolean=false,set:(String)->Unit){
    val interaction=remember{MutableInteractionSource()}
    val shape=RoundedCornerShape(12.dp)
    val colors=OutlinedTextFieldDefaults.colors(focusedBorderColor=Accent,focusedLabelColor=Foreground)
    BasicTextField(value,{if(!numeric || it.matches(Regex("""[<>=]*-?[0-9.,*]*""")))set(it)},
        modifier.heightIn(min=48.dp).padding(top=6.dp),singleLine=true,interactionSource=interaction,
        textStyle=MaterialTheme.typography.bodyMedium.copy(color=Foreground),cursorBrush=SolidColor(Accent)
    ){input->
        OutlinedTextFieldDefaults.DecorationBox(value,input,enabled=true,singleLine=true,
            visualTransformation=VisualTransformation.None,interactionSource=interaction,colors=colors,
            label={Text(title,fontSize=13.sp,maxLines=1,overflow=TextOverflow.Ellipsis)},
            contentPadding=PaddingValues(horizontal=12.dp,vertical=9.dp),
            container={OutlinedTextFieldDefaults.Container(true,false,interaction,colors=colors,shape=shape)})
    }
}

@Composable
internal fun FilterSwitch(title:String,checked:Boolean,change:(Boolean)->Unit){
    Row(Modifier.fillMaxWidth().padding(start=3.dp),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
        FilterLabel(title,Modifier.weight(1f))
        CompactSwitch(checked,change)
    }
}

@Composable
internal fun Symbols(title:String,selection:String,mode:String?=null,match:(String)->Unit={},exclusiveColorless:Boolean=mode!=null,choose:(String)->Unit){
    if(mode!=null)Choice(title,listOf("Includes","Exactly","Within"),mode,match) else FilterLabel(title,Modifier.padding(start=3.dp,top=6.dp))
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(4.dp)){
        "WUBRGC".forEach{c->
            val shape=RoundedCornerShape(12.dp)
            Box(Modifier.weight(1f).height(42.dp)
                .background(if(c in selection)Accent.copy(.23f) else Glass,shape)
                .border(1.dp,if(c in selection)Accent else Muted.copy(.36f),shape)
                .semantics{contentDescription=manaColorLabel(c.toString())}
                .toggleable(c in selection,role=Role.Checkbox) {
                choose(when{
                    c in selection->selection.replace(c.toString(),"")
                    !exclusiveColorless->selection+c
                    c=='C'->"C"
                    else->selection.replace("C","")+c
                })
            },contentAlignment=androidx.compose.ui.Alignment.Center){ManaSymbol(c.toString(),Modifier.size(21.dp))}
        }
    }
}

@Composable
internal fun AdvancedManaOptions(x:SearchExtras,edit:(SearchExtras)->Unit){
    Symbols("Colors",x.colors,x.colorMatch,{edit(x.copy(colorMatch=it))}){edit(x.copy(colors=it))}
    Symbols("Color identity",x.identity,x.identityMatch,{edit(x.copy(identityMatch=it))}){edit(x.copy(identity=it))}
    Symbols("Produces mana",x.produces){edit(x.copy(produces=it))}
    FilterField("Mana cost · {2}{G}",x.mana){edit(x.copy(mana=it))}
    FilterLabel("Values · use =, <, >, <= or >=",Modifier.padding(start=3.dp,top=6.dp))
    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
        FilterField("Mana value",x.value,Modifier.weight(1f),true){edit(x.copy(value=it))}
        FilterField("Loyalty",x.loyalty,Modifier.weight(1f),true){edit(x.copy(loyalty=it))}
    }
    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
        FilterField("Power",x.power,Modifier.weight(1f),true){edit(x.copy(power=it))}
        FilterField("Toughness",x.toughness,Modifier.weight(1f),true){edit(x.copy(toughness=it))}
    }
}

@Composable
internal fun PrintingFields(x:SearchExtras,edit:(SearchExtras)->Unit){
    FilterField("Set name or code",x.set){edit(x.copy(set=it))}
    FilterField("Collector number",x.number){edit(x.copy(number=it))}
    FilterField("Artist",x.artist){edit(x.copy(artist=it))}
    FilterField("Flavor text",x.flavor){edit(x.copy(flavor=it))}
    Choice("Layout",listOf("Any","Normal","Transform","Modal DFC","Split","Adventure","Meld","Saga","Class","Flip"),x.layout){edit(x.copy(layout=it))}
    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
        FilterField("Min €",x.min,Modifier.weight(1f),true){edit(x.copy(min=it))}
        FilterField("Max €",x.max,Modifier.weight(1f),true){edit(x.copy(max=it))}
    }
}

// Bind user values. Only the comparison operators and columns come from the query builder.
internal suspend fun OracleDao.advanced(term:String,criteria:Criteria,offset:Int,dir:File,deckFormat:String?=null):List<OracleRow>{
    val x=criteria.extra
    val args=mutableListOf<Any>()
    val filters=mutableListOf<String>()
    fun where(sql:String,vararg values:Any){filters.add(sql);args.addAll(values)}
    fun contains(column:String,text:String){
        if(text.isNotBlank())where("instr(lower($column),?)>0",text.trim().lowercase())
    }
    fun symbols(column:String,chosen:String,mode:String){
        if(chosen.isEmpty())return
        if(chosen=="C" && column!="produces"){where("$column=''");return}
        if(mode!="Within")for(c in chosen)where("instr($column,?)>0",c.toString())
        if(mode!="Includes")for(c in "WUBRG")if(c !in chosen)where("instr($column,?)=0",c.toString())
    }
    fun compare(column:String,text:String){
        if(text.isBlank())return
        if(text=="*"){where("instr($column,'*')>0");return}
        val m=Regex("""(<=|>=|=|<|>)?(-?[0-9]+(?:[.,][0-9]+)?)""").matchEntire(text)
        if(m==null){where("0");return}
        val op=m.groupValues[1].ifEmpty{"="}
        where("$column GLOB '*[0-9]*' AND $column NOT GLOB '*[^0-9.-]*' AND CAST($column AS REAL) $op ?",m.groupValues[2].replace(',','.').toDouble())
    }
    contains("normalized",term)
    if(criteria.type!="Any")contains("type",criteria.type)
    contains("rules",criteria.text)
    if(criteria.rarities.isNotEmpty()){
        val slots=criteria.rarities.joinToString(","){"?"}
        where("rarity IN ($slots)",*criteria.rarities.toTypedArray())
    }
    if(criteria.hideIllegal)where(SEARCH_LEGAL)
    val format=criteria.searchFormat(deckFormat)
    if(format=="commander")where("commander='legal'")
    else if(format.isNotEmpty())where("substr(legality,?,1) IN ('l','r')",legalityOrder.indexOf(format)+1)
    contains("type",x.subtype)
    contains("keywords",x.keywords)
    contains("mana",x.mana)
    symbols("identity",x.identity,x.identityMatch)
    symbols("colors",x.colors,x.colorMatch)
    symbols("produces",x.produces,"Includes")
    compare("mv",x.value)
    compare("power",x.power)
    compare("toughness",x.toughness)
    compare("loyalty",x.loyalty)
    if(x.set.isNotBlank())where("(instr(lower(edition),?)>0 OR setCode=?)",x.set.trim().lowercase(),x.set.trim().lowercase())
    if(x.number.isNotBlank())where("lower(number)=?",x.number.trim().lowercase())
    contains("flavor",x.flavor)
    contains("artist",x.artist)
    if(x.layout!="Any")where("layout=?",x.layout.lowercase().replace(' ','_'))
    if(x.min.isNotBlank())compare("eur",">="+x.min)
    if(x.max.isNotBlank())compare("eur","<="+x.max)
    val tags=x.tags.lowercase().split(',').map{it.trim()}.filter{it.isNotEmpty()}
    val sql="SELECT id,oracleId FROM OracleRow WHERE "+filters.joinToString(" AND ").ifEmpty{"1"}+" ORDER BY normalized"
    val hits=filteredIds(SimpleSQLiteQuery(sql+if(tags.isEmpty())" LIMIT 61 OFFSET $offset" else "",args.toTypedArray()))
    val selected=if(tags.isEmpty())hits else {
        val labels=loadTags(dir,hits.mapNotNull{it.oracleId}.toSet())
        hits.filter{hit->labels[hit.oracleId].orEmpty().containsAll(tags)}.drop(offset).take(61)
    }
    val rows=byIds(selected.map{it.id}).associateBy{it.id}
    return selected.mapNotNull{rows[it.id]}
}
