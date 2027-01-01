import {
  SHAPES, EXPR_AUTO, COVER_SIZE, MAP_MAX_BYTES,
  BEACON_COMPANY_ID, BEACON_FLAG, decodeBeacon, defaultConfig,
} from './protocol.js';
import {
  EXPRS, RARE_FX, PUPILS, targetForExpr, drawEyesPreview, drawVinylPreview,
} from './expressions.js';
import {
  rgbaToRgb565BE, vinylPalette, formatRingLabel, renderRingBitmap, coverImageData, loadImage,
} from './imaging.js';
import {
  getTimeOfDay, generateDemoRoads, fetchOsmRoads, fetchAreaName, encodeMapPacket,
  latLonToWorld, stagePxPerWorld, prefetchBoundedTiles, TILE_SIZE, drawStageMap, drawMapPreview240,
} from './map.js';
import { nameColor, randomHarmoniousPair } from './color-names.js';
import { CharmBle } from './ble.js';
import { SpotifyBridge } from './spotify.js';
import { CharmCloud, computeAdaptiveTraits } from './supabase.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const hexOf = ([r, g, b]) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
const rgbOf = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return null;
  const h = m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const sameRgb = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

function rgbToHsv([r8, g8, b8]) {
  const r = r8 / 255, g = g8 / 255, b = b8 / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [h * 60, max ? d / max : 0, max];
}

function hsvToRgb(h, s, v) {
  const c = v * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = v - c;
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

// ---- App State ----
const params = new URLSearchParams(window.location.search);
const isSpotifyCallback = params.has('code') || params.has('error');
const isDevMode = params.has('dev') || window.location.hash === '#dev';

const ble = new CharmBle();
const spotify = new SpotifyBridge();
const cloud = new CharmCloud();

let cfg = loadLocalCfg() || defaultConfig();
let charmName = loadCharmName();
let displayAngle = (() => {
  try {
    const v = Number(localStorage.getItem('charm.displayAngle.v1'));
    if (Number.isFinite(v)) return ((Math.round(v) % 360) + 360) % 360;
    const legacy = Number(localStorage.getItem('charm.displayRot.v1'));
    if (Number.isInteger(legacy) && legacy >= 0 && legacy <= 3) return legacy * 90;
    return 180;
  } catch { return 180; }
})();
let cloudTraits = null;
let insightsTimer = null;
const lastBehaviorAt = new Map();
function behaviorEnabled() {
  try { return localStorage.getItem("charm.behavior." + cloud.userId) === "1"; } catch { return false; }
}
let cloudTimer = null;
let homeActive = false;
let activeExpr = EXPR_AUTO;
let poseUntil = 0;
let activeRare = -1;
let rareUntil = 0;
let playing = false;
let previewMode = 'auto';
let deviceMode = 0;
let accentRgb = [242, 92, 80];
let textInkRgb = [48, 16, 18];
let coverCanvas = null;
let ringCanvas = null;
let coverRgb565 = null;
let ringBytes = null;
let syncBusy = false;

// In-eye color wheel state
let wheelMode = null; // null | 'eye' | 'pupil'
let wheelZoom = 0;
let wheelHsv = [36, 0.96, 0.98];
let wheelCenter = { x: 0, y: 0, r: 60 }; // in heroStage coordinates relative to heroCanvas top-left
let wheelDragging = false;
let cachedWheelCanvas = null;
let cachedWheelKey = '';

// GTA 5-style zoom-out stage map state
let mapActive = false;
let mapZoom = 0; // 0 = full charm, 1 = zoomed-out map + miniature avatar
let mapAnim = null; // { startAt, from, to, dur }
const easeInOutQuart = (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2);
let mapAreaName = 'nearby';
let mapLat = null;
let mapLon = null;
let mapRoads = generateDemoRoads(1);
let mapStageRoads = mapRoads;
let mapSource = 'demo';
let mapRequest = 0;
let followMap = false;
let resetScan = () => {};
let paired = false;
let connectedId = null;
let mapCapable = false;
let ownedIds = [];
let accountGeneration = 0;
const ownsConnected = () => cloud.signedIn && paired && ownedIds.includes(connectedId);
let connecting = false;
let lastKnown = null;
try { lastKnown = JSON.parse(localStorage.getItem('charm.lastKnown')); } catch {}
let mapPacket = encodeMapPacket(mapRoads, { timeOfDay: getTimeOfDay('auto').id, hasFix: false, pinRgb: cfg.body });
let charmWorld = { x: 0, y: 0 };
let mapUserZoom = 1.0;
let mapUserZoomTarget = 1.0;
const mapPan = { x: 0, y: 0, targetX: 0, targetY: 0, dragging: false, startX: 0, startY: 0, baseX: 0, baseY: 0 };
let lastHeroTapAt = 0;
let lastHeroTapX = 0;
let lastHeroTapY = 0;
let pokeDelayTimer = null;
let lastMapTapAt = 0;
let lastMapTapX = 0;
let lastMapTapY = 0;

function loadCharmName() {
  try {
    const n = (localStorage.getItem('charm.name.v1') || '').trim();
    return n ? n.slice(0, 7) : '';
  } catch {
    return '';
  }
}

// ---- Dynamic Full-Bleed Favicon & Tab Title ----
let faviconCanvas = null;
function updateFavicon() {
  const link = $('favicon');
  if (!link) return;
  if (!faviconCanvas) {
    faviconCanvas = document.createElement('canvas');
    faviconCanvas.width = faviconCanvas.height = 64;
  }
  const ctx = faviconCanvas.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  ctx.save();
  ctx.translate(-2, -2);
  drawSphereBlob(ctx, 68, 0, 0, 0, 0, 0, 0, 0, 1.08, cfg.body, cfg.pupL, cfg.pupR, cfg.shape, null, null);
  ctx.restore();
  try {
    link.type = 'image/png';
    link.href = faviconCanvas.toDataURL('image/png');
  } catch {}
}

function saveCharmName(name) {
  const clean = (name || 'charm').trim().slice(0, 7) || 'charm';
  charmName = clean;
  try { localStorage.setItem('charm.name.v1', clean); } catch {}
  document.title = clean;
  scheduleCloudSync();
  updateConnUi();
}

function saveLocalCfg() {
  try { localStorage.setItem('charm.cfg.v1', JSON.stringify(cfg)); } catch {}
}

function loadLocalCfg() {
  try {
    const raw = localStorage.getItem('charm.cfg.v1');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.body) && Array.isArray(parsed?.pupL) && Array.isArray(parsed?.pupR)) {
      return { ...defaultConfig(), ...parsed };
    }
  } catch {}
  return null;
}

function log(msg) {
  const box = $('logBox');
  if (!box) return;
  const line = document.createElement('div');
  const ts = new Date().toLocaleTimeString([], { hour12: false });
  line.textContent = `[${ts}] ${msg}`;
  box.appendChild(line);
  while (box.children.length > 30) box.removeChild(box.firstChild);
  box.scrollTop = box.scrollHeight;
}

function setProgress(ratio, label) {
  const wrap = $('progressWrap');
  if (!wrap) return;
  if (ratio === null) { wrap.classList.add('hidden'); return; }
  wrap.classList.remove('hidden');
  $('progressBar').style.width = `${Math.round(ratio * 100)}%`;
  $('progressLabel').textContent = label;
}

let cfgTimer = null;
function pushConfig() {
  saveLocalCfg();
  scheduleCloudSync();
  if (!ble.connected) return;
  clearTimeout(cfgTimer);
  cfgTimer = setTimeout(() => ble.writeConfig(cfg).catch((e) => log(e.message)), 80);
}

// ---- First-Launch Intro, Launch Splash & Rename ----
function triggerWakeUp() {
  if (reduceMotion) {
    heroState.wakeStart = -1e9;
    return;
  }
  const now = performance.now();
  heroState.wakeStart = now;
  heroState.blinkAt = -1e4;
  heroState.blinkNext = now + 2400 + Math.random() * 2400;
  heroState.irisPitch = 0.12;
  heroState.pupPitch = 0.12;
  heroState.targetYaw = 0;
  heroState.targetPitch = 0;
}

function showLaunchSplash() {
  if (reduceMotion) {
    heroState.wakeStart = -1e9;
    return;
  }
  const overlay = $('introOverlay');
  const txt = $('introText');
  const form = $('introForm');
  heroState.wakeStart = Infinity;
  overlay.classList.remove('hidden', 'fade-out');
  form.classList.add('hidden');
  txt.textContent = charmName || 'charm';
  txt.classList.remove('show', 'charm-word');
  txt.classList.add('pet-splash');

  requestAnimationFrame(() => txt.classList.add('show'));
  setTimeout(() => {
    txt.classList.remove('show');
    overlay.classList.add('fade-out');
    triggerWakeUp();
  }, 850);
  setTimeout(() => {
    overlay.classList.add('hidden');
    txt.classList.remove('pet-splash');
  }, 1380);
}

function showIntro(skipGreet = false) {
  const overlay = $('introOverlay');
  const txt = $('introText');
  const form = $('introForm');
  const input = $('introNameInput');
  overlay.classList.remove('hidden', 'fade-out');
  txt.classList.remove('pet-splash');
  input.value = charmName || '';

  if (skipGreet) {
    txt.textContent = 'CHARM';
    txt.classList.add('show', 'charm-word');
    form.classList.remove('hidden');
    setTimeout(() => input.focus(), 60);
    return;
  }

  heroState.wakeStart = Infinity;
  txt.textContent = 'hiiiii';
  txt.classList.remove('show', 'charm-word');
  form.classList.add('hidden');

  requestAnimationFrame(() => txt.classList.add('show'));
  setTimeout(() => {
    txt.classList.remove('show');
    setTimeout(() => {
      txt.textContent = charmName ? charmName.toUpperCase() : 'CHARM';
      txt.classList.add('show', 'charm-word');
    }, 450);
  }, 1350);
  setTimeout(() => {
    form.classList.remove('hidden');
    input.focus();
  }, 2400);
}

$('introForm').addEventListener('submit', (e) => {
  e.preventDefault();
  saveCharmName($('introNameInput').value);
  const overlay = $('introOverlay');
  overlay.classList.add('fade-out');
  if (heroState.wakeStart === Infinity) triggerWakeUp();
  setTimeout(() => overlay.classList.add('hidden'), 500);
});

// ---- Cached Offscreen Circular HSV Color Wheel ----
function getColorWheelCanvas(radiusPx, value) {
  const scale = Math.max(2.25, Math.min(3, (window.devicePixelRatio || 2) * 1.25));
  const size = clamp(Math.round((radiusPx * 2 * scale) / 16) * 16, 192, 384);
  const vBucket = Math.round(value * 50) / 50;
  const key = `${size}:${vBucket}`;
  if (cachedWheelCanvas && cachedWheelKey === key) return cachedWheelCanvas;

  const c = cachedWheelCanvas || document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const half = size * 0.5;
  const radius = half - 1.0;

  for (let y = 0; y < size; y++) {
    const dy = y + 0.5 - half;
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - half;
      const dist = Math.hypot(dx, dy);
      if (dist > radius + 0.75) continue;
      const alpha = dist <= radius - 0.75
        ? 255
        : Math.round(clamp((radius + 0.75 - dist) / 1.5, 0, 1) * 255);
      if (alpha <= 0) continue;
      const sat = Math.min(1, dist / radius);
      const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
      const [r, g, b] = hsvToRgb(deg, sat, vBucket);
      const o = (y * size + x) * 4;
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = alpha;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedWheelCanvas = c;
  cachedWheelKey = key;
  return c;
}

function openWheel(mode) {
  if (swapAnim) return;
  wheelMode = mode;
  wheelHsv = rgbToHsv(mode === 'eye' ? cfg.body : cfg.pupL);
  if (wheelHsv[2] < 0.12) wheelHsv[2] = 0.85;
  $('wheelVal').value = String(Math.round(wheelHsv[2] * 100));
  $('wheelRole').textContent = mode === 'eye' ? 'eye' : 'pupil';
  $('wheelName').textContent = nameColor(mode === 'eye' ? cfg.body : cfg.pupL);
  $('wheelHud').classList.remove('hidden');
  $('calloutEye').style.pointerEvents = 'none';
  $('calloutPupil').style.pointerEvents = 'none';
  for (const m of miniDefs) m.el.style.pointerEvents = 'none';
}

function closeWheel() {
  if (!wheelMode) return;
  wheelMode = null;
  wheelDragging = false;
  $('wheelHud').classList.add('hidden');
  $('calloutEye').style.pointerEvents = 'auto';
  $('calloutPupil').style.pointerEvents = 'auto';
  for (const m of miniDefs) m.el.style.pointerEvents = 'auto';
}

function applyWheelHsv() {
  const rgb = hsvToRgb(wheelHsv[0], wheelHsv[1], wheelHsv[2]);
  if (wheelMode === 'eye') {
    cfg.body = rgb;
  } else if (wheelMode === 'pupil') {
    cfg.pupL = [...rgb];
    cfg.pupR = [...rgb];
  }
  $('wheelName').textContent = nameColor(rgb);
  syncUi();
  pushConfig();
}

function pickWheelFromPointer(clientX, clientY) {
  const rect = heroCanvas.getBoundingClientRect();
  const lx = ((clientX - rect.left) / (rect.width || 1)) * layout.mainSize;
  const ly = ((clientY - rect.top) / (rect.height || 1)) * layout.mainSize;
  const dx = lx - wheelCenter.x;
  const dy = ly - wheelCenter.y;
  const dist = Math.hypot(dx, dy);
  wheelHsv[0] = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  wheelHsv[1] = clamp(dist / Math.max(12, wheelCenter.r), 0, 1);
  applyWheelHsv();
}

$('wheelVal').addEventListener('input', (e) => {
  wheelHsv[2] = Number(e.target.value) / 100;
  applyWheelHsv();
});
$('btnWheelDone').addEventListener('click', closeWheel);

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (wheelMode) closeWheel();
    if (!$('phoneVinylOverlay').classList.contains('hidden')) closePhoneVinyl();
  }
});

// ---- Sync UI & Delayed 2-Color Moody Background ----
function darkenForBg([r, g, b]) {
  const dr = Math.round(r * 0.20);
  const dg = Math.round(g * 0.20);
  const db = Math.round(b * 0.20);
  if (Math.max(dr, dg, db) < 15) return [15, 16, 22];
  return [dr, dg, db];
}

let bgBody = darkenForBg(cfg.body);
let bgPup = darkenForBg(cfg.pupL);
let bgTargetBody = [...bgBody];
let bgTargetPup = [...bgPup];
let bgTimer = null;
let bgLastCss = '';

function applyBgCssVars() {
  const c1 = `rgb(${Math.round(bgBody[0])},${Math.round(bgBody[1])},${Math.round(bgBody[2])})`;
  const c2 = `rgb(${Math.round(bgPup[0])},${Math.round(bgPup[1])},${Math.round(bgPup[2])})`;
  const key = `${c1}|${c2}`;
  if (key === bgLastCss) return;
  bgLastCss = key;
  document.documentElement.style.setProperty('--bg-c1', c1);
  document.documentElement.style.setProperty('--bg-c2', c2);
}

function scheduleBgTargets() {
  clearTimeout(bgTimer);
  bgTimer = setTimeout(() => {
    bgTargetBody = darkenForBg(cfg.body);
    bgTargetPup = darkenForBg(cfg.pupL);
  }, 420);
}

function syncUi() {
  const bodyHex = hexOf(cfg.body);
  const pupHex = hexOf(cfg.pupL);
  const eyeName = nameColor(cfg.body);
  const pupName = nameColor(cfg.pupL);

  $('swatchEye').style.background = bodyHex;
  $('lblEyeName').textContent = eyeName;

  $('swatchPupil').style.background = pupHex;
  $('lblPupilName').textContent = pupName;

  document.documentElement.style.setProperty('--accent', bodyHex);
  scheduleBgTargets();

  if (ble.connected) {
    $('btnConnect').style.color = bodyHex;
  }

  const otherShapes = [0, 1, 2, 3].filter((s) => s !== cfg.shape);
  const currentSet = new Set(miniDefs.map((m) => m.shape));
  const needsResync = miniDefs.some((m) => m.shape === cfg.shape) || currentSet.size !== 3;
  miniDefs.forEach((m, idx) => {
    if (needsResync) m.shape = otherShapes[idx] ?? 0;
    m.el.setAttribute('aria-label', `Switch to ${SHAPES[m.shape]} pupils`);
  });

  document.title = charmName || 'charm';
  updateFavicon();
  rebuildMapPacket();

  if (isDevMode) syncDevUi();
}

function rebuildMapPacket() {
  const tod = getTimeOfDay('auto');
  mapPacket = encodeMapPacket(mapRoads, {
    timeOfDay: tod.id,
    hasFix: Number.isFinite(mapLat) && Number.isFinite(mapLon),
    scaleMeters: 520,
    pinRgb: cfg.body,
  });
  const st = $('mapBenchStatus');
  if (st) {
    st.textContent = `${mapStageRoads.length} roads · ${mapAreaName} · ${mapSource} · ${mapPacket.length} B / ${MAP_MAX_BYTES} B`;
  }
  const areaEl = $('mapAreaLabel');
  if (areaEl) areaEl.textContent = mapAreaName;
}

function phoneLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location unavailable. Use HTTPS or the Android app.'));
    navigator.geolocation.getCurrentPosition(({ coords, timestamp }) => {
      resolve({ lat: coords.latitude, lon: coords.longitude, accuracy: Math.round(coords.accuracy), timestamp });
    }, e => reject(new Error(e.code === 1 ? 'Allow location access, then retry.' : 'No fix. Check location services and retry.')),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
  });
}

function centerMap(point, label) {
  mapRequest++;
  mapLat = point.lat;
  mapLon = point.lon;
  mapAreaName = label;
  charmWorld = latLonToWorld(mapLat, mapLon);
  Object.assign(mapPan, { x: 0, y: 0, targetX: 0, targetY: 0, dragging: false });
  $('mapAreaLabel').textContent = label;
  $('txtMapLat').value = mapLat.toFixed(5);
  $('txtMapLon').value = mapLon.toFixed(5);
}

function showLastKnown() {
  if (!lastKnown) return false;
  centerMap(lastKnown, 'Last seen near this phone · ' + new Date(lastKnown.timestamp).toLocaleString());
  return true;
}

async function refreshMapLocationAndRoads({ requestGeo = true } = {}) {
  followMap = requestGeo && paired;
  const request = ++mapRequest;
  const wasPaired = paired;
  let point = { lat: mapLat, lon: mapLon };
  if (requestGeo) {
    $('mapAreaLabel').textContent = 'Locating phone…';
    try {
      point = await phoneLocation();
    } catch (err) {
      if (request !== mapRequest) return;
      if (mapCapable && mapActive) ble.sendMapMode(false).catch(e => log(e.message));
      if (!showLastKnown()) mapLat = mapLon = null;
      $('mapAreaLabel').textContent = (lastKnown ? mapAreaName + ' · ' : '') + err.message;
      return;
    }
  }
  if (request !== mapRequest) return;
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon) || Math.abs(point.lat) > 90 || Math.abs(point.lon) > 180) return;
  const nearby = requestGeo && wasPaired && paired;
  const label = !requestGeo ? 'Manual preview' :
    (nearby ? 'Charm near this phone' : 'Phone only · Charm disconnected') + ' · ±' + point.accuracy + ' m';
  if (nearby) {
    lastKnown = { ...point, id: connectedId };
    if (ownsConnected() && point.accuracy <= 1000) {
      cloud.reportSighting({ charmIdHex: connectedId, lat: point.lat, lon: point.lon, flags: BEACON_FLAG.SETUP, accuracy: point.accuracy })
        .catch(err => { $('sbStatus').textContent = err.message; });
    }
    try { localStorage.setItem('charm.lastKnown', JSON.stringify(lastKnown)); } catch {}
  }
  centerMap(point, label);
  const generation = mapRequest;
  const [res, area] = await Promise.all([
    fetchOsmRoads(point.lat, point.lon, 520),
    fetchAreaName(point.lat, point.lon),
  ]);
  if (generation !== mapRequest) return;
  mapRoads = res.roads;
  mapStageRoads = res.stageRoads || res.roads;
  mapSource = res.source;
  const coords = point.lat.toFixed(4) + ', ' + point.lon.toFixed(4);
  mapAreaName = label + ' · ' + (area && area !== 'nearby' ? area : coords);
  rebuildMapPacket();
  if (mapActive && mapCapable && mapPacket) {
    try {
      await ble.sendMapData(mapPacket);
      if (mapActive && mapCapable && generation === mapRequest) {
        await ble.sendMapMode(true, getTimeOfDay('auto').id);
      }
      if (mapSource !== 'live') {
        $('mapAreaLabel').textContent = mapAreaName + ' · offline roads';
      }
    } catch (err) {
      $('mapAreaLabel').textContent = mapAreaName + ' · Device map unavailable';
      log(err.message);
    }
  }
  if (ownsConnected() && nearby && generation === mapRequest && cloud.charmRow?.device_id === connectedId) {
    cloud.recordPlace(cloud.charmRow?.id, { lat: point.lat, lon: point.lon, areaName: area || 'nearby' })
      .then(() => refreshCloudInsights()).catch(e => log(e.message));
  }
}

function toggleMapMode(forceState = null, keepPin = false) {
  if (wheelMode || swapAnim) return;
  mapActive = forceState === null ? !mapActive : Boolean(forceState);
  mapAnim = { startAt: performance.now(), from: mapZoom, to: mapActive ? 1 : 0, dur: 760 };
  if (!mapActive) {
    mapPan.dragging = false;
    mapPan.targetX = 0;
    mapPan.targetY = 0;
    mapUserZoomTarget = 1.0;
  }
  const stageMap = $('stageMapCanvas');
  if (stageMap) {
    stageMap.style.pointerEvents = mapActive ? 'auto' : 'none';
    stageMap.style.cursor = mapActive ? 'grab' : '';
  }
  const areaEl = $('mapAreaLabel');
  if (areaEl) {
    areaEl.style.pointerEvents = mapActive ? 'auto' : 'none';
    areaEl.style.cursor = mapActive ? 'pointer' : '';
  }
  const btnFlip = $('btnMapFlip');
  if (btnFlip) btnFlip.textContent = mapActive ? 'Zoom to Charm' : 'Toggle Map';
  updateConnUi();

  $('btnMap').textContent = mapActive ? 'back' : 'map';
  $('mapAttribution').classList.toggle('hidden', !mapActive);
  if (!mapActive) $('mapTileStatus').classList.add('hidden');
  if (!mapActive && mapCapable) ble.sendMapMode(false).catch(e => log(e.message));
  if (mapActive && mapCapable && mapPacket) {
    ble.sendMapData(mapPacket)
      .then(() => mapActive && mapCapable && ble.sendMapMode(true, getTimeOfDay('auto').id))
      .catch(e => log(e.message));
  }
  if (mapActive && !keepPin) {
    if (paired) refreshMapLocationAndRoads();
    else if (ownedIds.length) locateOwned();
    else if (!showLastKnown()) refreshMapLocationAndRoads();
  }
}

// Keep the foreground map current without overriding a selected historical pin.
setInterval(() => {
  if (!mapActive || !followMap || document.hidden || finder.open || mapPan.dragging ||
      Math.abs(mapPan.targetX) + Math.abs(mapPan.targetY) > 2) return;
  if (paired) refreshMapLocationAndRoads();
  else if (ownedIds.length) locateOwned();
}, 60000);

function connectionStatus(message) {
  $('connectionStatus').textContent = message;
  connecting = false;
}

function updateConnUi() {
  const on = paired;
  const label = charmName || 'charm';
  const btn = $('btnConnect');
  btn.textContent = label;
  btn.setAttribute('aria-label', (on ? 'Disconnect ' : 'Connect ') + label);
  btn.style.color = on ? hexOf(cfg.body) : '#ffffff';
  const badge = $('modeBadge');
  if (badge) {
    const showVinyl = on ? deviceMode === 1 : playing;
    const showPair = on && deviceMode === 2;
    const showMap = deviceMode === 3 || (!on && !playing && mapActive);
    badge.textContent = showPair ? 'Pairing' : (showVinyl ? 'Vinyl Mode' : (showMap ? 'Vector Map' : 'Idle Pet'));
    badge.classList.toggle('vinyl', showVinyl);
  }
}

// ---- Cached Layout Measurements (zero per-frame DOM reflow!) ----
const layout = {
  stageW: 1280, stageH: 800,
  winW: 1280, winH: 800,
  mainSize: 360, miniSize: 70,
  eyeW: 110, eyeH: 28,
  pupW: 110, pupH: 28,
};

function measureLayout() {
  layout.winW = window.innerWidth;
  layout.winH = window.innerHeight;
  layout.stageW = $('heroStage').clientWidth || layout.winW;
  layout.stageH = $('heroStage').clientHeight || layout.winH;
  layout.mainSize = Math.max(170, $('blobFrame').offsetWidth || 260);
  layout.miniSize = Math.max(42, miniDefs[0].el.offsetWidth || 56);
  layout.eyeW = $('calloutEye').offsetWidth || 110;
  layout.eyeH = $('calloutEye').offsetHeight || 28;
  layout.pupW = $('calloutPupil').offsetWidth || 110;
  layout.pupH = $('calloutPupil').offsetHeight || 28;
}

if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(measureLayout);
  ro.observe($('heroStage'));
  ro.observe($('blobFrame'));
}
window.addEventListener('resize', measureLayout, { passive: true });

// ---- 3D Spherical Blob Renderer ----
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const pointer = { x: 0, y: 0, active: false, at: -1e9 };

window.addEventListener('pointermove', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.active = true;
  pointer.at = performance.now();
  if (wheelDragging && wheelMode) pickWheelFromPointer(e.clientX, e.clientY);
}, { passive: true });

window.addEventListener('pointerup', () => {
  wheelDragging = false;
}, { passive: true });

window.addEventListener('pointercancel', () => {
  wheelDragging = false;
}, { passive: true });

function drawSphereBlob(
  ctx, size,
  irisYaw, irisPitch, pupYaw, pupPitch,
  blinkT, smile, pokeSquash, pupBreath,
  bodyRgb, pupLRgb, pupRRgb, shape,
  anchorsOut, activeWheelMode,
) {
  const cx = size / 2;
  const cy = size / 2;
  const R = size * 0.49;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1 + pokeSquash * 0.09, 1 - pokeSquash * 0.09);

  // Pure matte obsidian black sphere
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fillStyle = '#000000';
  ctx.fill();
  ctx.clip();

  const pitchCos = Math.cos(irisPitch);

  const eyeDefs = [
    { isLeft: true,  baseLat: -0.45, pupRgb: pupLRgb },
    { isLeft: false, baseLat:  0.45, pupRgb: pupRRgb },
  ];

  const baseRx = R * 0.395;
  const baseRy = R * 0.43;
  const pd = PUPILS[shape] || PUPILS[1];

  for (const ed of eyeDefs) {
    const side = ed.isLeft ? 1 : -1;
    const isRightWheelEye = activeWheelMode === 'eye' && !ed.isLeft;
    const isRightWheelPupil = activeWheelMode === 'pupil' && !ed.isLeft;
    // Keep the wheel eye open while letting the other eye blink naturally!
    const eyeBlink = (isRightWheelEye || isRightWheelPupil) ? 0 : blinkT;
    const open = clamp(1 - 0.94 * eyeBlink, 0.06, 1);

    // Clamp lon & lat so eyes never roll onto the invisible back of the sphere
    const lon = clamp(ed.baseLat + irisYaw * 0.72, -0.72, 0.72);
    const lat = clamp(irisPitch * 0.65, -0.30, 0.30);

    const sx = Math.sin(lon) * Math.cos(lat);
    const sy = Math.sin(lat);
    const sz = Math.cos(lon) * Math.cos(lat);

    const ex = sx * R * 0.96;
    const ey = sy * R * 0.86;

    const foreshortenX = clamp(Math.pow(Math.max(0.32, sz), 0.72), 0.38, 1);
    const foreshortenY = clamp(0.88 + 0.12 * pitchCos, 0.76, 1);
    const rx = baseRx * foreshortenX;
    const ry = baseRy * foreshortenY * open;
    const bodyTilt = -side * 0.10 + irisYaw * 0.12 * sy + irisPitch * 0.06 * sx;

    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(bodyTilt);

    if (eyeBlink > 0.82) {
      ctx.beginPath();
      ctx.moveTo(-rx * 0.88, 0);
      ctx.quadraticCurveTo(0, baseRy * 0.36, rx * 0.88, 0);
      ctx.strokeStyle = hexOf(bodyRgb);
      ctx.lineWidth = Math.max(2.5, R * 0.032);
      ctx.lineCap = 'round';
      ctx.stroke();
    } else {
      // Outer eye iris
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      if (isRightWheelEye) {
        ctx.save();
        ctx.clip();
        const wheelR = Math.max(rx, ry);
        const wc = getColorWheelCanvas(wheelR, wheelHsv[2]);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(wc, -rx, -ry, rx * 2, ry * 2);

        // Reticle dot on the eye wheel
        const ang = (wheelHsv[0] * Math.PI) / 180;
        const kx = Math.cos(ang) * wheelHsv[1] * rx;
        const ky = Math.sin(ang) * wheelHsv[1] * ry;
        ctx.beginPath();
        ctx.arc(kx, ky, Math.max(5, rx * 0.12), 0, Math.PI * 2);
        ctx.fillStyle = hexOf(bodyRgb);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();

        if (anchorsOut) {
          wheelCenter = { x: cx + ex, y: cy + ey, r: wheelR * 0.92 };
        }
      } else {
        ctx.fillStyle = hexOf(bodyRgb);
        ctx.fill();
      }

      if (smile > 0.05 && !isRightWheelEye && !isRightWheelPupil) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = '#000000';
        ctx.beginPath();
        ctx.ellipse(0, ry * (1.28 - 0.38 * smile), rx * 0.92, ry * 0.66, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Pupil (skip drawing pupil over the eye-wheel so the whole right eye is the clean wheel)
      if (!isRightWheelEye) {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.clip();

        // Independent pupil parallax & micro-saccade inside the eye
        const pupParallaxX = Math.sin(pupYaw) * rx * 0.54;
        const pupParallaxY = Math.sin(pupPitch) * ry * 0.52;
        const ppx = isRightWheelPupil ? pupParallaxX * 0.35 : (side * pd.u * rx * 0.68 + pupParallaxX);
        const ppy = isRightWheelPupil ? pupParallaxY * 0.35 : (pd.v * ry * 0.68 + pupParallaxY);
        const prx = isRightWheelPupil ? rx * 0.68 : pd.rxF * rx * pupBreath;
        const pry = isRightWheelPupil ? rx * 0.68 : (pd.round ? prx : pd.ryF * ry * pupBreath);

        ctx.translate(ppx, ppy);
        if (!isRightWheelPupil) ctx.rotate(side * pd.tilt);

        if (isRightWheelPupil) {
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(0, 0, prx, pry, 0, 0, Math.PI * 2);
          ctx.clip();
          const wc = getColorWheelCanvas(prx, wheelHsv[2]);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(wc, -prx, -pry, prx * 2, pry * 2);
          ctx.restore();

          const ang = (wheelHsv[0] * Math.PI) / 180;
          const kx = Math.cos(ang) * wheelHsv[1] * prx;
          const ky = Math.sin(ang) * wheelHsv[1] * pry;
          ctx.beginPath();
          ctx.arc(kx, ky, Math.max(4.5, prx * 0.14), 0, Math.PI * 2);
          ctx.fillStyle = hexOf(ed.pupRgb);
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();

          if (anchorsOut) {
            wheelCenter = { x: cx + ex + ppx, y: cy + ey + ppy, r: prx };
          }
        } else {
          ctx.beginPath();
          ctx.ellipse(0, 0, prx, pry, 0, 0, Math.PI * 2);
          ctx.fillStyle = hexOf(ed.pupRgb);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    ctx.restore();

    if (anchorsOut) {
      const pupAx = cx + ex + (side * pd.u * rx * 0.68 + Math.sin(pupYaw) * rx * 0.54) * 0.5;
      const pupAy = cy + ey + (pd.v * ry * 0.68 + Math.sin(pupPitch) * ry * 0.52) * 0.5;
      if (ed.isLeft) {
        anchorsOut.leftEye = { x: cx + ex - rx * 0.62, y: cy + ey - ry * 0.30 };
        anchorsOut.leftPupil = { x: pupAx, y: pupAy };
      } else {
        anchorsOut.rightEye = { x: cx + ex + rx * 0.62, y: cy + ey - ry * 0.30 };
        anchorsOut.rightPupil = { x: pupAx, y: pupAy };
      }
    }
  }
  ctx.restore();
}

const heroCanvas = $('heroBlob');
const heroCtx = heroCanvas.getContext('2d');
const heroState = {
  irisYaw: 0, irisPitch: 0,
  pupYaw: 0, pupPitch: 0,
  targetYaw: 0, targetPitch: 0,
  pupMicroX: 0, pupMicroY: 0, pupMicroAt: 0, pupMicroNext: 900,
  glanceAt: 0, glanceNext: 1400,
  blinkAt: -1e4, blinkNext: 2200,
  pokeAt: -1e4,
  wakeStart: -1e9,
};

const miniDefs = [
  { el: $('mini0'), shape: 0, offset: 0,               yaw: 0, pitch: 0, blinkOffset: 900,  x: 0, y: 0 },
  { el: $('mini1'), shape: 2, offset: Math.PI * 2 / 3, yaw: 0, pitch: 0, blinkOffset: 2100, x: 0, y: 0 },
  { el: $('mini2'), shape: 3, offset: Math.PI * 4 / 3, yaw: 0, pitch: 0, blinkOffset: 3400, x: 0, y: 0 },
];

let swapAnim = null;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

miniDefs.forEach((m, idx) => {
  const triggerSwap = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (swapAnim || wheelMode) return;
    const pickedShape = m.shape;
    const prevMainShape = cfg.shape;
    cfg.shape = pickedShape;
    pushConfig();

    if (reduceMotion) {
      m.shape = prevMainShape;
      syncUi();
      return;
    }

    swapAnim = {
      idx,
      startAt: performance.now(),
      dur: 460,
      fromX: m.x,
      fromY: m.y,
      fromShape: pickedShape,
      prevMainShape,
    };
    m.el.style.zIndex = '5';
    $('blobFrame').style.zIndex = '2';
  };
  m.el.addEventListener('pointerdown', triggerSwap);
  m.el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') triggerSwap(e);
  });
});

// Pointer down on hero canvas: either drag color wheel or tap to poke (or open pupil wheel if clicking pupil)
heroCanvas.addEventListener('pointerdown', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.active = true;
  pointer.at = performance.now();

  if (wheelMode) {
    e.stopPropagation();
    const rect = heroCanvas.getBoundingClientRect();
    const lx = ((e.clientX - rect.left) / (rect.width || 1)) * layout.mainSize;
    const ly = ((e.clientY - rect.top) / (rect.height || 1)) * layout.mainSize;
    if (Math.hypot(lx - wheelCenter.x, ly - wheelCenter.y) <= wheelCenter.r * 1.32) {
      wheelDragging = true;
      heroCanvas.setPointerCapture?.(e.pointerId);
      pickWheelFromPointer(e.clientX, e.clientY);
    } else {
      closeWheel();
    }
    return;
  }

  const now = performance.now();
  if (!swapAnim && (now - lastHeroTapAt) < 320 && Math.hypot(e.clientX - lastHeroTapX, e.clientY - lastHeroTapY) < 28) {
    clearTimeout(pokeDelayTimer);
    pokeDelayTimer = null;
    lastHeroTapAt = 0;
    heroState.pokeAt = -1e4;
    toggleMapMode();
    return;
  }
  lastHeroTapAt = now;
  lastHeroTapX = e.clientX;
  lastHeroTapY = e.clientY;

  clearTimeout(pokeDelayTimer);
  pokeDelayTimer = setTimeout(() => {
    pokeDelayTimer = null;
    heroState.pokeAt = performance.now();
    if (ble.connected) ble.wake().catch((err) => log(err.message));
  }, 230);
});

const stageMapCanvas = $('stageMapCanvas');
const stageMapCtx = stageMapCanvas ? stageMapCanvas.getContext('2d') : null;
if (stageMapCanvas) {
  stageMapCanvas.addEventListener('pointerdown', (e) => {
    if (!mapActive) return;
    const now = performance.now();
    if ((now - lastMapTapAt) < 320 && Math.hypot(e.clientX - lastMapTapX, e.clientY - lastMapTapY) < 28) {
      lastMapTapAt = 0;
      toggleMapMode(false);
      return;
    }
    lastMapTapAt = now;
    lastMapTapX = e.clientX;
    lastMapTapY = e.clientY;

    mapPan.dragging = true;
    mapPan.startX = e.clientX;
    mapPan.startY = e.clientY;
    mapPan.baseX = mapPan.targetX;
    mapPan.baseY = mapPan.targetY;
    stageMapCanvas.style.cursor = 'grabbing';
    stageMapCanvas.setPointerCapture?.(e.pointerId);
  });

  stageMapCanvas.addEventListener('pointermove', (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
    pointer.at = performance.now();
    if (!mapActive || !mapPan.dragging) return;
    const pxPerW = stagePxPerWorld(layout.stageW, layout.stageH, mapUserZoom, clamp(mapZoom, 0, 1));
    const maxPan = TILE_SIZE * 1.15;
    mapPan.targetX = clamp(mapPan.baseX - (e.clientX - mapPan.startX) / Math.max(0.05, pxPerW), -maxPan, maxPan);
    mapPan.targetY = clamp(mapPan.baseY - (e.clientY - mapPan.startY) / Math.max(0.05, pxPerW), -maxPan, maxPan);
  });

  stageMapCanvas.addEventListener('wheel', (e) => {
    if (!mapActive) return;
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.9 : 1.11;
    mapUserZoomTarget = clamp(mapUserZoomTarget * factor, 0.65, 2.2);
  }, { passive: false });

  const endMapDrag = () => {
    if (!mapPan.dragging) return;
    mapPan.dragging = false;
    stageMapCanvas.style.cursor = mapActive ? 'grab' : '';
    // Keep the pin's source visible while panning.
  };
  stageMapCanvas.addEventListener('pointerup', endMapDrag);
  stageMapCanvas.addEventListener('pointercancel', endMapDrag);
}

$('mapAreaLabel')?.addEventListener('click', (e) => {
  if (!mapActive) return;
  e.stopPropagation();
  mapPan.targetX = 0;
  mapPan.targetY = 0;
  mapUserZoomTarget = 1.0;
  if ($('mapAreaLabel')) $('mapAreaLabel').textContent = mapAreaName;
});

// Tapping outside the face/HUD dismisses the color wheel cleanly
$('stage').addEventListener('pointerdown', (e) => {
  if (!wheelMode) return;
  if (e.target === heroCanvas || $('wheelHud').contains(e.target)) return;
  closeWheel();
});

$('calloutEye').addEventListener('click', (e) => {
  e.stopPropagation();
  openWheel('eye');
});
$('calloutPupil').addEventListener('click', (e) => {
  e.stopPropagation();
  openWheel('pupil');
});

let calloutHovered = false;
for (const el of [$('calloutEye'), $('calloutPupil')]) {
  el.addEventListener('pointerenter', () => { calloutHovered = true; });
  el.addEventListener('pointerleave', () => { calloutHovered = false; });
}

let calloutAngle = -2.35;
let currentLineSide = -1; // -1 = eye on left, +1 = eye on right
let lineSwitchAlpha = 1;
let lineFadingOut = false;
let wheelZoomSmooth = 0;

const blinkCurve = (b) => (b < 80 ? (b / 80) * 0.95 : b < 200 ? (1 - (b - 80) / 120) * 0.95 : 0);

function updateLeaderLines(anchors, floatX, floatY, rotRad, eyePos, pupilPos, dt) {
  const halfStageX = layout.stageW * 0.5;
  const halfStageY = layout.stageH * 0.5;
  const halfMain = layout.mainSize * 0.5;
  const cosR = Math.cos(rotRad), sinR = Math.sin(rotRad);

  const desiredSide = eyePos.x < 0 ? -1 : 1;
  if (desiredSide !== currentLineSide && !lineFadingOut) {
    lineFadingOut = true;
  }
  if (lineFadingOut) {
    lineSwitchAlpha = Math.max(0, lineSwitchAlpha - dt * 7.5);
    if (lineSwitchAlpha <= 0.02) {
      currentLineSide = desiredSide;
      lineFadingOut = false;
    }
  } else if (lineSwitchAlpha < 1) {
    lineSwitchAlpha = Math.min(1, lineSwitchAlpha + dt * 6.5);
  }

  const mapAnchor = (pt) => {
    const lx = pt.x - halfMain;
    const ly = pt.y - halfMain;
    return {
      x: halfStageX + floatX + lx * cosR - ly * sinR,
      y: halfStageY + floatY + lx * sinR + ly * cosR,
    };
  };

  const placeLine = (lineId, startPt, pos, cw, ch) => {
    const tx = halfStageX + pos.x;
    const ty = halfStageY + pos.y;
    const dx = tx - startPt.x;
    const dy = ty - startPt.y;
    const dist = Math.hypot(dx, dy) || 1;
    const stopGap = Math.min(dist * 0.42, Math.hypot(cw * 0.44 * (dx / dist), ch * 0.72 * (dy / dist)) + 14);
    const x2 = tx - (dx / dist) * stopGap;
    const y2 = ty - (dy / dist) * stopGap;

    const line = $(lineId);
    line.setAttribute('x1', startPt.x.toFixed(1));
    line.setAttribute('y1', startPt.y.toFixed(1));
    line.setAttribute('x2', x2.toFixed(1));
    line.setAttribute('y2', y2.toFixed(1));
  };

  const eyeOnLeft = currentLineSide < 0;
  const eyeAnchor = eyeOnLeft ? anchors.leftEye : anchors.rightEye;
  const pupAnchor = eyeOnLeft ? anchors.rightPupil : anchors.leftPupil;

  if (eyeAnchor) placeLine('lineEye', mapAnchor(eyeAnchor), eyePos, layout.eyeW, layout.eyeH);
  if (pupAnchor) placeLine('linePupil', mapAnchor(pupAnchor), pupilPos, layout.pupW, layout.pupH);
}

let lastHeroT = performance.now();
function tickHero(now) {
  const dt = Math.min(0.1, (now - lastHeroT) / 1000);
  lastHeroT = now;
  const tSec = now / 1000;

  const isMobile = layout.winW <= 600;
  const dpr = Math.min(isMobile ? 2 : 2.5, window.devicePixelRatio || 1);
  const mainSize = layout.mainSize;
  const miniSize = layout.miniSize;

  const targetCanvasPx = Math.round(mainSize * dpr);
  if (heroCanvas.width !== targetCanvasPx) {
    heroCanvas.width = heroCanvas.height = targetCanvasPx;
  }
  heroCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Smoothly ease the 2-color darker moody background toward delayed targets
  const bgK = 1 - Math.exp(-dt * 1.8);
  for (let i = 0; i < 3; i++) {
    bgBody[i] += (bgTargetBody[i] - bgBody[i]) * bgK;
    bgPup[i] += (bgTargetPup[i] - bgPup[i]) * bgK;
  }
  applyBgCssVars();

  // Smooth zoom transition for in-eye color wheel
  const targetZoom = wheelMode ? 1 : 0;
  const zk = 1 - Math.pow(1 - 0.18, dt * 60);
  wheelZoomSmooth += (targetZoom - wheelZoomSmooth) * zk;

  const pointerLive = !wheelDragging && pointer.active && (now - pointer.at) < 4200;
  if (wheelDragging) {
    heroState.targetYaw = 0;
    heroState.targetPitch = 0;
  } else if (pointerLive) {
    const cx = layout.winW * 0.5;
    const cy = layout.winH * 0.5;
    const dx = (pointer.x - cx) / Math.max(140, layout.winW * 0.34);
    const dy = (pointer.y - cy) / Math.max(140, layout.winH * 0.34);
    const gazeAtten = wheelMode ? 0.55 : 1;
    // Clamped so eyes never roll onto invisible back of sphere
    heroState.targetYaw = clamp(dx, -1, 1) * 0.34 * gazeAtten;
    heroState.targetPitch = clamp(dy, -1, 1) * 0.26 * gazeAtten;
  } else if (!reduceMotion && now - heroState.glanceAt > heroState.glanceNext) {
    heroState.glanceAt = now;
    heroState.glanceNext = 1200 + Math.random() * 2400;
    const center = Math.random() < 0.35;
    const glanceAtten = wheelMode ? 0.45 : 1;
    heroState.targetYaw = center ? 0 : (Math.random() * 2 - 1) * 0.30 * glanceAtten;
    heroState.targetPitch = center ? 0 : (Math.random() * 2 - 1) * 0.18 * glanceAtten;
  }

  // Independent pupil micro-saccades (keep alive during color wheel unless actively dragging)
  if (!wheelDragging && !reduceMotion && now > heroState.pupMicroNext) {
    heroState.pupMicroAt = now;
    heroState.pupMicroNext = now + 750 + Math.random() * 1650;
    const rest = Math.random() < 0.4;
    const microAtten = wheelMode ? 0.5 : 1;
    heroState.pupMicroX = rest ? 0 : (Math.random() * 2 - 1) * 0.085 * microAtten;
    heroState.pupMicroY = rest ? 0 : (Math.random() * 2 - 1) * 0.065 * microAtten;
  } else if (wheelDragging) {
    heroState.pupMicroX = 0;
    heroState.pupMicroY = 0;
  }

  const swayAtten = wheelDragging ? 0.2 : (wheelMode ? 0.65 : 1);
  const swayYaw = reduceMotion ? 0 : Math.sin(tSec * 0.7) * 0.045 * swayAtten;
  const swayPitch = reduceMotion ? 0 : Math.cos(tSec * 0.9) * 0.032 * swayAtten;

  const kIris = 1 - Math.pow(1 - 0.11, dt * 60);
  const kPup = 1 - Math.pow(1 - 0.26, dt * 60);
  heroState.irisYaw += (heroState.targetYaw - heroState.irisYaw) * kIris;
  heroState.irisPitch += (heroState.targetPitch - heroState.irisPitch) * kIris;
  heroState.pupYaw += (heroState.targetYaw + heroState.pupMicroX - heroState.pupYaw) * kPup;
  heroState.pupPitch += (heroState.targetPitch + heroState.pupMicroY - heroState.pupPitch) * kPup;

  let wakeMainAlpha = 1;
  let wakeMiniAlpha = 1;
  let wakeCalloutAlpha = 1;
  let wakeBlink = 0;
  let wakeScale = 1;
  let wakePupScale = 1;
  let suppressBlink = false;

  if (heroState.wakeStart === Infinity) {
    wakeMainAlpha = 0;
    wakeMiniAlpha = 0;
    wakeCalloutAlpha = 0;
    wakeBlink = 0.96;
    wakeScale = 0.94;
    wakePupScale = 0.86;
    suppressBlink = true;
  } else {
    const w = now - heroState.wakeStart;
    if (w >= 0 && w < 1400) {
      wakeMainAlpha = clamp(w / 460, 0, 1);
      wakeMiniAlpha = clamp((w - 300) / 560, 0, 1);
      wakeCalloutAlpha = clamp((w - 560) / 520, 0, 1);
      const scaleT = clamp(w / 620, 0, 1);
      wakeScale = 0.94 + 0.06 * (1 - Math.pow(1 - scaleT, 3));
      const openT = clamp((w - 300) / 620, 0, 1);
      const easeOut = 1 - Math.pow(1 - openT, 3);
      wakeBlink = 0.96 * (1 - easeOut);
      wakePupScale = 0.86 + 0.14 * easeOut;
    }
    if (w >= 0 && w < 1600) suppressBlink = true;
  }

  let blink = 0;
  if (!reduceMotion && !suppressBlink) {
    if (now - heroState.blinkAt > heroState.blinkNext) {
      heroState.blinkAt = now;
      heroState.blinkNext = Math.random() < 0.12 ? 230 : 2300 + Math.random() * 3800;
    }
    blink = blinkCurve(now - heroState.blinkAt);
  }

  const pokeElapsed = (now - heroState.pokeAt) / 1000;
  const pokeActive = !wheelMode && pokeElapsed >= 0 && pokeElapsed < 1.1;
  const pokeSquash = pokeActive ? Math.sin(pokeElapsed * Math.PI * 3.5) * Math.exp(-pokeElapsed * 3.2) : 0;
  const smile = pokeActive ? Math.sin(Math.min(1, pokeElapsed / 1.1) * Math.PI) : 0;
  const pupBreath = reduceMotion ? 1 : (1 + 0.045 * Math.sin(tSec * 2.1));

  // Keep gentle floating & breathing alive when zoomed in for color wheel!
  const floatAtten = 1 - 0.45 * wheelZoomSmooth;
  let mainFloatX = 0, mainFloatY = 0, mainRotDeg = 0;
  if (!reduceMotion) {
    mainFloatX = Math.sin(tSec * 0.92) * 5.5 * floatAtten;
    mainFloatY = Math.sin(tSec * 1.38) * 6.5 * floatAtten;
    mainRotDeg = Math.sin(tSec * 0.74) * 3.0 * floatAtten;
  }

  const blobR = mainSize * 0.5;
  const portraitMode = layout.stageW < layout.stageH * 0.82;
  const orbitRx = portraitMode
    ? Math.min(layout.stageW * 0.5 - miniSize * 0.5 - 14, blobR * 1.30)
    : blobR * 1.24;
  const orbitRy = portraitMode ? blobR * 1.36 : blobR * 1.24;
  const ratio = miniSize / mainSize;
  const invRatio = mainSize / miniSize;

  let swapE = 0;
  if (swapAnim) {
    const rawT = clamp((now - swapAnim.startAt) / swapAnim.dur, 0, 1);
    swapE = easeInOutCubic(rawT);
    if (rawT >= 1) {
      const done = swapAnim;
      swapAnim = null;
      miniDefs[done.idx].shape = done.prevMainShape;
      miniDefs[done.idx].el.style.zIndex = '2';
      $('blobFrame').style.zIndex = '2';
      $('leaderSvg').style.opacity = '1';
      syncUi();
    }
  }

  if (mapAnim) {
    const rawT = clamp((now - mapAnim.startAt) / mapAnim.dur, 0, 1);
    mapZoom = mapAnim.from + (mapAnim.to - mapAnim.from) * easeInOutQuart(rawT);
    if (rawT >= 1) mapAnim = null;
  } else {
    mapZoom = mapActive ? 1 : 0;
  }
  const mapZoomE = clamp(mapZoom, 0, 1);
  const mapFade = clamp(1 - mapZoomE * 1.9, 0, 1);

  // Subtle idle drift + free world panning & scroll-zoom in map mode
  let idleDriftX = 0, idleDriftY = 0;
  if (!reduceMotion && mapZoom > 0.01) {
    idleDriftX = Math.sin(tSec * 0.42) * 5.0;
    idleDriftY = Math.cos(tSec * 0.34) * 3.5;
  }
  mapPan.x += (mapPan.targetX - mapPan.x) * (1 - Math.pow(1 - 0.22, dt * 60));
  mapPan.y += (mapPan.targetY - mapPan.y) * (1 - Math.pow(1 - 0.22, dt * 60));
  mapUserZoom += (mapUserZoomTarget - mapUserZoom) * (1 - Math.pow(1 - 0.16, dt * 60));

  const camWx = charmWorld.x + mapPan.x;
  const camWy = charmWorld.y + mapPan.y;
  const pxPerW = stagePxPerWorld(layout.stageW, layout.stageH, mapUserZoom, mapZoomE);

  // Render colorful multi-tile organic map behind the charm when zoomed out
  if (stageMapCanvas && stageMapCtx) {
    if (mapZoom > 0.005 && mapLat !== null) {
      const sw = layout.stageW;
      const sh = layout.stageH;
      const mdpr = Math.min(2, window.devicePixelRatio || 1);
      const tw = Math.round(sw * mdpr);
      const th = Math.round(sh * mdpr);
      if (stageMapCanvas.width !== tw || stageMapCanvas.height !== th) {
        stageMapCanvas.width = tw;
        stageMapCanvas.height = th;
      }
      stageMapCtx.setTransform(mdpr, 0, 0, mdpr, 0, 0);
      const rect = stageMapCanvas.getBoundingClientRect();
      const tiles = prefetchBoundedTiles(charmWorld.x, charmWorld.y, camWx, camWy, sw, sh, pxPerW, 2);
      const ready = tiles.some(tile => tile.ready && !tile.error);
      const failed = tiles.some(tile => tile.error);
      const status = $('mapTileStatus');
      const text = ready ? (failed ? 'Some map tiles unavailable. Retrying?' : '')
        : failed ? 'Map tiles unavailable. Check internet access. Retrying?' : 'Loading map?';
      if (status.textContent !== text) status.textContent = text;
      status.classList.toggle('hidden', !text);
      drawStageMap(
        stageMapCtx, sw, sh,
        {
          tiles,
          camWx,
          camWy,
          userZoom: mapUserZoom,
          zoomProgress: mapZoomE,
          idleDriftX,
          idleDriftY,
          pointerActive: pointerLive,
          pointerX: pointer.x - rect.left,
          pointerY: pointer.y - rect.top,
        },
        cfg.body,
      );
      stageMapCanvas.style.opacity = clamp(mapZoom * 1.35, 0, 1).toFixed(3);
    } else if (stageMapCanvas.style.opacity !== '0') {
      stageMapCanvas.style.opacity = '0';
    }
  }
  const areaEl = $('mapAreaLabel');
  if (areaEl) areaEl.style.opacity = clamp((mapZoom - 0.35) / 0.65, 0, 1).toFixed(2);

  const anchors = {};
  const mainRenderShape = swapAnim ? swapAnim.prevMainShape : cfg.shape;
  drawSphereBlob(
    heroCtx, mainSize,
    heroState.irisYaw + swayYaw, heroState.irisPitch + swayPitch,
    heroState.pupYaw + swayYaw, heroState.pupPitch + swayPitch,
    Math.max(blink, wakeBlink), smile, pokeSquash, pupBreath * wakePupScale,
    cfg.body, cfg.pupL, cfg.pupR, mainRenderShape,
    anchors, wheelMode,
  );

  // Orbiting 3 mini-blobs: stay moving, gently dimmed out of spotlight during wheelMode!
  const miniSpotOpacity = (1 - 0.72 * wheelZoomSmooth) * mapFade;
  const calloutFade = clamp(1 - wheelZoomSmooth * 1.4, 0, 1) * mapFade;
  const miniAngles = [];
  for (let idx = 0; idx < miniDefs.length; idx++) {
    const m = miniDefs[idx];
    const ang = m.offset + (reduceMotion ? 0 : tSec * 0.28);
    miniAngles.push(ang);
    const relFloatX = reduceMotion ? 0 : Math.sin(tSec * 1.55 + idx * 2.1) * 4.5;
    const relFloatY = reduceMotion ? 0 : Math.cos(tSec * 1.35 + idx * 1.7) * 4.5;
    const orbitExpand = 1 + mapZoomE * 0.35;
    const ox = mainFloatX * 0.35 + Math.cos(ang) * orbitRx * orbitExpand + relFloatX;
    const oy = mainFloatY * 0.35 + Math.sin(ang) * orbitRy * orbitExpand + relFloatY;
    m.x = ox;
    m.y = oy;

    let drawX = ox, drawY = oy, drawScale = 1;
    let mRot = reduceMotion ? 0 : Math.sin(tSec * 1.15 + idx * 1.9) * 5;
    let renderShape = m.shape;
    const isSwappingMini = Boolean(swapAnim && swapAnim.idx === idx);

    if (isSwappingMini) {
      const dx = mainFloatX - swapAnim.fromX;
      const dy = mainFloatY - swapAnim.fromY;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const arc = Math.sin(swapE * Math.PI) * 34;
      drawX = swapAnim.fromX + dx * swapE - nx * arc;
      drawY = swapAnim.fromY + dy * swapE - ny * arc;
      drawScale = 1 + (invRatio - 1) * swapE;
      mRot = 0;
      renderShape = swapAnim.fromShape;
    }

    m.el.style.opacity = (miniSpotOpacity * wakeMiniAlpha).toFixed(2);
    m.el.style.pointerEvents = mapActive ? 'none' : '';
    m.el.style.transform = `translate3d(${drawX.toFixed(1)}px, ${drawY.toFixed(1)}px, 0) scale(${drawScale.toFixed(3)}) rotate(${mRot.toFixed(2)}deg)`;

    const mc = m.el.querySelector('canvas');
    const mg = mc.getContext('2d');
    const miniRes = isSwappingMini ? 180 : 120;
    if (mc.width !== miniRes) mc.width = mc.height = miniRes;
    let ty = 0, tp = 0;
    if (pointerLive) {
      const mxAbs = layout.winW * 0.5 + ox;
      const myAbs = layout.winH * 0.5 + oy;
      ty = clamp((pointer.x - mxAbs) / 240, -1, 1) * 0.34;
      tp = clamp((pointer.y - myAbs) / 240, -1, 1) * 0.26;
    } else {
      ty = Math.sin(tSec * 1.1 + m.offset) * 0.22;
      tp = Math.cos(tSec * 0.9 + m.offset) * 0.14;
    }
    const km = 1 - Math.pow(1 - 0.14, dt * 60);
    m.yaw += (ty - m.yaw) * km;
    m.pitch += (tp - m.pitch) * km;
    const mb = reduceMotion ? 0 : blinkCurve((now + m.blinkOffset) % 3600);
    drawSphereBlob(mg, miniRes, m.yaw, m.pitch, m.yaw, m.pitch, mb, 0, 0, 1, cfg.body, cfg.pupL, cfg.pupR, renderShape, null, null);
  }

  // Main sphere transform (swap arc, or GTA 5 zoom-out to miniature map avatar locked to charmWorld)
  const avatarScale = clamp((54 * (0.75 + 0.25 * mapUserZoom)) / mainSize, 0.12, 0.28);
  const baseScale = (1 + 0.25 * wheelZoomSmooth) * wakeScale;
  const finalScale = baseScale * Math.pow(avatarScale / baseScale, mapZoomE);
  const charmDx = (charmWorld.x - camWx) * pxPerW;
  const charmDy = (charmWorld.y - camWy) * pxPerW;
  const blobX = mainFloatX * (1 - mapZoomE * 0.75) + (charmDx + idleDriftX) * mapZoomE;
  const blobY = mainFloatY * (1 - mapZoomE * 0.75) + (charmDy + idleDriftY) * mapZoomE;
  const blobRot = mainRotDeg * (1 - mapZoomE * 0.75);
  const offEdge = Math.max(Math.abs(charmDx) / (layout.stageW * 0.45), Math.abs(charmDy) / (layout.stageH * 0.45));
  const charmVis = mapZoomE > 0.5 ? clamp(1.35 - offEdge, 0, 1) : 1;
  $('blobFrame').style.opacity = (wakeMainAlpha * charmVis).toFixed(2);
  if (swapAnim) {
    const tMini = miniDefs[swapAnim.idx];
    const dx = tMini.x - mainFloatX;
    const dy = tMini.y - mainFloatY;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const arc = Math.sin(swapE * Math.PI) * 34;
    const mx = mainFloatX + dx * swapE + nx * arc;
    const my = mainFloatY + dy * swapE + ny * arc;
    const mScale = 1 + (ratio - 1) * swapE;
    $('blobFrame').style.transform = `translate3d(${mx.toFixed(1)}px, ${my.toFixed(1)}px, 0) scale(${mScale.toFixed(3)}) rotate(${mainRotDeg.toFixed(2)}deg)`;
  } else {
    $('blobFrame').style.transform = `translate3d(${blobX.toFixed(1)}px, ${blobY.toFixed(1)}px, 0) scale(${finalScale.toFixed(3)}) rotate(${blobRot.toFixed(2)}deg)`;
  }

  // Callout positions: desktop orbits outside mini-blobs with anti-overlap speed; mobile portrait stays cleanly at top & bottom arcs
  let eyePos, pupilPos;
  if (portraitMode) {
    const arcY = Math.min(layout.stageH * 0.5 - 58, orbitRy + miniSize * 0.55 + 42);
    const maxArcX = Math.max(36, layout.stageW * 0.5 - 92);
    const swayX = reduceMotion ? 0 : Math.sin(tSec * 0.36) * maxArcX;
    eyePos = { x: swayX, y: -arcY };
    pupilPos = { x: -swayX, y: arcY };
  } else {
    if (!reduceMotion && !calloutHovered && !wheelMode) {
      let spd = 0.21;
      for (const ma of miniAngles) {
        const diff1 = Math.abs(Math.atan2(Math.sin(calloutAngle - ma), Math.cos(calloutAngle - ma)));
        const diff2 = Math.abs(Math.atan2(Math.sin(calloutAngle + Math.PI - ma), Math.cos(calloutAngle + Math.PI - ma)));
        if (diff1 < 0.42 || diff2 < 0.42) spd = 0.14;
      }
      calloutAngle += dt * spd;
    }
    const maxHalfW = Math.max(120, layout.stageW * 0.5 - 96);
    const maxHalfH = Math.max(150, layout.stageH * 0.5 - 26);
    const calloutRx = Math.min(maxHalfW, Math.max(orbitRx + miniSize * 0.65 + 78, blobR * 1.76));
    const calloutRy = Math.min(maxHalfH, orbitRy + miniSize * 0.5 + 34);
    const calcPos = (theta) => ({
      x: clamp(Math.cos(theta) * calloutRx, -maxHalfW, maxHalfW),
      y: clamp(Math.sin(theta) * calloutRy, -maxHalfH, maxHalfH),
    });
    eyePos = calcPos(calloutAngle);
    pupilPos = calcPos(calloutAngle + Math.PI);
  }

  const calloutAlpha = calloutFade * wakeCalloutAlpha;
  $('calloutEye').style.opacity = (calloutAlpha * 0.92).toFixed(2);
  $('calloutPupil').style.opacity = (calloutAlpha * 0.92).toFixed(2);
  $('calloutEye').style.pointerEvents = mapActive ? 'none' : '';
  $('calloutPupil').style.pointerEvents = mapActive ? 'none' : '';
  $('btnConnect').style.opacity = wakeCalloutAlpha.toFixed(2);
  $('calloutEye').style.transform = `translate(-50%, -50%) translate3d(${eyePos.x.toFixed(1)}px, ${eyePos.y.toFixed(1)}px, 0)`;
  $('calloutPupil').style.transform = `translate(-50%, -50%) translate3d(${pupilPos.x.toFixed(1)}px, ${pupilPos.y.toFixed(1)}px, 0)`;

  updateLeaderLines(anchors, mainFloatX, mainFloatY, (mainRotDeg * Math.PI) / 180, eyePos, pupilPos, dt);
  const swapFade = swapAnim ? (1 - Math.sin(swapE * Math.PI) * 0.9) : 1;
  $('leaderSvg').style.opacity = (calloutAlpha * lineSwitchAlpha * swapFade).toFixed(2);

  requestAnimationFrame(tickHero);
}

// ---- Top-Right Connect / Long-Press Rename / 5-Tap Hidden Phone Vinyl Dev Mode ----
let pressTimer = null;
let longPressed = false;
let tapTimes = [];

const btnConnect = $('btnConnect');
btnConnect.addEventListener('pointerdown', () => {
  clearTimeout(pressTimer);
  longPressed = false;
  pressTimer = setTimeout(() => {
    longPressed = true;
    showIntro(true);
  }, 650);
});
btnConnect.addEventListener('pointerup', () => clearTimeout(pressTimer));
btnConnect.addEventListener('pointercancel', () => clearTimeout(pressTimer));

btnConnect.addEventListener('click', async () => {
  if (longPressed) return;
  const now = performance.now();
  tapTimes = tapTimes.filter((t) => now - t < 1600);
  tapTimes.push(now);
  if (tapTimes.length >= 5) {
    tapTimes = [];
    togglePhoneVinyl();
    return;
  }

  if (connecting) return;
  try {
    if (ble.connected) {
      await ble.disconnect();
      return;
    }
    $('connectionStatus').textContent = 'Looking for Charm…';
    connecting = true;
    await ble.connect();
    if (!ble.isNative) await onDeviceReady();
  } catch (err) {
    connectionStatus(err.message);
    if (ble.connected) await ble.disconnect();
  }
});

// ---- Finder and map controls ----
const finder = $('finder');
const beaconCard = $('btnScanCharms').closest('section');
const cloudCard = $('btnSbSync').closest('section');
const originalParent = beaconCard.parentElement;
const nextCard = cloudCard.nextElementSibling;
function openFinder(first) {
  finder.append(first, first === beaconCard ? cloudCard : beaconCard);
  finder.showModal();
  finder.scrollTop = 0;
}
$('btnFind').onclick = () => openFinder(beaconCard);
$('btnAccount').onclick = () => openFinder(cloudCard);
finder.onclose = () => {
  originalParent.insertBefore(beaconCard, nextCard);
  originalParent.insertBefore(cloudCard, nextCard);
};
$('btnCloseFind').onclick = () => finder.close();
$('btnMap').onclick = () => toggleMapMode();
$('btnLocate').onclick = () => {
  finder.close();
  if (!mapActive) toggleMapMode(true, true);
  refreshMapLocationAndRoads();
};
if (ble.isNative) {
  $('btnMusic').classList.remove('hidden');
  $('btnMusic').onclick = () => window.CharmNative.openNotificationAccessSettings();
}

// ---- Hidden Phone Vinyl Preview Overlay ----
let phoneVinylRaf = 0;
let phoneVinylAngle = 0;
let phoneVinylLastT = 0;
let phoneMedia = {
  playing: false,
  title: '',
  artist: '',
  accent: [242, 92, 80],
  text: [48, 16, 18],
  coverCanvas: null,
  ringCanvas: null,
};

async function applyMediaDebugSnapshot(snap) {
  if (!snap) return;
  phoneMedia.playing = Boolean(snap.playing);
  phoneMedia.title = snap.title || '';
  phoneMedia.artist = snap.artist || '';
  if (Array.isArray(snap.accent) && snap.accent.length === 3) phoneMedia.accent = snap.accent;
  if (Array.isArray(snap.text) && snap.text.length === 3) phoneMedia.text = snap.text;

  if (phoneMedia.playing) {
    const label = formatRingLabel(phoneMedia.title, phoneMedia.artist);
    phoneMedia.ringCanvas = renderRingBitmap(label).canvas;
    $('phoneVinylTrack').textContent = `${phoneMedia.title || 'Now Playing'}${phoneMedia.artist ? ' — ' + phoneMedia.artist : ''}`;
    $('phoneVinylSub').textContent = ble.connected ? 'Streaming to Charm over BLE' : 'Intercepted locally (not connected to Charm)';
    if (snap.coverBase64) {
      try {
        const img = await loadImage('data:image/png;base64,' + snap.coverBase64, false);
        const c = document.createElement('canvas');
        c.width = c.height = COVER_SIZE;
        c.getContext('2d').drawImage(img, 0, 0, COVER_SIZE, COVER_SIZE);
        phoneMedia.coverCanvas = c;
      } catch {}
    } else {
      phoneMedia.coverCanvas = null;
    }
  } else {
    phoneMedia.ringCanvas = renderRingBitmap('WAITING FOR SPOTIFY').canvas;
    $('phoneVinylTrack').textContent = 'Waiting for Spotify / music...';
    $('phoneVinylSub').textContent = ble.isNative
      ? (window.CharmNative?.hasNotificationAccess?.() ? 'Play a track to preview vinyl sync' : 'Tap charm name to grant Notification Access')
      : 'Use ?dev=1 on desktop or play music on Android';
  }
}

function tickPhoneVinyl(now) {
  if ($('phoneVinylOverlay').classList.contains('hidden')) { phoneVinylRaf = 0; return; }
  const dt = Math.min(0.1, (now - phoneVinylLastT) / 1000);
  phoneVinylLastT = now;
  const spinDeg = cfg.spin * 2;
  phoneVinylAngle = (phoneVinylAngle + spinDeg * dt * (Math.PI / 180)) % (Math.PI * 2);
  const ctx = $('phoneVinylCanvas').getContext('2d');
  drawVinylPreview(
    ctx,
    phoneMedia.coverCanvas || coverCanvas,
    phoneMedia.ringCanvas || renderRingBitmap(formatRingLabel(phoneMedia.title || 'Water', phoneMedia.artist || 'Tyla')).canvas,
    phoneMedia.accent,
    phoneVinylAngle,
    phoneMedia.text,
  );
  phoneVinylRaf = requestAnimationFrame(tickPhoneVinyl);
}

function togglePhoneVinyl() {
  const ov = $('phoneVinylOverlay');
  if (ov.classList.contains('hidden')) {
    ov.classList.remove('hidden');
    if (ble.isNative) {
      try {
        const raw = window.CharmNative?.getLastMediaDebugJson?.();
        if (raw) applyMediaDebugSnapshot(JSON.parse(raw));
        else applyMediaDebugSnapshot({ playing: false });
      } catch {}
    }
    phoneVinylLastT = performance.now();
    if (!phoneVinylRaf) phoneVinylRaf = requestAnimationFrame(tickPhoneVinyl);
  } else {
    closePhoneVinyl();
  }
}

function closePhoneVinyl() {
  $('phoneVinylOverlay').classList.add('hidden');
  if (phoneVinylRaf) { cancelAnimationFrame(phoneVinylRaf); phoneVinylRaf = 0; }
}

$('btnClosePhoneVinyl').addEventListener('click', closePhoneVinyl);

function getClientToken() {
  const key = 'charm.clientToken.v1';
  try {
    const saved = localStorage.getItem(key);
    if (saved && /^[0-9a-f]{16}$/i.test(saved)) {
      const out = new Uint8Array(8);
      for (let i = 0; i < 8; i++) out[i] = parseInt(saved.slice(i * 2, i * 2 + 2), 16);
      return out;
    }
  } catch {}
  const tok = new Uint8Array(8);
  crypto.getRandomValues(tok);
  try {
    localStorage.setItem(key, Array.from(tok, (b) => b.toString(16).padStart(2, '0')).join(''));
  } catch {}
  return tok;
}

function promptPairCode(token8) {
  return new Promise((resolve) => {
    if (finder.open) finder.close();
    const overlay = $('pairOverlay');
    const form = $('pairForm');
    const input = $('pairCodeInput');
    const errEl = $('pairError');
    const submitBtn = $('pairSubmitBtn');
    const cancelBtn = $('pairCancelBtn');

    if (!overlay || !form || !input) {
      resolve({ ok: false, setupDone: true });
      return;
    }

    input.value = '';
    errEl.textContent = '';
    errEl.classList.add('hidden');
    submitBtn.disabled = false;
    overlay.classList.remove('hidden');
    setTimeout(() => input.focus(), 40);

    const cleanup = () => {
      overlay.classList.add('hidden');
      form.removeEventListener('submit', onSubmit);
      cancelBtn.removeEventListener('click', onCancel);
    };

    const onCancel = () => {
      cleanup();
      resolve({ ok: false, setupDone: true });
    };

    const onSubmit = async (e) => {
      e.preventDefault();
      const digits = input.value.replace(/\D/g, '');
      if (digits.length !== 6) {
        errEl.textContent = 'Enter the 6-digit code shown on your charm.';
        errEl.classList.remove('hidden');
        return;
      }
      submitBtn.disabled = true;
      errEl.classList.add('hidden');
      try {
        const res = await ble.submitPairCode(digits, token8);
        if (res.ok) {
          cleanup();
          resolve(res);
          return;
        }
        errEl.textContent = res.attemptsLeft > 0
          ? `Incorrect code (${res.attemptsLeft} tries left)`
          : 'Incorrect code — check the new code on screen';
        errEl.classList.remove('hidden');
        input.value = '';
        input.focus();
      } catch (err) {
        errEl.textContent = err.message || 'Pairing failed';
        errEl.classList.remove('hidden');
      } finally {
        submitBtn.disabled = false;
      }
    };

    form.addEventListener('submit', onSubmit);
    cancelBtn.addEventListener('click', onCancel);
  });
}

async function onDeviceReady() {
  connecting = true;
  $('connectionStatus').textContent = 'Checking pairing…';
  try {
    const info = await ble.readInfo();
    if ($('fwInfo')) $('fwInfo').textContent = `FW v${info.fw} · ${info.coverSize}px · ?dev=1`;

    let firstSetup = false;
    if (info.pairingEnabled) {
      const token = getClientToken();
      let auth = await ble.authenticate(token);
      if (!auth.ok && auth.needCode) {
        log('Pairing code shown on Charm screen');
        auth = await promptPairCode(token);
        if (!auth.ok) {
          await ble.disconnect();
          updateConnUi();
          return;
        }
      }
      firstSetup = !auth.setupDone;
    }

    if (firstSetup) {
      // First-time setup: connected app defines the charm's initial face & plays intro wakeup
      await ble.writeConfig(cfg);
      await ble.completeFirstSetup();
      log('First setup complete: pushed face config & started intro wakeup');
    } else {
      const devCfg = await ble.readConfig();
      if (!devCfg) throw new Error('Could not read settings. Tap the name to reconnect.');
      cfg = devCfg;
      saveLocalCfg();
      syncUi();
    }
    paired = true;
    connectedId = info.charmIdHex;
    mapCapable = info.mapEnabled;
    cloud.charmRow = null;
    cloudTraits = null;
    const field = $('txtTrackCharmId');
    field.value = info.charmIdHex || '';
    if (lastKnown && lastKnown.id !== info.charmIdHex) {
      lastKnown = null;
      try { localStorage.removeItem('charm.lastKnown'); } catch {}
    }
    connectionStatus('Connected · ' + (info.charmIdHex || ble.deviceName));
    updateConnUi();
    refreshMapLocationAndRoads();
    renderCloudPanel();
    if (ownsConnected()) {
      $('ownedCharms').value = connectedId;
      syncCloudProfile(true);
    }
    if (playing && !ble.isNative) syncMediaToDevice().catch(e => log(e.message));
  } catch (err) {
    connectionStatus(err.message);
    if (ble.connected) await ble.disconnect();
  }
}

ble.onConnectionError = connectionStatus;
ble.onConnected = () => onDeviceReady();
ble.onDisconnect = () => {
  if (!$('pairOverlay').classList.contains('hidden')) $('pairCancelBtn').click();
  if (paired || connecting) connectionStatus('Disconnected · tap name to connect');
  paired = false;
  mapCapable = false;
  connectedId = null;
  cloud.charmRow = null;
  clearTimeout(cloudTimer);
  renderCloudPanel();
  deviceMode = 0;
  mapRequest++;
  if (mapActive && ownedIds.length) locateOwned();
  else if (mapActive && !showLastKnown()) {
    mapLat = mapLon = null;
    $('mapAreaLabel').textContent = 'No Charm location yet · use Find';
  }
  updateConnUi();
  recordBehavior('ble_disconnect');
};
ble.onMode = (m) => { deviceMode = m; updateConnUi(); };
ble.onMusicSync = () => updateConnUi();
ble.onTogglePhoneDev = () => togglePhoneVinyl();
ble.onMediaDebug = (snap) => applyMediaDebugSnapshot(snap);
ble.onLog = log;

// ---- Vinyl Imaging Helpers ----
function buildSampleCover(seedText = 'WATER') {
  const c = document.createElement('canvas');
  c.width = c.height = COVER_SIZE;
  const ctx = c.getContext('2d');
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) h = Math.imul(h ^ seedText.charCodeAt(i), 16777619);
  const hue = Math.abs(h) % 360;
  const g = ctx.createLinearGradient(0, 0, COVER_SIZE, COVER_SIZE);
  g.addColorStop(0, `hsl(${hue}, 82%, 52%)`);
  g.addColorStop(0.55, `hsl(${(hue + 48) % 360}, 76%, 38%)`);
  g.addColorStop(1, '#121520');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, COVER_SIZE, COVER_SIZE);

  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath(); ctx.arc(60, 56, 38, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = `hsl(${(hue + 140) % 360}, 92%, 66%)`;
  ctx.beginPath(); ctx.arc(60, 62, 18, 0, Math.PI * 2); ctx.fill();
  return c;
}

function setCoverSource(source, autoAccent = true) {
  const imgData = coverImageData(source);
  if (!coverCanvas) {
    coverCanvas = document.createElement('canvas');
    coverCanvas.width = coverCanvas.height = COVER_SIZE;
  }
  coverCanvas.getContext('2d').putImageData(imgData, 0, 0);
  if ($('coverThumb')) $('coverThumb').getContext('2d').putImageData(imgData, 0, 0);
  coverRgb565 = rgbaToRgb565BE(imgData.data);

  if (autoAccent) {
    const pal = vinylPalette(imgData.data);
    accentRgb = pal.accent;
    textInkRgb = pal.text;
    if ($('colAccent')) $('colAccent').value = hexOf(accentRgb);
    if ($('colTextInk')) $('colTextInk').value = hexOf(textInkRgb);
  }
}

function updateRingFromInputs(title, artist) {
  const label = formatRingLabel(title, artist);
  const { bytes, canvas } = renderRingBitmap(label);
  ringBytes = bytes;
  ringCanvas = canvas;
  const thumb = $('ringThumb');
  if (thumb) {
    const tCtx = thumb.getContext('2d');
    tCtx.clearRect(0, 0, 512, 24);
    tCtx.drawImage(canvas, 0, 0, 512, 24);
  }
}

async function syncMediaToDevice({ uploadCover = true, uploadRing = true } = {}) {
  if (!ble.connected || syncBusy) return;
  syncBusy = true;
  try {
    if (uploadCover) {
      if (coverRgb565) {
        await ble.transferCover(coverRgb565, (p) => setProgress(p, `Uploading cover ${Math.round(p * 100)}%`));
      } else {
        await ble.clearCover();
      }
    }
    if (uploadRing && ringBytes) {
      await ble.transferRing(ringBytes, (p) => setProgress(p, `Uploading text ring ${Math.round(p * 100)}%`));
    }
    await ble.sendPlayback(playing, accentRgb, textInkRgb);
    log('Synced track & artwork to Charm');
  } catch (err) {
    log(`Sync error: ${err.message}`);
  } finally {
    setProgress(null, '');
    syncBusy = false;
    updateConnUi();
  }
}

// ---- Dev Mode Setup (?dev=1 / #dev) ----
function syncDevUi() {
  $('rngSpin').value = cfg.spin * 2;
  $('spinVal').textContent = `${cfg.spin * 2}°/s`;
  $('chkLockExpr').checked = cfg.expr !== EXPR_AUTO;
  for (const b of $('energySeg').children) b.classList.toggle('active', Number(b.dataset.idx) === cfg.energy);
  if ($('rotSeg')) {
    for (const b of $('rotSeg').children) b.classList.toggle('active', Number(b.dataset.deg) === displayAngle);
  }
  if ($('numRotDeg')) $('numRotDeg').value = String(displayAngle);
  const selId = cfg.expr !== EXPR_AUTO ? cfg.expr : activeExpr;
  for (const b of $('exprGrid').children) b.classList.toggle('active', Number(b.dataset.id) === selId);
}

let simStarted = false;
function initDevStudio() {
  $('btnDevToggle').classList.remove('hidden');
  $('devDrawer').classList.remove('hidden');

  $('btnDevToggle').onclick = () => {
    const d = $('devDrawer');
    d.classList.toggle('hidden');
    if (!d.classList.contains('hidden')) d.scrollIntoView({ behavior: 'smooth' });
  };
  $('btnCloseDev').onclick = () => $('devDrawer').classList.add('hidden');

  const energySeg = $('energySeg');
  energySeg.innerHTML = '';
  ['calm', 'normal', 'lively'].forEach((name, idx) => {
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = name;
    b.dataset.idx = idx;
    b.onclick = () => { cfg.energy = idx; syncUi(); pushConfig(); };
    energySeg.appendChild(b);
  });

  const setCustomAngle = (deg) => {
    const d = ((Math.round(Number(deg) || 0) % 360) + 360) % 360;
    displayAngle = d;
    try { localStorage.setItem('charm.displayAngle.v1', String(d)); } catch {}
    syncUi();
    if (ble.connected) ble.setRotation(d).catch((e) => log(e.message));
  };

  const rotSeg = $('rotSeg');
  if (rotSeg) {
    rotSeg.innerHTML = '';
    [0, 90, 180, 270].forEach((deg) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.textContent = `${deg}°`;
      b.dataset.deg = deg;
      b.onclick = () => setCustomAngle(deg);
      rotSeg.appendChild(b);
    });
  }
  $('btnRotSet')?.addEventListener('click', () => setCustomAngle($('numRotDeg')?.value));
  $('numRotDeg')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); setCustomAngle($('numRotDeg').value); }
  });

  // IMU / Gyro axis & angle calibration (mounted: X=Left-15deg, Y=Down-15deg, Z=Out)
  const loadImuCfg = () => {
    try {
      const saved = JSON.parse(localStorage.getItem('charm.imuCfg.v1') || 'null');
      if (saved && typeof saved === 'object') return saved;
    } catch {}
    return { swapXY: false, invX: false, invY: false, invZ: false, angle: 0 };
  };
  let imuCfg = loadImuCfg();
  const applyImuUi = () => {
    if ($('chkImuSwap')) $('chkImuSwap').checked = Boolean(imuCfg.swapXY);
    if ($('chkImuInvX')) $('chkImuInvX').checked = Boolean(imuCfg.invX);
    if ($('chkImuInvY')) $('chkImuInvY').checked = Boolean(imuCfg.invY);
    if ($('chkImuInvZ')) $('chkImuInvZ').checked = Boolean(imuCfg.invZ);
    if ($('numImuAngle')) $('numImuAngle').value = String(imuCfg.angle || 0);
  };
  const pushImuCfg = () => {
    imuCfg = {
      swapXY: Boolean($('chkImuSwap')?.checked),
      invX: Boolean($('chkImuInvX')?.checked),
      invY: Boolean($('chkImuInvY')?.checked),
      invZ: Boolean($('chkImuInvZ')?.checked),
      angle: ((Math.round(Number($('numImuAngle')?.value) || 0) % 360) + 360) % 360,
    };
    try { localStorage.setItem('charm.imuCfg.v1', JSON.stringify(imuCfg)); } catch {}
    const flags = (imuCfg.swapXY ? 1 : 0) | (imuCfg.invX ? 2 : 0) | (imuCfg.invY ? 4 : 0) | (imuCfg.invZ ? 8 : 0);
    if ($('imuCfgStatus')) {
      $('imuCfgStatus').textContent = `swapXY=${imuCfg.swapXY ? 1 : 0} inv=${imuCfg.invX ? 'X' : ''}${imuCfg.invY ? 'Y' : ''}${imuCfg.invZ ? 'Z' : '-'} · ${imuCfg.angle}°`;
    }
    if (ble.connected) {
      ble.setImuConfig(flags, imuCfg.angle).catch((e) => log(e.message));
    }
  };
  applyImuUi();
  for (const id of ['chkImuSwap', 'chkImuInvX', 'chkImuInvY', 'chkImuInvZ']) {
    $(id)?.addEventListener('change', pushImuCfg);
  }
  $('btnImuSync')?.addEventListener('click', pushImuCfg);
  $('btnImuAngleSet')?.addEventListener('click', pushImuCfg);
  $('numImuAngle')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); pushImuCfg(); }
  });

  // Starboy 5-region tap button layout
  const TAP_ACTIONS = [
    ['none', 'None'],
    ['next', 'Next Track'],
    ['prev', 'Prev Track'],
    ['playpause', 'Play / Pause'],
    ['map', 'Toggle Map'],
    ['fx', 'Random Rare FX'],
    ['wake', 'Wake / Poke'],
  ];
  const TAP_REGION_NAMES = ['Top Point', 'Right Arm', 'Bottom Legs', 'Left Arm', 'Front Center'];
  const loadTapLayout = () => {
    try {
      const saved = JSON.parse(localStorage.getItem('charm.tapLayout.v1') || 'null');
      if (Array.isArray(saved) && saved.length === 5) return saved;
    } catch {}
    return ['playpause', 'next', 'map', 'prev', 'fx'];
  };
  let tapLayout = loadTapLayout();
  for (let i = 0; i < 5; i++) {
    const sel = $('tapMap' + i);
    if (!sel) continue;
    sel.innerHTML = TAP_ACTIONS.map(([v, lbl]) => `<option value="${v}">${lbl}</option>`).join('');
    sel.value = tapLayout[i] || 'none';
    sel.addEventListener('change', () => {
      tapLayout[i] = sel.value;
      try { localStorage.setItem('charm.tapLayout.v1', JSON.stringify(tapLayout)); } catch {}
    });
  }
  let tapClearTimer = null;
  ble.onTapRegion = (region, isDouble, strength = 0) => {
    const r = region >= 0 && region < 5 ? region : 4;
    const act = tapLayout[r] || 'none';
    const gForce = (strength / 60).toFixed(2);
    const label = `${TAP_REGION_NAMES[r]} (${isDouble ? 'double' : 'single'}) · ${gForce}g → ${act}`;
    if ($('tapRegionStatus')) $('tapRegionStatus').textContent = label;
    if ($('tapStrengthFill')) {
      $('tapStrengthFill').style.width = `${Math.min(100, Math.round((strength / 255) * 100))}%`;
    }
    for (let i = 0; i < 5; i++) $('tapZone' + i)?.classList.toggle('active', i === r);
    clearTimeout(tapClearTimer);
    tapClearTimer = setTimeout(() => {
      for (let i = 0; i < 5; i++) $('tapZone' + i)?.classList.remove('active');
    }, 900);
    log('tap: ' + label);
    if (act === 'next') spotify.control('next').catch((e) => log(e.message));
    else if (act === 'prev') spotify.control('prev').catch((e) => log(e.message));
    else if (act === 'playpause') {
      const playing = Boolean(ble.lastPlayback?.playing);
      spotify.control(playing ? 'pause' : 'play').catch((e) => log(e.message));
    } else if (act === 'map') toggleMapMode();
    else if (act === 'fx') {
      const idx = Math.floor(Math.random() * 20);
      if (ble.connected) ble.sendFx(idx).catch((e) => log(e.message));
    } else if (act === 'wake') {
      if (ble.connected) ble.wake().catch((e) => log(e.message));
    }
  };
  document.querySelectorAll('#starboyTapSvg .tap-zone').forEach((el) => {
    el.addEventListener('click', () => {
      const region = Number(el.dataset.region);
      ble.onTapRegion(region, 0, 90);
    });
  });

  const exprGrid = $('exprGrid');
  exprGrid.innerHTML = '';
  const mkExprBtn = (label, id) => {
    const b = document.createElement('button');
    b.className = 'expr-btn';
    b.textContent = label;
    b.dataset.id = id;
    b.onclick = () => {
      activeRare = -1;
      if (id === EXPR_AUTO) {
        cfg.expr = EXPR_AUTO;
        $('chkLockExpr').checked = false;
        activeExpr = EXPR_AUTO;
        syncUi();
        pushConfig();
        return;
      }
      activeExpr = id;
      poseUntil = performance.now() + 3000;
      if ($('chkLockExpr').checked) { cfg.expr = id; pushConfig(); }
      else if (ble.connected) ble.sendPose(id, 3).catch((e) => log(e.message));
      recordBehavior('pose', { expr: id });
      syncUi();
    };
    exprGrid.appendChild(b);
  };
  mkExprBtn('auto', EXPR_AUTO);
  EXPRS.forEach((e, idx) => mkExprBtn(e.name, idx));

  const fxGrid = $('fxGrid');
  fxGrid.innerHTML = '';
  RARE_FX.forEach((item, idx) => {
    const b = document.createElement('button');
    b.className = 'fx-btn';
    b.textContent = item.name;
    b.dataset.idx = idx;
    b.onclick = () => {
      activeRare = idx;
      rareUntil = performance.now() + 5500;
      for (const el of fxGrid.children) el.classList.toggle('active', Number(el.dataset.idx) === idx);
      if (ble.connected) ble.sendFx(idx).catch((e) => log(e.message));
      recordBehavior('fx', { fx: idx });
    };
    fxGrid.appendChild(b);
  });

  $('chkLockExpr').onchange = (e) => {
    cfg.expr = e.target.checked ? (activeExpr === EXPR_AUTO ? 0 : activeExpr) : EXPR_AUTO;
    syncUi();
    pushConfig();
  };

  $('rngSpin').oninput = (e) => {
    const deg = Number(e.target.value);
    cfg.spin = Math.round(deg / 2);
    $('spinVal').textContent = `${deg}°/s`;
    pushConfig();
  };

  $('btnWake').onclick = () => {
    activeRare = -1;
    activeExpr = 45;
    poseUntil = performance.now() + 1200;
    if (ble.connected) ble.wake().catch((e) => log(e.message));
    recordBehavior('poke');
  };

  $('btnReroll').onclick = async () => {
    if (ble.connected) {
      await ble.reroll().catch((e) => log(e.message));
      await new Promise((r) => setTimeout(r, 80));
      const devCfg = await ble.readConfig();
      if (devCfg) { cfg = devCfg; syncUi(); }
      return;
    }
    const pair = randomHarmoniousPair();
    cfg.body = pair.body; cfg.pupL = [...pair.pupil]; cfg.pupR = [...pair.pupil];
    cfg.shape = Math.floor(Math.random() * 4);
    syncUi();
  };

  $('btnReset').onclick = async () => {
    cfg = defaultConfig();
    activeRare = -1;
    syncUi();
    if (ble.connected) await ble.resetConfig().catch((e) => log(e.message));
  };

  $('btnPairReset')?.addEventListener('click', async () => {
    if (!ble.connected) { log('Connect Charm first to reset pairing'); return; }
    try {
      await ble.resetPairing();
      log('Pairing reset requested. Reconnect to pair again.');
      if (!ble.isNative) await ble.disconnect();
    } catch (err) { log(err.message); }
  });

  initSerialMonitor();
  initBeaconBench();
  renderCloudPanel();

  for (const b of document.querySelectorAll('#pvAuto, #pvIdle, #pvVinyl, #pvMap')) {
    b.onclick = () => {
      previewMode = b.dataset.preview;
      for (const x of document.querySelectorAll('#pvAuto, #pvIdle, #pvVinyl, #pvMap')) x.classList.toggle('active', x === b);
    };
  }

  $('btnMapGeo').onclick = () => {
    mapLat = null;
    mapLon = null;
    refreshMapLocationAndRoads();
  };

  $('btnMapFetch').onclick = () => {
    const la = parseFloat($('txtMapLat').value);
    const lo = parseFloat($('txtMapLon').value);
    if (Number.isFinite(la) && Number.isFinite(lo)) {
      mapLat = la;
      mapLon = lo;
    }
    refreshMapLocationAndRoads({ requestGeo: false });
  };

  $('btnMapFlip').onclick = () => toggleMapMode();
  rebuildMapPacket();

  for (const b of document.querySelectorAll('#sourceTabs .chip')) {
    b.onclick = () => {
      const src = b.dataset.src;
      for (const x of document.querySelectorAll('#sourceTabs .chip')) x.classList.toggle('active', x === b);
      $('paneManual').classList.toggle('hidden', src !== 'manual');
      $('paneSpotify').classList.toggle('hidden', src !== 'spotify');
    };
  }

  $('txtTitle').oninput = () => updateRingFromInputs($('txtTitle').value, $('txtArtist').value);
  $('txtArtist').oninput = () => updateRingFromInputs($('txtTitle').value, $('txtArtist').value);

  $('fileCover').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url, false);
      setCoverSource(img, true);
      if (ble.connected && playing) await syncMediaToDevice({ uploadCover: true, uploadRing: false });
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  $('btnGenCover').onclick = () => {
    setCoverSource(buildSampleCover($('txtTitle').value + $('txtArtist').value), true);
    if (ble.connected && playing) syncMediaToDevice({ uploadCover: true, uploadRing: false });
  };

  $('btnClearCover').onclick = () => {
    coverCanvas = null; coverRgb565 = null;
    const t = $('coverThumb').getContext('2d');
    t.fillStyle = '#000'; t.fillRect(0, 0, 120, 120);
    if (ble.connected) ble.clearCover().catch((e) => log(e.message));
  };

  $('colAccent').oninput = (e) => {
    const c = rgbOf(e.target.value);
    if (!c) return;
    accentRgb = c;
    if (ble.connected && playing) ble.sendPlayback(true, accentRgb, textInkRgb).catch((err) => log(err.message));
  };

  $('colTextInk').oninput = (e) => {
    const c = rgbOf(e.target.value);
    if (!c) return;
    textInkRgb = c;
    if (ble.connected && playing) ble.sendPlayback(true, accentRgb, textInkRgb).catch((err) => log(err.message));
  };

  $('btnAutoAccent').onclick = () => {
    if (!coverCanvas) return;
    const data = coverCanvas.getContext('2d').getImageData(0, 0, COVER_SIZE, COVER_SIZE).data;
    const pal = vinylPalette(data);
    accentRgb = pal.accent;
    textInkRgb = pal.text;
    $('colAccent').value = hexOf(accentRgb);
    $('colTextInk').value = hexOf(textInkRgb);
    if (ble.connected && playing) ble.sendPlayback(true, accentRgb, textInkRgb).catch((err) => log(err.message));
  };

  $('btnPlayToggle').onclick = async () => {
    playing = !playing;
    $('btnPlayToggle').textContent = playing ? 'Pause (Return to Eyes)' : 'Play on Charm';
    updateConnUi();
    if (ble.connected) {
      if (playing) await syncMediaToDevice();
      else await ble.sendPlayback(false, accentRgb, textInkRgb).catch((e) => log(e.message));
    }
  };

  $('btnSyncTrack').onclick = () => syncMediaToDevice();

  if (!coverRgb565) setCoverSource(buildSampleCover('Water Tyla'), true);
  if (!ringBytes) updateRingFromInputs($('txtTitle').value, $('txtArtist').value);

  if (!simStarted) {
    simStarted = true;
    startDevSimulator();
  }
}

function openSpotifyDevPane() {
  homeActive = false;
  document.body.classList.remove('home-mode');
  $('homePage')?.classList.add('hidden');
  $('introOverlay')?.classList.add('hidden');
  if (homeBlobRaf) { cancelAnimationFrame(homeBlobRaf); homeBlobRaf = 0; }
  document.body.classList.add('dev-mode');
  initDevStudio();
  for (const x of document.querySelectorAll('#sourceTabs .chip')) {
    x.classList.toggle('active', x.dataset.src === 'spotify');
  }
  $('paneManual')?.classList.add('hidden');
  $('paneSpotify')?.classList.remove('hidden');
  $('devDrawer')?.scrollIntoView({ behavior: 'smooth' });
}

let spotifyReady = false;
function initSpotify() {
  if (spotifyReady) return;
  spotifyReady = true;

  if (!coverRgb565) setCoverSource(buildSampleCover('Water Tyla'), true);
  if (!ringBytes) updateRingFromInputs('Water', 'Tyla');

  const redirectUri = window.location.origin + window.location.pathname;
  if ($('txtRedirect')) $('txtRedirect').value = redirectUri;
  if ($('txtClientId')) $('txtClientId').value = spotify.clientId;
  if ($('spotifyHint') && window.location.hostname === 'localhost') {
    $('spotifyHint').textContent = `Tip: Spotify rejects "localhost" in new apps — open http://127.0.0.1:${window.location.port || '8080'}/?dev=1 instead.`;
    $('spotifyHint').classList.remove('hidden');
  }

  $('btnCopyRedirect')?.addEventListener('click', () => navigator.clipboard?.writeText(redirectUri).catch(() => {}));
  $('btnSpotifyAuth')?.addEventListener('click', () => {
    try { localStorage.setItem('charm.spotify.returnDev', isDevMode ? '1' : '0'); } catch {}
    spotify.authorize($('txtClientId')?.value || spotify.clientId, redirectUri).catch((e) => {
      if ($('spotifyStatus')) $('spotifyStatus').textContent = e.message;
      log(e.message);
    });
  });
  $('btnSpotifyLogout')?.addEventListener('click', () => {
    spotify.logout();
    $('btnSpotifyAuth')?.classList.remove('hidden');
    $('btnSpotifyLogout')?.classList.add('hidden');
    if (playing) {
      playing = false;
      ble.sendPlayback(false, accentRgb, textInkRgb).catch(() => {});
      updateConnUi();
    }
  });

  spotify.onStatus = (msg) => {
    if ($('spotifyStatus')) $('spotifyStatus').textContent = msg;
  };
  spotify.onTrack = async (track) => {
    playing = track.playing;
    updateConnUi();
    recordBehavior(track.playing ? 'music_start' : 'music_stop', { title: track.title || '' });
    if (!track.playing) {
      if (ble.connected) await ble.sendPlayback(false, accentRgb, textInkRgb).catch((e) => log(e.message));
      return;
    }
    if ($('txtTitle')) $('txtTitle').value = track.title;
    if ($('txtArtist')) $('txtArtist').value = track.artist;
    updateRingFromInputs(track.title, track.artist);
    if (track.albumArtUrl) {
      try { setCoverSource(await loadImage(track.albumArtUrl, true), true); }
      catch { setCoverSource(buildSampleCover(track.title), true); }
    }
    if (ble.connected) await syncMediaToDevice();
  };

  if (isSpotifyCallback) {
    openSpotifyDevPane();
    if ($('spotifyStatus')) $('spotifyStatus').textContent = 'Completing Spotify login...';
  }

  spotify.handleCallback()
    .then((ok) => {
      let returnDev = false;
      if (ok) {
        try {
          returnDev = localStorage.getItem('charm.spotify.returnDev') === '1';
          localStorage.removeItem('charm.spotify.returnDev');
        } catch {}
        if (returnDev) {
          history.replaceState({}, '', window.location.pathname + '?dev=1');
        }
        openSpotifyDevPane();
      }
      if (ok || spotify.authenticated) {
        $('btnSpotifyAuth')?.classList.add('hidden');
        $('btnSpotifyLogout')?.classList.remove('hidden');
        if (ok && $('spotifyStatus')) $('spotifyStatus').textContent = 'Connected to Spotify — checking playback...';
        spotify.startPolling(4000);
      }
    })
    .catch((e) => {
      openSpotifyDevPane();
      if ($('spotifyStatus')) $('spotifyStatus').textContent = e.message;
      log(e.message);
    });
}

let serialMonitorReady = false;
function initSerialMonitor() {
  if (serialMonitorReady) return;
  serialMonitorReady = true;

  const box = $('serialBox');
  const btnConn = $('btnSerialConnect');
  const btnDisc = $('btnSerialDisconnect');
  const btnClear = $('btnSerialClear');
  const cmdInput = $('serialCmdInput');
  const sendForm = $('serialSendForm');
  if (!box || !btnConn) return;

  let port = null;
  let reader = null;
  let writer = null;
  let reading = false;
  const lines = [];

  const appendLine = (text) => {
    const t = new Date().toTimeString().slice(0, 8);
    lines.push(`[${t}] ${text}`);
    if (lines.length > 400) lines.splice(0, lines.length - 400);
    box.textContent = lines.join('\n');
    box.scrollTop = box.scrollHeight;
  };

  const setConnectedUi = (on) => {
    btnConn.classList.toggle('hidden', on);
    btnDisc.classList.toggle('hidden', !on);
  };

  const closeSerial = async () => {
    reading = false;
    try { await reader?.cancel(); } catch {}
    try { reader?.releaseLock(); } catch {}
    try { writer?.releaseLock(); } catch {}
    try { await port?.close(); } catch {}
    port = null;
    reader = null;
    writer = null;
    setConnectedUi(false);
    appendLine('--- Serial disconnected ---');
  };

  const sendSerial = async (cmd) => {
    if (!writer) { appendLine('! Connect serial port first'); return; }
    const data = new TextEncoder().encode(cmd.endsWith('\n') ? cmd : `${cmd}\n`);
    await writer.write(data);
  };

  if (!('serial' in navigator)) {
    box.textContent = 'Web Serial is not supported in this browser (use Chrome or Edge on desktop).';
    btnConn.disabled = true;
    return;
  }

  btnConn.onclick = async () => {
    try {
      port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200 });
      setConnectedUi(true);
      lines.length = 0;
      appendLine('--- Connected at 115200 baud ---');
      writer = port.writable.getWriter();

      const decoder = new TextDecoderStream();
      port.readable.pipeTo(decoder.writable).catch(() => {});
      reader = decoder.readable.getReader();
      reading = true;

      let buf = '';
      while (reading) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        buf += value;
        const parts = buf.split(/\r?\n/);
        buf = parts.pop() || '';
        for (const line of parts) {
          if (line.length) appendLine(line);
        }
      }
    } catch (err) {
      appendLine(`! ${err.message}`);
      await closeSerial();
    }
  };

  btnDisc.onclick = () => closeSerial();
  btnClear.onclick = () => { lines.length = 0; box.textContent = ''; };
  for (const b of document.querySelectorAll('[data-serial-cmd]')) {
    b.onclick = () => sendSerial(b.dataset.serialCmd).catch((e) => appendLine(`! ${e.message}`));
  }
  sendForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = cmdInput.value.trim();
    if (!v) return;
    cmdInput.value = '';
    sendSerial(v).catch((err) => appendLine(`! ${err.message}`));
  });
}

let beaconReady = false;
function initBeaconBench() {
  if (beaconReady) return;
  beaconReady = true;

  const chkLost = $('chkBeaconLost');
  const chkSos = $('chkBeaconSos');
  const btnScan = $('btnScanCharms');
  const statusEl = $('beaconStatus');
  const logEl = $('beaconLog');
  if (!btnScan || !logEl) return;

  const pushBeaconFlags = () => {
    const flags = (chkLost?.checked ? BEACON_FLAG.LOST : 0) | (chkSos?.checked ? BEACON_FLAG.SOS : 0);
    if (ble.connected) {
      ble.setBeaconFlags(flags).catch((e) => log(e.message));
      statusEl.textContent = `Updated beacon flags (0x${flags.toString(16).padStart(2, '0')})`;
    } else {
      statusEl.textContent = 'Connect Charm to update its beacon flags';
    }
  };
  chkLost?.addEventListener('change', pushBeaconFlags);
  chkSos?.addEventListener('change', pushBeaconFlags);

  let activeScan = null;
  const sightings = new Map();
  const lastCloudPushAt = new Map();

  const focusMapOnSighting = (s) => {
    if (!s || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) return;
    finder.close();
    followMap = false;
    if (mapCapable) ble.sendMapMode(false).catch(e => log(e.message));
    centerMap(s, s.charmIdHex + ' · ' + s.source + ' · ' + s.seenAt);
    if (!mapActive) toggleMapMode(true, true);
  };

  const renderSightings = () => {
    logEl.innerHTML = '';
    for (const s of sightings.values()) {
      const p = document.createElement('button');
      p.type = 'button';
      p.className = 'sighting';
      p.onclick = () => {
        $('txtTrackCharmId').value = s.charmIdHex;
        focusMapOnSighting(s);
      };
      const tags = [s.lost ? 'LOST' : null, s.sos ? 'SOS' : null, s.setupDone ? 'PAIRED' : 'NEW'].filter(Boolean).join(' · ');
      const loc = Number.isFinite(s.lat) ? ` @ ${s.lat.toFixed(4)},${s.lon.toFixed(4)}` : '';
      p.textContent = `${s.charmIdHex} · ${tags} · ${s.rssi ?? '?'} dBm${loc} · ${s.seenAt}`;
      logEl.appendChild(p);
    }
  };

  let pendingFix;
  const receive = async (raw, rssi) => {
    if (!activeScan || !raw) return;
    const parsed = decodeBeacon(raw);
    if (!parsed || parsed.version !== 1) return;
    const session = activeScan;
    const id = parsed.charmIdHex;
    const now = Date.now();
    if (now - (sightings.get(id)?.timestamp || 0) < 5000) return;
    const entry = { ...parsed, rssi, source: 'Nearby scan', timestamp: now, seenAt: new Date(now).toLocaleString() };
    sightings.set(id, entry);
    renderSightings();
    statusEl.textContent = 'Spotted ' + id + ' · locating phone…';
    try {
      pendingFix ??= phoneLocation().finally(() => { pendingFix = null; });
      const point = await pendingFix;
      if (session !== activeScan || sightings.get(id) !== entry) return;
      entry.accuracy = point.accuracy;
      entry.lat = point.lat;
      entry.lon = point.lon;
      renderSightings();
      const field = $('txtTrackCharmId');
      if (!field.value) field.value = id;
      statusEl.textContent = 'Spotted ' + id + ' · ±' + point.accuracy + ' m';
      if (!$('shareSightings').checked) return;
      if (point.accuracy > 1000) {
        statusEl.textContent += " ? Fix too coarse to share";
        return;
      }
      if (!cloud.signedIn) {
        statusEl.textContent += ' · Sign in to share';
        return;
      }
      if (now - (lastCloudPushAt.get(id) || 0) < 30000) return;
      lastCloudPushAt.set(id, now);
      await cloud.reportSighting(entry);
      if (session !== activeScan) return;
      statusEl.textContent = 'Sent sighting of ' + id;
    } catch (err) {
      if (activeScan === session) statusEl.textContent = 'Spotted ' + id + ' · ' + err.message;
    }
  };
  ble.onBeacon = receive;
  navigator.bluetooth?.addEventListener('advertisementreceived', ev =>
    receive(ev.manufacturerData?.get(BEACON_COMPANY_ID), ev.rssi));

  $('btnShowSightingMap')?.addEventListener('click', () => {
    const lastSpotted = sightings.get($('txtTrackCharmId').value.trim().toLowerCase());
    if (!Number.isFinite(lastSpotted?.lat)) {
      statusEl.textContent = 'No fix for this ID yet. Scan nearby or use Cloud lookup.';
      return;
    }
    focusMapOnSighting(lastSpotted);
  });

  $('btnTrackCharm')?.addEventListener('click', async () => {
    const id = ($('txtTrackCharmId')?.value || '').trim().toLowerCase();
    if (!ownedIds.includes(id)) {
      statusEl.textContent = 'Sign in with the account linked to this Charm.';
      return;
    }
    try {
      const rows = await cloud.fetchSightings(id, 5);
      if (!ownedIds.includes(id)) return;
      if (!rows.length) { statusEl.textContent = `No cloud sightings yet for ${id}`; return; }
      const top = rows[0];
      const entry = {
        charmIdHex: top.charm_id_hex,
        lat: top.lat,
        lon: top.lon,
        rssi: top.rssi,
        lost: Boolean(top.flags & BEACON_FLAG.LOST),
        sos: Boolean(top.flags & BEACON_FLAG.SOS),
        setupDone: Boolean(top.flags & BEACON_FLAG.SETUP),
        source: 'Cloud report',
        seenAt: new Date(top.seen_at).toLocaleString(),
      };
      sightings.set(entry.charmIdHex, entry);
      renderSightings();
      focusMapOnSighting(entry);
      statusEl.textContent = `Showing latest cloud sighting for ${entry.charmIdHex}`;
    } catch (e) {
      statusEl.textContent = e.message;
    }
  });

  function stopScan(message) {
    try { activeScan?.stop(); } catch {}
    activeScan = null;
    $('shareSightings').checked = false;
    $('btnFind').textContent = 'find';
    btnScan.textContent = 'Scan Nearby Charms';
    statusEl.textContent = message;
  }
  resetScan = () => {
    stopScan('Scan stopped');
    sightings.clear();
    lastCloudPushAt.clear();
    renderSightings();
  };
  ble.onScanError = stopScan;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && activeScan) stopScan('Scan stopped while app hidden');
  });
  btnScan.onclick = async () => {
    if (activeScan) return stopScan('Stopped · ' + sightings.size + ' seen');
    try {
      if (ble.isNative && window.CharmNative.startBeaconScan) {
        activeScan = { stop: () => window.CharmNative.stopBeaconScan() };
        window.CharmNative.startBeaconScan();
      } else if (navigator.bluetooth?.requestLEScan) {
        activeScan = await navigator.bluetooth.requestLEScan({
          filters: [{ manufacturerData: [{ companyIdentifier: BEACON_COMPANY_ID, dataPrefix: new Uint8Array([67, 72, 1]) }] }],
          keepRepeatedDevices: true,
        });
      } else {
        statusEl.textContent = 'Nearby scans unavailable here. Use the Android app or connect by tapping the name.';
        return;
      }
      $('btnFind').textContent = 'scanning';
      btnScan.textContent = 'Stop Scan';
      statusEl.textContent = 'Scanning · connected Charms may stop advertising';
    } catch (err) {
      stopScan(err.message || 'Scan cancelled');
    }
  };
}

function startDevSimulator() {
  const simEye = { ...targetForExpr(45), colOvr: [0, 0, 0] };
  let sacGx = 0, sacGy = 0, nextSacAt = 1600, blinkAt = -1e4, nextBlinkAt = 2400;
  let simAngle = 0, lastFrame = performance.now();

  function tickSim(now) {
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (!$('devDrawer').classList.contains('hidden')) {
      const ctx = $('previewCanvas').getContext('2d');
      const wantVinyl = previewMode === 'vinyl' || (previewMode === 'auto' && playing);
      const wantMap = previewMode === 'map' || (previewMode === 'auto' && !playing && mapActive);
      if (wantVinyl) {
        const spinDeg = cfg.spin * 2;
        simAngle = (simAngle + spinDeg * dt * (Math.PI / 180)) % (Math.PI * 2);
        drawVinylPreview(ctx, coverCanvas, ringCanvas, accentRgb, simAngle, textInkRgb);
      } else if (wantMap) {
        drawMapPreview240(ctx, mapPacket, now);
      } else {
        if (activeRare >= 0 && now >= rareUntil) {
          activeRare = -1;
          for (const el of $('fxGrid').children) el.classList.remove('active');
        }
        let tgt;
        if (activeRare >= 0) {
          const item = RARE_FX[activeRare];
          tgt = targetForExpr(item.expr);
          tgt.fx = item.fx;
          tgt.fxP = (now - (rareUntil - 5500)) * 0.0015;
        } else {
          const exprIdx = cfg.expr !== EXPR_AUTO ? cfg.expr : (now < poseUntil && activeExpr !== EXPR_AUTO ? activeExpr : 0);
          tgt = targetForExpr(exprIdx);
          if (cfg.expr === EXPR_AUTO && now >= poseUntil) {
            if (now > nextSacAt) {
              nextSacAt = now + 900 + Math.random() * 2300;
              if (Math.random() < 0.33) { sacGx = 0; sacGy = 0; }
              else { sacGx = Math.random() * 28 - 14; sacGy = Math.random() * 12 - 6; }
            }
            tgt.gx += sacGx; tgt.gy += sacGy;
          }
        }
        if (now > nextBlinkAt) {
          blinkAt = now;
          nextBlinkAt = now + (Math.random() < 0.1 ? 200 : 2200 + Math.random() * 4300);
        }
        const blink = blinkCurve(now - blinkAt);
        const k = (spd) => 1 - Math.pow(1 - spd, dt * 30);
        simEye.gx += (tgt.gx - simEye.gx) * k(0.14);
        simEye.gy += (tgt.gy - simEye.gy) * k(0.14);
        simEye.blinkT += (tgt.blinkT - simEye.blinkT) * k(0.18);
        simEye.pupR += (tgt.pupR - simEye.pupR) * k(0.08);
        simEye.irX += (tgt.irX - simEye.irX) * k(0.08);
        simEye.irY += (tgt.irY - simEye.irY) * k(0.08);
        simEye.bwL += (tgt.bwL - simEye.bwL) * k(0.07);
        simEye.bwR += (tgt.bwR - simEye.bwR) * k(0.07);
        simEye.bwY += (tgt.bwY - simEye.bwY) * k(0.07);
        simEye.smile += (tgt.smile - simEye.smile) * k(0.07);
        drawEyesPreview(ctx, cfg, {
          ...simEye,
          blinkT: Math.max(simEye.blinkT, blink),
          blinkB: Math.max(simEye.blinkT, blink) * 0.45,
          fx: tgt.fx, fxP: tgt.fxP,
        }, now);
      }
    }
    requestAnimationFrame(tickSim);
  }
  requestAnimationFrame(tickSim);
}

// ---- Web Home / Project Page (never shown inside Android APK) ----
function hasEnteredWeb() {
  try { return localStorage.getItem('charm.enteredWeb.v1') === '1'; } catch { return false; }
}

function markEnteredWeb() {
  try { localStorage.setItem('charm.enteredWeb.v1', '1'); } catch {}
}

let homeBlobRaf = 0;
let homeYaw = 0;
let homePitch = 0;
function tickHomePreview(now) {
  if (!homeActive) { homeBlobRaf = 0; return; }
  const c = $('homePreviewBlob');
  if (c) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = 240;
    const px = Math.round(size * dpr);
    if (c.width !== px) c.width = c.height = px;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rect = c.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const ty = pointer.active ? clamp((pointer.x - cx) / 280, -1, 1) * 0.34 : Math.sin(now / 1300) * 0.18;
    const tp = pointer.active ? clamp((pointer.y - cy) / 280, -1, 1) * 0.26 : Math.cos(now / 1700) * 0.12;
    homeYaw += (ty - homeYaw) * 0.1;
    homePitch += (tp - homePitch) * 0.1;
    const mb = reduceMotion ? 0 : blinkCurve(now % 3400);
    drawSphereBlob(ctx, size, homeYaw, homePitch, homeYaw, homePitch, mb, 0, 0, 1, cfg.body, cfg.pupL, cfg.pupR, cfg.shape, null, null);
  }
  homeBlobRaf = requestAnimationFrame(tickHomePreview);
}

function openHomePage() {
  homeActive = true;
  document.body.classList.add('home-mode');
  $('homePage').classList.remove('hidden');
  if (!homeBlobRaf) homeBlobRaf = requestAnimationFrame(tickHomePreview);
}

function enterPetFromHome() {
  markEnteredWeb();
  homeActive = false;
  document.body.classList.remove('home-mode');
  $('homePage').classList.add('hidden');
  if (homeBlobRaf) { cancelAnimationFrame(homeBlobRaf); homeBlobRaf = 0; }
  if (!charmName) {
    showIntro(false);
  } else {
    showLaunchSplash();
  }
}

$('btnEnterPet')?.addEventListener('click', enterPetFromHome);
$('btnEnterPetNav')?.addEventListener('click', enterPetFromHome);
$('btnHomeLink')?.addEventListener('click', openHomePage);

// ---- Supabase Cloud Profile Sync, Adaptive Behavior & Places ----
function renderCloudPanel() {
  if ($('txtSbUrl') && !$('txtSbUrl').value) $('txtSbUrl').value = cloud.url;
  if ($('txtSbKey') && !$('txtSbKey').value) $('txtSbKey').value = cloud.anonKey;

  const signedIn = cloud.signedIn;
  $("collectBehavior").checked = signedIn && behaviorEnabled();
  $("collectBehavior").disabled = !signedIn;
  $('btnAccount').textContent = signedIn ? 'account' : 'sign in';
  $('cloudSetup').classList.toggle('hidden', signedIn);
  $('btnLink').classList.toggle('hidden', !signedIn || !connectedId || ownsConnected());
  $('btnSbSync').classList.toggle('hidden', !ownsConnected());
  $('ownedCharms').classList.toggle('hidden', !ownedIds.length);
  $('btnFindOwned').classList.toggle('hidden', !ownedIds.length);
  $('linkStatus').textContent = !signedIn ? 'Pair your Charm and sign in to link it to your account.'
    : ownsConnected() ? 'Linked · ' + connectedId + '. Connected location sync is active.'
    : connectedId ? 'Link ' + connectedId + ' permanently and sync settings and connected locations. Only the first account can claim it.'
    : paired ? 'Update the firmware to link this Charm.'
    : 'Tap the Charm name to pair a device.';
  $('sbAuthRow')?.classList.toggle('hidden', signedIn);
  $('btnSbSignIn')?.classList.toggle('hidden', signedIn);
  $('btnSbSignUp')?.classList.toggle('hidden', signedIn);
  $('btnSbSignOut')?.classList.toggle('hidden', !signedIn);

  if ($('sbStatus')) {
    if (!cloud.configured) {
      $('sbStatus').textContent = 'Paste Supabase URL & Anon Key (or set .env)';
    } else if (!signedIn) {
      $('sbStatus').textContent = 'Ready · sign in to sync profile & places';
    } else {
      $('sbStatus').textContent = `Signed in as ${cloud.userEmail || cloud.userId}`;
    }
  }

  const traitsEl = $('sbTraits');
  if (traitsEl) {
    traitsEl.innerHTML = '';
    if (cloudTraits) {
      const items = [
        `Playful ${cloudTraits.playfulness}%`,
        `Music ${cloudTraits.musicAffinity}%`,
        `Explorer ${cloudTraits.explorer}%`,
        `Events ${cloudTraits.interactionCount}`,
      ];
      for (const txt of items) {
        const span = document.createElement('span');
        span.className = 'trait-pill';
        span.textContent = txt;
        traitsEl.appendChild(span);
      }
    }
  }
}

function renderCloudPlaces(places) {
  const el = $('sbPlaces');
  if (!el) return;
  el.innerHTML = '';
  if (!places.length) {
    const d = document.createElement('div');
    d.textContent = 'No places recorded yet.';
    el.appendChild(d);
    return;
  }
  for (const p of places) {
    const d = document.createElement('div');
    const when = p.last_seen_at ? new Date(p.last_seen_at).toLocaleDateString() : '';
    d.textContent = `${p.area_name || 'place'} (${Number(p.lat).toFixed(3)}, ${Number(p.lon).toFixed(3)}) · ${p.visit_count || 1}x · ${when}`;
    el.appendChild(d);
  }
}

async function refreshCloudInsights() {
  if (!ownsConnected() || cloud.charmRow?.device_id !== connectedId) return;
  const row = cloud.charmRow;
  const [events, places] = await Promise.all([
    cloud.fetchRecentEvents(cloud.charmRow?.id, 50),
    cloud.fetchPlaces(cloud.charmRow?.id, 15),
  ]);
  if (row !== cloud.charmRow) return;
  cloudTraits = computeAdaptiveTraits(events, places.length, cloudTraits);
  renderCloudPanel();
  renderCloudPlaces(places);
}

async function syncCloudProfile(pullFirst = false) {
  if (!ownsConnected()) return;
  const id = connectedId;
  const user = cloud.userId;
  try {
    if (pullFirst) {
      const before = JSON.stringify(cfg);
      const remote = await cloud.fetchCharm(id);
      if (connectedId !== id || user !== cloud.userId) return;
      if (remote) {
        if (remote.name && remote.name !== charmName) {
          charmName = remote.name;
          try { localStorage.setItem('charm.name.v1', charmName); } catch {}
        }
        if (before === JSON.stringify(cfg) && remote.config && typeof remote.config === 'object' && Array.isArray(remote.config.body)) {
          cfg = { ...defaultConfig(), ...remote.config };
          saveLocalCfg();
          syncUi();
          if (ble.connected) ble.writeConfig(cfg).catch(() => {});
        }
        if (remote.traits) cloudTraits = remote.traits;
        updateConnUi();
      }
    }
    await cloud.upsertCharm({
      deviceId: id,
      name: charmName || 'charm',
      config: cfg,
      traits: cloudTraits,
    });
    await refreshCloudInsights();
  } catch (err) {
    if ($('sbStatus')) $('sbStatus').textContent = err.message;
    log(`Cloud: ${err.message}`);
  }
}

function scheduleCloudSync() {
  if (!ownsConnected()) return;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => { syncCloudProfile(false); }, 1200);
}

function recordBehavior(eventType, payload = {}) {
  if (!ownsConnected() || !behaviorEnabled() || cloud.charmRow?.device_id !== connectedId) return;
  const key = cloud.userId + ':' + connectedId + ':' + eventType;
  const now = Date.now();
  if (now - (lastBehaviorAt.get(key) || 0) < 2000) return;
  lastBehaviorAt.set(key, now);
  const row = cloud.charmRow;
  // Retain event categories and numeric controls, without track names or other text.
  const clean = Object.fromEntries(Object.entries(payload).filter(([, v]) => typeof v === 'number'));
  cloud.logEvent(row.id, eventType, clean).then(() => {
    if (row !== cloud.charmRow) return;
    clearTimeout(insightsTimer);
    insightsTimer = setTimeout(() => refreshCloudInsights().catch(e => log(e.message)), 3000);
  }).catch(e => log(e.message));
}

async function locateOwned() {
  followMap = !paired;
  const id = $('ownedCharms').value;
  if (!ownedIds.includes(id)) return;
  if (mapCapable) ble.sendMapMode(false).catch(e => log(e.message));
  const generation = ++mapRequest;
  const local = lastKnown?.id === id ? lastKnown : null;
  $('mapAreaLabel').textContent = 'Checking sightings…';
  mapLat = mapLon = null;
  try {
    const [report] = await cloud.fetchSightings(id, 1);
    if (generation !== mapRequest || !ownedIds.includes(id)) return;
    if (report && (!local || Date.parse(report.seen_at) > local.timestamp)) {
      centerMap(report, id + ' · Cloud report · ' + new Date(report.seen_at).toLocaleString());
    } else if (local) showLastKnown();
    else $('mapAreaLabel').textContent = 'No sightings yet for ' + id;
  } catch (err) {
    if (generation !== mapRequest) return;
    if (local) showLastKnown();
    else $('mapAreaLabel').textContent = err.message;
  }
}

async function loadAccount() {
  const generation = ++accountGeneration;
  renderCloudPanel();
  if (!cloud.signedIn) return;
  try {
    const ids = await cloud.ownedIds();
    if (generation !== accountGeneration) return;
    ownedIds = ids;
    const select = $('ownedCharms');
    select.replaceChildren(...ids.map(id => new Option(id, id)));
    const preferred = connectedId || lastKnown?.id;
    if (ids.includes(preferred)) select.value = preferred;
    if (!paired && select.value) $('txtTrackCharmId').value = select.value;
    renderCloudPanel();
    if (ownsConnected()) {
      await syncCloudProfile(true);
      refreshMapLocationAndRoads();
    }
  } catch (err) {
    $('sbStatus').textContent = err.message;
  }
}

async function initCloudSync() {
  $('collectBehavior').onchange = () => {
    if (!cloud.signedIn) return;
    try { localStorage.setItem('charm.behavior.' + cloud.userId, $('collectBehavior').checked ? '1' : '0'); } catch {}
    if (!$('collectBehavior').checked) clearTimeout(insightsTimer);
  };
  $('btnLink').onclick = async () => {
    if (!cloud.signedIn || !paired || !connectedId) return;
    const user = cloud.userId;
    $('btnLink').disabled = true;
    $('linkStatus').textContent = 'Checking device ownership…';
    try {
      const info = await ble.readInfo(true);
      if (!paired || info.charmIdHex !== connectedId || user !== cloud.userId) throw new Error('Connection changed. Try again.');
      const id = await cloud.claimCharm(info.claimSecret);
      if (id !== info.charmIdHex) throw new Error('Invalid device identity');
      await loadAccount();
    } catch (err) {
      $('linkStatus').textContent = err.message;
    } finally {
      $('btnLink').disabled = false;
    }
  };
  $('btnFindOwned').onclick = () => {
    finder.close();
    if (!mapActive) toggleMapMode(true, true);
    locateOwned();
  };
  $('btnSbSaveCfg').onclick = () => {
    try {
      cloud.saveLocalConfig($('txtSbUrl').value, $('txtSbKey').value);
      renderCloudPanel();
    } catch (err) { $('sbStatus').textContent = err.message; }
  };
  async function login(register) {
    $('btnSbSignIn').disabled = $('btnSbSignUp').disabled = true;
    try {
      cloud.saveLocalConfig($('txtSbUrl').value || cloud.url, $('txtSbKey').value || cloud.anonKey);
      const email = $('txtSbEmail').value.trim();
      const password = $('txtSbPass').value;
      const result = register ? await cloud.signUp(email, password) : await cloud.signIn(email, password);
      $('txtSbPass').value = '';
      if (result.access_token) await loadAccount();
      else $('sbStatus').textContent = 'Confirm your email, then sign in.';
    } catch (err) {
      $('sbStatus').textContent = err.message;
    } finally {
      $('btnSbSignIn').disabled = $('btnSbSignUp').disabled = false;
    }
  }
  $('btnSbSignIn').onclick = () => login(false);
  $('btnSbSignUp').onclick = () => login(true);
  $('btnSbSignOut').onclick = async () => {
    clearTimeout(cloudTimer);
    clearTimeout(insightsTimer);
    lastBehaviorAt.clear();
    accountGeneration++;
    ownedIds = [];
    cloudTraits = null;
    $('shareSightings').checked = false;
    $('ownedCharms').replaceChildren();
    $('txtTrackCharmId').value = connectedId || '';
    resetScan();
    $('txtSbEmail').value = '';
    $('txtMapLat').value = $('txtMapLon').value = '';
    mapAreaName = 'nearby';
    $('mapAreaLabel').textContent = '';
    lastKnown = null;
    try { localStorage.removeItem('charm.lastKnown'); } catch {}
    mapRequest++;
    mapLat = mapLon = null;
    if (mapActive) toggleMapMode(false);
    await cloud.signOut();
    renderCloudPanel();
    renderCloudPlaces([]);
  };
  $('btnSbSync').onclick = () => syncCloudProfile(true);
  $('txtSbPass').onkeydown = e => {
    if (e.key === 'Enter' && !$('btnSbSignIn').disabled) login(false);
  };
  await cloud.loadEnv();
  $('cloudSetup').open = !cloud.configured;
  await loadAccount();
}

// ---- Boot ----
if (!ble.isNative) {
  initSpotify();
}
initCloudSync();
if (isDevMode) {
  document.body.classList.add('dev-mode');
  initDevStudio();
}
if (!ble.isNative && $('btnHomeLink')) {
  $('btnHomeLink').classList.remove('hidden');
}
measureLayout();
applyBgCssVars();
syncUi();
updateConnUi();

const shouldShowHome = !ble.isNative
  && !isDevMode
  && !isSpotifyCallback
  && !params.has('pet')
  && (params.has('home') || (!hasEnteredWeb() && !charmName));

if (shouldShowHome) {
  openHomePage();
} else if (!isSpotifyCallback && (!charmName || params.has('intro'))) {
  showIntro(false);
} else if (!isDevMode && !isSpotifyCallback) {
  showLaunchSplash();
}
document.fonts?.ready.then(() => {
  if (isDevMode && $('txtTitle')) updateRingFromInputs($('txtTitle').value, $('txtArtist').value);
});
initBeaconBench();
if (lastKnown?.id) $('txtTrackCharmId').value = lastKnown.id;
requestAnimationFrame(tickHero);
