package com.mtgdeckhand.app

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.compose.runtime.*
import androidx.room.*
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch

@Entity
data class Scan(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val printing: String,
    val name: String,
    val score: Double,
    val inferenceMs: Long,
    val lookupMs: Long
)

@Dao
interface History {
    @Query("SELECT * FROM Scan ORDER BY id DESC")
    fun observe(): Flow<List<Scan>>
    @Insert suspend fun add(scan: Scan):Long
    @Insert suspend fun addPage(scans: List<Scan>):List<Long>
    @Update suspend fun correct(scan:Scan)
    @Query("""UPDATE Scan SET printing=:printing, score=:score, inferenceMs=:inferenceMs, lookupMs=:lookupMs
        WHERE id=:id AND printing=:original AND score<:score""")
    suspend fun improve(id:Long,original:String,printing:String,score:Double,inferenceMs:Long,lookupMs:Long):Int
    @Delete suspend fun remove(scan: Scan)
    @Delete suspend fun consume(scans: List<Scan>)
    @Query("DELETE FROM Scan") suspend fun clear()
}

@Database(entities = [Scan::class, Shelf::class, Copy::class, DeckChange::class], version = 13,
    autoMigrations = [AutoMigration(from = 1, to = 2),AutoMigration(from = 2, to = 3),AutoMigration(from = 3, to = 4),AutoMigration(from = 4, to = 5),AutoMigration(from = 5, to = 6),AutoMigration(from = 6, to = 7),AutoMigration(from = 7, to = 8),AutoMigration(from = 8, to = 9),AutoMigration(from = 9, to = 10),AutoMigration(from = 10, to = 11),AutoMigration(from = 11, to = 12),AutoMigration(from = 12, to = 13)])
abstract class ScannerDb : RoomDatabase() {
    abstract fun history(): History
    abstract fun library(): Library
}

class ScanModel(app: Application) : AndroidViewModel(app) {
    private val db = Room.databaseBuilder(app, ScannerDb::class.java, "scans.db").build()
    private val history = db.history()
    val scans = history.observe().stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())
    val library = db.library()
    val accepted = MutableSharedFlow<Scan>()
    fun save(scan: Scan, inserted:(Long)->Unit={}) {
        viewModelScope.launch {
            val id=history.add(scan)
            inserted(id)
            accepted.emit(scan.copy(id=id))
        }
    }
    fun savePage(scans:List<Scan>,done:(List<Long>?)->Unit) {
        viewModelScope.launch {
            // Room inserts the entire page atomically. History displays newest first.
            val ids=try { history.addPage(scans.reversed()).reversed() }
            catch(_:android.database.SQLException){null}
            done(ids)
        }
    }
    fun correct(scan:Scan) { viewModelScope.launch { history.correct(scan) } }
    fun improve(old:Scan,better:Scan,done:(Boolean)->Unit) {
        viewModelScope.launch {
            done(try {
                history.improve(old.id,old.printing,better.printing,better.score,better.inferenceMs,better.lookupMs)==1
            }catch(_:android.database.SQLException){false})
        }
    }
    fun remove(scan: Scan) { viewModelScope.launch { history.remove(scan) } }
    suspend fun consume(scans:List<Scan>) = history.consume(scans)
    fun clear() { viewModelScope.launch { history.clear() } }
    override fun onCleared() = db.close()
}

/** One page survives re-framing, temporarily lost tracks and a visit to history.
 * A different angle can suggest a different printing. Pair exact printings first,
 * then match on card name so a reappearing physical copy isn't added again. */
internal class BinderPage {
    private val saved=mutableStateListOf<Scan>()
    private val reviewed=mutableSetOf<Long>()
    val count get()=saved.size
    var writing by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set

    fun existing(scans:List<Scan>):List<Scan?> {
        val remaining=saved.toMutableList()
        fun take(predicate:(Scan)->Boolean):Scan? {
            val i=remaining.indexOfFirst(predicate)
            return if(i<0)null else remaining.removeAt(i)
        }
        val exact=scans.map{scan->take{it.printing==scan.printing}}
        return scans.mapIndexed{i,scan->exact[i]?:take{it.name==scan.name}}
    }

    fun add(scans:List<Scan>,unique:Boolean,seen:MutableSet<String>,
            insert:(List<Scan>,(List<Long>?)->Unit)->Unit,
            stored:(index:Int,id:Long)->Unit){
        if(writing || failed || scans.isEmpty())return
        val matched=existing(scans)
        val included=mutableSetOf<String>()
        val indexes=scans.indices.filter { i->
            val id=scans[i].printing
            matched[i]==null && (!unique || (id !in seen && included.add(id)))
        }
        if(indexes.isEmpty())return
        writing=true
        insert(indexes.map{scans[it]}){ids->
            failed=ids==null
            ids?.forEachIndexed{i,id->
                val index=indexes[i]
                val scan=scans[index]
                saved.add(scan.copy(id=id))
                seen.add(scan.printing)
                stored(index,id)
            }
            writing=false
        }
    }

    // Only improve unreviewed, unambiguous single copies. When two copies are
    // present, a tilt can put the other printing in the first one's position.
    fun improve(scans:List<Scan>,unique:Boolean,seen:MutableSet<String>,reliable:(Int)->Boolean,
                update:(Scan,Scan,(Boolean)->Unit)->Unit,stored:(Int,Long)->Unit){
        if(writing || failed)return
        val matched=existing(scans)
        for(i in scans.indices){
            val old=matched[i]?:continue
            val better=scans[i]
            if(old.id in reviewed || better.score<.76 || better.score-old.score<.07 || !reliable(i))continue
            if(saved.count{it.name==old.name}!=1 || scans.count{it.name==old.name}!=1)continue
            if(unique && old.printing!=better.printing && better.printing in seen)continue
            val corrected=better.copy(id=old.id)
            writing=true
            update(old,corrected){ok->
                if(ok){
                    saved[saved.indexOf(old)]=corrected
                    seen.add(corrected.printing)
                    stored(i,old.id)
                }else reviewed.add(old.id)
                writing=false
            }
            return
        }
    }

    fun review(id:Long)=reviewed.add(id)
    fun retry(){failed=false}
    fun next(){
        if(writing)return
        saved.clear()
        reviewed.clear()
    }
}
