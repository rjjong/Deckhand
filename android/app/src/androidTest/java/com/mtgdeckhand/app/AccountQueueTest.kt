package com.mtgdeckhand.app

import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID

class AccountQueueTest {
    @Test fun upgradeRefreshesJournalWithoutRevisionChange()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val old=Snapshot(10,listOf(Shelf("deck:1","Test","commander")),emptyList(),
            games=emptyList(),bracketMetadata=true,binderMetadata=true,coverMetadata=true)
        store.save(owner,Workspace(old))
        try{
            withTimeout(10000){
                withContext(Dispatchers.Main){
                    val model=AccountModel(app,{Session(owner,"test","","")}){_,data->
                        assertEquals(-1L,data["rev"])
                        com.google.gson.Gson().fromJson("""{"rev":10,"journalMetadata":true,
                            "shelves":[{"id":"deck:1","name":"Test","format":"commander",
                            "journal":[{"deck":"deck:1","type":"add","name":"Plains","ts":1234}]}]}""",Snapshot::class.java)
                    }
                    while(!model.active || model.busy)delay(10)
                    assertEquals("Plains",model.displaySnapshot.shelves!!.single().journal!!.single().name)
                }
                assertEquals("Plains",store.load(owner).snapshot.shelves!!.single().journal!!.single().name)
            }
        }finally{store.erase(owner)}
    }

    @Test fun rapidEditsDuringDelayedReadAndWrite()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val deck=Shelf("deck:test","Test","commander")
        val card=Copy(deck.id,"test","Forest")
        var state=Snapshot(10,listOf(deck),listOf(card))
        val reading=CompletableDeferred<Unit>()
        val writing=CompletableDeferred<Unit>()
        val allowRead=CompletableDeferred<Unit>()
        val allowWrite=CompletableDeferred<Unit>()
        val tokens=mutableSetOf<String>()
        store.save(owner,Workspace(state))
        try {
            withTimeout(15000){
                withContext(Dispatchers.Main){
                    val model=AccountModel(app,{Session(owner,"test","","")}){_,data->
                        if(data["op"]=="read"){
                            reading.complete(Unit)
                            allowRead.await()
                        }else{
                            writing.complete(Unit)
                            allowWrite.await()
                            assertEquals(state.rev,data["rev"])
                            assertTrue(tokens.add(data["requestId"] as String))
                            val count=state.cards!!.single().qty
                            state=if(data.containsKey("fav"))state.copy(rev=state.rev+1,shelves=listOf(deck.copy(fav=true)))
                                else state.copy(rev=state.rev+1,cards=listOf(card.copy(qty=count+data["delta"].toString().toInt())))
                        }
                        state
                    }
                    reading.await()
                    model.rename(deck.copy(fav=true))
                    assertTrue(model.displaySnapshot.shelves!!.single().fav)
                    allowRead.complete(Unit)
                    writing.await()
                    listOf(1,1,-1,1).forEach{model.edit(card,it)}
                    assertEquals(3,model.displaySnapshot.cards!!.single().qty)
                    assertEquals(5,model.pending.size)
                    assertEquals(10L,model.snapshot.rev)
                    allowWrite.complete(Unit)
                    while(model.busy)delay(10)
                    assertEquals(5,tokens.size)
                    assertTrue(model.pending.isEmpty())
                    assertEquals(3,model.snapshot.cards!!.single().qty)
                }
                assertEquals(Workspace(state),store.load(owner))
            }
        }finally{
            allowRead.complete(Unit)
            allowWrite.complete(Unit)
            java.io.File(app.noBackupFilesDir,"workspace-data-$owner").delete()
        }
    }
}
