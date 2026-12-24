package com.mtgdeckhand.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import org.json.JSONArray

@Composable
internal fun ReleaseHistory(back:()->Unit){
    val context=LocalContext.current
    val entries=remember{context.assets.open("changes.json").bufferedReader().use{JSONArray(it.readText())}}
    val dates=remember{DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)}
    GlassPage(header={MobileBar("Version & changelog",back)}){inset->
        LazyColumn(Modifier.fillMaxSize(),contentPadding=PaddingValues(top=inset+8.dp,bottom=28.dp),
            verticalArrangement=Arrangement.spacedBy(8.dp)){
            item{
                Row(Modifier.fillMaxWidth().padding(horizontal=8.dp),verticalAlignment=Alignment.CenterVertically){
                    Text("Android "+BuildConfig.VERSION_NAME,Modifier.weight(1f),fontWeight=FontWeight.Bold)
                    Updates()
                }
            }
            items(entries.length(),key={entries.getJSONObject(it).getString("version")}){index->
                val entry=entries.getJSONObject(index)
                val notes=entry.getJSONArray("notes")
                var expanded by rememberSaveable { mutableStateOf(index==0) }
                val angle by animateFloatAsState(if(expanded)180f else 0f,label="Release disclosure")
                Surface(Modifier.fillMaxWidth(),color=Glass,shape=RoundedCornerShape(16.dp),
                    border=BorderStroke(1.dp,if(expanded)Accent else MaterialTheme.colorScheme.outlineVariant)){
                    Column{
                        Row(Modifier.fillMaxWidth().clickable{expanded=!expanded}.padding(16.dp),
                            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                            Text(entry.getString("version"),Modifier.weight(1f),fontSize=17.sp,fontWeight=FontWeight.Bold)
                            Text(dates.format(LocalDate.parse(entry.getString("date"))),color=Muted,fontSize=14.sp)
                            Icon(Icons.Default.KeyboardArrowDown,if(expanded)"Collapse" else "Expand",Modifier.rotate(angle))
                        }
                        AnimatedVisibility(expanded){
                            Column(Modifier.padding(start=16.dp,end=16.dp,bottom=16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                                for(i in 0 until notes.length())Row(horizontalArrangement=Arrangement.spacedBy(10.dp)){
                                    Text("•",color=Accent,fontWeight=FontWeight.Bold)
                                    Text(notes.getString(i),fontSize=15.sp,lineHeight=21.sp)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
