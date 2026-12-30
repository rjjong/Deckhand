package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.round
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage

private val hairline @Composable get()=Foreground.copy(alpha=.13f)
private val navigation=listOf(
    Triple(0,"Decks",R.drawable.web_decks),Triple(1,"Collection",R.drawable.web_binder),
    Triple(3,"Search",R.drawable.web_search),Triple(5,"Inspiration",R.drawable.web_spark),
    Triple(4,"Life",R.drawable.web_heart)
)

@Composable
fun TabBar(tab:Int,go:(Int)->Unit){
    Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).navigationBarsPadding()
        .border(.5.dp,hairline).padding(4.dp)){
        navigation.forEach{(id,title,image)->
            val active=id==tab
            val shape=RoundedCornerShape(15.dp)
            Column(Modifier.weight(1f).clip(shape).then(if(active)Modifier.background(Accent.copy(.08f))
                .border(1.dp,Accent.copy(.23f),shape) else Modifier)
                .clickable(role=Role.Tab){go(id)}.semantics{selected=active}.heightIn(min=52.dp),
                horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){
                Box(Modifier.size(17.dp,3.dp).background(if(active)Accent else Color.Transparent,CircleShape))
                Icon(painterResource(image),null,Modifier.padding(vertical=2.dp).size(22.dp),
                    tint=if(active)Accent else Muted)
                Text(title,fontSize=10.sp,lineHeight=14.sp,maxLines=1,overflow=TextOverflow.Ellipsis,
                    fontWeight=if(active)FontWeight.Bold else FontWeight.Medium,
                    color=if(active)Foreground else Muted)
            }
        }
    }
}

@Composable
fun PageBar(title:String,menu:()->Unit,subtitle:String?=null,linked:Boolean=false,action:@Composable ()->Unit={}){
    Row(Modifier.fillMaxWidth().height(TitleBarHeight),verticalAlignment=Alignment.CenterVertically){
        Box(Modifier.size(48.dp).clip(RoundedCornerShape(12.dp)).clickable(
            role=androidx.compose.ui.semantics.Role.Button,onClick=menu),contentAlignment=Alignment.Center){
            Image(painterResource(R.drawable.deckhand),"Main menu",Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(Color.Black).graphicsLayer{scaleX=1.52f;scaleY=1.52f})
        }
        Column(Modifier.weight(1f),horizontalAlignment=Alignment.CenterHorizontally){
            Text(title,fontFamily=Cinzel,fontWeight=FontWeight.Bold,fontSize=18.sp,lineHeight=22.sp,
                letterSpacing=1.4.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
            if(!subtitle.isNullOrBlank())Text(subtitle,fontSize=12.sp,lineHeight=16.sp,
                maxLines=1,overflow=TextOverflow.Ellipsis,color=Muted)
        }
        Box(Modifier.size(48.dp),contentAlignment=Alignment.Center){action()}
    }
    if(linked)HorizontalDivider(color=hairline,thickness=.5.dp)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Artwork(now:Long,s:Shelf,total:Total?,folder:Boolean,metrics:ShelfMetrics?,showPrices:Boolean,caption:String?=null,open:()->Unit,edit:(IntOffset)->Unit,likes:Int?=null){
    var origin by remember{mutableStateOf(androidx.compose.ui.geometry.Offset.Zero)}
    var pressed by remember{mutableStateOf(IntOffset.Zero)}
    val frame=RoundedCornerShape(16.dp)
    val shade=tileTint()

    var footer by remember{mutableIntStateOf(0)}
    Box(Modifier.fillMaxWidth().aspectRatio(1.1f).clip(frame)
        .background(Brush.linearGradient(listOf(Glass,MaterialTheme.colorScheme.secondaryContainer)))
        .border(if(s.fav)2.dp else 1.dp,if(s.fav)Gold else hairline,frame)
        .onGloballyPositioned{origin=it.positionInWindow()}
        .pointerInput(Unit){awaitEachGesture{
            pressed=(origin+awaitFirstDown(false,PointerEventPass.Initial).position).round()
        }}
        .combinedClickable(onClick=open,onLongClick=if(folder && s.id.wantListId()==null)null else ({edit(pressed)}))){
        Box(Modifier.matchParentSize().frostFooter(footer)){
            Icon(painterResource(when{
                s.deck->R.drawable.web_decks
                s.id=="proxies"->R.drawable.web_proxy
                s.id.isWantFolder()->R.drawable.web_heart
                else->R.drawable.web_binder
            }),null,
                Modifier.align(Alignment.Center).size(38.dp),tint=Foreground.copy(.22f))
            val printing=s.coverId?:total?.art.orEmpty()
            photo(printing,"art_crop")?.let{url->
                var fallback by remember(printing){mutableIntStateOf(0)}
                if(fallback==0)AsyncImage(url,null,Modifier.matchParentSize(),contentScale=ContentScale.Crop,
                    onError={fallback=1})
                else AsyncImage(photo(printing,if(fallback==1)"normal" else "small"),null,Modifier.matchParentSize().graphicsLayer{
                    // Center the illustration without translating the top edge into the tile.
                    transformOrigin=TransformOrigin(.5f,0f)
                    scaleX=1.24f;scaleY=1.24f
                },alignment=Alignment.TopCenter,contentScale=ContentScale.Crop,onError={fallback=2})
            }
        }
        val binder=!s.deck && !folder
        if(s.deck || binder || s.id.wantListId()!=null){
            val visibility=if(binder){
                if(s.binderSettings?.friendsVisible==true)"friends" else "private"
            }else s.shareType?:"private"
            val icon=when(visibility){"public"->R.drawable.deck_public;"friends"->R.drawable.deck_friends;else->R.drawable.deck_private}
            Row(Modifier.align(Alignment.TopStart).padding(6.dp).background(Color.Black.copy(.7f),CircleShape)
                .padding(horizontal=6.dp,vertical=3.dp),verticalAlignment=Alignment.CenterVertically){
                Icon(painterResource(icon),visibility,Modifier.size(15.dp),tint=Color.White)
                if(s.format.equals("commander",true))(s.bracket?:metrics?.bracket)?.let{
                    Text("  B$it",fontSize=12.sp,lineHeight=14.sp,color=bracketInk(it,false))
                }
            }
        }
        Row(Modifier.align(Alignment.TopEnd).padding(7.dp).horizontalScroll(rememberScrollState()),
            horizontalArrangement=Arrangement.spacedBy(3.dp),verticalAlignment=Alignment.CenterVertically){
            val icons=if(s.deck)metrics?.colors.orEmpty().map{it.toString()} else s.binderSettings?.glyphs.orEmpty()
            DeckGlyphs(icons)
        }
        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().onSizeChanged{footer=it.height}
            .background(shade).padding(horizontal=9.dp,vertical=6.dp)){
            Row(verticalAlignment=Alignment.CenterVertically){
                Text(s.name,Modifier.weight(1f,fill=likes!=null),fontSize=14.sp,lineHeight=18.sp,fontWeight=FontWeight.Bold,maxLines=2,overflow=TextOverflow.Ellipsis,color=Foreground)
                if(metrics?.warning==true || metrics?.landAdvice!=null)
                    Icon(Icons.Default.Warning,if(metrics?.warning==true)"Deck issues" else metrics?.landAdvice,
                        Modifier.padding(start=5.dp).size(17.dp),tint=if(metrics?.warning==true)IssueRed else WarningYellow)
                if(likes!=null)Row(Modifier.padding(start=5.dp),verticalAlignment=Alignment.CenterVertically){
                    Icon(Icons.Default.FavoriteBorder,"Likes",Modifier.size(15.dp),tint=Foreground)
                    Text(likes.toString(),Modifier.padding(start=3.dp),fontSize=12.sp,lineHeight=16.sp,
                        fontWeight=FontWeight.SemiBold,maxLines=1,color=Foreground)
                }
            }
            val n=total?.total?:0
            val count="$n "+if(n==1)"card" else "cards"
            val price=if(n==0)"€0.00" else metrics?.label()?:"…"
            val bar=Modifier.fillMaxWidth().padding(top=3.dp)
            if(caption!=null)Text(caption,bar,fontSize=11.sp,lineHeight=15.sp,color=Muted,maxLines=1,overflow=TextOverflow.Ellipsis)
            else if(s.deck)FlowRow(bar,horizontalArrangement=Arrangement.SpaceBetween){
                Text(price,Modifier.padding(end=4.dp),fontSize=11.sp,lineHeight=15.sp,color=Muted)
                if(s.updatedAt>0)Text(editedAgo(s.updatedAt,now),fontSize=10.sp,lineHeight=15.sp,color=Muted,maxLines=1)
            }else Row(bar,
                horizontalArrangement=Arrangement.SpaceBetween,verticalAlignment=Alignment.CenterVertically){
                if(showPrices)Text(price,fontSize=11.sp,lineHeight=14.sp,maxLines=1,color=Muted)
                Text(count,fontSize=11.sp,lineHeight=14.sp,maxLines=1,color=if(showPrices)Muted else Foreground)
            }
        }
    }
}

@Composable
fun LibraryHome(decks:Boolean,shelves:List<Shelf>,folders:List<Shelf>,totals:List<Total>,account:AccountModel,
    metrics:Map<String,ShelfMetrics>,loose:List<Copy>,remove:(List<Copy>)->Unit,transfer:(List<Copy>,Boolean)->Unit,inspect:(Copy)->Unit,
    busy:Boolean,menu:()->Unit,backup:()->Unit,trade:()->Unit,addToTrade:((List<Copy>)->Unit)?=null,open:(String)->Unit,edit:(Shelf,IntOffset)->Unit,
    create:()->Unit,scan:()->Unit,other:()->Unit,newList:()->Unit){
    var query by rememberSaveable{mutableStateOf("")}
    val sortPrefs=androidx.compose.ui.platform.LocalContext.current.getSharedPreferences("navigation",0)
    var sort by rememberSaveable(decks){mutableStateOf(if(decks)when(val saved=sortPrefs.getString("deckSort",null).orEmpty()){
        in librarySortLabels->saved
        "Modified · oldest first"->"Modified ↓"
        else->"Modified ↑"
    } else sortPrefs.getString("collectionSort","Creation date ↑")!!)}
    var sorting by remember{mutableStateOf(false)}
    var grouping by remember{mutableStateOf(sortPrefs.getString("deckLibraryGroup",null)?.takeIf{it in libraryGrouping}?:"Format")}
    var collapsed by remember{mutableStateOf(setOf<String>())}

    val gallery=LocalGallery.current
    val now by produceState(System.currentTimeMillis(),decks){
        while(decks){kotlinx.coroutines.delay(60000);value=System.currentTimeMillis()}
    }
    val prices=decks || androidx.compose.ui.platform.LocalContext.current.getSharedPreferences("navigation",0).getBoolean("showPrices",true)
    val unfiled=remember(loose,query){if(query.isBlank())loose else loose.filter{it.name.contains(query.trim(),true)}}
    var selected by remember(unfiled,decks){mutableStateOf(emptySet<Copy>())}
    androidx.activity.compose.BackHandler(selected.isNotEmpty()){selected=emptySet()}
    val counts=remember(totals){totals.associateBy{it.shelf}}
    val groups=remember(shelves,folders,decks,query,sort,counts,grouping,metrics){
        val entries=shelves.filter{it.deck==decks}
        if(decks)return@remember deckLibrarySections(entries.filter{it.name.contains(query.trim(),true)},metrics,grouping,sort)
        val sections=linkedMapOf("Binders" to entries,
                "Wants" to folders.filter{it.id.isWantFolder()},
                "Folders" to folders.filterNot{it.id==unsorted.id || it.id.isWantFolder()})
        sections.mapValues{(_,list)->
            val result=list.filter{it.name.contains(query.trim(),true)}
            when(sort){
                "Creation date","Creation date ↑"->result.sortedByDescending{it.createdAt}
                "Creation date ↓"->result.sortedBy{it.createdAt.takeIf{date->date>0}?:Long.MAX_VALUE}
                "Name ↑"->result.sortedBy{it.name.lowercase()}
                "Name ↓"->result.sortedByDescending{it.name.lowercase()}
                "Most cards"->result.sortedByDescending{counts[it.id]?.total?:0}
                else->result.sortedByDescending{it.fav}
            }
        }.filterValues{it.isNotEmpty()}.map{(label,items)->LibrarySection(label,items)}
    }
    GlassPage(header={
        PageBar(if(decks)"My decks" else "Collection",menu){
            val trading=!decks && account.active
            HeaderIconButton(onClick=if(trading)trade else scan){
                Icon(painterResource(if(trading)R.drawable.web_trade else R.drawable.web_camera),
                    if(trading)"Trade" else "Scan cards")
            }
        }
    }){inset->
        Box(Modifier.fillMaxSize()){
            val scroll=rememberLazyGridState()
            val headers=rememberCategoryHeaders(scroll,inset)
            LazyVerticalGrid(GridCells.Adaptive(144.dp),state=scroll,modifier=Modifier.frostCategories(headers),contentPadding=PaddingValues(top=inset+SearchGap,bottom=88.dp),
                horizontalArrangement=Arrangement.spacedBy(10.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                item(span={GridItemSpan(maxLineSpan)}){
                    SearchPill(query,{query=it},if(decks)"Search decks..." else "Search folders..."){
                        Box{
                            IconButton(onClick={sorting=true}){SortGlyph()}
                            AnchoredMenu(sorting,{sorting=false}){
                                (if(decks)librarySortLabels.keys else listOf("Creation date ↑","Creation date ↓","Name ↑","Name ↓","Most cards")).forEach{option->
                                    DropdownMenuItem(text={Text(if(decks)librarySortLabels.getValue(option) else option,color=if(sort==option)AccentText else Foreground)},onClick={sort=option;sorting=false;sortPrefs.edit().putString(if(decks)"deckSort" else "collectionSort",option).apply()})
                                }
                            }
                        }
                        if(decks)GroupButton(libraryGrouping,grouping){
                            grouping=it
                            sortPrefs.edit().putString("deckLibraryGroup",it).apply()
                        }
                    }
                }
                if(decks && account.active)item(span={GridItemSpan(maxLineSpan)}){
                    val nav=LocalGroup.current
                    HubRow(R.drawable.web_library,"Shared With Me","Decks from your playgroup"){nav?.go("folder")}
                }
                if(!account.active)item(span={GridItemSpan(maxLineSpan)}){LocalReminder(account,backup)}
                if(busy || (account.busy && account.snapshot.rev<0))item(span={GridItemSpan(maxLineSpan)}){
                    Loading()
                }
                if(account.conflict.isNotEmpty() || account.offline)item(span={GridItemSpan(maxLineSpan)}){
                    if(account.conflict.isNotEmpty())TextButton(onClick={account.reviewRequested=true}){Text("Review sync conflict")}
                    else TextButton(onClick=menu){Text("Offline")}
                }
                if(groups.isEmpty() && (decks || unfiled.isEmpty()))item(span={GridItemSpan(maxLineSpan)}){
                    Column(Modifier.fillMaxWidth().padding(vertical=40.dp),horizontalAlignment=Alignment.CenterHorizontally){
                        Icon(painterResource(R.drawable.web_decks),null,Modifier.size(42.dp),tint=Accent)
                        Text(if(query.isBlank())"Create or import your first deck" else "No matches",Modifier.padding(12.dp))
                        if(query.isBlank())Button(colors=goldButtonColors(),onClick=create){Text("New deck")}
                    }
                }
                groups.forEach{(label,items,colors,estimated)->
                    if(label.isNotEmpty())categoryHeader(headers,label){
                        CategoryTitle(label,items.size,label in collapsed,colors=colors,estimated=estimated){
                            collapsed=headers.toggle(label,collapsed,hasNext=label!=groups.last().label || (!decks && unfiled.isNotEmpty()))
                        }
                    }
                    if(label !in collapsed)items(items,key={label+"/"+it.id}){s->
                        Artwork(now,s,counts[s.id],s in folders,metrics[s.id],prices,null,{open(s.id)},{edit(s,it)})
                    }
                }
                if(!decks && unfiled.isNotEmpty()){
                    categoryHeader(headers,"Unsorted"){
                        Box(Modifier.padding(vertical=10.dp)){CategoryLabel("Unsorted · ${unfiled.sumOf{it.qty}}")}
                    }
                    items(unfiled){card->
                        val picked=card in selected
                        fun toggle(){selected=if(picked)selected-card else selected+card}
                        Surface(modifier=Modifier.selectionShade(picked).combinedClickable(
                            onClick={if(selected.isEmpty()){gallery(unfiled);inspect(card)}else toggle()},onLongClick=::toggle),
                            shape=RoundedCornerShape(12.dp),color=Glass,
                            border=if(picked)BorderStroke(2.dp,Gold) else BorderStroke(.7.dp,Accent.copy(.34f))){
                            Column{
                                CardArt(card,false,false)
                                CardCaption(card,prices)
                            }
                        }
                    }
                }
            }
            if(selected.isNotEmpty())CollectionSelection(selected,transfer,emptyList(),remove,
                selectAll={selected=unfiled.toSet()},trade=addToTrade){selected=emptySet()}
            else AddMenu(listOfNotNull(
                Triple(if(decks)"Import deck" else "Add card",if(decks)R.drawable.web_imp else R.drawable.web_search,other),
                Triple("Scan cards",R.drawable.web_camera,scan),
                Triple(if(decks)"New deck" else "New binder",R.drawable.web_plus,create),
                if(!decks)Triple("New want list",R.drawable.web_heart,newList) else null),header=inset)
        }

    }
}

@Composable
fun SearchPill(query:String,change:(String)->Unit,hint:String,submit:(()->Unit)?=null,clearFilters:(()->Unit)?=null,actions:@Composable RowScope.()->Unit){
    Row(Modifier.fillMaxWidth().heightIn(min=48.dp).background(Foreground.copy(.055f),CircleShape)
        .border(1.dp,hairline,CircleShape).padding(start=14.dp),verticalAlignment=Alignment.CenterVertically){
        Icon(painterResource(R.drawable.web_search),null,Modifier.size(25.dp),tint=Muted)
        BasicTextField(query,change,Modifier.weight(1f).padding(horizontal=9.dp,vertical=12.dp),
            singleLine=true,cursorBrush=SolidColor(Accent),textStyle=MaterialTheme.typography.bodyMedium.copy(color=Foreground),
            keyboardOptions=KeyboardOptions(imeAction=if(submit==null)ImeAction.Done else ImeAction.Search),
            keyboardActions=KeyboardActions(onSearch={submit?.invoke()}),
            decorationBox={field->
                if(query.isEmpty())Text(hint,color=Muted,fontSize=14.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                field()
            })
        if(clearFilters!=null)IconButton(onClick=clearFilters){
            Icon(Icons.Default.Close,"Clear filters",Modifier.size(21.dp),tint=Foreground)
        }else if(query.isNotEmpty())IconButton(onClick={change("");submit?.invoke()}){Icon(Icons.Default.Close,"Clear",Modifier.size(17.dp))}
        actions()
    }
}

@Composable
fun MenuEntry(label:String,icon:androidx.compose.ui.graphics.vector.ImageVector,click:()->Unit){
    Surface(onClick=click,modifier=Modifier.padding(vertical=4.dp).fillMaxWidth(),
        shape=RoundedCornerShape(14.dp),border=BorderStroke(.7.dp,hairline),color=Glass){
        Row(Modifier.padding(14.dp),verticalAlignment=Alignment.CenterVertically){
            Icon(icon,null,Modifier.size(20.dp),tint=Accent)
            Text(label,Modifier.weight(1f).padding(horizontal=12.dp),fontSize=14.sp)
            Text("›",color=Muted)
        }
    }
}

@Composable
internal fun CategoryTitle(label:String,count:Int,collapsed:Boolean,hold:(()->Unit)?=null,
    colors:String="",estimated:Boolean=false,toggle:()->Unit){
    Row(Modifier.fillMaxWidth().combinedClickable(onClick=toggle,onLongClick=hold)
        .padding(vertical=10.dp),verticalAlignment=Alignment.CenterVertically){
        if(colors.isNotEmpty()){
            DeckGlyphs(colors.map{it.toString()})
            Spacer(Modifier.width(6.dp))
        }
        Box(Modifier.weight(1f,fill=false)){CategoryLabel("$label · $count")}
        Icon(Icons.Default.KeyboardArrowDown,null,Modifier.padding(start=5.dp).size(17.dp).rotate(if(collapsed)-90f else 0f))
        if(estimated)Text("Includes estimates",Modifier.padding(start=8.dp),color=Muted,fontSize=11.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
    }
}

@Composable
internal fun CategoryLabel(label:String){
    Text(label.uppercase(),color=Foreground,fontFamily=Cinzel,fontSize=13.sp,letterSpacing=1.sp,fontWeight=FontWeight.Bold)
}

@Composable
internal fun BoxScope.CollectionSelection(selected:Set<Copy>,transfer:(List<Copy>,Boolean)->Unit,
    playing:List<Copy>,remove:((List<Copy>)->Unit)?,selectAll:()->Unit,trade:((List<Copy>)->Unit)?,export:(()->Unit)?=null,clear:()->Unit){
    var confirm by remember(selected){mutableStateOf(false)}
    val available=remember(selected,playing){
        val used=playing.associate{it.record to it.qty}
        selected.mapNotNull{card->
            // Unsorted has already been reduced by the number in Playing.
            val reserved=if(card.shelf=="unsorted" || card.record==null)0 else used[card.record]?:0
            if(reserved==0)card else card.copy(qty=card.qty-reserved).apply{location=card.location}.takeIf{it.qty>0}
        }
    }
    if(confirm && remove!=null){
        val removable=available
        val count=removable.sumOf{it.qty}
        val kept=selected.sumOf{it.qty}-count
        SheetDialog(onDismissRequest={confirm=false},title={Text("Remove from collection?")},
            text={Text(buildString{
                if(count>0)append("Permanently remove $count ${if(count==1)"copy" else "copies"} from your collection? ")
                if(kept>0)append("$kept ${if(kept==1)"copy in Playing will stay" else "copies in Playing will stay"} in your collection.")
            })},
            confirmButton={if(count>0)TextButton(onClick={confirm=false;remove(removable);clear()}){Text("Remove",color=IssueRed)}})
    }
    fun choose(deck:Boolean){
        transfer(if(deck || remove==null)selected.map{it.copy(qty=1)} else available,deck)
        clear()
    }
    val want=addToWantsAction()
    AddMenu(buildList{
        add(Triple("Select all",R.drawable.web_select_all,selectAll))
        add(Triple("Deselect all",R.drawable.web_close,clear))
        add(Triple("Add to deck…",R.drawable.web_decks,{choose(true)}))
        if(available.isNotEmpty() && selected.none{it.shelf=="playing"})
            add(Triple("Add to binder…",R.drawable.web_binder,{choose(false)}))
        if(want!=null)add(Triple("Add to Wants…",R.drawable.web_heart,{want(selected.toList());clear()}))
        if(trade!=null && available.isNotEmpty())add(Triple("Add to trade",R.drawable.web_trade,{trade(available);clear()}))
        if(export!=null)add(Triple("Export to Cardmarket",R.drawable.web_export,export))
        if(remove!=null)add(Triple("Remove from collection",R.drawable.web_trash,{confirm=true}))
    },selected.size)
}

@Composable
internal fun DeckGlyphs(icons:List<String>){
    Row(horizontalArrangement=Arrangement.spacedBy(3.dp)){
            icons.forEach{glyph->
                Box(Modifier.size(if(glyph in raritySymbols.values)21.dp else 16.dp).graphicsLayer{shape=CircleShape;shadowElevation=5.dp.toPx()}
                    .background(Color.Black.copy(.76f),CircleShape),contentAlignment=Alignment.Center){
                    BinderIcon(glyph,14.dp)
                }
            }
    }
}
