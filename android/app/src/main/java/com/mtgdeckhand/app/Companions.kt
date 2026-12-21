package com.mtgdeckhand.app

// Keep the requirements aligned with src/pages/decklist/companion.js.
// Only the starting deck and its commanders participate.
internal fun companionIssues(deck:Shelf,cards:List<Copy>,rows:Map<String,OracleRow>):List<String>{
    val companions=cards.filter{it.section=="Companion"}
    if(companions.isEmpty())return if(deck.companion.isNullOrBlank())emptyList() else listOf("Designated companion missing")
    if(companions.sumOf{it.qty}!=1)return listOf("Only one companion is allowed")
    val name=companions.first().name
    val info=rows[name.lowercase()]?:return emptyList()
    if(!Regex("(?im)^Companion\\s*[—-]").containsMatchIn(info.rules))return listOf("$name · no companion ability")
    val short=name.substringBefore(",")
    val main=cards.filter{it.inDeck()}
    if(short=="Yorion")return when{
        commanderFormat(deck.format)->listOf("Yorion · incompatible with a fixed deck size")
        main.sumOf{it.qty}<80->listOf("Yorion · requires at least 80 starting cards")
        else->emptyList()
    }
    val start=main.mapNotNull{rows[it.name.lowercase()]}
    if(short=="Umori"){
        val types=listOf("Artifact","Creature","Battle","Enchantment","Kindred","Instant","Planeswalker","Sorcery")
        val shared=types.any{t->start.all{it.land() || t in it.frontType().substringBefore("—").replace("Tribal","Kindred")}}
        return if(shared)emptyList() else listOf("Umori · nonlands must share a card type")
    }
    val duplicates=main.groupBy{it.name.lowercase()}.filterValues{group->group.sumOf{it.qty}>1}
    return start.distinctBy{it.name}.filter{r->
        val mv=r.mv?.toInt()
        val type=r.frontType()
        val permanent=Regex("\\b(Artifact|Creature|Battle|Enchantment|Land|Planeswalker)\\b").containsMatchIn(type)
        when(short){
            "Gyruda"->mv!=null && mv%2!=0
            "Obosh"->!r.land() && mv!=null && mv%2!=1
            "Keruga"->!r.land() && mv!=null && mv<3
            "Lurrus"->permanent && mv!=null && mv>2
            "Lutri"->!r.land() && r.name.lowercase() in duplicates
            "Jegantha"->{
                val symbols=Regex("\\{[^}]+}").findAll(r.mana.orEmpty()).map{it.value}.toList()
                symbols.size!=symbols.distinct().size
            }
            "Kaheera"->"Creature" in type && !Regex("\\b(Cat|Elemental|Nightmare|Dinosaur|Beast)\\b").containsMatchIn(type.substringAfter("—","")) &&
                !Regex("(?i)changeling|is every creature type").containsMatchIn(r.rules)
            "Zirda"->permanent && !activated(r)
            else->false
        }
    }.map{"$short · check ${it.name}"}
}

private fun activated(row:OracleRow):Boolean{
    if(row.land() && Regex("\\b(Plains|Island|Swamp|Mountain|Forest)\\b").containsMatchIn(row.frontType()))return true
    val text=row.rules.replace(Regex("""["“][^"”]*["”]|\([^)]*\)"""),"")
    return ':' in text || Regex("""(?im)(^|, )([a-z]*cycling|Equip|Fortify|Transmute|Transfigure|Unearth|Level up|Outlast|Crew|Embalm|Eternalize|(Commander )?Ninjutsu|Reinforce|Scavenge|Adapt|Reconfigure|Boast|Channel|Forecast|Craft|Encore|Saddle|Station)\b""").containsMatchIn(text)
}
