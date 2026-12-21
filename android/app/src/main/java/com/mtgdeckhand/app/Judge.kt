package com.mtgdeckhand.app

import android.app.Application
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.google.gson.Gson
import com.google.gson.JsonParser
import kotlinx.coroutines.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.BufferedReader
import java.io.File
import java.util.UUID
import java.util.concurrent.TimeUnit

data class Rule(val n:String,val t:String)
data class Ruling(val answer:String?,val reasoning:String?,val confident:Boolean,val cites:List<String>?,
    val left:Int?,val error:String?,val retryAfter:Int?)
private val words=Regex("[a-z0-9]+")
private val ignore="what when how work works does this that have with from will then their them they card cards would could which there into player your opponent creature spell".split(" ").toSet()

fun excerpts(question:String,rules:List<Rule>):List<Rule>{
    val keys=words.findAll(question.lowercase()).map{it.value}.filter{it.length>2 && it !in ignore}.toSet()
    val numbers=Regex("""\b\d{3}(?:\.\d+[a-z]?)?\b""").findAll(question).map{it.value}.toSet()
    // A keyword heading such as 702.9 is followed by the operative rules 702.9a, b, etc.
    val normalized=" "+words.findAll(question.lowercase()).joinToString(" "){it.value}+" "
    val heading=Regex("""70[12][.]\d+""")
    val sections=rules.filter{rule->
        heading.matches(rule.n) && (rule.n in numbers ||
            " "+words.findAll(rule.t.lowercase()).joinToString(" "){it.value}+" " in normalized)
    }.map{it.n}.toSet()
    val ranked=rules.mapNotNull{rule->
        val text=rule.t.lowercase()
        val hits=keys.count{it in text}
        val points=when{
            rule.n in numbers->10000
            rule.n.dropLastWhile{it.isLetter()} in sections->9000+hits
            hits==0->return@mapNotNull null
            else->hits*100+if(keys.any{text.startsWith(it)})25 else 0
        }
        points to rule
    }
    val ordered=ranked.sortedByDescending{it.first}
    return (if(sections.isNotEmpty())ordered.filter{it.first>=9000 || it.first>=200}
        else ordered).take(24).map{it.second}
}

fun readRuling(reader:BufferedReader,stream:Boolean,progress:(Ruling)->Unit):Ruling{
    val gson=Gson()
    if(!stream)return requireNotNull(gson.fromJson(reader,Ruling::class.java))
    var event=""
    while(true){
        val line=reader.readLine()?:error("Incomplete response")
        if(line.startsWith("event:"))event=line.substringAfter(':').trim()
        if(line.startsWith("data:")){
            val value=gson.fromJson(line.substringAfter(':'),Ruling::class.java)
            if(event=="result")return value
            if(event=="progress")progress(value)
        }
    }
}

class JudgeModel(app:Application):AndroidViewModel(app){
    private val http=OkHttpClient.Builder().followRedirects(false).retryOnConnectionFailure(false)
        .readTimeout(40,TimeUnit.SECONDS).callTimeout(105,TimeUnit.SECONDS).build()
    private val prefs=app.getSharedPreferences("judge",0)
    private val device=prefs.getString("id",null)?:UUID.randomUUID().toString().also{prefs.edit().putString("id",it).apply()}
    private val file=File(app.cacheDir,"judge-rules.json")
    private var call:Call?=null
    private var job:Job?=null
    var busy by mutableStateOf(false)
    var result by mutableStateOf<Ruling?>(null)
    var rules by mutableStateOf<List<Rule>>(emptyList())
    var status by mutableStateOf("")
    var question by mutableStateOf("")
    var asked by mutableStateOf("")
    var cards by mutableStateOf(listOf<OracleRow>())
    var wait by mutableIntStateOf(0)
    fun rules():List<Rule>{
        fun parse(json:String)=JsonParser.parseString(json).asJsonObject.entrySet().mapNotNull{(_,value)->
            if(!value.isJsonObject)return@mapNotNull null
            val obj=value.asJsonObject
            val n=obj["ruleNumber"]?.asString?:return@mapNotNull null
            val text=obj["ruleText"]?.asString?:return@mapNotNull null
            Rule(n,text)
        }.also{require(it.size>1000)}
        if(!file.exists() || System.currentTimeMillis()-file.lastModified()>604800000L){
            try{
                val req=Request.Builder().url("https://api.academyruins.com/cr").build()
                val json=http.newCall(req).execute().use{check(it.isSuccessful);it.body!!.string()}
                val parsed=parse(json)
                file.writeText(json)
                return parsed
            }catch(e:Exception){if(!file.exists())throw e}
        }
        return parse(file.readText())
    }
    fun stop(){
        job?.cancel();call?.cancel();call=null;busy=false;result=null;status="Cancelled."
    }
    override fun onCleared(){call?.cancel()}
    fun ask(cookie:String?){
        if(busy || wait>0)return
        busy=true
        result=null
        rules=emptyList()
        asked=question.trim()
        val q=asked
        val context=cards.map{mapOf("name" to it.name,"type" to it.type,"oracle" to it.rules)}
        status="Finding relevant rules…"
        job=viewModelScope.launch{
            try{
                rules=withContext(Dispatchers.IO){excerpts(q,rules())}
                if(rules.isEmpty() && context.isEmpty()){
                    status="Include a rules keyword, rule number or card to give the judge context."
                    return@launch
                }
                val payload=Gson().toJson(mapOf("device" to device,"q" to q,"cards" to context,"rules" to rules))
                val request=Request.Builder().url("https://mtgdeckhand.com/api/judge")
                    .header("Accept","text/event-stream").apply{if(cookie!=null)header("Cookie",cookie)}
                    .post(payload.toRequestBody("application/json".toMediaType())).build()
                val pending=http.newCall(request)
                call=pending
                status="Asking the judge…"
                val scope=this
                val final=withContext(Dispatchers.IO){
                    pending.execute().use{response->
                        val stream=response.header("Content-Type").orEmpty().contains("text/event-stream")
                        readRuling(response.body!!.charStream().buffered(),stream){partial->
                            scope.launch(Dispatchers.Main){if(call===pending)result=partial}
                        }
                    }
                }
                result=final
                status=when(final.error){
                    "busy"->"The judge is helping another player."
                    "limit","quota"->"Daily question limit reached."
                    "cooldown"->"Please wait before asking again."
                    "context"->"Try a shorter question or fewer cards."
                    null->if(final.answer.isNullOrBlank())"No ruling available." else if(final.confident)"AI ruling · verify against the rules below." else "Uncertain ruling · check the rules below."
                    else->"Judge unavailable. Check the rules below."
                }
                wait=final.retryAfter?.coerceIn(0,86400)?:0
                if(wait>0)viewModelScope.launch{while(wait>0){delay(1000);wait--}}
            }catch(e:CancellationException){throw e}
            catch(_:Exception){ensureActive();result=null;status="Couldn’t load the rules or reach the judge. Try again."}
            finally{if(isActive){call=null;busy=false}}
        }
    }
}

@Composable
fun Judge(account:AccountModel,cache:OfflineCards,close:()->Unit,model:JudgeModel=viewModel()){
    var picker by rememberSaveable{mutableStateOf(false)}
    val focus=LocalFocusManager.current
    Header("Ask AI Judge","DECKHAND"){TextButton(onClick=close){Text("Back")}}
    Column(Modifier.verticalScroll(rememberScrollState())){
        OutlinedTextField(model.question,{model.question=it.take(500)},Modifier.fillMaxWidth(),
            enabled=!model.busy,label={Text("Rules question")},minLines=2,maxLines=5)
        Row(Modifier.horizontalScroll(rememberScrollState())){
            model.cards.forEach{card->InputChip(true,{model.cards=model.cards-card},{Text(card.name+" ×")},enabled=!model.busy)}
        }
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
            TextButton(enabled=!model.busy && model.cards.size<5,onClick={picker=true}){Text("Attach card")}
            if(model.busy)TextButton(onClick=model::stop){Text("Stop")}
            else Button(enabled=model.wait==0 && model.question.trim().length>=4,onClick={
                focus.clearFocus();model.ask(account.sessionCookie())
            }){Text(if(model.wait>0)"Wait ${model.wait}s" else "Ask")}
        }
        if(model.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(model.status.isNotEmpty())Text(model.status,Modifier.padding(vertical=8.dp),color=Gold)
        val uncertain=!model.busy && model.result?.confident==false && model.rules.isNotEmpty()
        @Composable fun sources(){
            val cites=model.result?.cites.orEmpty()
            Text("Comprehensive Rules",Modifier.padding(vertical=12.dp),color=Gold)
            model.rules.sortedByDescending{it.n in cites}.take(maxOf(4,cites.size)).forEach{
                Text(it.n+if(it.n in cites)" · cited" else "",color=Mint)
                Text(it.t,Modifier.padding(bottom=10.dp),fontSize=14.sp)
            }
        }
        if(uncertain)sources()
        model.result?.let{result->
            if(uncertain && !result.answer.isNullOrBlank())Text("AI interpretation",color=Gold)
            if(model.asked!=model.question.trim())Text(model.asked,color=Mint)
            result.answer?.let{Text(it,fontWeight=FontWeight.Bold)}
            result.reasoning?.let{Text(it,Modifier.padding(vertical=8.dp))}
            result.left?.let{Text("$it remaining today",fontSize=12.sp,color=Mint)}
        }
        if(!uncertain && !model.busy && model.rules.isNotEmpty())sources()
    }
    if(picker){
        var query by remember{mutableStateOf("")}
        val found by produceState<List<OracleRow>>(emptyList(),query){
            value=if(query.isBlank())emptyList() else cache.dao.find(query.trim().lowercase(),0).take(12)
        }
        AlertDialog(onDismissRequest={picker=false},title={Text("Attach Oracle text")},text={
            Column(Modifier.verticalScroll(rememberScrollState())){
                OutlinedTextField(query,{query=it},label={Text("Card name")},singleLine=true)
                found.forEach{card->TextButton(enabled=card !in model.cards,onClick={model.cards=model.cards+card;picker=false}){Text(card.name)}}
            }
        },confirmButton={TextButton(onClick={picker=false}){Text("Cancel")}})
    }
}
