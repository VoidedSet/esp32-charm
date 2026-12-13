import { SHAPES, EXPR_AUTO, COVER_SIZE, defaultConfig } from './protocol.js';
import {
  COLORWAYS, EXPRS, RARE_FX, SHAPE_WEIGHT,
  rollDesign, targetForExpr, drawEyesPreview, drawVinylPreview,
} from './expressions.js';
import {
  rgbaToRgb565BE, dominantColor, renderRingBitmap, coverImageData, loadImage,
} from './imaging.js';
import { CharmBle } from './ble.js';
import { SpotifyBridge } from './spotify.js';

const $ = (id) => document.getElementById(id);

const ble = new CharmBle();
const spotify = new SpotifyBridge();

let cfg = defaultConfig();
let activeExpr = EXPR_AUTO;
let poseUntil = 0;
let activeRare = -1;
let rareUntil = 0;
let playing = false;
let previewMode = 'auto';
let deviceMode = 0;
let accentRgb = [255, 176, 0];
let coverCanvas = null;
let ringCanvas = null;
let coverRgb565 = null;
let ringBytes = null;
let syncBusy = false;

const hexOf = ([r, g, b]) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
const rgbOf = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const sameRgb = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

function log(msg) {
  const box = $('logBox');
  const line = document.createElement('div');
  const ts = new Date().toLocaleTimeString([], { hour12: false });
  line.textContent = `[${ts}] ${msg}`;
  box.appendChild(line);
  while (box.children.length > 30) box.removeChild(box.firstChild);
  box.scrollTop = box.scrollHeight;
}

function setProgress(ratio, label) {
  const wrap = $('progressWrap');
  if (ratio === null) {
    wrap.classList.add('hidden');
    return;
  }
  wrap.classList.remove('hidden');
  $('progressBar').style.width = `${Math.round(ratio * 100)}%`;
  $('progressLabel').textContent = label;
}

function updateConnUi() {
  const on = ble.connected;
  $('connDot').classList.toggle('on', on);
  $('btnConnect').textContent = on ? 'Disconnect' : 'Connect Charm';
  $('connText').textContent = on ? `Connected to ${ble.device?.name || 'Charm'}` : 'Disconnected · Preview mode';
  const showVinyl = on ? deviceMode === 1 : playing;
  const badge = $('modeBadge');
  badge.textContent = showVinyl ? 'Vinyl Mode' : 'Idle Pet';
  badge.classList.toggle('vinyl', showVinyl);
}

// ---- Colorways, Shapes, Expressions & Rare FX ----
function renderColorways(filter = '') {
  const q = filter.trim().toLowerCase();
  const grid = $('colorwayGrid');
  grid.innerHTML = '';
  COLORWAYS.forEach((cw) => {
    if (q && !cw.name.toLowerCase().includes(q)) return;
    const btn = document.createElement('button');
    btn.className = 'swatch';
    const match = sameRgb(cfg.body, cw.body) && sameRgb(cfg.pupL, cw.pupL) && sameRgb(cfg.pupR, cw.pupR);
    btn.classList.toggle('active', match);
    btn.title = `${cw.name} (weight ${cw.weight})`;
    btn.innerHTML = `<span class="swatch-dot" style="background:${hexOf(cw.body)}">` +
      `<span class="swatch-pup" style="background:${hexOf(cw.pupL)}"></span>` +
      `<span class="swatch-pup" style="background:${hexOf(cw.pupR)}"></span>` +
      `</span><span>${cw.name}</span>`;
    btn.onclick = () => {
      cfg.body = [...cw.body];
      cfg.pupL = [...cw.pupL];
      cfg.pupR = [...cw.pupR];
      $('chkLinkPupils').checked = sameRgb(cw.pupL, cw.pupR);
      syncConfigInputs();
      pushConfig();
    };
    grid.appendChild(btn);
  });
}

function renderSegmented() {
  const shapeSeg = $('shapeSeg');
  shapeSeg.innerHTML = '';
  SHAPES.forEach((name, idx) => {
    const b = document.createElement('button');
    b.textContent = `${name} (${SHAPE_WEIGHT[idx]}%)`;
    b.dataset.idx = idx;
    b.onclick = () => { cfg.shape = idx; syncConfigInputs(); pushConfig(); };
    shapeSeg.appendChild(b);
  });

  const energySeg = $('energySeg');
  energySeg.innerHTML = '';
  ['calm', 'normal', 'lively'].forEach((name, idx) => {
    const b = document.createElement('button');
    b.textContent = name;
    b.dataset.idx = idx;
    b.onclick = () => { cfg.energy = idx; syncConfigInputs(); pushConfig(); };
    energySeg.appendChild(b);
  });
}

function renderExprGrid() {
  const grid = $('exprGrid');
  grid.innerHTML = '';
  const mkBtn = (label, id) => {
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
        syncConfigInputs();
        pushConfig();
        return;
      }
      activeExpr = id;
      poseUntil = performance.now() + 3000;
      if ($('chkLockExpr').checked) {
        cfg.expr = id;
        pushConfig();
      } else if (ble.connected) {
        ble.sendPose(id, 3).catch((e) => log(e.message));
      }
      syncConfigInputs();
    };
    grid.appendChild(b);
  };
  mkBtn('auto', EXPR_AUTO);
  EXPRS.forEach((e, idx) => mkBtn(e.name, idx));
}

function renderFxGrid() {
  const grid = $('fxGrid');
  grid.innerHTML = '';
  RARE_FX.forEach((item, idx) => {
    const b = document.createElement('button');
    b.className = 'fx-btn';
    b.textContent = item.name;
    b.dataset.idx = idx;
    b.onclick = () => {
      activeRare = idx;
      rareUntil = performance.now() + 5500;
      for (const el of grid.children) el.classList.toggle('active', Number(el.dataset.idx) === idx);
      if (ble.connected) ble.sendFx(idx).catch((e) => log(e.message));
    };
    grid.appendChild(b);
  });
}

function syncConfigInputs() {
  $('colBody').value = hexOf(cfg.body);
  $('colPupL').value = hexOf(cfg.pupL);
  $('colPupR').value = hexOf(cfg.pupR);
  $('rngSpin').value = cfg.spin * 2;
  $('spinVal').textContent = `${cfg.spin * 2}°/s`;
  $('chkLockExpr').checked = cfg.expr !== EXPR_AUTO;

  const cw = COLORWAYS.find((c) => sameRgb(cfg.body, c.body) && sameRgb(cfg.pupL, c.pupL) && sameRgb(cfg.pupR, c.pupR));
  const totalW = COLORWAYS.reduce((a, c) => a + c.weight, 0);
  const cwLabel = cw ? `${cw.name} (${((100 * cw.weight) / totalW).toFixed(1)}%)` : 'custom';
  $('cwInfo').textContent = `${cwLabel} · ${SHAPES[cfg.shape] || 'circle'}`;
  renderColorways($('txtCwSearch').value);

  for (const b of $('shapeSeg').children) b.classList.toggle('active', Number(b.dataset.idx) === cfg.shape);
  for (const b of $('energySeg').children) b.classList.toggle('active', Number(b.dataset.idx) === cfg.energy);
  const selId = cfg.expr !== EXPR_AUTO ? cfg.expr : activeExpr;
  for (const b of $('exprGrid').children) b.classList.toggle('active', Number(b.dataset.id) === selId);
}

let cfgTimer = null;
function pushConfig() {
  if (!ble.connected) return;
  clearTimeout(cfgTimer);
  cfgTimer = setTimeout(() => ble.writeConfig(cfg).catch((e) => log(e.message)), 80);
}

// ---- Cover & Ring Imaging ----
function buildSampleCover(seedText = 'STARBOY') {
  const c = document.createElement('canvas');
  c.width = c.height = COVER_SIZE;
  const ctx = c.getContext('2d');
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) h = Math.imul(h ^ seedText.charCodeAt(i), 16777619);
  const hue = Math.abs(h) % 360;
  const g = ctx.createLinearGradient(0, 0, COVER_SIZE, COVER_SIZE);
  g.addColorStop(0, `hsl(${hue}, 82%, 48%)`);
  g.addColorStop(0.55, `hsl(${(hue + 48) % 360}, 78%, 34%)`);
  g.addColorStop(1, '#10131e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, COVER_SIZE, COVER_SIZE);

  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.arc(60, 60, 44, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = `hsl(${(hue + 140) % 360}, 90%, 64%)`;
  ctx.beginPath(); ctx.arc(60, 60, 22, 0, Math.PI * 2); ctx.fill();
  return c;
}

function setCoverSource(source, autoAccent = true) {
  const imgData = coverImageData(source);
  if (!coverCanvas) {
    coverCanvas = document.createElement('canvas');
    coverCanvas.width = coverCanvas.height = COVER_SIZE;
  }
  coverCanvas.getContext('2d').putImageData(imgData, 0, 0);
  $('coverThumb').getContext('2d').putImageData(imgData, 0, 0);
  coverRgb565 = rgbaToRgb565BE(imgData.data);

  if (autoAccent) {
    accentRgb = dominantColor(imgData.data);
    $('colAccent').value = hexOf(accentRgb);
  }
}

function updateRingFromInputs(title, artist) {
  const text = [title, artist].filter(Boolean).join(' · ') || 'Now Playing';
  const { bytes, canvas } = renderRingBitmap(text);
  ringBytes = bytes;
  ringCanvas = canvas;
  const tCtx = $('ringThumb').getContext('2d');
  tCtx.clearRect(0, 0, 512, 16);
  tCtx.drawImage(canvas, 0, 0, 512, 16);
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
    await ble.sendPlayback(playing, accentRgb);
    log('Synced track & artwork to Charm');
  } catch (err) {
    log(`Sync error: ${err.message}`);
  } finally {
    setProgress(null, '');
    syncBusy = false;
    updateConnUi();
  }
}

// ---- Event Wiring ----
$('btnConnect').onclick = async () => {
  if (ble.connected) {
    await ble.disconnect();
    return;
  }
  try {
    await ble.connect();
    const info = await ble.readInfo();
    $('fwInfo').textContent = `FW v${info.fw} · ${info.coverSize}px`;
    const devCfg = await ble.readConfig();
    if (devCfg) {
      cfg = devCfg;
      $('chkLinkPupils').checked = sameRgb(cfg.pupL, cfg.pupR);
      syncConfigInputs();
    }
    updateConnUi();
    if (playing) await syncMediaToDevice();
  } catch (err) {
    log(err.message);
  }
};

ble.onDisconnect = () => updateConnUi();
ble.onMode = (m) => { deviceMode = m; updateConnUi(); };
ble.onLog = log;

$('txtCwSearch').oninput = (e) => renderColorways(e.target.value);

$('btnReroll').onclick = async () => {
  if (ble.connected) {
    try {
      await ble.reroll();
      await new Promise((r) => setTimeout(r, 80));
      const devCfg = await ble.readConfig();
      if (devCfg) {
        cfg = devCfg;
        $('chkLinkPupils').checked = sameRgb(cfg.pupL, cfg.pupR);
        syncConfigInputs();
      }
      log(`Rolled new unit seed -> ${$('cwInfo').textContent}`);
      return;
    } catch (e) {
      log(e.message);
    }
  }
  const pick = rollDesign();
  const cw = COLORWAYS[pick.colorway];
  cfg.shape = pick.shape;
  cfg.body = [...cw.body];
  cfg.pupL = [...cw.pupL];
  cfg.pupR = [...cw.pupR];
  $('chkLinkPupils').checked = sameRgb(cw.pupL, cw.pupR);
  syncConfigInputs();
  log(`Rolled ${cw.name} · ${SHAPES[cfg.shape]}`);
};

$('colBody').oninput = (e) => { cfg.body = rgbOf(e.target.value); syncConfigInputs(); pushConfig(); };
$('colPupL').oninput = (e) => {
  cfg.pupL = rgbOf(e.target.value);
  if ($('chkLinkPupils').checked) { cfg.pupR = [...cfg.pupL]; $('colPupR').value = e.target.value; }
  syncConfigInputs();
  pushConfig();
};
$('colPupR').oninput = (e) => {
  cfg.pupR = rgbOf(e.target.value);
  if ($('chkLinkPupils').checked) { cfg.pupL = [...cfg.pupR]; $('colPupL').value = e.target.value; }
  syncConfigInputs();
  pushConfig();
};

$('chkLockExpr').onchange = (e) => {
  if (e.target.checked) cfg.expr = activeExpr === EXPR_AUTO ? 0 : activeExpr;
  else cfg.expr = EXPR_AUTO;
  syncConfigInputs();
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

$('btnReset').onclick = async () => {
  cfg = defaultConfig();
  activeRare = -1;
  syncConfigInputs();
  if (ble.connected) await ble.resetConfig().catch((e) => log(e.message));
  log('Config reset to defaults');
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

// Manual bridge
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
  coverCanvas = null;
  coverRgb565 = null;
  const t = $('coverThumb').getContext('2d');
  t.fillStyle = '#000'; t.fillRect(0, 0, 120, 120);
  if (ble.connected) ble.clearCover().catch((e) => log(e.message));
};

$('colAccent').oninput = (e) => {
  accentRgb = rgbOf(e.target.value);
  if (ble.connected && playing) ble.sendPlayback(true, accentRgb).catch((err) => log(err.message));
};

$('btnAutoAccent').onclick = () => {
  if (!coverCanvas) return;
  const data = coverCanvas.getContext('2d').getImageData(0, 0, COVER_SIZE, COVER_SIZE).data;
  accentRgb = dominantColor(data);
  $('colAccent').value = hexOf(accentRgb);
  if (ble.connected && playing) ble.sendPlayback(true, accentRgb).catch((err) => log(err.message));
};

$('btnPlayToggle').onclick = async () => {
  playing = !playing;
  const btn = $('btnPlayToggle');
  btn.textContent = playing ? 'Pause (Return to Eyes)' : 'Play on Charm';
  btn.classList.toggle('playing', playing);
  updateConnUi();
  if (ble.connected) {
    if (playing) await syncMediaToDevice();
    else await ble.sendPlayback(false, accentRgb).catch((e) => log(e.message));
  }
};

$('btnSyncTrack').onclick = () => syncMediaToDevice();

// Spotify PKCE bridge
const redirectUri = window.location.origin + window.location.pathname;
$('txtRedirect').value = redirectUri;
$('txtClientId').value = spotify.clientId;
$('btnCopyRedirect').onclick = async () => {
  await navigator.clipboard?.writeText(redirectUri).catch(() => {});
  log('Copied Redirect URI');
};

$('btnSpotifyAuth').onclick = () => spotify.authorize($('txtClientId').value, redirectUri).catch((e) => log(e.message));
$('btnSpotifyLogout').onclick = () => {
  spotify.logout();
  $('btnSpotifyAuth').classList.remove('hidden');
  $('btnSpotifyLogout').classList.add('hidden');
  if (playing) {
    playing = false;
    ble.sendPlayback(false, accentRgb).catch(() => {});
    updateConnUi();
  }
};

spotify.onStatus = (msg) => { $('spotifyStatus').textContent = msg; };
spotify.onTrack = async (track) => {
  playing = track.playing;
  updateConnUi();
  if (!track.playing) {
    if (ble.connected) await ble.sendPlayback(false, accentRgb).catch((e) => log(e.message));
    return;
  }
  $('txtTitle').value = track.title;
  $('txtArtist').value = track.artist;
  updateRingFromInputs(track.title, track.artist);
  if (track.albumArtUrl) {
    try {
      const img = await loadImage(track.albumArtUrl, true);
      setCoverSource(img, true);
    } catch {
      log('Could not load album art CORS; using sample disc');
      setCoverSource(buildSampleCover(track.title), true);
    }
  }
  if (ble.connected) await syncMediaToDevice();
};

// ---- Live 240x240 Simulator Loop (with smooth interpolation, saccades, blinks, & rare FX) ----
const simEye = { ...targetForExpr(45), colOvr: [0, 0, 0] };
let sacGx = 0, sacGy = 0, nextSacAt = 1600, blinkAt = -1e4, nextBlinkAt = 2400;
let simAngle = 0, simRingShift = 0, simSweep = 0, lastFrame = performance.now();

const blinkCurve = (b) => (b < 80 ? (b / 80) * 0.95 : b < 200 ? (1 - (b - 80) / 120) * 0.95 : 0);

function tickSim(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;

  const ctx = $('previewCanvas').getContext('2d');
  const wantVinyl = previewMode === 'vinyl' || (previewMode === 'auto' && playing);

  if (wantVinyl) {
    const spinDeg = cfg.spin * 2;
    simAngle = (simAngle + spinDeg * dt * (Math.PI / 180)) % (Math.PI * 2);
    simRingShift = (simRingShift - (spinDeg * 0.30 + 14) * dt * (1024 / 360) + 1024) % 1024;
    simSweep = (simSweep + 2.2 * dt) % (Math.PI * 2);
    drawVinylPreview(ctx, coverCanvas, ringCanvas, accentRgb, simAngle, simRingShift, simSweep);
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
      if (item.fx === 13) { tgt.smile = 1; tgt.gy = Math.sin(tgt.fxP * 6) * 3; }
      if (item.fx === 14) tgt.pupR = 0.45;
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

    const frameEye = {
      ...simEye,
      blinkT: Math.max(simEye.blinkT, blink),
      blinkB: Math.max(simEye.blinkT, blink) * 0.45,
      fx: tgt.fx,
      fxP: tgt.fxP,
    };
    drawEyesPreview(ctx, cfg, frameEye, now);
  }
  requestAnimationFrame(tickSim);
}

// ---- Boot ----
renderColorways();
renderSegmented();
renderExprGrid();
renderFxGrid();
syncConfigInputs();
setCoverSource(buildSampleCover('Midnight Drive'), true);
updateRingFromInputs($('txtTitle').value, $('txtArtist').value);
updateConnUi();

spotify.handleCallback()
  .then((ok) => {
    if (ok || spotify.authenticated) {
      $('btnSpotifyAuth').classList.add('hidden');
      $('btnSpotifyLogout').classList.remove('hidden');
      spotify.startPolling(4000);
      log('Spotify PKCE session active');
    }
  })
  .catch((e) => log(e.message));

requestAnimationFrame(tickSim);
