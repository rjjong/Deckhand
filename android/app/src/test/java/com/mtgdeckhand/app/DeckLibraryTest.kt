package com.mtgdeckhand.app

import org.junit.Assert.*
import org.junit.Test

class DeckLibraryTest {
    private val decks = listOf(
        Shelf("a", "Deck 2", "commander", fav = true, bracket = 4, createdAt = 3, updatedAt = 6),
        Shelf("b", "Deck 10", "commander", createdAt = 1),
        Shelf("c", "Alpha", "modern", createdAt = 2, updatedAt = 9),
        Shelf("d", "Zeta", "pauper")
    )
    private val metrics = mapOf(
        "a" to ShelfMetrics(40.0, false, "UW", 2),
        "b" to ShelfMetrics(20.0, true, "B", 3),
        "c" to ShelfMetrics(20.0, false, "WU"),
        "d" to ShelfMetrics(null, false, "C")
    )
    private fun sections(group: String, sort: String = "Name ↑") =
        deckLibrarySections(decks, metrics, group, sort)

    @Test fun eightDesktopOrdersAndUnknownValuesLast() {
        val expected = mapOf(
            "Name ↑" to "cabd", "Name ↓" to "dbac",
            "Price ↑" to "cbad", "Price ↓" to "acbd",
            "Creation date ↑" to "acbd", "Creation date ↓" to "bcad",
            "Modified ↑" to "cabd", "Modified ↓" to "bacd"
        )
        assertEquals(expected.keys, librarySortLabels.keys)
        expected.forEach { (order, ids) ->
            assertEquals(order, ids, sections("None", order).single().items.joinToString("") { it.id })
        }
        val repriced = metrics + ("a" to metrics.getValue("a").copy(price = 0.0))
        assertEquals("a", deckLibrarySections(decks, repriced, "None", "Price ↑").single().items.first().id)
    }

    @Test fun formatColorAndFavoritesMatchDesktop() {
        assertEquals(listOf("Format", "Color", "Bracket", "None"), libraryGrouping)
        assertEquals(listOf("Favorites", "Commander", "Pauper", "Modern"), sections("Format").map { it.label })
        val colors = sections("Color", "Price ↓")
        assertEquals(listOf("Favorites", "Black", "White / Blue", "Colorless"), colors.map { it.label })
        assertEquals(listOf("a", "c"), colors[2].items.map { it.id })
        assertEquals("a", colors.first().items.single().id)
    }

    @Test fun manualBracketWinsAndOtherFormatsKeepTheirOwnSections() {
        val groups = sections("Bracket")
        assertEquals(listOf("Favorites", "Bracket 3", "Bracket 4", "Pauper", "Modern"), groups.map { it.label })
        assertTrue(groups[1].estimated)
        assertFalse(groups[2].estimated)
        assertTrue(deckLibrarySections(emptyList(), metrics, "None", "Price ↑").isEmpty())
    }
}
