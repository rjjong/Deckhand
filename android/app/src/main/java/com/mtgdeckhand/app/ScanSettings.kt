package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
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
fun ScanSettings(initial:ScanOptions,close:()->Unit,boosterSet:String?=null,save:(ScanOptions)->Unit){
    val context=LocalContext.current
    var opts by remember { mutableStateOf(initial) }
    var sets by remember { mutableStateOf(initial.filters.excludedSets.joinToString(", ")) }
    val codes=sets.lowercase().split(Regex("[,\\s]+")).filter{it.isNotBlank()}.distinct()
    val valid=codes.size<=1000 && codes.all{it.matches(Regex("[a-z0-9]{2,12}"))}
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    val scope=rememberCoroutineScope()
    fun apply(){
        val updated=opts.copy(filters=if(boosterSet!=null)initial.filters else opts.filters.copy(excludedSets=codes))
        context.scannerPrefs().edit().putString("options",Gson().toJson(updated)).apply()
        save(updated)
    }
    androidx.compose.ui.window.Dialog(onDismissRequest=close,properties=androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth=false)){
        Surface(Modifier.padding(6.dp).widthIn(max=680.dp).fillMaxWidth(),shape=androidx.compose.foundation.shape.RoundedCornerShape(22.dp)){
        Column(Modifier.padding(10.dp)){
            CategoryLabel("Card scanner")
            Column(Modifier.weight(1f,false).fillMaxWidth().verticalScroll(rememberScrollState())){
            Frame("Multiple · Experimental"){
                Text("Keep all card edges in view. Tilt to reduce glare and refine printings. Cards go straight to history. After turning the page, tap Next page to count repeats. First use downloads the offline catalog.")
            }
            Frame("Recognition"){
            ToggleScan("Match on this device",opts.local){opts=opts.copy(local=it)}
            if(opts.local) Text("Downloads the latest catalog on save. Offline scans stay on your phone. Save again to check for updates.")
            ToggleScan("Ignore repeat printings this session",opts.unique){opts=opts.copy(unique=it)}
            ToggleScan("Ignore the same card name for 500 ms",opts.nameCooldown){opts=opts.copy(nameCooldown=it)}
            if(opts.nameCooldown)Text("Includes different printings. Other cards scan immediately.")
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
            }
            if(boosterSet!=null)Frame("Booster filter"){
                Text("Scanning ${boosterSet.uppercase()} boosters. Your usual set filters resume when you leave this pack.")
            }else Frame("Set filters"){
            ToggleScan("Exclude The List",opts.filters.excludeTheList){opts=opts.copy(filters=opts.filters.copy(excludeTheList=it))}
            ToggleScan("Exclude promo sets",opts.filters.excludePromoSets){opts=opts.copy(filters=opts.filters.copy(excludePromoSets=it))}
            OutlinedTextField(sets,{sets=it},modifier=Modifier.fillMaxWidth(),label={Text("Exclude set codes")},placeholder={Text("e.g. m20, uds")},isError=!valid)
            }
            TextButton(onClick={opts=ScanOptions();sets=""}){Text("Restore defaults")}
        }
        if(status.isNotBlank()) Text(status)
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.End){
            TextButton(onClick=close){Text("Cancel")}

            Button(colors=goldButtonColors(),enabled=valid && !busy,onClick={
                if(!opts.local) apply()
                else {
                    busy=true
                    scope.launch {
                        try {
                            status="Checking catalog…"
                            refreshScanner(context){status="Downloading · $it%"}
                            apply()
                        } catch(e:CancellationException){throw e}
                        catch(_:Exception){status="Update failed. Previous catalog kept."}
                        finally{busy=false}
                    }
                }
            }){Text("Save")}
        }
        }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CompactSlider(value:Float,change:(Float)->Unit,valueRange:ClosedFloatingPointRange<Float> = 0f..1f,steps:Int=0){
    Slider(value,change,valueRange=valueRange,steps=steps,modifier=Modifier.height(34.dp),
        thumb={Box(Modifier.size(16.dp).background(Accent,androidx.compose.foundation.shape.CircleShape))},
        track={state->
            Box(Modifier.fillMaxWidth().height(5.dp).background(Muted.copy(.3f),androidx.compose.foundation.shape.CircleShape)){
                val fraction=((state.value-valueRange.start)/(valueRange.endInclusive-valueRange.start)).coerceIn(0f,1f)
                Box(Modifier.fillMaxWidth(fraction).fillMaxHeight().background(Accent,androidx.compose.foundation.shape.CircleShape))
            }
        })
}
