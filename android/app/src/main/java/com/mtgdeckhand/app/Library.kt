package com.mtgdeckhand.app

import androidx.room.*
import kotlinx.coroutines.flow.Flow
import java.util.UUID

class RuleConverter {
    @TypeConverter fun lands(value:LandSettings?):String?=value?.let{com.google.gson.Gson().toJson(it)}
    @TypeConverter fun landOptions(json:String?):LandSettings?=json?.let{com.google.gson.Gson().fromJson(it,LandSettings::class.java)}
    @TypeConverter fun settings(value:BinderSettings?):String?=value?.let{com.google.gson.Gson().toJson(it)}
    @TypeConverter fun binder(json:String?):BinderSettings?=json?.let{com.google.gson.Gson().fromJson(it,BinderSettings::class.java)}
    @TypeConverter fun log(entries:List<Played>?):String?=entries?.let{com.google.gson.Gson().toJson(it)}
    @TypeConverter fun games(json:String?):List<Played>?=json?.let{com.google.gson.Gson().fromJson(it,Array<Played>::class.java).toList()}
    @TypeConverter fun encode(rules:Map<String,Boolean>?):String?=rules?.filterValues{it}?.keys?.sorted()?.joinToString(",")
    @TypeConverter fun decode(rules:String?):Map<String,Boolean>?=rules?.split(",")?.filter{it.isNotBlank()}?.associateWith{true}
}

@Entity(indices=[Index("deck")],foreignKeys=[ForeignKey(entity=Shelf::class,parentColumns=["id"],childColumns=["deck"],onDelete=ForeignKey.CASCADE)])
data class DeckChange(val deck:String,val ts:Long,val type:String,val name:String,val printing:String?,
    val undone:Boolean=false,val to:String?=null,@PrimaryKey(autoGenerate=true) val sequence:Long=0)

@Entity
@TypeConverters(RuleConverter::class)
data class Shelf(@PrimaryKey val id: String = UUID.randomUUID().toString(), val name: String,
    val format: String = "",
    @ColumnInfo(defaultValue="0") val fav:Boolean=false,
    @ColumnInfo(defaultValue="0") val virtual:Boolean=false,
    val houseRules:Map<String,Boolean>?=null,val description:String?=null,val playLog:List<Played>?=null,
    @ColumnInfo(defaultValue="0") val updatedAt:Long=0,val binderSettings:BinderSettings?=null,val coverId:String?=null,
    @ColumnInfo(defaultValue="0") val createdAt:Long=0, var bracket:Int?=null,val shareType:String?=null,val landSettings:LandSettings?=null) {
    @Ignore @JvmField var journal:List<DeckChange>?=null
    @Ignore @JvmField var companion:String?=null
    val deck get() = format.isNotBlank()
}
val unsorted = Shelf("unsorted","Unsorted")

data class PlayingDeck(val deck:String,val printing:String,val edition:String?,val foil:Boolean,val qty:Int)

@Entity(primaryKeys=["shelf","printing","section","foil","proxy"])
data class Copy @Ignore constructor(val shelf: String, val printing: String, val name: String,
    val section: String = "", val foil: Boolean = false, val proxy: Boolean = false,
    val qty: Int = 1,
    // Identical printings in different synced binders must remain distinct in All cards.
    @Ignore val record:String?=null) {
    constructor(shelf:String,printing:String,name:String,section:String,foil:Boolean,proxy:Boolean,qty:Int):
        this(shelf,printing,name,section,foil,proxy,qty,null)
    @ColumnInfo(defaultValue="0") var addedAt:Long=0
    @Ignore @JvmField var listIds:List<String>?=null
    @Ignore @JvmField var proxyQty:Int=0
    @Ignore @JvmField var wantedBy:List<String>?=null
    @Ignore @JvmField var edition:String?=null
    @Ignore @JvmField var expansion:String?=null
    @JvmField var eur:Double?=null
    @Ignore @JvmField var location:String?=null
    @Ignore @JvmField var inUse:Boolean=false
    @Ignore @JvmField var playedBy:List<PlayingDeck>?=null
    @Ignore @JvmField var separateQty:Int?=null
}

@Dao
abstract class Library {
    @Query("SELECT * FROM DeckChange WHERE deck=:id ORDER BY sequence DESC LIMIT 300")
    abstract fun journal(id:String):Flow<List<DeckChange>>
    @Insert protected abstract suspend fun logChange(entry:DeckChange)
    @Query("DELETE FROM DeckChange WHERE deck=:id AND sequence NOT IN (SELECT sequence FROM DeckChange WHERE deck=:id ORDER BY sequence DESC LIMIT 300)")
    protected abstract suspend fun trimLog(id:String)
    private suspend fun record(card:Copy,delta:Int){
        if(shelf(card.shelf)?.deck!=true)return
        val verb=if(delta>0)"Added" else "Removed"
        val where=if(card.section=="")"" else " · "+card.section
        logChange(DeckChange(card.shelf,System.currentTimeMillis(),"bulk","$verb ${kotlin.math.abs(delta)} × ${card.name}$where",card.printing))
        trimLog(card.shelf)
    }
    @Query("SELECT * FROM Shelf ORDER BY name COLLATE NOCASE")
    abstract fun shelves(): Flow<List<Shelf>>
    @Query("SELECT * FROM Copy") abstract suspend fun allCopies():List<Copy>
    @Query("SELECT * FROM Copy WHERE shelf IN (:ids) ORDER BY name COLLATE NOCASE")
    abstract fun cards(ids: List<String>): Flow<List<Copy>>
    @Query("SELECT shelf, SUM(qty) as total, COALESCE(MIN(CASE WHEN section='Commander' THEN printing END), MIN(printing)) as art FROM Copy GROUP BY shelf")
    abstract fun totals(): Flow<List<Total>>
    @Insert protected abstract suspend fun insertShelf(shelf:Shelf)
    suspend fun create(shelf:Shelf){
        val now=System.currentTimeMillis()
        insertShelf(shelf.copy(updatedAt=shelf.updatedAt.takeIf{it>0}?:now,createdAt=shelf.createdAt.takeIf{it>0}?:now))
    }
    @Query("UPDATE Shelf SET updatedAt=:now WHERE id=:id AND format!=''")
    protected abstract suspend fun touch(id:String,now:Long)
    @Query("SELECT * FROM Copy ORDER BY name COLLATE NOCASE")
    abstract fun libraryCards():Flow<List<Copy>>
    @Update protected abstract suspend fun updateShelf(shelf:Shelf)
    @Query("SELECT * FROM Copy WHERE shelf=:id") protected abstract suspend fun copies(id:String):List<Copy>
    @Query("SELECT * FROM Shelf WHERE id=:id") protected abstract suspend fun shelf(id:String):Shelf?
    @Transaction open suspend fun log(id:String,game:Played,remove:Boolean){
        val deck=requireNotNull(shelf(id))
        require(deck.deck)
        val entries=deck.playLog.orEmpty().changeGame(game,remove)
        updateShelf(deck.copy(playLog=entries,updatedAt=System.currentTimeMillis()))
    }
    @Transaction open suspend fun rename(shelf: Shelf) {
        if(shelf.virtual && this.shelf(shelf.id)?.virtual==false){
            val list=copies(shelf.id)
            empty(shelf.id)
            list.forEach{add(it.copy(proxy=true,foil=false))}
        }
        updateShelf(shelf.copy(updatedAt=System.currentTimeMillis()))
    }
    @Query("SELECT * FROM Shelf") protected abstract suspend fun allShelves():List<Shelf>
    @Transaction open suspend fun convertDeck(updated:Shelf,picks:Map<Copy,Int>){
        require(!updated.virtual && shelf(updated.id)?.virtual==true)
        val shelves=allShelves()
        val stock=allCopies().groupBy{it.shelf}
        val all=(shelves.filterNot{it.deck}.map{it.id}+unsorted.id).flatMap{stock[it].orEmpty()}
        val available=conversionChoices(updated.id,shelves,stock+("all" to all),false).associate{it.copy to it.spare}
        val slots=stock[updated.id].orEmpty().associateWith{it.qty}.toMutableMap()
        rename(updated)
        for((copy,qty) in picks){
            require(qty in 1..(available[copy]?:0))
            if(copy.shelf!=unsorted.id){
                check(adjust(copy.shelf,copy.printing,copy.section,copy.foil,copy.proxy,-qty)==1)
                add(copy.copy(shelf=unsorted.id,qty=qty).also{it.eur=copy.eur})
            }
            var need=qty
            for((slot,n) in slots){
                if(n==0 || inventoryName(slot.name)!=inventoryName(copy.name))continue
                val count=minOf(n,need)
                check(adjust(slot.shelf,slot.printing,slot.section,slot.foil,slot.proxy,-count)==1)
                add(slot.copy(printing=copy.printing,foil=copy.foil,proxy=false,qty=count).also{it.eur=copy.eur})
                slots[slot]=n-count
                need-=count
                if(need==0)break
            }
            require(need==0)
        }
        prune()
    }
    @Transaction open suspend fun duplicate(id:String,name:String) {
        val source=requireNotNull(shelf(id))
        require(source.deck && name.isNotBlank() && name.length<=99)
        val duplicate=source.copy(id=UUID.randomUUID().toString(),name=name.trim(),fav=false,
            playLog=null,createdAt=System.currentTimeMillis(),updatedAt=System.currentTimeMillis())
        insertShelf(duplicate)
        addBatch(copies(id).map{it.copy(shelf=duplicate.id)})
    }
    @Delete protected abstract suspend fun deleteShelf(shelf: Shelf)
    @Query("DELETE FROM Copy WHERE shelf=:id") protected abstract suspend fun empty(id: String)
    @Query("SELECT * FROM Shelf WHERE format='' ORDER BY name COLLATE NOCASE")
    protected abstract suspend fun binders():List<Shelf>

    @Transaction open suspend fun configureBinder(binder:Shelf,createNew:Boolean,facts:Map<String,OracleRow>){
        require(!binder.deck)
        if(createNew)create(binder) else rename(binder)
        val rules=binder.binderSettings?.rules ?: return
        if(!rules.active())return
        val shelves=binders()
        val byId=shelves.associateBy{it.id}
        for(card in allCopies()){
            if(card.shelf!=unsorted.id && card.shelf !in byId)continue
            val here=card.shelf==binder.id
            if(!here && byId[card.shelf]?.binderSettings?.rules?.active()==true)continue
            val row=facts[card.name.lowercase()]
            if(row==null && (rules.type.isNotEmpty() || rules.rarity.isNotEmpty() || rules.price!=null || rules.color.isNotEmpty()))continue
            if(here==rules.matches(card,row))continue
            val destination=if(here)shelves.destination(card,row) else binder.id
            adjust(card.shelf,card.printing,card.section,card.foil,card.proxy,-card.qty)
            add(card.copy(shelf=destination).also{it.addedAt=card.addedAt})
        }
        prune()
    }

    @Transaction open suspend fun delete(shelf: Shelf) {
        require(shelf != unsorted)
        if(!shelf.deck)copies(shelf.id).forEach{card->add(card.copy(shelf=unsorted.id).also{it.addedAt=card.addedAt})}
        empty(shelf.id)
        deleteShelf(shelf)
    }

    @Query("SELECT EXISTS(SELECT 1 FROM Shelf WHERE id=:id)")
    protected abstract suspend fun exists(id:String):Boolean
    @Insert(onConflict=OnConflictStrategy.IGNORE) protected abstract suspend fun insert(card: Copy):Long
    @Query("""UPDATE Copy SET qty=qty+:delta WHERE shelf=:id AND printing=:printing
        AND section=:section AND foil=:foil AND proxy=:proxy""")
    protected abstract suspend fun adjust(id:String, printing:String, section:String, foil:Boolean, proxy:Boolean, delta:Int):Int
    @Query("""UPDATE Copy SET eur=:eur WHERE shelf=:id AND printing=:printing
        AND section=:section AND foil=:foil AND proxy=:proxy""")
    protected abstract suspend fun setPrice(id:String, printing:String, section:String, foil:Boolean, proxy:Boolean, eur:Double)
    @Query("DELETE FROM Copy WHERE qty<=0") protected abstract suspend fun prune()
    @Transaction open suspend fun addBatch(cards:List<Copy>) {
        cards.forEach{add(it)}
    }
    @Transaction open suspend fun add(card: Copy) {
        require(card.qty>0 && (card.shelf==unsorted.id || exists(card.shelf)))
        val actual=if(shelf(card.shelf)?.virtual==true)card.copy(proxy=true,foil=false).also{if(!card.foil)it.eur=card.eur} else card
        if(actual.addedAt==0L)actual.addedAt=System.currentTimeMillis()
        if(insert(actual)==-1L) {
            adjust(actual.shelf,actual.printing,actual.section,actual.foil,actual.proxy,actual.qty)
            actual.eur?.let{setPrice(actual.shelf,actual.printing,actual.section,actual.foil,actual.proxy,it)}
        }
        record(actual,actual.qty)
        touch(card.shelf,System.currentTimeMillis())
    }
    @Transaction open suspend fun moveCollection(selection:List<Copy>,target:String){
        require(target==unsorted.id || shelf(target)?.deck==false)
        val moving=selection.filter{it.shelf!=target}
        if(moving.isEmpty())return
        removeCollection(moving)
        addBatch(moving.map{card->card.copy(shelf=target).apply{addedAt=card.addedAt}})
    }
    @Transaction open suspend fun removeCollection(selection:List<Copy>){
        require(selection.isNotEmpty())
        selection.groupBy{it.shelf}.forEach{(target,items)->
            require(target==unsorted.id || shelf(target)?.deck==false)
            val current=copies(target).toSet()
            require(items.distinct().size==items.size && items.all{it in current && it.qty>0})
            for(card in items)check(adjust(target,card.printing,card.section,card.foil,card.proxy,-card.qty)==1)
            touch(target,System.currentTimeMillis())
        }
        prune()
    }
    @Transaction open suspend fun subtract(card: Copy) {
        if(adjust(card.shelf,card.printing,card.section,card.foil,card.proxy,-1)>0)record(card,-1)
        prune()
        touch(card.shelf,System.currentTimeMillis())
    }
    @Transaction open suspend fun reclassify(card:Copy,updated:Copy) {
        if(updated.section!=card.section && updated.section in listOf("Commander","Companion")){
            val max=if(updated.section=="Companion")1 else 2
            require(copies(updated.shelf).filter{it.section==updated.section}.sumOf{it.qty}<max)
        }
        subtract(card)
        add(updated.copy(qty=1).also{it.eur=updated.eur})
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
                record(card,-card.qty)
                if(next!=null)add(next)
            }
        }
        prune()
        touch(target,System.currentTimeMillis())
    }
    @Query("DELETE FROM Scan WHERE id=:id") protected abstract suspend fun consume(id:Long):Int
    @Transaction open suspend fun move(scans: List<Scan>, target:Shelf, proxy:Boolean, foil:Boolean, destinations:Map<String,String> = emptyMap()) {
        scans.forEach {
            if(consume(it.id)==1) add(Copy(destinations[it.printing]?:target.id,it.printing,it.name,proxy=proxy && target.deck,foil=foil))
        }
    }
    @Transaction open suspend fun createFromScans(shelf:Shelf,scans:List<Scan>){
        require(shelf.deck && scans.isNotEmpty())
        create(shelf)
        scans.forEach {
            check(consume(it.id)==1)
            add(Copy(shelf.id,it.printing,it.name,proxy=shelf.virtual))
        }
    }
    @Transaction open suspend fun importBackup(batch: Batch) {
        batch.shelves.forEach { create(it) }
        batch.cards.forEach { add(it) }
    }
}

data class Total(val shelf:String,val total:Int,val art:String)
data class Batch(val shelves:List<Shelf>,val cards:List<Copy>)
