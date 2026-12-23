package com.mtgdeckhand.app

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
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
    @Update suspend fun correct(scan:Scan)
    @Delete suspend fun remove(scan: Scan)
    @Delete suspend fun consume(scans: List<Scan>)
    @Query("DELETE FROM Scan") suspend fun clear()
}

@Database(entities = [Scan::class, Shelf::class, Copy::class, DeckChange::class], version = 12,
    autoMigrations = [AutoMigration(from = 1, to = 2),AutoMigration(from = 2, to = 3),AutoMigration(from = 3, to = 4),AutoMigration(from = 4, to = 5),AutoMigration(from = 5, to = 6),AutoMigration(from = 6, to = 7),AutoMigration(from = 7, to = 8),AutoMigration(from = 8, to = 9),AutoMigration(from = 9, to = 10),AutoMigration(from = 10, to = 11),AutoMigration(from = 11, to = 12)])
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
    fun correct(scan:Scan) { viewModelScope.launch { history.correct(scan) } }
    fun remove(scan: Scan) { viewModelScope.launch { history.remove(scan) } }
    suspend fun consume(scans:List<Scan>) = history.consume(scans)
    fun clear() { viewModelScope.launch { history.clear() } }
    override fun onCleared() = db.close()
}
