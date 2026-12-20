package com.mtgdeckhand.app

import android.net.Uri
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test

class GoogleTest {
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
