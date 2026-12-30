package com.mtgdeckhand.app

import kotlin.random.Random

internal enum class PlayZone(val label:String) {
    Library("Library"), Hand("Hand"), Field("Battlefield"), Graveyard("Graveyard"),
    Exile("Exile"), Command("Command zone"), Companion("Companion")
}

internal data class PlayCard(
    val id:Int, val card:Copy, val zone:PlayZone, val tapped:Boolean=false,
    val counters:Int=0, val token:Boolean=false
) {
    val home get()=when(card.section){
        "Commander" -> PlayZone.Command
        "Companion" -> PlayZone.Companion
        else -> PlayZone.Library
    }
}

// One ordered list keeps duplicate printings distinct. The first library card is on top.
internal data class PlayGame(
    val cards:List<PlayCard>, val life:Int, val freeMulligan:Boolean,
    val turn:Int=0, val mulligans:Int=0
) {
    companion object {
        fun start(deck:Shelf, cards:List<Copy>, random:Random=Random.Default):PlayGame {
            val pieces=buildList {
                for(card in cards)if(card.inDeck() || card.section=="Companion"){
                    val single=card.copy(qty=1,record=null)
                    repeat(card.qty.coerceAtLeast(0)){
                        val piece=PlayCard(size,single,PlayZone.Library)
                        add(piece.copy(zone=piece.home))
                    }
                }
            }
            val life=when(deck.format.lowercase()){
                "commander","predh" -> 40
                "paupercommander" -> 30
                else -> 20
            }
            return PlayGame(pieces,life,life>20).deal(random)
        }
    }

    operator fun get(zone:PlayZone)=cards.filter{it.zone==zone}
    val toBottom get()=(mulligans - if(freeMulligan)1 else 0).coerceAtLeast(0)
    val canMulligan get()=turn==0 && this[PlayZone.Hand].size>toBottom

    private fun deal(random:Random):PlayGame {
        val (main,outside)=cards.partition{it.home==PlayZone.Library}
        val shuffled=main.shuffled(random)
        return copy(cards=outside+shuffled.take(7).map{it.copy(zone=PlayZone.Hand)}+
            shuffled.drop(7).map{it.copy(zone=PlayZone.Library)})
    }

    fun mulligan(random:Random=Random.Default)=
        if(canMulligan)copy(mulligans=mulligans+1).deal(random) else this

    fun keep(bottom:List<Int>):PlayGame {
        if(turn!=0 || bottom.size!=toBottom || bottom.distinct().size!=bottom.size)return this
        val hand=this[PlayZone.Hand].associateBy{it.id}
        val selected=bottom.map{(hand[it] ?: return this).copy(zone=PlayZone.Library)}
        return copy(cards=cards.filterNot{it.id in bottom}+selected,turn=1)
    }

    fun move(id:Int, destination:PlayZone, onTop:Boolean=false):PlayGame {
        val piece=cards.find{it.id==id} ?: return this
        if(turn==0 || destination==PlayZone.Companion ||
            (destination==PlayZone.Command && piece.home!=destination) ||
            (destination==piece.zone && destination!=PlayZone.Library))return this
        val remaining=cards-piece
        if(piece.token)return copy(cards=remaining)
        val moved=piece.copy(zone=destination,tapped=false,counters=0)
        return copy(cards=if(onTop)listOf(moved)+remaining else remaining+moved)
    }

    fun draw()=cards.firstOrNull{it.zone==PlayZone.Library}?.let{move(it.id,PlayZone.Hand)} ?: this

    fun shuffle(random:Random=Random.Default):PlayGame {
        val (library,rest)=cards.partition{it.zone==PlayZone.Library}
        return copy(cards=rest+library.shuffled(random))
    }

    fun tap(id:Int)=updateField(id){it.copy(tapped=!it.tapped)}
    fun count(id:Int,delta:Int)=updateField(id){it.copy(counters=(it.counters+delta).coerceAtLeast(0))}

    private fun updateField(id:Int,update:(PlayCard)->PlayCard)=copy(cards=cards.map{
        if(it.id==id && it.zone==PlayZone.Field)update(it) else it
    })

    fun token(name:String):PlayGame {
        if(turn==0 || name.isBlank())return this
        val id=(cards.maxOfOrNull{it.id} ?: -1)+1
        val token=PlayCard(id,Copy("","",name.trim()),PlayZone.Field,token=true)
        return copy(cards=cards+token)
    }

    fun nextTurn()=if(turn==0)this else copy(
        turn=turn+1, cards=cards.map{if(it.tapped)it.copy(tapped=false) else it}
    ).draw()
}
