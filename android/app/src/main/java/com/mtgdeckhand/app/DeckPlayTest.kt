package com.mtgdeckhand.app

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.gson.Gson

// Save just the current table across rotation. Undo history stays in memory.
private val gameSaver=Saver<PlayGame,String>(
    save={Gson().toJson(it)}, restore={Gson().fromJson(it,PlayGame::class.java)}
)

@Composable
internal fun DeckPlayTest(deck:Shelf, cards:List<Copy>, rows:Map<String,OracleRow>, close:()->Unit){
    var game by rememberSaveable(deck.id,stateSaver=gameSaver){mutableStateOf(PlayGame.start(deck,cards))}
    val history=remember{mutableStateListOf<PlayGame>()}
    var zone by remember{mutableStateOf<PlayZone?>(null)}
    var selected by remember{mutableStateOf<Int?>(null)}
    var addingToken by remember{mutableStateOf(false)}
    var restart by remember{mutableStateOf(false)}
    var leaving by remember{mutableStateOf(false)}
    fun update(next:PlayGame){
        if(next==game)return
        if(history.size>=50)history.removeAt(0)
        history.add(game)
        game=next
    }
    fun exit(){if(game.turn==0)close() else leaving=true}
    ToolPage("Play test",::exit,reset={restart=true},subtitle=deck.name,scrollable=false){
        when {
            game.cards.none{it.home==PlayZone.Library} -> Frame("No main deck cards"){
                Text("Add cards to the main deck to try an opening hand.",color=Muted)
            }
            game.turn==0 -> OpeningHand(game,rows,{selected=it}){
                game=it
            }
            else -> PracticeTable(game,rows,{selected=it},{zone=it},{addingToken=true},
                history.isNotEmpty(),{if(history.isNotEmpty())game=history.removeAt(history.lastIndex)},::update)
        }
    }
    zone?.let{current->
        ZoneBrowser(current,game,rows,{zone=null},{selected=it}){next->
            update(next)
            zone=null
        }
    }
    game.cards.find{it.id==selected}?.let{piece->
        PracticeCardMenu(piece,rows[piece.card.name.lowercase()],game,{selected=null},::update){next->
            update(next)
            selected=null
            zone=null
        }
    }
    if(addingToken){
        var name by remember{mutableStateOf("")}
        AlertDialog(onDismissRequest={addingToken=false},title={Text("Create token")},text={
            OutlinedTextField(name,{name=it.take(60)},singleLine=true,label={Text("Token name")},
                placeholder={Text("1/1 Soldier")})
        },confirmButton={
            TextButton(onClick={update(game.token(name));addingToken=false},enabled=name.isNotBlank()){Text("Create")}
        },dismissButton={TextButton(onClick={addingToken=false}){Text("Cancel")}})
    }
    if(restart || leaving){
        fun dismiss(){restart=false;leaving=false}
        AlertDialog(onDismissRequest=::dismiss,title={Text(if(restart)"Restart play test?" else "End play test?")},
            text={Text(if(restart)"Shuffle the deck and deal a new opening hand."
                else "This table will be discarded. Your deck and game log stay unchanged.")},
            confirmButton={TextButton(onClick={
                if(restart){
                    history.clear()
                    game=PlayGame.start(deck,cards)
                    dismiss()
                }else close()
            }){Text(if(restart)"Restart" else "End test")}},
            dismissButton={TextButton(onClick=::dismiss){Text("Cancel")}})
    }
}

@Composable
private fun ColumnScope.OpeningHand(game:PlayGame,rows:Map<String,OracleRow>,inspect:(Int)->Unit,change:(PlayGame)->Unit){
    val hand=game[PlayZone.Hand]
    val bottom=game.toBottom
    var choice by rememberSaveable(game.mulligans){mutableStateOf(listOf<Int>())}
    val lands=hand.count{rows[it.card.name.lowercase()]?.land()==true}
    Frame {
        Row(verticalAlignment=Alignment.CenterVertically){
            Text("Opening hand",Modifier.weight(1f),fontFamily=Cinzel,fontWeight=FontWeight.Bold)
            if(hand.all{it.card.name.lowercase() in rows})Text(if(lands==1)"1 land" else "$lands lands",color=Accent)
        }
        Text(when{
            bottom>0 -> "Choose $bottom to put on the bottom in order. Hold a card to read it."
            game.freeMulligan && game.mulligans==0 -> "Your first mulligan is free. Tap a card to read it."
            else -> "Tap a card to read it. A mulligan reduces your starting hand by one."
        },fontSize=14.sp,lineHeight=19.sp,color=Muted)
    }
    val short=androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp<830
    LazyVerticalGrid(GridCells.Adaptive(if(short)78.dp else 100.dp),Modifier.weight(1f),
        contentPadding=PaddingValues(vertical=8.dp),
        horizontalArrangement=Arrangement.spacedBy(8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
        items(hand,key={it.id}){piece->
            val order=choice.indexOf(piece.id)+1
            PracticeTile(piece,rows,mark=if(order>0)"Bottom $order" else null,hold={inspect(piece.id)}){
                when{
                    bottom==0 -> inspect(piece.id)
                    order>0 -> choice=choice-piece.id
                    choice.size<bottom -> choice=choice+piece.id
                    bottom==1 -> choice=listOf(piece.id)
                }
            }
        }
    }
    Row(horizontalArrangement=Arrangement.spacedBy(10.dp)){
        OutlinedButton(onClick={change(game.mulligan())},Modifier.weight(1f),enabled=game.canMulligan){
            Text("Mulligan")
        }
        Button(onClick={change(game.keep(choice))},Modifier.weight(1f),enabled=choice.size==bottom,
            colors=goldButtonColors()){
            Text("Keep "+(hand.size-bottom))
        }
    }
}

@Composable
private fun ColumnScope.PracticeTable(
    game:PlayGame,rows:Map<String,OracleRow>,inspect:(Int)->Unit,browse:(PlayZone)->Unit,
    createToken:()->Unit,canUndo:Boolean,undo:()->Unit,change:(PlayGame)->Unit
){
    val hand=game[PlayZone.Hand]
    val library=game[PlayZone.Library]
    val (lands,others)=game[PlayZone.Field].partition{rows[it.card.name.lowercase()]?.land()==true && !it.token}
    val handScroll=rememberLazyListState()
    var previousHandSize by remember{mutableIntStateOf(hand.size)}
    LaunchedEffect(hand.size){
        val grew=hand.size>previousHandSize
        previousHandSize=hand.size
        if(grew)handScroll.animateScrollToItem(hand.lastIndex)
    }
    @Composable fun handStrip(){
        Row(verticalAlignment=Alignment.CenterVertically){
            Text("Hand · "+hand.size,Modifier.weight(1f),fontWeight=FontWeight.Bold)
            if(hand.isNotEmpty())Text("Tap for options · Hold to play",color=Muted,fontSize=12.sp)
        }
        LazyRow(Modifier.fillMaxWidth(),state=handScroll,horizontalArrangement=Arrangement.spacedBy(6.dp),
            contentPadding=PaddingValues(vertical=6.dp)){
            items(hand,key={it.id}){piece->
                PracticeTile(piece,rows,Modifier.width(88.dp),holdLabel="Play card",
                    hold={change(game.move(piece.id,PlayZone.Field))}){
                    inspect(piece.id)
                }
            }
        }
    }
    Row(Modifier.fillMaxWidth().background(Glass,RoundedCornerShape(16.dp)).padding(start=12.dp),
        verticalAlignment=Alignment.CenterVertically){
        Text("Turn "+game.turn,Modifier.weight(1f),fontWeight=FontWeight.Bold)
        Stepper(game.life,life=true){change(game.copy(life=game.life+it))}
        Spacer(Modifier.weight(.15f))
        IconButton(onClick=createToken){Icon(painterResource(R.drawable.binder_token),"Create token",tint=Accent)}
        IconButton(onClick=undo,enabled=canUndo){Icon(painterResource(R.drawable.life_undo),"Undo")}
    }
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
        for(zone in listOf(PlayZone.Library,PlayZone.Command,PlayZone.Companion,PlayZone.Graveyard,PlayZone.Exile)){
            val count=game[zone].size
            if(count==0 && (zone==PlayZone.Command || zone==PlayZone.Companion))continue
            AssistChip(onClick={browse(zone)},enabled=count>0,label={Text(zone.label+" · "+count)})
        }
    }
    BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()){
        val compact=maxHeight<320.dp
        Column {
            LazyVerticalGrid(GridCells.Adaptive(78.dp),Modifier.weight(1f).fillMaxWidth()
                .background(Glass,RoundedCornerShape(16.dp)),
                horizontalArrangement=Arrangement.spacedBy(6.dp),verticalArrangement=Arrangement.spacedBy(6.dp),
                contentPadding=PaddingValues(8.dp)){
                item(span={GridItemSpan(maxLineSpan)}){
                    Row(verticalAlignment=Alignment.CenterVertically){
                        Text("Battlefield",Modifier.weight(1f),fontWeight=FontWeight.Bold)
                        if(lands.isNotEmpty() || others.isNotEmpty())
                            Text("Tap to rotate · Hold for options",fontSize=12.sp,color=Muted)
                    }
                }
                if(lands.isEmpty() && others.isEmpty())item(span={GridItemSpan(maxLineSpan)}){
                    Text("Play a card from your hand to get started.",Modifier.padding(16.dp),
                        textAlign=TextAlign.Center,color=Muted,fontSize=14.sp)
                }
                for((index,group) in listOf(others,lands).withIndex()){
                    if(index==1 && lands.isNotEmpty() && others.isNotEmpty())
                        item(span={GridItemSpan(maxLineSpan)}){HorizontalDivider(color=Foreground.copy(.15f))}
                    items(group,key={it.id}){piece->
                        PracticeTile(piece,rows,hold={inspect(piece.id)}){change(game.tap(piece.id))}
                    }
                }
                if(compact)item(span={GridItemSpan(maxLineSpan)}){Column{handStrip()}}
            }
            if(!compact){
                Spacer(Modifier.height(8.dp))
                handStrip()
            }
        }
    }
    Row(Modifier.padding(top=4.dp),horizontalArrangement=Arrangement.spacedBy(10.dp)){
        OutlinedButton(onClick={change(game.draw())},Modifier.weight(1f),enabled=library.isNotEmpty()){Text("Draw")}
        Button(onClick={change(game.nextTurn())},Modifier.weight(1f),colors=goldButtonColors()){Text("Next turn")}
    }
}

@Composable
private fun Stepper(value:Int,life:Boolean=false,adjust:(Int)->Unit){
    val label=if(life)"life" else "counters"
    Row(verticalAlignment=Alignment.CenterVertically){
        IconButton(onClick={adjust(-1)},enabled=life || value>0,
            modifier=Modifier.semantics{contentDescription="Decrease $label"}){
            Text("−",fontSize=23.sp)
        }
        if(life)Icon(painterResource(R.drawable.web_heart),"Life",Modifier.size(18.dp),tint=Accent)
        Text(value.toString(),Modifier.padding(horizontal=4.dp),fontWeight=FontWeight.Bold,fontSize=19.sp)
        IconButton(onClick={adjust(1)}){Icon(Icons.Default.Add,"Increase $label")}
    }
}

// A name-only import can use catalog art for display without changing its printing.
private fun PlayCard.art(row:OracleRow?)=
    if(row!=null && photo(card.printing)==null)card.copy(printing=row.id) else card

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun PracticeTile(piece:PlayCard,rows:Map<String,OracleRow>,modifier:Modifier=Modifier,mark:String?=null,
    holdLabel:String="Card options",hold:()->Unit,click:()->Unit){
    val shape=RoundedCornerShape(8.dp)
    val angle by animateFloatAsState(if(piece.tapped)90f else 0f,label="Tap card")
    val badge=mark ?: piece.counters.takeIf{it>0}?.let{"+$it"}
    val description=listOfNotNull(piece.zone.label,piece.card.name,if(piece.tapped)"Tapped" else null,badge).joinToString(", ")
    Box(modifier.fillMaxWidth().clip(shape).background(Foreground.copy(.06f))
        .border(if(mark!=null)2.dp else 1.dp,if(mark!=null)Accent else Foreground.copy(.14f),shape)
        .combinedClickable(onClick=click,onLongClick=hold,onLongClickLabel=holdLabel)
        .semantics{contentDescription=description}){
        Column(Modifier.clearAndSetSemantics{}){
            Box(Modifier.graphicsLayer{
                rotationZ=angle
                scaleX=1f-.285f*(angle/90f)
                scaleY=scaleX
            }){
                if(piece.token)Box(Modifier.fillMaxWidth().aspectRatio(.715f).background(Accent.copy(.12f)),contentAlignment=Alignment.Center){
                    Icon(painterResource(R.drawable.binder_token),null,Modifier.size(38.dp),tint=Accent)
                }else CardArt(piece.art(rows[piece.card.name.lowercase()]),compact=false,deck=false)
            }
            Text(piece.card.name,Modifier.fillMaxWidth().padding(4.dp),fontSize=11.sp,lineHeight=14.sp,
                maxLines=1,overflow=TextOverflow.Ellipsis,textAlign=TextAlign.Center)
        }
        if(badge!=null)Text(badge,Modifier.align(Alignment.TopEnd).background(ButtonGold,shape)
            .padding(horizontal=6.dp,vertical=3.dp),color=Ink,fontWeight=FontWeight.Bold,fontSize=12.sp)
    }
}

@Composable
private fun ZoneBrowser(zone:PlayZone,game:PlayGame,rows:Map<String,OracleRow>,close:()->Unit,inspect:(Int)->Unit,change:(PlayGame)->Unit){
    val library=zone==PlayZone.Library
    val cards=game[zone]
    var search by remember{mutableStateOf(false)}
    var term by remember{mutableStateOf("")}
    ToolPage(zone.label,close,subtitle=if(cards.size==1)"1 card" else cards.size.toString()+" cards",scrollable=false){
        if(library){
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                OutlinedButton(onClick={change(game.shuffle())},modifier=Modifier.weight(1f)){Text("Shuffle")}
                OutlinedButton(onClick={change(game.move(cards.first().id,PlayZone.Graveyard))},
                    modifier=Modifier.weight(1f)){Text("Mill one")}
            }
            if(!search){
                Button(onClick={search=true},modifier=Modifier.fillMaxWidth(),colors=goldButtonColors()){
                    Text("Search library")
                }
                Text("Top card",Modifier.padding(vertical=10.dp),fontWeight=FontWeight.Bold)
                Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),horizontalAlignment=Alignment.CenterHorizontally){
                    val top=cards.first()
                    PracticeTile(top,rows,Modifier.width(200.dp),hold={inspect(top.id)}){inspect(top.id)}
                    Text("Tap to move this card",Modifier.padding(8.dp),color=Muted)
                }
                return@ToolPage
            }
            OutlinedTextField(term,{term=it},Modifier.fillMaxWidth(),singleLine=true,
                label={Text("Find a card")},leadingIcon={Icon(Icons.Default.Search,null)})
            Text("Search keeps the library in order. Shuffle when needed.",
                Modifier.padding(vertical=8.dp),color=Muted,fontSize=13.sp,lineHeight=18.sp)
        }
        val visible=if(library)cards.filter{it.card.name.contains(term.trim(),true)} else cards.asReversed()
        if(visible.isEmpty())Text("No matching cards",color=Muted)
        LazyVerticalGrid(GridCells.Adaptive(104.dp),horizontalArrangement=Arrangement.spacedBy(8.dp),
            verticalArrangement=Arrangement.spacedBy(8.dp)){
            items(visible,key={it.id}){piece->
                PracticeTile(piece,rows,hold={inspect(piece.id)}){inspect(piece.id)}
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PracticeCardMenu(
    piece:PlayCard, row:OracleRow?, game:PlayGame, close:()->Unit, adjust:(PlayGame)->Unit, change:(PlayGame)->Unit
){
    val field=piece.zone==PlayZone.Field
    val opening=game.turn==0
    ModalBottomSheet(onDismissRequest=close,sheetState=rememberModalBottomSheetState(skipPartiallyExpanded=true),
        containerColor=MaterialTheme.colorScheme.surface){
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=16.dp)
            .padding(bottom=18.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(piece.card.name,fontWeight=FontWeight.Bold,fontSize=19.sp)
            if(!piece.token){
                Row(horizontalArrangement=Arrangement.spacedBy(12.dp)){
                    Box(Modifier.width(if(opening || row==null)180.dp else 120.dp)){
                        CardArt(piece.art(row),compact=false,deck=false)
                    }
                    Column(Modifier.weight(1f).heightIn(max=216.dp).verticalScroll(rememberScrollState()),
                        verticalArrangement=Arrangement.spacedBy(5.dp)){
                        row?.mana?.let{OracleText(it)}
                        row?.let{
                            Text(it.type,color=AccentText,fontSize=13.sp,lineHeight=18.sp)
                            OracleText(it.rules,compact=true)
                            if(it.power!=null && it.toughness!=null)Text(it.power+"/"+it.toughness)
                        }
                    }
                }
            }
            if(opening){
                OutlinedButton(onClick=close,modifier=Modifier.fillMaxWidth()){Text("Close")}
                return@Column
            }
            if(field){
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text("Counters",Modifier.weight(1f))
                    Stepper(piece.counters){adjust(game.count(piece.id,it))}
                }
            }
            Button(onClick={change(if(field)game.tap(piece.id) else game.move(piece.id,PlayZone.Field))},
                modifier=Modifier.fillMaxWidth(),colors=goldButtonColors()){
                Text(when{!field -> "Play to battlefield";piece.tapped -> "Untap";else -> "Tap"})
            }
            if(piece.token){
                OutlinedButton(onClick={change(game.move(piece.id,PlayZone.Graveyard))},modifier=Modifier.fillMaxWidth()){
                    Text("Remove token")
                }
                return@Column
            }
            val destinations=buildList<Pair<String,()->Unit>> {
                for(target in listOf(PlayZone.Hand,PlayZone.Graveyard,PlayZone.Exile,PlayZone.Command)){
                    if(target==piece.zone || (target==PlayZone.Command && piece.home!=target))continue
                    add(target.label to {change(game.move(piece.id,target))})
                }
                add("Library top" to {change(game.move(piece.id,PlayZone.Library,onTop=true))})
                add("Library bottom" to {change(game.move(piece.id,PlayZone.Library))})
            }
            Text("Move to",color=Muted,fontSize=13.sp)
            for(pair in destinations.chunked(2)){
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    for((label,move) in pair){
                        OutlinedButton(onClick=move,
                            modifier=Modifier.weight(1f),contentPadding=PaddingValues(6.dp)){Text(label)}
                    }
                }
            }
        }
    }
}
