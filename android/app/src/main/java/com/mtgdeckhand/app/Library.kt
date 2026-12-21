package com.mtgdeckhand.app

import androidx.room.*
import kotlinx.coroutines.flow.Flow
import java.util.UUID

class RuleConverter {
    @TypeConverter fun log(entries:List<Played>?):String?=entries?.let{com.google.gson.Gson().toJson(it)}
    @TypeConverter fun games(json:String?):List<Played>?=json?.let{com.google.gson.Gson().fromJson(it,Array<Played>::class.java).toList()}
    @TypeConverter fun encode(rules:Map<String,Boolean>?):String?=rules?.filterValues{it}?.keys?.sorted()?.joinToString(",")
    @TypeConverter fun decode(rules:String?):Map<String,Boolean>?=rules?.split(",")?.filter{it.isNotBlank()}?.associateWith{true}
}

@Entity
@TypeConverters(RuleConverter::class)
data class Shelf(@PrimaryKey val id: String = UUID.randomUUID().toString(), val name: String,
    val format: String = "",
    @ColumnInfo(defaultValue="0") val fav:Boolean=false,
    @ColumnInfo(defaultValue="0") val virtual:Boolean=false,
    val houseRules:Map<String,Boolean>?=null,val description:String?=null,val playLog:List<Played>?=null) {
    @Ignore @JvmField var companion:String?=null
    val deck get() = format.isNotBlank()
}
val unsorted = Shelf("unsorted","Unsorted")

@Entity(primaryKeys=["shelf","printing","section","foil","proxy"])
data class Copy(val shelf: String, val printing: String, val name: String,
    val section: String = "", val foil: Boolean = false, val proxy: Boolean = false,
    val qty: Int = 1) {
    @Ignore @JvmField var wantedBy:List<String>?=null
    @Ignore @JvmField var record:String?=null
    @Ignore @JvmField var edition:String?=null
    @Ignore @JvmField var eur:Double?=null
    @Ignore @JvmField var location:String?=null
    @Ignore @JvmField var inUse:Boolean=false
}

@Dao
abstract class Library {
    @Query("SELECT * FROM Shelf ORDER BY name COLLATE NOCASE")
    abstract fun shelves(): Flow<List<Shelf>>
    @Query("SELECT * FROM Copy") abstract suspend fun allCopies():List<Copy>
    @Query("SELECT * FROM Copy WHERE shelf IN (:ids) ORDER BY name COLLATE NOCASE")
    abstract fun cards(ids: List<String>): Flow<List<Copy>>
    @Query("SELECT shelf, SUM(qty) as total, MIN(printing) as art FROM Copy GROUP BY shelf")
    abstract fun totals(): Flow<List<Total>>
    @Insert abstract suspend fun create(shelf: Shelf)
    @Update protected abstract suspend fun updateShelf(shelf:Shelf)
    @Query("SELECT * FROM Copy WHERE shelf=:id") protected abstract suspend fun copies(id:String):List<Copy>
    @Query("SELECT * FROM Shelf WHERE id=:id") protected abstract suspend fun shelf(id:String):Shelf?
    @Transaction open suspend fun rename(shelf: Shelf) {
        if(shelf.virtual && this.shelf(shelf.id)?.virtual==false){
            val list=copies(shelf.id)
            empty(shelf.id)
            list.forEach{add(it.copy(proxy=true,foil=false))}
        }
        updateShelf(shelf)
    }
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
    @Transaction open suspend fun addBatch(cards:List<Copy>) {
        cards.forEach{add(it)}
    }
    @Transaction open suspend fun add(card: Copy) {
        require(card.qty>0 && (card.shelf==unsorted.id || exists(card.shelf)))
        val actual=if(shelf(card.shelf)?.virtual==true)card.copy(proxy=true,foil=false) else card
        if(insert(actual)==-1L) adjust(actual.shelf,actual.printing,actual.section,actual.foil,actual.proxy,actual.qty)
    }
    @Transaction open suspend fun subtract(card: Copy) {
        adjust(card.shelf,card.printing,card.section,card.foil,card.proxy,-1)
        prune()
    }
    @Transaction open suspend fun reclassify(card:Copy,updated:Copy) {
        if(updated.section!=card.section && updated.section in listOf("Commander","Companion")){
            val max=if(updated.section=="Companion")1 else 2
            require(copies(updated.shelf).filter{it.section==updated.section}.sumOf{it.qty}<max)
        }
        subtract(card)
        add(updated.copy(qty=1))
    }
    @Transaction open suspend fun bulk(target:String,selection:List<Copy>,action:String) {
        require(shelf(target)?.deck==true && selection.isNotEmpty())
        val current=copies(target).toSet()
        require(selection.all{it in current} && selection.distinct().size==selection.size)
        selection.forEach{card->
            val next=when(action){
                "Remove"->null
                "Proxies"->card.copy(proxy=true,foil=false)
                "Main"->card.copy(section="")
                "Sideboard","Maybeboard"->card.copy(section=action)
                else->error("Unsupported action")
            }
            if(next!=card){
                adjust(target,card.printing,card.section,card.foil,card.proxy,-card.qty)
                if(next!=null)add(next)
            }
        }
        prune()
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
