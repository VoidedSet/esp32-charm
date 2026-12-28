package com.kshayik.charm

import android.content.Intent
import android.provider.Settings
import android.util.Base64
import android.webkit.JavascriptInterface

class WebBleBridge(
    private val activity: MainActivity,
    private val ble: CharmBleManager,
) {

    @JavascriptInterface
    fun connect() {
        activity.runOnUiThread { activity.ensureBlePermissionsAndConnect() }
    }

    @JavascriptInterface
    fun startBeaconScan() {
        activity.runOnUiThread { activity.startBeaconScan() }
    }

    @JavascriptInterface
    fun stopBeaconScan() {
        activity.runOnUiThread { activity.stopBeaconScan() }
    }

    @JavascriptInterface
    fun disconnect() {
        activity.runOnUiThread { ble.disconnect(forget = true) }
    }

    @JavascriptInterface
    fun isConnected(): Boolean = ble.isConnected

    @JavascriptInterface
    fun readInfoBase64(): String = encode(ble.readInfoSync())

    @JavascriptInterface
    fun readConfigBase64(): String = encode(ble.readConfigSync())

    @JavascriptInterface
    fun writeConfigBase64(b64: String) {
        ble.writeConfigAsync(Base64.decode(b64, Base64.DEFAULT))
    }

    @JavascriptInterface
    fun writeControlBase64(b64: String) {
        ble.writeControlAsync(Base64.decode(b64, Base64.DEFAULT))
    }

    @JavascriptInterface
    fun transferBlobBase64(
        type: Int,
        beginOp: Int,
        commitOp: Int,
        okCode: Int,
        badCode: Int,
        b64: String,
    ): Boolean {
        val bytes = Base64.decode(b64, Base64.DEFAULT)
        return ble.transferBlobSync(
            type.toByte(),
            beginOp.toByte(),
            commitOp.toByte(),
            okCode.toByte(),
            badCode.toByte(),
            bytes,
        )
    }

    @JavascriptInterface
    fun hasNotificationAccess(): Boolean = MediaSyncListenerService.hasAccess(activity)

    @JavascriptInterface
    fun openNotificationAccessSettings() {
        activity.runOnUiThread {
            activity.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }
    }

    @JavascriptInterface
    fun getLastMediaDebugJson(): String {
        return MediaSyncListenerService.lastDebugSnapshot?.toString() ?: ""
    }

    private fun encode(bytes: ByteArray?): String =
        bytes?.let { Base64.encodeToString(it, Base64.NO_WRAP) } ?: ""
}
