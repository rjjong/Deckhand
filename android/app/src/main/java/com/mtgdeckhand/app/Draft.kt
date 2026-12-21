package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.google.gson.Gson
import kotlinx.coroutines.delay
import kotlin.math.*

data class Pairing(val a:String,val b:String?,val result:String=if(b==null)"A" else "")
data class DraftState(val seats:List<String>,val rounds:List<List<Pairing>> = emptyList(),
    val size:Int=14,val step:Int=0,val end:Long=0,val remaining:Int=0){
    val maxRounds get()=ceil(log2(seats.size.toDouble())).toInt()
    val pack get()=step/size+1
    val left get()=size-step%size
    val seconds get()=if(left==1)60+30*(pack-1) else listOf(0,0,5,5,5,10,10,15,20,20,25,25,30,35,40,40)[left]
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
    var reset by remember{mutableStateOf(false)}
    val d=draft
    Header("Draft tools"){
        if(d!=null)TextButton(onClick={reset=true}){Text("Reset")}
        TextButton(onClick=close){Text("Back")}
    }
    Column(Modifier.verticalScroll(rememberScrollState())){
        if(d==null){
            OutlinedTextField(names,{names=it.take(800)},Modifier.fillMaxWidth(),label={Text("One player per line")},minLines=4)
            val players=names.lines().map{it.trim()}.filter{it.isNotBlank()}
            val valid=players.size in 2..16 && players.distinctBy{it.lowercase()}.size==players.size
            if(!valid)Text("Enter 2–16 distinct names.")
            Choice("Cards per pack",listOf("12","13","14","15"),size.toString()){size=it.toInt()}
            Button(enabled=valid,onClick={prefs.edit().putString("players",names).apply();save(DraftState(players.shuffled(),size=size))}){Text("Shuffle seats")}
        }else if(d.rounds.isEmpty()){
            var now by remember{mutableLongStateOf(System.currentTimeMillis())}
            LaunchedEffect(d.end){
                if(d.end>0){
                    while(System.currentTimeMillis()<d.end){now=System.currentTimeMillis();delay(200)}
                    save(d.advance(d.end))
                }
            }
            if(d.step<3*d.size-1){
                val time=if(d.end>0)max(0,((d.end-now+999)/1000).toInt()) else d.remaining.takeIf{it>0}?:d.seconds
                Text("Pack ${d.pack} · "+if(d.left==1)"Review" else "Pick ${d.size-d.left+1} · Pass "+if(d.pack==2)"right" else "left",color=Gold)
                Text("%02d:%02d".format(time/60,time%60),style=MaterialTheme.typography.displayMedium)
                Row{
                    Button(onClick={
                        now=System.currentTimeMillis()
                        save(if(d.end>0)d.copy(end=0,remaining=time) else d.copy(end=now+time*1000))
                    }){Text(if(d.end>0)"Pause" else "Start")}
                    TextButton(onClick={save(d.advance(System.currentTimeMillis()))}){Text("Next")}
                }
            }
            Text("Seating order",color=Gold)
            d.seats.forEachIndexed{i,p->Text("${i+1} · $p",Modifier.padding(vertical=4.dp))}
            Button(onClick={save(d.nextRound())}){Text("Start pairings")}
        }else{
            val round=d.rounds.last()
            Text("Round ${d.rounds.size} / ${d.maxRounds}",color=Gold)
            round.forEachIndexed{i,p->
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
            val ready=round.all{it.result.isNotBlank()}
            if(d.rounds.size<d.maxRounds)Button(enabled=ready,onClick={save(d.nextRound())}){Text("Next round")}
            Text(if(ready && d.rounds.size==d.maxRounds)"Final standings" else "Standings",color=Gold)
            d.standings().forEachIndexed{i,p->Text("${i+1}. $p · ${d.points(p)} pts",Modifier.padding(vertical=4.dp))}
        }
    }
    if(reset)AlertDialog(onDismissRequest={reset=false},title={Text("Reset this draft?")},
        confirmButton={TextButton(onClick={save(null);reset=false}){Text("Reset")}},
        dismissButton={TextButton(onClick={reset=false}){Text("Cancel")}})
}
