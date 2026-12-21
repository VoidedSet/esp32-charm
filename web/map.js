// Colorful OpenStreetMap slippy-tile fetcher (water, parks, roads), compact BLE codec, and organic stage/240px renderers.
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

// ---- Web Mercator Slippy Tile Math (z = 15, 256px/tile) ----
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
  return (Math.max(width, height) * 0.72 / TILE_SIZE) * userZoom * Math.pow(3.6, 1 - zoomProgress);
}

/** Deterministic procedural colorful tile for offline / demo panning. */
export function generateDemoTile(tx, ty) {
  const ox = tx * TILE_SIZE;
  const oy = ty * TILE_SIZE;
  const h = Math.abs(Math.sin(tx * 12.9898 + ty * 78.233) * 43758.5453) % 1;
  const h2 = Math.abs(Math.sin(tx * 39.346 + ty * 11.135) * 24634.6345) % 1;
  const p = (x, y) => [ox + x, oy + y];

  const waterPolys = [];
  const waterLines = [];
  const parkPolys = [
    [p(24 + h * 26, 28), p(84 + h * 20, 26), p(88 + h * 18, 76), p(26 + h * 22, 82)],
    [p(168, 162 + h2 * 18), p(228, 158 + h2 * 14), p(232, 214), p(164, 218)],
  ];

  // Curving river / coastal inlet across deterministic tiles
  if ((tx + ty) % 2 === 0) {
    waterLines.push([p(0, 188 - h * 30), p(82, 164), p(168, 146 + h2 * 24), p(256, 128)]);
  } else {
    waterPolys.push([p(144, 18), p(234, 12), p(246, 94), p(182, 112), p(138, 72)]);
  }

  const roads = [
    { cls: 2, pts: [p(0, 112 + h * 18), p(94, 108), p(176, 118 - h2 * 14), p(256, 110)] },
    { cls: 2, pts: [p(118 + h2 * 20, 0), p(126, 92), p(132, 174), p(122, 256)] },
    { cls: 1, pts: [p(0, 56), p(124, 52), p(256, 62)] },
    { cls: 1, pts: [p(0, 204), p(130, 198), p(256, 208)] },
    { cls: 1, pts: [p(56, 0), p(52, 124), p(60, 256)] },
    { cls: 1, pts: [p(202, 0), p(198, 126), p(206, 256)] },
    { cls: 0, pts: [p(54, 86), p(126, 84), p(198, 90)] },
    { cls: 0, pts: [p(58, 148), p(132, 144), p(202, 152)] },
    { cls: 0, pts: [p(88, 52), p(92, 148), p(88, 202)] },
    { cls: 0, pts: [p(164, 56), p(168, 148), p(164, 204)] },
  ];

  return { tx, ty, waterPolys, waterLines, parkPolys, roads };
}

/** Deterministic [0..240] fallback roads for Dev Studio / BLE packet when offline. */
export function generateDemoRoads(seed = 1) {
  const tile = generateDemoTile(seed % 5, (seed * 3) % 5);
  const ox = tile.tx * TILE_SIZE;
  const oy = tile.ty * TILE_SIZE;
  return tile.roads.map((r) => ({
    cls: r.cls,
    pts: r.pts.map(([x, y]) => [
      clamp(Math.round(((x - ox) / TILE_SIZE) * 240), 0, 240),
      clamp(Math.round(((y - oy) / TILE_SIZE) * 240), 0, 240),
    ]),
  }));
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

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const tileCache = new Map();
const tilePending = new Set();
const tileFailedAt = new Map();
const areaCache = new Map();
let activeFetches = 0;
let queueTimer = null;
const fetchQueue = [];

async function fetchSingleTile(tx, ty, onTileLoaded) {
  const key = `${tx},${ty}`;
  const b = tileBbox(tx, ty);
  const bbox = `${b.south.toFixed(5)},${b.west.toFixed(5)},${b.north.toFixed(5)},${b.east.toFixed(5)}`;
  const query = `[out:json][timeout:7];(`
    + `way["highway"](${bbox});`
    + `way["natural"="water"](${bbox});`
    + `way["waterway"~"river|canal|stream"](${bbox});`
    + `way["leisure"~"park|garden|nature_reserve|pitch"](${bbox});`
    + `way["landuse"~"forest|grass|meadow|park|recreation_ground"](${bbox});`
    + `way["natural"="wood"](${bbox});`
    + `);out body;>;out skel qt;`;

  let json = null;
  for (const url of OVERPASS_ENDPOINTS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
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
    tileFailedAt.set(key, performance.now());
    return;
  }

  const nodes = new Map();
  const ways = [];
  for (const el of json.elements) {
    if (el.type === 'node') nodes.set(el.id, [el.lat, el.lon]);
    else if (el.type === 'way' && Array.isArray(el.nodes) && el.nodes.length >= 2) ways.push(el);
  }

  const waterPolys = [];
  const waterLines = [];
  const parkPolys = [];
  const roads = [];

  for (const w of ways) {
    const t = w.tags || {};
    const pts = [];
    for (const nid of w.nodes) {
      const ll = nodes.get(nid);
      if (!ll) continue;
      const wp = latLonToWorld(ll[0], ll[1]);
      pts.push([wp.x, wp.y]);
    }
    if (pts.length < 2) continue;

    if (t.natural === 'water' || t.waterway === 'riverbank') {
      const simp = rdp(pts, 1.2);
      if (simp.length >= 3) waterPolys.push(simp);
    } else if (t.waterway) {
      const simp = rdp(pts, 1.2);
      if (simp.length >= 2) waterLines.push(simp);
    } else if (t.leisure || t.landuse || t.natural === 'wood') {
      const simp = rdp(pts, 1.5);
      if (simp.length >= 3) parkPolys.push(simp);
    } else if (t.highway) {
      const hw = t.highway;
      if (hw === 'footway' || hw === 'cycleway' || hw === 'path' || hw === 'steps' || hw === 'service') continue;
      const simp = rdp(pts, 1.0);
      if (simp.length >= 2) roads.push({ cls: classifyHighway(hw), pts: simp });
    }
  }

  tileCache.set(key, { tx, ty, waterPolys, waterLines, parkPolys, roads });
  if (onTileLoaded) onTileLoaded();
}

function drainTileQueue(onTileLoaded) {
  while (activeFetches < 2 && fetchQueue.length > 0) {
    const item = fetchQueue.shift();
    const key = `${item.tx},${item.ty}`;
    if (tileCache.has(key)) {
      tilePending.delete(key);
      continue;
    }
    activeFetches++;
    fetchSingleTile(item.tx, item.ty, onTileLoaded).finally(() => {
      activeFetches--;
      tilePending.delete(key);
      drainTileQueue(onTileLoaded);
    });
  }
}

/** Return visible tiles for the current camera and queue uncached tiles for Overpass fetch. */
export function requestVisibleTiles(centerWx, centerWy, viewW, viewH, pxPerWorld, isLive, onTileLoaded) {
  const halfW = (viewW * 0.55) / Math.max(0.05, pxPerWorld);
  const halfH = (viewH * 0.55) / Math.max(0.05, pxPerWorld);
  const txMin = Math.floor((centerWx - halfW) / TILE_SIZE);
  const txMax = Math.floor((centerWx + halfW) / TILE_SIZE);
  const tyMin = Math.floor((centerWy - halfH) / TILE_SIZE);
  const tyMax = Math.floor((centerWy + halfH) / TILE_SIZE);

  const visible = [];
  const now = performance.now();
  let queuedNew = false;

  for (let ty = tyMin; ty <= tyMax; ty++) {
    for (let tx = txMin; tx <= txMax; tx++) {
      const key = `${tx},${ty}`;
      if (!isLive) {
        if (!tileCache.has(`demo:${key}`)) tileCache.set(`demo:${key}`, generateDemoTile(tx, ty));
        visible.push(tileCache.get(`demo:${key}`));
        continue;
      }
      if (tileCache.has(key)) {
        visible.push(tileCache.get(key));
      } else {
        const failedAt = tileFailedAt.get(key) || 0;
        if (!tilePending.has(key) && (now - failedAt) > 20000 && fetchQueue.length < 16) {
          tilePending.add(key);
          fetchQueue.push({ tx, ty });
          queuedNew = true;
        }
      }
    }
  }

  if (queuedNew && !queueTimer) {
    queueTimer = setTimeout(() => {
      queueTimer = null;
      drainTileQueue(onTileLoaded);
    }, 180);
  }
  return visible;
}

/** Fetch the initial tile around (lat, lon) immediately and return BLE-sized [0..240] roads. */
export async function fetchOsmRoads(lat, lon, radiusM = 520) {
  const wp = latLonToWorld(lat, lon);
  const tx = Math.floor(wp.x / TILE_SIZE);
  const ty = Math.floor(wp.y / TILE_SIZE);
  const key = `${tx},${ty}`;
  if (!tileCache.has(key)) {
    await fetchSingleTile(tx, ty, null);
  }
  const tile = tileCache.get(key);
  if (!tile) {
    const demo = generateDemoRoads(Math.abs(Math.round((lat + lon) * 100)));
    return { roads: demo, stageRoads: demo, source: 'demo' };
  }
  const bleRoads = extractBleRoadsFromTiles(lat, lon, [tile], radiusM);
  return {
    roads: bleRoads.length ? bleRoads : generateDemoRoads(1),
    stageRoads: bleRoads,
    source: 'live',
  };
}

/** Project tile roads around (charmLat, charmLon) into [0..240] BLE packet coordinates. */
export function extractBleRoadsFromTiles(charmLat, charmLon, tiles, radiusM = 520) {
  const center = latLonToWorld(charmLat, charmLon);
  const mPerPx = (156543.03 * Math.cos((charmLat * Math.PI) / 180)) / Math.pow(2, TILE_ZOOM);
  const halfWorld = radiusM / Math.max(0.1, mPerPx);
  const scale = 120 / halfWorld;

  const projected = [];
  for (const tile of tiles) {
    for (const r of tile.roads || []) {
      const pts = [];
      for (const [wx, wy] of r.pts) {
        const px = Math.round(120 + (wx - center.x) * scale);
        const py = Math.round(120 + (wy - center.y) * scale);
        if (px < -30 || px > 270 || py < -30 || py > 270) continue;
        pts.push([clamp(px, 0, 240), clamp(py, 0, 240)]);
      }
      if (pts.length >= 2) projected.push({ cls: r.cls, pts: rdp(pts, 1.8).slice(0, 64) });
    }
  }

  projected.sort((a, b) => b.cls - a.cls || b.pts.length - a.pts.length);
  const fitted = [];
  let bytesUsed = 12;
  for (const r of projected) {
    const cost = 2 + r.pts.length * 2;
    if (bytesUsed + cost > MAP_MAX_BYTES || fitted.length >= 250) break;
    fitted.push(r);
    bytesUsed += cost;
  }
  return fitted;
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
  const rx = width * 0.44;
  const ry = height * 0.43;

  const traceOrganic = (scale) => {
    mctx.beginPath();
    const steps = 96;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const wobble = 1
        + 0.11 * Math.sin(2 * a + 0.7)
        + 0.08 * Math.cos(3 * a - 0.5)
        + 0.05 * Math.sin(5 * a + 1.4)
        + 0.03 * Math.cos(7 * a - 0.9);
      const px = cx + Math.cos(a) * rx * wobble * scale;
      const py = cy + Math.sin(a) * ry * wobble * scale;
      if (i === 0) mctx.moveTo(px, py);
      else mctx.lineTo(px, py);
    }
    mctx.closePath();
  };

  const blurPx = Math.max(18, Math.round(Math.min(width, height) * 0.055));
  mctx.save();
  mctx.filter = `blur(${blurPx}px)`;
  mctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
  traceOrganic(0.93);
  mctx.fill();
  mctx.filter = `blur(${Math.round(blurPx * 0.55)}px)`;
  mctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  traceOrganic(0.78);
  mctx.fill();
  mctx.restore();
  return maskCanvas;
}

/** Draw the colorful multi-tile organic stage map with water, parks, and layered avenues. */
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
  const sx = (wx) => cx + (wx - camWx) * pxPerWorld;
  const sy = (wy) => cy + (wy - camWy) * pxPerWorld;

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Rich deep slate land ground
  ctx.fillStyle = '#0d1119';
  ctx.fillRect(0, 0, width, height);

  // Subtle charm-colored atmospheric warmth at center
  const tint = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(width, height) * 0.45);
  tint.addColorStop(0, `rgba(${pr}, ${pg}, ${pb}, 0.06)`);
  tint.addColorStop(1, 'rgba(6, 7, 10, 0)');
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, width, height);

  // 1. Parks & green spaces (velvety dark emerald)
  ctx.fillStyle = '#113327';
  ctx.strokeStyle = 'rgba(42, 114, 86, 0.45)';
  ctx.lineWidth = Math.max(1, 0.9 * pxPerWorld);
  for (const tile of tiles) {
    for (const poly of tile.parkPolys || []) {
      if (poly.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(sx(poly[0][0]), sy(poly[0][1]));
      for (let i = 1; i < poly.length; i++) ctx.lineTo(sx(poly[i][0]), sy(poly[i][1]));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // 2. Water bodies & rivers (rich ocean-teal + cerulean shoreline)
  ctx.fillStyle = '#0e364f';
  ctx.strokeStyle = '#26729c';
  ctx.lineWidth = Math.max(1, 1.1 * pxPerWorld);
  for (const tile of tiles) {
    for (const poly of tile.waterPolys || []) {
      if (poly.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(sx(poly[0][0]), sy(poly[0][1]));
      for (let i = 1; i < poly.length; i++) ctx.lineTo(sx(poly[i][0]), sy(poly[i][1]));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#144c6e';
  ctx.lineWidth = Math.max(3, 5.2 * pxPerWorld);
  ctx.beginPath();
  for (const tile of tiles) {
    for (const line of tile.waterLines || []) {
      if (line.length < 2) continue;
      ctx.moveTo(sx(line[0][0]), sy(line[0][1]));
      for (let i = 1; i < line.length; i++) ctx.lineTo(sx(line[i][0]), sy(line[i][1]));
    }
  }
  ctx.stroke();

  ctx.strokeStyle = '#2b7fa6';
  ctx.lineWidth = Math.max(1.2, 1.8 * pxPerWorld);
  ctx.stroke();

  // 3. Roads (minor slate -> secondary periwinkle -> major golden-amber)
  const strokeRoadPass = (cls, strokeStyle, lineWidth) => {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (const tile of tiles) {
      for (const road of tile.roads || []) {
        if ((road.cls ?? 0) !== cls || road.pts.length < 2) continue;
        ctx.moveTo(sx(road.pts[0][0]), sy(road.pts[0][1]));
        for (let i = 1; i < road.pts.length; i++) ctx.lineTo(sx(road.pts[i][0]), sy(road.pts[i][1]));
      }
    }
    ctx.stroke();
  };

  strokeRoadPass(0, 'rgba(84, 102, 134, 0.42)', Math.max(1, 0.95 * pxPerWorld));
  strokeRoadPass(1, 'rgba(154, 178, 218, 0.66)', Math.max(1.5, 1.75 * pxPerWorld));
  strokeRoadPass(2, 'rgba(6, 8, 14, 0.85)', Math.max(3.2, 3.8 * pxPerWorld));
  strokeRoadPass(2, '#f4c274', Math.max(2, 2.3 * pxPerWorld));

  // Cursor spotlight illuminating nearby streets in the charm's eye color
  if (state.pointerActive && Number.isFinite(state.pointerX) && Number.isFinite(state.pointerY)) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(state.pointerX, state.pointerY, Math.min(width, height) * 0.24, 0, Math.PI * 2);
    ctx.clip();
    strokeRoadPass(1, `rgba(${pr}, ${pg}, ${pb}, 0.34)`, Math.max(1.5, 1.9 * pxPerWorld));
    strokeRoadPass(2, `rgba(${pr}, ${pg}, ${pb}, 0.65)`, Math.max(2.2, 2.6 * pxPerWorld));
    ctx.restore();
  }

  // Dark outer vignette + uneven organic feathered mask
  const vig = ctx.createRadialGradient(
    width * 0.5, height * 0.5, Math.min(width, height) * 0.20,
    width * 0.5, height * 0.5, Math.max(width, height) * 0.58,
  );
  vig.addColorStop(0, 'rgba(6, 7, 10, 0)');
  vig.addColorStop(1, 'rgba(6, 7, 10, 0.80)');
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
