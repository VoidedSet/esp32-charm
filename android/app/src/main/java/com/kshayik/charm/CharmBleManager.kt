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
        fun onConnectionError(message: String)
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

    @Volatile private var gatt: BluetoothGatt? = null
    @Volatile private var authenticated = false
    @Volatile private var mediaReady = false
    private var chConfig: BluetoothGattCharacteristic? = null
    private var chControl: BluetoothGattCharacteristic? = null
    private var chData: BluetoothGattCharacteristic? = null
    private var chStatus: BluetoothGattCharacteristic? = null
    private var chInfo: BluetoothGattCharacteristic? = null

    private var mtuPayload = 17 // Default MTU 23 less ATT and Charm packet headers
    private var discoveryStarted = false
    private val discoveryFallback = Runnable { gatt?.let { discover(it) } }
    private val connectionTimeout = Runnable { failConnection("Charm connection timed out. Try again nearby.") }
    private var nearbyDevice: BluetoothDevice? = null
    private val useNearbyDevice = Runnable { if (scanning) nearbyDevice?.let { connectToDevice(it) } }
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

    private fun failConnection(message: String) {
        stopScan()
        disconnectInternal()
        synchronized(listeners) { listeners.toList() }.forEach { it.onConnectionError(message) }
    }

    fun startConnectOrScan() {
        if (isConnected) return emitConnected(deviceName)
        if (scanning || gatt != null) return
        try {
            if (btAdapter?.isEnabled != true) return failConnection("Turn on Bluetooth to connect to Charm")
            startScan()
        } catch (e: RuntimeException) {
            failConnection("Check Bluetooth permissions and try again.")
        }
    }

    private val scanCallback = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) {
            if (!scanning) return
            // Prefer the previous device, but never wait indefinitely for a stale address.
            val saved = prefs.getString("last_mac", null)
            if (saved == null || result.device.address == saved) {
                connectToDevice(result.device)
            } else if (nearbyDevice == null) {
                nearbyDevice = result.device
                mainHandler.postDelayed(useNearbyDevice, 1800L)
            }
        }

        override fun onScanFailed(errorCode: Int) {
            if (scanning) failConnection("BLE scan failed ($errorCode)")
        }
    }

    private fun startScan() {
        val scanner = btAdapter?.bluetoothLeScanner ?: run {
            failConnection("BLE scanner unavailable")
            return
        }
        if (scanning) return
        scanning = true
        emitLog("Scanning for Charm...")
        val service = ScanFilter.Builder().setServiceUuid(ParcelUuid(CharmProtocol.UUID_SERVICE)).build()
        val beacon = ScanFilter.Builder().setManufacturerData(0xffff, byteArrayOf(0x43, 0x48, 1)).build()
        val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
        scanner.startScan(listOf(service, beacon), settings, scanCallback)
        scanTimeoutRunnable = Runnable {
            if (scanning) {
                failConnection("Charm not found. Check Bluetooth, location and whether another phone is connected.")
            }
        }
        mainHandler.postDelayed(scanTimeoutRunnable!!, 10000L)
    }

    private fun stopScan() {
        mainHandler.removeCallbacks(useNearbyDevice)
        nearbyDevice = null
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
        disconnectInternal()
        try {
            deviceName = device.name ?: "Charm"
            emitLog("Connecting to $deviceName...")
            gatt = device.connectGatt(appContext, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
                ?: return failConnection("Android could not open the Charm connection.")
            mainHandler.postDelayed(connectionTimeout, 12000L)
        } catch (e: RuntimeException) {
            failConnection("Could not connect. Check Bluetooth and Nearby devices permissions.")
        }
    }

    fun disconnect(forget: Boolean = true) {
        stopScan()
        if (forget) prefs.edit().remove("last_mac").apply()
        disconnectInternal()
        emitDisconnected()
    }

    private fun disconnectInternal() {
        mainHandler.removeCallbacks(connectionTimeout)
        mainHandler.removeCallbacks(discoveryFallback)
        discoveryStarted = false
        mtuPayload = 17
        val connected = isConnected
        isConnected = false
        authenticated = false
        mediaReady = false
        if (connected) appContext.stopService(Intent(appContext, CharmForegroundService::class.java))
        mainHandler.removeCallbacks(heartbeatRunnable)
        lastPlayback = null
        synchronized(opLock) {
            pendingOk = false
            pendingLatch?.countDown()
            pendingLatch = null
            statusWaitResult = 0
            statusWaitLatch?.countDown()
            statusWaitLatch = null
        }
        gatt?.let {
            try { it.disconnect() } catch (_: Throwable) {}
            try { it.close() } catch (_: Throwable) {}
        }
        gatt = null
        chConfig = null; chControl = null; chData = null; chStatus = null; chInfo = null
    }

    private fun discover(g: BluetoothGatt) {
        if (discoveryStarted) return
        discoveryStarted = true
        mainHandler.removeCallbacks(discoveryFallback)
        if (!g.discoverServices()) failConnection("Could not start Charm service discovery.")
    }

    // Keep setup and teardown on the main thread. Ignore late callbacks from previous sessions.
    private fun setup(g: BluetoothGatt, block: () -> Unit) {
        mainHandler.post {
            if (gatt === g) {
                try {
                    block()
                } catch (e: RuntimeException) {
                    failConnection("Bluetooth setup failed. Check permissions and reconnect.")
                }
            }
        }
    }

    private val gattCallback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) = setup(g) {
            if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                deviceName = g.device.name ?: "Charm"
                g.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH)
                if (g.requestMtu(247)) mainHandler.postDelayed(discoveryFallback, 1800L)
                else discover(g)
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
                if (!isConnected) return@setup failConnection("Charm connection failed ($status). Try again nearby.")
                disconnectInternal()
                emitDisconnected()
            }
        }

        override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) = setup(g) {
            if (status == BluetoothGatt.GATT_SUCCESS) mtuPayload = (mtu - 6).coerceIn(17, 180)
            discover(g)
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) = setup(g) {
            if (status != BluetoothGatt.GATT_SUCCESS) {
                return@setup failConnection("Could not discover Charm services ($status).")
            }
            val svc = g.getService(CharmProtocol.UUID_SERVICE)
            if (svc == null) {
                return@setup failConnection("Charm GATT service not found")
            }
            chConfig = svc.getCharacteristic(CharmProtocol.UUID_CONFIG)
            chControl = svc.getCharacteristic(CharmProtocol.UUID_CONTROL)
            chData = svc.getCharacteristic(CharmProtocol.UUID_DATA)
            chStatus = svc.getCharacteristic(CharmProtocol.UUID_STATUS)
            chInfo = svc.getCharacteristic(CharmProtocol.UUID_INFO)

            val st = chStatus
            val cccd = st?.getDescriptor(CharmProtocol.UUID_CCCD)
            if (st == null || cccd == null || chInfo == null || chControl == null || chConfig == null || chData == null) {
                return@setup failConnection("Charm is missing required BLE characteristics.")
            }
            if (!g.setCharacteristicNotification(st, true) ||
                !writeDescriptorCompat(g, cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)) {
                failConnection("Could not enable Charm pairing notifications.")
            }
        }

        override fun onDescriptorWrite(g: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) = setup(g) {
            if (status != BluetoothGatt.GATT_SUCCESS) {
                return@setup failConnection("Charm pairing notifications failed ($status).")
            }
            mainHandler.removeCallbacks(connectionTimeout)
            prefs.edit().putString("last_mac", g.device.address).apply()
            isConnected = true
            runCatching { startForegroundService() }.onFailure { emitLog("Background syncing unavailable") }
            emitConnected(deviceName)
        }

        override fun onCharacteristicRead(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            value: ByteArray,
            status: Int,
        ) {
            if (gatt === g) completeOp(status == BluetoothGatt.GATT_SUCCESS, value)
        }

        @Deprecated("Deprecated in API 33")
        override fun onCharacteristicRead(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            status: Int,
        ) {
            @Suppress("DEPRECATION")
            if (gatt === g) completeOp(status == BluetoothGatt.GATT_SUCCESS, characteristic.value)
        }

        override fun onCharacteristicWrite(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            status: Int,
        ) {
            if (gatt === g) completeOp(status == BluetoothGatt.GATT_SUCCESS, null)
        }

        override fun onCharacteristicChanged(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            value: ByteArray,
        ) {
            if (gatt === g) handleStatusBytes(value)
        }

        @Deprecated("Deprecated in API 33")
        override fun onCharacteristicChanged(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
            @Suppress("DEPRECATION")
            if (gatt === g) characteristic.value?.let { handleStatusBytes(it) }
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
        if (code == CharmProtocol.ST_PAIR_OK) authenticated = true
        emitStatus(bytes)
    }

    private fun enableMedia() {
        if (!isConnected || !authenticated || mediaReady) return
        mediaReady = true
        MediaSyncListenerService.requestSync()
    }

    private fun completeOp(ok: Boolean, data: ByteArray?) {
        synchronized(opLock) {
            pendingOk = ok
            pendingBytes.set(data)
            pendingLatch?.countDown()
            pendingLatch = null
        }
    }

    private fun writeDescriptorCompat(g: BluetoothGatt, d: BluetoothGattDescriptor, value: ByteArray): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            g.writeDescriptor(d, value) == BluetoothGatt.GATT_SUCCESS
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

    // WebView calls these on its bridge thread. Share the media queue since GATT
    // allows one pending operation at a time and callbacks share a single latch.
    fun readInfoSync(): ByteArray? = worker.submit<ByteArray?> {
        // Always request the complete value. Authenticated INFO can be longer
        // than the public read. Finish the config exchange before sending art.
        val info = readCharSync(chInfo)
        if (info != null && info.size >= 7 && (info.size == 7 || (info[7].toInt() and 2) == 0)) {
            authenticated = true
        }
        info
    }.get()

    fun readConfigSync(): ByteArray? = worker.submit<ByteArray?> {
        readCharSync(chConfig)?.also { enableMedia() }
    }.get()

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
        worker.execute {
            if (writeCharSync(chConfig, bytes, withResponse = true)) enableMedia()
        }
    }

    fun writeControlAsync(bytes: ByteArray) {
        val session = gatt ?: return
        worker.execute {
            if (session !== gatt) return@execute
            val ok = writeControlSync(bytes)
            if (ok && bytes.firstOrNull() == 0x42.toByte()) {
                mainHandler.post { if (session === gatt) disconnect() }
            }
        }
    }

    fun writeControlSync(bytes: ByteArray): Boolean = writeCharSync(chControl, bytes, withResponse = true)

    fun transferBlobSync(
        type: Byte, beginOp: Byte, commitOp: Byte, okCode: Byte, badCode: Byte, bytes: ByteArray,
    ): Boolean = worker.submit<Boolean> {
        transferBlob(type, beginOp, commitOp, okCode, badCode, bytes)
    }.get()

    private fun transferBlob(
        type: Byte,
        beginOp: Byte,
        commitOp: Byte,
        okCode: Byte,
        badCode: Byte,
        bytes: ByteArray,
    ): Boolean {
        val session = gatt ?: return false
        if (!isConnected || chControl == null || chData == null) return false
        val sum = CharmProtocol.fletcher16(bytes)
        for (attempt in 0 until 2) {
            if (session !== gatt) return false
            val chunk = if (attempt == 0) mtuPayload else minOf(80, mtuPayload)
            if (!writeControlSync(byteArrayOf(beginOp))) return false

            var off = 0
            var idx = 0
            val buf = ByteArray(chunk)
            var chunkFail = false
            while (off < bytes.size) {
                if (session !== gatt) return false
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
        if (!mediaReady) return
        val current = gatt
        worker.execute {
            if (!isConnected || !mediaReady || current !== gatt) return@execute
            if (!playing || assets == null) {
                lastPlayback = Triple(false, intArrayOf(0, 0, 0), intArrayOf(0, 0, 0))
                mainHandler.removeCallbacks(heartbeatRunnable)
                writeControlSync(CharmProtocol.ctlPlayback(false, intArrayOf(0, 0, 0), intArrayOf(0, 0, 0)))
                return@execute
            }

            if (assets.coverRgb565 != null) {
                transferBlob(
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

            if (current !== gatt || !mediaReady) return@execute
            transferBlob(
                CharmProtocol.PKT_RING,
                CharmProtocol.OP_RING_BEGIN,
                CharmProtocol.OP_RING_COMMIT,
                CharmProtocol.ST_RING_OK,
                CharmProtocol.ST_RING_BAD,
                assets.ring1bpp,
            )

            if (current !== gatt || !mediaReady) return@execute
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
