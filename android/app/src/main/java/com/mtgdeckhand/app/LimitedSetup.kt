package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import java.time.*

@Composable
internal fun EventAction(title:String,enabled:Boolean=true,click:()->Unit){
    Button(modifier=Modifier.fillMaxWidth().heightIn(min=47.dp),onClick=click,enabled=enabled,
        colors=ButtonDefaults.buttonColors(containerColor=ButtonGold,contentColor=Color(0xff21190b))){
        Text(title,fontWeight=FontWeight.Bold)
    }
}

@Composable
internal fun EventCounter(label:String,value:Int,range:IntRange,step:Int=1,suffix:String="",change:(Int)->Unit){
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
        Text(label,Modifier.weight(1f))
        IconButton(onClick={change((value-step).coerceIn(range))},enabled=value>range.first){Text("−",fontSize=22.sp)}
        Text(if(value==0 && label=="Rounds")"Auto" else "$value$suffix",fontWeight=FontWeight.Bold)
        IconButton(onClick={change((value+step).coerceIn(range))},enabled=value<range.last){Text("+",fontSize=21.sp)}
    }
}

@Composable
internal fun EventSection(title:String,expanded:Boolean=false,body:@Composable ColumnScope.()->Unit){
    var open by rememberSaveable{mutableStateOf(expanded)}
    Frame{
        Row(Modifier.fillMaxWidth().clickable{open=!open}.heightIn(min=32.dp),verticalAlignment=Alignment.CenterVertically){
            Column(Modifier.weight(1f)){CategoryLabel(title)}
            Icon(if(open)Icons.Default.KeyboardArrowDown else Icons.Default.KeyboardArrowRight,null)
        }
        if(open){
            HorizontalDivider(color=Accent.copy(.4f))
            body()
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun EventSchedule(startAt:Long,change:(Long)->Unit){
    var step by rememberSaveable{mutableStateOf("")}
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
        OutlinedButton(onClick={step="date"},modifier=Modifier.weight(1f)){
            Icon(Icons.Default.DateRange,null)
            Text(if(startAt==0L)"Start now" else eventDate(startAt),Modifier.weight(1f).padding(horizontal=8.dp))
            Icon(Icons.Default.KeyboardArrowDown,"Schedule event")
        }
        if(startAt!=0L)IconButton(onClick={change(0)}){Icon(Icons.Default.Close,"Reset to start now")}
    }
    if(step.isEmpty())return
    val local=remember(startAt){
        Instant.ofEpochMilli(startAt.takeIf{it!=0L}?:System.currentTimeMillis()).atZone(ZoneId.systemDefault())
    }
    // Material dates represent a calendar day at UTC midnight.
    val initialDate=local.toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
    val date=rememberDatePickerState(initialSelectedDateMillis=initialDate)
    val time=rememberTimePickerState(initialHour=local.hour,initialMinute=local.minute,is24Hour=true)
    fun finishSchedule(){
        val selected=date.selectedDateMillis
        if(selected!=null){
            val day=Instant.ofEpochMilli(selected).atZone(ZoneOffset.UTC).toLocalDate()
            change(day.atTime(time.hour,time.minute).atZone(local.zone).toInstant().toEpochMilli())
        }
        step=""
    }
    fun dismissSchedule(){
        if(date.selectedDateMillis!=initialDate || time.hour!=local.hour || time.minute!=local.minute)finishSchedule()
        else step=""
    }
    if(step=="date"){
        SheetDialog(onDismissRequest={dismissSchedule()},title={Text("Event date")},text={
            Column(Modifier.verticalScroll(rememberScrollState())){
                DatePicker(date,title=null)
            }
        },confirmButton={
            TextButton(enabled=date.selectedDateMillis!=null,onClick={step="time"}){Text("Next")}
        })
    }else{
        SheetDialog(onDismissRequest={finishSchedule()},title={Text("Start time")},text={
            Box(Modifier.fillMaxWidth(),contentAlignment=Alignment.Center){
                TimeInput(time,colors=TimePickerDefaults.colors(timeSelectorSelectedContainerColor=Gold,
                    timeSelectorSelectedContentColor=MaterialTheme.colorScheme.onPrimaryContainer))
            }
        })
    }
}

@Composable
internal fun EventSetPicker(name:String,sets:List<LimitedSet>,use:(LimitedSet)->Unit){
    var select by remember{mutableStateOf(false)}
    OutlinedButton(onClick={select=true},modifier=Modifier.fillMaxWidth()){
        Text(name.ifBlank{"Select set"},Modifier.weight(1f));Icon(Icons.Default.KeyboardArrowDown,null)
    }
    if(select){
        var query by remember{mutableStateOf("")}
        SheetDialog(onDismissRequest={select=false},title={Text("Magic set")},text={
            Column{
                OutlinedTextField(query,{query=it.take(56)},singleLine=true,label={Text("Search or enter a set")})
                androidx.compose.foundation.lazy.LazyColumn(Modifier.heightIn(max=340.dp)){
                    val exact=sets.find{it.code.equals(query.trim(),true)||it.name.equals(query.trim(),true)}
                    if(exact==null)item{TextButton(onClick={use(LimitedSet(query.trim().ifBlank{"Mixed sets"},"",14));select=false}){
                        Text(if(query.isBlank())"Mixed sets" else "Use “$query”",color=AccentText)
                    }}
                    val choices=sets.filter{it.name.contains(query.trim(),true)||it.code.contains(query.trim(),true)}
                    items(choices.size){i->
                        Text(choices[i].name,Modifier.fillMaxWidth().clickable{use(choices[i]);select=false}.padding(vertical=13.dp))
                        HorizontalDivider(color=Foreground.copy(.12f))
                    }
                }
            }
        })
    }
}

@Composable
internal fun bundledSets():List<LimitedSet>{
    val ctx=androidx.compose.ui.platform.LocalContext.current
    val sets by produceState(emptyList<LimitedSet>()){
        value=kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO){
            ctx.boosterRows().useLines{lines->lines.map{line->
                val (code,name,size)=line.split('\t',limit=4)
                LimitedSet(name,code,size.toInt())
            }.toList()}
        }
    }
    return sets
}

@Composable
private fun EventBannerPicker(art:String?,dao:OracleDao,choose:(String)->Unit){
    var picking by remember{mutableStateOf(false)}
    Surface(onClick={picking=true},shape=MaterialTheme.shapes.medium,color=Glass){
        Box(Modifier.fillMaxWidth().height(68.dp),contentAlignment=Alignment.Center){
            art?.let{AsyncImage(photo(it,"art_crop"),null,Modifier.matchParentSize(),contentScale=ContentScale.Crop)}
            Row(Modifier.background(Color.Black.copy(.7f),MaterialTheme.shapes.extraLarge).padding(horizontal=14.dp,vertical=7.dp),
                verticalAlignment=Alignment.CenterVertically){
                Icon(Icons.Default.Edit,null,Modifier.size(16.dp),tint=Color.White)
                Text("Change banner",Modifier.padding(start=6.dp),color=Color.White,fontWeight=FontWeight.Bold)
            }
        }
    }
    if(!picking)return
    SheetDialog(onDismissRequest={picking=false},title={Text("Event banner")},text={
        Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
            var query by remember{mutableStateOf("")}
            SearchPill(query,{query=it},"Card name…"){}
            val term=query.trim().lowercase()
            val choices by produceState<List<OracleRow>?>(null,term,art){
                value=null
                value=try{
                    if(term.isEmpty())listOfNotNull(dao.random(art.orEmpty()))
                    else {delay(180);dao.find(term,0)}
                }catch(cancel:CancellationException){throw cancel}
                catch(_:Exception){emptyList()}
            }
            val cards=choices
            if(cards==null)Loading(compact=true)
            else if(cards.isEmpty())Text(if(term.isEmpty())"Card catalog unavailable" else "No matching cards",color=Muted)
            else LazyColumn(Modifier.heightIn(max=328.dp)){
                items(cards,key={it.id}){card->
                    Row(Modifier.fillMaxWidth().clickable{choose(card.id);picking=false}.padding(vertical=6.dp),
                        verticalAlignment=Alignment.CenterVertically){
                        AsyncImage(photo(card.id,"art_crop"),null,Modifier.size(78.dp,58.dp),contentScale=ContentScale.Crop)
                        Column(Modifier.weight(1f).padding(start=10.dp)){
                            if(term.isEmpty())Text("Random card",color=AccentText,fontSize=13.sp)
                            Text(card.name)
                        }
                    }
                }
            }
        }
    })
}

@Composable
internal fun LimitedSetup(original:LimitedEvent?,kind:String,dao:OracleDao,c:LimitedController,close:()->Unit){
    val draft=kind=="draft"
    val constructed=kind=="constructed"
    val title=when(kind){"draft"->"Booster Draft";"sealed"->"Sealed";else->"Constructed"}
    val baseline=remember{
        val initial=original ?: LimitedEvent(kind=kind,buildMinutes=if(draft)30 else 50,packs=if(draft)3 else 6)
        if(constructed)initial.copy(name=initial.name.takeUnless{it==initial.constructedName}.orEmpty(),
            bracket=initial.bracket.takeIf{it in 1..5}?:3,
            roundMinutes=if(initial.casual)75 else initial.roundMinutes,bestOf=if(initial.pods)3 else initial.bestOf) else initial
    }
    var config by remember{mutableStateOf(baseline)}
    var sets by remember{mutableStateOf(emptyList<LimitedSet>())}
    var participate by remember{mutableStateOf(true)}
    val bundled=if(constructed)emptyList() else bundledSets()
    val setCode=config.setCode
    fun use(set:LimitedSet){
        config=config.copy(setName=set.name,size=set.size,art=null,setCode=set.code)
    }
    if(!constructed)LaunchedEffect(Unit){
        sets=try{c.request(mapOf("op" to "sets")).sets.orEmpty()}catch(_:Exception){emptyList()}
        if(config.setName.isEmpty())sets.firstOrNull()?.let{use(it)}
    }
    LaunchedEffect(setCode){
        if(constructed && original==null && config.art==null){
            // Preview the initial random choice. The server supplies one if the catalog isn't ready.
            val art=try{dao.random("")?.id}
            catch(cancel:CancellationException){throw cancel}
            catch(_:Exception){null}
            if(config.art==null)config=config.copy(art=art)
        }else if(!constructed && setCode.isNotEmpty() && (setCode!=original?.setCode || config.art==null)){
            val art=try { dao.limitedArtwork(setCode) }
            catch(cancel:CancellationException){throw cancel}
            catch(_:Exception){null}
            config=config.copy(art=art)
        }
    }
    val defaultName=if(constructed)config.constructedName
        else (config.setName.ifEmpty{"Mixed sets"}+" "+if(draft)"Draft" else "Prerelease").take(64)
    @Composable fun eventName(){
        OutlinedTextField(config.name,{config=config.copy(name=it.take(64))},Modifier.fillMaxWidth(),singleLine=true,
            label={Text("Event name")},placeholder={Text(defaultName)})
    }
    @Composable fun hosting(){
        if(original==null)EventToggle("I’m playing",participate){participate=it}
        EventToggle("Allow guest players",config.guests){config=config.copy(guests=it)}
    }
    fun submit(){
        with(config){
            val fields=mutableListOf<Pair<String,Any>>("kind" to kind,"name" to name.trim().ifBlank{defaultName},
                "startAt" to startAt,"location" to location.trim(),"capacity" to capacity,
                "guests" to guests,"participate" to participate)
            if(constructed){
                fields+=listOf("format" to format,"mode" to mode)
                if(!art.isNullOrBlank() && art!=original?.art)fields+="art" to art
                if(requiredBracket>0)fields+="bracket" to requiredBracket
            }else fields+=listOf("setName" to setName.ifBlank{"Mixed sets"},"setCode" to setCode,"art" to art.orEmpty(),
                "ghosting" to ghosting,"packs" to packs,"size" to size,"pickTimer" to pickTimer,
                "autoReady" to autoReady,"review" to review,"buildMinutes" to buildMinutes)
            if(!casual)fields+=listOf("roundMinutes" to roundMinutes,"rounds" to rounds,"bestOf" to if(pods)1 else bestOf,"confirm" to confirm)
            c.action(if(original==null)"create" else "settings",*fields.toTypedArray(),completed=close)
        }
    }
    fun dismiss(){
        if(c.busy)return
        // Set artwork may load in the background without any organizer edits.
        val edited=if(constructed)config else config.copy(art=baseline.art)
        if(original!=null && edited!=baseline && c.problem.isEmpty())submit() else close()
    }
    BackHandler(onBack={dismiss()})
    Column(Modifier.fillMaxSize().pageInsets().padding(horizontal=8.dp)){
        GlassPage(header={
            MobileBar(if(original==null)title else "Event settings",{dismiss()},actionWidth=if(original==null)86.dp else 48.dp){
                if(original==null)Button(colors=goldButtonColors(),enabled=!c.busy,onClick={submit()},contentPadding=PaddingValues(horizontal=12.dp)){
                    Text("Create",fontWeight=FontWeight.Bold)
                }
            }
            if(c.problem.isNotEmpty())Row(verticalAlignment=Alignment.CenterVertically){
                Text(c.problem,Modifier.weight(1f),color=IssueRed)
                if(original!=null)TextButton(enabled=!c.busy,onClick={submit()}){Text("Retry")}
            }
        }){inset->
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top=inset+6.dp,bottom=16.dp)){
                Frame("Event"){
                    if(constructed){
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                            for(style in listOf("Casual","Professional")){
                                FilterChip(selected=config.mode==style.lowercase(),onClick={config=config.copy(mode=style.lowercase())},
                                    label={Text(style,Modifier.fillMaxWidth(),textAlign=androidx.compose.ui.text.style.TextAlign.Center)},
                                    modifier=Modifier.weight(1f))
                            }
                        }
                        Text(if(config.casual)"Set a time and place. Players choose their own matchups and play at their own pace."
                            else "Deckhand assigns tables, times rounds and ranks players by results.",color=Muted,fontSize=13.sp,lineHeight=18.sp)
                        Choice("Format",deckFormats.values.toList(),config.formatName){label->
                            config=config.copy(format=deckFormats.entries.first{it.value==label}.key)
                        }
                        EventBannerPicker(config.art,dao){config=config.copy(art=it)}
                    }else{
                        eventName()
                        EventSetPicker(config.setName,sets.ifEmpty{bundled},::use)
                    }
                    OutlinedTextField(config.location,{config=config.copy(location=it.take(100))},Modifier.fillMaxWidth(),
                        singleLine=true,label={Text("Location (optional)")})
                    EventSchedule(config.startAt){config=config.copy(startAt=it)}
                    EventCounter("Players",config.capacity,2..16){config=config.copy(capacity=it)}
                    if(!constructed){
                        hosting()
                        EventToggle("Allow ghosting",config.ghosting){config=config.copy(ghosting=it)}
                        if(config.ghosting)Text(ghostRules,color=Muted,fontSize=13.sp,lineHeight=18.sp)
                    }
                }
                if(!constructed)EventSection(if(draft)"Draft settings" else "Sealed settings",true){
                    EventCounter("Boosters per player",config.packs,1..12){config=config.copy(packs=it)}
                    if(draft || config.ghosting)
                        EventCounter("Cards per booster",config.size,5..24){config=config.copy(size=it)}
                    if(draft){
                        EventToggle("Pick timer",config.pickTimer){config=config.copy(pickTimer=it)}
                        if(config.pickTimer){
                            EventToggle("Advance when everyone is ready",config.autoReady){config=config.copy(autoReady=it)}
                            EventCounter("Review between packs",config.review,0..300,15," s"){config=config.copy(review=it)}
                        }
                    }
                    EventCounter("Deck construction",config.buildMinutes,5..180,5," min"){config=config.copy(buildMinutes=it)}
                }
                if(!config.casual)EventSection(if(config.pods)"Tournament · Pods" else "Tournament · Swiss",constructed){
                    if(config.requiredBracket>0){
                        EventCounter("Required Commander bracket",config.bracket,1..5){config=config.copy(bracket=it)}
                        Text("Players confirm their deck matches this bracket. You confirm for yourself and guests you add.",
                            color=Muted,fontSize=13.sp,lineHeight=18.sp)
                    }
                    if(config.pods)Text("One game per round. A win earns 3 points and a draw earns 1.",color=Muted,fontSize=13.sp)
                    EventCounter("Rounds",config.rounds,0..10){config=config.copy(rounds=it)}
                    EventCounter("Round duration",config.roundMinutes,5..180,5," min"){config=config.copy(roundMinutes=it)}
                    if(!config.pods)Choice("Match format",listOf("Best of 1","Best of 3"),"Best of "+config.bestOf){
                        config=config.copy(bestOf=if(it.endsWith("1"))1 else 3)
                    }
                    EventToggle("Confirm opponent’s score",config.confirm){config=config.copy(confirm=it)}
                }
                if(constructed)EventSection("Hosting options"){eventName();hosting()}
            }
        }
    }
}

internal const val ghostRules="Ghost players play for free. Scan or search for every card in each opened booster, then return those cards to the organizer after play. You and the organizer can review the saved lists later."
