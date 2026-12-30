package com.mtgdeckhand.app

import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.compose.foundation.layout.*
import coil.compose.AsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

// Decode at the output size and encode just the pixels, without camera metadata.
internal fun feedbackPhoto(source:ImageDecoder.Source):ByteArray {
    val bitmap=ImageDecoder.decodeBitmap(source){ decoder, info, _ ->
        decoder.allocator=ImageDecoder.ALLOCATOR_SOFTWARE
        val size=info.size
        val scale=minOf(1.0,2048.0/maxOf(size.width,size.height))
        decoder.setTargetSize((size.width*scale).toInt().coerceAtLeast(1),(size.height*scale).toInt().coerceAtLeast(1))
    }
    try {
        val out=ByteArrayOutputStream()
        for(quality in listOf(86,70,55)){
            out.reset()
            check(bitmap.compress(Bitmap.CompressFormat.JPEG,quality,out))
            if(out.size()<=1536*1024)return out.toByteArray()
        }
        error("Image too large")
    }finally{bitmap.recycle()}
}

@Composable
internal fun FeedbackDialog(account:AccountModel,close:()->Unit,signIn:()->Unit){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var bug by remember{mutableStateOf(true)}
    var title by remember{mutableStateOf("")}
    var message by remember{mutableStateOf("")}
    var sending by remember{mutableStateOf(false)}
    var error by remember{mutableStateOf("")}
    var photo by remember{mutableStateOf<ByteArray?>(null)}
    var preparing by remember{mutableStateOf(false)}
    val picker=rememberLauncherForActivityResult(PickVisualMedia()){ uri:Uri? ->
        if(uri!=null)scope.launch{
            preparing=true
            error=""
            try{
                photo=withContext(Dispatchers.IO){feedbackPhoto(ImageDecoder.createSource(context.contentResolver,uri))}
            }catch(e:CancellationException){throw e}
            catch(_:Exception){error="Couldn’t read this image. Try another screenshot or photo."}
            finally{preparing=false}
        }
    }
    AlertDialog(onDismissRequest={if(!sending)close()},title={Text("Bug report & feedback")},
        text={
            if(!account.active) Text("Sign in to send a bug report or feedback.")
            else Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(10.dp)){
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    FilterChip(bug,{bug=true},{Text("Bug report")},enabled=!sending)
                    FilterChip(!bug,{bug=false},{Text("Feedback")},enabled=!sending)
                }
                OutlinedTextField(title,{title=it.take(120)},Modifier.fillMaxWidth(),enabled=!sending,
                    label={Text("Title")},singleLine=true)
                OutlinedTextField(message,{message=it.take(2000)},Modifier.fillMaxWidth(),enabled=!sending,
                    label={Text("Message")},minLines=4,maxLines=8)
                photo?.let{AsyncImage(it,"Attached image",Modifier.fillMaxWidth().height(126.dp))}
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(enabled=!sending && !preparing,onClick={
                        picker.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly))
                    }){Text(if(preparing)"Preparing…" else if(photo==null)"Attach image" else "Replace")}
                    if(photo!=null)TextButton(enabled=!sending && !preparing,onClick={photo=null;error=""}){Text("Remove")}
                }
                if(photo!=null)Text("Check the image for private information before sending it to support.",style=MaterialTheme.typography.bodySmall)
                if(error.isNotEmpty())Text(error,color=IssueRed)
            }
        },
        confirmButton={
            if(!account.active)OutlinedButton(border=androidx.compose.foundation.BorderStroke(1.dp,Foreground),onClick=signIn){Text("Sign in")}
            else Button(colors=goldButtonColors(),enabled=!sending && !preparing && title.isNotBlank() && message.isNotBlank(),onClick={
                sending=true
                error=""
                scope.launch{
                    try{
                        val version=requireNotNull(context.packageManager.getPackageInfo(context.packageName,0).versionName)
                        when(account.feedback(if(bug)"bug" else "feedback",title,message,version,photo)){
                            in 200..299->{account.message="Thanks for your feedback!";close()}
                            400,413->error="Check your report and try a smaller image."
                            429->error="Please wait before sending another report."
                            401,403->error="Please sign in again."
                            else->error="Couldn’t send. Please try again."
                        }
                    }catch(e:CancellationException){throw e}
                    catch(_:Exception){error="Couldn’t connect. Please try again."}
                    finally{sending=false}
                }
            }){Text(if(sending)"Sending…" else "Send")}
        },dismissButton={TextButton(enabled=!sending,onClick=close){Text("Cancel")}})
}
