package com.kshayik.charm

import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import androidx.core.location.LocationManagerCompat
import android.location.LocationManager

/** Foreground-only sightings, independent of the GATT connection. */
@SuppressLint("MissingPermission")
class BeaconScanner(
    private val context: Context,
    private val onBeacon: (ByteArray, Int) -> Unit,
    private val onError: (String) -> Unit,
) {
    private var scanner: BluetoothLeScanner? = null
    private var callback: ScanCallback? = null

    fun start() {
        if (callback != null) return
        try {
            val location = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
            if (!LocationManagerCompat.isLocationEnabled(location)) {
                return onError("Turn on phone location to scan for nearby Charm devices.")
            }
            val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager
            val active = manager.adapter?.bluetoothLeScanner
                ?: return onError("Turn on Bluetooth to scan for nearby Charm devices.")
            val prefix = byteArrayOf(0x43, 0x48, 1)
            val filter = ScanFilter.Builder().setManufacturerData(0xffff, prefix).build()
            val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_BALANCED).build()
            val listener = object : ScanCallback() {
                override fun onScanResult(callbackType: Int, result: ScanResult) {
                    if (callback !== this) return
                    val bytes = result.scanRecord?.getManufacturerSpecificData(0xffff) ?: return
                    if (bytes.size == 10 && prefix.indices.all { bytes[it] == prefix[it] }) {
                        onBeacon(bytes, result.rssi)
                    }
                }

                override fun onScanFailed(errorCode: Int) {
                    if (callback === this) onError("Charm beacon scan failed ($errorCode). Try again.")
                }
            }
            scanner = active
            callback = listener
            active.startScan(listOf(filter), settings, listener)
        } catch (e: RuntimeException) {
            onError("Could not scan for Charm. Check Bluetooth and location permissions.")
        }
    }

    fun stop() {
        val listener = callback ?: return
        callback = null
        runCatching { scanner?.stopScan(listener) }
        scanner = null
    }
}
