package com.mtgdeckhand.app

import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue

private val mentionStart = Regex("""(?<![\w@])@""")

fun activeMention(field:TextFieldValue):String? {
    if(!field.selection.collapsed)return null
    val before=field.text.take(field.selection.start)
    val at=mentionStart.findAll(before).lastOrNull()?.range?.first ?: return null
    return before.substring(at+1).takeIf{it.length<=150 && '\n' !in it && '@' !in it && !it.endsWith(' ')}
}

fun insertMention(field:TextFieldValue,name:String):TextFieldValue {
    val fragment=activeMention(field) ?: return field
    val tail=field.text.drop(field.selection.start)
    val space=if(tail.isEmpty() || tail.first() !in " .,?!;:")" " else ""
    val prefix=field.text.take(field.selection.start-fragment.length)+name+space
    return TextFieldValue(prefix+tail,TextRange(prefix.length))
}

// Resolve typed or pasted names too. Recompute from the submitted text so edits cannot leave stale attachments.
suspend fun mentionedCards(text:String,lookup:suspend (List<String>)->List<OracleRow>):List<OracleRow> =
    cardMentions(text,lookup).map{it.card}.distinctBy{it.id}

internal data class CardMention(val start:Int,val end:Int,val card:OracleRow)

internal suspend fun cardMentions(text:String,lookup:suspend (List<String>)->List<OracleRow>):List<CardMention> {
    val names=mentionStart.findAll(text).associate{match->
        val rest=text.substring(match.range.last+1).substringBefore('@').substringBefore('\n').take(151).lowercase()
        match.range.first to (1..minOf(150,rest.length)).reversed().filter{it==rest.length || !rest[it].isLetterOrDigit()}
            .map{rest.take(it).trimEnd()}.distinct()
    }
    val found=names.values.flatten().distinct().chunked(500).flatMap{lookup(it)}.associateBy{it.normalized}
    return names.mapNotNull{(at,options)->
        options.firstNotNullOfOrNull{found[it]}?.let{CardMention(at,at+1+it.normalized.length,it)}
    }
}
