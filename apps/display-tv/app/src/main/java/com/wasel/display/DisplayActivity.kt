package com.wasel.display

import android.annotation.SuppressLint
import android.app.Application
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class DisplayApp : Application()

/**
 * "واصل شاشة" for Android TV boxes: a full-screen WebView on the server's /display page.
 * Cookies (the display's pairing token) persist across restarts, the screen stays on,
 * the app auto-starts after boot, and it reloads by itself when the network comes back.
 * Long-press BACK for 3 s to exit to the launcher (there is no other UI on a TV box).
 */
class DisplayActivity : AppCompatActivity() {
    private lateinit var web: WebView
    private lateinit var offline: TextView
    private val handler = Handler(Looper.getMainLooper())
    private var backDownAt = 0L

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web = WebView(this)
        offline = TextView(this).apply {
            text = getString(R.string.offline)
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#C23B3B"))
            textSize = 22f
            setPadding(32, 24, 32, 24)
            visibility = View.GONE
        }
        val root = android.widget.FrameLayout(this).apply {
            addView(web)
            addView(offline, android.widget.FrameLayout.LayoutParams(android.widget.FrameLayout.LayoutParams.MATCH_PARENT, android.widget.FrameLayout.LayoutParams.WRAP_CONTENT))
        }
        setContentView(root)
        hideSystemUi()

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false // let the chime play
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = true
            userAgentString = "$userAgentString WaselDisplay/${BuildConfig.VERSION_NAME}"
        }
        android.webkit.CookieManager.getInstance().setAcceptCookie(true)
        web.webViewClient = object : WebViewClient() {
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) {
                    offline.visibility = View.VISIBLE
                    handler.postDelayed({ web.reload() }, 15_000)
                }
            }
            override fun onPageFinished(view: WebView, url: String?) {
                offline.visibility = View.GONE
            }
        }
        web.loadUrl(BuildConfig.DISPLAY_URL)
    }

    private fun hideSystemUi() {
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_STABLE)
    }

    override fun onResume() {
        super.onResume()
        hideSystemUi()
        android.webkit.CookieManager.getInstance().flush()
    }

    override fun onPause() {
        android.webkit.CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (backDownAt == 0L) backDownAt = System.currentTimeMillis()
            return true
        }
        // Remote "OK"/Enter → same as Enter on the page (acknowledge pinned card); "S" is not on remotes, so MENU opens settings.
        if (keyCode == KeyEvent.KEYCODE_MENU) {
            web.evaluateJavascript("window.dispatchEvent(new KeyboardEvent('keydown',{key:'s'}))", null)
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            val held = System.currentTimeMillis() - backDownAt
            backDownAt = 0L
            if (held > 3000) finish() else web.evaluateJavascript("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))", null)
            return true
        }
        return super.onKeyUp(keyCode, event)
    }
}

/** Auto-start after the TV box boots (requirements §16: the display must start automatically). */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            context.startActivity(Intent(context, DisplayActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
}
