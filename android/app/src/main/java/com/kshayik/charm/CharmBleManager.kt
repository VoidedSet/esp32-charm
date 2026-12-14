package com.kshayik.charm

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

@SuppressLint("MissingPermission")
class CharmBleManager private constructor(private val appContext: Context) {

    interface Listener {
        fun onConnected(name: String)
        fun onDisconnected()
        fun onStatus(bytes: ByteArray)
        fun onLog(message: String)
    }

    private val prefs = appContext.getSharedPreferences("charm_ble", Context.MODE_PRIVATE)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()

    private val btManager = appContext.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager
    private val btAdapter: BluetoothAdapter? get() = btManager.adapter

    private val listeners = mutableSetOf<Listener>()

    @Volatile var isConnected: Boolean = false
        private set
    @Volatile var deviceName: String = "Charm"
        private set

    private var gatt: BluetoothGatt? = null
    private var chConfig: BluetoothGattCharacteristic? = null
    private var chControl: BluetoothGattCharacteristic? = null
    private var chData: BluetoothGattCharacteristic? = null
    private var chStatus: BluetoothGattCharacteristic? = null
    private var chInfo: BluetoothGattCharacteristic? = null

    private var mtuPayload = 160
    private var scanning = false
    private var scanTimeoutRunnable: Runnable? = null

    private val opLock = Any()
    private var pendingLatch: CountDownLatch? = null
    private val pendingBytes = AtomicReference<ByteArray?>(null)
    private var pendingOk = false

    private var statusWaitLatch: CountDownLatch? = null
    private var statusWaitCodes: ByteArray = ByteArray(0)
    private var statusWaitResult: Byte = 0

    private var lastPlayback: Triple<Boolean, IntArray, IntArray>? = null
    private val heartbeatRunnable = object : Runnable {
        override fun run() {
            val pb = lastPlayback
            if (isConnected && pb != null && pb.first) {
                worker.execute {
                    writeControlSync(CharmProtocol.ctlPlayback(true, pb.second, pb.third))
                }
                mainHandler.postDelayed(this, 9000L)
            }
        }
    }

    fun addListener(l: Listener) { synchronized(listeners) { listeners.add(l) } }
    fun removeListener(l: Listener) { synchronized(listeners) { listeners.remove(l) } }

    private fun emitConnected(name: String) {
        mainHandler.post { synchronized(listeners) { listeners.toList() }.forEach { it.onConnected(name) } }
    }

    private fun emitDisconnected() {
        mainHandler.post { synchronized(listeners) { listeners.toList() }.forEach { it.onDisconnected() } }
    }

    private fun emitStatus(bytes: ByteArray) {
        mainHandler.post { synchronized(listeners) { listeners.toList() }.forEach { it.onStatus(bytes) } }
    }

    private fun emitLog(msg: String) {
        mainHandler.post { synchronized(listeners) { listeners.toList() }.forEach { it.onLog(msg) } }
    }

    fun savedAddress(): String? = prefs.getString("last_mac", null)

    fun startConnectOrScan() {
        val adapter = btAdapter
        if (adapter == null || !adapter.isEnabled) {
            emitLog("Turn on Bluetooth to connect to Charm")
            return
        }
        val saved = savedAddress()
        if (saved != null) {
            try {
                val dev = adapter.getRemoteDevice(saved)
                connectToDevice(dev)
                return
            } catch (_: Throwable) {
            }
        }
        startScan()
    }

    private val scanCallback = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) {
            if (!scanning) return
            stopScan()
            prefs.edit().putString("last_mac", result.device.address).apply()
            connectToDevice(result.device)
        }

        override fun onScanFailed(errorCode: Int) {
            scanning = false
            emitLog("BLE scan failed ($errorCode)")
        }
    }

    fun startScan() {
        val scanner = btAdapter?.bluetoothLeScanner ?: run {
            emitLog("BLE scanner unavailable")
            return
        }
        if (scanning) return
        scanning = true
        emitLog("Scanning for Charm...")
        val filter = ScanFilter.Builder().setServiceUuid(ParcelUuid(CharmProtocol.UUID_SERVICE)).build()
        val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
        scanner.startScan(listOf(filter), settings, scanCallback)
        scanTimeoutRunnable = Runnable {
            if (scanning) {
                stopScan()
                emitLog("Charm not found nearby")
            }
        }
        mainHandler.postDelayed(scanTimeoutRunnable!!, 10000L)
    }

    private fun stopScan() {
        scanTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
        scanTimeoutRunnable = null
        if (!scanning) return
        scanning = false
        try {
            btAdapter?.bluetoothLeScanner?.stopScan(scanCallback)
        } catch (_: Throwable) {
        }
    }

    private fun connectToDevice(device: BluetoothDevice) {
        stopScan()
        disconnectInternal(forget = false)
        deviceName = device.name ?: "Charm"
        emitLog("Connecting to $deviceName...")
        gatt = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            device.connectGatt(appContext, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
        } else {
            device.connectGatt(appContext, false, gattCallback)
        }
    }

    fun disconnect(forget: Boolean = true) {
        stopScan()
        if (forget) prefs.edit().remove("last_mac").apply()
        disconnectInternal(forget)
    }

    private fun disconnectInternal(forget: Boolean) {
        mainHandler.removeCallbacks(heartbeatRunnable)
        if (forget) lastPlayback = null
        isConnected = false
        gatt?.let {
            try { it.disconnect() } catch (_: Throwable) {}
            try { it.close() } catch (_: Throwable) {}
        }
        gatt = null
        chConfig = null; chControl = null; chData = null; chStatus = null; chInfo = null
    }

    private val gattCallback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                deviceName = g.device.name ?: "Charm"
                g.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH)
                g.requestMtu(247)
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                isConnected = false
                mainHandler.removeCallbacks(heartbeatRunnable)
                try { g.close() } catch (_: Throwable) {}
                if (gatt === g) gatt = null
                emitDisconnected()
            }
        }

        override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) {
            mtuPayload = if (status == BluetoothGatt.GATT_SUCCESS) (mtu - 6).coerceIn(40, 180) else 120
            g.discoverServices()
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            if (status != BluetoothGatt.GATT_SUCCESS) {
                disconnectInternal(forget = false)
                emitDisconnected()
                return
            }
            val svc = g.getService(CharmProtocol.UUID_SERVICE)
            if (svc == null) {
                emitLog("Charm GATT service not found")
                disconnectInternal(forget = false)
                emitDisconnected()
                return
            }
            chConfig = svc.getCharacteristic(CharmProtocol.UUID_CONFIG)
            chControl = svc.getCharacteristic(CharmProtocol.UUID_CONTROL)
            chData = svc.getCharacteristic(CharmProtocol.UUID_DATA)
            chStatus = svc.getCharacteristic(CharmProtocol.UUID_STATUS)
            chInfo = svc.getCharacteristic(CharmProtocol.UUID_INFO)

            val st = chStatus
            if (st != null) {
                g.setCharacteristicNotification(st, true)
                val cccd = st.getDescriptor(CharmProtocol.UUID_CCCD)
                if (cccd != null) {
                    writeDescriptorCompat(g, cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
                    return
                }
            }
            markReady()
        }

        override fun onDescriptorWrite(g: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
            markReady()
        }

        private fun markReady() {
            isConnected = true
            startForegroundService()
            emitConnected(deviceName)
            MediaSyncListenerService.requestSync()
        }

        override fun onCharacteristicRead(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            value: ByteArray,
            status: Int,
        ) {
            completeOp(status == BluetoothGatt.GATT_SUCCESS, value)
        }

        @Deprecated("Deprecated in API 33")
        override fun onCharacteristicRead(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            status: Int,
        ) {
            @Suppress("DEPRECATION")
            completeOp(status == BluetoothGatt.GATT_SUCCESS, characteristic.value)
        }

        override fun onCharacteristicWrite(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            status: Int,
        ) {
            completeOp(status == BluetoothGatt.GATT_SUCCESS, null)
        }

        override fun onCharacteristicChanged(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            value: ByteArray,
        ) {
            handleStatusBytes(value)
        }

        @Deprecated("Deprecated in API 33")
        override fun onCharacteristicChanged(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
            @Suppress("DEPRECATION")
            characteristic.value?.let { handleStatusBytes(it) }
        }
    }

    private fun handleStatusBytes(bytes: ByteArray) {
        if (bytes.isEmpty()) return
        val code = bytes[0]
        synchronized(opLock) {
            val l = statusWaitLatch
            if (l != null && statusWaitCodes.contains(code)) {
                statusWaitResult = code
                statusWaitLatch = null
                l.countDown()
            }
        }
        emitStatus(bytes)
    }

    private fun completeOp(ok: Boolean, data: ByteArray?) {
        synchronized(opLock) {
            pendingOk = ok
            pendingBytes.set(data)
            pendingLatch?.countDown()
            pendingLatch = null
        }
    }

    private fun writeDescriptorCompat(g: BluetoothGatt, d: BluetoothGattDescriptor, value: ByteArray) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            g.writeDescriptor(d, value)
        } else {
            @Suppress("DEPRECATION")
            d.value = value
            @Suppress("DEPRECATION")
            g.writeDescriptor(d)
        }
    }

    private fun writeCharSync(ch: BluetoothGattCharacteristic?, bytes: ByteArray, withResponse: Boolean): Boolean {
        val g = gatt ?: return false
        if (ch == null || !isConnected) return false
        val writeType = if (withResponse) {
            BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
        } else {
            BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
        }
        val latch = CountDownLatch(1)
        synchronized(opLock) {
            pendingLatch = latch
            pendingOk = false
        }
        val started = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            g.writeCharacteristic(ch, bytes, writeType) == BluetoothGatt.GATT_SUCCESS
        } else {
            @Suppress("DEPRECATION")
            ch.writeType = writeType
            @Suppress("DEPRECATION")
            ch.value = bytes
            @Suppress("DEPRECATION")
            g.writeCharacteristic(ch)
        }
        if (!started) {
            synchronized(opLock) { pendingLatch = null }
            return false
        }
        latch.await(2500, TimeUnit.MILLISECONDS)
        return pendingOk
    }

    fun readInfoSync(): ByteArray? = readCharSync(chInfo)
    fun readConfigSync(): ByteArray? = readCharSync(chConfig)

    private fun readCharSync(ch: BluetoothGattCharacteristic?): ByteArray? {
        val g = gatt ?: return null
        if (ch == null || !isConnected) return null
        val latch = CountDownLatch(1)
        synchronized(opLock) {
            pendingLatch = latch
            pendingOk = false
            pendingBytes.set(null)
        }
        if (!g.readCharacteristic(ch)) {
            synchronized(opLock) { pendingLatch = null }
            return null
        }
        latch.await(2500, TimeUnit.MILLISECONDS)
        return if (pendingOk) pendingBytes.get() else null
    }

    fun writeConfigAsync(bytes: ByteArray) {
        worker.execute { writeCharSync(chConfig, bytes, withResponse = true) }
    }

    fun writeControlAsync(bytes: ByteArray) {
        worker.execute { writeControlSync(bytes) }
    }

    fun writeControlSync(bytes: ByteArray): Boolean = writeCharSync(chControl, bytes, withResponse = true)

    fun transferBlobSync(
        type: Byte,
        beginOp: Byte,
        commitOp: Byte,
        okCode: Byte,
        badCode: Byte,
        bytes: ByteArray,
    ): Boolean {
        if (!isConnected || chControl == null || chData == null) return false
        val sum = CharmProtocol.fletcher16(bytes)
        for (attempt in 0 until 2) {
            val chunk = if (attempt == 0) mtuPayload else minOf(80, mtuPayload)
            if (!writeControlSync(byteArrayOf(beginOp))) return false

            var off = 0
            var idx = 0
            val buf = ByteArray(chunk)
            var chunkFail = false
            while (off < bytes.size) {
                val len = minOf(chunk, bytes.size - off)
                System.arraycopy(bytes, off, buf, 0, len)
                val pkt = CharmProtocol.dataPacket(type, off, buf, len)
                if (!writeCharSync(chData, pkt, withResponse = false)) {
                    chunkFail = true
                    break
                }
                off += len
                idx++
                if (idx % 6 == 0) Thread.sleep(10)
            }
            if (chunkFail) continue

            val ackLatch = CountDownLatch(1)
            synchronized(opLock) {
                statusWaitLatch = ackLatch
                statusWaitCodes = byteArrayOf(okCode, badCode)
                statusWaitResult = 0
            }
            if (!writeControlSync(CharmProtocol.ctlCommit(commitOp, bytes.size, sum))) {
                synchronized(opLock) { statusWaitLatch = null }
                return false
            }
            if (ackLatch.await(4500, TimeUnit.MILLISECONDS) && statusWaitResult == okCode) {
                return true
            }
        }
        return false
    }

    fun syncVinylMediaAsync(assets: VinylAssets?, playing: Boolean) {
        worker.execute {
            if (!isConnected) return@execute
            if (!playing || assets == null) {
                lastPlayback = Triple(false, intArrayOf(0, 0, 0), intArrayOf(0, 0, 0))
                mainHandler.removeCallbacks(heartbeatRunnable)
                writeControlSync(CharmProtocol.ctlPlayback(false, intArrayOf(0, 0, 0), intArrayOf(0, 0, 0)))
                return@execute
            }

            if (assets.coverRgb565 != null) {
                transferBlobSync(
                    CharmProtocol.PKT_COVER,
                    CharmProtocol.OP_COVER_BEGIN,
                    CharmProtocol.OP_COVER_COMMIT,
                    CharmProtocol.ST_COVER_OK,
                    CharmProtocol.ST_COVER_BAD,
                    assets.coverRgb565,
                )
            } else {
                writeControlSync(byteArrayOf(CharmProtocol.OP_CLEAR_COVER))
            }

            transferBlobSync(
                CharmProtocol.PKT_RING,
                CharmProtocol.OP_RING_BEGIN,
                CharmProtocol.OP_RING_COMMIT,
                CharmProtocol.ST_RING_OK,
                CharmProtocol.ST_RING_BAD,
                assets.ring1bpp,
            )

            lastPlayback = Triple(true, assets.accentRgb, assets.textRgb)
            writeControlSync(CharmProtocol.ctlPlayback(true, assets.accentRgb, assets.textRgb))
            mainHandler.removeCallbacks(heartbeatRunnable)
            mainHandler.postDelayed(heartbeatRunnable, 9000L)
        }
    }

    private fun startForegroundService() {
        val intent = Intent(appContext, CharmForegroundService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            appContext.startForegroundService(intent)
        } else {
            appContext.startService(intent)
        }
    }

    companion object {
        @Volatile private var instance: CharmBleManager? = null
        fun get(context: Context): CharmBleManager {
            return instance ?: synchronized(this) {
                instance ?: CharmBleManager(context.applicationContext).also { instance = it }
            }
        }
    }
}
