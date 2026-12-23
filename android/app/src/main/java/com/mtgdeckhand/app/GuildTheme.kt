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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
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
val Gold @Composable get()=MaterialTheme.colorScheme.primary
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
    val scheme=base.copy(primary=if(light)Color(0xff805500) else ButtonGold,onPrimary=if(light)Color.White else Ink,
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
fun GuildPicker(close:()->Unit){
    val choice=LocalChoice.current
    val select=LocalSelect.current
    AlertDialog(onDismissRequest=close,title={Text("Color scheme")},text={
        Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(5.dp)){
            for(name in listOf("Device")+guilds.keys){
                val pair=guilds[name]
                Surface(onClick={select(name)},shape=RoundedCornerShape(14.dp),
                    border=BorderStroke(1.dp,if(choice==name)Accent else MaterialTheme.colorScheme.outlineVariant),
                    color=if(choice==name)MaterialTheme.colorScheme.secondaryContainer else Glass){
                    Row(Modifier.fillMaxWidth().padding(horizontal=12.dp).heightIn(min=48.dp),verticalAlignment=Alignment.CenterVertically){
                        if(pair!=null){
                            pair.forEach{ManaSymbol(it.toString(),Modifier.size(21.dp))}
                            Spacer(Modifier.width(6.dp))
                        }
                        Text(if(pair==null)"Follow device" else name,Modifier.weight(1f).padding(start=4.dp))
                        if(choice==name)Text("✓")
                    }
                }
            }
        }
    },confirmButton={TextButton(onClick=close){Text("Done")}})
}
