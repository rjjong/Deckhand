package com.mtgdeckhand.app

// Keep this order aligned with LX_FORMATS in scripts/build-bulk.mjs.
val legalityOrder=listOf("standard","pauper","modern","legacy","vintage","paupercommander","duel","predh","premodern")
val deckFormats=linkedMapOf("commander" to "Commander","duel" to "Duel Commander",
    "paupercommander" to "Pauper Commander","predh" to "PreDH","standard" to "Standard",
    "modern" to "Modern","legacy" to "Legacy","vintage" to "Vintage","pauper" to "Pauper")
fun commanderFormat(format:String)=format.lowercase() in setOf("commander","predh","duel","paupercommander")
fun Copy.inDeck()=section=="" || section=="Commander"
fun OracleRow.frontType()=type.substringBefore(" // ")
fun OracleRow.land()=frontType().contains("Land")
fun OracleRow.leader(format:String):Boolean {
    val type=frontType()
    return !land() && if(format.lowercase()=="paupercommander") "Creature" in type
    else ("Legendary" in type && "Creature" in type) || rules.contains("can be your commander",true)
}

private fun pair(a:OracleRow,b:OracleRow):Boolean {
    fun OracleRow.has(word:String)=rules.contains(word,true)
    fun OracleRow.partner()=Regex("(?im)^Partner(?:$| \\()").containsMatchIn(rules)
    fun specific(first:OracleRow,second:OracleRow)=
        first.has("Partner with "+second.name.substringBefore(" // ")) ||
        (first.has("Choose a Background") && "Background" in second.type) ||
        (first.has("Doctor's companion") && "Time Lord Doctor" in second.type)
    return (a.partner() && b.partner()) || (a.has("Friends forever") && b.has("Friends forever")) ||
        specific(a,b) || specific(b,a)
}

data class Analysis(val count:Int,val lands:Int,val spells:Int,val average:Double,val curve:List<Int>,
    val issues:List<String>,val unchecked:List<String>,val types:Map<String,Int>,val proxies:Int)

internal fun OracleRow.verdict(format:String)=if(format=="commander") commander?.firstOrNull()
    else legality?.getOrNull(legalityOrder.indexOf(format))

fun analyze(deck:Shelf,cards:List<Copy>,rows:Map<String,OracleRow>):Analysis {
    val format=deck.format.lowercase()
    val singleton=commanderFormat(format)
    val house=deck.houseRules.orEmpty()
    val issues=linkedSetOf<String>()
    val unchecked=linkedSetOf<String>()
    val main=cards.filter { it.inDeck() }
    val count=main.sumOf { it.qty }
    val leaders=main.filter { it.section=="Commander" }
    val leaderCount=leaders.sumOf { it.qty }
    val knownLeaders=leaders.mapNotNull { rows[it.name.lowercase()] }
    val colors=knownLeaders.flatMap { it.identity.orEmpty().toList() }.toSet()
    val side=cards.filter { it.section=="Sideboard" || (!singleton && it.section=="Companion") }.sumOf { it.qty }
    if(singleton) {
        if(count!=100) issues.add("$count of 100 cards including commanders")
        if(leaderCount !in 1..2) issues.add("Choose one commander or a compatible pair")
        if(knownLeaders.size==2 && !pair(knownLeaders[0],knownLeaders[1])) issues.add("Check commander pairing")
        if(side>0 && house["enableCommanderSideboards"]!=true) issues.add("Sideboard disabled for this deck")
    } else {
        if(count<60) issues.add("$count of at least 60 cards")
        if(leaderCount>0) issues.add("Move commanders to the main deck")
    }
    if(side>15) issues.add("Sideboard exceeds 15 cards")
    issues.addAll(companionIssues(deck,cards,rows))
    val active=cards.filter { it.inDeck() || it.section=="Sideboard" || it.section=="Companion" }
    for((key,group) in active.groupBy { it.name.lowercase() }) {
        val name=group.first().name
        val row=rows[key]
        if(row?.mv==null) {unchecked.add(name);continue}
        val isLeader=group.any { it.section=="Commander" }
        val pdh=isLeader && format=="paupercommander"
        if(isLeader && !row.leader(format) && !(leaderCount==2 && "Background" in row.type))
            issues.add("$name · check commander eligibility")
        if(pdh && row.rarity!="uncommon") unchecked.add("$name · verify uncommon printing")
        val verdict=row.verdict(format)
        when(verdict) {
            'b' -> if(house["allowBannedDeckCards"]!=true) issues.add("$name · banned")
            'n' -> if(!pdh && house["allowIllegalDeckCards"]!=true) issues.add("$name · outside format")
            null -> unchecked.add(name)
        }
        val repeatable="Basic" in row.frontType() || row.rules.contains("a deck can have any number of cards named",true)
        val limit=if(singleton || verdict=='r') 1 else 4
        if(!repeatable && group.sumOf {it.qty}>limit) {
            if(row.rules.contains("a deck can have up to",true)) unchecked.add("$name · special copy limit")
            else issues.add("$name · maximum $limit")
        }
        if(singleton && !isLeader && knownLeaders.size==leaderCount && leaderCount>0 &&
            row.identity.orEmpty().any { it !in colors }) {
            if(house["allowCommanderHybridColors"]==true && "/" in row.mana.orEmpty())
                unchecked.add("$name · check hybrid mana")
            else issues.add("$name · outside commander colors")
        }
    }
    val curve=MutableList(8){0}
    val types=mutableMapOf<String,Int>()
    var total=0.0
    var lands=0
    for(c in main) {
        val row=rows[c.name.lowercase()] ?: continue
        val type=listOf("Land","Creature","Planeswalker","Instant","Sorcery","Artifact","Enchantment","Battle")
            .firstOrNull { it in row.frontType() } ?: "Other"
        types[type]=types.getOrDefault(type,0)+c.qty
        if(row.land()) { lands+=c.qty;continue }
        val mv=row.mv ?: continue
        total+=mv*c.qty
        curve[mv.toInt().coerceIn(0,7)]+=c.qty
    }
    val spells=curve.sum()
    return Analysis(count,lands,spells,total/spells.coerceAtLeast(1),curve,issues.toList(),unchecked.toList(),
        types,main.filter{it.proxy}.sumOf{it.qty})
}
