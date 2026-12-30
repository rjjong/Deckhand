package com.mtgdeckhand.app

import android.app.Application
import androidx.compose.runtime.*
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.room.*
import com.google.gson.Gson
import kotlinx.coroutines.*
import okhttp3.OkHttpClient
import okhttp3.Request
import java.security.DigestInputStream
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPInputStream

@Entity
data class OracleRow(@PrimaryKey val id:String, val name:String,val normalized:String,
    val type:String,val rules:String,val edition:String,val number:String,
    val mv:Double?=null, val identity:String?=null, val mana:String?=null,
    val commander:String?=null,val legality:String?=null,val rarity:String?=null,
    val produces:String?=null,val layout:String?=null,val oracleId:String?=null,val eur:Double?=null,val foilEur:Double?=null,
    val power:String?=null,val toughness:String?=null,val loyalty:String?=null,val artist:String?=null,
    val flavor:String?=null,val setCode:String?=null,val colors:String?=null,val keywords:String?=null)
@Entity
data class Edition(@PrimaryKey val key:Int=1,val digest:String,val count:Int,val built:String)

data class InspirationHit(val id:String,val name:String,val identity:String?)
data class SearchHit(val id:String,val oracleId:String?)
// The catalog stores Commander separately and l/r for legal/restricted in the other formats.
private const val PLAYABLE = "(commander='legal' OR legality GLOB '*[lr]*')"
// A Jumpstart front card or a playtest card can have the same name as a playable card.
private const val NAME_RANK = "CASE WHEN layout='front_card' THEN 0 WHEN $PLAYABLE THEN 2 ELSE 1 END"
// Exclude Un-set printings even when they have tournament-legal rules text.
internal const val SEARCH_LEGAL = """$PLAYABLE
    AND lower(coalesce(setCode,'')) NOT IN ('ugl','unh','ust','und','unf','punf','sunf')
    AND lower(edition) NOT IN ('unglued','unhinged','unstable','unsanctioned','unfinity','unfinity sticker sheets')"""

@Dao
interface OracleDao {
    @Query("SELECT id FROM OracleRow WHERE setCode=:code COLLATE NOCASE AND type NOT LIKE '%Land%' ORDER BY length(number),number LIMIT 1")
    suspend fun limitedArtwork(code:String):String?
    @RawQuery suspend fun filteredIds(query:androidx.sqlite.db.SupportSQLiteQuery):List<SearchHit>
    @Query("SELECT * FROM OracleRow WHERE id IN (:ids)") suspend fun byIds(ids:List<String>):List<OracleRow>
    @Query("SELECT * FROM OracleRow WHERE (:slot=0 AND commander='banned') OR (:slot>0 AND substr(legality,:slot,1) IN ('b','r')) ORDER BY normalized")
    fun banned(slot:Int):kotlinx.coroutines.flow.Flow<List<OracleRow>>
    @Query("SELECT * FROM OracleRow WHERE commander='legal' AND ($SEARCH_LEGAL) AND id!=:previous ORDER BY RANDOM() LIMIT 1")
    suspend fun random(previous:String):OracleRow?
    @Query("SELECT * FROM Edition WHERE `key`=1") suspend fun version():Edition?
    @Query("""SELECT * FROM OracleRow WHERE instr(normalized,:text)>0
        ORDER BY normalized=:text DESC, instr(normalized,:text), normalized, $NAME_RANK DESC LIMIT 61 OFFSET :offset""")
    suspend fun find(text:String,offset:Int):List<OracleRow>
    @Query("""SELECT id,name,identity FROM OracleRow WHERE instr(normalized,:text)>0 AND commander='legal'
        AND (:leaders=0 OR (instr(type,'Legendary')>0 AND instr(type,'Creature')>0)
             OR instr(lower(rules),'can be your commander')>0)
        ORDER BY normalized=:text DESC, instr(normalized,:text), normalized""")
    suspend fun inspiration(text:String,leaders:Boolean):List<InspirationHit>
    @Query("""SELECT * FROM OracleRow WHERE instr(normalized,:text)>0
        AND (:hideIllegal=0 OR ($SEARCH_LEGAL))
        AND (:kind='Any' OR instr(type,:kind)>0)
        AND (:color='' OR (:color='C' AND identity='') OR instr(identity,:color)>0)
        AND (:cost=-1 OR mv=:cost OR (:cost=7 AND mv>=7))
        AND (:anyRarity OR rarity IN (:rarities))
        AND (:rules='' OR instr(lower(rules),:rules)>0)
        AND (:format='' OR (:format='commander' AND commander='legal')
            OR (:slot>0 AND substr(legality,:slot,1) IN ('l','r')))
        ORDER BY normalized=:text DESC, instr(normalized,:text), normalized LIMIT 61 OFFSET :offset""")
    suspend fun browse(text:String,kind:String,color:String,cost:Int,rarities:Set<String>,rules:String,format:String,slot:Int,offset:Int,
                       hideIllegal:Boolean=true,anyRarity:Boolean=rarities.isEmpty()):List<OracleRow>
    @Query("SELECT * FROM OracleRow WHERE id=:id OR normalized=:name ORDER BY id=:id DESC, $NAME_RANK DESC LIMIT 1")
    suspend fun lookupExact(id:String,name:String):OracleRow?
    // Batch consumers use associateBy(normalized), so the preferred row goes last.
    @Query("SELECT normalized,identity,eur,foilEur FROM OracleRow WHERE normalized IN (:names) ORDER BY $NAME_RANK") suspend fun exactMetadata(names:List<String>):List<PriceIdentity>
    @Query("SELECT * FROM OracleRow WHERE normalized IN (:names) ORDER BY $NAME_RANK") suspend fun exactFacts(names:List<String>):List<OracleRow>
    @Query("SELECT EXISTS(SELECT 1 FROM OracleRow WHERE eur IS NOT NULL)") suspend fun priced():Boolean
    @Query("SELECT count(*) FROM OracleRow WHERE oracleId IS NOT NULL") suspend fun enriched():Int
    @Insert suspend fun insert(rows:List<OracleRow>)
    @Insert(onConflict=OnConflictStrategy.REPLACE) suspend fun setVersion(value:Edition)
    @Query("SELECT normalized FROM OracleRow WHERE normalized IN (:names)") suspend fun known(names:List<String>):List<String>
    @Insert(onConflict=OnConflictStrategy.IGNORE) suspend fun supplement(rows:List<OracleRow>)
    @Query("DELETE FROM OracleRow") suspend fun reset()
}

// Reversible printings repeat the same name on both faces. Resolve the
// catalog facts by that single name, but keep the printing and sync keys.
internal fun oracleName(name:String):String {
    val first=name.substringBefore(" // ")
    return if(first!=name && first.equals(name.substringAfter(" // "),true))first else name
}

internal fun catalogFacts(names:List<String>,rows:List<OracleRow>):List<OracleRow>{
    if(names.none{oracleName(it)!=it})return rows
    val canonical=rows.associateBy{it.normalized}
    return names.mapNotNull{name->
        canonical[oracleName(name)]?.let{if(name==it.normalized)it else it.copy(normalized=name)}
    }
}

suspend fun OracleDao.lookup(id:String,name:String)=lookupExact(id,oracleName(name))
suspend fun OracleDao.facts(names:List<String>)=catalogFacts(names,exactFacts(names.map(::oracleName)))
suspend fun OracleDao.metadata(names:List<String>):List<PriceIdentity>{
    val rows=exactMetadata(names.map(::oracleName))
    if(names.none{oracleName(it)!=it})return rows
    val canonical=rows.associateBy{it.normalized}
    return names.mapNotNull{name->canonical[oracleName(name)]?.copy(normalized=name)}
}

@Database(entities=[OracleRow::class,Edition::class],version=5,autoMigrations=[AutoMigration(from=4,to=5),AutoMigration(from=1,to=2),AutoMigration(from=2,to=3),AutoMigration(from=3,to=4)])
abstract class OracleDb:RoomDatabase() {
    abstract fun cards():OracleDao
}

private data class Face(val name:String?,val ot:String?)
private data class Slim(val id:String,val n:String,val tl:String?,val ot:String?,val sn:String?,val cn:String?,val f:List<Face>?,
    val mv:Double?,val ci:String?,val mc:String?,val lg:String?,val lx:String?,val r:String?,val pm:String?,val ly:String?,val o:String?,val eur:Double?,val eurf:Double?,
    val pw:String?,val tg:String?,val lo:String?,val ar:String?,val ft:String?,val st:String?,val c:String?,val kw:List<String>?)
private data class ManifestData(val oracle:CardVersion)
private data class CardVersion(val sha256:String,val count:Int,val built:String)

class OfflineCards(app:Application):AndroidViewModel(app) {
    private val db=Room.databaseBuilder(app,OracleDb::class.java,"oracle.db").build()
    val dao=db.cards()
    var edition by mutableStateOf<Edition?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var error by mutableStateOf(false)
        private set
    private val http=OkHttpClient.Builder().callTimeout(120,TimeUnit.SECONDS).build()
    init { update() }

    // Supplement only missing deck entries. Keep offline search independent of the network.
    private val attempted=mutableMapOf<String,Long>()
    var supplements by mutableIntStateOf(0)
        private set
    suspend fun completeDeck(names:List<String>,publish:(OracleRow)->Unit){
        if(edition==null || loading)return
        for(name in names.distinctBy{it.lowercase()}){
            val key=name.lowercase()
            val now=android.os.SystemClock.elapsedRealtime()
            if(now-(attempted[key]?:-60000L)<60000L)continue
            attempted[key]=now
            try{
                val canonical=oracleName(name)
                val card=api.named(canonical)
                if(!card.name.equals(canonical,true) || card.cmc==null || card.legalities==null)continue
                val row=card.catalogRow()
                dao.supplement(listOf(row))
                supplements++
                publish(row.copy(normalized=key))
            }catch(e:CancellationException){
                attempted.remove(key)
                throw e
            }catch(e:retrofit2.HttpException){
                if(e.code()!=404)break
            }catch(_:java.io.IOException){break}
            delay(300)
        }
    }

    private fun get(path:String)=http.newCall(Request.Builder().url("https://mtgdeckhand.com/$path").build()).execute()
    fun update() {
        if(loading) return
        loading=true
        error=false
        viewModelScope.launch {
            try {
                edition=dao.version()
                val previous=edition
                edition=withContext(Dispatchers.IO) {
                    val gson=Gson()
                    val meta=get("bulk-meta.json").use {
                        check(it.isSuccessful)
                        gson.fromJson(it.body!!.charStream(),ManifestData::class.java).oracle
                    }
                    if(previous?.digest==meta.sha256 && dao.enriched()>0 && dao.priced()) return@withContext previous
                    require(meta.count in 1000..200000)
                    val next=Edition(digest=meta.sha256,count=meta.count,built=meta.built)
                    get("oracle-slim.jsonl.gz").use { response ->
                        check(response.isSuccessful)
                        val digest=MessageDigest.getInstance("SHA-256")
                        val gzip=GZIPInputStream(response.body!!.bytes().inputStream())
                        DigestInputStream(gzip,digest).bufferedReader().use { reader ->
                            db.withTransaction {
                                dao.reset()
                                val batch=ArrayList<OracleRow>(500)
                                var count=0
                                while(true) {
                                    ensureActive()
                                    val line=reader.readLine() ?: break
                                    if(line.isBlank()) continue
                                    check(++count<=meta.count)
                                    val c=gson.fromJson(line,Slim::class.java)
                                    val rules=c.ot ?: c.f.orEmpty().joinToString("\n\n") { face ->
                                        listOfNotNull(face.name,face.ot).joinToString("\n")
                                    }
                                    batch.add(OracleRow(c.id,c.n,c.n.lowercase(),c.tl.orEmpty(),rules,c.sn.orEmpty(),c.cn.orEmpty(),
                                        c.mv,c.ci.orEmpty(),c.mc,c.lg,c.lx ?: "nnnnnnnnn",c.r,c.pm,c.ly,c.o,c.eur,c.eurf,
                                        c.pw,c.tg,c.lo,c.ar,c.ft,c.st,c.c.orEmpty(),c.kw?.joinToString(", ")))
                                    if(batch.size==500) { dao.insert(batch);batch.clear() }
                                }
                                if(batch.isNotEmpty()) dao.insert(batch)
                                check(count==meta.count && digest.digest().joinToString(""){"%02x".format(it)}==meta.sha256)
                                dao.setVersion(next)
                            }
                        }
                    }
                    next
                }
            } catch(e:CancellationException) {throw e}
            catch(_:Exception) {error=true}
            finally {loading=false}
        }
    }
    override fun onCleared() {
        http.dispatcher.cancelAll()
        db.close()
    }
}

internal fun CardData.catalogRow():OracleRow{
    val rules=oracle_text ?: card_faces.orEmpty().joinToString("\n\n"){it.name+"\n"+it.oracle_text.orEmpty()}
    return OracleRow(id,name,name.lowercase(),type_line.orEmpty(),rules,set_name.orEmpty(),collector_number.orEmpty(),
        cmc,color_identity?.joinToString(""),mana_cost,legalities?.get("commander"),
        legalities?.let{data->legalityOrder.joinToString(""){data[it]?.take(1)?:"?"}},rarity,
        layout=layout,oracleId=oracle_id,eur=prices?.get("eur")?.toDoubleOrNull(),foilEur=prices?.get("eur_foil")?.toDoubleOrNull())
}
