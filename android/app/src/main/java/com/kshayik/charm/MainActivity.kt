package com.kshayik.charm

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.KeyEvent
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : AppCompatActivity(), CharmBleManager.Listener {

    private lateinit var webView: WebView
    private lateinit var ble: CharmBleManager
    private var volUpHeld = false
    private var volDownHeld = false
    private var comboTriggered = false

    private val permLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { grants ->
        val ok = grants.values.all { it }
        if (ok) {
            ble.startConnectOrScan()
            promptNotificationAccessIfMissing()
        } else {
            emitJs(JSONObject().put("type", "log").put("message", "Bluetooth permission is needed to connect"))
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        activeActivity = this
        window.statusBarColor = Color.parseColor("#0b0c11")
        window.navigationBarColor = Color.parseColor("#0b0c11")

        ble = CharmBleManager.get(this)
        ble.addListener(this)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0b0c11"))
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = android.view.View.OVER_SCROLL_NEVER
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            addJavascriptInterface(WebBleBridge(this@MainActivity, ble), "CharmNative")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

                override fun onPageFinished(view: WebView, url: String?) {
                    if (ble.isConnected) {
                        onConnected(ble.deviceName)
                    }
                    emitJs(JSONObject().put("type", "musicSync"))
                    MediaSyncListenerService.lastDebugSnapshot?.let { emitJs(it) }
                }
            }
        }
        setContentView(webView)
        webView.loadUrl("https://appassets.androidplatform.net/assets/web/index.html")
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val code = event.keyCode
        if (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN) {
            val down = event.action == KeyEvent.ACTION_DOWN
            val up = event.action == KeyEvent.ACTION_UP
            if (code == KeyEvent.KEYCODE_VOLUME_UP) {
                if (down) volUpHeld = true else if (up) volUpHeld = false
            } else {
                if (down) volDownHeld = true else if (up) volDownHeld = false
            }
            if (volUpHeld && volDownHeld) {
                if (!comboTriggered) {
                    comboTriggered = true
                    emitJs(JSONObject().put("type", "togglePhoneDev"))
                }
                return true
            }
            if (!volUpHeld && !volDownHeld) {
                comboTriggered = false
            }
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onResume() {
        super.onResume()
        activeActivity = this
        if (::webView.isInitialized) {
            emitJs(JSONObject().put("type", "musicSync"))
            MediaSyncListenerService.requestSync()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        if (activeActivity === this) activeActivity = null
        ble.removeListener(this)
    }

    fun ensureBlePermissionsAndConnect() {
        val needed = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            needed += Manifest.permission.BLUETOOTH_SCAN
            needed += Manifest.permission.BLUETOOTH_CONNECT
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                needed += Manifest.permission.POST_NOTIFICATIONS
            }
        } else {
            needed += Manifest.permission.ACCESS_FINE_LOCATION
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            ble.startConnectOrScan()
            promptNotificationAccessIfMissing()
        } else {
            permLauncher.launch(missing.toTypedArray())
        }
    }

    private fun promptNotificationAccessIfMissing() {
        if (!MediaSyncListenerService.hasAccess(this)) {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }
    }

    private fun emitJs(payload: JSONObject) {
        val json = payload.toString()
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.evaluateJavascript("window.__onCharmNativeEvent?.($json);", null)
            }
        }
    }

    override fun onConnected(name: String) {
        emitJs(JSONObject().put("type", "connected").put("name", name))
    }

    override fun onDisconnected() {
        emitJs(JSONObject().put("type", "disconnected"))
    }

    override fun onStatus(bytes: ByteArray) {
        val arr = JSONArray()
        for (b in bytes) arr.put(b.toInt() and 0xFF)
        emitJs(JSONObject().put("type", "status").put("bytes", arr))
    }

    override fun onLog(message: String) {
        emitJs(JSONObject().put("type", "log").put("message", message))
    }

    companion object {
        @Volatile private var activeActivity: MainActivity? = null

        fun dispatchMediaDebug(snapshot: JSONObject) {
            activeActivity?.emitJs(snapshot)
        }
    }
}
