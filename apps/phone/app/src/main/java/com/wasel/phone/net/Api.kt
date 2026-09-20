package com.wasel.phone.net

import android.os.Build
import com.wasel.phone.BuildConfig
import com.wasel.phone.data.EventEntity
import com.wasel.phone.data.Prefs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.concurrent.TimeUnit

class ApiException(val code: Int, val error: String, message: String = error) : Exception(message)

data class AllowedAppDto(val packageName: String, val label: String, val enabled: Boolean, val color: String?, val walletCode: String?)

data class RegisterResult(val deviceToken: String, val deviceId: String, val businessName: String, val allowedApps: List<AllowedAppDto>)

data class ConfigResult(val accessOk: Boolean, val accessStatus: String, val businessName: String, val deviceName: String, val allowedApps: List<AllowedAppDto>)

data class IngestResult(val eventId: String, val status: String)

/** Minimal HTTPS client for the Wasel central server. Never logs notification text. */
class Api(private val prefs: Prefs) {
    private val json = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    private fun url(path: String) = prefs.baseUrl + path

    private suspend fun call(req: Request): JSONObject = withContext(Dispatchers.IO) {
        client.newCall(req).execute().use { res ->
            val body = res.body?.string().orEmpty()
            val obj = runCatching { JSONObject(body) }.getOrElse { JSONObject() }
            if (!res.isSuccessful) throw ApiException(res.code, obj.optString("error", "HTTP_${res.code}"), obj.optString("hint", obj.optString("error", "HTTP ${res.code}")))
            obj
        }
    }

    private fun parseApps(arr: JSONArray?): List<AllowedAppDto> {
        if (arr == null) return emptyList()
        return (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            AllowedAppDto(
                packageName = o.getString("packageName"),
                label = o.optString("label", o.getString("packageName")),
                enabled = o.optBoolean("enabled", true),
                color = o.optString("color").takeIf { it.isNotBlank() && it != "null" },
                walletCode = o.optString("walletCode").takeIf { it.isNotBlank() && it != "null" },
            )
        }
    }

    suspend fun register(username: String, password: String, deviceName: String): RegisterResult {
        val body = JSONObject()
            .put("username", username)
            .put("password", password)
            .put("deviceName", deviceName)
            .put("platform", "Android ${Build.VERSION.RELEASE} · ${Build.MANUFACTURER} ${Build.MODEL}")
            .put("appVersion", BuildConfig.VERSION_NAME)
            .put("fingerprint", Build.FINGERPRINT.take(200))
        val res = call(Request.Builder().url(url("/api/devices/phone/register")).post(body.toString().toRequestBody(json)).build())
        return RegisterResult(
            deviceToken = res.getString("deviceToken"),
            deviceId = res.getString("deviceId"),
            businessName = res.getJSONObject("business").getString("name"),
            allowedApps = parseApps(res.optJSONArray("allowedApps")),
        )
    }

    private fun authed(path: String): Request.Builder {
        val token = prefs.deviceToken ?: throw ApiException(401, "NOT_REGISTERED")
        return Request.Builder().url(url(path)).header("X-Device-Token", token)
    }

    suspend fun config(): ConfigResult {
        val res = call(authed("/api/devices/phone/config").get().build())
        val access = res.getJSONObject("access")
        return ConfigResult(
            accessOk = access.getBoolean("ok"),
            accessStatus = access.getString("status"),
            businessName = res.getJSONObject("business").getString("name"),
            deviceName = res.getJSONObject("device").getString("name"),
            allowedApps = parseApps(res.optJSONArray("allowedApps")),
        )
    }

    suspend fun setAllowedApp(packageName: String, label: String?, enabled: Boolean?): List<AllowedAppDto> {
        val body = JSONObject().put("packageName", packageName)
        if (label != null) body.put("label", label)
        if (enabled != null) body.put("enabled", enabled)
        val res = call(authed("/api/devices/phone/allowed-apps").post(body.toString().toRequestBody(json)).build())
        return parseApps(res.optJSONArray("allowedApps"))
    }

    suspend fun ingest(events: List<EventEntity>): List<IngestResult> {
        val arr = JSONArray()
        for (e in events) {
            arr.put(
                JSONObject()
                    .put("eventId", e.eventId)
                    .put("packageName", e.packageName)
                    .put("appName", e.appName)
                    .put("title", e.title ?: JSONObject.NULL)
                    .put("text", e.text)
                    .put("postedAt", Instant.ofEpochMilli(e.postedAt).toString())
                    .put("capturedAt", Instant.ofEpochMilli(e.capturedAt).toString())
                    .put("attempt", e.attempts + 1)
                    .put("isTest", e.isTest),
            )
        }
        val res = call(authed("/api/notifications/ingest").post(JSONObject().put("events", arr).toString().toRequestBody(json)).build())
        val results = res.getJSONArray("results")
        return (0 until results.length()).map { i ->
            val o = results.getJSONObject(i)
            IngestResult(o.getString("eventId"), o.getString("status"))
        }
    }
}
