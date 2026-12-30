package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

private val matShape=RoundedCornerShape(14.dp)

@Composable
internal fun PracticeTable(
    game:PlayGame,rows:Map<String,OracleRow>,zone:PlayZone?,inspect:(Int)->Unit,browse:(PlayZone?)->Unit,
    createToken:()->Unit,exit:()->Unit,restart:()->Unit,canUndo:Boolean,undo:()->Unit,change:(PlayGame)->Unit
){
    var pending by remember{mutableStateOf<PlayCard?>(null)}
    var feedback by remember{mutableStateOf("")}
    LaunchedEffect(feedback){if(feedback.isNotEmpty()){delay(2200);feedback=""}}
    fun apply(next:PlayGame,message:String=""){
        feedback=message
        browse(null)
        change(next)
    }
    val drop by rememberUpdatedState<(PlayCard,PlayZone?)->Unit>{piece,target->
        when{
            target==null || !piece.canMoveTo(target)->feedback="Move cancelled"
            target==PlayZone.Library && !piece.token->pending=piece
            else->apply(game.move(piece.id,target),if(piece.token)"Token removed" else target.label+" · "+piece.card.name)
        }
    }
    val drag=remember{PlayDrag{piece,target->drop(piece,target)}}
    val library=game[PlayZone.Library]
    @Composable fun actions(modifier:Modifier){
        Row(modifier,horizontalArrangement=Arrangement.spacedBy(8.dp)){
            OutlinedButton(onClick={apply(game.draw())},Modifier.weight(1f),enabled=library.isNotEmpty(),
                contentPadding=PaddingValues(6.dp)){Text("Draw")}
            Button(onClick={apply(game.nextTurn())},Modifier.weight(1.35f),colors=goldButtonColors(),
                contentPadding=PaddingValues(6.dp)){Text("Next turn")}
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize()){
        val wide=maxWidth>=520.dp && maxHeight<600.dp
        val compact=if(wide)maxWidth<600.dp else maxWidth<370.dp
        val icon=Modifier.size(if(compact)36.dp else 44.dp)
        Column(Modifier.fillMaxSize(),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                IconButton(onClick=exit,modifier=icon){Icon(Icons.AutoMirrored.Filled.ArrowBack,"Back")}
                Text("Turn "+game.turn,Modifier.weight(1f),fontSize=if(compact)14.sp else 16.sp,
                    fontWeight=FontWeight.Bold,maxLines=1)
                Stepper(game.life,life=true,compact=compact){change(game.copy(life=game.life+it))}
                IconButton(onClick=createToken,modifier=icon){Icon(painterResource(R.drawable.binder_token),"Create token",tint=AccentText)}
                IconButton(onClick={browse(null);feedback="";undo()},enabled=canUndo,modifier=icon){
                    Icon(painterResource(R.drawable.life_undo),"Undo")
                }
                IconButton(onClick=restart,modifier=icon){Icon(Icons.Default.Refresh,"Reset")}
                if(wide)actions(Modifier.width(180.dp))
            }
            Row(Modifier.weight(1f),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                if(wide)PileBar(game,zone,drag,true,browse)
                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(6.dp)){
                    if(!wide)PileBar(game,zone,drag,false,browse)
                    BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()){
                        val height=(maxHeight*.39f).coerceIn(98.dp,174.dp)
                        Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
                            Box(Modifier.weight(1f)){
                                if(zone==null)Battlefield(game,rows,drag,feedback,inspect,change)
                                else key(zone){PileBrowser(zone,game,rows,drag,{browse(null)},inspect,{apply(it)})}
                            }
                            HandArea(game,rows,drag,height,inspect,{browse(PlayZone.Command)}){apply(it)}
                        }
                    }
                }
            }
            if(!wide)actions(Modifier.fillMaxWidth())
        }
        DragPreview(drag,rows)
    }
    pending?.let{piece->
        SheetDialog(onDismissRequest={pending=null},title={Text("Put in library")},text={
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
                verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(piece.card.name,color=Mint,fontWeight=FontWeight.SemiBold)
                for(placement in LibraryPlacement.entries)OutlinedButton(onClick={
                    pending=null
                    apply(game.putInLibrary(piece.id,placement),placement.label+" · "+piece.card.name)
                },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(placement.label)}
            }
        })
    }
}

@Composable
private fun PileBar(game:PlayGame,selected:PlayZone?,drag:PlayDrag,vertical:Boolean,browse:(PlayZone?)->Unit){
    val piles=listOf(PlayZone.Library,PlayZone.Graveyard,PlayZone.Exile)+
        listOfNotNull(PlayZone.Companion.takeIf{game[it].isNotEmpty()})
    @Composable fun pile(target:PlayZone,modifier:Modifier){
        val cards=game[target]
        val source=game.topCard(target)
        val selectedHere=target==selected
        val library=target==PlayZone.Library
        val label=target.label+" · "+cards.size
        val color=when(target){
            PlayZone.Library->AccentText
            PlayZone.Graveyard->Muted
            PlayZone.Exile->Gold
            else->Mint
        }
        fun open(){browse(if(selectedHere)null else target)}
        val action=if(source==null)Modifier else Modifier.playPiece(drag,source,hidden=library,tap=::open)
        Column(modifier.clip(matShape).background(if(selectedHere)color.copy(.19f) else Glass)
            .playTarget(drag,target).then(action).padding(horizontal=3.dp,vertical=5.dp),
            horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){
            Text(label,color=color,fontSize=12.sp,lineHeight=15.sp,fontWeight=FontWeight.Bold,
                textAlign=TextAlign.Center,maxLines=2)
            Text(when{
                source==null->"Empty"
                library->"Top card"
                else->source.card.name
            },color=Muted,fontSize=11.sp,lineHeight=15.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
        }
    }
    if(vertical)Column(Modifier.width(112.dp).fillMaxHeight(),verticalArrangement=Arrangement.spacedBy(6.dp)){
        for(target in piles)pile(target,Modifier.fillMaxWidth().weight(1f))
    }else Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(5.dp)){
        for(target in piles)pile(target,Modifier.weight(1f).fillMaxHeight().heightIn(min=50.dp))
    }
}

@Composable
private fun HandArea(game:PlayGame,rows:Map<String,OracleRow>,drag:PlayDrag,height:Dp,
                     inspect:(Int)->Unit,command:()->Unit,change:(PlayGame)->Unit){
    val hand=game[PlayZone.Hand]
    val commanders=game[PlayZone.Command]
    val handScroll=rememberLazyListState()
    var previousHandSize by remember{mutableIntStateOf(hand.size)}
    LaunchedEffect(hand.size){
        val grew=hand.size>previousHandSize
        previousHandSize=hand.size
        if(grew)handScroll.animateScrollToItem(hand.lastIndex)
    }
    BoxWithConstraints(Modifier.fillMaxWidth().height(height)){
        val compact=height<126.dp
        val width=((height-(if(compact)28.dp else 50.dp))*.715f).coerceIn(44.dp,86.dp)
        val commandWidth=(width*commanders.size+14.dp).coerceAtLeast(108.dp).coerceAtMost(maxWidth*.5f)
        @Composable fun piece(card:PlayCard,modifier:Modifier,scroll:Boolean=false){
            PracticeTile(card,rows,modifier,compact=compact,drag=drag,pan=if(scroll)handScroll else null,holdLabel="Play card",
                hold={change(game.move(card.id,PlayZone.Field))}){inspect(card.id)}
        }
        Row(Modifier.fillMaxSize(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
            if(game.cards.any{it.home==PlayZone.Command}){
                Column(Modifier.width(commandWidth).fillMaxHeight().background(Mint.copy(.09f),matShape)
                    .playTarget(drag,PlayZone.Command).padding(5.dp),horizontalAlignment=Alignment.CenterHorizontally){
                    Text("Command zone · "+commanders.size,Modifier.clickable(enabled=commanders.isNotEmpty(),onClick=command),
                        color=Mint,fontSize=11.sp,lineHeight=16.sp,fontWeight=FontWeight.Bold,maxLines=1)
                    Row(Modifier.weight(1f),horizontalArrangement=Arrangement.spacedBy(4.dp),
                        verticalAlignment=Alignment.CenterVertically){
                        if(commanders.isEmpty())Text("Return here",color=Muted,fontSize=11.sp)
                        for(card in commanders)piece(card,Modifier.width(minOf(width,(commandWidth-14.dp)/commanders.size)))
                    }
                }
            }
            Column(Modifier.weight(1f).fillMaxHeight().background(Glass,matShape).playTarget(drag,PlayZone.Hand).padding(5.dp)){
                Text("Hand · "+hand.size,Modifier.padding(start=3.dp),fontSize=12.sp,lineHeight=16.sp,fontWeight=FontWeight.Bold)
                if(hand.isEmpty())Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){
                    Text("Drag a card here",color=Muted,fontSize=13.sp)
                }else LazyRow(Modifier.fillMaxSize(),state=handScroll,horizontalArrangement=Arrangement.spacedBy(5.dp),
                    verticalAlignment=Alignment.CenterVertically){
                    items(hand,key={it.id}){card->piece(card,Modifier.width(width),true)}
                }
            }
        }
    }
}

// Sideways browsing leaves vertical gestures free for moving cards between zones.
@Composable
private fun TableCards(cards:List<PlayCard>,rows:Map<String,OracleRow>,drag:PlayDrag,
                       inspect:(Int)->Unit,click:(Int)->Unit){
    BoxWithConstraints(Modifier.fillMaxSize()){
        val compact=maxHeight<114.dp
        val maxLines=(maxHeight/140.dp).toInt().coerceAtLeast(1)
        val cellHeight=(maxHeight+6.dp)/maxLines-6.dp
        val maxWidthPerCard=minOf(100.dp,(maxWidth-12.dp)/3)
        val width=((cellHeight-(if(compact)2.dp else 24.dp))*.715f).coerceIn(42.dp,maxWidthPerCard.coerceAtLeast(42.dp))
        val columns=((maxWidth+6.dp)/(width+6.dp)).toInt().coerceAtLeast(1)
        val lines=minOf(maxLines,(cards.size+columns-1)/columns).coerceAtLeast(1)
        val scroll=rememberLazyGridState()
        var previousSize by remember{mutableIntStateOf(cards.size)}
        LaunchedEffect(cards.size){
            val grew=cards.size>previousSize
            previousSize=cards.size
            if(grew)scroll.animateScrollToItem(cards.lastIndex)
        }
        LazyHorizontalGrid(GridCells.Fixed(lines),Modifier.fillMaxSize(),state=scroll,
            horizontalArrangement=Arrangement.spacedBy(6.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            items(cards,key={it.id}){piece->
                Box(Modifier.width(width),contentAlignment=Alignment.TopCenter){
                    PracticeTile(piece,rows,compact=compact,drag=drag,pan=scroll,hold={inspect(piece.id)}){click(piece.id)}
                }
            }
        }
    }
}

@Composable
private fun Battlefield(game:PlayGame,rows:Map<String,OracleRow>,drag:PlayDrag,feedback:String,
                        inspect:(Int)->Unit,change:(PlayGame)->Unit){
    val (lands,others)=game[PlayZone.Field].partition{rows[it.card.name.lowercase()]?.land()==true && !it.token}
    Column(Modifier.fillMaxSize().background(Glass,matShape).playTarget(drag,PlayZone.Field).padding(8.dp)){
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
            Text("Battlefield",fontWeight=FontWeight.Bold,fontSize=14.sp)
            Text(feedback.ifEmpty{if(game[PlayZone.Field].isEmpty())"" else "Tap to rotate · Hold for options"},Modifier.weight(1f)
                .semantics{liveRegion=LiveRegionMode.Polite},textAlign=TextAlign.End,
                fontSize=11.sp,lineHeight=15.sp,color=if(feedback.isEmpty())Muted else Mint,maxLines=1,overflow=TextOverflow.Ellipsis)
        }
        BoxWithConstraints(Modifier.weight(1f).padding(top=4.dp).fillMaxWidth()){
            @Composable fun spread(group:List<PlayCard>){
                TableCards(group,rows,drag,inspect){change(game.tap(it))}
            }
            if(others.isEmpty() && lands.isEmpty())Column(Modifier.align(Alignment.Center),horizontalAlignment=Alignment.CenterHorizontally){
                Icon(painterResource(R.drawable.deck_play_test),null,Modifier.size(32.dp),tint=AccentText)
                Text("Drag cards between zones",fontWeight=FontWeight.SemiBold,fontSize=14.sp)
                Text("Tap for options or hold to play.",color=Muted,fontSize=12.sp,lineHeight=16.sp)
                Text("Pause before dragging sideways.",color=Muted,fontSize=12.sp,lineHeight=16.sp)
            }else if(maxHeight>=240.dp && lands.isNotEmpty() && others.isNotEmpty()){
                Column{
                    Box(Modifier.weight(1f)){spread(others)}
                    HorizontalDivider(color=Foreground.copy(.15f))
                    Box(Modifier.weight(1f)){spread(lands)}
                }
            }else spread(others+lands)
        }
    }
}

@Composable
private fun PileBrowser(zone:PlayZone,game:PlayGame,rows:Map<String,OracleRow>,drag:PlayDrag,
                        close:()->Unit,inspect:(Int)->Unit,change:(PlayGame)->Unit){
    val library=zone==PlayZone.Library
    val cards=game[zone]
    var search by remember{mutableStateOf(false)}
    var term by remember{mutableStateOf("")}
    val focus=LocalFocusManager.current
    val narrow=androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp<400
    Column(Modifier.fillMaxSize().background(Glass,matShape).padding(6.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
        Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(4.dp)){
            Row(Modifier.clip(matShape).background(Accent.copy(.12f)).playTarget(drag,PlayZone.Field)
                .clickable(onClick=close).heightIn(min=44.dp).padding(horizontal=8.dp),
                verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(5.dp)){
                Icon(Icons.AutoMirrored.Filled.ArrowBack,null,Modifier.size(17.dp),tint=AccentText)
                Text("Battlefield",fontSize=13.sp,color=AccentText,fontWeight=FontWeight.Bold)
            }
            if(!library)Text(zone.label,Modifier.padding(start=8.dp),color=Mint,fontWeight=FontWeight.Bold)
            else if(search){
                OutlinedTextField(term,{term=it},Modifier.weight(1f),singleLine=true,
                    placeholder={Text("Find a card",fontSize=13.sp)},keyboardOptions=KeyboardOptions(imeAction=ImeAction.Done),
                    keyboardActions=KeyboardActions(onDone={focus.clearFocus()}),
                    trailingIcon={IconButton(onClick={search=false;term=""}){Icon(Icons.Default.Close,"Close search")}})
            }else{
                Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()),verticalAlignment=Alignment.CenterVertically){
                    TextButton(onClick={change(game.shuffle())},contentPadding=PaddingValues(5.dp)){Text("Shuffle",fontSize=13.sp)}
                    TextButton(onClick={cards.firstOrNull()?.let{change(game.move(it.id,PlayZone.Graveyard))}},
                        contentPadding=PaddingValues(5.dp)){Text("Mill one",fontSize=13.sp)}
                }
                if(narrow)IconButton(onClick={search=true}){Icon(Icons.Default.Search,"Search library",tint=AccentText)}
                else TextButton(onClick={search=true}){
                    Icon(Icons.Default.Search,null,Modifier.size(18.dp))
                    Text("Search library",Modifier.padding(start=5.dp),fontSize=13.sp)
                }
            }
        }
        if(library && !search){
            val top=cards.firstOrNull() ?: return@Column
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth(),contentAlignment=Alignment.Center){
                val compact=maxHeight<105.dp
                val hint=maxHeight>=196.dp
                val reserved=if(compact)2.dp else if(hint)58.dp else 24.dp
                val width=((maxHeight-reserved)*.715f).coerceIn(42.dp,190.dp)
                Column(horizontalAlignment=Alignment.CenterHorizontally){
                    PracticeTile(top,rows,Modifier.width(width),compact=compact,drag=drag,hold={inspect(top.id)}){inspect(top.id)}
                    if(hint)Text("Drag the top card or tap for options",Modifier.padding(top=6.dp),fontSize=12.sp,color=Muted)
                }
            }
            return@Column
        }
        val visible=when{
            !library->cards.asReversed()
            else->cards.filter{it.card.name.contains(term.trim(),true)}
        }
        if(visible.isEmpty())Text("No matching cards",color=Muted)
        else Box(Modifier.weight(1f).fillMaxWidth()){
            key(term){TableCards(visible,rows,drag,inspect,inspect)}
        }
    }
}
