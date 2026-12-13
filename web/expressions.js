// Expression table (must stay in exact sync with firmware/src/eyes.cpp) and original colour presets.
export const EXPRS = [
  { name: 'neutral',    gx:  0.00, gy:  0.00, lidT: 0.00, lidB: 0.00, smile: 0.00, tilt:  0.00, pupil: 1.00, sx: 1.00, sy: 1.00, weight: 30 },
  { name: 'happy',      gx:  0.00, gy: -0.10, lidT: 0.00, lidB: 0.00, smile: 0.65, tilt:  0.00, pupil: 1.05, sx: 1.00, sy: 0.97, weight: 18 },
  { name: 'curious',    gx:  0.55, gy: -0.45, lidT: 0.00, lidB: 0.00, smile: 0.00, tilt: -0.15, pupil: 1.12, sx: 1.05, sy: 1.07, weight: 14 },
  { name: 'sleepy',     gx:  0.00, gy:  0.35, lidT: 0.48, lidB: 0.00, smile: 0.00, tilt: -0.25, pupil: 0.90, sx: 1.00, sy: 0.95, weight:  4 },
  { name: 'angry',      gx:  0.00, gy:  0.10, lidT: 0.22, lidB: 0.00, smile: 0.00, tilt:  0.95, pupil: 0.80, sx: 1.00, sy: 0.95, weight:  2 },
  { name: 'surprised',  gx:  0.00, gy: -0.10, lidT: 0.00, lidB: 0.00, smile: 0.00, tilt:  0.00, pupil: 0.65, sx: 1.08, sy: 1.14, weight:  4 },
  { name: 'suspicious', gx: -0.70, gy:  0.05, lidT: 0.34, lidB: 0.18, smile: 0.00, tilt:  0.30, pupil: 0.85, sx: 1.00, sy: 0.90, weight:  6 },
  { name: 'sad',        gx:  0.00, gy:  0.30, lidT: 0.12, lidB: 0.00, smile: 0.00, tilt: -0.90, pupil: 1.12, sx: 1.00, sy: 1.00, weight:  2 },
  { name: 'smug',       gx:  0.35, gy:  0.00, lidT: 0.38, lidB: 0.00, smile: 0.25, tilt:  0.15, pupil: 1.00, sx: 1.00, sy: 0.95, weight:  6 },
  { name: 'excited',    gx:  0.00, gy: -0.15, lidT: 0.00, lidB: 0.00, smile: 0.40, tilt:  0.00, pupil: 1.22, sx: 1.07, sy: 1.07, weight:  6 },
  { name: 'bored',      gx:  0.50, gy:  0.25, lidT: 0.42, lidB: 0.00, smile: 0.00, tilt:  0.00, pupil: 0.90, sx: 1.00, sy: 0.92, weight:  5 },
  { name: 'dreamy',     gx:  0.00, gy: -0.05, lidT: 0.55, lidB: 0.00, smile: 0.55, tilt: -0.20, pupil: 1.10, sx: 1.00, sy: 1.00, weight:  6 },
  { name: 'asleep',     gx:  0.00, gy:  0.20, lidT: 1.00, lidB: 1.00, smile: 0.00, tilt:  0.00, pupil: 1.00, sx: 1.00, sy: 1.00, weight:  0 },
];

export const COLORWAYS = [
  { name: 'Amber',       body: [255, 176,   0], pupL: [ 60,  30,   0], pupR: [ 60,  30,   0] },
  { name: 'Cyan',        body: [ 56, 232, 255], pupL: [  8,  44,  76], pupR: [  8,  44,  76] },
  { name: 'Matcha',      body: [152, 245, 132], pupL: [ 22,  64,  24], pupR: [ 22,  64,  24] },
  { name: 'Blossom',     body: [255, 152, 208], pupL: [ 92,  14,  58], pupR: [ 92,  14,  58] },
  { name: 'Iris',        body: [176, 146, 255], pupL: [ 36,  16,  92], pupR: [ 36,  16,  92] },
  { name: 'Crimson',     body: [255,  68,  72], pupL: [255, 235, 225], pupR: [255, 235, 225] },
  { name: 'Ice',         body: [236, 248, 255], pupL: [ 32, 108, 245], pupR: [ 32, 108, 245] },
  { name: 'Solstice',    body: [255, 220,  96], pupL: [186,  38,  12], pupR: [186,  38,  12] },
  { name: 'Duo Spark',   body: [244, 244, 248], pupL: [ 28, 170, 255], pupR: [255,  72, 148] },
  { name: 'Nightfall',   body: [110, 140, 255], pupL: [ 12,  16,  42], pupR: [ 12,  16,  42] },
];

const rgbCss = ([r, g, b]) => `rgb(${r | 0}, ${g | 0}, ${b | 0})`;

// 240x240 simulator preview matching firmware/src/eyes.cpp geometry
export function drawEyesPreview(ctx, cfg, pose, blink = 0, breath = 0) {
  const CX = 120, CY = 120, EYE_DX = 50, EYE_RX = 46, EYE_RY = 58, TILT_PX = 34;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 240, 240);

  const drawOne = (ecx, left, pupRgb) => {
    const rx = EYE_RX * pose.sx;
    const ry = EYE_RY * pose.sy * (1 + 0.012 * Math.sin(breath));
    const t = pose.lidT + blink * (1 - pose.lidT);
    const b = pose.lidB + blink * (1 - pose.lidB);
    let yT0 = CY - ry + ry * t;
    let yB = CY + ry - ry * b;
    if (yT0 > yB - 3) {
      const m = 0.5 * (yT0 + yB);
      yT0 = m - 1.5; yB = m + 1.5;
    }
    const slope = (left ? 1 : -1) * pose.tilt * (1 - blink) * TILT_PX / rx;

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(ecx, CY, rx, ry, 0, 0, Math.PI * 2);
    ctx.clip();

    // Clip to top/bottom eyelids
    ctx.beginPath();
    ctx.moveTo(ecx - rx - 2, yT0 + slope * (-rx - 2));
    ctx.lineTo(ecx + rx + 2, yT0 + slope * (rx + 2));
    ctx.lineTo(ecx + rx + 2, yB);
    ctx.lineTo(ecx - rx - 2, yB);
    ctx.closePath();
    ctx.clip();

    ctx.fillStyle = rgbCss(cfg.body);
    ctx.fillRect(ecx - rx - 2, CY - ry - 2, rx * 2 + 4, ry * 2 + 4);

    // Pupil
    let prx = 0, pry = 0;
    if (cfg.shape === 0) { prx = pry = 19 * pose.pupil; }
    else if (cfg.shape === 1) { prx = 6 * pose.pupil; pry = ry * 0.82; }
    else if (cfg.shape === 2) { prx = pry = 9 * pose.pupil; }
    if (prx > 0) {
      const maxX = Math.max(0, rx - prx - 3) * 0.8;
      const maxY = Math.max(0, ry - pry - 3) * 0.8;
      ctx.fillStyle = rgbCss(pupRgb);
      ctx.beginPath();
      ctx.ellipse(ecx + pose.gx * maxX, CY + pose.gy * maxY, prx, pry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cheek curve (smile)
    if (pose.smile > 0.01) {
      const cheekTop = CY + ry - pose.smile * ry * 1.3;
      const cry = ry * 1.1, crx = rx * 1.35, ccy = cheekTop + cry;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(ecx, ccy, crx, cry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  drawOne(CX - EYE_DX, true, cfg.pupL);
  drawOne(CX + EYE_DX, false, cfg.pupR);
}

// 240x240 simulator preview matching firmware/src/vinyl.cpp
export function drawVinylPreview(ctx, coverCanvas, ringCanvas, accent, angleRad, ringShiftPx, sweepRad) {
  const CX = 120, CY = 120;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 240, 240);

  // Grooves
  for (let r = 90; r >= 62; r -= 2) {
    const k = r - 62;
    if (k % 9 === 8) continue;
    ctx.beginPath();
    ctx.arc(CX, CY, r, 0, Math.PI * 2);
    ctx.strokeStyle = ((r * 0.9) & 1) ? '#1e1e24' : '#0e0e11';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Static glare wedges
  const drawGlare = (a0, a1, alpha) => {
    for (const off of [0, Math.PI]) {
      ctx.beginPath();
      ctx.arc(CX, CY, 89, a0 - Math.PI / 2 + off, a1 - Math.PI / 2 + off);
      ctx.arc(CX, CY, 62, a1 - Math.PI / 2 + off, a0 - Math.PI / 2 + off, true);
      ctx.closePath();
      ctx.fillStyle = `rgba(140,140,160,${alpha})`;
      ctx.fill();
    }
  };
  drawGlare(0.42, 0.86, 0.16);
  drawGlare(0.50, 0.78, 0.18);

  // Accent ring + sweep
  const [ar, ag, ab] = accent;
  ctx.beginPath();
  ctx.arc(CX, CY, 94.5, 0, Math.PI * 2);
  ctx.strokeStyle = `rgb(${(ar * 0.55) | 0}, ${(ag * 0.55) | 0}, ${(ab * 0.55) | 0})`;
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(CX, CY, 94.5, sweepRad - Math.PI / 2, sweepRad + 0.9 - Math.PI / 2);
  ctx.strokeStyle = `rgb(${(ar + (255 - ar) * 0.35) | 0}, ${(ag + (255 - ag) * 0.35) | 0}, ${(ab + (255 - ab) * 0.35) | 0})`;
  ctx.lineWidth = 5;
  ctx.stroke();

  // Spinning centre cover
  ctx.save();
  ctx.beginPath();
  ctx.arc(CX, CY, 59, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(CX, CY);
  ctx.rotate(angleRad);
  if (coverCanvas) {
    ctx.drawImage(coverCanvas, -60, -60, 120, 120);
  } else {
    ctx.fillStyle = `rgb(${(ar * 0.5) | 0}, ${(ag * 0.5) | 0}, ${(ab * 0.5) | 0})`;
    ctx.fillRect(-60, -60, 120, 120);
    ctx.fillStyle = `rgb(${(ar * 0.8) | 0}, ${(ag * 0.8) | 0}, ${(ab * 0.8) | 0})`;
    ctx.beginPath(); ctx.arc(0, 0, 36, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#eee';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 59, -Math.PI / 2, -Math.PI / 2 + 0.5); ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  // Spindle hole
  ctx.fillStyle = '#0a0a0c';
  ctx.beginPath(); ctx.arc(CX, CY, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#aaabb4';
  ctx.beginPath(); ctx.arc(CX, CY, 3, 0, Math.PI * 2); ctx.fill();

  // Counter-rotating text ring preview (sample points from 1024x16 strip)
  if (ringCanvas) {
    const rCtx = ringCanvas.getContext('2d');
    const data = rCtx.getImageData(0, 0, 1024, 16).data;
    const shift = Math.floor(ringShiftPx);
    ctx.fillStyle = `rgb(${(235 - (255 - ar) * 0.1) | 0}, ${(235 - (255 - ag) * 0.1) | 0}, ${(235 - (255 - ab) * 0.1) | 0})`;
    for (let v = 0; v < 16; v++) {
      const R = 116 - v;
      for (let u = 0; u < 1024; u += 2) {
        if (data[(v * 1024 + u) * 4 + 3] < 110) continue;
        const idx = (u + shift) & 1023;
        const a = (2 * Math.PI * (idx + 0.5)) / 1024;
        const x = CX + R * Math.sin(a);
        const y = CY - R * Math.cos(a);
        ctx.fillRect(x, y, 1.3, 1.3);
      }
    }
  }
}
