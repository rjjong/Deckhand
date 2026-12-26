package com.mtgdeckhand.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.Normalizer

internal fun inventoryName(name:String)=Normalizer.normalize(name.trim(),Normalizer.Form.NFKC).lowercase()

enum class CollectionHighlight(val label:String) {
    Spare("Spare cards"), Owned("Owned cards"),
    Missing("Missing cards"), Disabled("Disable")
}

// A missing card gets a border with no location label. Absent keys are unmarked.
internal fun highlightLocations(mode:CollectionHighlight,deck:String,shelves:List<Shelf>,groups:Map<String,List<Copy>>,cloud:Boolean):Map<String,String>{
    if(mode==CollectionHighlight.Disabled)return emptyMap()
    val owned=groups["all"].orEmpty().filter{it.qty>0}.mapTo(mutableSetOf()){inventoryName(it.name)}
    val names=groups[deck].orEmpty().mapTo(mutableSetOf()){inventoryName(it.name)}
    if(mode==CollectionHighlight.Missing)return (names-owned).associateWith{""}
    val labels=mutableMapOf<String,MutableSet<String>>()
    val binders=shelves.filterNot{it.deck}.associateBy{it.id}
    for((copy) in conversionChoices(deck,shelves,groups,cloud)){
        val id=copy.location?:copy.shelf
        val binder=binders[id]?.takeUnless{it.id==unsorted.id}
        labels.getOrPut(inventoryName(copy.name)){linkedSetOf()}.add(binder?.let{"Binder: ${it.name}"}?:"Unsorted")
    }
    if(mode==CollectionHighlight.Owned){
        for(shelf in shelves.filter{it.deck && !it.virtual && it.id!=deck}){
            for(card in groups[shelf.id].orEmpty()){
                val name=inventoryName(card.name)
                if(!card.proxy && card.qty>0 && name in names && name in owned)
                    labels.getOrPut(name){linkedSetOf()}.add("Deck: ${shelf.name}")
            }
        }
        for(name in names.intersect(owned))if(name !in labels)labels[name]=mutableSetOf("Playing")
    }
    return labels.mapValues{it.value.joinToString(" · ")}
}

internal data class AvailableCopy(val copy:Copy,val spare:Int,val needed:Int)

// Synced Playing rows identify the exact inventory stack, even for partially
// used stacks. Local decks have no Playing projection, so reserve exact copies
// first and only then allow other printings of the same card to cover demand.
internal fun conversionChoices(deck:String,shelves:List<Shelf>,groups:Map<String,List<Copy>>,cloud:Boolean):List<AvailableCopy>{
    val need=groups[deck].orEmpty().filterNot{basicLandName.matches(it.name)}
        .groupBy{inventoryName(it.name)}.mapValues{(_,cards)->cards.sumOf{it.qty}}
    val used=groups["playing"].orEmpty().associate{it.record to it.qty}
    val stock=groups["all"].orEmpty().filter{inventoryName(it.name) in need && (!cloud || it.record!=null)}
    val left=stock.associateWith{it.qty-if(cloud)used[it.record]?:0 else 0}.toMutableMap()
    if(!cloud){
        val byName=stock.sortedBy{it.shelf!=unsorted.id}.groupBy{inventoryName(it.name)}
        val fallback=mutableMapOf<String,Int>()
        fun reserve(name:String,count:Int,match:(Copy)->Boolean):Int{
            var rest=count
            for(item in byName[name].orEmpty()){
                if(!match(item))continue
                val n=minOf(rest,left.getValue(item))
                left[item]=left.getValue(item)-n
                rest-=n
                if(rest==0)break
            }
            return rest
        }
        for(shelf in shelves.filter{it.deck && !it.virtual && it.id!=deck}){
            for(card in groups[shelf.id].orEmpty()){
                if(card.proxy)continue
                val name=inventoryName(card.name)
                if(name !in need)continue
                val remaining=reserve(name,card.qty){it.printing==card.printing && it.foil==card.foil}
                fallback[name]=(fallback[name]?:0)+remaining
            }
        }
        fallback.forEach{(name,n)->if(n>0)reserve(name,n){true}}
    }
    return stock.mapNotNull{item->
        left.getValue(item).takeIf{it>0}?.let{AvailableCopy(item,it,need.getValue(inventoryName(item.name)))}
    }.sortedBy{inventoryName(it.copy.name)}
}

@Composable
internal fun ConvertDeckDialog(deck:Shelf,shelves:List<Shelf>,groups:Map<String,List<Copy>>,cloud:Boolean,
                               cancel:()->Unit,convert:(Map<Copy,Int>)->Unit){
    val choices=remember(deck,shelves,groups,cloud){conversionChoices(deck.id,shelves,groups,cloud)}
    val amounts=remember(choices){mutableStateMapOf<Copy,Int>()}
    val used=amounts.entries.groupBy{inventoryName(it.key.name)}.mapValues{(_,entries)->entries.sumOf{it.value}}
    AlertDialog(onDismissRequest=cancel,title={Text("Convert to normal deck?")},text={
        Column{
            Text(if(choices.isEmpty())"No spare copies found. Your cards will stay proxies."
                else "Choose spare copies to use in this deck. Other cards stay proxies.",color=Muted)
            if(choices.isNotEmpty())TextButton(onClick={
                val remaining=mutableMapOf<String,Int>()
                for((card,spare,needed) in choices){
                    val key=inventoryName(card.name)
                    val available=remaining[key]?:needed
                    val count=minOf(spare,available)
                    amounts[card]=count
                    remaining[key]=available-count
                }
            }){Text("Use available")}
            LazyColumn(Modifier.weight(1f,fill=false)){
                itemsIndexed(choices){_,(card,spare,needed)->
                    val n=amounts[card]?:0
                    val location=shelves.find{it.id==(card.location?:card.shelf)}?.name?:"Unsorted"
                    HorizontalDivider(color=Foreground.copy(.12f))
                    Row(Modifier.fillMaxWidth().padding(vertical=8.dp),verticalAlignment=Alignment.CenterVertically){
                        PrintingArt(card.printing,card.name,Modifier.padding(end=8.dp).width(38.dp))
                        Column(Modifier.weight(1f)){
                            Text(card.name)
                            Text(listOfNotNull(card.edition?.uppercase(),if(card.foil)"Foil" else "Regular",card.section.takeIf{it.isNotBlank()})
                                .joinToString(" · "),color=Muted,fontSize=12.sp)
                            Text("$location · $spare available",color=Muted,fontSize=12.sp)
                        }
                        IconButton(modifier=Modifier.size(38.dp),enabled=n>0,onClick={amounts[card]=n-1}){Text("−",fontSize=22.sp)}
                        Text(n.toString())
                        IconButton(modifier=Modifier.size(38.dp),enabled=n<spare && (used[inventoryName(card.name)]?:0)<needed,onClick={amounts[card]=n+1}){Text("+",fontSize=22.sp)}
                    }
                }
            }
        }
    },confirmButton={TextButton(onClick={convert(amounts.filterValues{it>0})}){
        val total=amounts.values.sum()
        Text(if(total>0)"Convert ($total)" else "Convert")
    }},dismissButton={TextButton(onClick=cancel){Text("Cancel")}})
}
