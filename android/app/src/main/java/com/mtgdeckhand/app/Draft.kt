package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.shape.RoundedCornerShape
import com.google.gson.Gson
import kotlinx.coroutines.delay
import kotlin.math.*

data class Pairing(val a:String,val b:String?,val result:String=if(b==null)"A" else "")
data class DraftState(val seats:List<String>,val rounds:List<List<Pairing>> = emptyList(),
    val size:Int=14,val step:Int=0,val end:Long=0,val remaining:Int=0,val untimed:Boolean=false){
    val maxRounds get()=ceil(log2(seats.size.toDouble())).toInt()
    val pack get()=step/size+1
    val left get()=size-step%size
    val seconds get()=if(left==1)60+30*(pack-1) else listOf(0,0,5,5,5,10,10,15,20,20,25,25,30,35,40,40)[left.coerceAtMost(15)]
    fun advance(now:Long):DraftState{
        val next=copy(step=step+1,end=0,remaining=0)
        return if(end==0L || next.left==size || next.step>=3*size-1)next else next.copy(end=now+next.seconds*1000)
    }
    fun points(name:String)=rounds.flatten().sumOf{pair->
        when{
            name!=pair.a && name!=pair.b->0
            pair.result=="D"->1
            pair.result=="A" && name==pair.a || pair.result=="B" && name==pair.b->3
            else->0
        }.toLong()
    }.toInt()
    fun standings()=seats.sortedByDescending{points(it)}
    fun nextRound():DraftState{
        val pool=standings().toMutableList()
        val previous=rounds.flatten()
        val pairs=mutableListOf<Pairing>()
        if(pool.size%2!=0){
            val bye=pool.lastOrNull{p->previous.none{it.a==p && it.b==null}}?:pool.last()
            pool.remove(bye)
            pairs.add(Pairing(bye,null))
        }
        if(rounds.isEmpty()){
            val half=pool.size/2
            repeat(half){pairs.add(Pairing(pool[it],pool[it+half]))}
        }else while(pool.isNotEmpty()){
            val a=pool.removeAt(0)
            val b=pool.firstOrNull{b->previous.none{(it.a==a && it.b==b)||(it.a==b && it.b==a)}}?:pool.first()
            pool.remove(b)
            pairs.add(Pairing(a,b))
        }
        return copy(rounds=rounds+listOf(pairs),end=0)
    }
}

@Composable
fun DraftTools(close:()->Unit){
    val prefs=LocalContext.current.getSharedPreferences("draft",0)
    val gson=remember{Gson()}
    var draft by remember{mutableStateOf(prefs.getString("active",null)?.let{gson.fromJson(it,DraftState::class.java)})}
    fun save(next:DraftState?){draft=next;prefs.edit().putString("active",next?.let{gson.toJson(it)}).apply()}
    var names by remember{mutableStateOf(prefs.getString("players","").orEmpty())}
    var size by remember{mutableIntStateOf(14)}
    var setName by remember{mutableStateOf("Mixed sets")}
    var pickTimer by remember{mutableStateOf(false)}
    var reset by remember{mutableStateOf(false)}
    val d=draft
    MobileBar("Draft tools",close){
        if(d!=null || names.isNotEmpty())HeaderIconButton(onClick={reset=true}){
            Icon(androidx.compose.ui.res.painterResource(R.drawable.web_history),"Reset draft")
        }
    }
    val done=d!=null && d.rounds.size==d.maxRounds && d.rounds.lastOrNull()?.all{it.result.isNotBlank()}==true
    val phase=when{
        d==null->0
        done->4
        d.rounds.isNotEmpty()->3
        d.step==0 && d.end==0L && d.remaining==0->1
        else->2
    }
    val steps=listOf("Players","Seats","Draft","Rounds","Results")
    Row(Modifier.fillMaxWidth().padding(top=6.dp)){
        steps.forEachIndexed{i,title->
            Column(Modifier.weight(1f),horizontalAlignment=Alignment.CenterHorizontally){
                Text(title,fontSize=12.sp,color=if(phase==i)Foreground else Muted,fontWeight=FontWeight.Bold)
                Spacer(Modifier.height(6.dp))
                HorizontalDivider(color=if(i<=phase)Accent else Foreground.copy(.14f),thickness=2.dp)
            }
        }
    }
    key(phase){
    Column(Modifier.verticalScroll(rememberScrollState())){
        Intro("Draft tools",listOf("Gather your pod.","Find your seat.","Make your picks.","Play the round.","See the results.")[phase],
            listOf("Add 2–16 players and choose your pack size. Seats are assigned at random.","Settle around the table and get ready to pass the packs.",
                "Follow the pack direction and keep the table moving.","Check your pairing and record each result.","Your final standings and match results.")[phase])
        if(d==null){
            val players=names.lines().map{it.trim()}.filter{it.isNotBlank()}
            var input by androidx.compose.runtime.saveable.rememberSaveable{mutableStateOf("")}
            val additions=input.lines().map{it.trim()}.filter{it.isNotEmpty()}
            val combined=players+additions
            val valid=combined.size<=16 && combined.distinctBy{it.lowercase()}.size==combined.size
            fun update(list:List<String>){
                names=list.joinToString("\n")
                prefs.edit().putString("players",names).apply()
            }
            Frame("Players · ${players.size}"){
                OutlinedTextField(input,{input=it.take(800)},Modifier.fillMaxWidth(),label={Text("Player name")},maxLines=4,
                    trailingIcon={IconButton(enabled=valid && additions.isNotEmpty(),onClick={update(combined);input=""}){
                        Icon(androidx.compose.ui.res.painterResource(R.drawable.web_plus),"Add player")
                    }})
                if(!valid)Text("Use up to 16 different names.",color=MaterialTheme.colorScheme.error)
                players.forEachIndexed{i,name->
                    Row(verticalAlignment=Alignment.CenterVertically){
                        Text("${i+1}",Modifier.padding(end=12.dp),fontWeight=FontWeight.Bold,color=AccentText)
                        Text(name,Modifier.weight(1f))
                        IconButton(onClick={update(players.filterIndexed{index,_->index!=i})}){Text("×")}
                    }
                }
            }
            Frame{
                EventSetPicker(setName,bundledSets()){setName=it.name;size=it.size}
                EventCounter("Cards per booster",size,5..24){size=it}
                EventToggle("Pick timer",pickTimer){pickTimer=it}
                Button(colors=goldButtonColors(),enabled=valid && combined.size>=2,modifier=Modifier.fillMaxWidth(),onClick={
                    update(combined);save(DraftState(combined.shuffled(),size=size,untimed=!pickTimer))
                }){Text("Seat the players")}
            }
        }else if(d.rounds.isEmpty()){
            var now by remember{mutableLongStateOf(System.currentTimeMillis())}
            LaunchedEffect(d.end){
                if(d.end>0){
                    while(System.currentTimeMillis()<d.end){now=System.currentTimeMillis();delay(200)}
                    save(d.advance(d.end))
                }
            }
            if(d.untimed && d.pack<=3){
                Frame("Pack ${d.pack} of 3"){
                    Text(if(d.pack==2)"Pass right" else "Pass left",color=AccentText)
                    if(d.pack<3)EventAction("Open next booster"){save(d.copy(step=d.step+d.size))}
                }
            }else if(!d.untimed && d.step<3*d.size-1){
                val time=if(d.end>0)max(0,((d.end-now+999)/1000).toInt()) else d.remaining.takeIf{it>0}?:d.seconds
                Frame("Pick timer"){
                Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally){
                Text("Pack ${d.pack} · "+if(d.left==1)"Review" else "Pick ${d.size-d.left+1} · Pass "+if(d.pack==2)"right" else "left",color=AccentText)
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text("%02d:%02d".format(time/60,time%60),fontFamily=Cinzel,fontSize=44.sp,lineHeight=54.sp,fontWeight=FontWeight.Bold)
                    if(d.remaining>0)Icon(androidx.compose.ui.res.painterResource(R.drawable.event_pause),"Paused",Modifier.size(32.dp),tint=Gold)
                }
                Row{
                    Button(colors=goldButtonColors(),onClick={
                        now=System.currentTimeMillis()
                        save(if(d.end>0)d.copy(end=0,remaining=time) else d.copy(end=now+time*1000))
                    }){Text(if(d.end>0)"Pause" else "Start")}
                    TextButton(onClick={save(d.advance(System.currentTimeMillis()))}){Text("Next")}
                }
            }
            }
            }
            Frame("Seating order"){
            d.seats.forEachIndexed{i,p->
                Row(Modifier.fillMaxWidth().padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically){
                    Text("${i+1}",Modifier.background(Accent.copy(.12f),RoundedCornerShape(9.dp)).padding(8.dp),color=AccentText)
                    Text(p,Modifier.padding(start=12.dp),fontWeight=FontWeight.Bold)
                }
            }
            }
            HubRow(R.drawable.web_draft,"Start pairings","Finish drafting and play round one"){save(d.nextRound())}
        }else{
            val round=d.rounds.last()
            Text("Round ${d.rounds.size} / ${d.maxRounds}",color=AccentText)
            round.forEachIndexed{i,p->
                Frame("Table ${i+1}"){
                if(p.b==null)Text("${p.a} · Bye")
                else{
                    Text("${p.a} vs ${p.b}")
                    Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                        for((key,label) in listOf("A" to p.a,"D" to "Draw","B" to p.b)){
                            FilterChip(p.result==key,{
                                val updated=round.toMutableList()
                                updated[i]=p.copy(result=key)
                                save(d.copy(rounds=d.rounds.dropLast(1)+listOf(updated)))
                            },{Text(label)})
                        }
                    }
                }
            }
            }
            val ready=round.all{it.result.isNotBlank()}
            if(d.rounds.size<d.maxRounds)Button(colors=goldButtonColors(),enabled=ready,onClick={save(d.nextRound())}){Text("Next round")}
            Frame(if(ready && d.rounds.size==d.maxRounds)"Final standings" else "Standings"){
            d.standings().forEachIndexed{i,p->Text("${i+1}. $p · ${d.points(p)} pts",Modifier.padding(vertical=4.dp))}
            }
        }
    }
    }
    if(reset)AlertDialog(onDismissRequest={reset=false},title={Text("Reset this draft?")},
        confirmButton={TextButton(onClick={if(d==null){names="";prefs.edit().remove("players").apply()};save(null);reset=false}){Text("Reset")}},
        dismissButton={TextButton(onClick={reset=false}){Text("Cancel")}})
}
