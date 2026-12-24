package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.layout.ContentScale
import coil.compose.AsyncImage
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.*
import androidx.compose.ui.window.*

@Composable
internal fun LibraryPopup(at:IntOffset,close:()->Unit,content:@Composable ColumnScope.()->Unit) {
    Popup(popupPositionProvider=remember(at){object:PopupPositionProvider{
        override fun calculatePosition(anchorBounds:IntRect,windowSize:IntSize,layoutDirection:LayoutDirection,popupContentSize:IntSize):IntOffset {
            val x=if(at.x+popupContentSize.width<=windowSize.width)at.x else at.x-popupContentSize.width
            return IntOffset(x.coerceIn(0,(windowSize.width-popupContentSize.width).coerceAtLeast(0)),
                at.y.coerceIn(0,(windowSize.height-popupContentSize.height).coerceAtLeast(0)))
        }
    }},onDismissRequest=close,properties=PopupProperties(focusable=true)){
        Surface(shape=androidx.compose.foundation.shape.RoundedCornerShape(14.dp),shadowElevation=10.dp,
            border=androidx.compose.foundation.BorderStroke(1.dp,Foreground.copy(.15f))){
            Column(Modifier.width(IntrinsicSize.Max).verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(vertical=4.dp)){
                content()
            }
        }
    }
}

@Composable
internal fun TileAction(label:String,icon:Int,click:()->Unit) {
    val tint=if(icon==R.drawable.web_trash)MaterialTheme.colorScheme.error else Accent
    DropdownMenuItem(text={Text(label,color=if(icon==R.drawable.web_trash)tint else Foreground)},
        leadingIcon={Icon(painterResource(icon),null,Modifier.size(22.dp),tint=tint)},onClick=click)
}

@Composable
internal fun DeckTileMenu(deck:Shelf, cards:List<Copy>, account:AccountModel, cache:OfflineCards,at:IntOffset,
    fallback:()->List<Copy>, binderEdit:()->Unit,cover:(Copy?)->Unit,
    close:()->Unit, rename:()->Unit, save:(Shelf)->Unit, duplicate:(String)->Unit, delete:()->Unit) {
    var page by remember(deck.id){mutableStateOf("Options")}
    when(page){
        "Cover art" -> CoverPicker(deck,cards,fallback,close){close();cover(it)}
        "Share" -> ExportDeck(deck,cards,account,cache,true,close)
        "Options" -> LibraryPopup(at,close){
            TileAction("Rename",R.drawable.web_edit){if(deck.deck){close();rename()}else page="Rename binder"}
            TileAction("Cover art",R.drawable.web_library){page="Cover art"}
            if(deck.deck){
                TileAction(if(deck.fav)"Remove from favorites" else "Favorite",R.drawable.web_heart){close();save(deck.copy(fav=!deck.fav))}
                TileAction("Duplicate",R.drawable.web_decks){page="Duplicate deck"}
                HorizontalDivider()
                TileAction("Share",R.drawable.web_share){page="Share"}
                if(account.active)TileAction("Share type",R.drawable.web_settings){page="Share type"}
                TileAction("Format",R.drawable.web_library){page="Format"}
            }else TileAction("Edit binder",R.drawable.web_settings){close();binderEdit()}
            HorizontalDivider()
            TileAction("Delete",R.drawable.web_trash){page=if(deck.deck)"Delete deck" else "Delete binder"}
        }
        else -> {
            var name by remember{mutableStateOf(if(deck.deck)deck.name.take(92)+" (copy)" else deck.name)}
            var format by remember{mutableStateOf(deck.format.lowercase())}
            val visibility=page=="Share type"
            var sharing by remember{mutableStateOf(deck.shareType?:"private")}
            val deleting=page.startsWith("Delete ")
            val copying=page=="Duplicate deck"
            val renaming=page=="Rename binder"
            AlertDialog(onDismissRequest=close,title={Text(page)},text={
                when {
                    visibility -> Column { ShareChoice(sharing){sharing=it} }
                    deleting -> Text("Delete “${deck.name}”? "+if(!deck.deck)"Its cards will move to Unsorted." else if(account.active)"Owned cards stay in your collection." else "This also deletes its deck list.")
                    renaming -> OutlinedTextField(name,{name=it.take(99)},label={Text("Binder name")},singleLine=true)
                    copying -> OutlinedTextField(name,{name=it.take(99)},label={Text("New deck name")},singleLine=true)
                    else -> Choice("Format",deckFormats.values.toList(),deckFormats[format] ?: format){label->
                        format=deckFormats.entries.first{it.value==label}.key
                    }
                }
            },confirmButton={
                TextButton(enabled=if(copying || renaming)name.isNotBlank() else deleting || visibility || format in deckFormats,onClick={
                    close()
                    when {
                        visibility -> save(deck.copy(shareType=sharing))
                        deleting -> delete()
                        renaming -> save(deck.copy(name=name.trim()))
                        copying -> duplicate(name.trim())
                        else -> save(deck.copy(format=format))
                    }
                }){
                    if(deleting)Text("Delete",color=MaterialTheme.colorScheme.error)
                    else Text(if(copying)"Duplicate" else "Save")
                }
            },dismissButton={TextButton(onClick=close){Text("Cancel")}})
        }
    }
}

@Composable
internal fun CoverPicker(shelf:Shelf,cards:List<Copy>,fallback:()->List<Copy>,close:()->Unit,avatar:Boolean=false,pick:(Copy?)->Unit){
    var query by remember{mutableStateOf("")}
    val pool=remember(cards){
        cards.filter{photo(it.printing)!=null}.ifEmpty{fallback().filter{photo(it.printing)!=null}}
            .distinctBy{it.printing}.sortedBy{it.name.lowercase()}
    }
    val choices=remember(query,pool){pool.filter{it.name.contains(query.trim(),true)}}
    Dialog(onDismissRequest=close){
        Surface(shape=androidx.compose.foundation.shape.RoundedCornerShape(20.dp)){
            Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                MobileBar(if(avatar)"Avatar" else "Cover art",close,shelf.name,linked=true)
                SearchPill(query,{query=it},"Search cards…"){}
                TextButton(onClick={pick(null)}){Text(if(avatar)"Use default avatar" else "Use automatic cover")}
                if(choices.isEmpty())Text(if(pool.isEmpty())"Add cards to choose a cover." else "No matching cards.")
                LazyVerticalGrid(GridCells.Fixed(2),Modifier.weight(1f,fill=false),
                    horizontalArrangement=Arrangement.spacedBy(8.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                    items(choices,key={it.printing}){card->
                        Surface(onClick={pick(card)},shape=androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
                            color=Glass,border=if(card.printing==shelf.coverId)BorderStroke(2.dp,Gold) else null){
                            Column{
                                AsyncImage(photo(card.printing,"art_crop"),card.name,
                                    Modifier.fillMaxWidth().aspectRatio(1.35f),contentScale=ContentScale.Crop)
                                Text(card.name,Modifier.padding(6.dp),maxLines=2,fontSize=13.sp,lineHeight=16.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}
