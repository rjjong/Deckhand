package com.mtgdeckhand.app

import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.TextRange
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class JudgeMentionsTest {
    @Test fun caretAndSuffix(){
        val text="Can @lotus pe be tapped?"
        val field=TextFieldValue(text,TextRange(text.indexOf(" be")))
        assertEquals("lotus pe",activeMention(field))
        val filled=insertMention(field,"Lotus Petal")
        assertEquals("Can @Lotus Petal be tapped?",filled.text)
        assertEquals(16,filled.selection.start)
        assertNull(activeMention(TextFieldValue("a@b", TextRange(3))))
    }
    @Test fun longestNameAndEdits()=runBlocking{
        val rows=listOf("Shock","Shock Troops","Lotus Petal").map{OracleRow(it,it,it.lowercase(),"","","","")}
        suspend fun resolve(q:String)=mentionedCards(q){keys->rows.filter{it.normalized in keys}}.map{it.name}
        assertEquals(listOf("Shock Troops","Lotus Petal"),resolve("@shock troops, @Lotus Petal? @Shock Troops"))
        assertEquals(emptyList<String>(),resolve("@shockingly"))
    }
}
