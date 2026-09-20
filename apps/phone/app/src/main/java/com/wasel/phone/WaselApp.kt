package com.wasel.phone

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.wasel.phone.capture.Scheduler
import com.wasel.phone.data.Prefs

class WaselApp : Application() {
    override fun onCreate() {
        super.onCreate()
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(TEST_CHANNEL, getString(R.string.channel_test), NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = getString(R.string.channel_test_desc)
            },
        )
        if (Prefs(this).isRegistered) Scheduler.ensureScheduled(this)
    }

    companion object {
        const val TEST_CHANNEL = "wasel_test"

        /** Posts a notification from Wasel itself; the listener captures it like a wallet notification (flagged as test). */
        fun postTestNotification(app: Application): Boolean {
            val nm = NotificationManagerCompat.from(app)
            if (!nm.areNotificationsEnabled()) return false
            val n = NotificationCompat.Builder(app, TEST_CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_wasel)
                .setContentTitle(app.getString(R.string.test_title))
                .setContentText(app.getString(R.string.test_text))
                .setStyle(NotificationCompat.BigTextStyle().bigText(app.getString(R.string.test_text)))
                .setAutoCancel(true)
                .build()
            return runCatching { nm.notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), n) }.isSuccess
        }
    }
}
