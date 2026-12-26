package com.mtgdeckhand.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException

data class PublicDeck(
    val id:String, val name:String, val author:String, val format:String,
    val coverId:String?=null, val bracket:Int?=null, val colors:String?=null, val likes:Int?=null
)
internal data class PublicDeckPage(val decks:List<PublicDeck>, val next:String?)

// Keep the cards and scroll position while the read-only preview is open.
internal class PublicDeckFeed(
    private val load:suspend (String?)->PublicDeckPage={ DiscoveryData.api.publicDecks(it) }
) {
    val decks=mutableStateListOf<PublicDeck>()
    private val seen=mutableSetOf<String>()
    var next by mutableStateOf<String?>("")
        private set
    var failed by mutableStateOf(false)
        private set

    suspend fun more(cursor:String) {
        try {
            val page=load(cursor.ifEmpty{null})
            decks.addAll(page.decks.filter{seen.add(it.id)})
            next=page.next?.takeUnless{it==cursor}
        } catch(e:CancellationException) {
            throw e
        } catch(_:Exception) {
            failed=true
        }
    }

    fun retry(){failed=false}
}

@Composable
internal fun DeckFeedSort(mostLiked:Boolean,sort:(Boolean)->Unit){
    var expanded by remember{mutableStateOf(false)}
    Box{
        IconButton(onClick={expanded=true}){SortGlyph()}
        AnchoredMenu(expanded,{expanded=false}){
            for(liked in listOf(false,true)){
                DropdownMenuItem(text={Text(if(liked)"Most liked" else "Newest first")},
                    trailingIcon={RadioButton(selected=liked==mostLiked,onClick=null)},
                    onClick={expanded=false;sort(liked)})
            }
        }
    }
}

@Composable
internal fun PublicDeckGrid(feed:PublicDeckFeed, scroll:LazyGridState, inset:Dp,
    searching:Boolean=false,top:(@Composable ()->Unit)?=null,open:(String)->Unit) {
    val next=feed.next
    Box(Modifier.fillMaxSize()){
        LazyVerticalGrid(GridCells.Adaptive(144.dp),state=scroll,
            contentPadding=PaddingValues(top=inset,bottom=82.dp),
            horizontalArrangement=Arrangement.spacedBy(10.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            if(top!=null)item(key="search",span={GridItemSpan(maxLineSpan)}){top()}
            items(feed.decks,key={it.id}){deck->
                val external=deck.id.startsWith("mx-")
                val shelf=Shelf(deck.id,deck.name,deck.format,coverId=deck.coverId,bracket=deck.bracket,shareType="public")
                val source=if(external) "Moxfield · " else ""
                val caption=source+deck.author+" · "+(deckFormats[deck.format]?:deck.format)
                val metrics=ShelfMetrics(null,false,deck.colors?.ifBlank{"C"}.orEmpty(),deck.bracket)
                Artwork(0,shelf,null,true,metrics,false,caption,{open(deck.id)},{},likes=deck.likes)
            }
            if(next!=null)item(key="load:$next",span={GridItemSpan(maxLineSpan)}){
                if(feed.failed)TextButton(onClick=feed::retry){
                    Text(if(next.startsWith("m")) "Couldn’t load Moxfield decks · Retry" else "Couldn’t load public decks · Retry")
                }else{
                    LaunchedEffect(feed,next){feed.more(next)}
                    Loading(compact=feed.decks.isNotEmpty())
                }
            }else if(feed.decks.isEmpty())item(span={GridItemSpan(maxLineSpan)}){
                Text(if(searching)"No matching public decks." else "No public decks yet.",color=Muted,modifier=Modifier.padding(vertical=16.dp))
            }
        }
        BackToTop(scroll)
    }
}
