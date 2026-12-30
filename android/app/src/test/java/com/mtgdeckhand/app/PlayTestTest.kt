package com.mtgdeckhand.app

import com.mtgdeckhand.app.PlayZone.*
import kotlin.random.Random
import org.junit.Assert.*
import org.junit.Test

class PlayTestTest {
    private val deck=Shelf("solo","Practice","commander")
    private val forest=Copy(deck.id,"a","Forest",qty=12,foil=true)
    private val decklist=listOf(forest,Copy(deck.id,"b","Island",qty=4,proxy=true),
        Copy(deck.id,"c","Partner","Commander"),Copy(deck.id,"d","Other partner","Commander"),
        Copy(deck.id,"e","Companion","Companion"),Copy(deck.id,"f","Suggestion","Maybeboard"),
        Copy(deck.id,"g","Spare","Sideboard"))

    @Test fun dealsOnlyMainDeckAndTracksIdenticalCopiesSeparately(){
        val game=PlayGame.start(deck,decklist,Random(1))
        assertEquals(7,game[Hand].size)
        assertEquals(9,game[PlayZone.Library].size)
        assertEquals(listOf("c","d"),game[Command].map{it.card.printing})
        assertEquals("e",game[PlayZone.Companion].single().card.printing)
        assertEquals(19,game.cards.size)
        assertEquals(19,game.cards.distinctBy{it.id}.size)
        assertEquals(12,game.cards.count{it.card.foil})
        assertEquals(4,game.cards.count{it.card.proxy})
        assertTrue(game.cards.all{it.card.qty==1})
        assertEquals(12,forest.qty)
        assertEquals(40,game.life)
        assertEquals(30,PlayGame.start(deck.copy(format="paupercommander"),decklist).life)
        assertEquals(20,PlayGame.start(deck.copy(format="duel"),decklist).life)
    }

    @Test fun londonMulliganKeepsSevenThenBottomsInSelectionOrder(){
        val free=PlayGame.start(deck,decklist).mulligan()
        assertEquals(0,free.toBottom)
        assertEquals(7,free.keep(emptyList())[Hand].size)
        val again=free.mulligan().mulligan()
        assertEquals(7,again[Hand].size)
        assertEquals(2,again.toBottom)
        val ids=again[Hand].takeLast(2).map{it.id}.reversed()
        assertSame(again,again.keep(emptyList()))
        assertSame(again,again.keep(listOf(ids.first(),ids.first())))
        assertSame(again,again.keep(listOf(ids.first(),again[Command].first().id)))
        val kept=again.keep(ids)
        assertEquals(1,kept.turn)
        assertEquals(5,kept[Hand].size)
        assertEquals(ids,kept[PlayZone.Library].takeLast(2).map{it.id})
        assertEquals(again[Command],kept[Command])
        assertSame(kept,kept.mulligan())
    }

    @Test fun constructedAndShortDecksCanKeepZeroAndDrawToEmpty(){
        val one=PlayGame.start(deck.copy(format="modern"),listOf(forest.copy(qty=1))).mulligan()
        assertFalse(one.canMulligan)
        assertEquals(1,one.toBottom)
        val kept=one.keep(listOf(one[Hand].single().id))
        assertTrue(kept[Hand].isEmpty())
        val drawn=kept.draw()
        assertEquals(1,drawn[Hand].size)
        assertSame(drawn,drawn.draw())
        assertEquals(2,drawn.nextTurn().turn)
        assertFalse(PlayGame.start(deck,emptyList()).canMulligan)
    }

    @Test fun nextTurnUntapsAndDrawsAndLeavingTheFieldClearsState(){
        val initial=PlayGame.start(deck,decklist).keep(emptyList())
        val id=initial[Hand].first().id
        val top=initial[PlayZone.Library].first().id
        val before=initial.move(id,Field).count(id,2).tap(id)
        val after=before.nextTurn()
        assertTrue(before[Field].single().tapped)
        assertFalse(after[Field].single().tapped)
        assertEquals(2,after[Field].single().counters)
        assertEquals(top,after[Hand].last().id)
        assertEquals(2,after.turn)
        assertEquals(0,before.move(id,Graveyard)[Graveyard].single().counters)
        assertFalse(before.move(id,Exile)[Exile].single().tapped)
        assertSame(before,before.move(id,Command))
        val returned=before.move(id,PlayZone.Library,onTop=true).draw()
        assertEquals(id,returned[Hand].last().id)
        assertEquals(initial.cards.map{it.id}.sorted(),returned.cards.map{it.id}.sorted())
        assertEquals(7,initial[Hand].size)
        assertEquals(12,forest.qty)
    }

    @Test fun pilesMoveOnlyTheChosenPhysicalCopyAndKeepTheRestInOrder(){
        val initial=PlayGame.start(deck,decklist,Random(9)).keep(emptyList())
        val library=initial[PlayZone.Library]
        assertEquals(library.first(),initial.topCard(PlayZone.Library))
        val a=library[2]
        val b=library[5]
        val discarded=initial.move(a.id,Graveyard).move(b.id,Graveyard)
        assertEquals(b.id,discarded.topCard(Graveyard)?.id)
        val exiled=discarded.move(a.id,Exile)
        assertEquals(b.id,exiled[Graveyard].single().id)
        assertEquals(a.id,exiled.topCard(Exile)?.id)
        val returned=exiled.move(a.id,Hand).move(b.id,Field)
        assertEquals(a.id,returned[Hand].last().id)
        assertEquals(b.id,returned[Field].single().id)
        assertEquals(library-listOf(a,b),returned[PlayZone.Library])
        assertEquals(initial.cards.map{it.id}.sorted(),returned.cards.map{it.id}.sorted())
        assertNull(returned.topCard(Exile))
        assertNull(returned.topCard(Graveyard))
    }

    @Test fun libraryPlacementCanBeChosenWithoutChangingTheSourceGame(){
        val start=PlayGame.start(deck,decklist,Random(1)).keep(emptyList())
        val id=start[Hand].first().id
        val field=start.move(id,Field).tap(id).count(id,3)
        val library=start[PlayZone.Library]
        val top=field.putInLibrary(id,LibraryPlacement.Top)
        assertEquals(id,top.topCard(PlayZone.Library)?.id)
        assertEquals(library,top[PlayZone.Library].drop(1))
        val bottom=field.putInLibrary(id,LibraryPlacement.Bottom)
        assertEquals(id,bottom[PlayZone.Library].last().id)
        assertEquals(library,bottom[PlayZone.Library].dropLast(1))
        assertFalse(bottom[PlayZone.Library].last().tapped)
        assertEquals(0,bottom[PlayZone.Library].last().counters)
        assertEquals(bottom.shuffle(Random(6)),field.putInLibrary(id,LibraryPlacement.Shuffled,Random(6)))
        assertSame(field,field.putInLibrary(-1,LibraryPlacement.Shuffled))
        assertTrue(field[Field].single().tapped)
        assertEquals(3,field[Field].single().counters)
    }

    @Test fun tokensDisappearAndCommandersCanReturnToCommandZone(){
        val start=PlayGame.start(deck,decklist).keep(emptyList())
        val commander=start[Command].first().id
        val field=start.move(commander,Field).token("  Soldier  ")
        val token=field[Field].single{it.token}
        assertEquals("Soldier",token.card.name)
        val end=field.move(commander,Exile).move(commander,Command).move(token.id,Graveyard).shuffle()
        assertTrue(end[Graveyard].isEmpty())
        assertTrue(end[Field].isEmpty())
        assertEquals(start[Hand],end[Hand])
        assertEquals(start[Command].toSet(),end[Command].toSet())
        assertEquals(start.cards.toSet(),end.cards.toSet())
    }
}
