package com.mtgdeckhand.app

import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.*
import androidx.compose.ui.input.nestedscroll.*
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil.compose.AsyncImage
import kotlinx.coroutines.launch
import kotlin.math.abs

// Keep the grid order, including its current filters, for the lifetime of a preview.
internal val LocalGallery=staticCompositionLocalOf<(List<Copy>)->Unit>{{}}

// Split, adventure and flip layouts have multiple faces printed on the same side.
internal fun hasCardBack(layout:String?)=when(layout){
    "transform","modal_dfc","reversible_card","double_faced_token","art_series"->true
    else->false
}

@Composable
internal fun CardCarousel(cards:List<Copy>,card:Copy,info:CardData?,back:Boolean,previousOrNext:(Copy)->Unit,close:()->Unit,
    flip:(()->Unit)?=null,content:@Composable ColumnScope.()->Unit){
    BlurBehindDialog()
    Dialog(onDismissRequest=close,properties=DialogProperties(usePlatformDefaultWidth=false)){
        BoxWithConstraints(Modifier.fillMaxSize()){
            val scope=rememberCoroutineScope()
            val pager=rememberPagerState(initialPage=cards.indexOfFirst{it===card}.coerceAtLeast(0),pageCount={cards.size})
            val scroll=rememberScrollState()
            val height=constraints.maxHeight.toFloat()
            val width=minOf(maxWidth*.81f,maxHeight*.435f,390.dp)
            val offset=remember{Animatable(1f)}
            var drag by remember{mutableFloatStateOf(0f)}
            var dismissing by remember{mutableStateOf(false)}
            fun dismiss(){
                if(dismissing)return
                dismissing=true
                scope.launch{offset.animateTo(1f,tween(190));close()}
            }
            LaunchedEffect(Unit){offset.animateTo(0f,tween(215))}
            LaunchedEffect(pager.settledPage){
                val next=cards.getOrNull(pager.settledPage)?:return@LaunchedEffect
                if(next!==card){
                    previousOrNext(next)
                    if(scroll.value>0)scroll.scrollTo(0)
                }
            }
            val connection=remember(height){
                object:NestedScrollConnection{
                    private fun pull(delta:Float):Offset{
                        val start=drag
                        drag=(drag+delta).coerceIn(0f,height)
                        return Offset(0f,drag-start)
                    }
                    override fun onPreScroll(available:Offset,source:NestedScrollSource):Offset{
                        if(source==NestedScrollSource.UserInput && drag>0 && available.y<0)return pull(available.y)
                        return Offset.Zero
                    }
                    override fun onPostScroll(consumed:Offset,available:Offset,source:NestedScrollSource):Offset{
                        if(source==NestedScrollSource.UserInput && available.y>0 && !scroll.canScrollBackward)return pull(available.y)
                        return Offset.Zero
                    }
                    override suspend fun onPreFling(available:Velocity):Velocity{
                        if(drag<=0)return Velocity.Zero
                        if(drag>height*.13f || available.y>1200f)dismiss()
                        else animate(drag,0f,animationSpec=tween(145)){v,_->drag=v}
                        return Velocity(0f,available.y)
                    }
                }
            }
            Box(Modifier.matchParentSize().clickable{dismiss()})
            Column(Modifier.fillMaxWidth().graphicsLayer{
                translationY=height*offset.value+drag
                alpha=(1f-offset.value-drag/height*.6f).coerceIn(0f,1f)
            }.nestedScroll(connection).verticalScroll(scroll),horizontalAlignment=Alignment.CenterHorizontally){
                Spacer(Modifier.fillMaxWidth().height(this@BoxWithConstraints.maxHeight*.055f).clickable{dismiss()})
                HorizontalPager(pager,beyondViewportPageCount=1,contentPadding=PaddingValues(horizontal=(this@BoxWithConstraints.maxWidth-width)/2),
                    pageSpacing=8.dp,modifier=Modifier.fillMaxWidth().height(width/.715f)){index->
                    val active=cards[index]===card
                    val item=if(active)card else cards[index]
                    Box(Modifier.fillMaxSize().graphicsLayer{
                        val distance=abs(pager.currentPage-index+pager.currentPageOffsetFraction).coerceAtMost(1f)
                        scaleY=1f-.085f*distance;scaleX=scaleY;alpha=1f-.42f*distance
                    }.clickable(enabled=!active){scope.launch{pager.animateScrollToPage(index)}},
                        contentAlignment=Alignment.Center){
                        var attempt by remember(item.printing,active && back){mutableIntStateOf(0)}
                        if(attempt<2 && photo(item.printing)!=null)AsyncImage(
                            photo(item.printing,if(attempt==0)"normal" else "small")?.let{if(active && back)it.replace("/front/","/back/") else it},item.name,
                            Modifier.fillMaxSize().clip(RoundedCornerShape(5)).foil(item),onError={attempt++})
                        else Surface(shape=RoundedCornerShape(16.dp),color=Glass,modifier=Modifier.fillMaxSize()){
                            Column(Modifier.padding(18.dp),verticalArrangement=Arrangement.Center){
                                Text(item.name,style=MaterialTheme.typography.titleLarge)
                                if(active && info!=null){
                                    val face=info.card_faces?.getOrNull(if(back)1 else 0)?:info
                                    Text(face.type_line.orEmpty(),Modifier.padding(vertical=8.dp),fontSize=13.sp,color=AccentText)
                                    Text(face.oracle_text.orEmpty(),fontSize=13.sp,lineHeight=18.sp,maxLines=7,overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                                }
                                Text("Image unavailable",Modifier.padding(top=10.dp),fontSize=12.sp,color=Muted)
                            }
                        }
                        if(active && flip!=null){
                            FilledIconButton(onClick=flip,modifier=Modifier.align(Alignment.CenterStart)
                                .padding(start=8.dp).size(48.dp),shape=CircleShape,
                                colors=IconButtonDefaults.filledIconButtonColors(containerColor=Color.Black.copy(alpha=.78f),contentColor=Color.White)){
                                Icon(Icons.Default.Refresh,if(back)"Show front" else "Show back",Modifier.size(25.dp))
                            }
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                Surface(Modifier.widthIn(max=580.dp).fillMaxWidth(),color=MaterialTheme.colorScheme.surface,
                    shape=RoundedCornerShape(topStart=22.dp,topEnd=22.dp),
                    border=BorderStroke(1.dp,Brush.verticalGradient(listOf(Accent.copy(.7f),Foreground.copy(.12f)),endY=190f))){
                    Column(Modifier.padding(horizontal=10.dp,vertical=8.dp).padding(bottom=28.dp)){
                        key(card.printing,card.shelf,card.section){content()}
                    }
                }
            }
        }
    }
}
