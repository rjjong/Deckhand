package com.mtgdeckhand.app

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import com.google.gson.Gson

data class WantList(val id:String,val name:String,val createdAt:Long=0) {
    fun folder()=Shelf("want-list:$id",name,createdAt=createdAt)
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

internal data class LocalWant(val name:String,val printing:String,val lists:Set<String>,val unlisted:Boolean)
internal data class LocalWants(val lists:List<WantList> = emptyList(),val manual:List<LocalWant> = emptyList()){
    fun update(cards:List<Copy>,listId:String?,remove:Boolean=false):LocalWants {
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
                byName[key]=LocalWant(card.name,card.printing,old?.lists.orEmpty()+listOfNotNull(listId),old?.unlisted==true || listId==null)
            }
        }
        return copy(manual=byName.values.toList())
    }

    fun cards(shelves:List<Shelf>,groups:Map<String,List<Copy>>):List<Copy>{
        val byName=manual.associate{it.name.lowercase() to Copy("wants",it.printing,it.name).apply{listIds=it.lists.toList()}}.toMutableMap()
        for(deck in shelves.filter{it.deck})for(card in groups[deck.id].orEmpty()){
            if(!(card.proxy || deck.virtual) || basicLandName.matches(card.name))continue
            val key=card.name.lowercase()
            val old=byName[key]
            val count=(old?.proxyQty?:0)+card.qty
            byName[key]=Copy("wants",card.printing,card.name,qty=count).apply{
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
internal fun NewWantList(existing:List<WantList>,close:()->Unit,create:(String)->Unit){
    var name by remember{mutableStateOf("")}
    val clean=name.trim()
    val taken=existing.any{it.name.equals(clean,true)} || clean.lowercase() in listOf("all wants","proxies")
    AlertDialog(onDismissRequest=close,title={Text("Add want list")},text={
        OutlinedTextField(name,{name=it.take(80)},Modifier.fillMaxWidth(),singleLine=true,
            label={Text("List name")},isError=taken,supportingText={if(taken)Text("Choose a different name")})
    },confirmButton={TextButton(enabled=clean.isNotEmpty() && !taken,onClick={create(clean);close()}){Text("Add")}},
        dismissButton={TextButton(onClick=close){Text("Cancel")}})
}
