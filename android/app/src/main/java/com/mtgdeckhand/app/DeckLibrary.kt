package com.mtgdeckhand.app

import java.text.Collator

internal val libraryGrouping = listOf("Format", "Color", "Bracket", "None")

// Keep the stored keys compatible with the original Android sort menu.
internal val librarySortLabels = linkedMapOf(
    "Name ↑" to "Name A → Z",
    "Name ↓" to "Name Z → A",
    "Price ↑" to "Price · low to high",
    "Price ↓" to "Price · high to low",
    "Creation date ↓" to "Creation date · oldest first",
    "Creation date ↑" to "Creation date · newest first",
    "Modified ↓" to "Modification date · oldest first",
    "Modified ↑" to "Modification date · newest first"
)

internal data class LibrarySection(
    val label: String, val items: List<Shelf>, val colors: String = "", val estimated: Boolean = false
)

private val formatOrder = listOf("commander", "paupercommander", "predh", "duel", "standard",
    "pauper", "modern", "legacy", "vintage")
private val digits = Regex("[0-9]+")

internal fun deckLibrarySections(
    decks: List<Shelf>, metrics: Map<String, ShelfMetrics>, grouping: String, sort: String
): List<LibrarySection> {
    if (decks.isEmpty()) return emptyList()
    // Keep numeric names in natural order (Deck 2 before Deck 10).
    val collator = Collator.getInstance().apply { strength = Collator.PRIMARY }
    val names = decks.associate { deck ->
        deck.id to collator.getCollationKey(digits.replace(deck.name) { it.value.padStart(16, '0') })
    }
    val byName = compareBy<Shelf> { names[it.id] }
    // Missing dates and unknown prices go last in either direction.
    val order = when (sort) {
        "Name ↑" -> byName
        "Name ↓" -> byName.reversed()
        "Price ↑", "Price ↓" -> compareBy<Shelf> {
            metrics[it.id]?.price?.let { price -> if (sort == "Price ↑") price else -price } ?: Double.MAX_VALUE
        }
        else -> compareBy<Shelf> {
            val date = if (sort.startsWith("Creation")) it.createdAt else it.updatedAt.takeIf { t -> t > 0 } ?: it.createdAt
            when {
                date <= 0 -> Long.MAX_VALUE
                sort.endsWith("↓") -> date
                else -> -date
            }
        }
    }
    val sorted = decks.sortedWith(order.then(byName).thenBy { it.id })
    if (grouping == "None") return listOf(LibrarySection("", sorted))
    return buildList {
        val favorites = sorted.filter { it.fav }
        if (favorites.isNotEmpty()) add(LibrarySection("Favorites", favorites))
        if (grouping == "Color") {
            val groups = sorted.groupBy { deck ->
                val colors = metrics[deck.id]?.colors.orEmpty()
                "WUBRG".filter { it in colors }.ifBlank { "C" }
            }
            // Same order as the desktop library, with colorless decks last.
            for (colors in groups.keys.sortedBy { key ->
                if (key == "C") Int.MAX_VALUE else key.fold(0) { n, c -> n * 6 + "WUBRG".indexOf(c) + 1 }
            }) {
                add(LibrarySection(manaColorLabel(colors).replace(", ", " / "), groups.getValue(colors), colors))
            }
            return@buildList
        }
        val formats = sorted.groupBy { it.format.lowercase() }
        for (format in formatOrder + (formats.keys - formatOrder.toSet())) {
            val members = formats[format] ?: continue
            if (grouping == "Bracket" && format == "commander") {
                val levels = members.groupBy { deck -> deck.bracket ?: metrics[deck.id]?.bracket }
                for (level in levels.keys.sortedWith(nullsLast())) {
                    val group = levels.getValue(level)
                    add(LibrarySection(level?.let { "Bracket $it" } ?: "Commander", group,
                        estimated = level != null && group.any { it.bracket == null }))
                }
            } else add(LibrarySection(deckFormats[format] ?: members.first().format, members))
        }
    }
}
