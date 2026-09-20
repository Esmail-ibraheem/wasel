package com.wasel.phone.capture

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import com.wasel.phone.data.AppDatabase
import com.wasel.phone.data.EventEntity
import com.wasel.phone.data.EventStatus
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.security.MessageDigest
import java.util.UUID

/**
 * Captures notifications posted by the allowed wallet apps (requirements §5, §7).
 *
 * - identifies the source app by packageName only
 * - ignores everything not on the allow-list (nothing is stored or sent)
 * - stores the original title/text locally FIRST, then hands off to the upload queue
 * - skips group summaries and near-duplicate re-posts of the same notification
 *
 * The system binds this service once the user grants Notification Access; it is restarted by
 * Android automatically, so no foreground service is needed.
 */
class WaselNotificationListener : NotificationListenerService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onListenerConnected() {
        super.onListenerConnected()
        Log.i(TAG, "listener connected")
        Scheduler.ensureScheduled(this)
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val pkg = sbn.packageName ?: return
        val n = sbn.notification ?: return
        // Group summaries repeat the children's content; ongoing (sticky) notifications are not events.
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        if (n.flags and Notification.FLAG_ONGOING_EVENT != 0 && pkg != packageName) return

        val extras = n.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val big = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.joinToString("\n") { it.toString().trim() }.orEmpty()
        // Prefer the fullest version of the body the app provided; never synthesize text.
        val body = listOf(big, lines, text).maxByOrNull { it.length }.orEmpty()
        if (body.isBlank() && title.isNullOrBlank()) return

        val isTest = pkg == packageName
        val postedAt = sbn.postTime
        val capturedAt = System.currentTimeMillis()

        scope.launch {
            val db = AppDatabase.get(applicationContext)
            if (!isTest) {
                val allowed = db.allowedApps().enabledPackages()
                if (allowed.none { it.equals(pkg, ignoreCase = true) }) return@launch
            }
            val hash = sha256("$pkg|${title.orEmpty()}|$body")
            // The same content re-posted within a minute (updates, re-delivery) is one event.
            if (db.events().countSimilar(hash, postedAt - 60_000, postedAt + 60_000) > 0) return@launch

            val id = db.events().insert(
                EventEntity(
                    eventId = UUID.randomUUID().toString(),
                    packageName = pkg,
                    appName = appLabel(applicationContext, pkg),
                    title = title?.takeIf { it.isNotBlank() },
                    text = body.ifBlank { title.orEmpty() }.take(4000),
                    postedAt = postedAt,
                    capturedAt = capturedAt,
                    contentHash = hash,
                    status = EventStatus.CAPTURED,
                    isTest = isTest,
                ),
            )
            if (id > 0) Scheduler.uploadNow(applicationContext)
        }
    }

    companion object {
        private const val TAG = "WaselListener"

        fun isEnabled(context: Context): Boolean =
            NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

        fun componentName(context: Context) = ComponentName(context, WaselNotificationListener::class.java)

        fun appLabel(context: Context, pkg: String): String = runCatching {
            val pm = context.packageManager
            pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
        }.getOrDefault(pkg)

        fun sha256(s: String): String =
            MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
    }
}
