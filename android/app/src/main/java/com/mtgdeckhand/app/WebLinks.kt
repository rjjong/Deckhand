package com.mtgdeckhand.app

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri

internal val webHubPages=mapOf(
    "news" to "News","menu" to "Menu","settings" to "Settings","changelog" to "Version & changelog",
    "draft" to "Draft","drafttools" to "Draft","judge" to "Judge","aijudge" to "Judge",
    "lands" to "Lands","landcalculator" to "Lands","rules" to "Comprehensive rules",
    "formatrules" to "Format rules","formats" to "Format rules","banlists" to "Ban lists"
)
internal val accountLinkPages=setOf("playgroup","sharedwithme","trade","playing","wants")
internal data class LinkDestination(val page:String?=null,val shared:String?=null,val trade:String?=null)
internal fun Uri.isDeckhandLink()=scheme in listOf("https","http") && encodedAuthority.equals("mtgdeckhand.com",true)
internal fun Uri.browserOnly()=path.orEmpty().let{it.startsWith("/api/") || it.startsWith("/android/") ||
    it.startsWith("/.well-known/") || it.startsWith("/assets/")} ||
    fragment.orEmpty().startsWith("account-")

internal fun Uri.deckhandDestination():LinkDestination{
    require(isDeckhandLink())
    getQueryParameter("deck")?.takeIf{it.matches(Regex("s[a-zA-Z0-9_-]{22}"))}?.let{return LinkDestination(shared=it.drop(1))}
    getQueryParameter("invite")?.takeIf{it.matches(Regex("mage-[a-f0-9]{12}"))}?.let{return LinkDestination(shared="invite:$it")}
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
