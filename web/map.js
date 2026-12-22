// Real CartoDB Voyager No-Labels (@2x) dark-graded tiles, IP/OSM location helpers, and ESP32 BLE vector codec.
import { MAP_MAX_BYTES } from './protocol.js';

export const TIME_MODES = ['day', 'evening', 'night'];
export const TILE_ZOOM = 15;
export const TILE_SIZE = 256;

export function getTimeOfDay(override = 'auto', date = new Date()) {
  const idx = TIME_MODES.indexOf(override);
  if (idx >= 0) return { key: TIME_MODES[idx], id: idx };
  const h = date.getHours();
  if (h >= 6 && h < 17) return { key: 'day', id: 0 };
  if (h >= 17 && h < 21) return { key: 'evening', id: 1 };
  return { key: 'night', id: 2 };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---- Web Mercator Slippy Tile Math (z = 15, 256 world units/tile) ----
const N_TILES = 1 << TILE_ZOOM;

export function latLonToWorld(lat, lon) {
  const x = ((lon + 180) / 360) * N_TILES * TILE_SIZE;
  const sinLat = Math.sin((clamp(lat, -85.05, 85.05) * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * N_TILES * TILE_SIZE;
  return { x, y };
}

export function worldToLatLon(wx, wy) {
  const lon = (wx / (N_TILES * TILE_SIZE)) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * wy) / (N_TILES * TILE_SIZE);
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lon };
}

export function tileBbox(tx, ty) {
  const w = worldToLatLon(tx * TILE_SIZE, (ty + 1) * TILE_SIZE);
  const n = worldToLatLon((tx + 1) * TILE_SIZE, ty * TILE_SIZE);
  return { south: w.lat, west: w.lon, north: n.lat, east: n.lon };
}

export function stagePxPerWorld(width, height, userZoom, zoomProgress) {
  return (Math.max(width, height) * 0.56 / TILE_SIZE) * userZoom * Math.pow(3.6, 1 - zoomProgress);
}

/** Fallback IP geolocation when browser GPS is unavailable or denied. */
export async function fetchIpLocation() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch('https://get.geojs.io/v1/ip/geo.json', { signal: ctrl.signal });
    if (!res.ok) return null;
    const data = await res.json();
    const lat = parseFloat(data.latitude);
    const lon = parseFloat(data.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return { lat, lon, city: data.city ? String(data.city).toLowerCase() : null };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---- Real Seamless Raster Tiles (CartoDB Voyager No-Labels @2x, dark-graded) ----
const rasterTileCache = new Map();
const SUBDOMAINS = ['a', 'b', 'c', 'd'];

let cartoApiKey = '';
let envLoaded = false;

try {
  const urlKey = new URLSearchParams(window.location.search).get('cartoKey');
  const storedKey = localStorage.getItem('charm.cartoKey');
  if (urlKey) {
    cartoApiKey = urlKey.trim();
    localStorage.setItem('charm.cartoKey', cartoApiKey);
  } else if (storedKey) {
    cartoApiKey = storedKey.trim();
  }
} catch {}

const envReady = (async () => {
  try {
    const res = await fetch('./env.json', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data?.cartoApiKey) {
        cartoApiKey = String(data.cartoApiKey).trim();
        rasterTileCache.clear();
      }
    }
  } catch {
    // Ignore when hosted statically without /env.json
  } finally {
    envLoaded = true;
  }
})();

function getRasterTile(tx, ty) {
  const wrapX = ((tx % N_TILES) + N_TILES) % N_TILES;
  if (ty < 0 || ty >= N_TILES) return null;
  const key = `${wrapX},${ty}`;
  if (rasterTileCache.has(key)) return rasterTileCache.get(key);

  const entry = { tx, ty, img: new Image(), ready: false, error: false };
  entry.img.crossOrigin = 'anonymous';
  const sub = SUBDOMAINS[(wrapX + ty) & 3];
  entry.img.onload = () => { entry.ready = true; };
  entry.img.onerror = () => { entry.error = true; };
  const qs = cartoApiKey ? `?key=${encodeURIComponent(cartoApiKey)}` : '';
  entry.img.src = `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager_nolabels/${TILE_ZOOM}/${wrapX}/${ty}@2x.png${qs}`;
  rasterTileCache.set(key, entry);
  return entry;
}

/** Prefetch visible tiles + 1-tile hidden buffer around the charm (never infinite). */
export function prefetchBoundedTiles(charmWx, charmWy, camWx, camWy, viewW, viewH, pxPerWorld, maxTileRadius = 2) {
  if (!envLoaded) {
    void envReady;
    return [];
  }
  const cxT = Math.floor(charmWx / TILE_SIZE);
  const cyT = Math.floor(charmWy / TILE_SIZE);

  const halfW = (viewW * 0.6) / Math.max(0.05, pxPerWorld);
  const halfH = (viewH * 0.6) / Math.max(0.05, pxPerWorld);
  const txMin = Math.max(cxT - maxTileRadius, Math.floor((camWx - halfW) / TILE_SIZE) - 1);
  const txMax = Math.min(cxT + maxTileRadius, Math.floor((camWx + halfW) / TILE_SIZE) + 1);
  const tyMin = Math.max(cyT - maxTileRadius, Math.floor((camWy - halfH) / TILE_SIZE) - 1);
  const tyMax = Math.min(cyT + maxTileRadius, Math.floor((camWy + halfH) / TILE_SIZE) + 1);

  const tiles = [];
  for (let ty = tyMin; ty <= tyMax; ty++) {
    for (let tx = txMin; tx <= txMax; tx++) {
      const t = getRasterTile(tx, ty);
      if (t) tiles.push({ ...t, drawTx: tx, drawTy: ty });
    }
  }
  return tiles;
}

/** Fallback [0..240] roads for Dev Studio / ESP32 BLE when offline. */
export function generateDemoRoads(seed = 1) {
  const s = ((seed % 97) - 48) * 0.08;
  const shift = (pts) => pts.map(([x, y]) => [clamp(Math.round(x), 0, 240), clamp(Math.round(y), 0, 240)]);
  return [
    { cls: 2, pts: shift([[4, 152 + s * 6], [62, 134], [122, 118], [182, 98], [236, 72]]) },
    { cls: 2, pts: shift([[84, 6], [102, 64], [118, 120], [134, 176], [156, 236]]) },
    { cls: 1, pts: shift([[12, 96], [68, 92], [126, 86], [184, 88], [232, 112]]) },
    { cls: 1, pts: shift([[22, 204], [84, 178], [146, 156], [216, 144]]) },
    { cls: 1, pts: shift([[48, 16], [58, 78], [68, 134], [60, 206]]) },
    { cls: 1, pts: shift([[172, 14], [178, 76], [186, 146], [198, 224]]) },
    { cls: 0, pts: shift([[58, 42], [114, 38], [174, 44]]) },
    { cls: 0, pts: shift([[24, 120], [66, 116], [106, 110]]) },
    { cls: 0, pts: shift([[136, 128], [182, 124], [222, 128]]) },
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
  if (maxD > eps) return rdp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(rdp(pts.slice(idx), eps));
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

/** Fetch nearby OSM vector roads for ESP32 BLE & Dev Studio 240x240 preview. */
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
      // Try next mirror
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
  const rawRoads = [];

  for (const w of ways) {
    const hw = w.tags?.highway;
    if (hw === 'footway' || hw === 'cycleway' || hw === 'path' || hw === 'steps' || hw === 'service') continue;
    const pts = [];
    for (const nid of w.nodes) {
      const ll = nodes.get(nid);
      if (!ll) continue;
      const px = Math.round(120 + (ll[1] - lon) * mPerDegLon * scalePx);
      const py = Math.round(120 - (ll[0] - lat) * mPerDegLat * scalePx);
      if (px < -40 || px > 280 || py < -40 || py > 280) continue;
      pts.push([clamp(px, 0, 240), clamp(py, 0, 240)]);
    }
    if (pts.length < 2) continue;
    const simp = rdp(pts, 1.8);
    if (simp.length >= 2) rawRoads.push({ cls: classifyHighway(hw), pts: simp.slice(0, 64) });
  }

  rawRoads.sort((a, b) => b.cls - a.cls || b.pts.length - a.pts.length);
  const fitted = [];
  let bytesUsed = 12;
  for (const r of rawRoads) {
    const cost = 2 + r.pts.length * 2;
    if (bytesUsed + cost > MAP_MAX_BYTES || fitted.length >= 250) break;
    fitted.push(r);
    bytesUsed += cost;
  }

  if (fitted.length === 0) {
    const demo = generateDemoRoads(Math.abs(Math.round((lat + lon) * 100)));
    return { roads: demo, stageRoads: demo, source: 'demo' };
  }
  const result = { roads: fitted, stageRoads: fitted, source: 'live' };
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
    // Graceful fallback
  } finally {
    clearTimeout(timer);
  }
  return 'nearby';
}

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
  const blurPx = Math.max(16, Math.round(Math.min(width, height) * 0.036));
  const margin = blurPx * 1.45;
  const rx = Math.max(40, (width * 0.5 - margin) / 1.15);
  const ry = Math.max(40, (height * 0.5 - margin) / 1.15);

  const traceOrganic = (scale) => {
    mctx.beginPath();
    const steps = 96;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const wobble = 1
        + 0.08 * Math.sin(2 * a + 0.7)
        + 0.06 * Math.cos(3 * a - 0.5)
        + 0.04 * Math.sin(5 * a + 1.4)
        + 0.025 * Math.cos(7 * a - 0.9);
      const px = cx + Math.cos(a) * rx * wobble * scale;
      const py = cy + Math.sin(a) * ry * wobble * scale;
      if (i === 0) mctx.moveTo(px, py);
      else mctx.lineTo(px, py);
    }
    mctx.closePath();
  };

  mctx.save();
  mctx.filter = `blur(${blurPx}px)`;
  mctx.fillStyle = 'rgba(255, 255, 255, 0.99)';
  traceOrganic(1.0);
  mctx.fill();
  mctx.filter = `blur(${Math.round(blurPx * 0.5)}px)`;
  mctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  traceOrganic(0.92);
  mctx.fill();
  mctx.restore();
  return maskCanvas;
}

/** Draw the seamless dark-graded CartoDB Voyager stage map with organic feathered borders. */
export function drawStageMap(ctx, width, height, state, pinRgb) {
  const tiles = state.tiles || [];
  const zoom = clamp(state.zoomProgress ?? 1, 0, 1);
  const userZoom = state.userZoom ?? 1;
  const pxPerWorld = stagePxPerWorld(width, height, userZoom, zoom);
  const [pr, pg, pb] = pinRgb || [249, 159, 5];

  const cx = width * 0.5 + (state.idleDriftX || 0);
  const cy = height * 0.5 + (state.idleDriftY || 0);
  const camWx = state.camWx ?? 0;
  const camWy = state.camWy ?? 0;
  const tilePx = TILE_SIZE * pxPerWorld;

  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#0d1119';
  ctx.fillRect(0, 0, width, height);

  // Bright, colorful CartoDB Voyager tiles, slightly dimmed to sit cleanly on the dark stage
  ctx.save();
  ctx.filter = 'saturate(1.5) brightness(0.90) contrast(1.0)';
  for (const tile of tiles) {
    const x = cx + (tile.drawTx * TILE_SIZE - camWx) * pxPerWorld;
    const y = cy + (tile.drawTy * TILE_SIZE - camWy) * pxPerWorld;
    if (tile.ready && !tile.error) {
      ctx.drawImage(tile.img, x - 0.5, y - 0.5, tilePx + 1, tilePx + 1);
    } else {
      ctx.fillStyle = '#0e131c';
      ctx.fillRect(x, y, tilePx + 1, tilePx + 1);
    }
  }
  ctx.restore();

  // Subtle cursor/touch radial spotlight in charm's eye color
  if (state.pointerActive && Number.isFinite(state.pointerX) && Number.isFinite(state.pointerY)) {
    const spotR = Math.min(width, height) * 0.25;
    const sg = ctx.createRadialGradient(state.pointerX, state.pointerY, 0, state.pointerX, state.pointerY, spotR);
    sg.addColorStop(0, `rgba(${pr}, ${pg}, ${pb}, 0.14)`);
    sg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle outer vignette + uneven organic feathered mask
  const vig = ctx.createRadialGradient(
    width * 0.5, height * 0.5, Math.min(width, height) * 0.44,
    width * 0.5, height * 0.5, Math.max(width, height) * 0.68,
  );
  vig.addColorStop(0, 'rgba(6, 7, 10, 0)');
  vig.addColorStop(1, 'rgba(6, 7, 10, 0.22)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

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

  ctx.fillStyle = '#0d1119';
  ctx.fillRect(0, 0, 240, 240);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const styles = [
    { stroke: 'rgba(84, 102, 134, 0.45)', width: 1 },
    { stroke: 'rgba(154, 178, 218, 0.70)', width: 1.8 },
    { stroke: '#f4c274', width: 2.8 },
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
