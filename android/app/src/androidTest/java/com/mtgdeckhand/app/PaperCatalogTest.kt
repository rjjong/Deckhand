package com.mtgdeckhand.app

import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test

class PaperCatalogTest {
    @Test fun physicalCardsAreSearchableAndWinNameCollisions() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val db = Room.inMemoryDatabaseBuilder(context, OracleDb::class.java).build()
        try {
            runBlocking {
                val dao = db.cards()
                val pit = OracleRow("pit", "Spawning Pit", "spawning pit", "Artifact", "",
                    "Jumpstart 2022", "136", commander="legal", setCode="j22")
                val creature = OracleRow("card", "Drowned", "drowned", "Creature", "",
                    "The Dark", "24", commander="legal", layout="normal", identity="U")
                val theme = creature.copy(id="theme", type="Card", layout="front_card",
                    commander="not_legal", identity="")
                for (rows in listOf(listOf(theme, creature), listOf(creature, theme))) {
                    dao.reset()
                    dao.insert(rows + pit)
                    assertEquals("pit", dao.browse("spawning pit", "Any", "", -1, emptySet(),
                        "", "commander", 0, 0).single().id)
                    assertEquals("pit", dao.advanced("Spawning Pit", Criteria(), 0, context.cacheDir).single().id)
                    assertEquals("card", dao.find("drowned", 0).first().id)
                    assertEquals("card", dao.lookup("", "drowned")?.id)
                    assertEquals("theme", dao.lookup("theme", "drowned")?.id)
                    val names = listOf("drowned")
                    assertEquals("card", dao.facts(names).associateBy { it.normalized }["drowned"]?.id)
                    assertEquals("U", dao.metadata(names).associateBy { it.normalized }["drowned"]?.identity)
                }
            }
        } finally {
            db.close()
        }
    }
}
