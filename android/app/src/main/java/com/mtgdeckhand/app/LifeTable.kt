package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.input.pointer.pointerInput
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlin.math.*

internal val seatColors=listOf(0xff865924,0xff78303c,0xff404c7b,0xff245d4c,0xff613967,0xff295575,0xff8a4023,0xff385538)

internal fun nearestTurnAngle(previous:Float,target:Float):Float{
    val delta=((target-previous)%360f+540f)%360f-180f
    return previous+if(delta == -180f)180f else delta
}

internal data class SeatLayout(val id:String,val widths:List<Int>,val angles:List<Int>){
    val rows=widths.mapIndexed{index,width->val first=widths.take(index).sum();first until first+width}
}
internal val seatLayouts=listOf(
    SeatLayout("2f",listOf(1,1),listOf(180,0)),
    SeatLayout("3t",listOf(2,1),listOf(90,-90,0)),
    SeatLayout("4q",listOf(2,2),listOf(90,-90,90,-90)),
    SeatLayout("4m",listOf(1,2,1),listOf(180,90,-90,0)),
    SeatLayout("5q",listOf(2,2,1),listOf(90,-90,90,-90,0)),
    SeatLayout("6q",listOf(2,2,2),listOf(90,-90,90,-90,90,-90)),
    SeatLayout("6e",listOf(2,2,2),listOf(180,180,90,-90,0,0)),
    SeatLayout("6m",listOf(1,2,2,1),listOf(180,90,-90,90,-90,0)),
    SeatLayout("7q",listOf(2,2,2,1),listOf(90,-90,90,-90,90,-90,0)),
    SeatLayout("7m",listOf(1,2,2,2),listOf(180,90,-90,90,-90,90,-90)),
    SeatLayout("8q",listOf(2,2,2,2),listOf(90,-90,90,-90,90,-90,90,-90)),
    SeatLayout("8e",listOf(2,2,2,2),listOf(180,180,90,-90,90,-90,0,0))
)
@Composable
internal fun LayoutPreview(plan:SeatLayout,start:Int){
    val size=when(plan.rows.size){2->16;3->14;else->12}
    // Scale like the table image so large system fonts cannot clip a rotated total.
    val textSize=with(androidx.compose.ui.platform.LocalDensity.current){size.dp.toSp()}
    Column(Modifier.widthIn(max=66.dp).fillMaxWidth().aspectRatio(9f/19f)
        .clip(RoundedCornerShape(9.dp)).background(Color.Black.copy(.35f)).padding(2.dp)
        .clearAndSetSemantics{contentDescription="$start starting life"},
        verticalArrangement=Arrangement.spacedBy(2.dp)){
        for(row in plan.rows)Row(Modifier.weight(1f),horizontalArrangement=Arrangement.spacedBy(2.dp)){
            for(i in row){
                val base=Color(seatColors[i])
                Box(Modifier.weight(1f).fillMaxHeight().background(
                    Brush.linearGradient(listOf(base,lerp(base,Color.Black,.42f))),RoundedCornerShape(4.dp)),
                    contentAlignment=Alignment.Center){
                    Text(start.toString(),Modifier.rotate(plan.angles[i].toFloat()),fontFamily=Cinzel,
                        fontWeight=FontWeight.Bold,fontSize=textSize,lineHeight=textSize,maxLines=1,color=Color.White)
                }
            }
        }
    }
}

@Composable
fun LifeTable(game:Match,scores:List<Score>,store:GameStore,poison:Boolean,damageEnabled:Boolean,auto:Boolean,player:(Int,String)->Unit,rename:(Int)->Unit,show:(String)->Unit,highlight:Int?,spinning:Boolean,blocked:Boolean=spinning,roundEvent:LimitedEvent?=null){
    var expanded by remember(game.started){mutableStateOf(false)}
    var focus by remember(game.started){mutableIntStateOf(-1)}
    BackHandler(focus>=0){focus=-1}
    var timerRight by androidx.compose.runtime.saveable.rememberSaveable(game.eventTable){mutableStateOf(false)}
    val timed=game.turnSince>0 && roundEvent==null
    val n=scores.size
    val plan=seatLayouts.firstOrNull{it.id==game.layout && it.angles.size==n}?:seatLayouts.first{it.angles.size==n}
    val rows=plan.rows.size
    val damageLimit=if(damageEnabled)game.commanderDamageLimit else 0
    val commander=damageLimit>0
    val out=defeatedSeats(scores,auto,poison,damageLimit)
    val changes=remember(game.events,game.turn){game.lastChanges()}
    BackHandler(expanded){expanded=false}
    BoxWithConstraints(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){
        val rowHeight=maxOf(maxHeight/rows,148.dp)
        val narrow=maxWidth<410.dp
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())){
            for(row in 0 until rows)Row(Modifier.height(rowHeight).fillMaxWidth()){
                for(i in plan.rows[row]){
                    val angle=plan.angles[i]
                    val sideways=abs(angle)==90
                    val roomy=if(sideways)!narrow else rowHeight>220.dp
                    val score=scores[i]
                    val active=if(spinning)highlight==i else timed && i==game.active
                    val base=Color(seatColors[i])
                    val defeated=i in out
                    val shape=if(plan.id=="4q"){
                        val cut=if(timed)68.dp else 58.dp
                        CutCornerShape(if(i==3)cut else 0.dp,if(i==2)cut else 0.dp,if(i==0)cut else 0.dp,if(i==1)cut else 0.dp)
                    }else RoundedCornerShape(15.dp)
                    val shade by animateFloatAsState(if(spinning && !active).45f else if(focus>=0 && focus!=i).56f else 0f,tween(if(spinning)45 else 160),label="Seat shade")
                    Box(Modifier.weight(1f).fillMaxHeight().padding(3.dp).clip(shape)
                        .background(Brush.linearGradient(listOf(base,lerp(base,Color.Black,if(defeated).86f else .42f))))
                        .background(Color.Black.copy(shade))
                        .then(if(active)Modifier.border(3.dp,ButtonGold,shape) else Modifier)
                        .then(when{
                            angle==180->Modifier.rotate(180f)
                            sideways->Modifier.layout{measurable,bounds->
                                val w=bounds.maxWidth
                                val h=bounds.maxHeight
                                val seat=measurable.measure(Constraints.fixed(h,w))
                                layout(w,h){seat.placeWithLayer((w-h)/2,(h-w)/2){rotationZ=angle.toFloat()}}
                            }
                            else->Modifier
                        })){
                        val compact=if(sideways)this@BoxWithConstraints.maxWidth<355.dp else rowHeight<182.dp
                        val size=when{compact->46;roomy->72;else->60}
                        val barHeight=if(compact)39.dp else 46.dp
                        val footerHeight=if(compact)38.dp else 46.dp
                        val target=if(focus<0)i else focus
                        val kind=when{focus<0->"Life";focus==i->"Poison";else->"Commander"}
                        val taken=when(kind){
                            "Commander"->scores[target].damage[i]?:0
                            "Poison"->score.poison
                            else->score.life
                        }
                        val field=ScoreTarget(target,kind,if(kind=="Commander")i else -1)
                        val streak=changes[field]
                        if(kind=="Life" || (kind=="Poison" && poison) || (kind=="Commander" && commander)){
                            Row(Modifier.matchParentSize()){
                                for(sign in listOf(-1,1)){
                                    Box(Modifier.weight(1f).fillMaxHeight()
                                        .semantics{contentDescription=game.names[i]+(if(sign>0)" gain " else " lose ")+kind.lowercase()}
                                        .then(if(blocked || expanded)Modifier else Modifier.repeatScore(
                                            store,game.started,game.turn,field,sign))
                                        .padding(horizontal=if(sideways && rows<=2)24.dp else 16.dp),
                                        contentAlignment=if(sign<0)Alignment.CenterStart else Alignment.CenterEnd){
                                        ScoreChange(sign,streak?.takeIf{it.amount.sign==sign},compact)
                                    }
                                }
                            }
                        }
                        Column(Modifier.fillMaxSize().padding(5.dp)
                        .then(if(rows%2==1 && row==rows/2)Modifier.padding(
                            top=if(sideways)24.dp else 0.dp,start=if(!sideways && i%2==1)22.dp else 0.dp,end=if(!sideways && i%2==0)22.dp else 0.dp) else Modifier),
                        horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){

                        @Composable fun seatName(){
                            Text(game.names[i].uppercase(),Modifier.fillMaxWidth(.385f)
                                .combinedClickable(onClick={focus=if(focus==i)-1 else i},onLongClick={rename(i)},onLongClickLabel="Rename player")
                                .padding(vertical=7.dp),textAlign=androidx.compose.ui.text.style.TextAlign.Center,
                                textDecoration=if(defeated)androidx.compose.ui.text.style.TextDecoration.LineThrough else null,
                                maxLines=1,overflow=TextOverflow.Ellipsis,letterSpacing=1.sp,fontSize=12.sp,lineHeight=16.sp,
                                color=if(active)AccentOnDark else Color.White)
                        }
                        if(focus==i){
                            FocusedSeat(game,i,score,store,poison,commander,size,barHeight,footerHeight,plan.id=="4q",
                                {player(i,it)},{focus=-1}){seatName()}
                        }else if(focus>=0){
                            Box(Modifier.weight(1f),contentAlignment=Alignment.Center){
                                if(commander)SeatTotal(taken,size,"Commander",taken>=damageLimit)
                            }
                        }else{
                            score.room?.let{Text(it,color=Color.White,fontSize=11.sp,lineHeight=12.sp,maxLines=1)}
                            Box(Modifier.weight(1f),contentAlignment=Alignment.Center){
                                SeatTotal(score.life,size,"Life",false,Modifier.clip(RoundedCornerShape(14.dp))
                                    .clickable(onClickLabel="More options for ${game.names[i]}"){focus=i}
                                    .padding(horizontal=10.dp))
                            }
                            val damage=score.damage.values.maxOrNull()?:0
                            if(poison || commander)Row(Modifier.height(barHeight).clip(CircleShape).background(Color.Black.copy(.48f))
                                .border(1.dp,Color.White.copy(.35f),CircleShape).clickable{focus=i}
                                .padding(horizontal=if(compact)12.dp else 18.dp),
                                horizontalArrangement=Arrangement.spacedBy(14.dp),verticalAlignment=Alignment.CenterVertically){
                                if(poison)Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(5.dp)){
                                    val tint=if(score.poison>=10)ButtonGold else Color.White
                                    PoisonGlyph(21.dp,tint)
                                    Text("${score.poison}",color=tint,fontSize=20.sp,lineHeight=23.sp,fontWeight=FontWeight.Bold,
                                        modifier=Modifier.semantics{contentDescription="Poison ${score.poison}"})
                                }
                                if(commander){
                                    val color=score.damageLeader()?.let{seatColors.getOrNull(it)}?.let{lerp(Color(it),Color.White,.42f)}?:Color.White
                                    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(5.dp)){
                                        Icon(painterResource(R.drawable.life_damage),null,Modifier.size(23.dp),tint=color)
                                        Text("$damage",color=color,fontSize=20.sp,lineHeight=23.sp,fontWeight=FontWeight.Bold,
                                            modifier=Modifier.semantics{contentDescription="Commander damage $damage"})
                                    }
                                }
                            }
                        }
                        val counts=game.counts(i)
                        @Composable fun chip(key:String,value:Int){
                            Row(Modifier.clip(CircleShape).background(Color.Black.copy(.5f))
                                .border(.7.dp,Color.White.copy(.35f),CircleShape)
                                .combinedClickable(onClick={store.update(game.started){current->
                                    val count=current.counts(i)[key] ?: return@update current
                                    current.counter(i,key,count+if(key=="Tax")2 else 1)
                                }},onLongClick={store.update(game.started){it.counter(i,key,0)}})
                                .height(if(compact)32.dp else 38.dp).padding(horizontal=8.dp),verticalAlignment=Alignment.CenterVertically){
                                CounterGlyph(key,Modifier.size(19.dp),ButtonGold)
                                Text(" $value",fontSize=15.sp,lineHeight=18.sp,color=Color.White)
                            }
                        }
                        if(focus!=i)Row(Modifier.fillMaxWidth().height(footerHeight),verticalAlignment=Alignment.CenterVertically){
                            Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()),verticalAlignment=Alignment.CenterVertically){
                                if(focus<0 && score.monarch)Icon(painterResource(R.drawable.life_crown),"Monarch",Modifier.size(20.dp),tint=ButtonGold)
                                if(focus<0 && score.initiative)Icon(painterResource(R.drawable.life_initiative),"Initiative",Modifier.size(20.dp),tint=ButtonGold)
                                if(focus<0)counts["Tax"]?.let{chip("Tax",it)}
                            }
                            seatName()
                            Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(4.dp)){
                                if(focus<0)counts.forEach{(key,value)->if(key!="Tax")chip(key,value)}
                            }
                        }
                        }
                    }
                }
            }
        }
        val size=if((timed || roundEvent!=null) && n<=4)88.dp else if(n>=5)64.dp else if(n==2)72.dp else 82.dp
        val width=(minOf(maxWidth,maxHeight)*.27f).coerceIn(88.dp,106.dp)
        val radius=size/2+width*.15451f+28.dp
        AnimatedVisibility(expanded,enter=fadeIn(),exit=fadeOut()){
            Box(Modifier.fillMaxSize().background(Color.Black.copy(.66f)).clickable{expanded=false})
        }
        val progress by animateFloatAsState(if(expanded)1f else 0f,tween(200),label="Table menu")
        if(progress>0f)listOf("Settings","Restart","Judge","Dice","History").forEachIndexed{i,label->
            val angle=-108+i*72
            val rad=Math.toRadians(angle.toDouble())
            val tilt=if(angle+72>90)angle-108 else angle+72
            val icon=listOf(R.drawable.web_settings,R.drawable.web_history,R.drawable.web_gavel,R.drawable.web_dice,R.drawable.web_list)[i]
            Surface(onClick={expanded=false;show(if(label=="History")"Timeline" else label)},
                modifier=Modifier.offset(radius*(cos(rad)*progress).toFloat(),radius*(sin(rad)*progress).toFloat())
                    .graphicsLayer{rotationZ=tilt.toFloat();alpha=progress;scaleX=progress;scaleY=progress}
                    .width(width).height(44.dp),shape=CircleShape,color=MaterialTheme.colorScheme.surfaceContainerHigh,border=BorderStroke(1.5.dp,Accent)){
                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(5.dp,Alignment.CenterHorizontally)){
                    Icon(painterResource(icon),null,Modifier.size(16.dp),tint=Foreground)
                    Text(label,fontWeight=FontWeight.Bold,fontSize=11.sp,maxLines=1,color=Foreground)
                }
            }
        }
        Box(Modifier.size(size).clip(CircleShape).background(Color.Black).border(2.5.dp,ButtonGold,CircleShape)
            .combinedClickable(onClick={if(expanded){expanded=false;show("End")}else {focus=-1;expanded=true}},
                onLongClick={if(roundEvent!=null && !expanded)timerRight=!timerRight else if(timed && !expanded)store.update(game.started){current->
                    current.pass(System.currentTimeMillis(),defeatedSeats(current.scores(),auto,poison,damageLimit))
                } else show("End")},
                onLongClickLabel=if(roundEvent!=null)"Rotate round timer" else if(timed)"Pass turn" else "End game")
            .semantics{
                contentDescription=when{
                    roundEvent!=null && expanded->"Return to round"
                    expanded->"End game"
                    roundEvent!=null->if(timerRight)"Round timer facing right" else "Round timer facing left"
                    else->"Table menu"
                }
            },contentAlignment=Alignment.Center){
            if(expanded)Text("×",fontSize=30.sp,color=Color.White)
            else if(roundEvent!=null){
                val angle by animateFloatAsState(if(timerRight)-90f else 90f,tween(220),label="Round timer")
                val remaining=eventRemaining(roundEvent,roundEvent.table?.extra?:0)
                Column(Modifier.rotate(angle),horizontalAlignment=Alignment.CenterHorizontally){
                    Text(if(roundEvent.remaining>0)"Paused" else "Round "+roundEvent.matches.size,fontSize=11.sp,color=AccentOnDark)
                    Text(if(remaining==0L)"Time" else eventTime(remaining),fontSize=19.sp,lineHeight=22.sp,
                        fontWeight=FontWeight.Bold,color=if(remaining<60000)Color(0xFFFF928A) else Color.White)
                }
            }
            else if(timed && !(spinning && store.opening==game.started)){
                var now by remember(game.turnSince){mutableLongStateOf(System.currentTimeMillis())}
                LaunchedEffect(game.turnSince){while(true){delay(1000);now=System.currentTimeMillis()}}
                val seconds=((now-game.turnSince)/1000).coerceAtLeast(0)
                val row=plan.rows.indexOfFirst{game.active in it}
                val x=if(plan.widths[row]==1)0 else if(plan.rows[row].first==game.active)-1 else 1
                val y=row*2+1-rows
                val angle=Math.toDegrees(atan2(-x.toDouble(),y.toDouble())).toFloat()
                var target by remember(game.started){mutableFloatStateOf(angle)}
                LaunchedEffect(angle){target=nearestTurnAngle(target,angle)}
                val tilt by animateFloatAsState(target,tween(240),label="Active seat")
                Image(painterResource(R.drawable.deckhand),null,Modifier.fillMaxSize().padding(3.dp).alpha(.42f))
                val small=n>=5
                Column(Modifier.rotate(tilt),horizontalAlignment=Alignment.CenterHorizontally){
                    Text("Turn ${game.turn}",color=AccentOnDark,fontWeight=FontWeight.Bold,
                        fontSize=if(small)10.sp else 12.sp,lineHeight=14.sp,maxLines=1)
                    Text("%02d:%02d".format(seconds/60,seconds%60),color=Color.White.copy(.93f),
                        fontWeight=FontWeight.Bold,fontSize=(if(small)14 else if(seconds>=6000)17 else 21).sp,lineHeight=23.sp,maxLines=1)
                }
            }else Image(painterResource(R.drawable.deckhand),null,Modifier.fillMaxSize().padding(4.dp))
        }
    }
}

@Composable
private fun PoisonGlyph(size:Dp,tint:Color){
    Canvas(Modifier.size(size)){
        val stroke=this.size.width*.09f
        drawCircle(tint,this.size.width*.31f,style=androidx.compose.ui.graphics.drawscope.Stroke(stroke))
        drawLine(tint,center.copy(y=stroke/2),center.copy(y=this.size.height-stroke/2),stroke,StrokeCap.Round)
    }
}

@Composable
private fun SeatTotal(value:Int,size:Int,kind:String,lethal:Boolean,modifier:Modifier=Modifier){
    val tint=if(lethal)ButtonGold else Color.White
    val scaled=if(abs(value)>=100)size*2/3 else size
    Row(modifier.semantics(mergeDescendants=true){contentDescription="$kind $value"},
        horizontalArrangement=Arrangement.spacedBy(7.dp),verticalAlignment=Alignment.CenterVertically){
        if(kind=="Poison")PoisonGlyph((scaled*.55f).dp,tint)
        if(kind=="Commander")Icon(painterResource(R.drawable.life_damage),null,Modifier.size((scaled*.55f).dp),tint=tint)
        Text(value.toString(),fontFamily=Cinzel,fontSize=scaled.sp,lineHeight=scaled.sp,
            fontWeight=FontWeight.Bold,maxLines=1,color=tint)
    }
}

@Composable
private fun ColumnScope.FocusedSeat(game:Match,index:Int,score:Score,store:GameStore,poison:Boolean,commander:Boolean,
    size:Int,barHeight:Dp,footerHeight:Dp,cutCorner:Boolean,open:(String)->Unit,done:()->Unit,name:@Composable ()->Unit){
    var counters by remember{mutableStateOf(false)}
    var mana by remember{mutableStateOf(false)}
    val fade=remember{Animatable(0f)}
    LaunchedEffect(Unit){fade.animateTo(1f,tween(150))}
    BackHandler(counters){if(mana)mana=false else counters=false}
    BoxWithConstraints(Modifier.weight(1f).fillMaxWidth().graphicsLayer{alpha=fade.value}){
        val gap=if(maxWidth<220.dp)3.dp else 6.dp
        val buttonSize=minOf(footerHeight,(maxWidth*.307f-gap)/2)
        Box(Modifier.fillMaxSize().padding(bottom=barHeight+footerHeight),contentAlignment=Alignment.Center){
            if(poison)SeatTotal(score.poison,size,"Poison",score.poison>=10)
            else if(commander)Text("Tap another player to count damage.",color=Color.White,fontSize=12.sp)
        }
        Box(Modifier.align(Alignment.BottomCenter).padding(bottom=footerHeight).size(110.dp,barHeight)
            .clip(CircleShape).background(ButtonGold).clickable(onClick=done),contentAlignment=Alignment.Center){
            Text("Done",fontWeight=FontWeight.Bold,fontSize=17.sp,color=Ink,maxLines=1)
        }
        Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(footerHeight),contentAlignment=Alignment.Center){
            name()
            Row(Modifier.align(Alignment.CenterStart),horizontalArrangement=Arrangement.spacedBy(gap)){
                SeatButton("Monarch",score.monarch,{store.update(game.started){
                    it.change(TurnEvent(index,"Monarch",if(it.scores()[index].monarch)-1 else 1))
                }},buttonSize){
                    Icon(painterResource(R.drawable.life_crown),null,Modifier.size(23.dp),tint=it)
                }
                SeatButton("Dungeon",score.initiative || score.room!=null,{open("Dungeon")},buttonSize){
                    Icon(painterResource(R.drawable.life_dungeon),null,Modifier.size(21.dp),tint=it)
                }
            }
            Box(Modifier.align(Alignment.CenterEnd)){
                SeatButton("Player counters",counters,{if(!counters)mana=false;counters=!counters},buttonSize){
                    Icon(painterResource(R.drawable.life_hash),null,Modifier.size(24.dp),tint=it)
                }
            }
        }
        // Animate a layer above the controls so opening the picker never reflows the score or name.
        val inset=footerHeight+4.dp
        // The clipped corner faces the timer after seat rotation. Keep the end buttons clear of it.
        val clearance=if(cutCorner)(inset+108.dp-maxHeight).coerceIn(0.dp,38.dp) else 0.dp
        val end=if(index==0 || index==3)clearance else 0.dp
        val choiceSize=((maxWidth-clearance-30.dp)/5).coerceIn(38.dp,44.dp)
        val origin=TransformOrigin(1f,1f)
        val grow=scaleIn(tween(225,easing=FastOutSlowInEasing),initialScale=.15f,transformOrigin=origin)
        val shrink=scaleOut(tween(155),targetScale=.15f,transformOrigin=origin)
        val distance=with(androidx.compose.ui.platform.LocalDensity.current){(barHeight/2+4.dp).roundToPx()}
        val shift=with(androidx.compose.ui.platform.LocalDensity.current){end.roundToPx()}-distance/2
        androidx.compose.animation.AnimatedVisibility(counters,modifier=Modifier.align(Alignment.BottomEnd)
            .padding(bottom=inset,start=clearance-end,end=end),
            enter=fadeIn(tween(130))+grow+slideIn(tween(225)){androidx.compose.ui.unit.IntOffset(shift,distance)},
            exit=fadeOut(tween(145))+shrink+slideOut(tween(155)){androidx.compose.ui.unit.IntOffset(shift,distance)}){
            val counts=game.counts(index)
            val options=if(mana)listOf("W","U","B","R","G","C") else listOf("Tax","Mana","Storm","Energy","XP")
            Row(Modifier.clip(CircleShape).background(Color(0xff111316))
                .border(1.dp,Color.White.copy(.34f),CircleShape).horizontalScroll(rememberScrollState()).padding(4.dp),
                horizontalArrangement=Arrangement.spacedBy(5.dp),verticalAlignment=Alignment.CenterVertically){
                if(mana)SeatButton("Back to counters",false,{mana=false},choiceSize){
                    Text("‹",color=it,fontSize=23.sp,lineHeight=24.sp)
                }
                options.forEach{key->
                    val on=if(key=="Mana")counts.keys.any{it.length==1 && it in "WUBRGC"} else key in counts
                    SeatButton(when(key){"Tax"->"Commander tax";"XP"->"Experience";else->key},on,{
                        if(key=="Mana")mana=true else store.update(game.started){
                            it.counter(index,key,if(key in it.counts(index))null else 0)
                        }
                    },choiceSize){CounterGlyph(key,Modifier.size(24.dp),it)}
                }
            }
        }
    }
}

@Composable
private fun SeatButton(label:String,on:Boolean,click:()->Unit,size:Dp,content:@Composable (Color)->Unit){
    val tint=if(on)ButtonGold else Color.White
    Box(Modifier.size(size).clip(CircleShape).background(if(on)Color(0xff493718) else Color.Black.copy(.52f)).border(if(on)2.dp else 1.dp,tint.copy(if(on)1f else .65f),CircleShape)
        .semantics{contentDescription=label;selected=on}.clickable(onClick=click),contentAlignment=Alignment.Center){
        content(tint)
    }
}

@Composable
private fun CounterGlyph(key:String,modifier:Modifier,tint:Color){
    val icon=when(key){
        "Tax"->R.drawable.life_tax
        "Storm"->R.drawable.life_storm
        "Energy"->R.drawable.life_energy
        "XP"->R.drawable.life_experience
        "Mana"->R.drawable.life_mana
        else->null
    }
    if(icon==null)ManaSymbol(key,modifier) else Icon(painterResource(icon),null,modifier,tint=tint)
}

@Composable
private fun ScoreChange(sign:Int,streak:ScoreStreak?,compact:Boolean){
    val symbol=if(sign<0)"−" else "+"
    // The deadline belongs to the tap. Opening a seat or restoring a game
    // must not give an old adjustment another full display interval.
    var expired by remember(streak){mutableStateOf(false)}
    if(streak==null || expired || streak.remainingMs(System.currentTimeMillis())==0L){
        Text(symbol,fontSize=24.sp,color=Color.White.copy(.76f))
        return
    }
    val amount=abs(streak.amount)
    val scale=remember(streak){Animatable(1f)}
    val opacity=remember(streak){Animatable(1f)}
    LaunchedEffect(streak){
        val remaining=streak.remainingMs(System.currentTimeMillis())
        if(remaining>SCORE_STREAK_MS-180)launch{
            scale.snapTo(.76f)
            scale.animateTo(1.13f,tween(85))
            scale.animateTo(1f,tween(100))
        }
        launch{
            delay((remaining-200).coerceAtLeast(0))
            opacity.animateTo(0f,tween(200))
        }
        // Don't depend on animation duration or the device's animator scale.
        delay(remaining)
        expired=true
    }
    val size=when{compact && amount>=10 || amount>=100->14;compact->17;else->21}
    Text("$symbol$amount",Modifier.graphicsLayer{
        scaleX=scale.value;scaleY=scale.value;alpha=opacity.value
    }.background(Color.Black.copy(.50f),CircleShape).padding(horizontal=6.dp,vertical=3.dp),
        color=if(sign<0)Color(0xffffaaaa) else Color(0xffa7ecb4),fontWeight=FontWeight.Bold,
        fontSize=size.sp,lineHeight=(size+3).sp,maxLines=1)
}

// A hold survives repaints, but ends when the visible score, turn or game switches.
private fun Modifier.repeatScore(store:GameStore,started:Long,turn:Int,field:ScoreTarget,sign:Int):Modifier {
    fun applyStep(step:Int)=store.update(started){
        if(it.turn==turn)it.adjust(field,step,System.currentTimeMillis()) else it
    }
    return semantics{
        onClick{applyStep(sign);true}
        onLongClick{applyStep(sign*10);true}
    }.pointerInput(started,turn,field,sign){
        detectTapGestures(onPress={
            coroutineScope{
                var repeated=false
                val repeat=launch{
                    delay(viewConfiguration.longPressTimeoutMillis)
                    repeated=true
                    while(true){
                        applyStep(sign*10)
                        delay(500)
                    }
                }
                val released=try{tryAwaitRelease()}finally{repeat.cancel()}
                if(released && !repeated)applyStep(sign)
            }
        })
    }
}
