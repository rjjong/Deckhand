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
import androidx.compose.ui.unit.sp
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
internal fun LayoutPreview(plan:SeatLayout,modifier:Modifier){
    Column(modifier,verticalArrangement=Arrangement.spacedBy(2.dp)){
        for(row in plan.rows)Row(Modifier.weight(1f),horizontalArrangement=Arrangement.spacedBy(2.dp)){
            for(i in row)Box(Modifier.weight(1f).fillMaxHeight().background(Color(seatColors[i]),RoundedCornerShape(4.dp)),
                contentAlignment=Alignment.Center){
                Text("▲",Modifier.rotate(plan.angles[i].toFloat()),fontSize=9.sp,lineHeight=10.sp,color=Color.White)
            }
        }
    }
}

@Composable
fun LifeTable(game:Match,scores:List<Score>,store:GameStore,poison:Boolean,damageEnabled:Boolean,auto:Boolean,flavor:Boolean,player:(Int,String)->Unit,rename:(Int)->Unit,show:(String)->Unit){
    var expanded by remember(game.started){mutableStateOf(false)}
    var focus by remember(game.started){mutableIntStateOf(-1)}
    BackHandler(focus>=0){focus=-1}
    val timed=game.turnSince>0
    val n=scores.size
    val plan=seatLayouts.firstOrNull{it.id==game.layout && it.angles.size==n}?:seatLayouts.first{it.angles.size==n}
    val rows=plan.rows.size
    val commander=game.format?.contains("Commander")==true && damageEnabled
    val out=defeatedSeats(scores,auto,poison,commander)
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
                    val active=timed && i==game.active
                    val base=Color(seatColors[i])
                    val defeated=i in out
                    val shape=if(plan.id=="4q"){
                        val cut=55.dp
                        CutCornerShape(if(i==3)cut else 0.dp,if(i==2)cut else 0.dp,if(i==0)cut else 0.dp,if(i==1)cut else 0.dp)
                    }else RoundedCornerShape(15.dp)
                    val shade by animateFloatAsState(if(focus>=0 && focus!=i).56f else 0f,tween(160),label="Seat shade")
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
                        val target=if(focus<0)i else focus
                        val kind=when{focus<0->"Life";focus==i->"Poison";else->"Commander"}
                        val taken=when(kind){
                            "Commander"->scores[target].damage[i]?:0
                            "Poison"->score.poison
                            else->score.life
                        }
                        var deltaShown by remember(focus){mutableIntStateOf(0)}
                        LaunchedEffect(taken,focus){delay(2500);deltaShown=0}
                        if(kind=="Life" || (kind=="Poison" && poison) || (kind=="Commander" && commander)){
                            Row(Modifier.matchParentSize()){
                                for(sign in listOf(-1,1)){
                                    fun change(step:Int){
                                        val amount=if(kind=="Life")step else maxOf(-taken,step)
                                        if(amount!=0){
                                            deltaShown+=amount
                                            store.change(TurnEvent(target,kind,amount,if(kind=="Commander")i else -1))
                                        }
                                    }
                                    Box(Modifier.weight(1f).fillMaxHeight()
                                        .semantics{contentDescription=game.names[i]+(if(sign>0)" gain " else " lose ")+kind.lowercase()}
                                        .combinedClickable(onClick={change(sign)},onLongClick={change(10*sign)})
                                        .padding(horizontal=if(sideways && rows<=2)24.dp else 16.dp),
                                        contentAlignment=if(sign<0)Alignment.CenterStart else Alignment.CenterEnd){
                                        Text(if(deltaShown*sign>0)"%+d".format(deltaShown) else if(sign<0)"−" else "+",
                                            fontSize=24.sp,color=Color.White.copy(.76f))
                                    }
                                }
                            }
                        }
                        Column(Modifier.fillMaxSize().padding(5.dp)
                        .then(if(rows%2==1 && row==rows/2)Modifier.padding(
                            top=if(sideways)24.dp else 0.dp,start=if(!sideways && i%2==1)22.dp else 0.dp,end=if(!sideways && i%2==0)22.dp else 0.dp) else Modifier),
                        horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){

                        if(focus==i){
                            FocusedSeat(game,i,score,store,poison,commander,{player(i,it)},{focus=-1})
                        }else if(focus>=0){
                            Text(game.names[i].uppercase(),color=Color.White,maxLines=1,fontSize=13.sp)
                            if(commander)Row(verticalAlignment=Alignment.CenterVertically){
                                Icon(painterResource(R.drawable.life_damage),null,Modifier.size(28.dp),tint=Color.White)
                                Text(" $taken",fontFamily=Cinzel,fontSize=38.sp,color=if(taken>=21)ButtonGold else Color.White)
                            }
                        }else{
                        val compact=if(sideways)this@BoxWithConstraints.maxWidth<355.dp else rowHeight<182.dp
                        if(defeated)Text(if(flavor)"Defeated · Out of mana" else "Defeated",fontSize=12.sp,color=ButtonGold)
                        score.room?.let{Text(it,color=Color.White,fontSize=11.sp,lineHeight=12.sp,maxLines=1)}
                        val size=when{compact && score.room!=null->32;compact->42;roomy->68;else->56}
                        Box(Modifier.weight(1f),contentAlignment=Alignment.Center){
                            Text(score.life.toString(),fontFamily=Cinzel,
                                fontSize=(if(abs(score.life)>=100)size*2/3 else size).sp,lineHeight=size.sp,
                                fontWeight=FontWeight.Bold,maxLines=1,color=Color.White)
                        }
                        val damage=score.damage.values.maxOrNull()?:0
                        if(poison || commander)Row(Modifier.clip(CircleShape).background(Color.Black.copy(.28f))
                            .border(.8.dp,Color.White.copy(.32f),CircleShape).clickable{focus=i}
                            .padding(horizontal=16.dp,vertical=if(compact)3.dp else 7.dp),
                            horizontalArrangement=Arrangement.spacedBy(14.dp),verticalAlignment=Alignment.CenterVertically){
                            if(poison)Text("Φ  ${score.poison}",color=if(score.poison>=10)ButtonGold else Color.White,
                                fontSize=17.sp,lineHeight=20.sp,fontWeight=FontWeight.Bold,modifier=Modifier.semantics{contentDescription="Poison ${score.poison}"})
                            if(commander){
                                val color=score.damageLeader()?.let{seatColors.getOrNull(it)}?.let{lerp(Color(it),Color.White,.42f)}?:Color.White
                                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(5.dp)){
                                    Icon(painterResource(R.drawable.life_damage),null,Modifier.size(20.dp),tint=color)
                                    Text("$damage",color=color,fontSize=17.sp,lineHeight=20.sp,fontWeight=FontWeight.Bold,
                                        modifier=Modifier.semantics{contentDescription="Commander damage $damage"})
                                }
                            }
                        }
                        val counts=game.counts(i)
                        @Composable fun chip(key:String,value:Int){
                            Row(Modifier.clip(CircleShape).background(Color.Black.copy(.25f))
                                .border(.7.dp,Color.White.copy(.35f),CircleShape)
                                .combinedClickable(onClick={store.play(game.counter(i,key,value+if(key=="Tax")2 else 1))},
                                    onLongClick={store.play(game.counter(i,key,0))})
                                .padding(horizontal=7.dp,vertical=5.dp),verticalAlignment=Alignment.CenterVertically){
                                CounterGlyph(key,Modifier.size(16.dp),ButtonGold)
                                Text("  $value",fontSize=12.sp,lineHeight=15.sp,color=Color.White)
                            }
                        }
                        Row(Modifier.fillMaxWidth().height(if(compact)34.dp else 42.dp),verticalAlignment=Alignment.CenterVertically){
                            Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()),verticalAlignment=Alignment.CenterVertically){
                                if(score.monarch)Icon(painterResource(R.drawable.life_crown),"Monarch",Modifier.size(20.dp),tint=ButtonGold)
                                if(score.initiative)Icon(painterResource(R.drawable.life_initiative),"Initiative",Modifier.size(20.dp),tint=ButtonGold)
                                counts["Tax"]?.let{chip("Tax",it)}
                            }
                            Text(game.names[i].uppercase(),Modifier.weight(1.25f)
                                .combinedClickable(onClick={focus=i},onLongClick={rename(i)},onLongClickLabel="Rename player")
                                .padding(vertical=7.dp),textAlign=androidx.compose.ui.text.style.TextAlign.Center,
                                maxLines=1,overflow=TextOverflow.Ellipsis,letterSpacing=1.sp,fontSize=12.sp,lineHeight=16.sp,
                                color=if(active)ButtonGold else Color.White)
                            Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(4.dp)){
                                counts.forEach{(key,value)->if(key!="Tax")chip(key,value)}
                            }
                        }
                        }
                        }
                    }
                }
            }
        }
        val size=if(timed && n<=4)88.dp else if(n>=5)64.dp else if(n==2)72.dp else 82.dp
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
                onLongClick={if(timed && !expanded)store.play(game.pass(System.currentTimeMillis(),out)) else show("End")},
                onLongClickLabel=if(timed)"Pass turn" else "End game")
            .semantics{contentDescription=if(expanded)"End game" else "Table menu"},contentAlignment=Alignment.Center){
            if(expanded)Text("×",fontSize=30.sp,color=Color.White)
            else if(timed){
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
                    Text("Turn ${game.turn}",color=ButtonGold,fontWeight=FontWeight.Bold,
                        fontSize=if(small)10.sp else 12.sp,lineHeight=14.sp,maxLines=1)
                    Text("%02d:%02d".format(seconds/60,seconds%60),color=Color.White.copy(.93f),
                        fontWeight=FontWeight.Bold,fontSize=(if(small)14 else if(seconds>=6000)17 else 21).sp,lineHeight=23.sp,maxLines=1)
                }
            }else Image(painterResource(R.drawable.deckhand),null,Modifier.fillMaxSize().padding(4.dp))
        }
    }
}

@Composable
private fun ColumnScope.FocusedSeat(game:Match,index:Int,score:Score,store:GameStore,poison:Boolean,commander:Boolean,
    open:(String)->Unit,done:()->Unit){
    val fade=remember{Animatable(0f)}
    LaunchedEffect(Unit){fade.animateTo(1f,tween(150))}
    var counters by remember{mutableStateOf(false)}
    var mana by remember{mutableStateOf(false)}
    Column(Modifier.weight(1f).fillMaxWidth().graphicsLayer{alpha=fade.value},
        horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){
        Text(game.names[index].uppercase(),color=Color.White,fontWeight=FontWeight.Bold,maxLines=1,fontSize=12.sp,lineHeight=14.sp)
        if(poison){
            Text("Φ  Poison",fontSize=12.sp,lineHeight=14.sp,color=Color.White)
            Text("${score.poison}",color=if(score.poison>=10)ButtonGold else Color.White,fontSize=32.sp,lineHeight=36.sp,fontFamily=Cinzel)
        }else if(commander)Text("Tap another player to count damage.",color=Color.White,fontSize=12.sp)
    }
    AnimatedVisibility(counters,modifier=Modifier.align(Alignment.End),enter=fadeIn()+expandHorizontally(expandFrom=Alignment.End),exit=fadeOut()+shrinkHorizontally(shrinkTowards=Alignment.End)){
        val options=if(mana)listOf("W","U","B","R","G","C") else listOf("Tax","Mana","Storm","Energy","XP")
        Row(Modifier.height(43.dp).horizontalScroll(rememberScrollState()),
            horizontalArrangement=Arrangement.spacedBy(5.dp),verticalAlignment=Alignment.CenterVertically){
            if(mana)SeatButton("Back to counters",false,{mana=false}){
                Text("‹",color=it,fontSize=23.sp,lineHeight=24.sp)
            }
            options.forEach{key->
                val counts=game.counts(index)
                val on=if(key=="Mana")counts.keys.any{it.length==1 && it in "WUBRGC"} else key in counts
                SeatButton(when(key){"Tax"->"Commander tax";"XP"->"Experience";else->key},on,{
                    if(key=="Mana")mana=true else store.play(game.counter(index,key,if(on)null else 0))
                }){CounterGlyph(key,Modifier.size(22.dp),it)}
            }
        }
    }
    BoxWithConstraints(Modifier.fillMaxWidth().height(44.dp).graphicsLayer{alpha=fade.value},contentAlignment=Alignment.Center){
        val buttonSize=minOf(37.dp,(maxWidth-54.dp)/4)
        Row(Modifier.align(Alignment.CenterStart),horizontalArrangement=Arrangement.spacedBy(4.dp)){
            SeatButton("Monarch",score.monarch,{store.change(TurnEvent(index,"Monarch",if(score.monarch)-1 else 1))},buttonSize){
                Icon(painterResource(R.drawable.life_crown),null,Modifier.size(23.dp),tint=it)
            }
            SeatButton("Dungeon",score.initiative || score.room!=null,{open("Dungeon")},buttonSize){
                Icon(painterResource(R.drawable.life_dungeon),null,Modifier.size(21.dp),tint=it)
            }
        }
        SeatButton("Done",false,done,43.dp){
            Text("Done",fontWeight=FontWeight.Bold,fontSize=12.sp,color=it,maxLines=1)
        }
        Box(Modifier.align(Alignment.CenterEnd)){
            SeatButton("Player counters",counters,{counters=!counters;mana=false},buttonSize){
                Icon(painterResource(R.drawable.life_hash),null,Modifier.size(21.dp),tint=it)
            }
        }
    }
}

@Composable
private fun SeatButton(label:String,on:Boolean,click:()->Unit,size:androidx.compose.ui.unit.Dp=37.dp,content:@Composable (Color)->Unit){
    val tint=if(on)ButtonGold else Color.White
    Box(Modifier.size(size).clip(CircleShape).border(if(on)2.dp else 1.dp,tint.copy(if(on)1f else .65f),CircleShape)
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
