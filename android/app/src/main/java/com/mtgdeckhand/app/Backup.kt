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
            s.deck && (s.virtual || c.field("proxy").toBoolean()),if(s.deck) 1 else (c.field("qty").toIntOrNull() ?: 1).coerceIn(1,100000)))
    }
    JsonReader(data.reader().buffered()).use { reader ->
        reader.beginObject()
        while(reader.hasNext()) when(reader.nextName()) {
            "app" -> valid = reader.nextString()=="deckhand"
            "androidLibraryV1" -> {
                val batch=restoreLibrary(com.google.gson.Gson().fromJson(reader,Batch::class.java))
                shelves.addAll(batch.shelves)
                copies.addAll(batch.cards)
            }
            "decks" -> {
                reader.beginArray()
                while(reader.hasNext()) {
                    val d = JsonParser.parseReader(reader).asJsonObject
                    val shelf = Shelf(name=d.field("name").ifBlank{"Imported deck"}, format=d.field("format").ifBlank{"Commander"},
                        virtual=d.field("virtual").toBoolean(),fav=d.field("fav").toBoolean(),
                        bracket=d.field("bracket").toIntOrNull()?.takeIf{it in 1..5},description=d.field("description").take(10000),
                        coverId=uuid.find(d.get("coverArt")?.toString().orEmpty())?.value,
                        houseRules=d.get("houseRules")?.takeIf{it.isJsonObject}?.asJsonObject?.entrySet()
                            ?.filter{it.value.isJsonPrimitive && it.value.asBoolean}?.associate{it.key to true})
                    shelves.add(shelf)
                    for(key in listOf("admiral","partner","companion"))
                        d.get(key)?.takeIf { it.isJsonObject }?.let { card(it.asJsonObject,shelf,if(key=="companion") "Companion" else "Commander") }
                    var companion=d.field("companion")
                    for((key,section) in listOf("cards" to "", "sideboard" to "Sideboard", "maybeboard" to "Maybeboard"))
                        d.array(key).forEach {
                            if(section=="Maybeboard" && companion.isNotBlank() && companion==it.asJsonObject.field("name")){
                                card(it.asJsonObject,shelf,"Companion")
                                companion=""
                            }else card(it.asJsonObject,shelf,section)
                        }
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
        require(reader.peek()==com.google.gson.stream.JsonToken.END_DOCUMENT)
    }
    require(valid && shelves.isNotEmpty())
    return Batch(shelves,copies)
}

// A portable library copy excludes cookies, record keys, edits and account data.
// Import allocates fresh shelf IDs so a restore never replaces existing decks.
private fun writePayload(output:java.io.OutputStream,shelves:List<Shelf>,copies:List<Copy>,cloud:Boolean){
    val ids=shelves.map{it.id}.toSet()
    val cards=copies.mapNotNull{card->
        when {
            card.shelf in ids -> card.copy(record=null)
            cloud && card.shelf=="all" && card.location !in ids ->card.copy(shelf="unsorted",record=null)
            !cloud && card.shelf=="unsorted" ->card.copy()
            else->null
        }
    }
    require(shelves.isNotEmpty() || cards.isNotEmpty())
    output.bufferedWriter().use{
        com.google.gson.Gson().toJson(mapOf("app" to "deckhand","androidLibraryV1" to Batch(shelves,cards)),it)
    }
}

private fun restoreLibrary(source:Batch):Batch{
    val map=source.shelves.associate{old->
        require(old.name.isNotBlank() && old.name.length<=300 && old.id!="unsorted")
        old.id to old.copy(id=java.util.UUID.randomUUID().toString())
    }
    require(map.size==source.shelves.size)
    val loose=Shelf(name="Imported unsorted")
    val shelves=map.values.toMutableList()
    val cards=source.cards.map{card->
        require(card.name.isNotBlank() && card.qty in 1..100000 && card.printing.isNotBlank())
        val shelf=if(card.shelf=="unsorted")loose else map.getValue(card.shelf)
        if(shelf==loose && loose !in shelves)shelves.add(loose)
        card.copy(shelf=shelf.id)
    }
    return Batch(shelves,cards)
}

// Portable v1 format: magic, random salt, GCM nonce, authenticated gzip payload.
private val magic="DHBAK01".toByteArray(Charsets.US_ASCII)
private fun backupKey(password:CharArray,salt:ByteArray):javax.crypto.SecretKey{
    val spec=javax.crypto.spec.PBEKeySpec(password,salt,600_000,256)
    return try{
        val key=javax.crypto.SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec)
        javax.crypto.spec.SecretKeySpec(key.encoded,"AES")
    }finally{spec.clearPassword()}
}

internal fun writeLibrary(out:java.io.OutputStream,shelves:List<Shelf>,copies:List<Copy>,cloud:Boolean){
    writePayload(java.util.zip.GZIPOutputStream(out),shelves,copies,cloud)
}

internal fun isLegacyEncrypted(input:InputStream):Boolean =
    magic.all { input.read()==it.toInt() }

internal fun readLibrary(input:InputStream,password:CharArray):Batch{
    val source=java.io.DataInputStream(input.buffered())
    fun take(n:Int)=ByteArray(n).also{source.readFully(it)}
    require(take(magic.size).contentEquals(magic))
    val salt=take(16)
    val nonce=take(12)
    val cipher=javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(javax.crypto.Cipher.DECRYPT_MODE,backupKey(password,salt),javax.crypto.spec.GCMParameterSpec(128,nonce))
    cipher.updateAAD(magic)
    val data=java.io.ByteArrayOutputStream()
    val buffer=ByteArray(16384)
    while(true){
        val n=source.read(buffer)
        if(n<0)break
        require(data.size()+n<=64*1024*1024)
        data.write(buffer,0,n)
    }
    // Authenticate the entire file before decompressing or presenting any records.
    return readBackup(cipher.doFinal(data.toByteArray()).inputStream())
}
