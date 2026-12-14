// Pure image helpers (no DOM) so they can be unit-tested in Node.
import { COVER_SIZE, RING_W, RING_H, RING_STRIDE } from './protocol.js';

// RGBA (w*h*4) -> RGB565, big-endian (high byte first), row-major.
export function rgbaToRgb565BE(rgba, w = COVER_SIZE, h = COVER_SIZE) {
  const out = new Uint8Array(w * h * 2);
  for (let i = 0, o = 0; i < w * h; i++, o += 2) {
    const a = rgba[i * 4 + 3] / 255;                       // composite on black
    const r = rgba[i * 4] * a, g = rgba[i * 4 + 1] * a, b = rgba[i * 4 + 2] * a;
    const v = ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3);
    out[o] = v >> 8; out[o + 1] = v & 255;
  }
  return out;
}

function hsvOf(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d + 6) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [h * 60, mx ? d / mx : 0, mx / 255];
}

function relLuminance([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a, b) {
  const la = relLuminance(a);
  const lb = relLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Saturation/brightness-weighted hue histogram -> vivid dominant colour, [r,g,b].
export function dominantColor(rgba, fallback = [255, 176, 0]) {
  const BINS = 24;
  const w = new Float64Array(BINS), sr = new Float64Array(BINS), sg = new Float64Array(BINS), sb = new Float64Array(BINS);
  let tr = 0, tg = 0, tb = 0, tn = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    tr += r; tg += g; tb += b; tn++;
    const [h, s, v] = hsvOf(r, g, b);
    if (v < 0.18 || s < 0.22) continue;                     // ignore near-black / greys
    const wt = s * s * (0.35 + v);
    const k = Math.floor(h / (360 / BINS)) % BINS;
    w[k] += wt; sr[k] += r * wt; sg[k] += g * wt; sb[k] += b * wt;
  }
  let best = -1, bw = 0;
  for (let k = 0; k < BINS; k++) {                          // smooth with neighbours so a hue split across bins still wins
    const sum = w[k] + 0.5 * (w[(k + 1) % BINS] + w[(k + BINS - 1) % BINS]);
    if (sum > bw) { bw = sum; best = k; }
  }
  let rgb;
  if (best < 0 || bw < 1e-3) {
    if (!tn) return fallback;
    const m = tr / tn, g = tg / tn, b = tb / tn;            // greyscale art: use its brightness
    const l = Math.max(150, Math.round((m + g + b) / 3));
    rgb = [l, l, l];
  } else {
    rgb = [sr[best] / w[best], sg[best] / w[best], sb[best] / w[best]];
  }
  // lift to a bright, ring-friendly level
  const mx = Math.max(...rgb);
  const k = mx < 200 ? 200 / Math.max(mx, 1) : 1;
  return rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * k))));
}

// Compute vivid ribbon accent + album-harmonized dark high-contrast text color.
export function vinylPalette(rgba, fallback = [242, 92, 80]) {
  let accent = dominantColor(rgba, fallback);
  const mx = Math.max(...accent);
  if (mx < 205) {
    const lift = 205 / Math.max(mx, 1);
    accent = accent.map((c) => Math.min(255, Math.round(c * lift)));
  }
  // Ensure ribbon stays bright enough so dark ink has crisp readability
  if (relLuminance(accent) < 0.22) {
    accent = accent.map((c) => Math.min(255, Math.round(c + (255 - c) * 0.28)));
  }
  let text = accent.map((c) => Math.round(c * 0.22));
  for (let step = 0; step < 12 && contrastRatio(accent, text) < 5.0; step++) {
    text = text.map((c) => Math.max(0, Math.floor(c * 0.72)));
  }
  if (contrastRatio(accent, text) < 5.0) text = [14, 12, 16];
  return { accent, text };
}

// RGBA strip (w*h*4) -> 1-bit packed bytes, MSB = leftmost column, ink where alpha >= 110.
export function packRing1bpp(rgba, w = RING_W, h = RING_H) {
  const out = new Uint8Array((w / 8) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] >= 110) out[y * (w / 8) + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return out;
}

export function formatRingLabel(title, artist) {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const t = clean(title);
  const a = clean(artist);
  const core = [t, a].filter(Boolean).join(' • ') || 'NOW PLAYING';
  if (core !== 'NOW PLAYING' && core.length <= 28) {
    return `${core} • NOW PLAYING`;
  }
  return core;
}

// How to lay text (measured width in strip px, after stretch) onto the ring so it wraps seamlessly.
export function planRing(textW, gap = 36, ringW = RING_W) {
  if (textW + gap <= ringW) {
    const count = Math.max(1, Math.floor(ringW / (textW + gap)));
    return { count, unitW: ringW / count, scale: 1, truncate: false };
  }
  const scale = (ringW - gap) / textW;
  if (scale >= 0.6) return { count: 1, unitW: ringW, scale, truncate: false };
  return { count: 1, unitW: ringW, scale: 0.6, truncate: true };
}

// ---------------- DOM helpers (browser only) ----------------
const STRETCH = 1.18;   // slight horizontal compensation for circular arc, keeping glyphs tall & sharp

export function renderRingBitmap(text) {
  const c = document.createElement('canvas');
  c.width = RING_W; c.height = RING_H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, RING_W, RING_H);
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.font = '700 20px "Plus Jakarta Sans", "DM Sans", system-ui, "Noto Sans", sans-serif';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '1.8px';
  const sep = '   •   ';
  const measure = (t) => ctx.measureText(t).width * STRETCH;
  const measureUnit = (t) => measure(`${t}${sep}`);
  let t = (text || 'NOW PLAYING').trim();
  let plan = planRing(measureUnit(t), 12);
  if (plan.truncate) {
    const maxW = (RING_W - 12) / 0.6;
    while (t.length > 1 && measureUnit(t + '…') > maxW) t = t.slice(0, -1);
    t += '…';
    plan = { count: 1, unitW: RING_W, scale: Math.min(1, (RING_W - 12) / measureUnit(t)), truncate: false };
  }
  const full = `${t}${sep}`;
  const w = measure(full) * plan.scale;
  for (let i = 0; i < plan.count; i++) {
    const x = i * plan.unitW + (plan.unitW - w) / 2;
    ctx.save();
    ctx.translate(x, RING_H / 2 + 1);
    ctx.scale(STRETCH * plan.scale, 1);
    ctx.fillText(full, 0, 0);
    ctx.restore();
  }
  const data = ctx.getImageData(0, 0, RING_W, RING_H).data;
  return { bytes: packRing1bpp(data), canvas: c };
}

// Image/Canvas source -> centre-cropped 120x120 RGBA ImageData
export function coverImageData(source) {
  const c = document.createElement('canvas');
  c.width = c.height = COVER_SIZE;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const sw = source.naturalWidth || source.width, sh = source.naturalHeight || source.height;
  const s = Math.min(sw, sh);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (sw - s) / 2, (sh - s) / 2, s, s, 0, 0, COVER_SIZE, COVER_SIZE);
  return ctx.getImageData(0, 0, COVER_SIZE, COVER_SIZE);
}

export function loadImage(url, cors = true) {
  return new Promise((res, rej) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('image failed to load'));
    img.src = url;
  });
}
