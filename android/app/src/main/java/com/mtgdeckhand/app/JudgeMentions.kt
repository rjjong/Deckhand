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
suspend fun mentionedCards(text:String,lookup:suspend (List<String>)->List<OracleRow>):List<OracleRow> {
    val names=mentionStart.findAll(text).map{match->
        val rest=text.substring(match.range.last+1).substringBefore('@').substringBefore('\n').take(151).lowercase()
        (1..minOf(150,rest.length)).reversed().filter{it==rest.length || !rest[it].isLetterOrDigit()}
            .map{rest.take(it).trimEnd()}.distinct()
    }.toList()
    if(names.isEmpty())return emptyList()
    val found=lookup(names.flatten().distinct()).associateBy{it.normalized}
    return names.mapNotNull{options->options.firstNotNullOfOrNull{found[it]}}.distinctBy{it.id}
}
