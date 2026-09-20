package com.wasel.phone.ui

import android.app.Application
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.wasel.phone.WaselApp
import com.wasel.phone.capture.Scheduler
import com.wasel.phone.capture.SyncWorker
import com.wasel.phone.capture.WaselNotificationListener
import com.wasel.phone.data.AllowedAppEntity
import com.wasel.phone.data.AppDatabase
import com.wasel.phone.data.EventEntity
import com.wasel.phone.data.Prefs
import com.wasel.phone.net.Api
import com.wasel.phone.net.ApiException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class InstalledApp(val packageName: String, val label: String)

data class Status(
    val listenerEnabled: Boolean = false,
    val registered: Boolean = false,
    val businessName: String? = null,
    val deviceId: String? = null,
    val accessStatus: String = "UNKNOWN",
    val lastSyncAt: Long = 0,
    val lastSyncOk: Boolean = false,
    val lastSyncError: String? = null,
    val batteryExempt: Boolean = true,
    val baseUrl: String = "",
    val setupDone: Boolean = false,
)

class AppViewModel(app: Application) : AndroidViewModel(app) {
    private val prefs = Prefs(app)
    private val db = AppDatabase.get(app)
    private val api = Api(prefs)

    private val _status = MutableStateFlow(readStatus())
    val status: StateFlow<Status> = _status
    val pendingCount: StateFlow<Int> = db.events().pendingCount().stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), 0)
    val lastEvent: StateFlow<EventEntity?> = db.events().last().stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)
    val recentEvents: StateFlow<List<EventEntity>> = db.events().recent(100).stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    val allowedApps: StateFlow<List<AllowedAppEntity>> = db.allowedApps().all().stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    private val _busy = MutableStateFlow(false)
    val busy: StateFlow<Boolean> = _busy
    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message

    init {
        viewModelScope.launch { prefs.changes().map { readStatus() }.collect { _status.value = it } }
    }

    private fun readStatus(): Status {
        val ctx = getApplication<Application>()
        val pm = ctx.getSystemService(PowerManager::class.java)
        return Status(
            listenerEnabled = WaselNotificationListener.isEnabled(ctx),
            registered = prefs.isRegistered,
            businessName = prefs.businessName,
            deviceId = prefs.deviceId,
            accessStatus = prefs.accessStatus,
            lastSyncAt = prefs.lastSyncAt,
            lastSyncOk = prefs.lastSyncOk,
            lastSyncError = prefs.lastSyncError,
            batteryExempt = pm?.isIgnoringBatteryOptimizations(ctx.packageName) ?: true,
            baseUrl = prefs.baseUrl,
            setupDone = prefs.setupDone,
        )
    }

    fun refreshStatus() { _status.value = readStatus() }
    fun clearMessage() { _message.value = null }

    /* ---------- setup ---------- */

    fun openNotificationAccessSettings() {
        val ctx = getApplication<Application>()
        val intent = if (Build.VERSION.SDK_INT >= 30) {
            Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, WaselNotificationListener.componentName(ctx).flattenToString())
        } else Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { ctx.startActivity(intent) }.onFailure {
            ctx.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    fun requestBatteryExemption() {
        val ctx = getApplication<Application>()
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { ctx.startActivity(intent) }.onFailure {
            ctx.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    suspend fun installedApps(): List<InstalledApp> = withContext(Dispatchers.IO) {
        val pm = getApplication<Application>().packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        pm.queryIntentActivities(intent, PackageManager.MATCH_ALL)
            .map { InstalledApp(it.activityInfo.packageName, it.loadLabel(pm).toString()) }
            .filter { it.packageName != getApplication<Application>().packageName }
            .distinctBy { it.packageName }
            .sortedBy { it.label.lowercase() }
    }

    fun setBaseUrl(url: String) { prefs.baseUrl = url }

    fun register(username: String, password: String, deviceName: String, onDone: (Boolean) -> Unit) {
        viewModelScope.launch {
            _busy.value = true
            try {
                val r = api.register(username.trim().lowercase(), password, deviceName.ifBlank { Build.MODEL })
                prefs.deviceToken = r.deviceToken
                prefs.deviceId = r.deviceId
                prefs.businessName = r.businessName
                prefs.accessStatus = "ACTIVE"
                val pm = getApplication<Application>().packageManager
                for (a in r.allowedApps) {
                    val installed = runCatching { pm.getApplicationInfo(a.packageName, 0) }.isSuccess
                    db.allowedApps().upsert(AllowedAppEntity(a.packageName, a.label, a.enabled, a.color, a.walletCode, installed))
                }
                prefs.lastSyncAt = System.currentTimeMillis()
                prefs.lastSyncOk = true
                Scheduler.ensureScheduled(getApplication())
                _message.value = "OK:register"
                onDone(true)
            } catch (e: ApiException) {
                _message.value = "ERR:" + when (e.error) {
                    "INVALID_CREDENTIALS" -> "credentials"
                    "FORBIDDEN" -> "forbidden"
                    "BUSINESS_NOT_ACTIVE" -> "inactive"
                    "PHONE_LIMIT_REACHED" -> "limit"
                    else -> e.error
                }
                onDone(false)
            } catch (e: Exception) {
                _message.value = "ERR:network"
                onDone(false)
            } finally { _busy.value = false }
        }
    }

    fun finishSetup() { prefs.setupDone = true }

    fun unregister() {
        prefs.clearRegistration()
        prefs.setupDone = false
    }

    /* ---------- home ---------- */

    fun testConnection() {
        viewModelScope.launch {
            _busy.value = true
            try {
                SyncWorker.syncConfig(getApplication())
                _message.value = "OK:connection"
            } catch (e: ApiException) {
                prefs.lastSyncOk = false
                prefs.lastSyncError = e.error
                if (e.code == 401) { prefs.clearRegistration(); _message.value = "ERR:revoked" } else _message.value = "ERR:" + e.error
            } catch (e: Exception) {
                prefs.lastSyncOk = false
                prefs.lastSyncError = e.javaClass.simpleName
                _message.value = "ERR:network"
            } finally { _busy.value = false; refreshStatus() }
        }
    }

    fun sendTestNotification() {
        val ok = WaselApp.postTestNotification(getApplication())
        _message.value = if (ok) "OK:test" else "ERR:notifications_disabled"
    }

    fun flushQueue() { Scheduler.uploadNow(getApplication()); _message.value = "OK:flush" }

    /* ---------- apps ---------- */

    fun setAppEnabled(pkg: String, enabled: Boolean) {
        viewModelScope.launch {
            db.allowedApps().setEnabled(pkg, enabled)
            if (prefs.isRegistered) runCatching { api.setAllowedApp(pkg, null, enabled) }
        }
    }

    fun addApp(pkg: String, label: String) {
        val p = pkg.trim()
        if (p.isBlank()) return
        viewModelScope.launch {
            val installed = runCatching { getApplication<Application>().packageManager.getApplicationInfo(p, 0) }.isSuccess
            db.allowedApps().upsert(AllowedAppEntity(p, label.ifBlank { p }, true, null, null, installed))
            if (prefs.isRegistered) runCatching { api.setAllowedApp(p, label.ifBlank { p }, true) }
            _message.value = "OK:app_added"
        }
    }

    fun removeApp(pkg: String) {
        viewModelScope.launch {
            db.allowedApps().delete(pkg)
            if (prefs.isRegistered) runCatching { api.setAllowedApp(pkg, null, false) }
        }
    }
}
