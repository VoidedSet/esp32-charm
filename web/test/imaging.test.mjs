import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rgbaToRgb565BE, dominantColor, vinylPalette, contrastRatio, packRing1bpp, planRing, formatRingLabel,
} from '../imaging.js';

test('rgbaToRgb565BE encodes RGB565 big-endian and composites alpha on black', () => {
  // 4 pixels: pure red, pure green, pure blue, 50% white
  const rgba = new Uint8Array([
    255,   0,   0, 255,
      0, 255,   0, 255,
      0,   0, 255, 255,
    255, 255, 255, 128,
  ]);
  const out = rgbaToRgb565BE(rgba, 2, 2);
  assert.equal(out.length, 8);
  // Red: 0xF800 -> BE [0xF8, 0x00]
  assert.deepEqual([...out.subarray(0, 2)], [0xf8, 0x00]);
  // Green: 0x07E0 -> BE [0x07, 0xE0]
  assert.deepEqual([...out.subarray(2, 4)], [0x07, 0xe0]);
  // Blue: 0x001F -> BE [0x00, 0x1F]
  assert.deepEqual([...out.subarray(4, 6)], [0x00, 0x1f]);
  // 50% white -> mid grey, non-zero & symmetric
  const grey = (out[6] << 8) | out[7];
  assert.ok(grey > 0 && grey < 0xffff);
});

test('dominantColor finds vivid hue on dark background and handles greyscale/empty', () => {
  // 90% black pixels, 10% vivid magenta
  const rgba = new Uint8Array(100 * 4);
  for (let i = 0; i < 100; i++) {
    rgba[i * 4 + 3] = 255;
    if (i >= 90) {
      rgba[i * 4] = 230;
      rgba[i * 4 + 1] = 25;
      rgba[i * 4 + 2] = 170;
    }
  }
  const dom = dominantColor(rgba);
  assert.ok(dom[0] > 180 && dom[2] > 120 && dom[1] < 80, `unexpected color ${dom}`);

  // Greyscale fallback
  const grey = new Uint8Array(16 * 4);
  for (let i = 0; i < 16; i++) {
    grey[i * 4] = grey[i * 4 + 1] = grey[i * 4 + 2] = 90;
    grey[i * 4 + 3] = 255;
  }
  assert.deepEqual(dominantColor(grey), [200, 200, 200]);

  // Transparent fallback
  const empty = new Uint8Array(16 * 4);
  assert.deepEqual(dominantColor(empty, [1, 2, 3]), [1, 2, 3]);
});

test('packRing1bpp packs MSB-first bits and respects alpha threshold', () => {
  const w = 16, h = 2;
  const rgba = new Uint8Array(w * h * 4);
  // Row 0: x=0 (alpha 255), x=7 (alpha 110), x=8 (alpha 109 - ignored), x=15 (alpha 200)
  rgba[0 * 4 + 3] = 255;
  rgba[7 * 4 + 3] = 110;
  rgba[8 * 4 + 3] = 109;
  rgba[15 * 4 + 3] = 200;
  // Row 1: x=1 (alpha 255)
  rgba[(w + 1) * 4 + 3] = 255;

  const packed = packRing1bpp(rgba, w, h);
  assert.deepEqual([...packed], [0b10000001, 0b00000001, 0b01000000, 0]);
});

test('planRing repeats short titles, shrinks medium titles, and truncates very long ones', () => {
  const short = planRing(200);
  assert.equal(short.count, 4);
  assert.equal(short.scale, 1);
  assert.equal(short.truncate, false);

  const med = planRing(1200);
  assert.equal(med.count, 1);
  assert.ok(med.scale >= 0.6 && med.scale < 1);
  assert.equal(med.truncate, false);

  const long = planRing(2400);
  assert.equal(long.count, 1);
  assert.equal(long.scale, 0.6);
  assert.equal(long.truncate, true);
});

test('vinylPalette produces vivid accent and readable high-contrast dark text', () => {
  const rgba = new Uint8Array(64 * 4);
  for (let i = 0; i < 64; i++) {
    rgba[i * 4] = 240;
    rgba[i * 4 + 1] = 86;
    rgba[i * 4 + 2] = 74;
    rgba[i * 4 + 3] = 255;
  }
  const pal = vinylPalette(rgba);
  assert.ok(Math.max(...pal.accent) >= 205);
  assert.ok(contrastRatio(pal.accent, pal.text) >= 5.0);
});

test('formatRingLabel uppercases and adds NOW PLAYING for short tracks', () => {
  assert.equal(formatRingLabel('Water', 'Tyla'), 'WATER • TYLA • NOW PLAYING');
  assert.equal(
    formatRingLabel('A Very Long Song Title That Exceeds Limit', 'Artist Name'),
    'A VERY LONG SONG TITLE THAT EXCEEDS LIMIT • ARTIST NAME',
  );
  assert.equal(formatRingLabel('', ''), 'NOW PLAYING');
});
