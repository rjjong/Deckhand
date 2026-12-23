package com.mtgdeckhand.app

// Keep the server revision and inventory untouched until each edit is acknowledged.
data class DeckPreview(val target:String,val favorite:Boolean?=null,val card:Copy?=null,val delta:Int=0)

internal fun Copy.sameSlot(other:Copy)=shelf==other.shelf && printing==other.printing &&
    section==other.section && foil==other.foil && proxy==other.proxy && name==other.name

internal fun Workspace.preview():Snapshot {
    if(conflict.isNotEmpty() || changes.isEmpty())return snapshot
    val favorites=mutableMapOf<String,Boolean>()
    val quantities=mutableMapOf<Copy,Int>()
    for(edit in changes){
        val change=edit.preview ?: continue
        change.favorite?.let{favorites[change.target]=it}
        change.card?.let{
            val key=it.copy(qty=0)
            quantities[key]=quantities.getOrDefault(key,0)+change.delta
        }
    }
    val shelves=if(favorites.isEmpty())snapshot.shelves else snapshot.shelves?.map { shelf ->
        val fav=favorites[shelf.id] ?: return@map shelf
        shelf.copy(fav=fav).also{it.journal=shelf.journal;it.bracket=shelf.bracket;it.companion=shelf.companion}
    }
    val cards=if(quantities.isEmpty())snapshot.cards else snapshot.cards?.mapNotNull { card ->
        if(!card.shelf.startsWith("deck:"))return@mapNotNull card
        val delta=quantities[card.copy(qty=0)] ?: return@mapNotNull card
        if(card.qty+delta<=0)return@mapNotNull null
        card.copy(qty=card.qty+delta).also{
            it.edition=card.edition;it.eur=card.eur;it.addedAt=card.addedAt
        }
    }
    return snapshot.copy(shelves=shelves,cards=cards)
}
