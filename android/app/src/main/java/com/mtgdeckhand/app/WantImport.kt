package com.mtgdeckhand.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import kotlinx.coroutines.*

private fun csvRow(line:String):List<String> = buildList {
    val cell=StringBuilder()
    var quoted=false
    var i=0
    while(i<line.length){
        val c=line[i++]
        when {
            c=='"' && quoted && line.getOrNull(i)=='"'->{cell.append('"');i++}
            c=='"'->quoted=!quoted
            c==',' && !quoted->{add(cell.toString().trim());cell.clear()}
            else->cell.append(c)
        }
    }
    require(!quoted){"Check the quotes in the CSV file."}
    add(cell.toString().trim())
}

internal fun parseWantImport(text:String):Map<String,Int>{
    val rows=text.removePrefix("\uFEFF").lines().filter{it.isNotBlank()}
    require(rows.isNotEmpty()){"Enter a card list."}
    val header=if(',' in rows.first())csvRow(rows.first()).map{it.lowercase()} else emptyList()
    val nameIndex=header.indexOf("name")
    val qtyIndex=header.indexOfFirst{it in listOf("quantity","qty","count")}
    val counts=linkedMapOf<String,Int>()
    val numbered=Regex("""^(\d+)\s*[xX]?\s+(.+)$""")
    val edition=Regex("""\s*\([a-zA-Z0-9]{2,6}\)\s*[\w★-]*$""")
    val section=Regex("""(?i)(deck|commanders?|companion|side ?board|maybe ?board|main ?board|main|considering|planeswalkers?|creatures?|battles?|instants?|sorcer(?:y|ies)|artifacts?|enchantments?|lands?|spells?|other|tokens?):?""")
    fun add(raw:String,qty:String?){
        val name=raw.trim().removeSuffix("*F*").trim().replace(edition,"").trim().lowercase()
        if(name.isEmpty())return
        val count=if(qty.isNullOrBlank())1 else qty.toIntOrNull()?:0
        val prior=counts[name]?:0
        require(count in 1..(300-prior)){"Use 1 to 300 copies per card."}
        counts[name]=prior+count
        require(counts.size<=300){"Import up to 300 different cards at once."}
    }
    if(nameIndex>=0){
        for(row in rows.drop(1)){
            val cells=csvRow(row)
            add(cells.getOrNull(nameIndex).orEmpty(),cells.getOrNull(qtyIndex))
        }
    }else{
        for(row in rows){
            val line=row.trim()
            if(line.startsWith("//") || line.startsWith("#") || section.matches(line))continue
            val match=numbered.matchEntire(line)
            add(match?.groupValues?.get(2)?:line,match?.groupValues?.get(1))
        }
    }
    require(counts.isNotEmpty()){"No cards found."}
    return counts
}

@Composable
internal fun ImportWants(folder:String,dao:OracleDao,close:()->Unit,save:(List<Copy>)->Unit){
    val scope=rememberCoroutineScope()
    var text by remember{mutableStateOf("")}
    var preview by remember{mutableStateOf<List<Copy>?>(null)}
    var message by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    fun edit(value:String){
        preview=null
        text=value
        message=if(value.length>65536)"Use a list up to 64K." else ""
    }
    val open=rememberListPicker({preview=null;message="Choose a TXT or CSV file up to 64K."},::edit)
    AlertDialog(onDismissRequest=close,title={Text("Import cards")},text={
        Column(Modifier.verticalScroll(rememberScrollState())){
            Text(folder,color=Accent)
            OutlinedTextField(text,::edit,enabled=!busy,modifier=Modifier.fillMaxWidth(),
                minLines=4,maxLines=7,label={Text("Card list or CSV")},placeholder={Text("1 Sol Ring\n2 Arcane Signet")})
            TextButton(enabled=!busy,onClick={open.launch(arrayOf("text/*","application/octet-stream","application/vnd.ms-excel"))}){
                Text("Load TXT or CSV file")
            }
            Text("Up to 300 different cards. Existing wants keep the higher quantity.",style=MaterialTheme.typography.bodySmall)
            if(message.isNotEmpty())Text(message,color=AccentText)
            preview?.let{Text("Ready to import · "+it.sumOf{card->card.qty}+" cards",color=Mint)}
        }
    },confirmButton={Button(colors=goldButtonColors(),enabled=!busy && text.isNotBlank() && text.length<=65536,onClick={
        val ready=preview
        if(ready!=null)save(ready)
        else scope.launch{
            busy=true
            message=""
            try {
                val counts=withContext(Dispatchers.Default){parseWantImport(text)}
                val catalog=dao.facts(counts.keys.toList()).associateBy{it.normalized}
                val skipped=mutableListOf<String>()
                val cards=counts.mapNotNull{(name,qty)->
                    val row=catalog[name]
                    if(row==null || basicLandName.matches(row.name)){
                        skipped.add(row?.name?:name)
                        null
                    }else Copy("",row.id,row.name,qty=qty)
                }
                if(catalog.isEmpty() && dao.version()==null)message="The offline catalog isn’t ready. Try again after it downloads."
                else if(skipped.isNotEmpty())message="Skipped basic lands or unknown cards ("+skipped.size+") · "+skipped.take(5).joinToString(", ")
                preview=cards.takeIf{it.isNotEmpty()}
            }catch(e:CancellationException){throw e}
            catch(e:IllegalArgumentException){message=e.message?:"Check the card list."}
            catch(_:Exception){message="Couldn’t read the offline catalog. Try again."}
            finally{busy=false}
        }
    }){Text(if(busy)"Checking…" else if(preview==null)"Review" else "Import")}},
    dismissButton={TextButton(onClick=close){Text("Cancel")}})
}
