package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.*
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.*

import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.ui.platform.LocalFocusManager
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow

// A camera session writes straight into the current booster. It neither reads
// nor consumes scans in the player's normal scanner history.
internal class BoosterScans(val base:Int,val size:Int,val setCode:String="",private val changed:(List<Scan>)->Unit):ScanTarget {
    val limit=size-base
    fun options(saved:ScanOptions)=if(setCode.isBlank())saved else
        saved.copy(filters=SetFilter(excludeTheList=false,excludePromoSets=false,boosterSet=setCode))
    override val scans=MutableStateFlow<List<Scan>>(emptyList())
    override val accepted=MutableSharedFlow<Scan>(extraBufferCapacity=1)
    override fun save(scan:Scan,inserted:(Long)->Unit){
        savePage(listOf(scan)){ids->
            ids?.firstOrNull()?.let{inserted(it);accepted.tryEmit(scan.copy(id=it))}
        }
    }
    override fun savePage(scans:List<Scan>,done:(List<Long>?)->Unit){
        val old=this.scans.value
        val added=scans.take(limit-old.size).mapIndexed{i,scan->scan.copy(id=old.size+i+1L)}
        if(added.isNotEmpty()){
            this.scans.value=old+added
            changed(this.scans.value)
        }
        done(added.map{it.id})
    }
    override fun improve(old:Scan,better:Scan,done:(Boolean)->Unit){
        val index=scans.value.indexOf(old)
        if(index<0 || better.score<=old.score){done(false);return}
        scans.value=scans.value.toMutableList().apply{set(index,better.copy(id=old.id))}
        changed(scans.value)
        done(true)
    }
}

private fun CardData.boosterCard(foil:Boolean=false):BoosterCard {
    val shiny=finishes.orEmpty().any{it=="foil" || it=="etched"}
    return BoosterCard(id,name,set_name.orEmpty(),collector_number.orEmpty(),
        foil || (shiny && "nonfoil" !in finishes.orEmpty()))
}

@Composable
internal fun BoosterEditor(e:LimitedEvent,c:LimitedController,slot:PackSlot,dao:OracleDao,close:()->Unit){
    val p=e.players.find{it.id==slot.seat}
    val current=p?.archive?.find{it.pack==slot.pack}?.id.orEmpty()
    val allowed=p!=null && (p.id==e.me || e.managing)
    val canEdit=allowed && (slot.seat==e.me || p?.guest==true) && e.phase=="opening" &&
        slot.pack in e.packRange && current==slot.receipt
    val existing=slot.receipt.isNotEmpty()
    var editing by rememberSaveable{mutableStateOf(!existing || c.drafts.containsKey(slot))}
    val editable=editing && canEdit
    var cards by rememberSaveable{mutableStateOf(c.drafts[slot] ?: if(existing)null else emptyList<BoosterCard>())}
    var scanning by remember{mutableStateOf(false)}
    var printing by remember{mutableIntStateOf(-1)}
    var query by rememberSaveable{mutableStateOf("")}
    var failed by remember{mutableStateOf(false)}
    var retry by remember{mutableIntStateOf(0)}
    val focus=LocalFocusManager.current
    LaunchedEffect(slot,retry){
        if(cards!=null || !allowed)return@LaunchedEffect
        failed=false
        try{
            cards=checkNotNull(c.request(mapOf("op" to "pack","id" to e.id,"receipt" to slot.receipt)).cards)
        }catch(cancel:CancellationException){throw cancel}
        catch(_:Exception){failed=true}
    }
    fun update(next:List<BoosterCard>){
        if(next.size>e.size)return
        cards=next
        c.drafts[slot]=next
        c.problem=""
        if(next.size==e.size)focus.clearFocus()
    }
    val list=cards.orEmpty()
    fun back(){
        if(c.busy)return
        when{
            scanning->scanning=false
            query.isNotEmpty()->query=""
            else->{c.problem="";close()}
        }
    }
    BackHandler{back()}
    if(scanning && editable){
        val capture=remember{
            BoosterScans(list.size,e.size,e.setCode){added->
                update(list+added.map{BoosterCard(it.printing,it.name)})
            }
        }
        Scanner(capture,emptyMap(),"Pack ${slot.pack}"){scanning=false}
        return
    }
    if(!allowed || current!=slot.receipt || (!existing && !canEdit)){
        Column(Modifier.fillMaxSize().safeDrawingPadding().padding(12.dp)){
            MobileBar("Pack ${slot.pack}",::back)
            Text("This pack has changed. Return to the event to see the latest list.")
        }
        return
    }
    val missing=list.filter{it.setName.isEmpty()}.map{it.id}.distinct()
    LaunchedEffect(missing){
        if(missing.isEmpty())return@LaunchedEffect
        try{
            val found=api.related(mapOf("identifiers" to missing.map{mapOf("id" to it)})).data.associateBy{it.id}
            if(found.isNotEmpty()){
                val enriched=cards.orEmpty().map{card->
                    if(card.setName.isEmpty())found[card.id]?.boosterCard(card.foil)?:card else card
                }
                cards=enriched
                if(editable)c.drafts[slot]=enriched
            }
        }catch(cancel:CancellationException){throw cancel}
        catch(_:Exception){/* The server resolves the printing again when saving. */}
    }
    val space=list.size<e.size
    val search=query.trim()
    Column(Modifier.fillMaxSize().pageInsets().padding(horizontal=10.dp)){
        GlassPage(Modifier.weight(1f),header={
            MobileBar("Pack ${slot.pack}",::back,"${e.player(slot.seat)} · ${list.size} / ${e.size}"){
                if(canEdit && !editing && cards!=null)HeaderIconButton(onClick={editing=true}){
                    Icon(painterResource(R.drawable.web_edit),"Edit pack",Modifier.size(21.dp))
                }
            }
            if(editable && space && cards!=null){
                Row(Modifier.fillMaxWidth().padding(vertical=8.dp),verticalAlignment=Alignment.CenterVertically){
                    Box(Modifier.weight(1f)){SearchPill(query,{query=it.take(100)},"Card name…"){}}
                    IconButton(onClick={focus.clearFocus();query="";scanning=true}){
                        Icon(painterResource(R.drawable.web_camera),"Scan cards",Modifier.size(26.dp),tint=Foreground)
                    }
                }
            }
        }){inset->
            val content=Modifier.fillMaxSize().padding(top=inset+8.dp)
            when{
                failed->Box(content,contentAlignment=Alignment.Center){
                    OutlinedButton(onClick={retry++}){Text("Couldn’t load the pack. Retry")}
                }
                cards==null->Box(content,contentAlignment=Alignment.Center){Loading()}
                editable && search.isNotEmpty() && space->BoosterSearch(dao,e.setCode,search,inset){card->
                    update(list+card)
                    query=""
                }
                list.isEmpty()->Column(content.padding(horizontal=18.dp),horizontalAlignment=Alignment.CenterHorizontally,
                    verticalArrangement=Arrangement.Center){
                    Icon(painterResource(R.drawable.web_draft),null,Modifier.size(40.dp),tint=Accent)
                    Text("Record ${e.size} cards",fontSize=19.sp,fontWeight=FontWeight.Bold,modifier=Modifier.padding(vertical=8.dp))
                    Text("Search above or scan the cards you opened. Tap a card to check its printing and finish.",color=Muted,textAlign=TextAlign.Center)
                    OutlinedButton(onClick={focus.clearFocus();scanning=true},modifier=Modifier.padding(top=14.dp)){
                        Text("Open scanner")
                    }
                }
                else->LazyColumn(Modifier.fillMaxSize(),contentPadding=PaddingValues(top=inset+4.dp,bottom=12.dp)){
                    itemsIndexed(list){i,card->
                        BoosterRow(card,if(editable && !c.busy)({printing=i}) else null){
                            if(editable){
                                if(space)IconButton(enabled=!c.busy,onClick={update(list+card)}){
                                    Icon(Icons.Default.Add,"Another copy of "+card.name,tint=Accent)
                                }
                                IconButton(enabled=!c.busy,onClick={update(list.toMutableList().apply{removeAt(i)})}){
                                    Icon(Icons.Default.Close,"Remove "+card.name,tint=IssueRed)
                                }
                            }
                        }
                    }
                }
            }
        }
        if(editable && cards!=null){
            if(c.problem.isNotBlank())Text(c.problem,color=IssueRed,modifier=Modifier.padding(vertical=6.dp))
            EventAction(when{
                c.busy->"Saving…"
                space->"${e.size-list.size} more to record"
                else->"Save pack · ${list.size} cards"
            },!space && !c.busy){
                c.action("record","seat" to p!!.id,"pack" to slot.pack,"replace" to slot.receipt,
                    "cards" to list.map{mapOf("id" to it.id,"foil" to it.foil)}){
                    c.drafts.remove(slot)
                    if(c.booster==slot)close()
                }
            }
        }
    }
    if(editable && printing in list.indices){
        val card=list[printing]
        Printings(Copy("",card.id,card.name,foil=card.foil),{printing=-1},chooseFinish={item,foil->
            update(list.toMutableList().apply{set(printing,item.boosterCard(foil))})
            printing=-1
        })
    }
}

@Composable
private fun BoosterRow(card:BoosterCard,select:(()->Unit)?,buttons:@Composable RowScope.()->Unit){
    Row(Modifier.fillMaxWidth().then(if(select!=null)Modifier.clickable(onClick=select) else Modifier)
        .padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically){
        AsyncImage(photo(card.id),null,Modifier.width(50.dp).aspectRatio(.715f).clip(RoundedCornerShape(4.dp)))
        Column(Modifier.weight(1f).padding(horizontal=10.dp)){
            Text(card.name,fontWeight=FontWeight.SemiBold,fontSize=15.sp,lineHeight=19.sp)
            val printing=listOfNotNull(card.setName.takeIf{it.isNotBlank()},card.number.takeIf{it.isNotBlank()}?.let{"#$it"},
                "Foil".takeIf{card.foil}).joinToString(" · ")
            Text(printing.ifEmpty{"Check printing"},color=if(card.foil)AccentText else Muted,fontSize=12.sp,lineHeight=16.sp)
        }
        buttons()
    }
    HorizontalDivider(color=Foreground.copy(.12f))
}

@Composable
private fun BoosterSearch(dao:OracleDao,set:String,query:String,inset:androidx.compose.ui.unit.Dp,add:(BoosterCard)->Unit){
    var local by remember(query){mutableStateOf(emptyList<BoosterCard>())}
    var prints by remember(query){mutableStateOf(emptyList<BoosterCard>())}
    var done by remember(query){mutableStateOf(false)}
    var failed by remember(query){mutableStateOf(false)}
    LaunchedEffect(query,set){
        delay(120)
        local=try{dao.find(query.lowercase(),0).map{BoosterCard(it.id,it.name,it.edition,it.number)}}
        catch(cancel:CancellationException){throw cancel}
        catch(_:Exception){emptyList()}
        if(query.length>=2 || query.all{it.isDigit()}){
            delay(180)
            val term=if(set.isNotEmpty() && query.all{it.isDigit()})"cn:$query"
                else "\""+query.replace("\"","")+"\""
            try{
                if(set.isNotEmpty() || local.isEmpty()){
                    val filter=if(set.isEmpty())"" else "set:$set "
                    prints=api.prints("$filter$term game:paper",1).data.map{it.boosterCard()}
                }
            }catch(cancel:CancellationException){throw cancel}
            catch(err:Exception){failed=(err as? retrofit2.HttpException)?.code()!=404}
        }
        done=true
    }
    val results=(prints+local).distinctBy{it.id}
    LazyColumn(Modifier.fillMaxSize(),contentPadding=PaddingValues(top=inset+6.dp,bottom=8.dp)){
        if(results.isEmpty())item{
            Text(when{
                !done->"Searching…"
                failed->"Search unavailable. Try again."
                else->"No cards found"
            },Modifier.padding(12.dp),color=Muted)
        }
        itemsIndexed(results,key={_,card->card.id}){i,card->
            if(set.isNotEmpty() && prints.isNotEmpty() && (i==0 || i==prints.size))
                CategoryLabel(if(i==0)"From this set" else "Other printings")
            BoosterRow(card,{add(card)}){Icon(Icons.Default.Add,"Add "+card.name,tint=Accent,modifier=Modifier.padding(8.dp))}
        }
    }
}
