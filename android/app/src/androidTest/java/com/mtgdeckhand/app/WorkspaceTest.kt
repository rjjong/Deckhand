package com.mtgdeckhand.app

import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID

class WorkspaceTest {
    @Test fun queuedChangesAvoidRewritingTheLibraryAndExpireOnAcknowledgement() {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(ctx)
        val base=java.io.File(ctx.noBackupFilesDir,"workspace-data-$owner")
        val queue=java.io.File(ctx.noBackupFilesDir,"workspace-pending-$owner")
        val cards=List(5000){Copy("all","printing-$it","Card $it")}
        val before=Workspace(Snapshot(7,emptyList(),cards))
        val pending=before.copy(changes=listOf(PendingEdit("Add copy","{}",emptyList())))
        val after=Workspace(before.snapshot.copy(rev=8))
        try{
            val full=kotlin.system.measureTimeMillis{store.save(owner,before)}
            val original=base.readBytes()
            val edit=kotlin.system.measureTimeMillis{store.savePending(owner,pending)}
            val queued=queue.readBytes()
            android.util.Log.i("WorkspaceTest","5000 cards: checkpoint ${original.size} bytes / $full ms, pending ${queued.size} bytes / $edit ms")
            assertTrue(queued.size<original.size)
            assertArrayEquals(original,base.readBytes())
            assertEquals(pending,WorkspaceStore(ctx).load(owner))
            store.save(owner,after)
            assertFalse(queue.exists())
            // Simulate process death after the checkpoint but before queue cleanup.
            queue.writeBytes(queued)
            assertEquals(after,WorkspaceStore(ctx).load(owner))
        }finally{store.erase(owner)}
        assertFalse(queue.exists())
        assertFalse(base.exists())
    }

    @Test fun queuedEditAndPrintingIdentitySurviveReopenAndStayAccountScoped() {
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val owner=UUID.randomUUID().toString()
        val file=java.io.File(ctx.noBackupFilesDir,"workspace-data-$owner")
        try {
            val card=Copy("all","test","Private card name",record="collection-item:123")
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
