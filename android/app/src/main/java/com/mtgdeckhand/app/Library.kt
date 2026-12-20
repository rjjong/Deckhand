package com.mtgdeckhand.app

import androidx.room.*
import kotlinx.coroutines.flow.Flow
import java.util.UUID

@Entity
data class Shelf(@PrimaryKey val id: String = UUID.randomUUID().toString(), val name: String,
    val format: String = "") {
    @Ignore @JvmField var houseRules:Map<String,Boolean>?=null
    val deck get() = format.isNotBlank()
}
val unsorted = Shelf("unsorted","Unsorted")

@Entity(primaryKeys=["shelf","printing","section","foil","proxy"])
data class Copy(val shelf: String, val printing: String, val name: String,
    val section: String = "", val foil: Boolean = false, val proxy: Boolean = false,
    val qty: Int = 1) {
    @Ignore @JvmField var record:String?=null
    @Ignore @JvmField var eur:Double?=null
    @Ignore @JvmField var location:String?=null
    @Ignore @JvmField var inUse:Boolean=false
}

@Dao
abstract class Library {
    @Query("SELECT * FROM Shelf ORDER BY name COLLATE NOCASE")
    abstract fun shelves(): Flow<List<Shelf>>
    @Query("SELECT * FROM Copy WHERE shelf IN (:ids) ORDER BY name COLLATE NOCASE")
    abstract fun cards(ids: List<String>): Flow<List<Copy>>
    @Query("SELECT shelf, SUM(qty) as total, MIN(printing) as art FROM Copy GROUP BY shelf")
    abstract fun totals(): Flow<List<Total>>
    @Insert abstract suspend fun create(shelf: Shelf)
    @Update abstract suspend fun rename(shelf: Shelf)
    @Delete protected abstract suspend fun deleteShelf(shelf: Shelf)
    @Query("DELETE FROM Copy WHERE shelf=:id") protected abstract suspend fun empty(id: String)
    @Transaction open suspend fun delete(shelf: Shelf) {
        require(shelf != unsorted)
        empty(shelf.id)
        deleteShelf(shelf)
    }

    @Query("SELECT EXISTS(SELECT 1 FROM Shelf WHERE id=:id)")
    protected abstract suspend fun exists(id:String):Boolean
    @Insert(onConflict=OnConflictStrategy.IGNORE) protected abstract suspend fun insert(card: Copy):Long
    @Query("""UPDATE Copy SET qty=qty+:delta WHERE shelf=:id AND printing=:printing
        AND section=:section AND foil=:foil AND proxy=:proxy""")
    protected abstract suspend fun adjust(id:String, printing:String, section:String, foil:Boolean, proxy:Boolean, delta:Int):Int
    @Query("DELETE FROM Copy WHERE qty<=0") protected abstract suspend fun prune()
    @Transaction open suspend fun add(card: Copy) {
        require(card.qty>0 && (card.shelf==unsorted.id || exists(card.shelf)))
        if(insert(card)==-1L) adjust(card.shelf,card.printing,card.section,card.foil,card.proxy,card.qty)
    }
    @Transaction open suspend fun subtract(card: Copy) {
        adjust(card.shelf,card.printing,card.section,card.foil,card.proxy,-1)
        prune()
    }
    @Transaction open suspend fun reclassify(card:Copy,updated:Copy) {
        subtract(card)
        add(updated.copy(qty=1))
    }
    @Query("DELETE FROM Scan WHERE id=:id") protected abstract suspend fun consume(id:Long):Int
    @Transaction open suspend fun move(scans: List<Scan>, target:Shelf, proxy:Boolean, foil:Boolean) {
        scans.forEach {
            if(consume(it.id)==1) add(Copy(target.id,it.printing,it.name,proxy=proxy && target.deck,foil=foil))
        }
    }
    @Transaction open suspend fun importBackup(batch: Batch) {
        batch.shelves.forEach { create(it) }
        batch.cards.forEach { add(it) }
    }
}

data class Total(val shelf:String,val total:Int,val art:String)
data class Batch(val shelves:List<Shelf>,val cards:List<Copy>)
