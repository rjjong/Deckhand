package com.mtgdeckhand.app

data class BinderView(val group:String="none",val sort:String="name",val sortDir:String="asc")
data class PriceBand(val min:Double=0.0,val max:Double?=null)
data class BinderRules(val rarity:List<String> = emptyList(),val color:List<String> = emptyList(),
    val type:List<String> = emptyList(),val finish:List<String> = emptyList(),val price:PriceBand?=null) {
    fun active()=rarity.isNotEmpty() || color.isNotEmpty() || type.isNotEmpty() || finish.isNotEmpty() || price!=null
    fun matches(card:Copy,row:OracleRow?):Boolean {
        if(!active())return false
        if(finish.isNotEmpty() && (if(card.foil)"foil" else "nonfoil") !in finish)return false
        if(rarity.isNotEmpty() && row?.rarity !in rarity)return false
        if(type.isNotEmpty() && type.none{it in row?.frontType().orEmpty().split(' ')})return false
        if(color.isNotEmpty()){
            val colors=row?.cardColors() ?: return false
            val atom=when(colors.length){0->"C";1->colors;else->"${colors.length}c"}
            if(atom !in color && !(colors.length>1 && "multi" in color))return false
        }
        if(price!=null){
            val eur=card.eur ?: (if(card.foil)row?.foilEur else row?.eur) ?: return false
            if(price.min>0 && eur<=price.min || price.max!=null && eur>price.max)return false
        }
        return true
    }
    fun clashes(other:BinderRules):Boolean {
        if(price==null || other.price==null)return false
        fun overlap(a:List<String>,b:List<String>)=a.isEmpty() || b.isEmpty() || a.any{it in b}
        return price.min<(other.price.max?:Double.MAX_VALUE) && other.price.min<(price.max?:Double.MAX_VALUE) &&
            overlap(rarity,other.rarity) && overlap(expand(color),expand(other.color)) && overlap(finish,other.finish)
    }
}
internal fun expand(colors:List<String>)=colors.flatMap{if(it=="multi")listOf("2c","3c","4c","5c") else listOf(it)}.distinct()
data class BinderSettings(val glyphs:List<String> = emptyList(),val view:BinderView=BinderView(),val rules:BinderRules=BinderRules(),val friendsVisible:Boolean=false)
internal val binderGroups=linkedMapOf("none" to "None","color" to "Colors","type" to "Type","rarity" to "Rarity","finish" to "Finish")
internal val binderSorts=linkedMapOf("name" to "Name","mv" to "Mana value","price" to "Lowest price")
internal fun BinderView.order()=if(sortDir=="desc")when(sort){
    "mv"->"Highest mana value";"price"->"Highest price";else->"Name Z–A"
}else binderSorts[sort]?:"Name"

internal fun OracleRow.cardColors():String {
    if(land() || rules.startsWith("Devoid"))return ""
    val cost=mana?.substringBefore(" // ")
    return if(cost.isNullOrEmpty())identity.orEmpty() else "WUBRG".filter{it in cost}
}

internal suspend fun OfflineCards.binderFacts(cards:List<Copy>)=
    cards.map{it.name.lowercase()}.distinct().chunked(500).flatMap{dao.facts(it)}.associateBy{it.normalized}

internal fun List<Shelf>.destination(card:Copy,row:OracleRow?)=
    firstOrNull{!it.deck && it.binderSettings?.rules?.matches(card,row)==true}?.id ?: unsorted.id
