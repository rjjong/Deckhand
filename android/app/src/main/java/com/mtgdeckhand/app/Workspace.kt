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
    val token:String=UUID.randomUUID().toString(),val preview:DeckPreview?=null)
data class Workspace(val snapshot:Snapshot=Snapshot(-1,null,null),
    val changes:List<PendingEdit> = emptyList(),val conflict:String="")

// One atomic checkpoint per account keeps the acknowledged revision and remaining edits together.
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
    fun erase(owner:String)=file("data-$owner").delete()
    fun signOut()=file("session").delete()
    fun load(owner:String)=read("data-$owner",Workspace::class.java) ?: Workspace()
    fun save(owner:String,data:Workspace)=write("data-$owner",data)
}
