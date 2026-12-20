package com.mtgdeckhand.app

import android.net.Uri
import java.security.MessageDigest
import java.security.SecureRandom

private fun ByteArray.hex() = joinToString("") { "%02x".format(it) }
private fun randomToken() = ByteArray(32).also { SecureRandom().nextBytes(it) }.hex()

data class GoogleLogin(val verifier:String, val state:String, val created:Long) {
    companion object {
        fun start() = GoogleLogin(randomToken(),randomToken(),System.currentTimeMillis())
    }
    fun browserUri():Uri {
        val challenge=MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()).hex()
        return Uri.parse("https://mtgdeckhand.com/api/google-login#android-$challenge-$state")
    }
    fun code(uri:Uri):String? {
        if(uri.scheme!="com.mtgdeckhand.app.preview" || uri.authority!="login" || uri.path!="/google") return null
        if(System.currentTimeMillis()-created !in 0L..420000L || uri.getQueryParameter("state")!=state) return null
        return uri.getQueryParameter("code")?.takeIf { it.matches(Regex("[a-f0-9]{64}")) }
    }
}
