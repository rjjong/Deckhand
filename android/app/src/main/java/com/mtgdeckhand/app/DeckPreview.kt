package com.mtgdeckhand.app

// Keep the server revision and inventory untouched until each edit is acknowledged.
data class DeckPreview(val target:String,val favorite:Boolean?=null,val card:Copy?=null,val delta:Int=0,val replacement:Copy?=null)

internal fun Copy.sameSlot(other:Copy)=shelf==other.shelf && printing==other.printing &&
    section==other.section && foil==other.foil && proxy==other.proxy && name==other.name

// A gallery keeps its original order, including a zero-count position after the last
// copy is removed. Resolve quantities against the live stack, never another finish.
internal fun detailSlides(gallery:List<Copy>,rows:List<Copy>):List<Copy>{
    val slots=rows.associateBy{it.copy(qty=0)}
    return gallery.map{card->
        slots[card.copy(qty=0)] ?: card.copy(qty=0).also{
            it.edition=card.edition
            it.location=card.location
            it.eur=card.eur
        }
    }
}

internal fun Workspace.preview():Snapshot {
    if(conflict.isNotEmpty() || changes.isEmpty() || changes.first().reviewAfter!=null)return snapshot
    val favorites=mutableMapOf<String,Boolean>()
    val quantities=mutableMapOf<Copy,Int>()
    val replacements=mutableMapOf<Copy,Copy>()
    for(edit in changes){
        val change=edit.preview ?: continue
        change.favorite?.let{favorites[change.target]=it}
        change.card?.let{
            val key=it.copy(qty=0)
            val replacement=change.replacement
            val changeBy=if(replacement==null)change.delta else -1
            quantities[key]=quantities.getOrDefault(key,0)+changeBy
            if(replacement!=null){
                val next=replacement.copy(qty=0)
                quantities[next]=quantities.getOrDefault(next,0)+1
                replacements[next]=replacement
            }
        }
    }
    val shelves=if(favorites.isEmpty())snapshot.shelves else snapshot.shelves?.map { shelf ->
        val fav=favorites[shelf.id] ?: return@map shelf
        shelf.copy(fav=fav).also{it.journal=shelf.journal;it.bracket=shelf.bracket;it.companion=shelf.companion}
    }
    val cards=if(quantities.isEmpty())snapshot.cards else snapshot.cards?.mapNotNull { card ->
        if(!card.shelf.startsWith("deck:"))return@mapNotNull card
        val key=card.copy(qty=0)
        val delta=quantities.remove(key) ?: return@mapNotNull card
        if(card.qty+delta<=0)return@mapNotNull null
        card.copy(qty=card.qty+delta).also{
            it.edition=card.edition;it.eur=replacements[key]?.eur ?: card.eur;it.addedAt=card.addedAt
        }
    }
    val added=quantities.mapNotNull{(key,qty)->
        val replacement=replacements[key] ?: return@mapNotNull null
        if(qty<=0)null else replacement.copy(qty=qty).also{it.eur=replacement.eur}
    }
    return snapshot.copy(shelves=shelves,cards=if(added.isEmpty())cards else cards.orEmpty()+added)
}
