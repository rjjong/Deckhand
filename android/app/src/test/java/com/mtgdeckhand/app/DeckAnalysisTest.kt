package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class DeckAnalysisTest {
    @Test fun oracleLimitsApplyAcrossPrintingsAndSideboards(){
        for((name,phrase,limit) in listOf(Triple("Nazgûl","nine",9),Triple("Seven Dwarves","seven",7),Triple("Future","12",12))){
            val facts=mapOf(name.lowercase() to row(name,"Creature",2.0,"","A deck can have up to $phrase cards named $name."))
            val cards=listOf(copy(name,limit-1),copy(name).copy(printing="second"),copy(name,2,"Maybeboard"))
            for(format in listOf("Commander","modern")){
                val d=deck.copy(format=format)
                val ok=analyze(d,cards,facts)
                assertTrue(ok.issues.none{"maximum" in it})
                assertTrue(ok.unchecked.isEmpty())
                assertTrue(analyze(d,cards+copy(name,1,"Sideboard"),facts).issues.any{"maximum $limit" in it})
            }
        }
        val slivers=listOf(copy("Muscle Sliver",2))
        val swarm=mapOf("muscle sliver" to row("Muscle Sliver","Creature — Sliver",2.0,"G"))
        val cheddar=copy("Mister Cheddar, Cheese Sliver",1,"Commander")
        assertTrue(analyze(deck,slivers,swarm).issues.any{"maximum 1" in it})
        assertFalse(analyze(deck,slivers+cheddar,swarm).issues.any{"maximum 1" in it})
        assertEquals(Int.MAX_VALUE,row("Rat","Creature",2.0,"","A deck can have any number of cards named Rat.").explicitCopyLimit())
    }
    @Test fun reversibleBloodCryptUsesLandFactsAndSharesTheNormalCopyLimit(){
        val name="Blood Crypt // Blood Crypt"
        val land=copy(name).copy(printing="ecl-349")
        val facts=row("Blood Crypt","Land — Swamp Mountain",0.0,"BR").copy(normalized="blood crypt",commander="legal")
        val rows=catalogFacts(listOf(name.lowercase()),listOf(facts)).associateBy{it.normalized}
        val cards=listOf(land)
        assertEquals(cards,deckTypeGroups(cards,rows)["Lands"])
        val deck=Shelf("1","Demo","Commander")
        assertTrue(analyze(deck,cards,rows).unchecked.isEmpty())
        assertTrue(analyze(deck,cards+copy("Blood Crypt"),rows).issues.any{"maximum 1" in it})
        assertEquals("Fire // Ice",oracleName("Fire // Ice"))
    }
    @Test fun matchingHybridRespectsOtherManaRequirements(){
        val blue=setOf('U')
        val hybrid=row("Hybrid","Creature",2.0,"WU").copy(mana="{1}{W/U}")
        assertTrue(hybridFits(hybrid,blue))
        assertFalse(hybridFits(hybrid,setOf('R')))
        assertFalse(hybridFits(hybrid.copy(rules="{W}: Draw a card."),blue))
        assertFalse(hybridFits(hybrid.copy(mana="{2/W}{U}"),blue))
        assertTrue(hybridFits(hybrid.copy(rules="({W/U} can be paid with {W} or {U}.)"),blue))
    }

    @Test fun landPreferencesRoundTripAndAffectWarnings(){
        val settings=LandSettings(false,false,.25f,false,true,5)
        val codec=RuleConverter()
        assertEquals(settings,codec.landOptions(codec.lands(settings)))
        val facts=LandFacts()
        facts.owned[0]=40
        facts.pips[0]=1.0
        assertNull(landWarning("commander",facts))
        assertTrue(landWarning("commander",facts,settings)!!.contains("45 lands"))
    }

    @Test fun commanderStrategyDefaultsAndExplicitSwitchAreIndependentOfOffset(){
        val settings=LandSettings()
        val facts=LandFacts()
        assertFalse(settings.strategyEnabled(facts.strategy))
        assertEquals(40,settings.target(facts,40))
        facts.strategy=2
        assertTrue(settings.strategyEnabled(facts.strategy))
        assertEquals(42,settings.target(facts,40))
        val manual=settings.copy(strategy=true,offset=6)
        val disabled=manual.copy(strategy=false)
        assertEquals(40,disabled.target(facts,40))
        assertFalse(disabled.blocksRamp(2))
        assertEquals(46,disabled.copy(strategy=true).target(facts,40))
        assertEquals(6,manual.adjustment(0))
        assertTrue(manual.copy(offset=0).strategyEnabled(0))
        facts.strategy=-2
        assertTrue(settings.strategyEnabled(facts.strategy))
        assertFalse(settings.blocksRamp(facts.strategy))
        assertEquals(38,settings.target(facts,40))
        assertEquals(40,disabled.target(facts,40))
    }

    @Test fun priceSortUsesUnitPricesAndKeepsMissingLast(){
        val low=copy("Low",8).apply{eur=1.5}
        val high=copy("High").apply{eur=5.0}
        val missing=copy("Unknown")
        val cards=listOf(high,missing,low)
        assertEquals(listOf(low,high,missing),cards.sortedWith(deckPriceOrder(emptyMap(),false)))
        assertEquals(listOf(high,low,missing),cards.sortedWith(deckPriceOrder(emptyMap(),true)))
    }

    @Test fun landWarningsUseStrictThresholdAndColorBalance(){
        val facts=LandFacts()
        facts.pips[0]=1.0
        facts.pips[1]=1.0
        facts.owned[0]=20
        facts.owned[1]=17
        assertNull(landWarning("commander",facts))
        facts.owned[1]=16
        assertTrue(landWarning("commander",facts)!!.contains("40 lands"))
        facts.owned[0]=24
        assertTrue(landWarning("commander",facts)!!.contains("Island"))
        facts.owned[0]=23
        facts.owned[1]=17
        assertNull(landWarning("commander",facts))
    }
    @Test fun typeCurveAndTopSubtypesUseMainDeckAndCommanders(){
        val cards=listOf(copy("wizard",3),copy("captain",1,"Commander"),copy("wizard",5,"Maybeboard"),copy("bolt"),copy("snow"))
        val facts=rows+mapOf("wizard" to row("wizard","Artifact Creature — Human Wizard",3.0,"U"),
            "captain" to row("captain","Legendary Creature — Time Lord Wizard // Creature — Elf",3.0,"U"))
        val bars=curveColors(cards,facts,true)
        assertEquals(4,bars[3][curveTypes.keys.indexOf("Creature")])
        assertEquals(curveColors(cards,facts).map{it.sum()},bars.map{it.sum()})
        assertEquals(listOf("Wizard" to 4,"Human" to 3,"Time Lord" to 1),topSubtypes(cards,facts,"Creature"))
        assertEquals(listOf("Human" to 3,"Wizard" to 3),topSubtypes(cards,facts,"Artifact"))
    }
    @Test fun automaticBracketExplainsOverrides(){
        val cards=listOf(copy("Ancient Tomb"),copy("Time Stretch"),copy("Winter Orb",1,"Sideboard"))
        val report=bracketReport(cards,emptyMap())
        assertEquals(4,report.estimate)
        assertEquals(listOf("Ancient Tomb"),report.fast)
        assertTrue(report.multipleTurns)
        assertTrue(report.denialCards.isEmpty())
        assertEquals(1,bracket(deck.copy(bracket=1),cards,emptyMap()))
        assertEquals(5,bracketReport(cards+copy("Winter Orb"),emptyMap()).estimate)
    }
    @Test fun coloredCurveAndDrawOdds(){
        val cards=listOf(copy("bolt"),copy("snow",9),copy("bolt",3,"Maybeboard"))
        val facts=rows+mapOf("bolt" to rows.getValue("bolt").copy(mana="{R}"),
            "snow" to rows.getValue("snow").copy(produces="R"))
        assertEquals(1,curveColors(cards,facts)[1][3])
        assertEquals(1.0,spellOdds(cards,facts).single().second,1e-8)
        assertEquals(0.0,spellOdds(cards,facts+("snow" to rows.getValue("snow"))).single().second,1e-8)
        val mixed=listOf(copy("bolt"),copy("snow"),copy("friend",8))
        assertEquals(.8,spellOdds(mixed,facts).single().second,1e-8)
    }
    @Test fun addOnlyMissingBasics(){
        val f=LandFacts(owned=intArrayOf(7,3,0,0,0,0))
        assertEquals(mapOf("Island" to 2,"Forest" to 4),missingBasics(f,intArrayOf(5,5,0,0,4,0)))
    }
    private val deck=Shelf("1","Demo","Commander")
    private fun copy(name:String,n:Int=1,board:String="")=Copy("1",name,name,board,qty=n)
    private fun row(name:String,type:String,cost:Double,color:String,rules:String="")=
        OracleRow(name,name,name,type,rules,"","",cost,color,null,"legal","llllrllll","common")
    private val rows=listOf(
        row("lead","Legendary Creature",3.0,"U","Partner"),
        row("friend","Legendary Creature",5.0,"B","Partner"),
        row("snow","Basic Snow Land — Island",0.0,"U"),
        row("bolt","Instant",1.0,"R"),row("tutor","Sorcery",2.0,"B")
    ).associateBy{it.normalized}
    @Test fun zeroManaCardFromNamedLookup(){
        val petal=CardData("id","Lotus Petal",null,"Artifact","Tempest","294",null,null,0.0,emptyList(),"{0}",
            mapOf("commander" to "legal","duel" to "banned","vintage" to "restricted")).catalogRow()
        val cards=listOf(copy("Lotus Petal"))
        val facts=mapOf("lotus petal" to petal)
        assertTrue(analyze(deck,cards,facts).unchecked.isEmpty())
        assertFalse(analyze(deck,cards,facts).issues.any{"Lotus Petal" in it})
        assertTrue("Lotus Petal · banned" in analyze(deck.copy(format="duel"),cards,facts).issues)
        assertEquals('r',petal.verdict("vintage"))
    }
    @Test fun partnersAndBasicLands() {
        val cards=listOf(copy("lead",1,"Commander"),copy("friend",1,"Commander"),
            copy("snow",97),copy("tutor"),copy("bolt",4,"Maybeboard"))
        val result=analyze(deck,cards,rows)
        assertTrue(result.issues.toString(),result.issues.isEmpty())
        assertEquals(100,result.count)
        assertEquals(97,result.lands)
        assertEquals(10.0/3,result.average,0.001)
        assertEquals(1,result.curve[5])
    }
    @Test fun identityAndCopies() {
        val result=analyze(deck,listOf(copy("lead",1,"Commander"),copy("bolt",2),copy("unknown")),rows)
        assertTrue(result.issues.any{"outside commander" in it})
        assertTrue(result.issues.any{"maximum 1" in it})
        assertEquals(listOf("unknown"),result.unchecked)
    }
    @Test fun vintageRestrictionsIncludeSideboard() {
        val cards=listOf(copy("tutor"),copy("tutor",1,"Sideboard"),copy("snow",59))
        val result=analyze(deck.copy(format="vintage"),cards,rows)
        assertEquals(60,result.count)
        assertEquals(listOf("tutor · maximum 1"),result.issues)
        assertTrue(analyze(deck.copy(format="modern"),cards,rows).issues.isEmpty())
    }
    @Test fun companions(){
        val g="Gyruda, Doom of Depths"
        val list=listOf(copy(g,1,"Companion"),copy("bolt"),copy("lead",1,"Maybeboard"))
        val facts=rows+(g.lowercase() to row(g,"Creature",6.0,"U","Companion — Even"))
        assertEquals(listOf("Gyruda · check bolt"),companionIssues(deck,list,facts))
        assertTrue(companionIssues(deck,list.dropLast(1).dropLast(1)+copy("tutor"),facts).isEmpty())
        val wrong=listOf(copy("bolt",1,"Companion"))
        assertTrue(companionIssues(deck,wrong,rows).single().contains("ability"))
    }
    @Test fun houseRules() {
        val cards=listOf(copy("bolt"))
        val banned=rows+("bolt" to rows.getValue("bolt").copy(commander="banned"))
        assertTrue(analyze(deck,cards,banned).issues.any{"banned" in it})
        val allowed=deck.copy(houseRules=mapOf("allowBannedDeckCards" to true))
        assertFalse(analyze(allowed,cards,banned).issues.any{"banned" in it})
    }
}
