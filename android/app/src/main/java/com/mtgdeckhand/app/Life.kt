package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil.compose.AsyncImage
import kotlinx.coroutines.*

@Composable
fun Life() {
    var players by rememberSaveable { mutableIntStateOf(4) }
    var start by rememberSaveable { mutableIntStateOf(40) }
    var scores by rememberSaveable { mutableStateOf(intArrayOf()) }
    var reset by remember { mutableStateOf(false) }
    val colors=listOf(0xff64343b,0xff264c50,0xff3d4266,0xff64512b,0xff3a5639,0xff533956)
    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal=12.dp)) {
        Header("Life tracker") {
            if(scores.isNotEmpty()) TextButton(onClick={reset=true}) { Text("End game") }
        }
        if(scores.isEmpty()) {
            Text("Players")
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
                for(n in 2..6) FilterChip(players==n,{players=n},{Text("$n")})
            }
            Text("Starting life",Modifier.padding(top=16.dp))
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                for(n in listOf(20,25,30,40)) FilterChip(start==n,{start=n},{Text("$n")})
            }
            Button(onClick={scores=IntArray(players){start}},modifier=Modifier.fillMaxWidth().padding(top=20.dp)) {Text("Start game")}
        } else {
            for(row in 0 until (players+1)/2) Row(Modifier.weight(1f).fillMaxWidth()) {
                for(i in 2*row until minOf(players,2*row+2)) {
                    Column(Modifier.weight(1f).fillMaxHeight().padding(4.dp).background(Color(colors[i]),RoundedCornerShape(18.dp)),
                        horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center) {
                        Text("Player ${i+1}")
                        Text("${scores[i]}",fontSize=42.sp,fontWeight=FontWeight.Bold)
                        Row {
                            for(n in listOf(-1,1)) TextButton(onClick={scores=scores.copyOf().also{it[i]+=n}},modifier=Modifier.weight(1f)) {
                                Text(if(n<0) "−" else "+",fontSize=26.sp,color=Color.White)
                            }
                        }
                    }
                }
            }
        }
    }
    if(reset) AlertDialog(onDismissRequest={reset=false},title={Text("End this game?")},
        confirmButton={TextButton(onClick={scores=intArrayOf();reset=false}){Text("End game")}},
        dismissButton={TextButton(onClick={reset=false}){Text("Resume")}})
}
