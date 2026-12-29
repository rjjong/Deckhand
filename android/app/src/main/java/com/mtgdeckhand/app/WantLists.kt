package com.mtgdeckhand.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import com.google.gson.Gson

data class WantList(val id:String,val name:String,val createdAt:Long=0,val shareType:String?=null) {
    val visibility get()=shareType?:"friends"
    fun folder()=Shelf("want-list:$id",name,createdAt=createdAt,shareType=visibility)
}
@Composable
internal fun addToWantsAction():((List<Copy>)->Unit)? = LocalCardTransfer.current?.let{submit->
    {items->submit(Transfer(picks=items,wantsOnly=true))}
}
internal fun String?.wantListId()=this?.takeIf{it.startsWith("want-list:")}?.removePrefix("want-list:")
internal fun String?.isWantFolder()=this=="wants" || this=="proxies" || wantListId()!=null

// Automatic views are projections only. They never add copies to the inventory.
internal fun wantGroups(all:List<Copy>,lists:List<WantList>):Map<String,List<Copy>> = buildMap {
    put("wants",all)
    put("proxies",all.filter{it.proxyQty>0}.map{original->
        original.copy(qty=original.proxyQty).apply {
            wantedBy=original.wantedBy
            expansion=original.expansion
            listIds=original.listIds
        }
    })
    for(list in lists)put(list.folder().id,all.filter{list.id in it.listIds.orEmpty()})
}

internal data class LocalWant(val name:String,val printing:String,val lists:Set<String>,val unlisted:Boolean,val qty:Int=1)
internal data class LocalWants(val lists:List<WantList> = emptyList(),val manual:List<LocalWant> = emptyList()){
    fun update(cards:List<Copy>,listId:String?,remove:Boolean=false,importQuantities:Boolean=false):LocalWants {
        val byName=manual.associateBy{it.name.lowercase()}.toMutableMap()
        for(card in cards){
            val key=card.name.lowercase()
            val old=byName[key]
            if(remove){
                if(old==null)continue
                val left=old.lists-listOfNotNull(listId).toSet()
                if(listId==null || left.isEmpty() && !old.unlisted)byName.remove(key)
                else byName[key]=old.copy(lists=left)
            }else{
                val count=maxOf(old?.qty?:1,if(importQuantities)card.qty else 1)
                byName[key]=LocalWant(card.name,if(importQuantities)old?.printing?:card.printing else card.printing,
                    old?.lists.orEmpty()+listOfNotNull(listId),old?.unlisted==true || listId==null,count)
            }
        }
        return copy(manual=byName.values.toList())
    }

    fun delete(id:String)=copy(lists=lists.filterNot{it.id==id},manual=manual.mapNotNull{want->
        if(id !in want.lists)want
        else (want.lists-id).takeIf{it.isNotEmpty()}?.let{want.copy(lists=it,unlisted=false)}
    })

    fun cards(shelves:List<Shelf>,groups:Map<String,List<Copy>>):List<Copy>{
        val byName=manual.associate{it.name.lowercase() to Copy("wants",it.printing,it.name,qty=it.qty.coerceAtLeast(1)).apply{listIds=it.lists.toList()}}.toMutableMap()
        val names=mutableMapOf<String,MutableSet<String>>()
        for(deck in shelves.filter{it.deck})for(card in groups[deck.id].orEmpty()){
            if(!(card.proxy || deck.virtual) || basicLandName.matches(card.name))continue
            val key=card.name.lowercase()
            val old=byName[key]
            val count=(old?.proxyQty?:0)+card.qty
            byName[key]=Copy("wants",card.printing,card.name,section=names.getOrPut(key){linkedSetOf()}.apply{add(deck.name)}.joinToString(", "),qty=maxOf(count,old?.qty?:0)).apply{
                proxyQty=count
                listIds=old?.listIds
            }
        }
        return byName.values.toList()
    }
}

@Composable
internal fun rememberLocalWants():MutableState<LocalWants>{
    val prefs=androidx.compose.ui.platform.LocalContext.current.getSharedPreferences("local-wants",0)
    val gson=remember{Gson()}
    val state=remember{mutableStateOf(gson.fromJson(prefs.getString("data",null),LocalWants::class.java)?:LocalWants())}
    LaunchedEffect(state.value){prefs.edit().putString("data",gson.toJson(state.value)).apply()}
    return state
}

@Composable
internal fun WantListName(existing:List<WantList>,close:()->Unit,list:WantList?=null,save:(String)->Unit){
    var name by remember(list?.id){mutableStateOf(list?.name.orEmpty())}
    val clean=name.trim()
    val taken=existing.any{it.id!=list?.id && it.name.equals(clean,true)} || clean.lowercase() in listOf("all wants","proxies")
    AlertDialog(onDismissRequest=close,title={Text(if(list==null)"New want list" else "Rename want list")},text={
        OutlinedTextField(name,{name=it.take(80)},Modifier.fillMaxWidth(),singleLine=true,
            label={Text("List name")},isError=taken,supportingText={if(taken)Text("Choose a different name")})
    },confirmButton={TextButton(enabled=clean.isNotEmpty() && !taken,onClick={save(clean);close()}){Text(if(list==null)"Create" else "Save")}},
        dismissButton={TextButton(onClick=close){Text("Cancel")}})
}

@Composable
internal fun WantListMenu(list:WantList,existing:List<WantList>,at:IntOffset,close:()->Unit,
                          save:(WantList)->Unit,delete:()->Unit){
    var page by remember(list.id){mutableStateOf("Options")}
    when(page){
        "Options"->LibraryPopup(at,close){
            TileAction("Rename",R.drawable.web_edit){page="Rename"}
            TileAction("Share type",R.drawable.web_share){page="Share type"}
            HorizontalDivider()
            TileAction("Delete want list",R.drawable.web_trash){page="Delete"}
        }
        "Rename"->WantListName(existing,close,list){save(list.copy(name=it))}
        "Share type"->{
            var value by remember{mutableStateOf(list.visibility)}
            AlertDialog(onDismissRequest=close,title={Text("Share type")},text={
                Column {
                    Text(list.name,color=Muted)
                    for(type in listOf("friends","private")){
                        Row(Modifier.fillMaxWidth().heightIn(min=48.dp)
                            .selectable(value==type,role=Role.RadioButton){value=type},
                            verticalAlignment=Alignment.CenterVertically){
                            RadioButton(selected=value==type,onClick=null)
                            Text(if(type=="friends")"Friends" else "Private",Modifier.padding(start=12.dp))
                        }
                    }
                }
            },confirmButton={TextButton(onClick={save(list.copy(shareType=value));close()}){Text("Save")}},
                dismissButton={TextButton(onClick=close){Text("Cancel")}})
        }
        "Delete"->AlertDialog(onDismissRequest=close,title={Text("Delete want list")},text={
            Text("Delete “${list.name}” and remove its cards from All wants? Cards still needed by another list or deck will remain.")
        },confirmButton={TextButton(onClick={delete();close()}){Text("Delete",color=MaterialTheme.colorScheme.error)}},
            dismissButton={TextButton(onClick=close){Text("Cancel")}})
    }
}
