package com.mtgdeckhand.app

import android.app.Application
import androidx.compose.material.icons.filled.Close
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.Alignment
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
    val left:Int?,val error:String?,val retryAfter:Int?,val sources:List<Rule>?=null)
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
    var draft by mutableStateOf(TextFieldValue())
    val question get()=draft.text
    private var names:Deferred<List<String>>?=null
    suspend fun catalogNames():List<String>{
        val request=names?:viewModelScope.async{
            try{api.judgeNames().data}
            catch(e:CancellationException){throw e}
            catch(_:Exception){emptyList()}
        }.also{names=it}
        return request.await()
    }
    var resolving by mutableStateOf(false)
    var previous by mutableStateOf(listOf<String>())
    private var lastCards=listOf<OracleRow>()
    fun followUp(){
        previous=(previous+asked).takeLast(2)
        cards=lastCards
        draft=TextFieldValue()
        result=null
        status=""
        rules=emptyList()
    }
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
    fun ask(cookie:String?,dao:OracleDao){
        if(busy || wait>0)return
        busy=true
        result=null
        rules=emptyList()
        asked=question.trim()
        val q=asked

        status="Finding relevant rules…"
        job=viewModelScope.launch{
            try{
                val attached=(cards+mentionedCards(q,dao::facts)).distinctBy{it.id}
                if(attached.size>5){
                    status="Use up to five different cards in one question."
                    return@launch
                }
                lastCards=attached
                val context=attached.map{mapOf("name" to it.name,"type" to it.type,"oracle" to it.rules)}
                rules=withContext(Dispatchers.IO){
                    runCatching{excerpts(q,rules())}.getOrDefault(emptyList())
                }
                if(rules.isEmpty() && context.isEmpty()){
                    status="Include a rules keyword, rule number or card to give the judge context."
                    return@launch
                }
                val payload=Gson().toJson(mapOf("previous" to previous,"device" to device,"q" to q,"cards" to context,"rules" to rules))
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
                final.sources?.let{rules=it}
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
    var reference by rememberSaveable{mutableStateOf(false)}
    if(reference){
        androidx.activity.compose.BackHandler{reference=false}
        Reference("Comprehensive rules",cache,{},{reference=false})
        return
    }
    MobileBar("Ask AI Judge",close){
        HeaderIconButton(onClick={reference=true}){
            Icon(androidx.compose.ui.res.painterResource(R.drawable.web_library),"Comprehensive rules")
        }
    }
    var focused by remember{mutableStateOf(false)}
    val typing=WindowInsets.ime.getBottom(androidx.compose.ui.platform.LocalDensity.current)>0
    val fragment=if(focused && !model.busy)activeMention(model.draft) else null
    val matches by produceState<Pair<String,List<String>>?>(null,fragment,cache.edition,cache.supplements){
        value=null
        if(fragment!=null){
            delay(85)
            val local=cache.dao.find(fragment.lowercase(),0).take(12).map{it.name}
            value=fragment to local
            if(fragment.length>=3 && local.none{it.equals(fragment,true)}){
                val extra=model.catalogNames()
                val merged=withContext(Dispatchers.Default){
                    (local+extra.filter{it.startsWith(fragment,true)}).distinct()
                        .sortedWith(compareBy<String>{!it.startsWith(fragment,true)}.thenBy{it.length}).take(12)
                }
                value=fragment to merged
            }
        }
    }
    val scope=rememberCoroutineScope()
    val suggestions=matches?.takeIf{it.first==fragment}?.second.orEmpty()
    val palette = MaterialTheme.colorScheme
    MaterialTheme(colorScheme=palette.copy(primary=Accent, onPrimary=palette.onSecondary)){
        Column(Modifier.fillMaxSize()){
        if(suggestions.isNotEmpty()){
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())){
                suggestions.forEach{name->
                    val completed=insertMention(model.draft,name)
                    Row(Modifier.fillMaxWidth().clickable(enabled=completed.text.length<=500){
                        model.draft=completed
                        model.resolving=true
                        scope.launch{
                            try{
                                if(cache.dao.lookup("",name.lowercase())==null){
                                    cache.completeDeck(listOf(name)){}
                                    if(cache.dao.lookup("",name.lowercase())==null)
                                        model.status="Couldn’t load $name. Check your connection and reselect the card."
                                }
                            }finally{model.resolving=false}
                        }
                    }
                        .heightIn(min=48.dp).padding(horizontal=12.dp,vertical=6.dp),verticalAlignment=Alignment.CenterVertically){
                        Text("@",color=Accent)
                        Text(name,Modifier.padding(start=8.dp),fontWeight=FontWeight.SemiBold)
                    }
                    HorizontalDivider(color=Foreground.copy(.1f))
                }
            }
        }else{
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(bottom=12.dp)){
            if(model.previous.isEmpty() && model.result==null && !model.busy && model.status.isBlank()){
                Intro("Rules companion","Ask the AI judge.","Describe the situation. Type @ and a card name to include its Oracle text.")
                CategoryLabel("Try one")
                for(example in listOf("Can I respond to a mana ability?","How do trample and deathtouch work together?",
                    "Does blinking my commander increase commander tax?")){
                    HubRow(R.drawable.web_gavel,example,""){model.draft=TextFieldValue(example,TextRange(example.length))}
                }
            }
            if(model.status.isNotEmpty())Text(model.status,Modifier.padding(vertical=8.dp),color=Accent)
            val uncertain=!model.busy && model.result?.confident==false && model.rules.isNotEmpty()
            @Composable fun sources(){
                val cites=model.result?.cites.orEmpty()
                Text("Comprehensive Rules",Modifier.padding(vertical=12.dp),color=Accent)
                model.rules.sortedByDescending{it.n in cites}.take(maxOf(4,cites.size)).forEach{
                    Text(it.n+if(it.n in cites)" · cited" else "",color=Mint)
                    Text(it.t,Modifier.padding(bottom=10.dp),fontSize=14.sp)
                }
            }
            if(uncertain)Frame{sources()}
            model.result?.let{result->Frame("Ruling"){
                if(uncertain && !result.answer.isNullOrBlank())Text("AI interpretation",color=Accent)
                if(model.asked!=model.question.trim())Text(model.asked,color=Mint)
                result.answer?.let{Text(it,fontWeight=FontWeight.Bold)}
                result.reasoning?.let{Text(it,Modifier.padding(vertical=8.dp))}
                if(!model.busy && !result.answer.isNullOrBlank())TextButton(onClick={model.followUp()}){Text("Follow up")}
                result.left?.let{Text("$it remaining today",fontSize=12.sp,color=Mint)}
            }}
            if(!uncertain && !model.busy && model.rules.isNotEmpty())Frame{sources()}
        }
        }
        if(model.previous.isNotEmpty())Row(verticalAlignment=Alignment.CenterVertically){
            Text("Following up on: "+model.previous.last(),Modifier.weight(1f),maxLines=1,overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis,fontSize=12.sp)
            TextButton(enabled=!model.busy,onClick={model.previous=emptyList();model.cards=emptyList()}){Text("New topic")}
        }
        HorizontalDivider(color=Foreground.copy(.13f))
        if(model.cards.isNotEmpty())Row(Modifier.horizontalScroll(rememberScrollState())){
            model.cards.forEach{card->InputChip(true,{model.cards=model.cards-card},{Text(card.name+" ×")},enabled=!model.busy)}
        }
        Row(Modifier.fillMaxWidth().padding(vertical=10.dp),verticalAlignment=Alignment.CenterVertically,
            horizontalArrangement=Arrangement.spacedBy(8.dp)){
            OutlinedTextField(model.draft,{if(it.text.length<=500)model.draft=it},Modifier.weight(1f).onFocusChanged{focused=it.isFocused},
                shape=androidx.compose.foundation.shape.RoundedCornerShape(18.dp),enabled=!model.busy,
                placeholder={Text("Ask a question… @card")},minLines=1,maxLines=if(typing)3 else 5,
                leadingIcon={IconButton(enabled=!model.busy && model.cards.size<5,onClick={picker=true}){
                    Icon(androidx.compose.ui.res.painterResource(R.drawable.web_plus),"Attach card",tint=Accent)
                }})
            Column(horizontalAlignment=Alignment.CenterHorizontally){
                Box(contentAlignment=Alignment.Center){
                    FilledIconButton(modifier=Modifier.size(52.dp),enabled=model.busy || (!model.resolving && model.wait==0 && model.question.trim().length>=4),
                        colors=IconButtonDefaults.filledIconButtonColors(containerColor=Accent,contentColor=palette.onSecondary,
                            disabledContainerColor=androidx.compose.ui.graphics.Color(0xff65676b),
                            disabledContentColor=androidx.compose.ui.graphics.Color.White),
                        onClick={if(model.busy)model.stop() else {focus.clearFocus();model.ask(account.sessionCookie(),cache.dao)}}){
                        if(model.busy)Icon(androidx.compose.material.icons.Icons.Default.Close,"Stop")
                        else Icon(androidx.compose.ui.res.painterResource(R.drawable.web_gavel),"Ask")
                    }
                    if(model.busy || model.wait>0)CircularProgressIndicator(Modifier.size(52.dp),strokeWidth=2.dp)
                }
                Text(if(model.wait>0)"${model.wait}s" else "${model.question.length}/500",fontSize=11.sp,color=Muted)
            }
        }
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
}
