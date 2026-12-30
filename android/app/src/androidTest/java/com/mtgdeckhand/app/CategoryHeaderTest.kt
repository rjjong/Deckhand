package com.mtgdeckhand.app

import android.app.Instrumentation
import android.content.Intent
import android.graphics.Rect
import android.os.SystemClock
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.roundToInt

class CategoryHeaderTest {
    private fun startHost(inst:Instrumentation):ComponentActivity {
        val activity=inst.startActivitySync(Intent(inst.targetContext,ComponentActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as ComponentActivity
        inst.runOnMainSync{activity.enableEdgeToEdge()}
        return activity
    }

    private fun find(node:AccessibilityNodeInfo?,title:String):AccessibilityNodeInfo? {
        if(node==null || node.text?.toString()==title || node.contentDescription?.toString()==title)return node
        return (0 until node.childCount).firstNotNullOfOrNull{find(node.getChild(it),title)}
    }

    @Test fun deckGroupsAndPriceOrderingSurviveReopening(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=startHost(inst)
        val ui=inst.uiAutomation
        val prefs=activity.getSharedPreferences("navigation",0)
        val old=prefs.all
        val owner=UUID.randomUUID().toString()
        val decks=listOf(Shelf("a","Alpha","commander",bracket=3),Shelf("b","Beta","commander"))
        val prices=mapOf("a" to ShelfMetrics(4.0,false,"WU",3),"b" to ShelfMetrics(1.0,false,"WU",4))
        fun node(title:String):AccessibilityNodeInfo {
            repeat(60) {
                if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
                find(ui.rootInActiveWindow,title)?.let{return it}
                Thread.sleep(80)
            }
            error("Missing $title")
        }
        fun tap(title:String){
            val button=generateSequence(node(title)){it.parent}.first{it.isClickable}
            assertTrue(button.performAction(AccessibilityNodeInfo.ACTION_CLICK))
            inst.waitForIdleSync()
        }
        fun left(title:String)=Rect().also{node(title).getBoundsInScreen(it)}.left
        try {
            prefs.edit().putString("deckLibraryGroup","Format").putString("deckSort","Name ↑").apply()
            val account=AccountModel(activity.application,{Session(owner,"fixture","","")},{_,_->error("Unexpected request")}){
                _,_->Snapshot(1,emptyList(),emptyList())
            }
            fun render(key:Int)=inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    if(account.active)androidx.compose.runtime.key(key){
                        LibraryHome(true,decks,emptyList(),decks.map{Total(it.id,1,"")},account,prices,
                            emptyList(),{},{_,_->},{},false,{},{},{},open={},edit={_,_->},create={},scan={},other={},newList={})
                    }
                }}}
            }
            render(1)
            tap("Group by Format")
            tap("Bracket")
            node("BRACKET 3 · 1")
            node("BRACKET 4 · 1")
            node("Includes estimates")
            tap("Group by Bracket")
            tap("Color")
            node("WHITE / BLUE · 2")
            assertTrue(left("Alpha")<left("Beta"))
            tap("Sort")
            tap("Price · low to high")
            node("Group by Color")
            assertTrue(left("Beta")<left("Alpha"))
            render(2)
            node("WHITE / BLUE · 2")
            assertTrue(left("Beta")<left("Alpha"))
        } finally {
            prefs.edit().putString("deckLibraryGroup",old["deckLibraryGroup"] as String?)
                .putString("deckSort",old["deckSort"] as String?).apply()
            inst.runOnMainSync{activity.finish()}
            WorkspaceStore(inst.targetContext).erase(owner)
        }
    }

    @Test fun sharedDecksScrollBehindTitleWithFriendPinnedBelow(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val ui=inst.uiAutomation
        val activity=startHost(inst)
        val owner=UUID.randomUUID().toString()
        val edge=UUID.randomUUID().toString()
        val decks=List(48){"""{"id":"d$it","name":"Deck $it","format":"modern"}"""}.joinToString()
        fun bounds(node:AccessibilityNodeInfo)=Rect().also{node.getBoundsInScreen(it)}
        fun waitForHeading(scrolled:Boolean):AccessibilityNodeInfo {
            repeat(80){
                if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
                val root=ui.rootInActiveWindow
                val heading=find(root,"ROBIN · 48")
                if(heading!=null && (find(root,"Deck 0")==null)==scrolled)return heading
                Thread.sleep(100)
            }
            error("Expected Robin's shared decks (scrolled=$scrolled)")
        }
        try{
            val cache=ViewModelProvider(activity)[OfflineCards::class.java]
            val account=AccountModel(activity.application,{Session(owner,"fixture","","")},{_,params->
                val reply=when(params["op"]){
                    "list"->"""{"me":{"handle":"mage-111111111111","name":"Tester"},"friends":[
                        {"handle":"abcdef0123456789@deckhand","name":"Robin","remote":true,"requestId":"$edge"}]}"""
                    "decks"->"""{"decks":[$decks]}"""
                    else->error("Unexpected request")
                }
                com.google.gson.Gson().fromJson(reply,GroupReply::class.java)
            }){_,_->Snapshot(1,emptyList(),emptyList())}
            inst.runOnMainSync{activity.setContent{GuildTheme{Surface{
                if(account.active)PlaygroupPage(account,cache,true,null,{},{})
            }}}}
            val heading=waitForHeading(false)
            val grid=generateSequence(heading){it.parent}.first{it.isScrollable}
            fun title()=bounds(requireNotNull(find(ui.rootInActiveWindow,"Shared With Me")))
            val bar=title()
            val pinned=bounds(heading)
            assertTrue("The grid should extend behind the title",bounds(grid).top<bar.top)
            val density=activity.resources.displayMetrics.density
            // MobileBar centers the title. CategoryTitle has 10dp of padding above the text.
            assertEquals(bar.exactCenterY()+(TitleBarHeight.value/2+10)*density,pinned.top.toFloat(),2f)
            assertTrue(grid.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD))
            assertEquals("The friend heading should stay pinned",pinned,bounds(waitForHeading(true)))
            assertEquals("The title should stay fixed",bar,title())
        }finally{
            inst.runOnMainSync{activity.finish()}
            WorkspaceStore(inst.targetContext).erase(owner)
        }
    }

    @Test fun pinnedCategoryBlursOnlyTheCardsBehindIt(){
        org.junit.Assume.assumeTrue(supportsBlur)
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=startHost(inst)
        val edge=AtomicInteger()
        val scroll=LazyGridState()
        try{
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    GlassPage(modifier=Modifier.padding(horizontal=8.dp),header={
                        Spacer(Modifier.fillMaxWidth().height(84.dp).onGloballyPositioned{
                            edge.set(it.boundsInWindow().bottom.toInt())
                        })
                    }){inset->
                        val headers=rememberCategoryHeaders(scroll,inset)
                        LazyVerticalGrid(GridCells.Fixed(1),Modifier.frostCategories(headers),state=scroll){
                            categoryHeader(headers,"Example"){CategoryTitle("Example",1,false){}}
                            item{
                                Canvas(Modifier.fillMaxWidth().height(1600.dp)){
                                    val stripe=4.dp.toPx()
                                    for(i in 0..(size.width/stripe).toInt()){
                                        val x=i*stripe
                                        val red=x<size.width*.55f || (x<size.width*.8f && i%2==0)
                                        drawRect(if(red)Color.Red else Color.Blue,Offset(x,0f),Size(stripe+1,size.height))
                                    }
                                }
                            }
                        }
                    }
                }}}
            }
            inst.waitForIdleSync()
            runBlocking(Dispatchers.Main){scroll.scrollToItem(1)}
            inst.waitForIdleSync()
            Thread.sleep(700)
            val density=activity.resources.displayMetrics.density
            val bar=edge.get()
            assertTrue("Title should be measured",bar>0)
            val middle=bar+(18*density).roundToInt()
            val image=inst.uiAutomation.takeScreenshot()
            try{
                fun red(x:Int,y:Int)=android.graphics.Color.red(image.getPixel(x,y))
                fun redRange(y:Int):Int{
                    val reds=(image.width*63/100..image.width*73/100).map{red(it,y)}
                    return reds.max()-reds.min()
                }
                val contrast=red(image.width/2,middle)-red(image.width*95/100,middle)
                assertTrue("The background should show through the tint ($contrast)",contrast in 60..145)
                // The same band of art should look continuous through the title and category,
                // including the gutters outside the cards and the edge where both bars meet.
                for(x in listOf(image.width/2,image.width*70/100,image.width*95/100,(3*density).toInt())){
                    val reds=(bar-(24*density).roundToInt()..middle).map{red(x,it)}
                    val variation=reds.max()-reds.min()
                    assertTrue("Unexpected seam at x=$x, red channel varies by $variation",variation<=4)
                }
                assertTrue("Frost should soften stripes",redRange(middle)<24)
                assertTrue("Cards below the label should stay sharp",redRange(bar+(75*density).toInt())>210)
                val text=(bar until bar+(36*density).toInt()).maxOf{y->
                    (0 until image.width/4).maxOf{x->kotlin.math.abs(red(x,y)-red(image.width/4,y))}
                }
                assertTrue("Pinned text should stay sharp ($text)",text>60)
            }finally{image.recycle()}
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun pinnedGlassTracksTheGridWhileSwipingToAnotherTab(){
        org.junit.Assume.assumeTrue(supportsBlur)
        val inst=InstrumentationRegistry.getInstrumentation()
        val activity=startHost(inst)
        val pager=PagerState{2}
        val scroll=LazyGridState()
        val edge=AtomicInteger()
        try {
            inst.runOnMainSync{
                activity.setContent{GuildTheme{Surface{
                    GlassPage(header={
                        Column(Modifier.onGloballyPositioned{edge.set(it.boundsInWindow().bottom.roundToInt())}){
                            PageBar("Collection",{})
                        }
                    }){inset->
                        HorizontalPager(pager,beyondViewportPageCount=1,pageSpacing=16.dp){tab->
                            if(tab==0){
                                val headers=rememberCategoryHeaders(scroll,inset)
                                LazyVerticalGrid(GridCells.Fixed(1),Modifier.frostCategories(headers),state=scroll,
                                    contentPadding=PaddingValues(horizontal=8.dp)){
                                    categoryHeader(headers,"Binders"){CategoryTitle("Binders",3,false){}}
                                    item{Canvas(Modifier.fillMaxWidth().height(1600.dp)){drawRect(Color.Blue)}}
                                }
                            }else Canvas(Modifier.fillMaxSize()){drawRect(Color.Blue)}
                        }
                    }
                }}}
            }
            inst.waitForIdleSync()
            runBlocking(Dispatchers.Main){scroll.scrollToItem(1)}
            fun checkGlass(tab:Int,fraction:Float){
                runBlocking(Dispatchers.Main){pager.scrollToPage(tab,fraction)}
                inst.waitForIdleSync()
                Thread.sleep(350)
                val image=inst.uiAutomation.takeScreenshot()
                try {
                    val y=edge.get()+(18*activity.resources.displayMetrics.density).roundToInt()
                    fun blue(quarter:Int)=android.graphics.Color.blue(image.getPixel(image.width*quarter/4,y))
                    // Compare the blue channel to the red channel so either theme can be used.
                    fun contrast(quarter:Int)=blue(quarter)-android.graphics.Color.red(image.getPixel(image.width*quarter/4,y))
                    assertTrue("Wrong left tint at $tab / $fraction",if(tab==0)contrast(1)<160 else contrast(1)>230)
                    assertTrue("Wrong right tint at $tab / $fraction",if(tab==0 && fraction==0f)contrast(3)<160 else contrast(3)>230)
                }finally{image.recycle()}
            }
            checkGlass(0,0f)
            checkGlass(0,.5f)
            checkGlass(1,0f)
            checkGlass(0,0f)
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun collapsingPinnedGroupAnchorsTheNextHeadingBelowTheTitle(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val ui=inst.uiAutomation
        val activity=startHost(inst)
        val edge=AtomicInteger()
        val groups=listOf("Creatures","Artifacts","Lands").associateWith{type->
            List(48){Copy("deck","name:$type $it","$type $it")}
        }
        fun tap(label:String){
            repeat(40){
                if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
                val heading=find(ui.rootInActiveWindow,"$label · 48")
                val button=generateSequence(heading){it.parent}.firstOrNull{it.isClickable}
                if(button!=null && button.performAction(AccessibilityNodeInfo.ACTION_CLICK))return
                Thread.sleep(80)
            }
            error("Cannot collapse $label")
        }
        try{
            for(style in listOf("collection","deck","stack")){
                val scroll=LazyGridState()
                val banner=style!="collection"
                val stack=style=="stack"
                val count=if(stack)1 else 48
                val start=if(banner)1 else 0
                inst.runOnMainSync{
                    activity.setContent{GuildTheme{Surface{
                        GlassPage(header={
                            Spacer(Modifier.fillMaxWidth().height(92.dp).onGloballyPositioned{
                                edge.set(it.boundsInWindow().bottom.roundToInt())
                            })
                        }){inset->
                            androidx.compose.runtime.key(style){
                                CardGrid(emptyList(),groups=groups,list=!stack,stack=stack,state=scroll,inset=inset,
                                    deckStyle=banner,open={},top=if(banner)({Spacer(Modifier.height(220.dp))}) else null)
                            }
                        }
                    }}}
                }
                fun waitFor(items:Int){
                    repeat(60){
                        inst.waitForIdleSync()
                        if(scroll.layoutInfo.totalItemsCount==items && !scroll.isScrollInProgress)return
                        Thread.sleep(60)
                    }
                    error("$style expected $items items, got ${scroll.layoutInfo.totalItemsCount}")
                }
                val total=start+3*(1+count)
                waitFor(total)
                // Tapping an ordinary heading must leave the top of the page in place.
                tap("CREATURES")
                waitFor(total-count)
                assertEquals(0,scroll.firstVisibleItemIndex)
                assertEquals(0,scroll.firstVisibleItemScrollOffset)
                tap("CREATURES")
                waitFor(total)
                runBlocking(Dispatchers.Main){scroll.scrollToItem(start+if(stack)1 else 24,if(stack)780 else 42)}
                tap("CREATURES")
                waitFor(total-count)
                val layout=scroll.layoutInfo
                val next=layout.visibleItemsInfo.first{it.key=="category/Artifacts"}
                assertEquals("$style must start at the next category",edge.get(),next.offset.y-layout.viewportStartOffset)
                assertTrue(layout.visibleItemsInfo.any{it.key==if(stack)"stack/Artifacts" else "card/Artifacts/0"})
                runBlocking(Dispatchers.Main){scroll.scrollToItem(start+count+3,if(stack)780 else 42)}
                tap("LANDS")
                waitFor(total-2*count)
                assertTrue("$style should keep the final heading visible",
                    scroll.layoutInfo.visibleItemsInfo.any{it.key=="category/Lands"})
            }
        }finally{inst.runOnMainSync{activity.finish()}}
    }

    @Test fun headingsFollowGlassBarAndYieldToTheNextGroup(){
        val inst=InstrumentationRegistry.getInstrumentation()
        val ui=inst.uiAutomation
        val activity=startHost(inst)
        val edge=AtomicInteger()
        val selected=AtomicInteger()
        val groups=listOf("Creatures","Lands").associateWith{type->
            List(36){Copy("deck","name:$type $it","$type $it")}
        }
        fun assertPinned(title:String):AccessibilityNodeInfo {
            val bounds=Rect()
            repeat(40){
                if(android.os.Build.VERSION.SDK_INT>=33)ui.clearCache()
                // Check the text. Accessibility expands the row's tap target to at least 48dp.
                val heading=find(ui.rootInActiveWindow,"$title · 36")
                heading?.getBoundsInScreen(bounds)
                val padding=(activity.resources.displayMetrics.density*10).roundToInt()
                if(heading!=null && edge.get()>0 && bounds.top==edge.get()+padding)return heading
                Thread.sleep(100)
            }
            error("Expected $title below ${edge.get()}, got $bounds")
        }
        try{
            for(banner in listOf(true,false)){
                val scroll=LazyGridState()
                inst.runOnMainSync{
                    activity.setContent{GuildTheme{Surface{
                        GlassPage(header={
                            Text("Title and tabs",Modifier.height(92.dp).onGloballyPositioned{
                                edge.set(it.boundsInWindow().bottom.toInt())
                            })
                        }){inset->
                            CardGrid(emptyList(),groups=groups,list=true,state=scroll,inset=inset,
                                select={selected.set(it.size)},deckStyle=banner,open={},
                                top=if(banner)({Spacer(Modifier.height(200.dp))}) else null)
                        }
                    }}}
                }
                inst.waitForIdleSync()
                runBlocking(Dispatchers.Main){scroll.scrollToItem(18)}
                val node=assertPinned("CREATURES")
                val button=generateSequence(node){it.parent}.first{it.isLongClickable}
                selected.set(0)
                assertTrue(button.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK))
                inst.waitForIdleSync()
                assertEquals(36,selected.get())
                runBlocking(Dispatchers.Main){scroll.scrollToItem(56)}
                val target=Rect().also{assertPinned("LANDS").getBoundsInScreen(it)}
                selected.set(0)
                val down=SystemClock.uptimeMillis()
                fun touch(action:Int){
                    val event=MotionEvent.obtain(down,SystemClock.uptimeMillis(),action,
                        target.exactCenterX(),target.exactCenterY(),0)
                    try{inst.sendPointerSync(event)}finally{event.recycle()}
                }
                touch(MotionEvent.ACTION_DOWN)
                SystemClock.sleep(ViewConfiguration.getLongPressTimeout()+200L)
                touch(MotionEvent.ACTION_UP)
                inst.waitForIdleSync()
                assertEquals("Touch must reach the pinned header",36,selected.get())
                runBlocking(Dispatchers.Main){scroll.scrollToItem(11)}
                assertPinned("CREATURES")
            }
        }finally{inst.runOnMainSync{activity.finish()}}
    }
}
