package com.mtgdeckhand.app

import androidx.activity.ComponentActivity
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.view.WindowCompat

// Match src/core/formats.js. White-primary guilds use the light layout.
private val guilds=linkedMapOf("Azorius" to "WU","Dimir" to "BU","Rakdos" to "BR","Gruul" to "RG",
    "Selesnya" to "WG","Orzhov" to "BW","Izzet" to "UR","Golgari" to "BG","Boros" to "WR","Simic" to "GU")
private val mainColors=mapOf('W' to Color.White,'B' to Color(0xff100d0b),'U' to Color(0xff082940),
    'G' to Color(0xff042b1c),'R' to Color(0xff451216))
private val highlights=mapOf('W' to Color(0xfff3e7c7),'U' to Color(0xff51b6fe),'R' to Color(0xffff3932),'G' to Color(0xff32bb79))
private val LocalChoice=compositionLocalOf { "Device" }
private val LocalSelect=staticCompositionLocalOf<(String)->Unit>{{}}
val Foreground @Composable get()=MaterialTheme.colorScheme.onSurface
val Muted @Composable get()=MaterialTheme.colorScheme.onSurfaceVariant
val Glass @Composable get()=MaterialTheme.colorScheme.surfaceContainer
val Accent @Composable get()=MaterialTheme.colorScheme.secondary
val AccentText @Composable get()=MaterialTheme.colorScheme.primary
val AccentOnDark @Composable get()=MaterialTheme.colorScheme.inversePrimary
val Gold @Composable get()=MaterialTheme.colorScheme.primaryContainer
val Mint @Composable get()=MaterialTheme.colorScheme.tertiary
val ButtonGold=Color(0xffd8b355)
val Ink=Color(0xff12100f)

@Composable
fun GuildTheme(content:@Composable ()->Unit){
    val activity=LocalContext.current as ComponentActivity
    val prefs=remember{activity.getSharedPreferences("navigation",0)}
    var choice by remember{mutableStateOf(prefs.getString("guild","Device")?:"Device")}
    val pair=guilds[choice]?:if(isSystemInDarkTheme())"BR" else "WU"
    val light=pair.first()=='W'
    val surface=mainColors.getValue(pair.first())
    val fg=if(light)Ink else Color.White
    val accent=if(light)when(pair.last()){
        'U'->Color(0xff0665a7)
        'G'->Color(0xff087544)
        else->Color(0xffbe211b)
    }else highlights.getValue(pair.last())
    val base=if(light)lightColorScheme() else darkColorScheme()
    // Material uses primary for text and outlined actions. Keep gold for filled actions.
    val scheme=base.copy(primary=lerp(accent,fg,.25f),onPrimary=if(light)Color.White else Ink,
        primaryContainer=if(light)Color(0xff805500) else ButtonGold,onPrimaryContainer=if(light)Color.White else Ink,
        inversePrimary=lerp(highlights.getValue(pair.last()),Color.White,.25f),
        secondary=accent,onSecondary=if(light)Color.White else Ink,tertiary=if(light)Color(0xff086442) else Color(0xff8ee6c0),
        background=surface,onBackground=fg,surface=surface,onSurface=fg,
        surfaceContainerLowest=surface,surfaceContainerLow=lerp(surface,fg,.035f),
        surfaceContainer=lerp(surface,fg,.06f),surfaceContainerHigh=lerp(surface,fg,.085f),
        surfaceContainerHighest=lerp(surface,fg,.11f),surfaceVariant=lerp(surface,fg,.09f),
        onSurfaceVariant=lerp(surface,fg,.72f),outline=lerp(surface,fg,.45f),outlineVariant=lerp(surface,fg,.18f),
        secondaryContainer=lerp(surface,accent,.19f),onSecondaryContainer=fg)
    SideEffect{
        WindowCompat.getInsetsController(activity.window,activity.window.decorView).apply{
            isAppearanceLightStatusBars=light
            isAppearanceLightNavigationBars=light
        }
    }
    val foil=remember(activity){FoilLight(activity.getSystemService(android.hardware.SensorManager::class.java)!!)}
    CompositionLocalProvider(LocalFoil provides foil,LocalChoice provides choice,LocalSelect provides {name->
        choice=name
        prefs.edit().putString("guild",name).apply()
    }){MaterialTheme(colorScheme=scheme,
        typography=Typography().let{it.copy(headlineSmall=it.headlineSmall.copy(
            fontFamily=Cinzel,fontWeight=androidx.compose.ui.text.font.FontWeight.Bold))},
        shapes=Shapes(small=RoundedCornerShape(10.dp),medium=RoundedCornerShape(14.dp),
            large=RoundedCornerShape(16.dp),extraLarge=RoundedCornerShape(20.dp)),content=content)}
}

@Composable
internal fun goldButtonColors()=ButtonDefaults.buttonColors(
    containerColor=Gold,contentColor=MaterialTheme.colorScheme.onPrimaryContainer)

@Composable
private fun PreferenceTile(selected:Boolean,label:String,click:()->Unit,leading:@Composable ()->Unit){
    Surface(onClick=click,shape=RoundedCornerShape(10.dp),
        border=BorderStroke(1.dp,if(selected)Accent else MaterialTheme.colorScheme.outlineVariant),
        color=if(selected)Accent.copy(alpha=.13f) else Foreground.copy(alpha=.035f)){
        Row(Modifier.fillMaxWidth().heightIn(min=48.dp).padding(horizontal=9.dp,vertical=6.dp),
            verticalAlignment=Alignment.CenterVertically){
            leading()
            Text(label,Modifier.weight(1f).padding(start=6.dp),fontSize=13.sp,lineHeight=17.sp,color=Foreground)
        }
    }
}

@Composable
internal fun PersonalizationDialog(launch:List<String>,start:Int,change:(Int)->Unit,close:()->Unit){
    val choice=LocalChoice.current
    val select=LocalSelect.current
    val icons=listOf(R.drawable.web_decks,R.drawable.web_binder,R.drawable.web_camera,
        R.drawable.web_search,R.drawable.web_heart,R.drawable.web_spark,R.drawable.web_news)
    Dialog(onDismissRequest=close,properties=DialogProperties(usePlatformDefaultWidth=false)){
        Surface(Modifier.padding(12.dp).widthIn(max=480.dp).fillMaxWidth(),shape=RoundedCornerShape(22.dp),
            color=MaterialTheme.colorScheme.surfaceContainerLow,border=BorderStroke(1.dp,Foreground.copy(.15f))){
            Column(Modifier.padding(16.dp)){
                Text("Personalization",style=MaterialTheme.typography.headlineSmall)
                BoxWithConstraints(Modifier.weight(1f,fill=false).padding(top=12.dp)){
                    val columns=if(maxWidth>=310.dp && androidx.compose.ui.platform.LocalDensity.current.fontScale<=1.15f)2 else 1
                    Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(6.dp)){
                        Text("Startup page",fontFamily=Cinzel)
                        Text("Choose which page opens when you launch the app.",fontSize=13.sp,color=Muted)
                        for(row in listOf(6,0,1,3,5,4,2).chunked(columns)){
                            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                                row.forEach{i->Box(Modifier.weight(1f)){
                                    PreferenceTile(i==start,if(i==2)"Scan cards" else launch[i],{change(i)}){
                                        RadioButton(i==start,null,Modifier.size(18.dp))
                                        Icon(painterResource(icons[i]),null,Modifier.padding(start=5.dp).size(18.dp),tint=Foreground)
                                    }
                                }}
                                if(row.size<columns)Spacer(Modifier.weight(1f))
                            }
                        }
                        HorizontalDivider(Modifier.padding(vertical=4.dp))
                        Text("Color scheme",fontFamily=Cinzel)
                        PreferenceTile(choice=="Device","Follow device",{select("Device")}){
                            RadioButton(choice=="Device",null,Modifier.size(18.dp))
                        }
                        for(row in guilds.entries.chunked(columns)){
                            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                                row.forEach{(name,pair)->Box(Modifier.weight(1f)){
                                    PreferenceTile(choice==name,name,{select(name)}){
                                        Row(Modifier.size(18.dp).border(1.dp,Muted.copy(.4f),CircleShape).clip(CircleShape)){
                                            Box(Modifier.fillMaxHeight().weight(1f).background(mainColors.getValue(pair.first())))
                                            Box(Modifier.fillMaxHeight().weight(1f).background(highlights.getValue(pair.last())))
                                        }
                                        Spacer(Modifier.width(5.dp))
                                        pair.forEach{ManaSymbol(it.toString(),Modifier.size(16.dp))}
                                    }
                                }}
                            }
                        }
                    }
                }
                TextButton(onClick=close,modifier=Modifier.align(Alignment.End)){Text("Done")}
            }
        }
    }
}
