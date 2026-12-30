package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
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
    // Material dates represent a calendar day at UTC midnight. Apply local time only on Save.
    val date=rememberDatePickerState(initialSelectedDateMillis=local.toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
    val time=rememberTimePickerState(initialHour=local.hour,initialMinute=local.minute,is24Hour=true)
    if(step=="date"){
        DatePickerDialog(onDismissRequest={step=""},confirmButton={
            TextButton(enabled=date.selectedDateMillis!=null,onClick={step="time"}){Text("Next")}
        },dismissButton={TextButton(onClick={step=""}){Text("Cancel")}}){
            DatePicker(date,title={Text("Event date",Modifier.padding(start=24.dp,top=16.dp))})
        }
    }else{
        AlertDialog(onDismissRequest={step=""},title={Text("Start time")},text={
            Box(Modifier.fillMaxWidth(),contentAlignment=Alignment.Center){
                TimeInput(time,colors=TimePickerDefaults.colors(timeSelectorSelectedContainerColor=Gold,
                    timeSelectorSelectedContentColor=MaterialTheme.colorScheme.onPrimaryContainer))
            }
        },confirmButton={TextButton(onClick={
            val day=Instant.ofEpochMilli(requireNotNull(date.selectedDateMillis)).atZone(ZoneOffset.UTC).toLocalDate()
            change(day.atTime(time.hour,time.minute).atZone(local.zone).toInstant().toEpochMilli())
            step=""
        }){Text("Set time")}},dismissButton={TextButton(onClick={step="date"}){Text("Back")}})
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
        AlertDialog(onDismissRequest={select=false},title={Text("Magic set")},text={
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
        },confirmButton={TextButton(onClick={select=false}){Text("Cancel")}})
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
internal fun LimitedSetup(original:LimitedEvent?,draft:Boolean,cache:OfflineCards,c:LimitedController,close:()->Unit){
    val kind=if(draft)"draft" else "sealed"
    val title=if(draft)"Booster Draft" else "Sealed"
    var config by remember{mutableStateOf(original ?: LimitedEvent(kind=kind,buildMinutes=if(draft)30 else 50,packs=if(draft)3 else 6))}
    var sets by remember{mutableStateOf(emptyList<LimitedSet>())}
    var participate by remember{mutableStateOf(true)}
    val bundled=bundledSets()
    val setCode=config.setCode
    fun use(set:LimitedSet){
        config=config.copy(setName=set.name,size=set.size,art=null,setCode=set.code)
    }
    LaunchedEffect(Unit){
        sets=try{c.request(mapOf("op" to "sets")).sets.orEmpty()}catch(_:Exception){emptyList()}
        if(config.setName.isEmpty())sets.firstOrNull()?.let{use(it)}
    }
    LaunchedEffect(setCode){
        if(setCode.isNotEmpty() && (setCode!=original?.setCode || config.art==null)){
            val art=try { cache.dao.limitedArtwork(setCode) }
            catch(cancel:CancellationException){throw cancel}
            catch(_:Exception){null}
            config=config.copy(art=art)
        }
    }
    val defaultName=(config.setName.ifEmpty{"Mixed sets"}+" "+if(draft)"Draft" else "Prerelease").take(64)
    Column(Modifier.fillMaxSize().pageInsets().padding(horizontal=8.dp)){
        GlassPage(header={
            MobileBar(if(original==null)title else "Event settings",close,actionWidth=86.dp){
                Button(colors=goldButtonColors(),enabled=!c.busy,onClick={
                    with(config){
                        c.action(if(original==null)"create" else "settings","kind" to kind,"name" to name.trim().ifBlank{defaultName},
                            "setName" to setName.ifBlank{"Mixed sets"},"setCode" to setCode,"art" to art.orEmpty(),"startAt" to startAt,
                            "location" to location.trim(),"capacity" to capacity,"guests" to guests,"ghosting" to ghosting,
                            "participate" to participate,"packs" to packs,"size" to size,"pickTimer" to pickTimer,
                            "autoReady" to autoReady,"review" to review,"buildMinutes" to buildMinutes,
                            "roundMinutes" to roundMinutes,"rounds" to rounds,"bestOf" to bestOf,"confirm" to confirm,completed=close)
                    }
                },contentPadding=PaddingValues(horizontal=12.dp)){
                    Text(if(original==null)"Create" else "Save",fontWeight=FontWeight.Bold)
                }
            }
            if(c.problem.isNotEmpty())Text(c.problem,color=IssueRed)
        }){inset->
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top=inset+6.dp,bottom=16.dp)){
                Frame("Event"){
                    OutlinedTextField(config.name,{config=config.copy(name=it.take(64))},Modifier.fillMaxWidth(),singleLine=true,
                        label={Text("Event name")},placeholder={Text(defaultName)})
                    EventSetPicker(config.setName,sets.ifEmpty{bundled},::use)
                    OutlinedTextField(config.location,{config=config.copy(location=it.take(100))},Modifier.fillMaxWidth(),
                        singleLine=true,label={Text("Location (optional)")})
                    EventSchedule(config.startAt){config=config.copy(startAt=it)}
                    EventCounter("Players",config.capacity,2..16){config=config.copy(capacity=it)}
                    if(original==null)EventToggle("I’m playing",participate){participate=it}
                    EventToggle("Allow guest players",config.guests){config=config.copy(guests=it)}
                    EventToggle("Allow ghosting",config.ghosting){config=config.copy(ghosting=it)}
                    if(config.ghosting)Text(ghostRules,color=Muted,fontSize=13.sp,lineHeight=18.sp)
                }
                EventSection(if(draft)"Draft settings" else "Sealed settings",true){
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
                EventSection("Tournament · Swiss"){
                    EventCounter("Rounds",config.rounds,0..10){config=config.copy(rounds=it)}
                    EventCounter("Round duration",config.roundMinutes,5..180,5," min"){config=config.copy(roundMinutes=it)}
                    Choice("Match format",listOf("Best of 1","Best of 3"),"Best of "+config.bestOf){
                        config=config.copy(bestOf=if(it.endsWith("1"))1 else 3)
                    }
                    EventToggle("Confirm opponent’s score",config.confirm){config=config.copy(confirm=it)}
                }
            }
        }
    }
}

internal const val ghostRules="Ghost players play for free. Scan or search for every card in each opened booster, then return those cards to the organizer after play. You and the organizer can review the saved lists later."
