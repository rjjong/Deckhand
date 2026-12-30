package com.mtgdeckhand.app

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer

class SettingsUiTest {
    @Test fun dismissSavesOnlyValidExistingListEdits(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val ui=inst.uiAutomation
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        fun find(node:AccessibilityNodeInfo?,match:(AccessibilityNodeInfo)->Boolean):AccessibilityNodeInfo?{
            if(node==null || match(node))return node
            return (0 until node.childCount).firstNotNullOfOrNull{find(node.getChild(it),match)}
        }
        fun waitFor(match:(AccessibilityNodeInfo)->Boolean):AccessibilityNodeInfo{
            repeat(60){
                if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
                find(ui.rootInActiveWindow,match)?.let{return it}
                Thread.sleep(80)
            }
            error("Expected the list editor")
        }
        val list=WantList("my-list","Original")
        fun edit(name:String,expected:List<String>,newList:Boolean=false){
            val saved=java.util.concurrent.CopyOnWriteArrayList<String>()
            val open=androidx.compose.runtime.mutableStateOf(true)
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    if(!open.value)Text("Editor closed")
                    else WantListName(listOf(list),{open.value=false},if(newList)null else list){
                        saved.add(it)
                    }
                }}}
            }
            val input=waitFor{it.isEditable}
            if(name!=list.name){
                assertTrue(input.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,android.os.Bundle().apply{
                    putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,name)
                }))
            }
            waitFor{it.isEditable && it.text?.toString()?.contains(name)==true}
            ui.waitForIdle(300,3000)
            assertNull(find(ui.rootInActiveWindow){it.text?.toString() in listOf("Save","Cancel","Done") || it.contentDescription=="Back"})
            val title=waitFor{it.text?.toString()==if(newList)"New want list" else "Rename want list"}
            val bounds=android.graphics.Rect().also{title.getBoundsInScreen(it)}
            assertTrue("A one-field sheet should wrap its content",bounds.top>activity.window.decorView.height/2)
            dismissSheet()
            // Wait for Compose to dispose the editor before opening another with the same list ID.
            waitFor{it.text?.toString()=="Editor closed"}
            assertEquals(expected,saved)
        }
        try{
            edit("New name",listOf("New name"))
            edit("Original",emptyList())
            edit("All wants",emptyList())
            edit("Create",emptyList(),newList=true)
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun attachmentResizesAndReencodesScreenshots(){
        val bytes=ByteArrayOutputStream()
        val bitmap=Bitmap.createBitmap(1200,2400,Bitmap.Config.ARGB_8888)
        bitmap.compress(Bitmap.CompressFormat.PNG,100,bytes)
        bitmap.recycle()
        val jpeg=feedbackPhoto(ImageDecoder.createSource(ByteBuffer.wrap(bytes.toByteArray())))
        assertTrue(jpeg.size<=1536*1024)
        val info=BitmapFactory.Options().apply{inJustDecodeBounds=true}
        BitmapFactory.decodeByteArray(jpeg,0,jpeg.size,info)
        assertEquals("image/jpeg",info.outMimeType)
        assertEquals(1024,info.outWidth)
        assertEquals(2048,info.outHeight)
    }

    @Test fun passwordIsHiddenOnModeChangeAndReleasesExpandIndependently(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val app=inst.targetContext
        val activity=inst.startActivitySync(Intent(app,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        val ui=inst.uiAutomation
        fun nodes(root:AccessibilityNodeInfo?):List<AccessibilityNodeInfo>{
            if(root==null)return emptyList()
            return listOf(root)+(0 until root.childCount).flatMap{nodes(root.getChild(it))}
        }
        fun waitFor(label:String):AccessibilityNodeInfo{
            repeat(80){
                nodes(ui.rootInActiveWindow).find{it.text?.toString()==label || it.contentDescription?.toString()==label}?.let{return it}
                Thread.sleep(100)
            }
            error("Missing $label")
        }
        fun click(label:String){
            var action=waitFor(label)
            while(!action.isClickable)action=requireNotNull(action.parent)
            assertTrue(action.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            Thread.sleep(450)
        }
        try{
            inst.runOnMainSync{
                val account=AccountModel(activity.application,{null}){_,_->error("Unexpected request")}
                activity.setContent{GuildTheme{Surface{AccountRow(account)}}}
            }
            click("Sign in")
            click("Show")
            waitFor("Hide")
            click("Create account")
            waitFor("Show")
            click("Show")
            click("Hide")
            dismissSheet()
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{ReleaseHistory{}}}}}
            val releases=app.assets.open("changes.json").bufferedReader().use{org.json.JSONArray(it.readText())}
            fun first(index:Int)=releases.getJSONObject(index).getJSONArray("notes").getString(0)
            waitFor(first(0))
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text?.toString()==first(1)})
            click(releases.getJSONObject(1).getString("version"))
            waitFor(first(1))
            click(BuildConfig.VERSION_NAME)
            // Wait for AnimatedVisibility to remove the notes from the accessibility tree.
            val deadline=android.os.SystemClock.uptimeMillis()+5000
            while(android.os.SystemClock.uptimeMillis()<deadline &&
                nodes(ui.rootInActiveWindow).any{it.text?.toString()==first(0)})Thread.sleep(100)
            assertFalse(nodes(ui.rootInActiveWindow).any{it.text?.toString()==first(0)})
            waitFor(first(1))
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
