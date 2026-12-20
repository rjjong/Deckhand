package com.mtgdeckhand.app

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.google.gson.stream.JsonReader
import java.io.InputStream
import java.util.zip.GZIPInputStream

private val uuid = Regex("[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}",RegexOption.IGNORE_CASE)
private fun JsonObject.field(key:String) = get(key)?.takeIf { it.isJsonPrimitive }?.asString.orEmpty()
private fun JsonObject.array(key:String) = get(key)?.takeIf { it.isJsonArray }?.asJsonArray ?: com.google.gson.JsonArray()

// Skip unrelated local storage and the duplicate compact deck records in v2 backups.
fun readBackup(input:InputStream):Batch {
    val stream = input.buffered()
    stream.mark(2)
    val compressed = stream.read()==31 && stream.read()==139
    stream.reset()
    val data = if(compressed) GZIPInputStream(stream) else stream
    val shelves = mutableListOf<Shelf>()
    val copies = mutableListOf<Copy>()
    var valid = false
    fun card(c:JsonObject,s:Shelf,section:String="") {
        val name = c.field("name")
        require(name.isNotBlank())
        val id = uuid.matchEntire(c.field("id"))?.value ?: uuid.find(c.field("img"))?.value
            ?: uuid.find(c.get("image_uris")?.toString().orEmpty())?.value
            ?: "name:$name"
        copies.add(Copy(s.id,id,name,section,c.field("foil").toBoolean() || c.field("_foilPick").toBoolean(),
            s.deck && c.field("proxy").toBoolean(),if(s.deck) 1 else (c.field("qty").toIntOrNull() ?: 1).coerceIn(1,100000)))
    }
    JsonReader(data.reader().buffered()).use { reader ->
        reader.beginObject()
        while(reader.hasNext()) when(reader.nextName()) {
            "app" -> valid = reader.nextString()=="deckhand"
            "decks" -> {
                reader.beginArray()
                while(reader.hasNext()) {
                    val d = JsonParser.parseReader(reader).asJsonObject
                    val shelf = Shelf(name=d.field("name").ifBlank{"Imported deck"}, format=d.field("format").ifBlank{"Commander"})
                    shelves.add(shelf)
                    for(key in listOf("admiral","partner","companion"))
                        d.get(key)?.takeIf { it.isJsonObject }?.let { card(it.asJsonObject,shelf,if(key=="companion") "Companion" else "Commander") }
                    for((key,section) in listOf("cards" to "", "sideboard" to "Sideboard", "maybeboard" to "Maybeboard"))
                        d.array(key).forEach { card(it.asJsonObject,shelf,section) }
                }
                reader.endArray()
            }
            "ls" -> {
                reader.beginObject()
                while(reader.hasNext()) {
                    if(reader.nextName()!="admiral_app:collection") { reader.skipValue(); continue }
                    val collection=JsonParser.parseString(reader.nextString()).asJsonObject
                    val binders=collection.array("binders").associate {
                        val b=it.asJsonObject
                        b.field("id") to Shelf(name=b.field("name").ifBlank{"Imported binder"}).also(shelves::add)
                    }
                    val loose = Shelf(name="Imported unsorted")
                    collection.array("items").forEach {
                        val c=it.asJsonObject
                        val shelf=binders[c.field("binder")] ?: loose
                        if(shelf==loose && loose !in shelves) shelves.add(loose)
                        card(c,shelf)
                    }
                }
                reader.endObject()
            }
            else -> reader.skipValue()
        }
        reader.endObject()
    }
    require(valid && shelves.isNotEmpty())
    return Batch(shelves,copies)
}
