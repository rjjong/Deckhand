package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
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

@Composable
internal fun DeckBanner(inset:Dp,deck:Shelf,cards:List<Copy>,count:Int,summary:ShelfMetrics,level:Int?,
                        readOnly:Boolean,command:(String)->Unit,viewPicker:@Composable ()->Unit){
    val art=deck.coverId ?: cards.firstOrNull{it.section=="Commander"}?.printing ?:
        cards.filter{it.inDeck() && photo(it.printing)!=null}.maxByOrNull{it.eur?:0.0}?.printing
    val base=MaterialTheme.colorScheme.surface
    val target=if(commanderFormat(deck.format))100 else 60
    val edit=if(readOnly)Modifier else Modifier.clickable(onClickLabel="Edit deck"){command("Overview")}
    Box(Modifier.deckBleed().fillMaxWidth()){
        art?.let{AsyncImage(photo(it,"art_crop"),null,Modifier.matchParentSize().blur(2.dp),contentScale=ContentScale.Crop)}
        Box(Modifier.matchParentSize()
            .background(Brush.horizontalGradient(listOf(base.copy(.57f),base.copy(.05f))))
            .background(Brush.verticalGradient(listOf(base.copy(.05f),base.copy(.28f),base.copy(.97f),base))))
        Column(Modifier.fillMaxWidth().padding(top=inset).padding(horizontal=14.dp)){
            Row(Modifier.fillMaxWidth().height(52.dp),verticalAlignment=Alignment.CenterVertically){
                Spacer(Modifier.weight(1f))
                if(!readOnly)IconButton(onClick={command("Artwork")},modifier=Modifier.size(38.dp).background(base.copy(.84f),RoundedCornerShape(22.dp))){
                    Icon(painterResource(R.drawable.web_artwork),"Change artwork",Modifier.size(20.dp),tint=Foreground)
                }
            }
            val desc=deck.description.orEmpty()
            if(!readOnly || desc.isNotBlank())Text(if(readOnly)"Shared by $desc" else desc.ifBlank{"Add description"},
                Modifier.fillMaxWidth().then(edit).padding(vertical=4.dp),fontSize=13.sp,lineHeight=17.sp,
                color=Foreground.copy(.83f),maxLines=2,overflow=TextOverflow.Ellipsis)
            Row(Modifier.horizontalScroll(rememberScrollState()).then(edit).padding(vertical=7.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(7.dp)){
                val format=(deckFormats[deck.format.lowercase()]?:deck.format)+if(deck.virtual)" · Virtual" else ""
                for(label in listOfNotNull(format,level?.let{"Bracket $it"})){
                    Text(label,Modifier.background(Foreground.copy(.12f),RoundedCornerShape(20.dp)).padding(horizontal=11.dp,vertical=6.dp),
                        fontSize=12.sp,lineHeight=16.sp,fontWeight=FontWeight.SemiBold)
                }
                DeckGlyphs(summary.colors.ifEmpty{"C"}.map{it.toString()})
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
