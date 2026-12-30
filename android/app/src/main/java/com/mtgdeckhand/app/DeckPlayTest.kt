package com.mtgdeckhand.app

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.gestures.ScrollableState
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
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.google.gson.Gson

// Save just the current table across rotation. Undo history stays in memory.
private val gameSaver=Saver<PlayGame,String>(
    save={Gson().toJson(it)}, restore={Gson().fromJson(it,PlayGame::class.java)}
)

// Only the play table's window is immersive. Returning to the deck leaves
// the activity's navigation, scroll position and system bars untouched.
@Composable
private fun PlayWindow(back:()->Unit,content:@Composable ColumnScope.()->Unit){
    Dialog(onDismissRequest=back,properties=DialogProperties(
        usePlatformDefaultWidth=false,decorFitsSystemWindows=false,dismissOnClickOutside=false)){
        val view=LocalView.current
        DisposableEffect(view){
            val window=(view.parent as? DialogWindowProvider)?.window
            val controller=window?.let{WindowCompat.getInsetsController(it,view)}
            controller?.systemBarsBehavior=WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            val focus=android.view.ViewTreeObserver.OnWindowFocusChangeListener{focused->
                if(focused)controller?.hide(WindowInsetsCompat.Type.systemBars())
            }
            controller?.hide(WindowInsetsCompat.Type.systemBars())
            view.viewTreeObserver.addOnWindowFocusChangeListener(focus)
            onDispose{view.viewTreeObserver.removeOnWindowFocusChangeListener(focus)}
        }
        Surface(Modifier.fillMaxSize()){
            Column(Modifier.fillMaxSize().displayCutoutPadding().padding(horizontal=8.dp,vertical=4.dp),
                content=content)
        }
    }
}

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
    PlayWindow({if(zone!=null)zone=null else exit()}){
        if(game.turn==0)MobileBar("Play test",::exit,subtitle=deck.name){
            IconButton(onClick={restart=true}){Icon(Icons.Default.Refresh,"Reset")}
        }
        when {
            game.cards.none{it.home==PlayZone.Library} -> Frame("No main deck cards"){
                Text("Add cards to the main deck to try an opening hand.",color=Muted)
            }
            game.turn==0 -> OpeningHand(game,rows,{selected=it}){
                game=it
            }
            else -> PracticeTable(game,rows,zone,{selected=it},{zone=it},{addingToken=true},::exit,{restart=true},
                history.isNotEmpty(),{if(history.isNotEmpty())game=history.removeAt(history.lastIndex)},::update)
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
        SheetDialog(onDismissRequest={addingToken=false},title={Text("Create token")},text={
            OutlinedTextField(name,{name=it.take(60)},singleLine=true,label={Text("Token name")},
                placeholder={Text("1/1 Soldier")})
        },confirmButton={
            TextButton(onClick={update(game.token(name));addingToken=false},enabled=name.isNotBlank()){Text("Create")}
        })
    }
    if(restart || leaving){
        fun dismiss(){restart=false;leaving=false}
        SheetDialog(onDismissRequest=::dismiss,title={Text(if(restart)"Restart play test?" else "End play test?")},
            text={Text(if(restart)"Shuffle the deck and deal a new opening hand."
                else "This table will be discarded. Your deck and game log stay unchanged.")},
            confirmButton={TextButton(onClick={
                if(restart){
                    history.clear()
                    zone=null
                    game=PlayGame.start(deck,cards)
                    dismiss()
                }else close()
            }){Text(if(restart)"Restart" else "End test")}})
    }
}

@Composable
private fun ColumnScope.OpeningHand(game:PlayGame,rows:Map<String,OracleRow>,inspect:(Int)->Unit,change:(PlayGame)->Unit){
    val hand=game[PlayZone.Hand]
    val bottom=game.toBottom
    var choice by rememberSaveable(game.mulligans){mutableStateOf(listOf<Int>())}
    val lands=hand.count{rows[it.card.name.lowercase()]?.land()==true}
    val short=androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp<480
    val hint=when{
        bottom>0 -> "Choose $bottom to put on the bottom in order. Hold a card to read it."
        game.freeMulligan && game.mulligans==0 -> "Your first mulligan is free. Tap a card to read it."
        else -> "Tap a card to read it. A mulligan reduces your starting hand by one."
    }
    @Composable fun title(){
        Text("Opening hand",fontFamily=Cinzel,fontWeight=FontWeight.Bold)
        if(hand.all{it.card.name.lowercase() in rows})Text(if(lands==1)"1 land" else "$lands lands",color=AccentText)
    }
    if(short)Row(Modifier.padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically,
        horizontalArrangement=Arrangement.spacedBy(12.dp)){
        title()
        Text(hint,fontSize=12.sp,lineHeight=15.sp,color=Muted)
    }else Frame {
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){title()}
        Text(hint,fontSize=14.sp,lineHeight=19.sp,color=Muted)
    }
    val commanders=game[PlayZone.Command]
    @Composable fun command(modifier:Modifier){
        Row(modifier.background(Mint.copy(.08f),RoundedCornerShape(12.dp))
        .padding(horizontal=10.dp),verticalAlignment=Alignment.CenterVertically){
            Text("Command zone",color=Mint,fontSize=12.sp,fontWeight=FontWeight.Bold)
            commanders.forEach{piece->
                Row(Modifier.weight(1f).clickable{inspect(piece.id)}.heightIn(min=44.dp).padding(start=8.dp),
                    verticalAlignment=Alignment.CenterVertically){
                    PrintingArt(piece.art(rows[piece.card.name.lowercase()]).printing,piece.card.name,Modifier.width(26.dp))
                    Text(piece.card.name,Modifier.padding(start=5.dp),fontSize=12.sp,maxLines=2,
                        lineHeight=15.sp,overflow=TextOverflow.Ellipsis)
                }
            }
        }
    }
    if(!short && commanders.isNotEmpty())command(Modifier.fillMaxWidth())
    BoxWithConstraints(Modifier.weight(1f).fillMaxWidth().padding(vertical=6.dp)){
        val columns=when{
            short -> 7
            maxHeight>=460.dp && maxWidth<450.dp -> 3
            else -> 4
        }
        val lines=(hand.size+columns-1)/columns
        val height=(maxHeight+6.dp)/lines.coerceAtLeast(1)-6.dp
        val width=((height-24.dp)*.715f).coerceIn(56.dp,135.dp)
        LazyVerticalGrid(GridCells.Fixed(columns),Modifier.fillMaxSize(),
            horizontalArrangement=Arrangement.spacedBy(6.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            items(hand,key={it.id}){piece->
                val order=choice.indexOf(piece.id)+1
                Box(contentAlignment=Alignment.Center){
                    PracticeTile(piece,rows,Modifier.width(width),mark=if(order>0)"Bottom $order" else null,hold={inspect(piece.id)}){
                        when{
                            bottom==0 -> inspect(piece.id)
                            order>0 -> choice=choice-piece.id
                            choice.size<bottom -> choice=choice+piece.id
                            bottom==1 -> choice=listOf(piece.id)
                        }
                    }
                }
            }
        }
    }
    Row(horizontalArrangement=Arrangement.spacedBy(10.dp),verticalAlignment=Alignment.CenterVertically){
        if(short && commanders.isNotEmpty())command(Modifier.weight(2.4f))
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
internal fun Stepper(value:Int,life:Boolean=false,compact:Boolean=false,adjust:(Int)->Unit){
    val label=if(life)"life" else "counters"
    Row(verticalAlignment=Alignment.CenterVertically){
        IconButton(onClick={adjust(-1)},enabled=life || value>0,
            modifier=Modifier.size(if(compact)34.dp else 44.dp).semantics{contentDescription="Decrease $label"}){
            Text("−",fontSize=23.sp)
        }
        if(life)Icon(painterResource(R.drawable.web_heart),"Life",Modifier.size(18.dp),tint=Accent)
        Text(value.toString(),Modifier.padding(horizontal=4.dp),fontWeight=FontWeight.Bold,fontSize=19.sp)
        IconButton(onClick={adjust(1)},modifier=Modifier.size(if(compact)34.dp else 44.dp)){Icon(Icons.Default.Add,"Increase $label")}
    }
}

// A name-only import can use catalog art for display without changing its printing.
internal fun PlayCard.art(row:OracleRow?)=
    if(row!=null && photo(card.printing)==null)card.copy(printing=row.id) else card

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun PracticeTile(piece:PlayCard,rows:Map<String,OracleRow>,modifier:Modifier=Modifier,mark:String?=null,compact:Boolean=false,
    drag:PlayDrag?=null,pan:ScrollableState?=null,holdLabel:String="Card options",hold:()->Unit,click:()->Unit){
    val shape=RoundedCornerShape(8.dp)
    val angle by animateFloatAsState(if(piece.tapped)90f else 0f,label="Tap card")
    val badge=mark ?: piece.counters.takeIf{it>0}?.let{"+$it"}
    val description=listOfNotNull(piece.zone.label,piece.card.name,if(piece.tapped)"Tapped" else null,badge).joinToString(", ")
    Box(modifier.fillMaxWidth().clip(shape).background(Foreground.copy(.06f))
        .border(if(mark!=null)2.dp else 1.dp,if(mark!=null)Accent else Foreground.copy(.14f),shape)
        .then(if(drag==null)Modifier.combinedClickable(onClick=click,onLongClick=hold,onLongClickLabel=holdLabel)
            else Modifier.playPiece(drag,piece,pan,holdLabel=holdLabel,hold=hold,tap=click))
        .semantics{contentDescription=description}){
        Column(Modifier.clearAndSetSemantics{}){
            Box(Modifier.graphicsLayer{
                rotationZ=angle
                scaleX=1f-.285f*(angle/90f)
                scaleY=scaleX
            }){
                if(piece.token)Column(Modifier.fillMaxWidth().aspectRatio(.715f).background(Accent.copy(.12f)),
                    horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){
                    Icon(painterResource(R.drawable.binder_token),null,Modifier.size(if(compact)20.dp else 38.dp),tint=Accent)
                    if(compact)Text(piece.card.name,fontSize=11.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                }else CardArt(piece.art(rows[piece.card.name.lowercase()]),compact=false,deck=false)
            }
            if(!compact)Text(piece.card.name,Modifier.fillMaxWidth().padding(4.dp),fontSize=11.sp,lineHeight=14.sp,
                maxLines=1,overflow=TextOverflow.Ellipsis,textAlign=TextAlign.Center)
        }
        if(badge!=null)Text(badge,Modifier.align(Alignment.TopEnd).background(ButtonGold,shape)
            .padding(horizontal=6.dp,vertical=3.dp),color=Ink,fontWeight=FontWeight.Bold,fontSize=12.sp)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PracticeCardMenu(
    piece:PlayCard, row:OracleRow?, game:PlayGame, close:()->Unit, adjust:(PlayGame)->Unit, change:(PlayGame)->Unit
){
    val field=piece.zone==PlayZone.Field
    val opening=game.turn==0
    DeckhandSheet(onDismissRequest=close){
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
                for(placement in LibraryPlacement.entries)add(placement.label to {
                    change(game.putInLibrary(piece.id,placement))
                })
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
