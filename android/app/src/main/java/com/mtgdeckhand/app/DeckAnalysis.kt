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
    else legality?.getOrNull(legalityOrder.indexOf(format))?.takeUnless{it=='?'}

private val manaSymbolPattern=Regex("""\{([^}]+)\}""")

private val copyRule=Regex("""\b(?:a|your) deck (?:can|may) (?:have|contain) (any number of|(?:up to|only) (\w+)) (?:cards? named|cop(?:y|ies) of this card)\b""",RegexOption.IGNORE_CASE)
private val copyWords="zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ")
internal fun OracleRow.explicitCopyLimit():Int? {
    if("Basic" in frontType())return Int.MAX_VALUE
    val rule=copyRule.find(rules) ?: return null
    val word=rule.groups[2]?.value?.lowercase() ?: return Int.MAX_VALUE
    return word.toIntOrNull() ?: copyWords.indexOf(word).takeIf{it>0}
}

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
    val unlimitedSlivers=leaders.any{it.name=="Mister Cheddar, Cheese Sliver"}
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
    for((key,group) in active.groupBy { oracleName(it.name.lowercase()) }) {
        val name=group.first().name
        val row=rows[key]?:rows[name.lowercase()]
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
        val sliver=unlimitedSlivers && ("Sliver" in row.frontType().split(' ') || row.rules.lineSequence().any{it.startsWith("Changeling")})
        val limit=if(sliver)Int.MAX_VALUE else row.explicitCopyLimit() ?: if(singleton || verdict=='r') 1 else 4
        if(group.sumOf {it.qty}>limit) issues.add("$name · maximum $limit")
        if(singleton && !isLeader && knownLeaders.size==leaderCount && leaderCount>0 &&
            row.identity.orEmpty().any { it !in colors }) {
            if(house["allowCommanderHybridColors"]!=true || !hybridFits(row,colors))
                issues.add("$name · outside commander colors")
        }
    }
    val curve=MutableList(8){0}
    val types=mutableMapOf<String,Int>()
    var total=0.0
    var lands=0
    for(c in main) {
        val row=rows[c.name.lowercase()] ?: continue
        val type=row.statsType()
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

internal fun manaDistribution(cards:List<Copy>,rows:Map<String,OracleRow>,commander:Boolean=false):Pair<Map<String,Int>,Map<String,Int>>{
    val costs="WUBRGC".associate{it.toString() to 0}.toMutableMap()
    val production=costs.toMutableMap()
    for(card in cards.filter{it.inDeck()}){
        val row=rows[card.name.lowercase()]?:continue
        for(match in manaSymbolPattern.findAll(row.mana.orEmpty())){
            for(color in match.groupValues[1].split('/').distinct()){
                if(color in costs)costs[color]=costs.getValue(color)+card.qty
            }
        }
        for(color in production.keys){
            if(color in row.produces.orEmpty())production[color]=production.getValue(color)+card.qty
        }
    }
    if(commander){
        val leaders=cards.filter{it.section=="Commander"}
        val identities=leaders.mapNotNull{rows[it.name.lowercase()]?.identity}
        if(leaders.isNotEmpty() && identities.size==leaders.size){
            val allowed=identities.joinToString("")+"C"
            production.keys.retainAll{it in allowed}
        }
    }
    return costs to production
}

internal fun OracleRow.statsType()=listOf("Land","Creature","Planeswalker","Instant","Sorcery","Artifact","Enchantment","Battle")
    .firstOrNull{it in frontType()}?:"Other"

internal fun matchesChart(row:OracleRow,chart:String):Boolean{
    val key=chart.substringAfter(" · ")
    return when(chart.substringBefore(" · ")){
        "Card types"->row.statsType()==key
        "Mana production"->key in row.produces.orEmpty()
        "Mana costs"->row.mana.orEmpty().split('{','}','/').contains(key)
        else->false
    }
}

private val typeLabels=linkedMapOf("Creature" to "Creatures","Sorcery" to "Sorceries",
    "Instant" to "Instants","Artifact" to "Artifacts","Enchantment" to "Enchantments",
    "Planeswalker" to "Planeswalkers","Battle" to "Battles","Other" to "Other","Land" to "Lands")

internal fun deckTypeGroups(cards:List<Copy>,rows:Map<String,OracleRow>):Map<String,List<Copy>> {
    val grouped=cards.groupBy { card ->
        val types=rows[card.name.lowercase()]?.frontType()?.substringBefore(" — ")?.split(' ').orEmpty()
        if("Land" in types)"Land" else typeLabels.keys.firstOrNull{it in types} ?: "Other"
    }
    return buildMap {
        for((type,label) in typeLabels)grouped[type]?.let{put(label,it)}
    }
}

internal fun deckPriceOrder(rows:Map<String,OracleRow>,descending:Boolean):Comparator<Copy>{
    fun unitPrice(card:Copy):Double? {
        val row=rows[card.name.lowercase()]
        return (card.eur ?: (if(card.foil)row?.foilEur else null) ?: row?.eur)
            ?.takeIf{it.isFinite() && it>=0}
    }
    val prices=if(descending)reverseOrder<Double>() else naturalOrder<Double>()
    return compareBy<Copy,Double?>(nullsLast(prices)){unitPrice(it)}.thenBy{it.name.lowercase()}
}

// Only two-color hybrid symbols can relax an otherwise off-color identity.
internal fun hybridFits(row:OracleRow,colors:Set<Char>):Boolean{
    val relaxed=mutableSetOf<Char>()
    val text=row.mana.orEmpty()+" "+row.rules.replace(Regex("""\([^()]*\)"""),"")
    for(match in manaSymbolPattern.findAll(text)){
        val cost=match.groupValues[1]
        val pips=cost.filter{it in "WUBRG"}
        if(cost.matches(Regex("[WUBRG]/[WUBRG](/P)?"))){
            if(pips.none{it in colors})return false
            relaxed.addAll(pips.toList())
        }else if(pips.any{it !in colors})return false
    }
    for((i,land) in listOf("Plains","Island","Swamp","Mountain","Forest").withIndex())
        if(land in row.type && "WUBRG"[i] !in colors)return false
    return row.identity.orEmpty().all{it in colors || it in relaxed}
}
