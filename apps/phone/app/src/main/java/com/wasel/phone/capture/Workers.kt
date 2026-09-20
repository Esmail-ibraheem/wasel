package com.wasel.phone.capture

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.wasel.phone.data.AllowedAppEntity
import com.wasel.phone.data.AppDatabase
import com.wasel.phone.data.EventStatus
import com.wasel.phone.data.Prefs
import com.wasel.phone.net.Api
import com.wasel.phone.net.ApiException
import java.util.concurrent.TimeUnit

/** Schedules the upload queue and the periodic sync (config + flush). */
object Scheduler {
    private const val UPLOAD = "wasel-upload"
    private const val SYNC = "wasel-sync"

    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Push the queue as soon as the network allows; retries with backoff on failure. */
    fun uploadNow(context: Context) {
        val req = OneTimeWorkRequestBuilder<UploadWorker>()
            .setConstraints(online)
            .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(UPLOAD, ExistingWorkPolicy.KEEP, req)
    }

    /** Every 15 minutes: sync allow-list/status and flush anything left in the queue. Survives reboots. */
    fun ensureScheduled(context: Context) {
        val req = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
            .setConstraints(online)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(SYNC, ExistingPeriodicWorkPolicy.KEEP, req)
        uploadNow(context)
    }
}

/** Uploads locally stored notifications in batches; marks each row with the server's verdict. */
class UploadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val prefs = Prefs(applicationContext)
        if (!prefs.isRegistered) return Result.success()
        val db = AppDatabase.get(applicationContext)
        val dao = db.events()
        val api = Api(prefs)
        var uploadedAny = false
        repeat(20) {
            val batch = dao.pending(listOf(EventStatus.CAPTURED, EventStatus.PENDING_UPLOAD, EventStatus.UPLOAD_FAILED), 50)
            if (batch.isEmpty()) return@repeat
            for (e in batch) dao.update(e.copy(status = EventStatus.PENDING_UPLOAD))
            try {
                val results = api.ingest(batch).associateBy { it.eventId }
                val now = System.currentTimeMillis()
                for (e in batch) {
                    val r = results[e.eventId]
                    val status = when (r?.status) {
                        "STORED", "DUPLICATE" -> EventStatus.UPLOADED
                        "IGNORED_APP", "INVALID" -> EventStatus.IGNORED_BY_SERVER
                        else -> EventStatus.UPLOAD_FAILED
                    }
                    dao.update(e.copy(status = status, attempts = e.attempts + 1, uploadedAt = if (status == EventStatus.UPLOADED) now else null, serverStatus = r?.status, lastError = null))
                }
                uploadedAny = true
                prefs.lastSyncOk = true
                prefs.lastSyncError = null
                prefs.lastSyncAt = now
            } catch (ex: ApiException) {
                val fatal = ex.code == 401
                for (e in batch) dao.update(e.copy(status = EventStatus.UPLOAD_FAILED, attempts = e.attempts + 1, lastError = ex.error))
                prefs.lastSyncOk = false
                prefs.lastSyncError = ex.error
                if (ex.code == 403) prefs.accessStatus = ex.error
                Log.w(TAG, "upload rejected: ${ex.code} ${ex.error}")
                return if (fatal) Result.failure() else Result.retry()
            } catch (ex: Exception) {
                for (e in batch) dao.update(e.copy(status = EventStatus.UPLOAD_FAILED, attempts = e.attempts + 1, lastError = ex.javaClass.simpleName))
                prefs.lastSyncOk = false
                prefs.lastSyncError = ex.javaClass.simpleName
                Log.w(TAG, "upload failed: ${ex.javaClass.simpleName}")
                return Result.retry()
            }
        }
        if (uploadedAny) dao.pruneUploaded(System.currentTimeMillis() - 30L * 24 * 3600 * 1000)
        return Result.success()
    }

    companion object { private const val TAG = "WaselUpload" }
}

/** Periodic: refresh the allow-list and business/access status from the server, then flush the queue. */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val prefs = Prefs(applicationContext)
        if (!prefs.isRegistered) return Result.success()
        return try {
            syncConfig(applicationContext)
            Scheduler.uploadNow(applicationContext)
            Result.success()
        } catch (ex: ApiException) {
            if (ex.code == 401) {
                // Device revoked from the panel: stop quietly, the UI shows "غير مسجل".
                prefs.clearRegistration()
                Result.failure()
            } else Result.retry()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    companion object {
        /** Pulls the allow-list and status; merges with locally discovered/installed state. */
        suspend fun syncConfig(context: Context) {
            val prefs = Prefs(context)
            val api = Api(prefs)
            val db = AppDatabase.get(context)
            val cfg = api.config()
            prefs.accessStatus = cfg.accessStatus
            prefs.businessName = cfg.businessName
            val pm = context.packageManager
            for (a in cfg.allowedApps) {
                val installed = runCatching { pm.getApplicationInfo(a.packageName, 0) }.isSuccess
                db.allowedApps().upsert(AllowedAppEntity(a.packageName, a.label, a.enabled, a.color, a.walletCode, installed))
            }
            prefs.lastSyncAt = System.currentTimeMillis()
            prefs.lastSyncOk = true
            prefs.lastSyncError = null
        }
    }
}

/** After a reboot or an app update, make sure the queue and the periodic sync are scheduled again. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            Scheduler.ensureScheduled(context)
        }
    }
}
