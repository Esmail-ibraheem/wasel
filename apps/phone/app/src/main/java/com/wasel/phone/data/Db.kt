package com.wasel.phone.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

/** Local record states (requirements §8, "التخزين المحلي"). */
object EventStatus {
    const val CAPTURED = "captured"
    const val PENDING_UPLOAD = "pending_upload"
    const val UPLOADED = "uploaded"
    const val UPLOAD_FAILED = "upload_failed"
    const val IGNORED_BY_SERVER = "ignored_by_server"
}

/**
 * A captured notification, stored locally BEFORE any upload attempt. The original
 * text is never altered; `serverStatus` records what the server said about it.
 */
@Entity(
    tableName = "events",
    indices = [Index(value = ["eventId"], unique = true), Index(value = ["status"]), Index(value = ["contentHash", "postedAt"])],
)
data class EventEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val eventId: String,
    val packageName: String,
    val appName: String,
    val title: String?,
    val text: String,
    val postedAt: Long,
    val capturedAt: Long,
    val contentHash: String,
    val status: String = EventStatus.CAPTURED,
    val attempts: Int = 0,
    val lastError: String? = null,
    val uploadedAt: Long? = null,
    val serverStatus: String? = null,
    val isTest: Boolean = false,
)

/** An app whose notifications we are allowed to capture, identified by packageName. */
@Entity(tableName = "allowed_apps")
data class AllowedAppEntity(
    @PrimaryKey val packageName: String,
    val label: String,
    val enabled: Boolean = true,
    val color: String? = null,
    val walletCode: String? = null,
    val installed: Boolean = false,
)

@Dao
interface EventDao {
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insert(e: EventEntity): Long

    @Update
    suspend fun update(e: EventEntity)

    @Query("SELECT * FROM events WHERE status IN (:statuses) AND attempts < 200 ORDER BY capturedAt ASC LIMIT :limit")
    suspend fun pending(statuses: List<String>, limit: Int = 50): List<EventEntity>

    @Query("SELECT COUNT(*) FROM events WHERE status IN ('captured','pending_upload','upload_failed')")
    fun pendingCount(): Flow<Int>

    @Query("SELECT * FROM events ORDER BY capturedAt DESC LIMIT :limit")
    fun recent(limit: Int = 100): Flow<List<EventEntity>>

    @Query("SELECT * FROM events ORDER BY capturedAt DESC LIMIT 1")
    fun last(): Flow<EventEntity?>

    @Query("SELECT COUNT(*) FROM events WHERE contentHash = :hash AND postedAt BETWEEN :from AND :to")
    suspend fun countSimilar(hash: String, from: Long, to: Long): Int

    @Query("DELETE FROM events WHERE status = 'uploaded' AND capturedAt < :before")
    suspend fun pruneUploaded(before: Long): Int

    @Query("SELECT COUNT(*) FROM events")
    suspend fun count(): Int
}

@Dao
interface AllowedAppDao {
    @Query("SELECT * FROM allowed_apps ORDER BY label")
    fun all(): Flow<List<AllowedAppEntity>>

    @Query("SELECT packageName FROM allowed_apps WHERE enabled = 1")
    suspend fun enabledPackages(): List<String>

    @Query("SELECT * FROM allowed_apps WHERE packageName = :pkg")
    suspend fun get(pkg: String): AllowedAppEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(app: AllowedAppEntity)

    @Query("DELETE FROM allowed_apps WHERE packageName = :pkg")
    suspend fun delete(pkg: String)

    @Query("UPDATE allowed_apps SET enabled = :enabled WHERE packageName = :pkg")
    suspend fun setEnabled(pkg: String, enabled: Boolean)
}

@Database(entities = [EventEntity::class, AllowedAppEntity::class], version = 1, exportSchema = false)
abstract class AppDatabase : RoomDatabase() {
    abstract fun events(): EventDao
    abstract fun allowedApps(): AllowedAppDao

    companion object {
        @Volatile private var instance: AppDatabase? = null

        fun get(context: Context): AppDatabase =
            instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(context.applicationContext, AppDatabase::class.java, "wasel.db")
                    .fallbackToDestructiveMigration(false)
                    .build()
                    .also { instance = it }
            }
    }
}
