package com.mtgdeckhand.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

@Composable
internal fun DeckCreatorPage(account:AccountModel,cache:OfflineCards,source:String?,handle:String?,
    open:(Copy)->Unit,loadProfile:suspend (String)->GroupMember={requireNotNull(DiscoveryData.api.deckCreator(it).profile)},
    back:()->Unit){
    key(source,handle,account.accountId){
        var group by remember{mutableStateOf<GroupReply?>(null)}
        var published by remember{mutableStateOf<GroupMember?>(null)}
        var selected by remember{mutableStateOf<ThreadKey?>(null)}
        var login by remember{mutableStateOf(false)}
        var retry by remember{mutableIntStateOf(0)}
        var loading by remember{mutableStateOf(true)}
        LaunchedEffect(retry){
            loading=true
            try{
                if(source!=null)published=loadProfile(source)
                if(account.active)group=account.group("list")
            }catch(e:CancellationException){throw e}
            catch(_:Exception){ /* Keep a public profile accessible if Playgroup is offline. */ }
            finally{loading=false}
        }
        val id=published?.handle?.takeIf{it.isNotBlank()} ?: handle
        val player=group?.me?.takeIf{it.handle==id} ?: group?.friends?.find{it.handle==id} ?: published
        val now=remember{System.currentTimeMillis()}
        val target=selected
        BackHandler{if(target!=null)selected=null else back()}
        if(target!=null && player!=null){
            val close={selected=null}
            if(player.publicOnly){
                val deck=player.decks.orEmpty().first{it.id==target.deck}
                SharedPreview(cache,{DiscoveryData.api.publicDeck(deck.id).payload},close,open,
                    publication=PublicDeck(deck.id,deck.name,player.name,deck.format),returnToCreator=close)
            }else SharedPreview(cache,{account.friendDeck(target)},close,open,thread=target,returnToCreator=close)
        }else GlassPage(modifier=Modifier.deckBleed(),header={MobileBar("Profile",back)}){inset->
            Box(Modifier.fillMaxSize().padding(horizontal=8.dp),contentAlignment=Alignment.Center){
                if(loading)Loading()
                else if(player==null)TextButton(onClick={retry++}){Text("Couldn’t load the profile · Retry")}
                else SharedDeckGrid(account,listOf(player),inset=inset,banner={p->
                    Column{
                        FriendBanner(inset,p,now)
                        if(p.publicOnly)when{
                            !account.active->Button(colors=goldButtonColors(),onClick={login=true}){Text("Sign in to add a friend")}
                            group==null->TextButton(onClick={retry++}){Text("Couldn’t load Playgroup · Retry")}
                            else->CreatorActions(account,p,requireNotNull(group),{group=it},{published=it})
                        }
                    }
                },open={selected=it})
            }
        }
        if(login)AccountSheet(account,{},close={login=false})
    }
}

@Composable
private fun CreatorActions(account:AccountModel,player:GroupMember,group:GroupReply,
    updated:(GroupReply)->Unit,viewFriend:(GroupMember)->Unit){
    val scope=rememberCoroutineScope()
    var entered by remember{mutableStateOf("")}
    var search by remember{mutableStateOf(false)}
    var match by remember{mutableStateOf<GroupMember?>(null)}
    var error by remember{mutableStateOf<String?>(null)}
    var busy by remember{mutableStateOf(false)}
    fun run(action:suspend ()->Unit){
        if(busy)return
        busy=true
        error=null
        scope.launch{
            try{action()}
            catch(e:CancellationException){throw e}
            catch(_:Exception){error="Couldn’t connect to Playgroup. Try again."}
            finally{busy=false}
        }
    }
    // A public byline alone cannot verify a Deckhand account. Only use an
    // explicit identifier, then let the player confirm the lookup before inviting.
    val person=match ?: player
    val id=person.handle
    val incoming=group.incoming?.find{it.handle==id}
    if(match!=null)Text(person.name+" · "+id)
    when{
        id.isEmpty() && !search->Button(colors=goldButtonColors(),onClick={search=true}){Text("Add friend by user ID")}
        id.isEmpty()->{
            OutlinedTextField(entered,{entered=it;error=null},singleLine=true,enabled=!busy,
                label={Text("Deckhand user ID")},modifier=Modifier.fillMaxWidth())
            Button(colors=goldButtonColors(),enabled=!busy,onClick={
                val query=entered.trim().lowercase().removeSuffix("@deckhand")
                if(!query.matches(Regex("[a-f0-9]{16}")))error="Enter the 16-character Deckhand user ID."
                else run{
                    val address=query+"@deckhand"
                    match=account.group("search","query" to address).matches?.find{it.handle==address}
                    if(match==null)error="Player not found."
                }
            }){Text("Find player")}
        }
        group.me?.handle==id->Text("Your profile")
        group.friends.orEmpty().any{it.handle==id}->Button(colors=goldButtonColors(),onClick={viewFriend(person)}){Text("View friend profile")}
        group.outgoing.orEmpty().any{it.handle==id}->Text("Friend request sent")
        else->Button(colors=goldButtonColors(),enabled=!busy,onClick={run{
            val details=mutableListOf("handle" to id)
            incoming?.requestId?.let{details.add("requestId" to it)}
            val result=account.group(if(incoming==null)"request" else "accept",*details.toTypedArray())
            updated(result)
            if(match!=null && result.friends.orEmpty().any{it.handle==id})viewFriend(person)
        }}){Text(if(incoming==null)"Add friend" else "Accept friend request")}
    }
    error?.let{Text(it,color=MaterialTheme.colorScheme.error)}
}
