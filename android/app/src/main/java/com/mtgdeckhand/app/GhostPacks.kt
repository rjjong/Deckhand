package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.*

import android.util.Base64
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

@Composable
internal fun GhostPacks(e:LimitedEvent,c:LimitedController){
    val opening=e.phase=="opening"
    val ghosts=e.players.filter{it.ghost && it.status=="in" && (e.managing||it.id==e.me) &&
        (opening || it.hasPacks || it.returned)}
    if(ghosts.isEmpty())return
    var returning by remember{mutableStateOf<LimitedSeat?>(null)}
    var legacy by remember{mutableStateOf<PackRef?>(null)}
    Frame(when{
        e.awaitingReturn->"Return opened cards"
        opening->"Record opened cards"
        else->"Booster archive"
    }){
        if(opening)Text("Scan or search for all ${e.size} cards in each pack before passing cards. Only the player and organizer can review the list.",
            fontSize=14.sp,color=Muted)
        else if(e.awaitingReturn)Text(if(e.managing)"Check the returned cards against each pack before confirming." else
            "Return every card on these lists to ${e.organizer}.",fontSize=14.sp,color=Muted)
        ghosts.forEach{p->
            HorizontalDivider(color=Foreground.copy(.12f))
            Text(p.name+if(p.returned)" · Returned ✓" else "",fontWeight=FontWeight.Bold,color=if(p.returned)Mint else Foreground)
            val packs=(p.archive+p.photos).map{it.pack}.toMutableSet()
            if(opening)packs.addAll(e.packRange)
            for(n in packs.sorted()){
                val archive=p.archive.find{it.pack==n}
                val photo=p.photos.find{it.pack==n}
                val slot=PackSlot(e.id,p.id,n,archive?.id.orEmpty())
                val count=if(archive!=null)e.size else c.drafts[slot]?.size?:0
                Row(verticalAlignment=Alignment.CenterVertically,modifier=Modifier.heightIn(min=44.dp)){
                    Text("Pack $n",Modifier.weight(1f))
                    if(photo==null && (archive!=null || p.id==e.me || p.guest))
                        Text("$count / ${e.size}",Modifier.padding(horizontal=6.dp),color=if(archive!=null)Mint else Muted,fontSize=13.sp)
                    when{
                        photo!=null->TextButton(onClick={legacy=photo}){Text("View photo")}
                        archive!=null->TextButton(onClick={c.problem="";c.booster=slot}){Text("View cards")}
                        p.id==e.me || p.guest->OutlinedButton(enabled=!c.busy,onClick={c.problem="";c.booster=slot}){
                            Text(if(count>0)"Continue" else "Record cards")
                        }
                        else->Text("Waiting for player",color=Muted,fontSize=13.sp)
                    }
                }
            }
            if(e.finished && e.managing && !p.returned && p.hasPacks)
                OutlinedButton(onClick={returning=p},modifier=Modifier.fillMaxWidth()){Text("Confirm cards returned")}
        }
    }
    legacy?.let{LegacyBooster(e.id,it,c){legacy=null}}
    returning?.let{p->
        EventConfirm("All cards returned?","Confirm that you received every card opened by ${p.name}. "+
            if(p.photos.isNotEmpty())"Old photos will be removed. Saved card lists remain available." else "Saved lists remain in the event history.",
            "Confirm return",{returning=null}){c.action("returned","seat" to p.id)}
    }
}

// Read-only compatibility for events that were already underway on Android 1.0.56.
@Composable
private fun LegacyBooster(event:String,ref:PackRef,c:LimitedController,close:()->Unit){
    var image by remember(ref){mutableStateOf<ByteArray?>(null)}
    var failed by remember(ref){mutableStateOf(false)}
    LaunchedEffect(ref){
        try {
            val result=c.request(mapOf("op" to "image","id" to event,"photo" to ref.id))
            image=Base64.decode(result.image,Base64.DEFAULT)
        }catch(cancel:CancellationException){throw cancel}
        catch(_:Exception){failed=true}
    }
    var scale by remember{mutableFloatStateOf(1f)}
    var offset by remember{mutableStateOf(Offset.Zero)}
    val zoom=rememberTransformableState{factor,pan,_->
        scale=(scale*factor).coerceIn(1f,6f)
        offset=if(scale==1f)Offset.Zero else offset+pan
    }
    Dialog(onDismissRequest=close,properties=DialogProperties(usePlatformDefaultWidth=false)){
        Column(Modifier.fillMaxSize().background(Color.Black).safeDrawingPadding().padding(12.dp)){
            Box(Modifier.weight(1f).fillMaxWidth().clipToBounds().transformable(zoom),contentAlignment=Alignment.Center){
                if(failed)Text("Photo unavailable.",color=Color.White)
                else if(image==null)Loading()
                else AsyncImage(image,"Pack ${ref.pack}",Modifier.fillMaxSize().graphicsLayer{
                    scaleX=scale;scaleY=scale;translationX=offset.x;translationY=offset.y
                },contentScale=ContentScale.Fit)
            }
            TextButton(onClick=close,modifier=Modifier.align(Alignment.CenterHorizontally)){Text("Close",color=Color.White)}
        }
    }
}
