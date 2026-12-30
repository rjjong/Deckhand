package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.BitmapFactory
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.*

data class SharedChange(val ts:Long,val type:String,val name:String,val printing:String?,val undone:Boolean,val to:String?){
    fun preview()=DeckChange("preview",ts,type,name,printing,undone,to)
}
internal fun List<DeckChange>.sharedChanges()=filter{it.type!="created"}.sortedByDescending{it.ts}.take(30)
    .map{SharedChange(it.ts,it.type,it.name,it.printing,it.undone,it.to)}

data class SharedList(val n:String,val f:String,val a:String?,val a2:String?,val cp:String?,
    val c:List<String>,val s:List<String>?,val m:List<String>,val houseRules:Map<String,Boolean>?=null,val by:String?=null,val journal:List<SharedChange>?=null,val ds:String?=null,
    val creator:String?=null,val bracket:Int?=null,val federatedComments:Boolean=false)
data class LinkReply(val url:String,val qrCode:String)
data class SharedReply(val payload:SharedList)
internal fun sharedDeckId(link:String)=Regex("""https://mtgdeckhand[.]com(?:/share|/)?[?]deck=s([a-zA-Z0-9_-]{22})""")
    .matchEntire(link.trim())?.groupValues?.get(1)

internal suspend fun fetchSharedDeck(id:String)=service.fetch(id).payload

private interface Sharing {
    @Headers("Origin: https://mtgdeckhand.com")
    @POST("api/deck-share") suspend fun publish(@Header("Cookie") cookie:String?,@Body list:SharedList):LinkReply
    @GET("api/deck-share/{id}") suspend fun fetch(@Path("id") id:String):SharedReply
}
private val service by lazy{ Retrofit.Builder().baseUrl("https://mtgdeckhand.com/")
    .client(okhttp3.OkHttpClient.Builder().followRedirects(false).build())
    .addConverterFactory(GsonConverterFactory.create()).build().create(Sharing::class.java) }

fun sharedList(deck:Shelf,cards:List<Copy>):SharedList{
    fun names(board:String)=cards.filter{it.section==board}.flatMap{c->List(c.qty){c.name}}
    val leaders=names("Commander")
    require(leaders.size<=2){"Only two commanders can be shared."}
    val companions=names("Companion")
    require(companions.size<=1){"Only one companion can be shared."}
    return SharedList(deck.name,deck.format.lowercase(),leaders.firstOrNull(),leaders.getOrNull(1),
        companions.firstOrNull()?:deck.companion,names(""),names("Sideboard"),names("Maybeboard")+companions,deck.houseRules)
}

fun SharedList.exportText():String{
    var companion=cp
    fun board(names:List<String>)=names.filterNot{if(it==companion){companion=null;true}else false}
    val maybe=board(m)
    val side=board(s.orEmpty())
    return listOf("Commander" to listOfNotNull(a,a2),"Deck" to c,"Sideboard" to side,
        "Maybeboard" to maybe,"Companion" to listOfNotNull(cp)).filter{it.second.isNotEmpty()}
        .joinToString("\n\n"){(title,names)->title+"\n"+names.groupingBy{it}.eachCount().entries.joinToString("\n"){"${it.value} ${it.key}"}}
}

data class DeckLine(val name:String,val board:String)
fun parseList(text:String,numberedOnly:Boolean=false):List<DeckLine>{
    val cards=mutableListOf<DeckLine>()
    var board=""
    val sections=mapOf("commander" to "Commander","commanders" to "Commander","deck" to "",
        "main" to "","mainboard" to "","sideboard" to "Sideboard","maybeboard" to "Maybeboard","companion" to "Companion")
    val count=Regex("""^(\d+)[xX]?\s+(.+)$""")
    val edition=Regex("""\s+\([a-zA-Z0-9]+\)\s+\S+(?:\s+\*F\*)?$""")
    for(raw in text.lineSequence()){
        val line=raw.trim().removePrefix("\uFEFF")
        if(line.isBlank())continue
        val title=(if(numberedOnly)line else line.removePrefix("//").trim()).removeSuffix(":").lowercase()
        if(title in sections){board=sections.getValue(title);continue}
        if(!numberedOnly && (line.startsWith("//") || line.startsWith("#")))continue
        val match=count.matchEntire(line)
        if(numberedOnly)require(match!=null && match.groupValues[1].length<=3)
        val qty=match?.groupValues?.get(1)?.toIntOrNull()?:1
        require(qty in 1..300 && cards.size+qty<=300){"Import up to 300 cards."}
        val rawName=(match?.groupValues?.get(2)?:line).trim()
        if(numberedOnly)require(rawName.length in 1..200 && rawName.none{it<' ' || it=='<' || it=='>'})
        val name=rawName.replace(edition,"").trim()
        repeat(qty){cards.add(DeckLine(name,board))}
    }
    require(cards.isNotEmpty()){"Enter a deck list."}
    require(cards.count{it.board=="Commander"}<=2 && cards.count{it.board=="Companion"}<=1){"Check commander and companion counts."}
    return cards
}

// A cross-app list contains no deck ID or title. Keep it entirely in the
// read-only viewer until the user chooses Import deck.
internal fun sharedTextDeck(text:String):SharedList? {
    if(text.length !in 1..65536 || '\u0000' in text || Regex("https?://",RegexOption.IGNORE_CASE).containsMatchIn(text))return null
    val lines=try{parseList(text,numberedOnly=true)}catch(_:IllegalArgumentException){return null}
    val boards=lines.groupBy({it.board},{it.name})
    val main=boards[""]?:return null
    val leaders=boards["Commander"].orEmpty()
    val companion=boards["Companion"].orEmpty()
    return SharedList("Shared deck",if(leaders.isEmpty())"" else "commander",
        leaders.firstOrNull(),leaders.getOrNull(1),companion.firstOrNull(),main,
        boards["Sideboard"].orEmpty(),boards["Maybeboard"].orEmpty()+companion)
}

@Composable
fun ExportDeck(deck:Shelf,cards:List<Copy>,account:AccountModel,cache:OfflineCards,sharing:Boolean,close:()->Unit){
    val ctx=LocalContext.current
    val library=androidx.lifecycle.viewmodel.compose.viewModel<ScanModel>().library
    val scope=rememberCoroutineScope()
    val list=remember(deck,cards){runCatching{sharedList(deck,cards)}.getOrNull()}
    var link by remember{mutableStateOf<LinkReply?>(null)}
    var message by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    val proxyCount=cards.filter{it.proxy}.sumOf{it.qty}
    val pdf=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/pdf")){uri->
        if(uri!=null)scope.launch{
            busy=true
            try{
                withContext(Dispatchers.IO){
                    val names=cards.filter{it.proxy}.map{it.name.lowercase()}.distinct()
                    val rows=cache.dao.facts(names).associateBy{it.normalized}
                    requireNotNull(ctx.contentResolver.openOutputStream(uri)).use{proxySheet(it,cards,rows)}
                }
                message="Saved. Print A4 at actual size."
            }catch(e:CancellationException){throw e}
            catch(_:Exception){message="Couldn’t save the PDF."}
            finally{busy=false}
        }
    }
    val file=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")){uri->
        if(uri!=null && list!=null)scope.launch{
            message=withContext(Dispatchers.IO){
                try{requireNotNull(ctx.contentResolver.openOutputStream(uri)).bufferedWriter().use{it.write(list.exportText())};"Saved."}
                catch(_:Exception){"Couldn’t write the file."}
            }
        }
    }
    fun share(text:String){
        ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT,text),"Share deck"))
    }
    fun copy(value:String){
        ctx.getSystemService(android.content.ClipboardManager::class.java)
            .setPrimaryClip(android.content.ClipData.newPlainText(deck.name,value))
        message="Copied"
    }
    var attempt by remember{mutableIntStateOf(0)}
    LaunchedEffect(sharing,attempt){
        if(!sharing || list==null)return@LaunchedEffect
        busy=true
        message=""
        try{
            val history=if(account.active)deck.journal.orEmpty() else library.journal(deck.id).first()
            link=service.publish(account.sessionCookie(),list.copy(journal=history.sharedChanges()))
        }
        catch(e:CancellationException){throw e}
        catch(_:Exception){message="Couldn’t create the link."}
        finally{busy=false}
    }
    AlertDialog(onDismissRequest=close,title={Text(if(sharing)"Share deck" else "Export deck")},
        confirmButton={
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.End){
                if(sharing)link?.let{reply->
                    OutlinedButton(onClick={copy(reply.url)},border=BorderStroke(1.dp,Foreground),contentPadding=PaddingValues(horizontal=12.dp)){Text("Copy",color=Foreground)}
                    Spacer(Modifier.width(6.dp))
                    OutlinedButton(onClick={share(reply.url)},border=BorderStroke(1.dp,Accent),contentPadding=PaddingValues(horizontal=12.dp)){Text("Share",color=AccentText)}
                }
                TextButton(onClick=close){Text("Close")}
            }
        },
        text={Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
            horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(10.dp)){
            if(list==null)Text("Check the number of commanders and companions.")
            else if(sharing){
                val reply=link
                if(reply!=null){
                    val qr=remember(reply){
                        val bytes=Base64.decode(reply.qrCode.substringAfter(','),Base64.DEFAULT)
                        BitmapFactory.decodeByteArray(bytes,0,bytes.size).asImageBitmap()
                    }
                    Image(qr,"Deck QR code",Modifier.size(208.dp))
                    OutlinedCard(Modifier.fillMaxWidth()){
                        Text(reply.url,Modifier.padding(12.dp),maxLines=1,softWrap=false,
                            overflow=androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                    }
                }else if(busy)Loading(compact=true)
                else TextButton(onClick={attempt++}){Text("Retry")}
            }else{
                val text=remember(list){list.exportText()}
                OutlinedTextField(text,{},readOnly=true,modifier=Modifier.fillMaxWidth().height(280.dp))
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(onClick={copy(text)}){Text("Copy")}
                    Button(colors=goldButtonColors(),onClick={file.launch(deck.name.replace('/','-')+".txt")}){Text("Save .txt")}
                }
                if(proxyCount>0)TextButton(enabled=!busy && proxyCount<=300,onClick={pdf.launch("Deckhand-proxies.pdf")}){
                    Text("Proxy PDF · $proxyCount")
                }
            }
            if(message.isNotEmpty())Text(message,color=AccentText)
        }})

}

@Composable
internal fun rememberListPicker(failed:()->Unit,loaded:(String)->Unit):androidx.activity.result.ActivityResultLauncher<Array<String>>{
    val ctx=LocalContext.current
    val scope=rememberCoroutineScope()
    return rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
        if(uri!=null)scope.launch{
            try{
                val contents=withContext(Dispatchers.IO){
                    requireNotNull(ctx.contentResolver.openInputStream(uri)).bufferedReader().use{
                        val buffer=CharArray(65537)
                        var size=0
                        while(size<buffer.size){
                            val count=it.read(buffer,size,buffer.size-size)
                            if(count<0)break
                            size+=count
                        }
                        require(size in 1..65536)
                        String(buffer,0,size)
                    }
                }
                loaded(contents)
            }catch(e:CancellationException){throw e}
            catch(_:Exception){failed()}
        }
    }
}

@Composable
fun ImportDeck(cache:OfflineCards,cloud:Boolean,close:()->Unit,initial:SharedList?=null,initialText:String?=null,save:(Shelf,List<Copy>,Boolean)->Unit){
    val scope=rememberCoroutineScope()
    var name by remember{mutableStateOf(initial?.n?.take(99)?:"Imported deck")}
    var format by remember{mutableStateOf(initial?.f?.takeIf{it.isEmpty() || it in deckFormats}?:"commander")}
    var text by remember{mutableStateOf(initialText ?: initial?.exportText().orEmpty())}
    var proxy by remember{mutableStateOf(true)}
    var sharing by remember{mutableStateOf("friends")}
    var busy by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    var preview by remember{mutableStateOf<List<OracleRow>?>(null)}
    val open=rememberListPicker({message="Choose a plain text deck list up to 64K."}){
        text=it
        preview=null
        message=""
    }
    AlertDialog(onDismissRequest=close,title={Text("Import deck")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            OutlinedTextField(name,{name=it.take(99)},label={Text("Deck name")},singleLine=true)
            Choice("Format",deckFormats.values.toList(),deckFormats[format]?:"Choose a format"){label->format=deckFormats.entries.first{it.value==label}.key}
            OutlinedTextField(text,{text=it.take(65536);preview=null;message=""},enabled=!busy,
                minLines=3,maxLines=6,label={Text("Deck list or Deckhand link")})
            TextButton(enabled=!busy,onClick={open.launch(arrayOf("text/plain","application/octet-stream"))}){Text("Open text file")}
            if(cloud)ShareChoice(sharing){sharing=it}
            Row(verticalAlignment=Alignment.CenterVertically){Checkbox(proxy,{proxy=it});Text("Import as proxies")}
            if(!proxy && cloud)Text("Missing copies will be added to your collection.",color=AccentText)
            if(message.isNotEmpty())Text(message,color=AccentText)
            preview?.let{Text("${it.size} cards · ${it.distinctBy{r->r.id}.size} unique",color=Mint)}
        }
    },confirmButton={Button(colors=goldButtonColors(),enabled=!busy && name.isNotBlank() && format in deckFormats,onClick={
        val rows=preview
        if(rows!=null){
            val deck=Shelf(name=name.trim(),format=format,shareType=if(cloud)sharing else null)
            val lines=parseList(text)
            val copies=rows.mapIndexed{i,row->Copy(deck.id,row.id,row.name,lines[i].board,
                proxy=proxy && !("Basic" in row.type && row.land()))}
            save(deck,copies,proxy)
        }else scope.launch{
            busy=true
            message=""
            try{
                val id=sharedDeckId(text)
                if(id!=null){
                    val shared=service.fetch(id).payload
                    name=shared.n.take(99)
                    format=shared.f.takeIf{it in deckFormats} ?:"commander"
                    text=shared.exportText()
                }
                val lines=parseList(text)
                val names=lines.map{it.name.lowercase()}.distinct()
                val facts=cache.dao.facts(names).associateBy{it.normalized}
                val missing=lines.map{it.name}.distinct().filter{it.lowercase() !in facts}
                if(missing.isNotEmpty())message="Not in the local catalog · "+missing.take(5).joinToString(", ")
                else preview=lines.map{facts.getValue(it.name.lowercase())}
            }catch(e:CancellationException){throw e}
            catch(e:IllegalArgumentException){message=e.message?:"Check your list."}
            catch(_:Exception){message="Couldn’t read this list or link."}
            finally{busy=false}
        }
    }){Text(if(busy)"Checking…" else if(preview==null)"Review" else "Import")}},
        dismissButton={TextButton(onClick=close){Text("Cancel")}})
}
