package com.mtgdeckhand.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import com.google.gson.Gson
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.KeyStore
import java.util.UUID
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class Session(val owner:String,val email:String,val cookie:String,val csrf:String,val username:String?=null)
data class PendingEdit(val label:String,val payload:String,val scans:List<Scan>,
    val token:String=UUID.randomUUID().toString(),val preview:DeckPreview?=null,
    // An independent deck creation or scan can finish before a paused edit.
    // Restore the original review even after restarting the app offline.
    val reviewAfter:String?=null) {
    private fun fields()=com.google.gson.JsonParser.parseString(payload).asJsonObject
    fun targetId()=fields()["target"]?.asString
    fun independentDeckWrite():Boolean {
        val data=fields()
        return when(data["op"]?.asString){
            "create" -> !data["format"]?.asString.isNullOrBlank()
            "import" -> scans.isNotEmpty()
            "add" -> scans.isNotEmpty() && data["target"]?.asString?.startsWith("deck:")==true
            else -> false
        }
    }
    // Only rebase additions. Never replay a removal, an acquisition of a proxy,
    // or an edit to a copy against a library the player hasn't reviewed.
    fun canRetryAfter(before:Snapshot,after:Snapshot):Boolean {
        val data=fields()
        val op=data["op"]?.asString
        if(op=="create" || op=="import")return independentDeckWrite()
        if(before.cards==null || after.cards==null || before.shelves==null || after.shelves==null)return false
        if(op=="want" && data["remove"]?.asBoolean!=true && !data.has("newListName")){
            val list=data["listId"]?.asString
            if(list!=null){
                val old=before.wantLists?.find{it.id==list} ?: return false
                if(old!=after.wantLists?.find{it.id==list})return false
            }
            val names=data["cards"]?.asJsonArray?.map{it.asJsonObject["name"].asString.lowercase()}?.toSet()
                ?: setOf(data["name"]?.asString?.lowercase() ?: return false)
            fun affected(cards:List<Copy>)=cards.filter{it.shelf=="wants" && it.name.lowercase() in names}
                .associateBy({it.name.lowercase()},{Triple(it,it.listIds,it.proxyQty)})
            return affected(before.cards)==affected(after.cards)
        }
        if(op!="add" || data["acquire"]?.asBoolean==true)return false
        val id=targetId() ?: return false
        if(id=="unsorted"){
            // Unsorted can automatically route to a binder.
            if(before.shelves.filterNot{it.deck}!=after.shelves.filterNot{it.deck})return false
        }else{
            val target=before.shelves.find{it.id==id} ?: return false
            if(after.shelves.find{it.id==id}!=target)return false
        }
        val ids=data["ids"]?.asJsonArray?.map{it.asString}?.toSet() ?: return false
        fun affected(cards:List<Copy>)=cards.filter{it.shelf==id ||
            (it.printing in ids && (it.shelf=="all" || it.shelf=="playing"))}
        return affected(before.cards)==affected(after.cards)
    }
}
data class Workspace(val snapshot:Snapshot=Snapshot(-1,null,null),
    val changes:List<PendingEdit> = emptyList(),val conflict:String="")

// A small pending queue can change many times between server responses. Only
// apply it to the revision it was saved against, including after a restart.
private data class PendingChanges(val rev:Long,val changes:List<PendingEdit>,val conflict:String)

class WorkspaceStore(context:Context) {
    private val dir=context.noBackupFilesDir
    private val gson=Gson()
    private val alias="deckhand-account-v1"
    private val key:SecretKey by lazy {
        val store=KeyStore.getInstance("AndroidKeyStore").apply {load(null)}
        store.getKey(alias,null) as? SecretKey ?: KeyGenerator.getInstance("AES","AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    }
    private fun file(name:String):AtomicFile {
        require(name.matches(Regex("[A-Za-z0-9_-]+")))
        return AtomicFile(File(dir,"workspace-$name"))
    }
    private fun <T> read(name:String,type:Class<T>):T? {
        val source=file(name)

        val bytes=try { source.readFully() } catch(_:java.io.FileNotFoundException) { return null }
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,key,GCMParameterSpec(128,bytes,0,12))
        cipher.updateAAD(name.toByteArray())
        val plain=cipher.doFinal(bytes,12,bytes.size-12)
        return GZIPInputStream(plain.inputStream()).bufferedReader().use { gson.fromJson(it,type) }
    }
    private fun write(name:String,data:Any) {
        val bytes=ByteArrayOutputStream()
        GZIPOutputStream(bytes).bufferedWriter().use { gson.toJson(data,it) }
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,key)
        cipher.updateAAD(name.toByteArray())
        val encrypted=cipher.doFinal(bytes.toByteArray())
        val dest=file(name)
        val out=dest.startWrite()
        try {
            out.write(cipher.iv)
            out.write(encrypted)
            dest.finishWrite(out)
        } catch(e:Exception) {
            dest.failWrite(out)
            throw e
        }
    }
    fun beginGoogle(flow:GoogleLogin)=write("google",flow)
    fun google()=read("google",GoogleLogin::class.java)
    fun endGoogle()=file("google").delete()
    fun session()=read("session",Session::class.java)
    fun signIn(s:Session)=write("session",s)
    fun erase(owner:String){
        file("pending-$owner").delete()
        file("data-$owner").delete()
    }
    fun signOut()=file("session").delete()
    fun load(owner:String):Workspace {
        val base=read("data-$owner",Workspace::class.java) ?: Workspace()
        val pending=read("pending-$owner",PendingChanges::class.java) ?: return base
        return if(pending.rev==base.snapshot.rev)base.copy(changes=pending.changes,conflict=pending.conflict) else base
    }
    fun savePending(owner:String,data:Workspace)=write("pending-$owner",
        PendingChanges(data.snapshot.rev,data.changes,data.conflict))
    fun save(owner:String,data:Workspace){
        // Commit the new revision and remaining edits together before retiring
        // the old queue. A crash between these writes leaves a stale revision.
        write("data-$owner",data)
        file("pending-$owner").delete()
    }
}
