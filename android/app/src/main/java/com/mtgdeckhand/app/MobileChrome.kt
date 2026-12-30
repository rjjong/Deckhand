package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.shadow
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal val TitleBarHeight=50.dp
internal val SearchGap=10.dp

// A dark backing keeps white actions legible on light glass and artwork.
@Composable
internal fun HeaderIconButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    content: @Composable () -> Unit,
) {
    val backing = if (Foreground == Color.White) Color.Transparent else Color.Black.copy(alpha = .56f)
    IconButton(
        onClick = onClick, modifier = modifier, enabled = enabled,
        colors = IconButtonDefaults.iconButtonColors(
            containerColor = backing, contentColor = Color.White,
            disabledContainerColor = backing, disabledContentColor = Color.White.copy(alpha = .45f)
        ), content = content
    )
}

@Composable
fun MobileBar(title:String,back:(()->Unit)?,subtitle:String?=null,linked:Boolean=false,actionWidth:androidx.compose.ui.unit.Dp=48.dp,
              onSubtitleClick:(()->Unit)?=null,end:@Composable ()->Unit={}){
    Row(Modifier.fillMaxWidth().height(TitleBarHeight),verticalAlignment=Alignment.CenterVertically){
        if(back==null)Spacer(Modifier.width(actionWidth))
        else HeaderIconButton(onClick=back){Icon(Icons.Default.KeyboardArrowLeft,"Back")}
        Column(Modifier.weight(1f),horizontalAlignment=Alignment.CenterHorizontally){
            Text(title,fontFamily=Cinzel,fontWeight=FontWeight.Bold,
            fontSize=18.sp,lineHeight=22.sp,letterSpacing=1.4.sp,textAlign=TextAlign.Center,maxLines=1,overflow=TextOverflow.Ellipsis)
            if(subtitle!=null)Text(subtitle,fontSize=12.sp,lineHeight=16.sp,color=Muted,maxLines=1,overflow=TextOverflow.Ellipsis,
                modifier=if(onSubtitleClick==null)Modifier else Modifier.clickable(onClick=onSubtitleClick))
        }
        Box(Modifier.size(actionWidth,48.dp),contentAlignment=Alignment.Center){end()}
    }
    if(linked)HorizontalDivider(color=Foreground.copy(.13f),thickness=.5.dp)
}

@Composable
fun Frame(title:String="",content:@Composable ColumnScope.()->Unit){
    Surface(Modifier.fillMaxWidth().padding(vertical=5.dp),shape=RoundedCornerShape(16.dp),
        color=Glass,border=BorderStroke(.8.dp,Foreground.copy(.13f))){
        Column(Modifier.padding(13.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            if(title.isNotEmpty()){
                CategoryLabel(title)
                HorizontalDivider(color=Foreground.copy(.18f))
            }
            content()
        }
    }
}

@Composable
fun BoxScope.AddMenu(actions:List<Triple<String,Int,()->Unit>>,count:Int=0,header:androidx.compose.ui.unit.Dp=0.dp,
                     leading:(@Composable ()->Unit)?=null){
    var expanded by remember(count){mutableStateOf(false)}
    BackHandler(expanded){expanded=false}
    AnimatedVisibility(expanded,Modifier.matchParentSize(),enter=fadeIn(tween(160)),exit=fadeOut(tween(150))){
        Box(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Color.Black.copy(.5f))
            .clickable{expanded=false})
    }
    Column(Modifier.align(Alignment.BottomEnd).padding(top=header).padding(horizontal=12.dp,vertical=10.dp),horizontalAlignment=Alignment.End){
        AnimatedVisibility(expanded,modifier=Modifier.weight(1f,false),enter=EnterTransition.None,exit=fadeOut(tween(150))){
            Column(Modifier.verticalScroll(rememberScrollState()).padding(vertical=4.dp),horizontalAlignment=Alignment.End){
                actions.forEachIndexed{i,(name,icon,action)->
                    val dense=actions.size>4
                    val delay=30*(actions.lastIndex-i)
                    val easing=CubicBezierEasing(.2f,.7f,.2f,1f)
                    val danger=icon==R.drawable.web_trash
                    val bg=if(danger)androidx.compose.ui.graphics.Color(0xffb42332) else ButtonGold
                    val fg=if(danger)androidx.compose.ui.graphics.Color.White else Ink
                    val label=RoundedCornerShape(9.dp)
                    Row(Modifier.padding(end=if(dense)7.dp else 5.dp,bottom=if(dense)6.dp else 12.dp).animateEnterExit(
                        enter=fadeIn(tween(220,delay,easing))+slideInVertically(tween(220,delay,easing)){it/2}+
                            scaleIn(tween(220,delay,easing),.85f,TransformOrigin(.88f,.5f)),exit=ExitTransition.None)
                        .clickable(enabled=expanded){expanded=false;action()},verticalAlignment=Alignment.CenterVertically){
                        Text(name,Modifier.weight(1f,false).shadow(4.dp,label).background(bg,label)
                            .padding(horizontal=12.dp,vertical=if(dense)7.dp else 9.dp),color=fg,fontWeight=FontWeight.Bold,
                            fontSize=14.sp,lineHeight=18.sp,letterSpacing=0.sp)
                        Spacer(Modifier.width(12.dp))
                        Icon(painterResource(icon),null,Modifier.size(if(dense)40.dp else 44.dp).shadow(4.dp,CircleShape)
                            .background(bg,CircleShape).padding(if(dense)9.dp else 11.dp),tint=fg)
                    }
                }
            }
        }
        val angle by animateFloatAsState(if(expanded)45f else 0f,tween(180),label="Add")
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
            if(!expanded)leading?.invoke()
            if(actions.isNotEmpty())FloatingActionButton(modifier=Modifier.size(54.dp),onClick={expanded=!expanded},shape=CircleShape,
                containerColor=ButtonGold,contentColor=Ink){
                if(count>0 && !expanded)Text(count.toString(),
                    fontSize=if(count>99)14.sp else 18.sp,fontWeight=FontWeight.Bold)
                else Icon(painterResource(R.drawable.web_plus),if(expanded)"Close" else "Add",Modifier.rotate(angle).size(26.dp))
            }
        }
    }
}

@Composable
fun ToolPage(title:String,close:()->Unit,reset:(()->Unit)?=null,add:(()->Unit)?=null,subtitle:String?=null,
             scrollable:Boolean=true,addLabel:String?=null,topGap:Dp=18.dp,content:@Composable ColumnScope.()->Unit){
    DeckhandSheet(onDismissRequest=close,topGap=topGap){
        Surface(Modifier.fillMaxWidth()){
            Column(Modifier.padding(horizontal=8.dp)){
                MobileBar(title,null,subtitle){
                    if(reset!=null)HeaderIconButton(onClick=reset){Icon(Icons.Default.Refresh,"Reset")}
                }
                Box(Modifier.weight(1f,fill=false)){
                    val scroll=if(scrollable)Modifier.verticalScroll(rememberScrollState()) else Modifier
                    Column(Modifier.fillMaxWidth().then(scroll).padding(bottom=if(add!=null)84.dp else 12.dp)){
                        content()
                    }
                    if(add!=null)FloatingActionButton(onClick=add,
                        modifier=Modifier.align(Alignment.BottomEnd).padding(10.dp),
                        shape=CircleShape,containerColor=ButtonGold,contentColor=Ink){
                        Icon(painterResource(R.drawable.web_plus),addLabel?:"Add")
                    }
                }
            }
        }
    }
}

@Composable
fun SortGlyph(){
    Icon(painterResource(R.drawable.web_sort),"Sort",Modifier.size(25.dp),tint=Foreground)
}

@Composable
internal fun DeckIconOption(label:String,checked:Boolean,outline:Int,filled:Int,toggle:(Boolean)->Unit){
    Row(Modifier.fillMaxWidth().toggleable(checked,role=Role.Checkbox,onValueChange=toggle).heightIn(min=48.dp),
        verticalAlignment=Alignment.CenterVertically){
        Icon(painterResource(if(checked)filled else outline),null,Modifier.width(44.dp).height(24.dp),
            tint=if(checked)Gold else Foreground)
        Text(label,Modifier.padding(start=10.dp))
    }
}

@Composable
fun ProxyIcon(modifier:Modifier=Modifier){
    Icon(painterResource(R.drawable.web_proxy),"Proxy",modifier.size(18.dp),tint=Gold)
}
