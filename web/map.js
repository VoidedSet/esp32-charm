// Minimalist OpenStreetMap vector-road fetcher, compact BLE packet codec, and organic stage/240px map renderers.
import { MAP_MAX_BYTES } from './protocol.js';

export const TIME_MODES = ['day', 'evening', 'night'];

export function getTimeOfDay(override = 'auto', date = new Date()) {
  const idx = TIME_MODES.indexOf(override);
  if (idx >= 0) return { key: TIME_MODES[idx], id: idx };
  const h = date.getHours();
  if (h >= 6 && h < 17) return { key: 'day', id: 0 };
  if (h >= 17 && h < 21) return { key: 'evening', id: 1 };
  return { key: 'night', id: 2 };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Deterministic architectural street grid + boulevard fallback in [0..240] space. */
export function generateDemoRoads(seed = 1) {
  const s = ((seed % 97) - 48) * 0.08;
  const shift = (pts, dx = 0, dy = 0) => pts.map(([x, y]) => [
    clamp(Math.round(x + dx), 0, 240),
    clamp(Math.round(y + dy), 0, 240),
  ]);
  return [
    // Major avenues
    { cls: 2, pts: shift([[4, 152 + s * 6], [62, 134], [122, 118], [182, 98], [236, 72]]) },
    { cls: 2, pts: shift([[84, 6], [102, 64], [118, 120], [134, 176], [156, 236]]) },
    { cls: 2, pts: shift([[16, 46], [78, 66], [142, 74], [204, 62], [236, 48]]) },
    // Secondary streets
    { cls: 1, pts: shift([[12, 96], [68, 92], [126, 86], [184, 88], [232, 112]]) },
    { cls: 1, pts: shift([[22, 204], [84, 178], [146, 156], [216, 144]]) },
    { cls: 1, pts: shift([[48, 16], [58, 78], [68, 134], [60, 206]]) },
    { cls: 1, pts: shift([[172, 14], [178, 76], [186, 146], [198, 224]]) },
    { cls: 1, pts: shift([[24, 174], [94, 210], [176, 206], [228, 186]]) },
    // Minor alleys & blocks
    { cls: 0, pts: shift([[58, 42], [114, 38], [174, 44]]) },
    { cls: 0, pts: shift([[24, 120], [66, 116], [106, 110]]) },
    { cls: 0, pts: shift([[136, 128], [182, 124], [222, 128]]) },
    { cls: 0, pts: shift([[82, 154], [124, 194], [176, 188]]) },
    { cls: 0, pts: shift([[132, 54], [142, 108], [154, 162]]) },
    { cls: 0, pts: shift([[94, 132], [90, 184], [94, 230]]) },
    { cls: 0, pts: shift([[16, 68], [38, 106], [34, 156]]) },
    { cls: 0, pts: shift([[198, 84], [214, 136], [206, 192]]) },
  ];
}

function rdp(pts, eps) {
  if (pts.length <= 2) return pts;
  const [ax, ay] = pts[0];
  const [bx, by] = pts[pts.length - 1];
  const dx = bx - ax, dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let maxD = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    const d = lenSq < 1e-6
      ? Math.hypot(px - ax, py - ay)
      : Math.hypot(
          px - (ax + clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1) * dx),
          py - (ay + clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1) * dy),
        );
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > eps) {
    return rdp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(rdp(pts.slice(idx), eps));
  }
  return [pts[0], pts[pts.length - 1]];
}

function classifyHighway(hw) {
  if (!hw) return 0;
  if (hw === 'motorway' || hw === 'trunk' || hw === 'primary' || hw === 'motorway_link' || hw === 'primary_link') return 2;
  if (hw === 'secondary' || hw === 'tertiary' || hw === 'secondary_link' || hw === 'tertiary_link') return 1;
  return 0;
}

const osmCache = new Map();
const areaCache = new Map();
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

/** Fetch nearby OpenStreetMap roads via Overpass API and project into [0..240] vector polylines. */
export async function fetchOsmRoads(lat, lon, radiusM = 520) {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)},${radiusM}`;
  if (osmCache.has(key)) return osmCache.get(key);

  const query = `[out:json][timeout:6];way["highway"](around:${Math.round(radiusM)},${lat.toFixed(6)},${lon.toFixed(6)});out body;>;out skel qt;`;
  let json = null;

  for (const url of OVERPASS_ENDPOINTS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
        signal: ctrl.signal,
      });
      if (res.ok) { json = await res.json(); break; }
    } catch {
      // Try next mirror or fall back to procedural roads
    } finally {
      clearTimeout(timer);
    }
  }

  if (!json || !Array.isArray(json.elements)) {
    const demo = generateDemoRoads(Math.abs(Math.round((lat + lon) * 100)));
    return { roads: demo, stageRoads: demo, source: 'demo' };
  }

  const nodes = new Map();
  const ways = [];
  for (const el of json.elements) {
    if (el.type === 'node') nodes.set(el.id, [el.lat, el.lon]);
    else if (el.type === 'way' && Array.isArray(el.nodes) && el.nodes.length >= 2) ways.push(el);
  }

  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.cos((lat * Math.PI) / 180);
  const scalePx = 120 / radiusM;
  const stageRoads = [];

  for (const w of ways) {
    const hw = w.tags?.highway;
    if (hw === 'footway' || hw === 'cycleway' || hw === 'path' || hw === 'steps' || hw === 'service') continue;
    const cls = classifyHighway(hw);
    const pts = [];
    for (const nid of w.nodes) {
      const ll = nodes.get(nid);
      if (!ll) continue;
      const xM = (ll[1] - lon) * mPerDegLon;
      const yM = (ll[0] - lat) * mPerDegLat;
      const px = Math.round(120 + xM * scalePx);
      const py = Math.round(120 - yM * scalePx);
      if (px < -40 || px > 280 || py < -40 || py > 280) continue;
      pts.push([clamp(px, 0, 240), clamp(py, 0, 240)]);
    }
    if (pts.length < 2) continue;
    const simp = rdp(pts, 1.8);
    if (simp.length >= 2) stageRoads.push({ cls, pts: simp.slice(0, 64) });
  }

  stageRoads.sort((a, b) => b.cls - a.cls || b.pts.length - a.pts.length);
  const bleRoads = [];
  let bytesUsed = 12;
  for (const r of stageRoads) {
    const cost = 2 + r.pts.length * 2;
    if (bytesUsed + cost > MAP_MAX_BYTES || bleRoads.length >= 250) break;
    bleRoads.push(r);
    bytesUsed += cost;
  }

  if (bleRoads.length === 0) {
    const demo = generateDemoRoads(Math.abs(Math.round((lat + lon) * 100)));
    return { roads: demo, stageRoads: demo, source: 'demo' };
  }
  const result = { roads: bleRoads, stageRoads, source: 'live' };
  osmCache.set(key, result);
  return result;
}

/** Reverse-geocode (lat, lon) via OpenStreetMap Nominatim to a lowercase neighborhood/area name. */
export async function fetchAreaName(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 'nearby';
  const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (areaCache.has(key)) return areaCache.get(key);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&zoom=14`;
    const res = await fetch(url, { signal: ctrl.signal });
    if (res.ok) {
      const data = await res.json();
      const a = data?.address || {};
      const raw = a.neighbourhood || a.suburb || a.city_district || a.quarter || a.town || a.city || data?.name || 'nearby';
      const clean = String(raw).trim().toLowerCase();
      if (clean) {
        areaCache.set(key, clean);
        return clean;
      }
    }
  } catch {
    // Graceful fallback when offline
  } finally {
    clearTimeout(timer);
  }
  return 'nearby';
}

/** Pack road polylines + metadata into a compact <= 4096 B binary packet for ESP32 BLE. */
export function encodeMapPacket(roads, opts = {}) {
  const timeOfDay = (opts.timeOfDay ?? 0) & 3;
  const flags = (opts.hasFix ? 1 : 0) | (opts.sos ? 2 : 0);
  const heading = Math.round(opts.headingDeg ?? 0) & 0xffff;
  const scaleM = Math.round(opts.scaleMeters ?? 520) & 0xffff;
  const pin = opts.pinRgb || [249, 159, 5];

  const valid = [];
  let totalBytes = 12;
  for (const r of roads || []) {
    if (!r?.pts || r.pts.length < 2) continue;
    const count = Math.min(255, r.pts.length);
    const need = 2 + count * 2;
    if (totalBytes + need > MAP_MAX_BYTES || valid.length >= 255) break;
    valid.push({ cls: (r.cls ?? 0) & 3, pts: r.pts.slice(0, count) });
    totalBytes += need;
  }

  const out = new Uint8Array(totalBytes);
  out[0] = 1;
  out[1] = timeOfDay;
  out[2] = flags;
  out[3] = valid.length;
  out[4] = heading & 0xff;
  out[5] = (heading >> 8) & 0xff;
  out[6] = scaleM & 0xff;
  out[7] = (scaleM >> 8) & 0xff;
  out[8] = clamp(Math.round(pin[0]), 0, 255);
  out[9] = clamp(Math.round(pin[1]), 0, 255);
  out[10] = clamp(Math.round(pin[2]), 0, 255);
  out[11] = 0;

  let off = 12;
  for (const r of valid) {
    out[off++] = r.cls;
    out[off++] = r.pts.length;
    for (const [x, y] of r.pts) {
      out[off++] = clamp(Math.round(x), 0, 240);
      out[off++] = clamp(Math.round(y), 0, 240);
    }
  }
  return out;
}

/** Decode a compact binary map packet into header + road polylines. */
export function decodeMapPacket(bytes) {
  if (!bytes || bytes.length < 12 || bytes[0] !== 1) return null;
  const timeOfDay = bytes[1] % 3;
  const flags = bytes[2];
  const roadCount = bytes[3];
  const headingDeg = bytes[4] | (bytes[5] << 8);
  const scaleMeters = bytes[6] | (bytes[7] << 8);
  const pinRgb = [bytes[8], bytes[9], bytes[10]];
  const roads = [];

  let off = 12;
  for (let i = 0; i < roadCount && off + 2 <= bytes.length; i++) {
    const cls = bytes[off++];
    const n = bytes[off++];
    if (off + n * 2 > bytes.length) break;
    const pts = [];
    for (let j = 0; j < n; j++) pts.push([bytes[off++], bytes[off++]]);
    if (pts.length >= 2) roads.push({ cls, pts });
  }
  return { version: 1, timeOfDay, flags, headingDeg, scaleMeters, pinRgb, roads };
}

// Cached organic uneven feathered mask (neither circle nor square)
let maskCanvas = null;
let maskKey = '';
function getOrganicMask(width, height) {
  const key = `${width}x${height}`;
  if (maskCanvas && maskKey === key) return maskCanvas;
  maskCanvas = document.createElement('canvas');
  maskCanvas.width = width;
  maskCanvas.height = height;
  maskKey = key;
  const mctx = maskCanvas.getContext('2d');
  const cx = width * 0.5;
  const cy = height * 0.5;
  const rx = width * 0.43;
  const ry = height * 0.42;

  // Build an organic uneven contour with multi-harmonic radii
  const traceOrganic = (scale) => {
    mctx.beginPath();
    const steps = 96;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const wobble = 1
        + 0.12 * Math.sin(2 * a + 0.7)
        + 0.08 * Math.cos(3 * a - 0.5)
        + 0.055 * Math.sin(5 * a + 1.4)
        + 0.035 * Math.cos(7 * a - 0.9);
      const px = cx + Math.cos(a) * rx * wobble * scale;
      const py = cy + Math.sin(a) * ry * wobble * scale;
      if (i === 0) mctx.moveTo(px, py);
      else mctx.lineTo(px, py);
    }
    mctx.closePath();
  };

  // Multi-layered soft feather so edges dissolve organically into #06070a
  const blurPx = Math.max(18, Math.round(Math.min(width, height) * 0.055));
  mctx.save();
  mctx.filter = `blur(${blurPx}px)`;
  mctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
  traceOrganic(0.92);
  mctx.fill();
  mctx.filter = `blur(${Math.round(blurPx * 0.55)}px)`;
  mctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  traceOrganic(0.76);
  mctx.fill();
  mctx.restore();

  return maskCanvas;
}

/** Draw the full-stage organic-edged editorial vector map with cursor spotlight & idle light motes. */
export function drawStageMap(ctx, width, height, state, pinRgb, now) {
  const roads = state.roads || [];
  const zoom = clamp(state.zoomProgress ?? 1, 0, 1);
  const [pr, pg, pb] = pinRgb || [249, 159, 5];

  const cx = width * 0.5 + (state.panX || 0) + (state.idleDriftX || 0);
  const cy = height * 0.5 + (state.panY || 0) + (state.idleDriftY || 0);

  // GTA 5-style pull-out camera scale (starts zoomed-in at 3.6x, settles to 1.0x)
  const camScale = Math.pow(3.6, 1 - zoom);
  const span = Math.max(width, height) * 0.78 * camScale;
  const s = span / 240;
  const ox = cx - span * 0.5;
  const oy = cy - span * 0.5;

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Subtle dark editorial ground
  ctx.fillStyle = '#0b0e15';
  ctx.fillRect(0, 0, width, height);

  // Subtle eye-color atmospheric tint at map center
  const tint = ctx.createRadialGradient(cx, cy, 0, cx, cy, span * 0.55);
  tint.addColorStop(0, `rgba(${pr}, ${pg}, ${pb}, 0.08)`);
  tint.addColorStop(0.6, 'rgba(18, 22, 34, 0.04)');
  tint.addColorStop(1, 'rgba(6, 7, 10, 0)');
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, width, height);

  // Helper to stroke a road class pass
  const strokePass = (cls, strokeStyle, lineWidth) => {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (const road of roads) {
      if ((road.cls ?? 0) !== cls || road.pts.length < 2) continue;
      ctx.moveTo(ox + road.pts[0][0] * s, oy + road.pts[0][1] * s);
      for (let i = 1; i < road.pts.length; i++) {
        ctx.lineTo(ox + road.pts[i][0] * s, oy + road.pts[i][1] * s);
      }
    }
    ctx.stroke();
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Architectural road hierarchy
  strokePass(0, 'rgba(148, 166, 198, 0.16)', Math.max(1, 0.9 * s));
  strokePass(1, 'rgba(196, 210, 232, 0.34)', Math.max(1.5, 1.7 * s));
  // Subtle dark under-casing for major avenues
  strokePass(2, 'rgba(6, 8, 14, 0.72)', Math.max(3, 3.6 * s));
  strokePass(2, 'rgba(238, 243, 252, 0.72)', Math.max(2, 2.3 * s));

  // Cursor / touch proximity spotlight illuminating nearby roads
  if (state.pointerActive && Number.isFinite(state.pointerX) && Number.isFinite(state.pointerY)) {
    ctx.save();
    const spotR = Math.min(width, height) * 0.26;
    ctx.beginPath();
    ctx.arc(state.pointerX, state.pointerY, spotR, 0, Math.PI * 2);
    ctx.clip();
    strokePass(1, `rgba(${pr}, ${pg}, ${pb}, 0.28)`, Math.max(1.5, 1.8 * s));
    strokePass(2, `rgba(${pr}, ${pg}, ${pb}, 0.55)`, Math.max(2.2, 2.6 * s));
    ctx.restore();
  }

  // Soft dark vignette around perimeter before organic edge mask
  const vig = ctx.createRadialGradient(
    width * 0.5, height * 0.5, Math.min(width, height) * 0.18,
    width * 0.5, height * 0.5, Math.max(width, height) * 0.56,
  );
  vig.addColorStop(0, 'rgba(6, 7, 10, 0)');
  vig.addColorStop(1, 'rgba(6, 7, 10, 0.78)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  // Apply uneven organic feathered mask so edges dissolve naturally into #06070a
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(getOrganicMask(width, height), 0, 0);
  ctx.restore();
}

/** Render the 240x240 GC9A01 vector map preview for Dev Studio (matches ESP32 firmware). */
export function drawMapPreview240(ctx, packetBytes, now) {
  const decoded = decodeMapPacket(packetBytes);
  const roads = decoded ? decoded.roads : generateDemoRoads(1);
  const [pr, pg, pb] = decoded ? decoded.pinRgb : [249, 159, 5];

  ctx.save();
  ctx.clearRect(0, 0, 240, 240);
  ctx.beginPath();
  ctx.arc(120, 120, 120, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = '#0a0c12';
  ctx.fillRect(0, 0, 240, 240);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const styles = [
    { stroke: 'rgba(130, 146, 174, 0.25)', width: 1 },
    { stroke: 'rgba(176, 192, 218, 0.50)', width: 1.8 },
    { stroke: 'rgba(232, 238, 248, 0.88)', width: 2.8 },
  ];
  for (let cls = 0; cls <= 2; cls++) {
    ctx.strokeStyle = styles[cls].stroke;
    ctx.lineWidth = styles[cls].width;
    ctx.beginPath();
    for (const r of roads) {
      if ((r.cls ?? 0) !== cls || r.pts.length < 2) continue;
      ctx.moveTo(r.pts[0][0], r.pts[0][1]);
      for (let i = 1; i < r.pts.length; i++) ctx.lineTo(r.pts[i][0], r.pts[i][1]);
    }
    ctx.stroke();
  }

  // Miniature charm-face avatar at center (matches ESP32 renderer)
  const blink = (now % 3400) < 130 ? 0.2 : 1;
  ctx.fillStyle = '#05060a';
  ctx.beginPath();
  ctx.arc(120, 120, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = `rgba(${pr}, ${pg}, ${pb}, 0.55)`;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = `rgb(${pr}, ${pg}, ${pb})`;
  ctx.beginPath();
  ctx.ellipse(116, 120, 2.2, 2.4 * blink, 0, 0, Math.PI * 2);
  ctx.ellipse(124, 120, 2.2, 2.4 * blink, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}
