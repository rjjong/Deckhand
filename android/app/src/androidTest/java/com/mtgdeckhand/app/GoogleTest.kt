package com.mtgdeckhand.app

import android.net.Uri
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class GoogleTest {
    @Test fun webRoutesAndBrowserExceptions(){
        val origin="https://mtgdeckhand.com"
        fun destination(path:String)=Uri.parse(origin+path).deckhandDestination()
        assertEquals("news",destination("").page)
        assertEquals("search",destination("/#search").page)
        assertEquals("decks",destination("/decks").page)
        assertEquals("wants",destination("/?go=wants").page)
        assertEquals("mage-aaaaaaaaaaaa",destination("/share?invite=mage-aaaaaaaaaaaa").shared?.substringAfter(":"))
        val deck="a".repeat(22)
        assertEquals(deck,destination("/?deck=s$deck").shared)
        assertEquals(deck,destination("/share?deck=s$deck&utm_campaign=test").shared)
        assertFalse(Uri.parse("https://mtgdeckhand.com.example.com").isDeckhandLink())
        assertFalse(Uri.parse("https://mtgdeckhand.com@example.com").isDeckhandLink())
        assertTrue(GoogleLogin.start().browserUri().browserOnly())
        for(path in listOf("/#account-verify=test","/#account-reset=test","/android/Deckhand.apk"))
            assertTrue(Uri.parse(origin+path).browserOnly())
    }
    @Test fun callbackRequiresMatchingAppStateAndExpires() {
        val store=WorkspaceStore(InstrumentationRegistry.getInstrumentation().targetContext)
        val flow=GoogleLogin.start()
        val code="a".repeat(64)
        val uri=Uri.parse("com.mtgdeckhand.app.preview://login/google?state=${flow.state}&code=$code")
        assertFalse(flow.browserUri().toString().contains(flow.verifier))
        store.beginGoogle(flow)
        try {
            assertEquals(flow,store.google())
            assertEquals(code,flow.code(uri))
            assertNull(GoogleLogin.start().code(uri))
            assertNull(flow.copy(created=0).code(uri))
            assertNull(flow.code(uri.buildUpon().authority("other").build()))
        } finally {store.endGoogle()}
        assertNull(store.google())
    }
}
