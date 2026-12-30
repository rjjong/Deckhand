package com.mtgdeckhand.app

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext

internal val webHubPages=mapOf(
    "news" to "News","menu" to "Menu","settings" to "Settings","changelog" to "Version & changelog",
    "draft" to "Draft","drafttools" to "Draft","judge" to "Judge","aijudge" to "Judge",
    "lands" to "Lands","landcalculator" to "Lands","rules" to "Comprehensive rules",
    "formatrules" to "Format rules","formats" to "Format rules","banlists" to "Ban lists"
)
internal val accountLinkPages=setOf("playgroup","sharedwithme","trade","playing","wants")
internal data class LinkDestination(val page:String?=null,val shared:String?=null,val trade:String?=null,val importText:String?=null)
private val storedDeckCode=Regex("s[A-Za-z0-9_-]{22}")
private val localInviteId=Regex("mage-[a-f0-9]{12}")
private val peerInviteId=Regex("[a-fA-F0-9]{16}@deckhand")
internal fun String.isPlaygroupInvite()=matches(localInviteId) || matches(peerInviteId)

internal fun peerShareUrl(code:String?):String? {
    val origin="https://deckhand.stefvandervelden.workers.dev"
    return when {
        code==null -> null
        code.matches(localInviteId) -> "$origin/d/$code"
        code.matches(storedDeckCode) -> "$origin/?ds=$code"
        else -> null
    }
}

@Composable
internal fun PeerShareButton(code:String?,modifier:Modifier=Modifier) {
    val url=peerShareUrl(code) ?: return
    val context=LocalContext.current
    OutlinedButton(modifier=modifier,onClick={
        try { context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(url))) }
        catch(_:ActivityNotFoundException) {
            android.widget.Toast.makeText(context,"No browser available.",android.widget.Toast.LENGTH_SHORT).show()
        }
    }) { Text("Open in Deckhand") }
}
internal fun Uri.isDeckhandLink()=scheme in listOf("https","http") && encodedAuthority.equals("mtgdeckhand.com",true)
internal fun Uri.browserOnly()=path.orEmpty().let{it.startsWith("/api/") || it.startsWith("/android/") ||
    it.startsWith("/.well-known/") || it.startsWith("/assets/")} ||
    fragment.orEmpty().startsWith("account-")

internal fun Uri.deckhandDestination():LinkDestination{
    require(isDeckhandLink())
    Regex("/g/draft-([A-HJ-NP-Z2-9]{8})").matchEntire(encodedPath.orEmpty())?.let{
        return LinkDestination(page="limited:"+it.groupValues[1])
    }
    // Compare decoded keys too so duplicate/ambiguous share targets never choose a user.
    val targets=encodedQuery.orEmpty().split('&').map{Uri.decode(it.substringBefore('='))}
        .filter{it=="invite" || it=="deck" || it=="share_text" || it=="event"}
    when(targets.singleOrNull()){
        "event" -> if(path.isNullOrEmpty() || path=="/")
            getQueryParameter("event")?.takeIf{it.matches(Regex("[A-HJ-NP-Z2-9]{8}"))}
                ?.let{return LinkDestination(page="limited:"+it)}
        "deck" -> getQueryParameter("deck")?.takeIf{it.matches(storedDeckCode)}
            ?.let{return LinkDestination(shared=it.drop(1))}
        "invite" -> getQueryParameter("invite")?.takeIf{it.isPlaygroupInvite()}
            ?.let{return LinkDestination(shared="invite:${it.lowercase()}")}
        "share_text" -> if(path.isNullOrEmpty() || path=="/")
            getQueryParameter("share_text")?.takeIf{it.isNotBlank() && it.length<=65536 && '\u0000' !in it}
                ?.let{return LinkDestination(page="decks",importText=it)}
    }
    getQueryParameter("commentEvent")?.takeIf{it.matches(Regex("[a-f0-9]{24}"))}?.let{return LinkDestination(shared="comment:$it")}
    getQueryParameter("tradeRequest")?.takeIf{it.matches(Regex("[a-f0-9-]{36}"))}?.let{return LinkDestination(trade=it)}
    val route=getQueryParameter("go")?:fragment?.takeIf{it.isNotBlank()}?:pathSegments.firstOrNull().orEmpty()
    return LinkDestination(page=route.trim('/').substringBefore('?').lowercase().replace("-","").ifEmpty{"news"})
}

// Resolve a generic HTTPS link first. Never send a login or recovery link back to Deckhand.
internal fun Context.openDeckhandBrowser(uri:Uri){
    require(uri.isDeckhandLink() && uri.scheme=="https" && uri.browserOnly())
    val generic=Intent(Intent.ACTION_VIEW,Uri.parse("https://example.invalid/")).addCategory(Intent.CATEGORY_BROWSABLE)
    val browsers=packageManager.queryIntentActivities(generic,PackageManager.MATCH_DEFAULT_ONLY or PackageManager.GET_RESOLVED_FILTER)
        .filter{it.filter?.countDataAuthorities()==0}.map{it.activityInfo.packageName}.distinct().filter{it!=packageName}
    val preferred=generic.resolveActivity(packageManager)?.packageName
    fun open(pkg:String)=Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(pkg)
    val target=when{
        browsers.isEmpty()->throw ActivityNotFoundException("No browser installed")
        preferred!=null && preferred in browsers->open(preferred)
        browsers.size==1->open(browsers.first())
        else->Intent.createChooser(open(browsers.first()),"Open in browser")
            .putExtra(Intent.EXTRA_INITIAL_INTENTS,browsers.drop(1).map(::open).toTypedArray())
    }
    startActivity(target.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}
