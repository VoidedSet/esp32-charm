package com.kshayik.charm

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.webkit.GeolocationPermissions
import android.webkit.WebChromeClient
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

    private val scanner by lazy {
        BeaconScanner(this, { bytes, rssi ->
            val payload = JSONArray()
            for (b in bytes) payload.put(b.toInt() and 255)
            emitJs(JSONObject().put("type", "beacon").put("bytes", payload).put("rssi", rssi))
        }, ::scanError)
    }
    private var scanRequested = false
    private var activityStarted = false
    private var permissionResult: (() -> Unit)? = null
    private val permissionQueue = ArrayDeque<() -> Unit>()
    private val permLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) {
        permissionResult?.invoke()
        permissionResult = null
        nextPermissionRequest()
    }

    private fun granted(permission: String) =
        ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

    private fun nextPermissionRequest() {
        if (permissionResult == null) permissionQueue.removeFirstOrNull()?.invoke()
    }

    // WebView geolocation, scanning and connecting can all request access at once.
    private fun requestAccess(permissions: List<String>, done: () -> Unit) {
        permissionQueue.addLast {
            if (permissions.all(::granted)) {
                done()
                nextPermissionRequest()
            } else {
                permissionResult = done
                permLauncher.launch(permissions.toTypedArray())
            }
        }
        nextPermissionRequest()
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
            settings.setGeolocationEnabled(true)
            webChromeClient = object : WebChromeClient() {
                override fun onGeolocationPermissionsShowPrompt(
                    origin: String, callback: GeolocationPermissions.Callback,
                ) {
                    if (origin.trimEnd('/') != APP_ORIGIN) {
                        callback.invoke(origin, false, false)
                        return
                    }
                    if (locationPermissions.any(::granted)) {
                        callback.invoke(origin, true, false)
                    } else {
                        requestAccess(locationPermissions) {
                            callback.invoke(origin, locationPermissions.any(::granted), false)
                        }
                    }
                }
            }
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            addJavascriptInterface(WebBleBridge(this@MainActivity, ble), "CharmNative")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                    !request.url.toString().startsWith("$APP_ORIGIN/assets/web/")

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
        webView.loadUrl("$APP_ORIGIN/assets/web/index.html")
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

    override fun onStart() {
        super.onStart()
        activityStarted = true
        if (scanRequested && permissionResult == null) scanner.start()
    }

    override fun onStop() {
        activityStarted = false
        scanner.stop()
        super.onStop()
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

    private val locationPermissions = listOf(
        Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION,
    )
    // Discovery and Find both scan location-bearing advertisements. Without
    // neverForLocation, Android can withhold scan results until location is granted.
    private val scanPermissions = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        locationPermissions + listOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
    } else locationPermissions

    fun ensureBlePermissionsAndConnect() {
        requestAccess(scanPermissions) {
            if (scanPermissions.all(::granted)) ble.startConnectOrScan()
            else onConnectionError("Allow Nearby devices and precise location to discover your Charm.")
        }
    }

    fun startBeaconScan() {
        if (scanRequested) return
        scanRequested = true
        requestAccess(scanPermissions) {
            if (scanRequested) {
                if (!scanPermissions.all(::granted)) scanError("Allow Bluetooth and precise location to scan for Charm.")
                else if (activityStarted) scanner.start()
            }
        }
    }

    fun stopBeaconScan() {
        scanRequested = false
        scanner.stop()
    }

    private fun scanError(message: String) {
        stopBeaconScan()
        emitJs(JSONObject().put("type", "scanError").put("message", message))
    }

    override fun onConnectionError(message: String) {
        emitJs(JSONObject().put("type", "connectionError").put("message", message))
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
        private const val APP_ORIGIN = "https://appassets.androidplatform.net"
        @Volatile private var activeActivity: MainActivity? = null

        fun dispatchMediaDebug(snapshot: JSONObject) {
            activeActivity?.emitJs(snapshot)
        }
    }
}
