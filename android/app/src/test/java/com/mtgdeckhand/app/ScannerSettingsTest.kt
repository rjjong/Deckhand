package com.mtgdeckhand.app

import com.google.gson.Gson
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test

class ScannerSettingsTest {
    @Test fun scannerSetCatalogIncludesSupplementalSetsAndSearchesByNameOrCode(){
        val sets=Gson().fromJson("""{"data":[
          {"name":"Core Set 2020 Promos","code":"PM20","icon_svg_uri":"https://svgs.scryfall.io/sets/m20.svg"},
          {"name":"Core Set 2020","code":"m20"},
          {"name":"The List","code":"plst"},
          {"name":"Duplicate","code":"pm20"},
          {"name":"Alchemy","code":"ymid","digital":true},
          {"name":"Invalid","code":"#bad"}
        ]}""",ScannerSetList::class.java).paperSets()
        assertEquals(listOf("m20","pm20","plst"),sets.map{it.code})
        assertEquals("https://svgs.scryfall.io/sets/m20.svg",sets[1].icon_svg_uri)
        assertEquals(2,sets.searchScannerSets(" M20 ").size)
        assertEquals("pm20",sets.searchScannerSets("PROMOS").single().code)
        assertEquals(sets,sets.searchScannerSets(""))
        assertTrue(sets.searchScannerSets("no such set").isEmpty())
    }

    @Test fun previousCheckboxMigratesWithoutResettingOtherSettings(){
        assertEquals(0,ScanOptions().nameCooldownMs)
        assertEquals(0,decodeScanOptions(null).nameCooldownMs)
        assertEquals(0,decodeScanOptions("""{"nameCooldown":false}""").nameCooldownMs)
        val old=decodeScanOptions("""{"nameCooldown":true,"vibrate":false,"interval":175}""")
        assertEquals(ScanOptions(nameCooldownMs=500,vibrate=false,interval=175),old)
        assertEquals(725,decodeScanOptions(Gson().toJson(old.copy(nameCooldownMs=725))).nameCooldownMs)
        assertEquals(0,decodeScanOptions("""{"nameCooldown":true,"nameCooldownMs":0}""").nameCooldownMs)
        assertEquals(0,decodeScanOptions("""{"nameCooldownMs":-5}""").nameCooldownMs)
        assertEquals(1000,decodeScanOptions("""{"nameCooldownMs":1210}""").nameCooldownMs)
    }

    @Test fun selectedDurationIsUsedForEveryPrinting(){
        var now=100L
        val off=ScanNameCooldown(0){now}
        repeat(3){assertEquals(0L,off.acceptOrWait("Forest"))}
        for(duration in listOf(25,325,750,1000)){
            val cooldown=ScanNameCooldown(duration){now}
            assertEquals(0L,cooldown.acceptOrWait("Forest"))
            assertEquals(duration.toLong(),cooldown.acceptOrWait("forest"))
            now+=duration-1
            assertEquals(1L,cooldown.acceptOrWait("  FOREST"))
            now++
            assertEquals(0L,cooldown.acceptOrWait("Forest"))
        }
    }

    @Test fun checkDoesNotDownloadAndClosingTheViewDoesNotCancelTransfer()=runBlocking{
        val commands=mutableListOf<Boolean>()
        val finish=CompletableDeferred<Unit>()
        val updates=ScannerCatalogUpdates(this){download,progress->
            commands.add(download)
            if(!download)null else {
                progress(42)
                finish.await()
                8L
            }
        }
        assertNull(updates.start(download=false).await())
        assertEquals(ScannerUpdate.Available,updates.state.value)
        assertEquals(listOf(false),commands)
        val install=updates.start(download=true)
        val screen=launch{install.await()}
        yield()
        assertEquals(ScannerUpdate.Downloading(42),updates.state.value)
        screen.cancelAndJoin()
        assertTrue(install.isActive)
        assertSame(install,updates.start(download=true))
        finish.complete(Unit)
        assertEquals(8L,install.await())
        assertEquals(ScannerUpdate.Current,updates.state.value)
        assertEquals(listOf(false,true),commands)
    }

    @Test fun firstUseReusesAnInFlightCheckIfTheCatalogIsCurrent()=runBlocking{
        val commands=mutableListOf<Boolean>()
        val current=CompletableDeferred<Long>()
        val updates=ScannerCatalogUpdates(this){download,_->
            commands.add(download)
            current.await()
        }
        updates.start(download=false)
        yield()
        assertEquals(ScannerUpdate.Checking,updates.state.value)
        val scanner=updates.start(download=true)
        current.complete(42L)
        assertEquals(42L,scanner.await())
        assertEquals(listOf(false),commands)
        assertEquals(ScannerUpdate.Current,updates.state.value)
    }

    @Test fun aFailedUpdateCanBeRetried()=runBlocking{
        val owner=CoroutineScope(SupervisorJob()+Dispatchers.Unconfined)
        try{
            var attempts=0
            val updates=ScannerCatalogUpdates(owner){_,_->
                if(++attempts==1)throw java.io.IOException()
                4L
            }
            assertTrue(runCatching{updates.start(download=true).await()}.isFailure)
            assertEquals(ScannerUpdate.Failed,updates.state.value)
            assertEquals(4L,updates.start(download=true).await())
            assertEquals(ScannerUpdate.Current,updates.state.value)
        }finally{owner.cancel()}
    }
}
