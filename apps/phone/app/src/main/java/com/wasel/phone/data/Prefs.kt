package com.wasel.phone.data

import android.content.Context
import android.content.SharedPreferences
import com.wasel.phone.BuildConfig
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow

/**
 * App settings and the device token. Stored in app-private SharedPreferences
 * (sandboxed by Android; not readable by other apps). Wallet passwords are never stored.
 */
class Prefs(context: Context) {
    private val sp: SharedPreferences = context.applicationContext.getSharedPreferences("wasel", Context.MODE_PRIVATE)

    var baseUrl: String
        get() = sp.getString("baseUrl", BuildConfig.DEFAULT_BASE_URL)!!.trimEnd('/')
        set(v) = sp.edit().putString("baseUrl", v.trim().trimEnd('/')).apply()

    var deviceToken: String?
        get() = sp.getString("deviceToken", null)
        set(v) = sp.edit().putString("deviceToken", v).apply()

    var deviceId: String?
        get() = sp.getString("deviceId", null)
        set(v) = sp.edit().putString("deviceId", v).apply()

    var businessName: String?
        get() = sp.getString("businessName", null)
        set(v) = sp.edit().putString("businessName", v).apply()

    var accessStatus: String
        get() = sp.getString("accessStatus", "UNKNOWN")!!
        set(v) = sp.edit().putString("accessStatus", v).apply()

    var lastSyncAt: Long
        get() = sp.getLong("lastSyncAt", 0L)
        set(v) = sp.edit().putLong("lastSyncAt", v).apply()

    var lastSyncOk: Boolean
        get() = sp.getBoolean("lastSyncOk", false)
        set(v) = sp.edit().putBoolean("lastSyncOk", v).apply()

    var lastSyncError: String?
        get() = sp.getString("lastSyncError", null)
        set(v) = sp.edit().putString("lastSyncError", v).apply()

    var setupDone: Boolean
        get() = sp.getBoolean("setupDone", false)
        set(v) = sp.edit().putBoolean("setupDone", v).apply()

    val isRegistered: Boolean get() = !deviceToken.isNullOrBlank()

    fun clearRegistration() {
        sp.edit().remove("deviceToken").remove("deviceId").remove("businessName").putString("accessStatus", "UNKNOWN").apply()
    }

    /** Emits whenever any preference changes (drives the UI status cards). */
    fun changes(): Flow<Unit> = callbackFlow {
        val l = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> trySend(Unit) }
        sp.registerOnSharedPreferenceChangeListener(l)
        trySend(Unit)
        awaitClose { sp.unregisterOnSharedPreferenceChangeListener(l) }
    }
}
