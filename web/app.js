import { SHAPES, EXPR_AUTO, COVER_SIZE, defaultConfig } from './protocol.js';
import {
  EXPRS, RARE_FX, PUPILS, targetForExpr, drawEyesPreview, drawVinylPreview,
} from './expressions.js';
import {
  rgbaToRgb565BE, vinylPalette, formatRingLabel, renderRingBitmap, coverImageData, loadImage,
} from './imaging.js';
import { nameColor, randomHarmoniousPair } from './color-names.js';
import { CharmBle } from './ble.js';
import { SpotifyBridge } from './spotify.js';

if (typeof HTMLElement !== 'undefined' && !Object.hasOwn(HTMLElement.prototype, 'popover')) {
  import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => {});
}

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
const isDevMode = params.has('dev') || window.location.hash === '#dev';

const ble = new CharmBle();
const spotify = new SpotifyBridge();

let cfg = loadLocalCfg() || defaultConfig();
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
let activePupilSide = 'left';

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
  if (!ble.connected) return;
  clearTimeout(cfgTimer);
  cfgTimer = setTimeout(() => ble.writeConfig(cfg).catch((e) => log(e.message)), 80);
}

// ---- Custom 2D Spectrum Color Picker Component ----
function makeSpectrumPicker({ canvasId, knobId, hueId, hexId, prevId, onChange }) {
  const canvas = $(canvasId);
  const knob = $(knobId);
  const hueSlider = $(hueId);
  const hexInput = $(hexId);
  const prev = $(prevId);
  const ctx = canvas.getContext('2d');
  let hsv = [36, 0.96, 0.98];

  function drawSv() {
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = `hsl(${hsv[0]}, 100%, 50%)`;
    ctx.fillRect(0, 0, w, h);

    const whiteG = ctx.createLinearGradient(0, 0, w, 0);
    whiteG.addColorStop(0, '#ffffff');
    whiteG.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = whiteG;
    ctx.fillRect(0, 0, w, h);

    const blackG = ctx.createLinearGradient(0, 0, 0, h);
    blackG.addColorStop(0, 'rgba(0,0,0,0)');
    blackG.addColorStop(1, '#000000');
    ctx.fillStyle = blackG;
    ctx.fillRect(0, 0, w, h);
  }

  function refreshUi(rgb) {
    knob.style.left = `${hsv[1] * 100}%`;
    knob.style.top = `${(1 - hsv[2]) * 100}%`;
    hueSlider.value = Math.round(hsv[0]);
    const hex = hexOf(rgb);
    if (document.activeElement !== hexInput) hexInput.value = hex;
    prev.style.background = hex;
  }

  function setRgb(rgb) {
    hsv = rgbToHsv(rgb);
    drawSv();
    refreshUi(rgb);
  }

  function commitFromHsv() {
    const rgb = hsvToRgb(hsv[0], hsv[1], hsv[2]);
    refreshUi(rgb);
    onChange(rgb);
  }

  function pickAt(e) {
    const r = canvas.getBoundingClientRect();
    hsv[1] = clamp((e.clientX - r.left) / r.width, 0, 1);
    hsv[2] = clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
    commitFromHsv();
  }

  let dragging = false;
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    pickAt(e);
  });
  canvas.addEventListener('pointermove', (e) => { if (dragging) pickAt(e); });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });

  hueSlider.addEventListener('input', () => {
    hsv[0] = Number(hueSlider.value);
    drawSv();
    commitFromHsv();
  });

  hexInput.addEventListener('input', () => {
    const rgb = rgbOf(hexInput.value);
    if (!rgb) return;
    hsv = rgbToHsv(rgb);
    drawSv();
    refreshUi(rgb);
    onChange(rgb);
  });

  return { setRgb };
}

const bodyPicker = makeSpectrumPicker({
  canvasId: 'svBody', knobId: 'knobBody', hueId: 'hueBody', hexId: 'hexBody', prevId: 'prevBody',
  onChange: (rgb) => { cfg.body = rgb; syncUi(); pushConfig(); },
});

const pupilPicker = makeSpectrumPicker({
  canvasId: 'svPupil', knobId: 'knobPupil', hueId: 'huePupil', hexId: 'hexPupil', prevId: 'prevPupil',
  onChange: (rgb) => {
    if ($('chkLinkPupils').checked) {
      cfg.pupL = [...rgb];
      cfg.pupR = [...rgb];
    } else if (activePupilSide === 'left') {
      cfg.pupL = rgb;
    } else {
      cfg.pupR = rgb;
    }
    syncUi();
    pushConfig();
  },
});

function syncUi() {
  const bodyHex = hexOf(cfg.body);
  const activePup = activePupilSide === 'left' ? cfg.pupL : cfg.pupR;
  const pupHex = hexOf(activePup);
  const eyeName = nameColor(cfg.body);
  const pupName = sameRgb(cfg.pupL, cfg.pupR)
    ? nameColor(cfg.pupL)
    : `${nameColor(cfg.pupL)} / ${nameColor(cfg.pupR)}`;

  $('swatchEye').style.background = bodyHex;
  $('lblEyeName').textContent = eyeName;
  $('popEyeName').textContent = `${eyeName} · ${bodyHex}`;

  $('swatchPupil').style.background = pupHex;
  $('lblPupilName').textContent = pupName;
  $('popPupilName').textContent = `${pupName} · ${pupHex}`;

  document.documentElement.style.setProperty('--orb-c1', bodyHex);
  document.documentElement.style.setProperty('--orb-c2', pupHex);
  document.documentElement.style.setProperty('--accent', bodyHex);

  const otherShapes = [0, 1, 2, 3].filter((s) => s !== cfg.shape);
  const currentSet = new Set(miniDefs.map((m) => m.shape));
  const needsResync = miniDefs.some((m) => m.shape === cfg.shape) || currentSet.size !== 3;
  miniDefs.forEach((m, idx) => {
    if (needsResync) m.shape = otherShapes[idx] ?? 0;
    m.el.setAttribute('aria-label', `Switch to ${SHAPES[m.shape]} pupils`);
  });

  const linked = sameRgb(cfg.pupL, cfg.pupR);
  $('chkLinkPupils').checked = linked;
  $('pupilSideTabs').classList.toggle('hidden', linked);

  bodyPicker.setRgb(cfg.body);
  pupilPicker.setRgb(activePup);

  if (isDevMode) syncDevUi();
}

function updateConnUi() {
  const on = ble.connected;
  $('connDot').classList.toggle('on', on);
  $('btnConnectLabel').textContent = on ? 'Connected' : 'Connect';
  if (ble.isNative) {
    $('btnMusicPerm').classList.remove('hidden');
    const permOk = Boolean(window.CharmNative?.hasNotificationAccess?.());
    $('musicDot').classList.toggle('on', permOk);
    $('musicPermLabel').textContent = permOk ? 'Music Sync On' : 'Enable Music Sync';
  }
  const badge = $('modeBadge');
  if (badge) {
    const showVinyl = on ? deviceMode === 1 : playing;
    badge.textContent = showVinyl ? 'Vinyl Mode' : 'Idle Pet';
    badge.classList.toggle('vinyl', showVinyl);
  }
}

// ---- 3D Spherical Hero Blob & Orbiting Mini-Blobs ----
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const pointer = { x: 0, y: 0, active: false, at: -1e9 };

window.addEventListener('pointermove', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.active = true;
  pointer.at = performance.now();
}, { passive: true });

window.addEventListener('pointerdown', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.active = true;
  pointer.at = performance.now();
}, { passive: true });

function drawSphereBlob(ctx, size, yaw, pitch, blinkT, smile, pokeSquash, bodyRgb, pupLRgb, pupRRgb, shape, anchorsOut) {
  const cx = size / 2;
  const cy = size / 2;
  const R = size * 0.49;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1 + pokeSquash * 0.09, 1 - pokeSquash * 0.09);

  // Pure matte obsidian black sphere (no edge shading or rim glow)
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fillStyle = '#000000';
  ctx.fill();
  ctx.clip();

  const pitchCos = Math.cos(pitch);
  const open = clamp(1 - 0.94 * blinkT, 0.06, 1);

  const eyeDefs = [
    { isLeft: true,  baseLat: -0.46, pupRgb: pupLRgb },
    { isLeft: false, baseLat:  0.46, pupRgb: pupRRgb },
  ];

  const baseRx = R * 0.405;
  const baseRy = R * 0.435;
  const pd = PUPILS[shape] || PUPILS[1];

  for (const ed of eyeDefs) {
    const side = ed.isLeft ? 1 : -1;
    const lon = ed.baseLat + yaw * 0.82;
    const lat = pitch * 0.72;

    // Project eye center onto unit sphere
    const sx = Math.sin(lon) * Math.cos(lat);
    const sy = Math.sin(lat);
    const sz = Math.cos(lon) * Math.cos(lat);

    const ex = sx * R * 1.0;
    const ey = sy * R * 0.88;

    // 3D foreshortening as eye curves around the sphere edge
    const foreshortenX = clamp(Math.pow(Math.max(0.18, sz), 0.78), 0.24, 1);
    const foreshortenY = clamp(0.86 + 0.14 * pitchCos, 0.72, 1);
    const rx = baseRx * foreshortenX;
    const ry = baseRy * foreshortenY * open;
    const bodyTilt = -side * 0.11 + yaw * 0.14 * sy + pitch * 0.08 * sx;

    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(bodyTilt);

    if (blinkT > 0.82) {
      // Curved sleepy blink arc (like reference closed eyes)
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
      ctx.fillStyle = hexOf(bodyRgb);
      ctx.fill();

      // Smile cheek curve at bottom if poked / happy
      if (smile > 0.05) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = '#000000';
        ctx.beginPath();
        ctx.ellipse(0, ry * (1.28 - 0.38 * smile), rx * 0.92, ry * 0.66, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Clip pupil inside the foreshortened iris
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.clip();

      const pupParallaxX = Math.sin(yaw) * rx * 0.36;
      const pupParallaxY = Math.sin(pitch) * ry * 0.34;
      const ppx = side * pd.u * rx * 0.72 + pupParallaxX;
      const ppy = pd.v * ry * 0.72 + pupParallaxY;
      const prx = pd.rxF * rx;
      const pry = pd.round ? prx : pd.ryF * ry;

      ctx.translate(ppx, ppy);
      ctx.rotate(side * pd.tilt);
      ctx.beginPath();
      ctx.ellipse(0, 0, prx, pry, 0, 0, Math.PI * 2);
      ctx.fillStyle = hexOf(ed.pupRgb);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    if (anchorsOut) {
      if (ed.isLeft) {
        anchorsOut.eye = { x: cx + ex - rx * 0.56, y: cy + ey - ry * 0.44 };
      } else {
        const ax = cx + ex + (side * pd.u * rx * 0.72 + Math.sin(yaw) * rx * 0.36) * 0.45;
        const ay = cy + ey + (pd.v * ry * 0.72 + Math.sin(pitch) * ry * 0.34) * 0.45;
        anchorsOut.pupil = { x: ax, y: ay };
      }
    }
  }
  ctx.restore();
}

const heroCanvas = $('heroBlob');
const heroCtx = heroCanvas.getContext('2d');
const heroState = {
  yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0,
  glanceAt: 0, glanceNext: 1400,
  blinkAt: -1e4, blinkNext: 2200,
  pokeAt: -1e4,
};

const miniDefs = [
  { el: $('mini0'), shape: 0, offset: 0,               yaw: 0, pitch: 0, blinkOffset: 900,  x: 0, y: 0 },
  { el: $('mini1'), shape: 2, offset: Math.PI * 2 / 3, yaw: 0, pitch: 0, blinkOffset: 2100, x: 0, y: 0 },
  { el: $('mini2'), shape: 3, offset: Math.PI * 4 / 3, yaw: 0, pitch: 0, blinkOffset: 3400, x: 0, y: 0 },
];

let swapAnim = null;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

miniDefs.forEach((m, idx) => {
  m.el.addEventListener('click', () => {
    if (swapAnim) return;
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
      dur: 480,
      fromX: m.x,
      fromY: m.y,
      fromShape: pickedShape,
      prevMainShape,
    };
    m.el.style.zIndex = '5';
    $('blobFrame').style.zIndex = '2';
  });
});

heroCanvas.addEventListener('click', () => {
  heroState.pokeAt = performance.now();
  if (ble.connected) ble.wake().catch((e) => log(e.message));
});

let calloutHovered = false;
for (const el of [$('calloutEye'), $('calloutPupil')]) {
  el.addEventListener('pointerenter', () => { calloutHovered = true; });
  el.addEventListener('pointerleave', () => { calloutHovered = false; });
}

let calloutAngle = -2.35;

const blinkCurve = (b) => (b < 80 ? (b / 80) * 0.95 : b < 200 ? (1 - (b - 80) / 120) * 0.95 : 0);

function updateLeaderLines(anchors) {
  const stageRect = $('heroStage').getBoundingClientRect();
  const blobRect = heroCanvas.getBoundingClientRect();
  const scale = blobRect.width / (heroCanvas.width / (window.devicePixelRatio || 1));

  const mapBlobPt = (pt) => ({
    x: blobRect.left - stageRect.left + pt.x * scale,
    y: blobRect.top - stageRect.top + pt.y * scale,
  });

  const placeLine = (lineId, dotId, startPt, targetEl) => {
    const r = targetEl.getBoundingClientRect();
    const tx = r.left - stageRect.left + r.width / 2;
    const ty = r.top - stageRect.top + r.height / 2;
    const dx = tx - startPt.x;
    const dy = ty - startPt.y;
    const dist = Math.hypot(dx, dy) || 1;
    const pad = Math.min(dist * 0.42, Math.max(r.width, r.height) * 0.56);
    const x2 = tx - (dx / dist) * pad;
    const y2 = ty - (dy / dist) * pad;

    const line = $(lineId);
    line.setAttribute('x1', startPt.x.toFixed(1));
    line.setAttribute('y1', startPt.y.toFixed(1));
    line.setAttribute('x2', x2.toFixed(1));
    line.setAttribute('y2', y2.toFixed(1));
    const dot = $(dotId);
    dot.setAttribute('cx', startPt.x.toFixed(1));
    dot.setAttribute('cy', startPt.y.toFixed(1));
  };

  if (anchors.eye) placeLine('lineEye', 'dotEye', mapBlobPt(anchors.eye), $('calloutEye'));
  if (anchors.pupil) placeLine('linePupil', 'dotPupil', mapBlobPt(anchors.pupil), $('calloutPupil'));
}

let lastHeroT = performance.now();
function tickHero(now) {
  const dt = Math.min(0.1, (now - lastHeroT) / 1000);
  lastHeroT = now;
  const tSec = now / 1000;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const frameRect = $('blobFrame').getBoundingClientRect();
  const cssSize = Math.max(200, Math.round(frameRect.width));
  if (heroCanvas.width !== Math.round(cssSize * dpr)) {
    heroCanvas.width = heroCanvas.height = Math.round(cssSize * dpr);
  }
  heroCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const pointerLive = pointer.active && (now - pointer.at) < 4200;
  if (pointerLive) {
    const cx = frameRect.left + frameRect.width / 2;
    const cy = frameRect.top + frameRect.height / 2;
    const dx = (pointer.x - cx) / Math.max(140, window.innerWidth * 0.34);
    const dy = (pointer.y - cy) / Math.max(140, window.innerHeight * 0.34);
    heroState.targetYaw = clamp(dx, -1, 1) * 0.62;
    heroState.targetPitch = clamp(dy, -1, 1) * 0.42;
  } else if (!reduceMotion && now - heroState.glanceAt > heroState.glanceNext) {
    heroState.glanceAt = now;
    heroState.glanceNext = 1200 + Math.random() * 2400;
    const center = Math.random() < 0.35;
    heroState.targetYaw = center ? 0 : (Math.random() * 2 - 1) * 0.46;
    heroState.targetPitch = center ? 0 : (Math.random() * 2 - 1) * 0.24;
  }

  const swayYaw = reduceMotion ? 0 : Math.sin(tSec * 0.7) * 0.055;
  const swayPitch = reduceMotion ? 0 : Math.cos(tSec * 0.9) * 0.04;

  const k = 1 - Math.pow(1 - 0.16, dt * 60);
  heroState.yaw += (heroState.targetYaw - heroState.yaw) * k;
  heroState.pitch += (heroState.targetPitch - heroState.pitch) * k;

  let blink = 0;
  if (!reduceMotion) {
    if (now - heroState.blinkAt > heroState.blinkNext) {
      heroState.blinkAt = now;
      heroState.blinkNext = Math.random() < 0.12 ? 230 : 2300 + Math.random() * 3800;
    }
    blink = blinkCurve(now - heroState.blinkAt);
  }

  const pokeElapsed = (now - heroState.pokeAt) / 1000;
  const pokeActive = pokeElapsed >= 0 && pokeElapsed < 1.1;
  const pokeSquash = pokeActive ? Math.sin(pokeElapsed * Math.PI * 3.5) * Math.exp(-pokeElapsed * 3.2) : 0;
  const smile = pokeActive ? Math.sin(Math.min(1, pokeElapsed / 1.1) * Math.PI) : 0;

  let mainFloatX = 0, mainFloatY = 0, mainRot = 0;
  if (!reduceMotion) {
    mainFloatX = Math.sin(tSec * 0.92) * 6;
    mainFloatY = Math.sin(tSec * 1.38) * 7;
    mainRot = Math.sin(tSec * 0.74) * 3.2;
  }

  const stageRect = $('heroStage').getBoundingClientRect();
  const blobR = cssSize * 0.5;
  const orbitR = blobR * 1.26;
  const miniSize = Math.max(48, miniDefs[0].el.getBoundingClientRect().width || 68);
  const ratio = miniSize / cssSize;
  const invRatio = cssSize / miniSize;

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
      heroState.pokeAt = now - 80;
      syncUi();
    }
  }

  const anchors = {};
  const mainRenderShape = swapAnim ? swapAnim.prevMainShape : cfg.shape;
  drawSphereBlob(
    heroCtx, cssSize,
    heroState.yaw + swayYaw, heroState.pitch + swayPitch, blink, smile, pokeSquash,
    cfg.body, cfg.pupL, cfg.pupR, mainRenderShape, anchors,
  );

  // Compute orbiting 3 mini-blobs around main ball
  for (let idx = 0; idx < miniDefs.length; idx++) {
    const m = miniDefs[idx];
    const ang = m.offset + (reduceMotion ? 0 : tSec * 0.28);
    const relFloatX = reduceMotion ? 0 : Math.sin(tSec * 1.55 + idx * 2.1) * 5;
    const relFloatY = reduceMotion ? 0 : Math.cos(tSec * 1.35 + idx * 1.7) * 5;
    const ox = mainFloatX * 0.35 + Math.cos(ang) * orbitR + relFloatX;
    const oy = mainFloatY * 0.35 + Math.sin(ang) * orbitR + relFloatY;
    m.x = ox;
    m.y = oy;

    let drawX = ox, drawY = oy, drawScale = 1;
    let mRot = reduceMotion ? 0 : Math.sin(tSec * 1.15 + idx * 1.9) * 5;
    let renderShape = m.shape;

    if (swapAnim && swapAnim.idx === idx) {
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

    m.el.style.transform = `translate3d(${drawX.toFixed(1)}px, ${drawY.toFixed(1)}px, 0) scale(${drawScale.toFixed(3)}) rotate(${mRot.toFixed(2)}deg)`;

    const mc = m.el.querySelector('canvas');
    const mg = mc.getContext('2d');
    const mr = m.el.getBoundingClientRect();
    let ty = 0, tp = 0;
    if (pointerLive) {
      ty = clamp((pointer.x - (mr.left + mr.width / 2)) / 240, -1, 1) * 0.52;
      tp = clamp((pointer.y - (mr.top + mr.height / 2)) / 240, -1, 1) * 0.36;
    } else {
      ty = Math.sin(tSec * 1.1 + m.offset) * 0.25;
      tp = Math.cos(tSec * 0.9 + m.offset) * 0.16;
    }
    m.yaw += (ty - m.yaw) * k;
    m.pitch += (tp - m.pitch) * k;
    const mb = reduceMotion ? 0 : blinkCurve((now + m.blinkOffset) % 3600);
    drawSphereBlob(mg, 180, m.yaw, m.pitch, mb, 0, 0, cfg.body, cfg.pupL, cfg.pupR, renderShape, null);
  }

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
    $('blobFrame').style.transform = `translate3d(${mx.toFixed(1)}px, ${my.toFixed(1)}px, 0) scale(${mScale.toFixed(3)}) rotate(${mainRot.toFixed(2)}deg)`;
    $('leaderSvg').style.opacity = String((1 - Math.sin(swapE * Math.PI) * 0.88).toFixed(2));
  } else {
    $('blobFrame').style.transform = `translate3d(${mainFloatX.toFixed(1)}px, ${mainFloatY.toFixed(1)}px, 0) rotate(${mainRot.toFixed(2)}deg)`;
  }

  // Slowly orbit the 2 color callout labels around the main ball (paused on hover or open popover)
  const popOpen = $('eyePopover').matches(':popover-open') || $('pupilPopover').matches(':popover-open');
  if (!reduceMotion && !calloutHovered && !popOpen) {
    calloutAngle += dt * 0.15;
  }
  const maxHalfW = Math.max(120, stageRect.width * 0.5 - 74);
  const maxHalfH = Math.max(150, stageRect.height * 0.5 - 32);
  const calloutR = Math.min(blobR * 1.56, Math.max(blobR * 1.28, Math.min(maxHalfW, maxHalfH * 1.1)));

  const positionCallout = (el, theta) => {
    const x = clamp(Math.cos(theta) * calloutR, -maxHalfW, maxHalfW);
    const y = clamp(Math.sin(theta) * calloutR * 0.92, -maxHalfH, maxHalfH);
    el.style.transform = `translate(-50%, -50%) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  };
  positionCallout($('calloutEye'), calloutAngle);
  positionCallout($('calloutPupil'), calloutAngle + Math.PI);

  updateLeaderLines(anchors);
  requestAnimationFrame(tickHero);
}

// ---- Primary Interactions ----

$('chkLinkPupils').addEventListener('change', (e) => {
  if (e.target.checked) {
    const col = activePupilSide === 'left' ? cfg.pupL : cfg.pupR;
    cfg.pupL = [...col];
    cfg.pupR = [...col];
  }
  syncUi();
  pushConfig();
});

for (const b of $('pupilSideTabs').children) {
  b.addEventListener('click', () => {
    activePupilSide = b.dataset.side;
    for (const x of $('pupilSideTabs').children) x.classList.toggle('active', x === b);
    syncUi();
  });
}

$('closeEyePop').addEventListener('click', () => $('eyePopover').hidePopover?.());
$('closePupilPop').addEventListener('click', () => $('pupilPopover').hidePopover?.());

$('btnShuffle').addEventListener('click', () => {
  const pair = randomHarmoniousPair();
  cfg.body = pair.body;
  cfg.pupL = [...pair.pupil];
  cfg.pupR = [...pair.pupil];
  cfg.shape = Math.floor(Math.random() * 4);
  syncUi();
  pushConfig();
});

$('btnMusicPerm').addEventListener('click', () => {
  if (ble.isNative) window.CharmNative?.openNotificationAccessSettings?.();
});

$('btnConnect').addEventListener('click', async () => {
  if (ble.connected) {
    await ble.disconnect();
    updateConnUi();
    return;
  }
  try {
    await ble.connect();
    if (!ble.isNative) await onDeviceReady();
  } catch (err) {
    log(err.message);
  }
});

async function onDeviceReady() {
  try {
    const info = await ble.readInfo();
    if ($('fwInfo')) $('fwInfo').textContent = `FW v${info.fw} · ${info.coverSize}px · ?dev=1`;
    const devCfg = await ble.readConfig();
    if (devCfg) {
      cfg = devCfg;
      syncUi();
    }
    updateConnUi();
    if (playing && !ble.isNative) await syncMediaToDevice();
  } catch (err) {
    log(err.message);
  }
}

ble.onConnected = () => onDeviceReady();
ble.onDisconnect = () => updateConnUi();
ble.onMode = (m) => { deviceMode = m; updateConnUi(); };
ble.onMusicSync = () => updateConnUi();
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
  const selId = cfg.expr !== EXPR_AUTO ? cfg.expr : activeExpr;
  for (const b of $('exprGrid').children) b.classList.toggle('active', Number(b.dataset.id) === selId);
}

let simStarted = false;
function initDevStudio() {
  $('btnDevToggle').classList.remove('hidden');
  $('devDrawer').classList.remove('hidden');

  $('btnDevToggle').onclick = () => $('devDrawer').classList.toggle('hidden');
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

  for (const b of document.querySelectorAll('#pvAuto, #pvIdle, #pvVinyl')) {
    b.onclick = () => {
      previewMode = b.dataset.preview;
      for (const x of document.querySelectorAll('#pvAuto, #pvIdle, #pvVinyl')) x.classList.toggle('active', x === b);
    };
  }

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

  // Spotify PKCE (dev mode desktop testing)
  const redirectUri = window.location.origin + window.location.pathname;
  $('txtRedirect').value = redirectUri;
  $('txtClientId').value = spotify.clientId;
  $('btnCopyRedirect').onclick = () => navigator.clipboard?.writeText(redirectUri).catch(() => {});
  $('btnSpotifyAuth').onclick = () => spotify.authorize($('txtClientId').value, redirectUri).catch((e) => log(e.message));
  $('btnSpotifyLogout').onclick = () => {
    spotify.logout();
    $('btnSpotifyAuth').classList.remove('hidden');
    $('btnSpotifyLogout').classList.add('hidden');
    if (playing) {
      playing = false;
      ble.sendPlayback(false, accentRgb, textInkRgb).catch(() => {});
      updateConnUi();
    }
  };

  spotify.onStatus = (msg) => { $('spotifyStatus').textContent = msg; };
  spotify.onTrack = async (track) => {
    playing = track.playing;
    updateConnUi();
    if (!track.playing) {
      if (ble.connected) await ble.sendPlayback(false, accentRgb, textInkRgb).catch((e) => log(e.message));
      return;
    }
    $('txtTitle').value = track.title;
    $('txtArtist').value = track.artist;
    updateRingFromInputs(track.title, track.artist);
    if (track.albumArtUrl) {
      try { setCoverSource(await loadImage(track.albumArtUrl, true), true); }
      catch { setCoverSource(buildSampleCover(track.title), true); }
    }
    if (ble.connected) await syncMediaToDevice();
  };

  setCoverSource(buildSampleCover('Water Tyla'), true);
  updateRingFromInputs($('txtTitle').value, $('txtArtist').value);

  spotify.handleCallback()
    .then((ok) => {
      if (ok || spotify.authenticated) {
        $('btnSpotifyAuth').classList.add('hidden');
        $('btnSpotifyLogout').classList.remove('hidden');
        spotify.startPolling(4000);
      }
    })
    .catch((e) => log(e.message));

  if (!simStarted) {
    simStarted = true;
    startDevSimulator();
  }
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
      if (wantVinyl) {
        const spinDeg = cfg.spin * 2;
        simAngle = (simAngle + spinDeg * dt * (Math.PI / 180)) % (Math.PI * 2);
        drawVinylPreview(ctx, coverCanvas, ringCanvas, accentRgb, simAngle, textInkRgb);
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

// ---- Boot ----
if (isDevMode) initDevStudio();
syncUi();
updateConnUi();
document.fonts?.ready.then(() => {
  if (isDevMode && $('txtTitle')) updateRingFromInputs($('txtTitle').value, $('txtArtist').value);
});
requestAnimationFrame(tickHero);
