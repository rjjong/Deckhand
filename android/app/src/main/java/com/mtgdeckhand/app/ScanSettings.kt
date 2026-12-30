package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.google.gson.Gson
import kotlin.math.roundToInt

@Composable
private fun ToggleScan(label:String,value:Boolean,change:(Boolean)->Unit) {
    Row(Modifier.fillMaxWidth().clickable{ change(!value) }.padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically){
        Text(label,Modifier.weight(1f))
        CompactSwitch(value,change)
    }
}

@Composable
private fun LocalMatching(enabled:Boolean,updater:ScannerCatalogUpdates,change:(Boolean)->Unit){
    val status by updater.state.collectAsStateWithLifecycle()
    val current=status
    Row(Modifier.fillMaxWidth().padding(vertical=4.dp),verticalAlignment=Alignment.CenterVertically){
        Text("Match on this device",Modifier.weight(1f).clickable{ change(!enabled) }.padding(vertical=12.dp))
        if(enabled)Box(Modifier.size(48.dp),contentAlignment=Alignment.Center){
            when(current){
                ScannerUpdate.Checking->CircularProgressIndicator(Modifier.size(22.dp),color=Accent,strokeWidth=2.dp)
                is ScannerUpdate.Downloading->CircularProgressIndicator(progress={current.percent/100f},
                    modifier=Modifier.size(22.dp),color=Accent,strokeWidth=2.dp)
                ScannerUpdate.Available->IconButton(onClick={updater.start(download=true)}){
                    Icon(painterResource(R.drawable.web_imp),"Download catalog update",tint=Accent)
                }
                else->IconButton(onClick={updater.start(download=false)}){
                    Icon(Icons.Default.Refresh,"Check for catalog updates",tint=Accent)
                }
            }
        }
        CompactSwitch(enabled,change,Modifier.semantics{contentDescription="Match on this device"})
    }
    if(enabled)Text(when(current){
        ScannerUpdate.Idle->"Downloads the recognition catalog for local matching."
        ScannerUpdate.Checking->"Checking for updates…"
        ScannerUpdate.Available->"Catalog update available"
        ScannerUpdate.Current->"Catalog is up to date"
        is ScannerUpdate.Downloading->if(current.percent<100)"Downloading catalog · ${current.percent}%" else "Verifying catalog…"
        ScannerUpdate.Failed->"Couldn’t update the catalog. Try again."
    },color=Muted,style=MaterialTheme.typography.bodySmall)
}

@Composable
fun ScanSettings(initial:ScanOptions,close:()->Unit,boosterSet:String?=null,save:(ScanOptions)->Unit){
    val context=LocalContext.current
    val updater=remember(context){context.scannerCatalogUpdates()}
    var opts by remember { mutableStateOf(initial) }
    var sets by remember { mutableStateOf(initial.filters.excludedSets.joinToString(", ")) }
    var choosing by remember { mutableStateOf(false) }
    val codes=remember(sets){sets.lowercase().split(Regex("[,\\s]+")).filter{it.isNotBlank()}.distinct()}
    val valid=codes.size<=1000 && codes.all{scannerSetCode.matches(it)}
    val updated=opts.copy(filters=if(boosterSet!=null)initial.filters else opts.filters.copy(excludedSets=codes))
    fun dismiss(){
        if(!valid || updated==initial)return close()
        context.scannerPrefs().edit().putString("options",Gson().toJson(updated)).apply()
        if(updated.local && !initial.local && !context.catalogFile().isFile)updater.start(download=true)
        save(updated)
    }
    DeckhandSheet(onDismissRequest={dismiss()}){
        Column(Modifier.fillMaxWidth().padding(10.dp)){
            CategoryLabel("Card scanner")
            Column(Modifier.weight(1f,false).fillMaxWidth().verticalScroll(rememberScrollState())){
                Frame("Recognition"){
                    LocalMatching(opts.local,updater){opts=opts.copy(local=it)}
                    ToggleScan("Ignore repeat printings this session",opts.unique){opts=opts.copy(unique=it)}
                    ToggleScan("Vibrate on scan",opts.vibrate){opts=opts.copy(vibrate=it)}
                    ToggleScan("Scan debugging",opts.debug){opts=opts.copy(debug=it)}
                }
                Frame("Sensitivity"){
                    Text("Match threshold  %.2f".format(opts.threshold))
                    CompactSlider(opts.threshold,{opts=opts.copy(threshold=it)},valueRange=.4f.. .99f)
                    Text("Corner threshold  %.3f".format(opts.corner))
                    CompactSlider(opts.corner,{opts=opts.copy(corner=it)},valueRange=.005f.. .2f)
                    Text("Scan interval  ${opts.interval} ms")
                    CompactSlider(opts.interval.toFloat(),{opts=opts.copy(interval=it.roundToInt())},valueRange=0f..1000f,steps=39)
                    Text("Same name cooldown  ${opts.nameCooldownMs} ms")
                    CompactSlider(opts.nameCooldownMs.toFloat(),{opts=opts.copy(nameCooldownMs=it.roundToInt())},
                        valueRange=0f..1000f,steps=39,modifier=Modifier.semantics{contentDescription="Same name cooldown"})
                }
                if(boosterSet!=null)Frame("Booster filter"){
                    Text("Scanning ${boosterSet.uppercase()} boosters. Your usual set filters resume when you leave this pack.")
                }else Frame("Set filters"){
                    ToggleScan("Exclude The List",opts.filters.excludeTheList){opts=opts.copy(filters=opts.filters.copy(excludeTheList=it))}
                    ToggleScan("Exclude promo sets",opts.filters.excludePromoSets){opts=opts.copy(filters=opts.filters.copy(excludePromoSets=it))}
                    OutlinedButton(onClick={choosing=true},enabled=valid,modifier=Modifier.fillMaxWidth()){
                        Icon(painterResource(R.drawable.web_decks),null,Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Choose sets")
                    }
                    OutlinedTextField(sets,{sets=it},modifier=Modifier.fillMaxWidth(),label={Text("Exclude set codes")},placeholder={Text("e.g. m20, uds")},isError=!valid)
                }
                TextButton(onClick={opts=ScanOptions();sets=""}){Text("Restore defaults")}
            }
        }
        if(choosing && boosterSet==null)ScannerSetPicker(codes,{choosing=false}){
            sets=it.joinToString(", ")
            choosing=false
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CompactSlider(value:Float,change:(Float)->Unit,valueRange:ClosedFloatingPointRange<Float> = 0f..1f,steps:Int=0,modifier:Modifier=Modifier){
    Slider(value,change,valueRange=valueRange,steps=steps,modifier=modifier.height(34.dp),
        thumb={Box(Modifier.size(16.dp).background(Accent,androidx.compose.foundation.shape.CircleShape))},
        track={state->
            Box(Modifier.fillMaxWidth().height(5.dp).background(Muted.copy(.3f),androidx.compose.foundation.shape.CircleShape)){
                val fraction=((state.value-valueRange.start)/(valueRange.endInclusive-valueRange.start)).coerceIn(0f,1f)
                Box(Modifier.fillMaxWidth(fraction).fillMaxHeight().background(Accent,androidx.compose.foundation.shape.CircleShape))
            }
        })
}
