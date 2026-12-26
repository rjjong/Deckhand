package com.mtgdeckhand.app

// Mirror the web bracket fallbacks in services/scryfall.js and pages/decks/index.js.
private val PERMANENT_FAST_MANA = setOf(
    "Ancient Tomb",
    "Chrome Mox",
    "Gaea's Cradle",
    "Gemstone Caverns",
    "Grim Monolith",
    "Lion's Eye Diamond",
    "Mana Vault",
    "Mishra's Workshop",
    "Mox Amber",
    "Mox Diamond",
    "Mox Opal",
    "Serra's Sanctum"
)
private val GAME_CHANGERS = setOf(
    "Drannith Magistrate",
    "Enlightened Tutor",
    "Farewell",
    "Humility",
    "Smothering Tithe",
    "Teferi's Protection",
    "Cyclonic Rift",
    "Displacer Kitten",
    "Fierce Guardianship",
    "Force of Will",
    "Gifts Ungiven",
    "Intuition",
    "Mana Drain",
    "Mystical Tutor",
    "Narset, Parter of Veils",
    "Rhystic Study",
    "Thassa's Oracle",
    "Ad Nauseam",
    "Bolas's Citadel",
    "Braids, Cabal Minion",
    "Demonic Consultation",
    "Demonic Tutor",
    "Entomb",
    "Griselbrand",
    "Imperial Seal",
    "Necropotence",
    "Opposition Agent",
    "Orcish Bowmasters",
    "Tainted Pact",
    "Tergrid, God of Fright",
    "Vampiric Tutor",
    "Gamble",
    "Jeska's Will",
    "Underworld Breach",
    "Crop Rotation",
    "Natural Order",
    "Seedborn Muse",
    "Survival of the Fittest",
    "Sylvan Primordial",
    "Worldly Tutor",
    "Aura Shards",
    "Grand Arbiter Augustin IV",
    "Notion Thief",
    "Field of the Dead",
    "Glacial Chasm",
    "The One Ring",
    "The Tabernacle at Pendrell Vale"
)
private val BRACKET_LAND_DENIAL = setOf(
    "Armageddon",
    "Ravages of War",
    "Ruination",
    "Sunder",
    "Winter Orb",
    "Static Orb",
    "Blood Moon",
    "Magus of the Moon",
    "Back to Basics",
    "Harbinger of the Seas",
    "Stasis",
    "Rising Waters",
    "Hokori, Dust Drinker",
    "Choke",
    "Boil",
    "Boiling Seas",
    "Tsunami",
    "Flashfires",
    "Acid Rain",
    "Catastrophe",
    "Cataclysm",
    "Fall of the Thran",
    "Desolation Angel",
    "Decree of Annihilation",
    "Devastation",
    "Wildfire",
    "Burning of Xinye",
    "Destructive Force",
    "Keldon Firebombers",
    "Obliterate",
    "Jokulhaups",
    "Apocalypse",
    "Worldfire",
    "Global Ruin",
    "Impending Disaster",
    "Myojin of Infinite Rage",
    "Realm Razer",
    "Epicenter",
    "Thoughts of Ruin",
    "Tectonic Break"
)
private val BRACKET_EXTRA_TURNS = setOf(
    "Time Warp",
    "Temporal Manipulation",
    "Capture of Jingzhou",
    "Temporal Mastery",
    "Temporal Trespass",
    "Nexus of Fate",
    "Beacon of Tomorrows",
    "Walk the Aeons",
    "Alrund's Epiphany",
    "Karn's Temporal Sundering",
    "Part the Waterveil",
    "Savor the Moment",
    "Last Chance",
    "Final Fortune",
    "Warrior's Oath",
    "Alchemist's Gambit",
    "Notorious Throng",
    "Ugin's Nexus",
    "Second Chance",
    "Rise of the Eldrazi",
    "Time Sieve",
    "Magistrate's Scepter",
    "Sage of Hours",
    "Medomai the Ageless",
    "Timestream Navigator",
    "Wanderwine Prophets",
    "Expropriate",
    "Time Stretch"
)

private val denial=Regex("""nonbasic lands are (mountains|islands|swamps|forests|plains)|lands don['’]t untap during their controllers|each (player|opponent) sacrifices (four|five|all) lands""",RegexOption.IGNORE_CASE)
private val wipe=Regex("""(destroy|exile|return) all (other |nonbasic |basic |tapped |untapped )?lands\b(?! you control| from)""",RegexOption.IGNORE_CASE)
private val replacement=Regex("search .*librar.*land|return .*land.*to the battlefield",RegexOption.IGNORE_CASE)
private val extraTurn=Regex("""(?:^|[.,:] |\n|\byou |\btarget player )takes? (an|two|three|X) extra turns?""",RegexOption.IGNORE_CASE)

internal data class BracketReport(
    val changers:List<String>, val fast:List<String>, val denialCards:List<String>,
    val turnCards:List<String>,val multipleTurns:Boolean, val missing:Int,
    val changerCount:Int,val fastCount:Int,val pairs:List<DeckCombo> = emptyList()
){
    val estimate=when{
        denialCards.isNotEmpty() || fastCount>3 || changerCount>6 -> 5
        pairs.isNotEmpty() || multipleTurns || fast.isNotEmpty() || changerCount>3 -> 4
        changers.isNotEmpty() -> 3
        else -> 2
    }
    fun reasons()=buildList{
        if(denialCards.isNotEmpty())add("Mass land denial puts this deck in bracket 5.")
        if(changerCount>6)add("More than six Game Changers put this deck in bracket 5.")
        if(fastCount>3)add("More than three permanent fast mana cards put this deck in bracket 5.")
        if(estimate==4 && fast.isNotEmpty())add("Permanent fast mana starts at bracket 4.")
        if(estimate==4 && changerCount>3)add("Four to six Game Changers put this deck in bracket 4.")
        if(pairs.isNotEmpty())add("Two-card combos suggest bracket 4 or higher.")
        if(multipleTurns)add("Multiple extra turns suggest bracket 4 or higher.")
        if(estimate==3)add("One to three Game Changers without permanent fast mana fit bracket 3.")
        if(estimate==2)add("No higher bracket conditions detected. Exhibition decks can be set to bracket 1 manually.")
    }
}

internal fun bracket(deck:Shelf,cards:List<Copy>,rows:Map<String,OracleRow>,pairs:List<DeckCombo> = emptyList()):Int? {
    if(deck.format.lowercase()!="commander")return null
    return deck.bracket?.takeIf{it in 1..5}?:bracketReport(cards,rows,pairs).estimate
}

internal fun bracketReport(cards:List<Copy>,rows:Map<String,OracleRow>,pairs:List<DeckCombo> = emptyList()):BracketReport {
    val changers=mutableListOf<String>()
    val fast=mutableListOf<String>()
    val denied=mutableListOf<String>()
    val turns=mutableListOf<String>()
    var changerCount=0
    var fastCount=0
    var multiple=false
    var missing=0
    for(card in cards.filter{it.inDeck()}){
        val name=card.name.substringBefore(" // ")
        if(name in PERMANENT_FAST_MANA || name in GAME_CHANGERS){
            changerCount+=card.qty
            changers.add(card.name)
            if(name in PERMANENT_FAST_MANA){
                fast.add(card.name)
                fastCount+=card.qty
            }
        }
        val row=rows[card.name.lowercase()]
        if(row==null)missing++
        val text=row?.rules.orEmpty().replace(Regex("(?m)^[−-]\\d+:.*$"),"")
        if(name in BRACKET_LAND_DENIAL || card.name=="Boom // Bust" || denial.containsMatchIn(text) ||
            wipe.containsMatchIn(text) && !replacement.containsMatchIn(text))denied.add(card.name)
        val turn=extraTurn.find(text)
        if(name in BRACKET_EXTRA_TURNS || turn!=null){
            turns.add(card.name)
            if(card.qty>1)multiple=true
            if(turn!=null && !turn.groupValues[1].equals("an",true) ||
                name in setOf("Time Stretch","Expropriate","Lighthouse Chronologist"))multiple=true
        }
    }
    return BracketReport(changers,fast,denied,turns,multiple || turns.size>1,missing,changerCount,fastCount,pairs)
}
