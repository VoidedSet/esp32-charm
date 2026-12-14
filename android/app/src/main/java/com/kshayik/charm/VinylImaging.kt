package com.kshayik.charm

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

data class VinylAssets(
    val coverRgb565: ByteArray?,
    val ring1bpp: ByteArray,
    val accentRgb: IntArray,
    val textRgb: IntArray,
)

object VinylImaging {
    fun buildAssets(title: String, artist: String, artwork: Bitmap?): VinylAssets {
        val label = formatRingLabel(title, artist)
        val ring = renderRing1bpp(label)
        if (artwork == null) {
            val accent = intArrayOf(242, 92, 80)
            val text = intArrayOf(48, 16, 18)
            return VinylAssets(null, ring, accent, text)
        }
        val cropped = centerCrop120(artwork)
        val pixels = IntArray(CharmProtocol.COVER_SIZE * CharmProtocol.COVER_SIZE)
        cropped.getPixels(pixels, 0, CharmProtocol.COVER_SIZE, 0, 0, CharmProtocol.COVER_SIZE, CharmProtocol.COVER_SIZE)
        val coverBytes = pixelsToRgb565BE(pixels)
        val (accent, text) = vinylPalette(pixels)
        if (cropped !== artwork) cropped.recycle()
        return VinylAssets(coverBytes, ring, accent, text)
    }

    private fun centerCrop120(src: Bitmap): Bitmap {
        val s = min(src.width, src.height)
        val x0 = (src.width - s) / 2
        val y0 = (src.height - s) / 2
        val out = Bitmap.createBitmap(CharmProtocol.COVER_SIZE, CharmProtocol.COVER_SIZE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(
            src,
            Rect(x0, y0, x0 + s, y0 + s),
            Rect(0, 0, CharmProtocol.COVER_SIZE, CharmProtocol.COVER_SIZE),
            paint,
        )
        return out
    }

    private fun pixelsToRgb565BE(pixels: IntArray): ByteArray {
        val out = ByteArray(pixels.size * 2)
        var o = 0
        for (px in pixels) {
            val a = Color.alpha(px) / 255f
            val r = (Color.red(px) * a).toInt()
            val g = (Color.green(px) * a).toInt()
            val b = (Color.blue(px) * a).toInt()
            val v = ((r and 0xF8) shl 8) or ((g and 0xFC) shl 3) or (b ushr 3)
            out[o++] = (v ushr 8).toByte()
            out[o++] = (v and 0xFF).toByte()
        }
        return out
    }

    private fun relLuminance(rgb: IntArray): Double {
        fun lin(c: Int): Double {
            val s = c / 255.0
            return if (s <= 0.03928) s / 12.92 else ((s + 0.055) / 1.055).pow(2.4)
        }
        return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])
    }

    private fun contrastRatio(a: IntArray, b: IntArray): Double {
        val la = relLuminance(a)
        val lb = relLuminance(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
    }

    fun vinylPalette(pixels: IntArray): Pair<IntArray, IntArray> {
        val bins = 24
        val w = DoubleArray(bins)
        val sr = DoubleArray(bins)
        val sg = DoubleArray(bins)
        val sb = DoubleArray(bins)
        val hsv = FloatArray(3)
        var tr = 0L
        var tg = 0L
        var tb = 0L
        var tn = 0L

        for (px in pixels) {
            if (Color.alpha(px) < 128) continue
            val r = Color.red(px)
            val g = Color.green(px)
            val b = Color.blue(px)
            tr += r; tg += g; tb += b; tn++
            Color.RGBToHSV(r, g, b, hsv)
            val s = hsv[1]
            val v = hsv[2]
            if (v < 0.18f || s < 0.22f) continue
            val wt = (s * s * (0.35f + v)).toDouble()
            val k = (floor((hsv[0] / (360f / bins)).toDouble()).toInt()) % bins
            w[k] += wt
            sr[k] += r * wt
            sg[k] += g * wt
            sb[k] += b * wt
        }

        var best = -1
        var bw = 0.0
        for (k in 0 until bins) {
            val sum = w[k] + 0.5 * (w[(k + 1) % bins] + w[(k + bins - 1) % bins])
            if (sum > bw) {
                bw = sum
                best = k
            }
        }

        var accent = if (best < 0 || bw < 1e-3) {
            if (tn == 0L) intArrayOf(242, 92, 80)
            else {
                val l = max(150, ((tr + tg + tb) / (3 * tn)).toInt())
                intArrayOf(l, l, l)
            }
        } else {
            intArrayOf(
                (sr[best] / w[best]).roundToInt(),
                (sg[best] / w[best]).roundToInt(),
                (sb[best] / w[best]).roundToInt(),
            )
        }

        val mx = accent.max()
        if (mx < 205) {
            val lift = 205.0 / max(mx, 1)
            accent = IntArray(3) { i -> min(255, (accent[i] * lift).roundToInt()) }
        }
        if (relLuminance(accent) < 0.22) {
            accent = IntArray(3) { i -> min(255, (accent[i] + (255 - accent[i]) * 0.28).roundToInt()) }
        }

        var text = IntArray(3) { i -> (accent[i] * 0.22).roundToInt() }
        var step = 0
        while (step < 12 && contrastRatio(accent, text) < 5.0) {
            text = IntArray(3) { i -> max(0, (text[i] * 0.72).toInt()) }
            step++
        }
        if (contrastRatio(accent, text) < 5.0) {
            text = intArrayOf(14, 12, 16)
        }
        return accent to text
    }

    fun formatRingLabel(title: String, artist: String): String {
        val clean: (String) -> String = { it.replace(Regex("\\s+"), " ").trim().uppercase() }
        val t = clean(title)
        val a = clean(artist)
        val parts = listOf(t, a).filter { it.isNotEmpty() }
        val core = if (parts.isEmpty()) "NOW PLAYING" else parts.joinToString(" • ")
        return if (core != "NOW PLAYING" && core.length <= 28) "$core • NOW PLAYING" else core
    }

    fun renderRing1bpp(text: String): ByteArray {
        val bmp = Bitmap.createBitmap(CharmProtocol.RING_W, CharmProtocol.RING_H, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = 20f
            letterSpacing = 0.09f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            textAlign = Paint.Align.LEFT
        }

        val stretch = 1.18f
        val sep = "   •   "
        var label = text.ifBlank { "NOW PLAYING" }.trim()
        fun measureUnit(s: String): Float = paint.measureText("$s$sep") * stretch

        var unitW = measureUnit(label)
        val gap = 12f
        var count = 1
        var scale = 1f
        if (unitW + gap <= CharmProtocol.RING_W) {
            count = max(1, (CharmProtocol.RING_W / (unitW + gap)).toInt())
        } else {
            val fitScale = (CharmProtocol.RING_W - gap) / unitW
            if (fitScale >= 0.6f) {
                scale = fitScale
            } else {
                val maxW = (CharmProtocol.RING_W - gap) / 0.6f
                while (label.length > 1 && measureUnit("$label…") > maxW) {
                    label = label.dropLast(1)
                }
                label = "$label…"
                scale = min(1f, (CharmProtocol.RING_W - gap) / measureUnit(label))
            }
        }

        val full = "$label$sep"
        val slotW = CharmProtocol.RING_W.toFloat() / count
        val drawnW = paint.measureText(full) * stretch * scale
        val fm = paint.fontMetrics
        val baseline = CharmProtocol.RING_H / 2f - (fm.ascent + fm.descent) / 2f + 0.5f

        for (i in 0 until count) {
            val x = i * slotW + (slotW - drawnW) / 2f
            canvas.save()
            canvas.translate(x, baseline)
            canvas.scale(stretch * scale, 1f)
            canvas.drawText(full, 0f, 0f, paint)
            canvas.restore()
        }

        val px = IntArray(CharmProtocol.RING_W * CharmProtocol.RING_H)
        bmp.getPixels(px, 0, CharmProtocol.RING_W, 0, 0, CharmProtocol.RING_W, CharmProtocol.RING_H)
        bmp.recycle()

        val out = ByteArray(CharmProtocol.RING_BYTES)
        for (y in 0 until CharmProtocol.RING_H) {
            for (x in 0 until CharmProtocol.RING_W) {
                if (Color.alpha(px[y * CharmProtocol.RING_W + x]) >= 110) {
                    val idx = y * CharmProtocol.RING_STRIDE + (x ushr 3)
                    out[idx] = (out[idx].toInt() or (0x80 ushr (x and 7))).toByte()
                }
            }
        }
        return out
    }
}
