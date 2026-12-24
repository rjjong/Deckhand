package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.draw.blur
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.offset
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage

// Deck pages sit inside an 8 dp library gutter. Extend just the glass and artwork.
internal fun Modifier.deckBleed()=layout{measurable,constraints->
    val edge=8.dp.roundToPx()
    val content=measurable.measure(constraints.offset(horizontal=2*edge))
    layout(content.width-2*edge,content.height){content.place(-edge,0)}
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DeckBanner(inset:Dp,deck:Shelf,cards:List<Copy>,count:Int,summary:ShelfMetrics,rows:Map<String,OracleRow>,
                        readOnly:Boolean,command:(String)->Unit,likes:(@Composable ()->Unit)?=null,viewPicker:@Composable ()->Unit){
    val art=deck.coverId ?: cards.firstOrNull{it.section=="Commander"}?.printing ?:
        cards.filter{it.inDeck() && photo(it.printing)!=null}.maxByOrNull{it.eur?:0.0}?.printing
    val base=MaterialTheme.colorScheme.surface
    val report=remember(deck.format,cards,rows){
        if(deck.format.equals("commander",true))bracketReport(cards,rows) else null
    }
    val manual=deck.bracket?.takeIf{it in 1..5}
    var explaining by remember(deck.id){mutableStateOf(false)}
    val target=if(commanderFormat(deck.format))100 else 60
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
            if(!readOnly || desc.isNotBlank())Text(desc.ifBlank{"Add description"},
                Modifier.fillMaxWidth().then(edit).padding(vertical=4.dp),fontSize=13.sp,lineHeight=17.sp,
                color=Foreground.copy(.83f),maxLines=2,overflow=TextOverflow.Ellipsis)
            FlowRow(Modifier.fillMaxWidth().padding(vertical=7.dp),horizontalArrangement=Arrangement.spacedBy(7.dp),
                verticalArrangement=Arrangement.spacedBy(5.dp),itemVerticalAlignment=Alignment.CenterVertically){
                val format=(deckFormats[deck.format.lowercase()]?:deck.format)+if(deck.virtual)" · Virtual" else ""
                val pill=Modifier.background(Foreground.copy(.12f),RoundedCornerShape(20.dp))
                Text(format,pill.then(edit).padding(horizontal=11.dp,vertical=6.dp),
                    fontSize=12.sp,lineHeight=16.sp,fontWeight=FontWeight.SemiBold)
                if(report!=null){
                    val level=manual?:report.estimate
                    Text("Bracket $level",Modifier.background(base.copy(.85f),RoundedCornerShape(20.dp))
                        .clickable(onClickLabel="Explain bracket"){explaining=true}.padding(horizontal=11.dp,vertical=6.dp),
                        color=bracketInk(level,base.luminance()>.5f),fontSize=12.sp,lineHeight=16.sp,fontWeight=FontWeight.Bold)
                }
                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(5.dp)){
                    DeckGlyphs(summary.colors.ifEmpty{"C"}.map{it.toString()})
                    likes?.invoke()
                }
            }
            HorizontalDivider(color=Foreground.copy(.14f))
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                for((title,value) in listOf("Cards" to "$count / $target","Cost" to summary.label())){
                    Column(Modifier.weight(1f).padding(vertical=8.dp)){
                        Text(title,fontSize=11.sp,lineHeight=14.sp,color=Muted)
                        Text(value,fontSize=14.sp,lineHeight=19.sp,fontWeight=FontWeight.Bold)
                    }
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
            for((label,names) in listOf("Mass land denial" to report.denialCards,"Extra turns" to report.turnCards)){
                if(names.isNotEmpty()){
                    Text(label,fontWeight=FontWeight.Bold)
                    names.distinct().forEach{Text("• $it")}
                }
            }
        }
    },confirmButton={TextButton(onClick=close){Text("Close")}},
        dismissButton={if(edit!=null)TextButton(onClick={close();edit()}){Text("Edit bracket")}})
}
