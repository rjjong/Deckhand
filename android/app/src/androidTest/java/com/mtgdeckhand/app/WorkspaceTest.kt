package com.mtgdeckhand.app

import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID

class WorkspaceTest {
    @Test fun queuedEditAndPrintingIdentitySurviveReopenAndStayAccountScoped() {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val owner=UUID.randomUUID().toString()
        val file=java.io.File(ctx.noBackupFilesDir,"workspace-data-$owner")
        try {
            val card=Copy("all","test","Private card name").apply { record="collection-item:123" }
            val change=PendingEdit("Add copy","{}",emptyList())
            val before=Workspace(Snapshot(7,emptyList(),listOf(card)), listOf(change))
            WorkspaceStore(ctx).save(owner,before)
            assertFalse(file.readBytes().toString(Charsets.UTF_8).contains(card.name))
            val store=WorkspaceStore(ctx)
            val restored=store.load(owner)
            assertEquals(before,restored)
            assertEquals(card.record,restored.snapshot.cards!!.single().record)
            assertTrue(store.load(UUID.randomUUID().toString()).changes.isEmpty())
        } finally {file.delete()}
    }
}
