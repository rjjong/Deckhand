package com.mtgdeckhand.app

import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID

class AccountQueueTest {
    @Test fun deletePreviewsImmediatelyAndRestoresOnConflict()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val deck=Shelf("deck:sample","Sample","modern")
        val state=Snapshot(10,listOf(deck),listOf(Copy(deck.id,"test","Island"),Copy("all","test","Island")))
        val writing=CompletableDeferred<Unit>()
        val proceed=CompletableDeferred<Unit>()
        var attempts=0
        try{
            withTimeout(15000){
                withContext(Dispatchers.Main){
                    val model=AccountModel(app,{Session(owner,"test","","")}){_,data->
                        if(data["op"]=="read")state else {
                            writing.complete(Unit)
                            proceed.await()
                            if(attempts++==0)throw stale()
                            Snapshot(11,emptyList(),state.cards!!.takeLast(1))
                        }
                    }
                    while(!model.active || model.busy)delay(10)
                    model.delete(deck)
                    assertTrue(model.displaySnapshot.shelves!!.isEmpty())
                    assertEquals("all",model.displaySnapshot.cards!!.single().shelf)
                    assertEquals(deck,model.snapshot.shelves!!.single())
                    writing.await()
                    assertEquals(0L,model.lastEditSyncedAt)
                    val saved=withContext(Dispatchers.IO){store.load(owner)}
                    assertEquals(model.pending.single().token,saved.changes.single().token)
                    assertTrue(saved.preview().shelves!!.isEmpty())
                    proceed.complete(Unit)
                    while(model.busy)delay(10)
                    assertTrue(model.conflict.isNotEmpty())
                    assertEquals(deck,model.displaySnapshot.shelves!!.single())
                    assertEquals(0L,model.lastEditSyncedAt)
                    model.resolve(true)
                    while(model.busy)delay(10)
                    assertTrue(model.pending.isEmpty())
                    assertTrue(model.snapshot.shelves!!.isEmpty())
                    assertTrue(model.lastEditSyncedAt>0L)
                }
            }
        }finally{proceed.complete(Unit);store.erase(owner)}
    }

    @Test fun idleDnsFailureRetriesWithoutReportingOrBlockingEdits()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val state=Snapshot(508,emptyList(),emptyList())
        val reports=java.util.concurrent.CopyOnWriteArrayList<SyncDiagnostic>()
        val operations=mutableListOf<String>()
        store.save(owner,Workspace(state))
        try {
            withTimeout(15000){withContext(Dispatchers.Main){
                val model=AccountModel(app,{Session(owner,"test","","")},reportRequest={_,body->
                    reports.add(body);202
                }){_,data->
                    operations.add(data["op"].toString().trim('"'))
                    if(operations.size==1)throw java.net.UnknownHostException()
                    state.copy(rev=509)
                }
                while(!model.active || model.busy)delay(10)
                assertTrue(model.offline)
                assertEquals(508L,model.snapshot.rev)
                model.create(Shelf(name="Deck",format="modern"))
                while(model.busy)delay(10)
                assertEquals(1,model.pending.size)
                while(model.offline || model.busy)delay(10)
                assertEquals(listOf("read","create"),operations)
                assertTrue(model.pending.isEmpty())
                assertEquals(509L,model.snapshot.rev)
                assertTrue(reports.isEmpty())
            }}
        }finally{store.erase(owner)}
    }

    @Test fun repeatedDnsFailureStillReportsAndLaterRefreshRecovers()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val state=Snapshot(508,emptyList(),emptyList())
        store.save(owner,Workspace(state))
        val delivered=CompletableDeferred<SyncDiagnostic>()
        var attempts=0
        try {
            withTimeout(15000){withContext(Dispatchers.Main){
                val model=AccountModel(app,{Session(owner,"test","","")},reportRequest={_,body->
                    delivered.complete(body);202
                }){_,data->
                    assertEquals("read",data["op"])
                    if(++attempts<=2)throw java.net.UnknownHostException()
                    state.copy(rev=509)
                }
                val report=delivered.await()
                assertEquals(2,attempts)
                assertTrue(model.offline)
                assertEquals("network",report.reason)
                assertEquals("UnknownHostException",report.type)
                assertEquals(508L,report.revision)
                assertEquals(0,report.pending)
                model.refresh()
                while(model.busy)delay(10)
                assertFalse(model.offline)
                assertEquals(509L,model.snapshot.rev)
            }}
        }finally{store.erase(owner)}
    }

    @Test fun failedDiagnosticsSurviveRestartWithoutBlockingLibrarySync()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val session=Session(owner,"secret@example.test","cookie_private","csrf_private")
        val store=WorkspaceStore(app)
        val started=CompletableDeferred<SyncDiagnostic>()
        val delivered=CompletableDeferred<SyncDiagnostic>()
        val release=CompletableDeferred<Unit>()
        try {
            withTimeout(15000){withContext(Dispatchers.Main){
                val first=AccountModel(app,{session},reportRequest={_,body->
                    started.complete(body)
                    release.await()
                    503
                }){_,_->throw java.io.IOException("secret@example.test private deck /path/token")}
                val body=started.await()
                while(first.busy)delay(10)
                assertTrue(first.offline)
                assertEquals("read",body.stage)
                assertEquals("network",body.reason)
                assertTrue(body.trace.contains("Account.kt:"))
                assertFalse(com.google.gson.Gson().toJson(body).contains("private"))
                assertFalse(body.trace.contains("secret"))
                release.complete(Unit)
                val restored=AccountModel(app,{session},reportRequest={_,next->
                    delivered.complete(next);202
                }){_,_->Snapshot(1,emptyList(),emptyList())}
                assertEquals(body,delivered.await())
                while(restored.busy)delay(10)
                assertEquals(1L,restored.snapshot.rev)
                assertFalse(restored.offline)
            }}
        }finally{release.complete(Unit);store.erase(owner)}
    }

    @Test fun additionsDuringRefreshAreQueuedAndRebasedInOrder()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val deck=Shelf("deck:first","First","commander")
        val binder=Shelf("binder:red","Red")
        var state=Snapshot(10,listOf(deck,binder),emptyList(),wantLists=listOf(WantList("test","Test")))
        store.save(owner,Workspace(state))
        val reading=CompletableDeferred<Unit>()
        val go=CompletableDeferred<Unit>()
        val calls=mutableListOf<String>()
        val tokens=mutableSetOf<Any?>()
        try {
            withTimeout(15000){
                withContext(Dispatchers.Main){
                    val model=AccountModel(app,{Session(owner,"test","","")}){_,data->
                        if(data["op"]=="read"){
                            reading.complete(Unit)
                            go.await()
                        }else{
                            assertEquals(state.rev,data["rev"])
                            assertTrue(tokens.add(data["requestId"]))
                            calls.add((data["target"] ?: data["listId"]).toString().trim('"'))
                        }
                        state=state.copy(rev=state.rev+1)
                        state
                    }
                    reading.await()
                    model.add(binder,listOf(scan.printing),false,false,emptyList())
                    model.addWants(listOf(Copy("",scan.printing,"Sample")),"test")
                    model.add(deck,listOf(scan.printing),false,false,emptyList())
                    assertEquals(3,model.pending.size)
                    go.complete(Unit)
                    while(model.busy)delay(10)
                    assertEquals(listOf(binder.id,"test",deck.id),calls)
                    assertTrue(model.pending.isEmpty())
                    assertTrue(model.conflict.isEmpty())
                }
                assertEquals(Workspace(state),store.load(owner))
            }
        }finally{go.complete(Unit);store.erase(owner)}
    }

    @Test fun incompleteSaveResponseCannotConsumeScans()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val state=Snapshot(10,emptyList(),emptyList())
        val tokens=mutableListOf<Any?>()
        var consumed=0
        try{
            withTimeout(15000){
                withContext(Dispatchers.Main){
                    val model=AccountModel(app,{Session(owner,"test","","")}){_,data->
                        if(data["op"]=="read")state else {
                            tokens.add(data["requestId"])
                            if(tokens.size==1)Snapshot(11,null,null) else state.copy(rev=11)
                        }
                    }
                    model.consume={consumed+=it.size}
                    while(!model.active || model.busy)delay(10)
                    model.createFromScans(Shelf(name="New",format="commander"),listOf(scan))
                    while(model.busy)delay(10)
                    assertEquals(0,consumed)
                    assertEquals(listOf(scan),model.pending.single().scans)
                    model.refresh()
                    while(model.busy)delay(10)
                    assertEquals(1,consumed)
                    assertEquals(2,tokens.size)
                    assertEquals(tokens.first(),tokens.last())
                }
            }
        }finally{store.erase(owner)}
    }

    @Test fun interruptedDeckTransferKeepsReceiptAndPausedChangeAcrossRestart()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val held=PendingEdit("Old edit","""{"op":"edit","target":"deck:first"}""",emptyList())
        val state=Snapshot(10,emptyList(),emptyList())
        val saved=Workspace(state,listOf(held),"Review old edit")
        store.save(owner,saved)
        val tokens=mutableListOf<Any?>()
        val consumed=mutableListOf<Long>()
        try {
            withTimeout(15000){
                for(restart in listOf(false,true))withContext(Dispatchers.Main){
                    val model=AccountModel(app,{Session(owner,"test","","")}){_,data->
                        if(data["op"]=="read")state else {
                            tokens.add(data["requestId"])
                            if(!restart)throw java.io.IOException()
                            state.copy(rev=11)
                        }
                    }
                    model.consume={items->consumed.addAll(items.map{it.id})}
                    while(!model.active || model.busy)delay(10)
                    if(!restart){
                        model.createFromScans(Shelf(name="New",format="commander"),listOf(scan))
                        while(model.busy)delay(10)
                        assertTrue(model.offline)
                        assertTrue(consumed.isEmpty())
                    }
                }
                assertEquals(2,tokens.size)
                assertEquals(tokens.first(),tokens.last())
                assertEquals(listOf(scan.id),consumed)
                assertEquals(saved.copy(snapshot=state.copy(rev=11)),store.load(owner))
            }
        }finally{store.erase(owner)}
    }

    private val scan=Scan(77,"0000419b-0bba-4488-8f7a-6194544ce91e","Island",.94,10,30)
    private fun stale()=retrofit2.HttpException(retrofit2.Response.error<Snapshot>(
        409,okhttp3.ResponseBody.create(null,"refresh")))

    @Test fun scansAndNewDeckPreserveUnrelatedReview()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val first=Shelf("deck:first","First","commander")
        val second=Shelf("deck:second","Second","commander")
        var state=Snapshot(10,listOf(first),emptyList())
        val held=PendingEdit("Old edit","""{"op":"edit","target":"deck:first"}""",emptyList())
        val why="Check this change"
        store.save(owner,Workspace(state,listOf(held),why))
        val ops=mutableListOf<String>()
        val consumed=mutableListOf<Long>()
        try {
            withTimeout(15000){
                withContext(Dispatchers.Main){
                    val model=AccountModel(app,{Session(owner,"test","","")}){_,data->
                        if(data["op"]!="read"){
                            val op=data["op"].toString().trim('"')
                            ops.add(op)
                            assertNotEquals(held.token,data["requestId"])
                            if(op=="import"){
                                assertEquals("\"commander\"",data["format"].toString())
                                assertEquals("[\"\"]",data["boards"].toString())
                            }
                            if(op=="add")assertEquals("\"deck:second\"",data["target"].toString())
                            state=state.copy(rev=state.rev+1,shelves=listOf(first,second))
                        }
                        state
                    }
                    model.consume={items->consumed.addAll(items.map{it.id})}
                    suspend fun ready(){while(!model.active || model.busy)delay(10)}
                    ready()
                    model.createFromScans(second.copy(format="Commander"),listOf(scan))
                    ready()
                    model.add(second,listOf(scan.printing),false,false,listOf(scan.copy(id=78)))
                    ready()
                    model.create(Shelf(name="Third",format="Commander"))
                    ready()
                    model.add(first,listOf(scan.printing),false,false,listOf(scan.copy(id=79)))
                    assertTrue(model.reviewRequested)
                    assertEquals(listOf("import","add","create"),ops)
                    assertEquals(listOf(77L,78L),consumed)
                    assertEquals(why,model.conflict)
                    assertEquals(held,model.pending.single())
                }
                assertEquals(Workspace(state,listOf(held),why),store.load(owner))
            }
        }finally{store.erase(owner)}
    }

    @Test fun staleScanRetriesOnlyForUnchangedDeck()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        for(changed in listOf(false,true)){
            val owner=UUID.randomUUID().toString()
            val store=WorkspaceStore(app)
            val deck=Shelf("deck:test","Test","commander")
            var state=Snapshot(10,listOf(deck),emptyList())
            store.save(owner,Workspace(state))
            val attempts=mutableListOf<Any?>()
            val reports=java.util.concurrent.CopyOnWriteArrayList<SyncDiagnostic>()
            var consumed=0
            try{
                withTimeout(15000){
                    withContext(Dispatchers.Main){
                        val model=AccountModel(app,{Session(owner,"test","","")},reportRequest={_,body->
                            reports.add(body);202
                        }){_,data->
                            if(data["op"]!="read"){
                                attempts.add(data["requestId"])
                                if(attempts.size==1){
                                    state=state.copy(rev=11,shelves=listOf(deck.copy(virtual=changed)))
                                    throw stale()
                                }
                                assertEquals(11L,data["rev"])
                                state=state.copy(rev=12)
                            }
                            state
                        }
                        model.consume={consumed+=it.size}
                        while(!model.active || model.busy)delay(10)
                        model.add(deck,listOf(scan.printing),false,false,listOf(scan))
                        while(model.busy)delay(10)
                        assertEquals(if(changed)1 else 2,attempts.size)
                        assertEquals(1,attempts.distinct().size)
                        assertEquals(changed,model.conflict.isNotEmpty())
                        if(changed){
                            while(reports.isEmpty())delay(10)
                            assertEquals(409,reports.single().status)
                            assertEquals("add",reports.single().operation)
                            assertEquals("conflict",reports.single().reason)
                            assertEquals(1,reports.single().pending)
                            assertTrue(model.reviewRequested)
                            model.resolve(false)
                            while(model.busy)delay(10)
                        } else assertTrue(reports.isEmpty())
                        assertTrue(model.pending.isEmpty())
                        assertEquals(if(changed)0 else 1,consumed)
                    }
                }
            }finally{store.erase(owner)}
        }
    }

    @Test fun retrySavedLandProxySelectionAfterServerFix()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val deck=Shelf("deck:test","Test","commander")
        val land=Copy(deck.id,"test","Forest",qty=3)
        val before=Snapshot(10,listOf(deck),listOf(land))
        val after=before.copy(rev=11,cards=listOf(land.copy(proxy=true)))
        val payload=com.google.gson.Gson().toJson(mapOf("op" to "bulk","target" to deck.id,
            "action" to "Proxies","selection" to listOf(land)))
        val edit=PendingEdit("Proxies",payload,emptyList())
        val saved=Workspace(before,listOf(edit),"Basic lands aren't tracked in binders.")
        store.save(owner,saved)
        var attempts=0
        try {
            withTimeout(15000){
                withContext(Dispatchers.Main){
                    val model=AccountModel(app,{Session(owner,"test","","")}){_,data->
                        if(data["op"]=="read")before else {
                            attempts++
                            assertEquals(edit.token,data["requestId"])
                            assertEquals(10L,data["rev"])
                            after
                        }
                    }
                    while(!model.active || model.busy)delay(10)
                    assertEquals(0,attempts)
                    assertTrue(model.pending.single().reviewMessage(model.conflict).contains("Apply change"))
                    model.resolve(true)
                    while(model.busy)delay(10)
                    assertEquals(1,attempts)
                    assertTrue(model.conflict.isEmpty())
                    assertTrue(model.pending.isEmpty())
                    assertEquals(after,model.displaySnapshot)
                }
                assertEquals(Workspace(after),store.load(owner))
            }
        }finally{store.erase(owner)}
    }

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
                        com.google.gson.Gson().fromJson("""{"rev":10,"journalMetadata":true,"cards":[],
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

    @Test fun upgradeRefreshesPlacementAndBinderEditsKeepOriginalRecordAndShelf()=runBlocking {
        val app=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as android.app.Application
        val owner=UUID.randomUUID().toString()
        val store=WorkspaceStore(app)
        val binder=Shelf("binder:mono","Monocolor")
        val deck=Shelf("deck:a","Vampires","commander")
        val card=Copy(binder.id,"p1","Bloodghast",record="collection-item:mono").apply{inUse=true}
        val slot=Copy(deck.id,"p2",card.name)
        val playing=card.copy(shelf="playing")
        val old=Snapshot(10,listOf(binder,deck),listOf(card,card.copy(shelf="all"),slot,playing),
            games=emptyList(),bracketMetadata=true,binderMetadata=true,coverMetadata=true,journalMetadata=true,
            landMetadata=true,shareMetadata=true,wantsMetadata=true,wantLists=emptyList())
        store.save(owner,Workspace(old))
        val requests=mutableListOf<com.google.gson.JsonObject>()
        try{
            withTimeout(15000){withContext(Dispatchers.Main){
                val model=AccountModel(app,{Session(owner,"test","","")}){_,data->
                    requests.add(com.google.gson.Gson().toJsonTree(data).asJsonObject)
                    val allocated=playing.copy().apply{
                        separateQty=1
                        playedBy=listOf(PlayingDeck(deck.id,"p2","ima #82",false,1))
                    }
                    old.copy(rev=if(data["op"]=="read")10L else (data["rev"] as Long)+1,
                        cards=old.cards!!.dropLast(1)+allocated,placementMetadata=true)
                }
                while(!model.active || model.busy)delay(10)
                assertEquals(-1L,requests.single()["rev"].asLong)
                assertEquals(2,model.snapshot.cardLocations(card.name).sumOf{it.qty})
                assertEquals("ima #82",model.snapshot.cardLocations(card.name).last().edition)
                model.refresh()
                while(model.busy)delay(10)
                assertEquals(10L,requests.last()["rev"].asLong)
                for(updated in listOf(card.copy(foil=true),card.copy(printing="p3",foil=true))){
                    model.edit(card,0,updated)
                    while(model.busy)delay(10)
                    val body=requests.last()
                    assertEquals("edit",body["op"].asString)
                    assertEquals(card.record,body["target"].asString)
                    assertEquals(binder.id,body["card"].asJsonObject["shelf"].asString)
                    assertEquals("p1",body["card"].asJsonObject["printing"].asString)
                    assertEquals(if(updated.printing==card.printing)"foil" else "printing",body["field"].asString)
                    assertEquals(if(updated.printing==card.printing)"true" else "p3",body["value"].asString)
                    assertTrue(body["foil"].asBoolean)
                    assertTrue(model.pending.isEmpty())
                }
            }}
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
                    model.rename(deck.copy(fav=true,name="Renamed"))
                    assertEquals("Renamed",model.displaySnapshot.shelves!!.single().name)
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
            store.erase(owner)
        }
    }
}
