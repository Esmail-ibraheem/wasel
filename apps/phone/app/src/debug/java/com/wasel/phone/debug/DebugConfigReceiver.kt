package com.wasel.phone.debug

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.wasel.phone.capture.Scheduler
import com.wasel.phone.data.AllowedAppEntity
import com.wasel.phone.data.AppDatabase
import com.wasel.phone.data.Prefs
import com.wasel.phone.net.Api
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * DEBUG BUILDS ONLY — lets an emulator/test rig configure the app from adb without touching the UI:
 *
 *   adb shell am broadcast -a com.wasel.phone.DEBUG_CONFIG -n com.wasel.phone/.debug.DebugConfigReceiver \
 *       --es baseUrl http://10.0.2.2:3000 --es username owner --es password 'Owner@12345' --es allow com.android.shell
 */
class DebugConfigReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != "com.wasel.phone.DEBUG_CONFIG") return
        val prefs = Prefs(context)
        intent.getStringExtra("baseUrl")?.let { prefs.baseUrl = it }
        val username = intent.getStringExtra("username")
        val password = intent.getStringExtra("password")
        val allow = intent.getStringExtra("allow")
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val db = AppDatabase.get(context)
                if (username != null && password != null) {
                    val r = Api(prefs).register(username, password, "emulator")
                    prefs.deviceToken = r.deviceToken
                    prefs.deviceId = r.deviceId
                    prefs.businessName = r.businessName
                    prefs.accessStatus = "ACTIVE"
                    prefs.setupDone = true
                    for (a in r.allowedApps) db.allowedApps().upsert(AllowedAppEntity(a.packageName, a.label, a.enabled, a.color, a.walletCode, false))
                    Log.i("WaselDebug", "registered as ${r.deviceId} (${r.businessName})")
                }
                if (allow != null) {
                    db.allowedApps().upsert(AllowedAppEntity(allow, allow, true, null, null, true))
                    runCatching { Api(prefs).setAllowedApp(allow, allow, true) }
                    Log.i("WaselDebug", "allowed $allow")
                }
                Scheduler.ensureScheduled(context)
            } catch (e: Exception) {
                Log.e("WaselDebug", "config failed: ${e.message}")
            } finally {
                pending.finish()
            }
        }
    }
}
