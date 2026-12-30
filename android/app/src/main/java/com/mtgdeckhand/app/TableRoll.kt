package com.mtgdeckhand.app

import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.RenderProcessGoneDetail
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.delay
import kotlin.random.Random

internal val diceThemes=listOf("Obsidian","Ivory","Ember")

// Choose once. Both skipping and a renderer failure must reveal the same result.
internal class TableRoll(val sides:Int,val value:Int,val first:Boolean=false){
    val seatRoll get()=sides==0
}

@Composable
internal fun TableRollOverlay(game:Match,roll:TableRoll,highlight:(Int?)->Unit,settle:()->Unit,
                              again:()->Unit,close:()->Unit){
    var finished by remember{mutableStateOf(false)}
    var showScene by remember{mutableStateOf(!roll.seatRoll)}
    fun finish(keepScene:Boolean=false){
        if(finished)return
        finished=true
        // Keep the selected seat lit while its result is visible, even on skip.
        highlight(roll.value.takeIf{roll.seatRoll})
        showScene=keepScene
        settle()
    }
    fun dismiss(){if(finished)close() else finish()}
    BackHandler{dismiss()}
    LaunchedEffect(finished){
        if(finished){
            delay(if(roll.seatRoll)2200 else 3000)
            close()
        }else if(!android.animation.ValueAnimator.areAnimatorsEnabled())finish()
        else if(roll.seatRoll){
            for((seat,ms) in game.spinSteps(roll.value,Random.nextInt(2,4))){
                // A tap can finish the roll before Compose cancels this animation.
                if(finished)return@LaunchedEffect
                highlight(seat)
                delay(ms)
            }
            finish()
        }else{
            delay(6500)
            finish()
        }
    }
    val title=when{roll.first->"Goes first";roll.seatRoll->"Highest roll";roll.sides==2->"Coin toss";else->"D${roll.sides}"}
    val result=when{
        roll.seatRoll->game.names[roll.value]
        roll.sides==2->if(roll.value==1)"Heads" else "Tails"
        else->roll.value.toString()
    }
    Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){
        if(showScene)DiceScene(roll){finish(it)}
        Box(Modifier.matchParentSize().background(Color.Black.copy(if(roll.seatRoll)0f else .24f))
            .semantics{contentDescription=if(finished)"Dismiss roll" else "Skip animation"}
            .clickable(interactionSource=null,indication=null){dismiss()})
        if(finished){
            Surface(Modifier.align(if(roll.seatRoll)Alignment.Center else Alignment.BottomCenter).padding(18.dp),
                color=Color(0xF516141D),shape=RoundedCornerShape(22.dp),border=BorderStroke(1.dp,ButtonGold)){
                Column(Modifier.padding(horizontal=28.dp,vertical=14.dp),horizontalAlignment=Alignment.CenterHorizontally){
                    Text(title,color=Color.White,fontWeight=FontWeight.Bold)
                    Text(result,color=AccentOnDark,fontWeight=FontWeight.Bold,fontSize=if(roll.seatRoll)25.sp else 32.sp,lineHeight=36.sp)
                    if(roll.sides==10 && roll.value==10)Text("0 on the die",color=Color.White)
                    if(!roll.first)TextButton(onClick=again){Text("Roll again",color=AccentOnDark)}
                }
            }
        }else if(!roll.seatRoll){
            Text(if(roll.sides==2)"Tossing coin…" else "Rolling $title…",Modifier.align(Alignment.BottomCenter).padding(20.dp),color=Color.White)
        }
    }
}

// This view runs only the bundled web renderer. It has no network access or native JS bridge.
@Suppress("SetJavaScriptEnabled")
@Composable
private fun DiceScene(roll:TableRoll,settled:(Boolean)->Unit){
    val notify by rememberUpdatedState(settled)
    AndroidView(modifier=Modifier.fillMaxSize(),factory={context->
        WebView(context).apply{
            val fill=android.view.ViewGroup.LayoutParams.MATCH_PARENT
            layoutParams=android.view.ViewGroup.LayoutParams(fill,fill)
            setBackgroundColor(android.graphics.Color.TRANSPARENT)
            settings.allowFileAccess=false
            settings.allowContentAccess=false
            settings.blockNetworkLoads=true
            settings.javaScriptEnabled=true
            webViewClient=object:WebViewClient(){
                override fun onRenderProcessGone(view:WebView,detail:RenderProcessGoneDetail):Boolean{
                    notify(false)
                    return true
                }
            }
            webChromeClient=object:WebChromeClient(){
                override fun onReceivedTitle(view:WebView,title:String?){
                    if(title=="settled" || title=="fallback")notify(title=="settled")
                }
            }
            val theme=context.getSharedPreferences("navigation",0).getString("lifeDiceTheme",null)
            val index=diceThemes.indexOf(theme).coerceAtLeast(0)
            loadUrl("file:///android_asset/roll.html#${roll.sides},${roll.value},$index")
        }
    },onRelease={it.webChromeClient=null;it.destroy()})
}
