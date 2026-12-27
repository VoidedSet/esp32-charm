package com.kshayik.charm

import java.util.UUID

object CharmProtocol {
    private const val SUFFIX = "-5b1e-4f6a-9d2c-1a8e0c4b7f00"

    val UUID_SERVICE: UUID = UUID.fromString("7c3a0001$SUFFIX")
    val UUID_CONFIG: UUID = UUID.fromString("7c3a0002$SUFFIX")
    val UUID_CONTROL: UUID = UUID.fromString("7c3a0003$SUFFIX")
    val UUID_DATA: UUID = UUID.fromString("7c3a0004$SUFFIX")
    val UUID_STATUS: UUID = UUID.fromString("7c3a0005$SUFFIX")
    val UUID_INFO: UUID = UUID.fromString("7c3a0006$SUFFIX")
    val UUID_CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

    const val COVER_SIZE = 120
    const val COVER_BYTES = COVER_SIZE * COVER_SIZE * 2
    const val RING_W = 1024
    const val RING_H = 24
    const val RING_STRIDE = RING_W / 8
    const val RING_BYTES = RING_STRIDE * RING_H

    const val OP_PLAYBACK: Byte = 0x01
    const val OP_COVER_BEGIN: Byte = 0x10
    const val OP_COVER_COMMIT: Byte = 0x11
    const val OP_RING_BEGIN: Byte = 0x12
    const val OP_RING_COMMIT: Byte = 0x13
    const val OP_CLEAR_COVER: Byte = 0x30

    const val ST_COVER_OK: Byte = 0x01
    const val ST_RING_OK: Byte = 0x02
    const val ST_PAIR_OK: Byte = 0x20
    const val ST_COVER_BAD: Byte = 0x81.toByte()
    const val ST_RING_BAD: Byte = 0x82.toByte()

    const val PKT_COVER: Byte = 1
    const val PKT_RING: Byte = 2

    fun fletcher16(bytes: ByteArray): Int {
        var s1 = 0
        var s2 = 0
        for (b in bytes) {
            s1 = (s1 + (b.toInt() and 0xFF)) % 255
            s2 = (s2 + s1) % 255
        }
        return (s2 shl 8) or s1
    }

    fun ctlPlayback(playing: Boolean, accentRgb: IntArray, textRgb: IntArray): ByteArray {
        return byteArrayOf(
            OP_PLAYBACK,
            if (playing) 1 else 0,
            accentRgb[0].coerceIn(0, 255).toByte(),
            accentRgb[1].coerceIn(0, 255).toByte(),
            accentRgb[2].coerceIn(0, 255).toByte(),
            textRgb[0].coerceIn(0, 255).toByte(),
            textRgb[1].coerceIn(0, 255).toByte(),
            textRgb[2].coerceIn(0, 255).toByte(),
        )
    }

    fun ctlCommit(op: Byte, len: Int, sum: Int): ByteArray {
        return byteArrayOf(
            op,
            (len and 0xFF).toByte(),
            ((len ushr 8) and 0xFF).toByte(),
            (sum and 0xFF).toByte(),
            ((sum ushr 8) and 0xFF).toByte(),
        )
    }

    fun dataPacket(type: Byte, offset: Int, payload: ByteArray, payloadLen: Int): ByteArray {
        val out = ByteArray(3 + payloadLen)
        out[0] = type
        out[1] = (offset and 0xFF).toByte()
        out[2] = ((offset ushr 8) and 0xFF).toByte()
        System.arraycopy(payload, 0, out, 3, payloadLen)
        return out
    }
}
