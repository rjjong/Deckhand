package com.mtgdeckhand.app

import android.content.Intent
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.*
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Brush
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

@Composable
fun Intro(label:String,title:String,hint:String){
    Column(Modifier.fillMaxWidth().padding(vertical=20.dp),verticalArrangement=Arrangement.spacedBy(9.dp)){
        Text(label.uppercase(),fontSize=10.sp,fontWeight=FontWeight.Bold,letterSpacing=1.5.sp,color=Muted)
        Text(title,fontFamily=Cinzel,fontWeight=FontWeight.Bold,fontSize=24.sp)
        Text(hint,fontSize=14.sp,lineHeight=21.sp,color=Muted)
    }
}

@Composable
fun Hero(){
    Column(Modifier.fillMaxWidth().padding(vertical=14.dp),horizontalAlignment=Alignment.CenterHorizontally){
        val swing=remember{Animatable(-12f)}
        LaunchedEffect(Unit){swing.animateTo(0f,spring(.48f,110f))}
        val pulse by rememberInfiniteTransition(label="Deckhand").animateFloat(0f,1f,
            infiniteRepeatable(tween(1700,easing=FastOutSlowInEasing),RepeatMode.Reverse),label="Glow")
        val color=Accent
        Box(Modifier.size(144.dp).graphicsLayer{
            rotationZ=swing.value
            translationY=(4f-9f*pulse)*density
            scaleX=.95f+.16f*pulse
            scaleY=scaleX
        }.background(Brush.radialGradient(listOf(color.copy(.42f),color.copy(.25f),color.copy(0f)))),
            contentAlignment=Alignment.Center){
            Image(painterResource(R.drawable.deckhand),"Deckhand",Modifier.size(112.dp).clip(CircleShape))
        }
        Row(Modifier.fillMaxWidth(.7f),verticalAlignment=Alignment.CenterVertically){
            HorizontalDivider(Modifier.weight(1f));Text("⚔",Modifier.padding(8.dp),color=Accent);HorizontalDivider(Modifier.weight(1f))
        }
        Text("YOUR DECK BUILDER FOR COMMANDER & BEYOND",fontFamily=Cinzel,
            fontSize=10.sp,letterSpacing=1.sp,textAlign=androidx.compose.ui.text.style.TextAlign.Center)
    }
}

@Composable
fun HubRow(icon:Int,label:String,hint:String,click:()->Unit)=HubRow(icon,label,hint,0,click=click)

@Composable
internal fun HubRow(icon:Int,label:String,hint:String,count:Int,countLabel:String?=null,
                    trailing:@Composable ()->Unit={},click:()->Unit){
    Surface(onClick=click,modifier=Modifier.fillMaxWidth().padding(vertical=5.dp),shape=RoundedCornerShape(18.dp),
        border=BorderStroke(.8.dp,Accent.copy(.23f)),color=Glass){
        Row(Modifier.padding(14.dp).heightIn(min=48.dp),verticalAlignment=Alignment.CenterVertically){
            Box(Modifier.size(40.dp)){
                Icon(painterResource(icon),null,Modifier.fillMaxSize().background(Accent.copy(.12f),RoundedCornerShape(11.dp)).padding(10.dp),tint=Accent)
                if(count>0)Row(Modifier.align(Alignment.TopEnd).offset(8.dp,(-9).dp)
                    .background(androidx.compose.ui.graphics.Color(0xffbf323b),CircleShape)
                    .padding(horizontal=5.dp,vertical=2.dp),verticalAlignment=Alignment.CenterVertically,
                    horizontalArrangement=Arrangement.spacedBy(2.dp)){
                    if(countLabel==null)Icon(painterResource(R.drawable.web_bell),"Notifications",Modifier.size(11.dp),tint=androidx.compose.ui.graphics.Color.White)
                    Text(if(count>99)"99+" else count.toString(),
                        if(countLabel==null)Modifier else Modifier.clearAndSetSemantics{contentDescription=countLabel},
                        fontSize=11.sp,lineHeight=14.sp,maxLines=1,
                        fontWeight=FontWeight.Bold,color=androidx.compose.ui.graphics.Color.White)
                }
            }
            Column(Modifier.weight(1f).padding(horizontal=12.dp)){
                Text(label,fontWeight=FontWeight.Bold,fontSize=14.sp)
                if(hint.isNotBlank())Text(hint,color=Muted,fontSize=12.sp,lineHeight=18.sp)
            }
            trailing()
            Text("›",color=Accent,fontSize=22.sp)
        }
    }
}

@Composable
internal fun EventMenuRow(events:List<LimitedEvent>,offset:Long,open:()->Unit){
    fun serverTime()=SystemClock.elapsedRealtime()+offset
    var now by remember(events,offset){mutableLongStateOf(serverTime())}
    val counts=remember(events,now){limitedMenuCounts(events,now)}
    // The existing controller handles schedule edits. Wake once when a start
    // passes while the menu stays open, without polling the network.
    LaunchedEffect(events,counts.nextStart,offset){
        val next=counts.nextStart ?: return@LaunchedEffect
        delay((next-serverTime()).coerceAtLeast(0))
        now=maxOf(next,serverTime())
    }
    fun label(n:Int,kind:String)="$n $kind"+if(n==1)"" else "s"
    val notices=listOfNotNull(
        if(counts.active>0)label(counts.active,"active event") else null,
        if(counts.invited>0)label(counts.invited,"invitation") else null
    ).joinToString(", ")
    HubRow(R.drawable.web_draft,"Events","Constructed, Booster Draft and Sealed",
        counts.active+counts.invited,notices,trailing={
            if(counts.scheduled>0)Row(Modifier.padding(end=12.dp)
                .background(Accent.copy(.15f),CircleShape).padding(horizontal=8.dp,vertical=4.dp)
                .clearAndSetSemantics{contentDescription=label(counts.scheduled,"scheduled event")},
                verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(4.dp)){
                Icon(painterResource(R.drawable.web_bell),null,Modifier.size(14.dp),tint=Accent)
                Text(counts.scheduled.toString(),color=Accent,fontSize=12.sp,lineHeight=16.sp,fontWeight=FontWeight.Bold)
            }
        },click=open)
}

@Composable
fun LocalReminder(account:AccountModel,backup:()->Unit){
    Frame{
        Text("Stored only on this device",fontWeight=FontWeight.Bold,fontSize=14.sp)
        Text("Without cloud sync or a backup, you could lose your decks and collection.",fontSize=13.sp,lineHeight=19.sp)
        Row(verticalAlignment=Alignment.CenterVertically){
            Box(Modifier.weight(1f)){AccountRow(account,compact=true)}
            OutlinedButton(onClick=backup){Text("Make a backup",fontSize=13.sp)}
        }
    }
}

@Composable
fun MobileHub(account:AccountModel,cache:OfflineCards,initial:String,inspect:(Copy)->Unit,backup:()->Unit,
    trade:()->Unit,close:()->Unit){
    val context=LocalContext.current
    val limited=LocalLimited.current
    var page by remember{mutableStateOf(initial)}
    var dialog by remember{mutableStateOf("")}
    val prefs=context.getSharedPreferences("navigation",0)
    val launch=listOf("Decks","Collection","Scan","Search","Life","Inspiration","News")
    var start by remember{mutableIntStateOf(prefs.getInt("start",6).coerceIn(launch.indices))}
    val settingsScroll=rememberScrollState()
    fun back(){if(page==initial)close() else page=if(page=="Version & changelog")"Settings" else "Menu"}
    BackHandler{back()}
    Column(Modifier.fillMaxSize().then(if(page=="Menu" || page=="Settings" || page=="Version & changelog")Modifier.pageInsets() else Modifier.safeDrawingPadding()).padding(horizontal=8.dp)){
        when(page){
            "Menu"->GlassPage(header={
                PageBar(page,close){
                    HeaderIconButton(onClick={page="Settings"}){Icon(Icons.Default.Settings,"Settings")}
                }
            }){inset->
                Column(Modifier.verticalScroll(rememberScrollState()).padding(top=inset,bottom=18.dp)){
                    Hero()
                    if(!account.active)LocalReminder(account,backup)
                    val nav=LocalGroup.current
                    if(account.active)HubRow(R.drawable.web_friends,"Playgroup","Friends, trades and comments",account.social.badgeCount()){nav?.go("friends")}
                    EventMenuRow(limited?.events.orEmpty(),limited?.offset?:0L){
                        if(limited!=null)limited.open("") else page="Draft"
                    }
                    HubRow(R.drawable.web_trade,"Trade","Compare cards and confirm a trade"){if(account.active)trade() else dialog="Account & Sync"}
                    HubRow(R.drawable.web_lands,"Land Calculator","Calculate basic lands from mana symbols"){page="Lands"}
                    HubRow(R.drawable.web_news,"News","Latest Magic news"){page="News"}
                    HubRow(R.drawable.web_gavel,"Ask AI Judge","Look up rules and ask a question"){page="Judge"}
                    HubRow(R.drawable.web_library,"Format rules","Read the rules for each format"){page="Format rules"}
                    HubRow(R.drawable.web_ban,"Ban lists","Check banned and restricted cards"){page="Ban lists"}
                    HubRow(R.drawable.web_share,"Share app","Send a link to Deckhand"){
                        val share=Intent(Intent.ACTION_SEND).apply{
                            type="text/plain"
                            putExtra(Intent.EXTRA_SUBJECT,"Deckhand")
                            putExtra(Intent.EXTRA_TEXT,"https://mtgdeckhand.com/")
                        }
                        context.startActivity(Intent.createChooser(share,"Share Deckhand"))
                    }
                }
            }
            "Settings"->GlassPage(header={MobileBar(page,::back)}){inset->
                Column(Modifier.verticalScroll(settingsScroll).padding(top=inset)){
                    Intro("Your preferences","Make it yours.","Manage your account, backups and app preferences.")
                    HubRow(R.drawable.web_share,"Account & Sync",if(account.active)account.email else "Optional account for cloud saving"){dialog="Account & Sync"}
                    HubRow(R.drawable.web_brush,"Personalization","${launch[start]} on launch · Color scheme"){dialog="Personalization"}
                    HubRow(R.drawable.web_camera,"Card scanner","Recognition, scan speed and repeat detection"){dialog="Scanner"}
                    HubRow(R.drawable.web_heart,"Life Tracker","Turn timer and saved games"){dialog="Life Tracker"}
                    HubRow(R.drawable.web_binder,"Collection","Card display and trade history"){dialog="Collection"}
                    HubRow(R.drawable.web_bell,"Notifications","Updates, spoilers and social alerts"){dialog="Notifications"}
                    HubRow(R.drawable.web_bug,"Bug report & feedback","Report a problem or suggest an improvement"){dialog="Feedback"}
                    HubRow(R.drawable.web_history,"Version & changelog","Android "+BuildConfig.VERSION_NAME){page="Version & changelog"}
                }
            }
            "Version & changelog"->ReleaseHistory(::back)
            "Judge"->Judge(account,cache,::back)
            "Draft"->DraftTools(::back)
            "Lands"->Lands(null,emptyList(),cache,emptyMap(),{},close=::back)
            else->Reference(page,cache,inspect,::back)
        }
    }
    var confirm by remember{mutableStateOf("")}
    val games:GameStore=androidx.lifecycle.viewmodel.compose.viewModel()
    val cloudHistory=account.active && account.snapshot.games.orEmpty().any{it.events.isNotEmpty()}
    val localHistory=games.games.current?.events?.isNotEmpty()==true || games.games.previous.any{it.events.isNotEmpty()}
    if(confirm.isNotEmpty()){
        val trades=confirm=="trade"
        SheetDialog(onDismissRequest={confirm=""},title={Text("Clear $confirm history?")},
            text={Text(if(trades)"This deletes previous trades from your account. Collection counts stay unchanged."
                else "Clear events from current and saved games, including account saves? Scores, counters and saved games stay intact.")},
            confirmButton={TextButton(enabled=if(trades)!account.busy && account.pending.isEmpty() && !account.offline else !games.loading && (!cloudHistory || !account.busy && account.conflict.isEmpty()),
                onClick={if(trades)account.trade("historyClear") else {
                        if(cloudHistory)account.clearLifeHistory()
                        if(localHistory)games.save(games.games.withoutHistory())
                    }
                    confirm=""}){Text("Clear",color=MaterialTheme.colorScheme.error)}})
    }
    when(dialog){
        "Account & Sync"->AccountSheet(account,backup){dialog=""}
        "Feedback"->FeedbackDialog(account,{dialog=""},{dialog="Account & Sync"})
        "Scanner"->ScanSettings(context.scanOptions(),{dialog=""}){dialog=""}
        "Notifications"->NotificationSettings{dialog=""}
        "Personalization"->PersonalizationDialog(launch,start,{start=it;prefs.edit().putInt("start",it).apply()}){dialog=""}
        ""->Unit
        else->SheetDialog(onDismissRequest={dialog=""},title={Text(dialog)},text={
            Column(Modifier.verticalScroll(rememberScrollState())){
                when(dialog){
                    "Life Tracker"->{
                        var timer by remember{mutableStateOf(prefs.getBoolean("timer",false))}
                        Row(verticalAlignment=Alignment.CenterVertically){
                            Text("Turn timer for new games",Modifier.weight(1f))
                            CompactSwitch(timer,{timer=it;prefs.edit().putBoolean("timer",it).apply()})
                        }
                        var theme by remember{mutableStateOf(prefs.getString("lifeDiceTheme",null)?:diceThemes.first())}
                        Choice("Dice theme",diceThemes,theme){theme=it;prefs.edit().putString("lifeDiceTheme",it).apply()}
                        ClearHistoryButton("Clear history",cloudHistory || localHistory){confirm="life tracker"}
                    }
                    "Collection"->{
                        var prices by remember{mutableStateOf(prefs.getBoolean("showPrices",true))}
                        Row(verticalAlignment=Alignment.CenterVertically){
                            Text("Show collection prices",Modifier.weight(1f))
                            CompactSwitch(prices,{prices=it;prefs.edit().putBoolean("showPrices",it).apply()})
                        }
                        ClearHistoryButton("Clear trade history",account.active && !account.snapshot.trade?.history.isNullOrEmpty()){confirm="trade"}
                    }
                }
            }
        })
    }
}

@Composable
internal fun ColumnScope.ClearHistoryButton(label:String,enabled:Boolean,click:()->Unit){
    HorizontalDivider(Modifier.padding(vertical=12.dp),color=Foreground.copy(.14f))
    OutlinedButton(enabled=enabled,onClick=click,modifier=Modifier.align(Alignment.CenterHorizontally),
        border=BorderStroke(1.dp,IssueRed),colors=ButtonDefaults.outlinedButtonColors(contentColor=IssueRed,disabledContentColor=IssueRed.copy(.55f))){
        Icon(painterResource(R.drawable.web_trash),null,Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text(label)
    }
}
