package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Warning
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.draw.blur
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.offset
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage

// Keep a swipe past the last control from continuing into the Stats tab.
private object BannerScroll : NestedScrollConnection {
    override fun onPostScroll(consumed:Offset,available:Offset,source:NestedScrollSource)=Offset(available.x,0f)
    override suspend fun onPostFling(consumed:Velocity,available:Velocity)=Velocity(available.x,0f)
}

// Deck pages sit inside an 8 dp library gutter. Extend just the glass and artwork.
internal fun Modifier.deckBleed()=layout{measurable,constraints->
    val edge=8.dp.roundToPx()
    val content=measurable.measure(constraints.offset(horizontal=2*edge))
    layout(content.width-2*edge,content.height){content.place(-edge,0)}
}

@Composable
internal fun DeckBanner(inset:Dp,deck:Shelf,cards:List<Copy>,summary:ShelfMetrics,rows:Map<String,OracleRow>,
                        readOnly:Boolean,command:(String)->Unit,matches:List<DeckCombo> = emptyList(),likes:(@Composable ()->Unit)?=null,
                        violations:List<String> = emptyList(),waived:List<String> = emptyList(),viewPicker:@Composable ()->Unit){
    val art=deck.coverId ?: cards.firstOrNull{it.section=="Commander"}?.printing ?:
        cards.filter{it.inDeck() && photo(it.printing)!=null}.maxByOrNull{it.eur?:0.0}?.printing
    val base=MaterialTheme.colorScheme.surface
    var showCombos by remember(deck.id){mutableStateOf(false)}
    if(showCombos && matches.isNotEmpty())ComboDialog(matches,cards,rows){showCombos=false}
    val commander=deck.format.equals("commander",true)
    val report=remember(commander,cards,rows,matches){
        if(commander)bracketReport(cards,rows,matches.filter{it.cards.size==2}) else null
    }
    val manual=deck.bracket?.takeIf{it in 1..5}
    var explaining by remember(deck.id){mutableStateOf(false)}
    val edit=if(readOnly)Modifier else Modifier.clickable(onClickLabel="Edit deck"){command("Overview")}
    if(explaining && report!=null)BracketDetails(report,manual,if(readOnly)null else {{command("Overview")}}){explaining=false}
    Box(Modifier.deckBleed().fillMaxWidth()){
        art?.let{AsyncImage(photo(it,"art_crop"),null,Modifier.matchParentSize().blur(2.dp),contentScale=ContentScale.Crop)}
        Box(Modifier.matchParentSize()
            .background(Brush.horizontalGradient(listOf(base.copy(.57f),base.copy(.05f))))
            .background(Brush.verticalGradient(listOf(base.copy(.05f),base.copy(.28f),base.copy(.97f),base))))
        Column(Modifier.fillMaxWidth().padding(top=inset).padding(horizontal=14.dp)){
            Spacer(Modifier.height(28.dp))
            val desc=deck.description.orEmpty()
            if(!readOnly || desc.isNotBlank() || likes!=null)Row(Modifier.fillMaxWidth(),
                verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                Text(if(readOnly)desc else desc.ifBlank{"Add description"},
                    Modifier.weight(1f).then(edit).padding(vertical=4.dp),fontSize=13.sp,lineHeight=17.sp,
                    color=Foreground.copy(.83f),maxLines=2,overflow=TextOverflow.Ellipsis)
                likes?.invoke()
            }
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                Row(Modifier.weight(1f).nestedScroll(BannerScroll).horizontalScroll(rememberScrollState()).padding(vertical=5.dp),
                    horizontalArrangement=Arrangement.spacedBy(8.dp),verticalAlignment=Alignment.CenterVertically){
                    val pill=Modifier.background(Foreground.copy(.12f),RoundedCornerShape(20.dp))
                    if(!readOnly)Text("Win rate "+deck.playLog.orEmpty().winRateLabel(),
                        pill.clickable(onClickLabel="Game log"){command("Game log")}.padding(horizontal=10.dp,vertical=6.dp),
                        fontSize=12.sp,lineHeight=16.sp,fontWeight=FontWeight.SemiBold)
                    if(matches.isNotEmpty())Text(if(matches.size==1)"1 combo" else "${matches.size} combos",
                        pill.clickable{showCombos=true}.padding(horizontal=11.dp,vertical=6.dp),
                        fontSize=12.sp,lineHeight=16.sp,fontWeight=FontWeight.SemiBold)
                    if(report!=null){
                        val level=manual?:report.estimate
                        Text("Bracket $level",Modifier.background(base.copy(.85f),RoundedCornerShape(20.dp))
                            .clickable(onClickLabel="Explain bracket"){explaining=true}.padding(horizontal=11.dp,vertical=6.dp),
                            color=bracketInk(level,base.luminance()>.5f),fontSize=12.sp,lineHeight=16.sp,fontWeight=FontWeight.Bold)
                    }
                    if(violations.isNotEmpty()){
                        var expanded by remember(deck.id){mutableStateOf(false)}
                        IconButton(onClick={expanded=true},modifier=Modifier.size(36.dp)){
                            Icon(Icons.Default.Warning,"View format violations",tint=IssueRed)
                        }
                        if(expanded) AlertDialog(onDismissRequest={expanded=false},title={Text("Format violations")},
                            text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
                                violations.filterNot{it in waived}.forEach{Text(it)}
                                if(waived.isNotEmpty()){
                                    Text("Allowed by the owner’s house rules",fontWeight=FontWeight.Bold)
                                    waived.forEach{Text(it)}
                                }
                            }},confirmButton={TextButton(onClick={expanded=false}){Text("Close")}})
                    }
                    Text(summary.label(),Modifier.padding(horizontal=5.dp),fontSize=14.sp,lineHeight=19.sp,fontWeight=FontWeight.Bold)
                }
                viewPicker()
            }
        }
    }
}

private val darkBrackets=listOf(0xff57e596,0xffb7ee54,0xffffdf51,0xffffa65a,0xffff8282).map{Color(it)}
private val lightBrackets=listOf(0xff005b30,0xff405d00,0xff705200,0xff903800,0xffa20d22).map{Color(it)}
internal fun bracketInk(level:Int,light:Boolean)=
    (if(light)lightBrackets else darkBrackets)[level.coerceIn(1,5)-1]

@Composable
internal fun BracketDetails(report:BracketReport,manual:Int?,edit:(()->Unit)?,close:()->Unit){
    val light=MaterialTheme.colorScheme.surface.luminance()>.5f
    val level=manual?:report.estimate
    AlertDialog(onDismissRequest=close,title={
        Text("Bracket $level",color=bracketInk(level,light))
    },text={
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(9.dp)){
            if(manual!=null)Text("Set manually to bracket $manual.",fontWeight=FontWeight.Bold)
            Text("Estimated bracket ${report.estimate}",color=bracketInk(report.estimate,light),fontWeight=FontWeight.Bold)
            report.reasons().forEach{Text(it)}
            if(report.missing>0)Text("Some card rules are unavailable. The estimate may change when they load.",color=Muted)
            HorizontalDivider()
            val label=if(report.changerCount==1)"Game Changer" else "Game Changers"
            Text("${report.changerCount} $label · ${report.fastCount} fast mana",fontWeight=FontWeight.Bold)
            for(name in report.changers.distinct())Text("• "+name+if(name in report.fast)" · Fast mana" else "")
            for((label,names) in listOf("Two-card combos" to report.pairs.map{it.cards.joinToString(" + ")},"Mass land denial" to report.denialCards,"Extra turns" to report.turnCards)){
                if(names.isNotEmpty()){
                    Text(label,fontWeight=FontWeight.Bold)
                    names.distinct().forEach{Text("• $it")}
                }
            }
        }
    },confirmButton={TextButton(onClick=close){Text("Close")}},
        dismissButton={if(edit!=null)TextButton(onClick={close();edit()}){Text("Edit bracket")}})
}
