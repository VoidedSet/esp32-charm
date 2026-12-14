// Exact eye engine data & scanline renderer replicated from starboy-diy
// (firmware/src/eyes.cpp must stay in sync — verified by web/test/parity.test.mjs).

const hexToRgb = (h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];

export const COLORWAYS = (
  'tangerine f99f05 6e6123 6e6123|pistachio c7fba6 5e6e06 5e6e06|fern 039442 71ff6f 71ff6f|' +
  'lagoon 6ff5d0 106e54 106e54|deepsea 0059a3 0095ff 0095ff|cricket 42de86 436a16 436a16|' +
  'chambray 6c92f8 102a6e 102a6e|orchid f8affb f006b4 f006b4|raspberry a10180 fc609c fc609c|' +
  'grapefruit f6759f 56031f 56031f|ruby ae0002 ff5252 ff5252|slate 645252 a4a4a4 a4a4a4|' +
  'fuchsia dd06cb 7b1612 7b1612|violet 7260e6 622058 622058|firetruck f20f07 ffffff ffffff|' +
  'clover 59bf05 ffffff ffffff|skyline 05a8f9 fceeee fceeee|midnight 4028ff ebfffc ebfffc|' +
  'confetti f442e7 ffffff ffffff|frost fbfbfb 167b61 167b61|redeye ffffff ff0000 ff0000|' +
  'cloud ffffff 5a79f3 5a79f3|yogurt ffece0 ce0959 ce0959|apricot fdfbe2 f76e5d f76e5d|' +
  'sunbeam e0f4fb de9109 de9109|porcelain fcd9cf 070571 070571|lavender e1bfe1 2722db 2722db|' +
  'lemonade f9ffb2 ca00ca ca00ca|mojito eafcc5 09b6ce 09b6ce|butter f6e5a5 0d73f7 0d73f7|' +
  'peppermint 9cfbd5 790c05 790c05|beetle c3110e 000000 000000|olive 8bd67c 230606 230606|' +
  'abyss 0f7ba9 000000 000000|amethyst e202e8 0a0a0a 0a0a0a|classic ffffff 000000 000000|' +
  'coral f95320 044a5f 044a5f|halloween e87102 55fc6e 55fc6e|citrus f6fd21 1c9de3 1c9de3|' +
  'radioactive e9f905 360342 360342|electric c4f41d 530aec 530aec|neon 95f124 f50dcf f50dcf|' +
  'parrot 55f927 9f7717 9f7717|venus 15f817 5e045e 5e045e|emerald 14da70 3516af 3516af|' +
  'dusk ae2400 f855fc f855fc|bluebird 15abf8 5e2304 5e2304|disco 024bde fb4cc3 fb4cc3|' +
  'starlight 7b43f5 f6bd49 f6bd49|radar 126487 2ee605 2ee605|papaya 84fb8e f64982 f64982|' +
  'uv 6922f0 a3f410 a3f410|bubblewrap f474dc e8fca6 e8fca6|grape 7202fc fdb0ce fdb0ce|' +
  'firefly 7768fe 55fc87 55fc87|magenta d602e8 fbf823 fbf823|forest 1e6935 fc7ac0 fc7ac0|' +
  'tropic 018335 23fafb 23fafb|alien f40df8 19f515 19f515|wintergreen 9cfbce 790572 790572|' +
  'arcade fa486f 92fabe 92fabe|harbor 14abd6 eefa24 eefa24|snowcone c206ad 49f6d9 49f6d9|' +
  'alarm fd0c0d 2905e6 2905e6|heatwave 994400 00eeff 00eeff|bruise b60080 429efb 429efb|' +
  'iceberg 71feae 5598fc 5598fc|pitaya b60053 cffa0f cffa0f|rosehip b6003c 05e605 05e605|' +
  'beet c5013c 09ce93 09ce93|wax 973849 f7fbbc f7fbbc|pixel 737373 09e151 09e151|' +
  'chime bebebe e42d06 e42d06|letter be6a6a 76d8eb 76d8eb|terracotta cc6262 3e4002 3e4002|' +
  'fruitpunch f6826c 95059b 95059b|duckpond 7b8401 0737a7 0737a7|ketchup 60a611 b4040f b4040f|' +
  'honey 509156 f4c524 f4c524|mermaid 02b0b6 7923fb 7923fb|sandcastle b8804a f7f574 f7f574|' +
  'balloon 7db5f4 c10787 c10787|swamp a7aff6 837605 837605|dustbunny ec75f6 564803 564803|' +
  'sakura fcb7f2 069a1e 069a1e|riverbank fcb7c3 068f9a 068f9a|tv 666666 000000 ffffff|' +
  'pencil 666666 ffeded 000000|pinwheel b60207 d2f9f9 60d105|argyle b865a8 76d8eb 8f1716|' +
  'carp fe6873 0a0a0a d0f910|pearl d1d9fa c11207 d20adf|traffic 34f7fd 038c03 f91024|' +
  'wasp fdcb21 0a0a0a d10566|pond d1f63b 10812b 0f91f4|movie eaf66e bb240a 0964e7|' +
  'tricolor f6eab9 177e39 2722db|parasol e7e3e9 f65f28 4f6bf8|gelato e4f4e2 4a0a99 db8405|' +
  'triple 87493b eb76dd b7abf3'
).split('|').map((row, i) => {
  const [name, b, pl, pr] = row.split(' ');
  const weight = i < 14 ? 10 : i < 19 ? 8 : i < 31 ? 9 : i < 36 ? 7 : i < 73 ? 3 : i < 86 ? 5 : 2;
  return { name, body: hexToRgb(b), pupL: hexToRgb(pl), pupR: hexToRgb(pr), weight };
});

export const SHAPE_WEIGHT = [10, 40, 30, 20];

export const PUPILS = [
  { u: 0.50, v: 0.00, rxF: 0.11, ryF: 0.00, tilt: 0.00, round: true },   // 0 dot
  { u: 0.33, v: 0.03, rxF: 0.50, ryF: 0.00, tilt: 0.00, round: true },   // 1 circle
  { u: 0.36, v: 0.00, rxF: 0.21, ryF: 0.66, tilt: 0.14, round: false },  // 2 cat
  { u: 0.19, v: 0.24, rxF: 0.50, ryF: 0.92, tilt: 0.06, round: false },  // 3 acorn
];

export const EXPRS = [
  { name: 'neutral',      gx:  0, gy:  0, bl:   0, pr: 100, ix: 100, iy: 100, bwl:  0, bwr:  0, bwy:  0 },
  { name: 'happy',        gx:  0, gy: -2, bl:   8, pr: 110, ix: 100, iy:  90, bwl: -3, bwr: -3, bwy: -2 },
  { name: 'curious',      gx:  2, gy: -3, bl:   0, pr: 115, ix: 100, iy: 100, bwl:  2, bwr:  2, bwy: -4 },
  { name: 'bored',        gx:  0, gy:  3, bl:  30, pr:  90, ix: 100, iy:  85, bwl:  0, bwr:  0, bwy:  3 },
  { name: 'alert',        gx:  0, gy:  0, bl:   0, pr: 125, ix: 105, iy: 105, bwl:  5, bwr:  5, bwy: -3 },
  { name: 'suspicious',   gx: -4, gy:  0, bl:  15, pr:  85, ix: 100, iy:  90, bwl: -2, bwr:  2, bwy:  1 },
  { name: 'annoyed',      gx:  0, gy:  0, bl:  50, pr:  85, ix: 100, iy:  85, bwl:  8, bwr:  8, bwy:  2 },
  { name: 'angry',        gx:  0, gy:  0, bl:  60, pr:  75, ix: 100, iy:  80, bwl: 14, bwr: 14, bwy:  4 },
  { name: 'rage',         gx:  0, gy:  0, bl:  70, pr:  65, ix: 100, iy:  75, bwl: 20, bwr: 20, bwy:  6 },
  { name: 'squinting',    gx:  0, gy:  0, bl:  40, pr:  90, ix: 110, iy:  80, bwl:  4, bwr:  4, bwy:  0 },
  { name: 'content',      gx:  0, gy: -1, bl:  20, pr: 100, ix: 100, iy:  95, bwl: -1, bwr: -1, bwy: -1 },
  { name: 'glance R',     gx:  3, gy:  2, bl:   0, pr: 100, ix: 100, iy: 100, bwl:  0, bwr:  0, bwy:  0 },
  { name: 'glance L',     gx: -3, gy:  2, bl:   0, pr: 100, ix: 100, iy: 100, bwl:  0, bwr:  0, bwy:  0 },
  { name: 'look up',      gx:  0, gy: -4, bl:   0, pr: 100, ix: 100, iy: 100, bwl:  0, bwr:  0, bwy:  0 },
  { name: 'look down',    gx:  0, gy:  4, bl:   5, pr:  95, ix: 100, iy:  97, bwl:  0, bwr:  0, bwy:  0 },
  { name: 'nearly closed',gx:  0, gy:  0, bl:  90, pr:  90, ix: 100, iy:  90, bwl:  0, bwr:  0, bwy:  3 },
  { name: 'closed',       gx:  0, gy:  0, bl: 100, pr:  90, ix: 100, iy:  90, bwl:  0, bwr:  0, bwy:  3 },
  { name: 'smug R',       gx:  2, gy: -2, bl:   0, pr: 120, ix: 110, iy: 100, bwl:  3, bwr:  0, bwy: -2 },
  { name: 'smug L',       gx: -2, gy: -2, bl:   0, pr: 120, ix: 110, iy: 100, bwl:  0, bwr:  3, bwy: -2 },
  { name: 'tired squint', gx:  0, gy:  0, bl:  35, pr:  70, ix:  90, iy: 120, bwl:  6, bwr:  6, bwy:  2 },
  { name: 'excited',      gx:  0, gy: -1, bl:  10, pr: 130, ix: 105, iy:  90, bwl: -2, bwr: -2, bwy: -3 },
  { name: 'shifty L',     gx: -3, gy: -1, bl:   0, pr:  70, ix:  85, iy: 110, bwl:  3, bwr: -1, bwy:  0 },
  { name: 'shifty R',     gx:  3, gy: -1, bl:   0, pr:  70, ix:  85, iy: 110, bwl: -1, bwr:  3, bwy:  0 },
  { name: 'squint hard',  gx:  0, gy:  0, bl:  45, pr:  60, ix: 100, iy: 120, bwl: 12, bwr: 12, bwy:  5 },
  { name: 'drowsy',       gx:  0, gy:  2, bl:  55, pr:  95, ix: 100, iy:  80, bwl:  0, bwr:  0, bwy:  4 },
  { name: 'very drowsy',  gx:  0, gy:  3, bl:  70, pr:  90, ix: 100, iy:  75, bwl:  0, bwr:  0, bwy:  5 },
  { name: 'gentle',       gx:  0, gy:  0, bl:  15, pr:  95, ix:  95, iy:  95, bwl: -2, bwr: -2, bwy: -1 },
  { name: 'wondering',    gx:  0, gy: -3, bl:   5, pr: 105, ix: 100, iy: 105, bwl: -1, bwr: -1, bwy: -4 },
  { name: 'unamused',     gx:  0, gy:  0, bl:  30, pr:  80, ix:  90, iy:  90, bwl: 10, bwr: 10, bwy:  3 },
  { name: 'playful',      gx:  1, gy: -1, bl:  10, pr: 110, ix: 100, iy: 100, bwl:  2, bwr: -2, bwy: -2 },
  { name: 'shocked wide', gx:  0, gy:  0, bl:   0, pr: 140, ix: 110, iy: 100, bwl: -3, bwr: -3, bwy: -5 },
  { name: 'narrow',       gx:  0, gy:  0, bl:  10, pr:  60, ix:  85, iy: 115, bwl:  5, bwr:  5, bwy:  0 },
  { name: 'relaxed',      gx:  0, gy: -1, bl:  25, pr: 105, ix: 100, iy:  92, bwl: -1, bwr: -1, bwy:  0 },
  { name: 'irritated',    gx:  0, gy:  1, bl:  40, pr:  85, ix: 100, iy:  88, bwl:  7, bwr:  7, bwy:  2 },
  { name: 'round cute',   gx:  0, gy:  0, bl:   0, pr: 100, ix: 115, iy: 115, bwl:  0, bwr:  0, bwy: -1 },
  { name: 'extreme R',    gx:  5, gy:  0, bl:   0, pr: 100, ix:  70, iy: 120, bwl:  0, bwr:  0, bwy:  0 },
  { name: 'extreme L',    gx: -5, gy:  0, bl:   0, pr: 100, ix:  70, iy: 120, bwl:  0, bwr:  0, bwy:  0 },
  { name: 'slit',         gx:  0, gy:  0, bl:  50, pr:  50, ix:  80, iy: 130, bwl: 10, bwr: 10, bwy:  4 },
  { name: 'warm happy',   gx:  0, gy: -2, bl:  20, pr: 115, ix: 105, iy:  95, bwl:  0, bwr:  0, bwy: -3 },
  { name: 'seething',     gx:  0, gy:  0, bl:  65, pr:  70, ix:  95, iy:  90, bwl: 15, bwr: 15, bwy:  6 },
  { name: 'relax R',      gx:  2, gy:  2, bl:  20, pr:  90, ix: 100, iy:  95, bwl:  1, bwr:  0, bwy:  1 },
  { name: 'relax L',      gx: -2, gy:  2, bl:  20, pr:  90, ix: 100, iy:  95, bwl:  0, bwr:  1, bwy:  1 },
  { name: 'surprised',    gx:  0, gy:  0, bl:  10, pr: 125, ix: 110, iy: 105, bwl: -4, bwr: -4, bwy: -4 },
  { name: 'barely open',  gx:  0, gy:  0, bl:  80, pr:  85, ix: 100, iy:  82, bwl:  0, bwr:  0, bwy:  6 },
  { name: 'dreaming',     gx:  0, gy:  0, bl: 100, pr:  90, ix: 100, iy:  85, bwl:  0, bwr:  0, bwy:  4 },
  { name: 'just woke',    gx:  0, gy: -1, bl:   5, pr: 100, ix: 105, iy: 105, bwl:  0, bwr:  0, bwy: -2 },
  { name: 'cheerful',     gx:  0, gy: -2, bl:   0, pr: 100, ix: 110, iy:  95, bwl: -1, bwr: -1, bwy: -2 },
  { name: 'notice R',     gx:  4, gy: -4, bl:   0, pr: 110, ix: 100, iy: 100, bwl:  0, bwr:  0, bwy: -1 },
  { name: 'notice L',     gx: -4, gy: -4, bl:   0, pr: 110, ix: 100, iy: 100, bwl:  0, bwr:  0, bwy: -1 },
  { name: 'slit angry',   gx:  0, gy:  0, bl:  55, pr:  55, ix:  70, iy: 150, bwl: 12, bwr: 12, bwy:  6 },
];

export const RARE_FX = [
  { name: 'rainbow',   expr: 46, fx: 1 },
  { name: 'hearts',    expr: 32, fx: 2 },
  { name: 'stars',     expr: 42, fx: 3 },
  { name: 'glitch',    expr:  4, fx: 4 },
  { name: 'matrix',    expr:  0, fx: 5 },
  { name: 'spiral',    expr:  2, fx: 6 },
  { name: 'loading',   expr:  0, fx: 7 },
  { name: 'error',     expr: 30, fx: 8 },
  { name: 'derp',      expr:  9, fx: 9 },
  { name: 'smug',      expr: 17, fx: 0 },
  { name: 'cry',       expr: 24, fx: 12 },
  { name: 'laugh',     expr:  1, fx: 13 },
  { name: 'shocked',   expr: 30, fx: 14 },
  { name: 'dead',      expr:  0, fx: 15 },
  { name: 'galaxy',    expr: 34, fx: 16 },
  { name: 'heartbeat', expr: 32, fx: 17 },
  { name: 'fire',      expr: 33, fx: 18 },
  { name: 'hypno',     expr:  2, fx: 6 },
  { name: 'starfield', expr: 44, fx: 19 },
  { name: 'rgb glitch',expr:  5, fx: 20 },
];

function weightedPick(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < weights.length; i++) {
    if (r < weights[i]) return i;
    r -= weights[i];
  }
  return weights.length - 1;
}

export function rollDesign() {
  return {
    colorway: weightedPick(COLORWAYS.map((c) => c.weight)),
    shape: weightedPick(SHAPE_WEIGHT),
  };
}

export function smileForExpr(idx) {
  if (idx === 1 || idx === 38) return 0.8;
  if (idx === 20 || idx === 46) return 0.6;
  if (idx === 32) return 0.5;
  if (idx === 10) return 0.3;
  return 0;
}

export function targetForExpr(idx) {
  const e = EXPRS[idx] || EXPRS[0];
  return {
    gx: e.gx, gy: e.gy,
    blinkT: e.bl / 100, blinkB: (e.bl / 100) * 0.45,
    pupR: e.pr / 100, irX: e.ix / 100, irY: e.iy / 100,
    bwL: e.bwl, bwR: e.bwr, bwY: e.bwy,
    smile: smileForExpr(idx), colMix: 0, fx: 0, fxP: 0,
  };
}

// ---- Exact Starboy Eye Canvas Renderer (ported from ref/web/eyes.js) ----
const CX = 120, CY = 120, H = 240, IRIS_RX = 48, IRIS_RY = 56, EYE_TILT = 0.10;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const T = Math.trunc;
const rgbCss = ([r, g, b]) => `rgb(${r | 0},${g | 0},${b | 0})`;
const blendRgb = (A, B, t) => {
  t = clamp(t, 0, 1);
  return [Math.round(A[0] + (B[0] - A[0]) * t), Math.round(A[1] + (B[1] - A[1]) * t), Math.round(A[2] + (B[2] - A[2]) * t)];
};
const hueCss = (p) => `rgb(${128 + 127 * Math.sin(p) | 0},${128 + 127 * Math.sin(p + 2.094) | 0},${128 + 127 * Math.sin(p + 4.189) | 0})`;

const hline = (g, x, y, w, c) => { if (w <= 0) return; g.fillStyle = c; g.fillRect(x, y, w, 1); };
const circle = (g, x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x + 0.5, y + 0.5, r + 0.5, 0, Math.PI * 2); g.fill(); };
const tri = (g, x0, y0, x1, y1, x2, y2, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(x0 + 0.5, y0 + 0.5); g.lineTo(x1 + 0.5, y1 + 0.5); g.lineTo(x2 + 0.5, y2 + 0.5); g.closePath(); g.fill(); };

function ellSpan(cx, cy, rx, ry, ang, y) {
  if (rx < 0.5 || ry < 0.5) return null;
  const c = Math.cos(ang), s = Math.sin(ang), dy = y - cy;
  const irx = 1 / (rx * rx), iry = 1 / (ry * ry);
  const A = c * c * irx + s * s * iry, B = 2 * dy * c * s * (irx - iry);
  const C = dy * dy * (s * s * irx + c * c * iry) - 1, disc = B * B - 4 * A * C;
  if (disc <= 0) return null;
  const r = Math.sqrt(disc);
  return [cx + (-B - r) / (2 * A), cx + (-B + r) / (2 * A)];
}

const REPLACES_PUPIL = new Set([2, 3, 6, 7, 8, 15, 16, 18]);

function thickLine(g, x0, y0, x1, y1, w, c) {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
  if (len < 0.01) return;
  const nx = -dy / len * w * 0.5, ny = dx / len * w * 0.5;
  tri(g, T(x0 + nx), T(y0 + ny), T(x1 + nx), T(y1 + ny), T(x1 - nx), T(y1 - ny), c);
  tri(g, T(x0 + nx), T(y0 + ny), T(x1 - nx), T(y1 - ny), T(x0 - nx), T(y0 - ny), c);
  circle(g, T(x0), T(y0), T(w * 0.5), c); circle(g, T(x1), T(y1), T(w * 0.5), c);
}
function heart(g, x, y, r, c) {
  circle(g, x - T(r / 2), y - T(r / 4), T(r / 2) + 1, c);
  circle(g, x + T(r / 2), y - T(r / 4), T(r / 2) + 1, c);
  tri(g, x - r - 1, y - T(r / 8), x + r + 1, y - T(r / 8), x, y + r + 2, c);
}
function star(g, x, y, r, rot, c) {
  const ir = T(r * 45 / 100);
  for (let i = 0; i < 5; i++) {
    const a0 = rot - Math.PI / 2 + i * 2 * Math.PI / 5, a1 = a0 + Math.PI / 5, a2 = a0 + 2 * Math.PI / 5;
    tri(g, x, y, x + T(r * Math.cos(a0)), y + T(r * Math.sin(a0)), x + T(ir * Math.cos(a1)), y + T(ir * Math.sin(a1)), c);
    tri(g, x, y, x + T(ir * Math.cos(a1)), y + T(ir * Math.sin(a1)), x + T(r * Math.cos(a2)), y + T(r * Math.sin(a2)), c);
  }
}
const drop = (g, x, y, r, tip, c) => { circle(g, x, y, r, c); tri(g, x - r, y, x + r, y, x, y - tip, c); };
const diamond = (g, x, y, r, c) => { tri(g, x - r, y, x + r, y, x, y - r, c); tri(g, x - r, y, x + r, y, x, y + r, c); };

function drawFX(g, eye, cx, cy, F) {
  const p = eye.fxP, px = T(F.px), py = T(F.py), r = Math.max(4, T(F.rx * 0.42));
  switch (eye.fx) {
    case 2: heart(g, px, py, T(r * (1 + 0.15 * Math.max(0, Math.sin(p * 4)))), '#ff1431'); break;
    case 3: star(g, px, py, T(r * 115 / 100), p * 0.6 * F.side, '#ffce00'); break;
    case 6: {
      const maxR = T(Math.min(F.rx, F.ry) * 0.78), off = T((p * 10) % 12);
      for (let ring = maxR + 12; ring > 2; ring -= 6) {
        const rr = ring - off;
        if (rr < 2 || rr > maxR) continue;
        circle(g, cx, cy, rr, (T(ring / 6) % 2) ? F.pupCss : F.bodyCss);
      }
      break;
    }
    case 7: {
      const head = T(p * 8) % 8, dr = Math.max(3, T(F.rx * 0.09));
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 * F.side - Math.PI / 2, age = (head - i + 8) % 8;
        circle(g, cx + T(F.rx * 0.48 * Math.cos(a)), cy + T(F.ry * 0.48 * Math.sin(a)), dr, rgbCss(blendRgb(F.pupRgb, F.bodyRgb, age / 8)));
      }
      break;
    }
    case 8:
      if (T(p * 6) % 2 === 0) { g.fillStyle = F.pupCss; g.fillRect(px - T(r * 6 / 10), py - T(r * 6 / 10), T(r * 12 / 10), T(r * 12 / 10)); }
      break;
    case 10: {
      const SP = [[-0.35, -0.40], [0.30, -0.10], [-0.10, 0.45]];
      SP.forEach(([u, v], i) => diamond(g, cx + T(u * F.rx * F.side), cy + T(v * F.ry), 2 + T(3 * Math.abs(Math.sin(p * 0.8 + i * 2.1))), '#deffff'));
      break;
    }
    case 11:
      for (let i = 0; i < 3; i++) {
        const t = (p * 0.25 + i * 0.33) % 1, by = cy - T(F.ry) - 6 - T(t * 34);
        if (by >= 2) circle(g, cx - T(F.side * (8 - i * 8)), by, 2 + i, F.bodyCss);
      }
      break;
    case 12: {
      const t = (p * 0.8) % 1, ty = cy + T(F.ry * 0.55) + T(t * 46);
      if (ty < H - 6) drop(g, cx + T(F.side * F.rx * 0.45), ty, 5, 12, '#5aa2ff');
      break;
    }
    case 15: {
      const xr = T(Math.min(F.rx, F.ry) * 0.5), w = Math.max(5, xr * 0.45);
      thickLine(g, cx - xr, cy - xr, cx + xr, cy + xr, w, F.pupCss);
      thickLine(g, cx + xr, cy - xr, cx - xr, cy + xr, w, F.pupCss);
      break;
    }
    case 16: {
      const lim = Math.min(F.rx, F.ry) * 0.78;
      for (let i = 0; i < 14; i++) {
        const ang = p * (0.6 + 0.08 * i) * F.side + i * 2.4, rad = Math.min(lim, F.rx * (0.10 + 0.05 * i));
        circle(g, cx + T(rad * Math.cos(ang)), cy + T(rad * Math.sin(ang) * F.ry / F.rx), i % 4 === 0 ? 2 : 1, i % 3 === 0 ? '#ffffff' : F.pupCss);
      }
      break;
    }
    case 18: {
      const f1 = Math.sin(p * 9 + F.side), f2 = Math.sin(p * 11 - F.side), base = py + T(r / 3);
      drop(g, px, base, T(r * 80 / 100), T(r * (2.2 + 0.4 * f1)), '#ff0000');
      drop(g, px, base + T(r / 8), T(r * 55 / 100), T(r * (1.6 + 0.3 * f2)), '#ff8200');
      drop(g, px, base + T(r / 4), T(r * 30 / 100), r, '#ffff00');
      break;
    }
  }
}

const matCols = new Uint8Array(20);
const matChars = Array.from({ length: 20 }, () => 'A');
let matLast = 0;

function drawFXMatrix(g, now) {
  if (now - matLast > 80) {
    matLast = now;
    for (let c = 0; c < 20; c++) {
      if (matCols[c] > 0 || Math.random() < 0.2) {
        matCols[c] = matCols[c] < 15 ? matCols[c] + 1 : 0;
        matChars[c] = String.fromCharCode(65 + ((Math.random() * 26) | 0));
      }
    }
  }
  g.font = '700 10px monospace';
  for (let c = 0; c < 20; c++) {
    if (!matCols[c]) continue;
    g.fillStyle = '#00ff00';
    g.fillText(matChars[c], c * 12 + 2, matCols[c] * 16);
    if (matCols[c] > 1) {
      g.fillStyle = '#006400';
      g.fillText(String((c + matCols[c]) % 10), c * 12 + 2, (matCols[c] - 1) * 16);
    }
  }
}

function drawFXStarfield(g, sp) {
  let s = 0x57a2b019;
  for (let i = 0; i < 80; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const x = (((s >>> 16) & 0xff) + sp * 15) % 240;
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const y = (s >>> 16) & 0xff;
    const bright = 0.4 + 0.6 * Math.abs(Math.sin(sp + i));
    const gr = Math.round(bright * 127), bl = Math.round(bright * 255);
    circle(g, Math.floor(x) % 240, y % 240, i % 3 === 0 ? 2 : 1, `rgb(${gr},${gr},${bl})`);
  }
}

function drawOneEye(g, cx, cy, isLeft, eye, cfg, now) {
  const side = isLeft ? 1 : -1;
  const gx = clamp(eye.gx, -26, 26), gy = clamp(eye.gy, -18, 18);
  let rx = IRIS_RX * clamp(eye.irX, 0.5, 1.02), ry = IRIS_RY * clamp(eye.irY, 0.5, 1.2);
  if (eye.fx === 17) {
    const a = Math.max(0, Math.sin(eye.fxP * 3)), b = Math.max(0, Math.sin(eye.fxP * 3 - 0.7));
    const beat = a ** 12 + 0.6 * b ** 12;
    rx *= 1 + 0.06 * beat; ry *= 1 + 0.06 * beat;
  }
  const ex = cx + gx * 0.35, ey = cy + gy * 0.35, bodyAng = -side * EYE_TILT;
  const open = 1 - 0.94 * clamp(eye.blinkT, 0, 1), pivot = ey + ry * 0.45;
  const pd = PUPILS[cfg.shape] || PUPILS[1];
  const ps = clamp(eye.pupR, 0.4, 1.6);
  const prx = pd.rxF * rx * ps, pry = pd.round ? prx : pd.ryF * ry * ps;
  let pu = pd.u, pv = pd.v;
  if (eye.fx === 9) { pu = Math.min(0.62, pu + 0.30); pv -= 0.10; }
  const ppx = ex + side * pu * rx + gx * 0.65, ppy = ey + pv * ry + gy * 0.55, pupAng = side * pd.tilt;
  const drawPupil = !REPLACES_PUPIL.has(eye.fx);

  let bodyRgb = cfg.body;
  let bodyCss = eye.colMix > 0.5 ? rgbCss(eye.colOvr || bodyRgb) : rgbCss(blendRgb(bodyRgb, eye.colOvr || bodyRgb, eye.colMix));
  if (eye.fx === 1) bodyCss = hueCss(eye.fxP * 1.5 + (isLeft ? 0 : 0.6));
  if (eye.fx === 16) bodyCss = rgbCss(blendRgb(bodyRgb, [0, 0, 74], 0.8));
  const pupRgb = isLeft ? cfg.pupL : cfg.pupR;
  const pupCss = rgbCss(pupRgb);

  const top = pivot + (ey - ry - pivot) * open, bot = pivot + (ey + ry - pivot) * open;
  const bw = isLeft ? eye.bwL : eye.bwR;
  const cutDepth = Math.max(0, eye.bwY) * 1.6 + Math.max(0, bw) * 0.9;
  const cutSlope = Math.max(0, bw) * 0.025 * side, cutA = top + cutDepth - cutSlope * ex;
  const botCut = bot - Math.max(0, eye.blinkB - 0.45 * eye.blinkT) * ry * 1.4;
  const smile = clamp(eye.smile, 0, 1);
  const smileBase = bot - smile * ry * 0.45 * open, smileK = smile * ry * 0.45 * open / (1.69 * rx * rx);
  const y0 = Math.max(0, Math.floor(pivot + (ey - ry - 2 - pivot) * open));
  const y1 = Math.min(H - 1, Math.ceil(pivot + (ey + ry + 2 - pivot) * open));
  const glitchSeed = Math.floor(now / 90);

  for (let Y = y0; Y <= y1; Y++) {
    if (Y > botCut) break;
    const sy = pivot + (Y - pivot) / open;
    const b = ellSpan(ex, ey, rx, ry, bodyAng, sy);
    if (!b) continue;
    let [bx0, bx1] = b;
    if (cutDepth > 0.3 || cutSlope !== 0) {
      if (Math.abs(cutSlope) < 1e-4) { if (Y < cutA) continue; }
      else { const xl = (Y - cutA) / cutSlope; if (cutSlope > 0) bx1 = Math.min(bx1, xl); else bx0 = Math.max(bx0, xl); }
    }
    if (bx1 - bx0 < 0.5) continue;

    let shift = 0, swapC = false;
    if (eye.fx === 4) {
      let h = (Math.imul(T(Y / 7), 2654435761) ^ Math.imul(glitchSeed, 40503)) >>> 0;
      h = (h ^ (h >>> 13)) >>> 0;
      if ((h & 7) === 0) { shift = ((h >>> 4) % 17) - 8; swapC = ((h >>> 9) & 1) === 1; }
    }
    const rowBody = swapC ? pupCss : bodyCss, rowPup = swapC ? bodyCss : pupCss;
    const p = drawPupil ? ellSpan(ppx, ppy, prx, pry, pupAng, sy) : null;

    const seg = (a0, a1) => {
      if (a1 - a0 < 0.5) return;
      const i0 = Math.round(a0) + shift, i1 = Math.round(a1) + shift;
      if (eye.fx === 20) { hline(g, i0 - 3, Y, i1 - i0, '#ff0000'); hline(g, i0 + 3, Y, i1 - i0, '#00ffff'); }
      hline(g, i0, Y, i1 - i0, rowBody);
      if (!p) return;
      const q0 = Math.max(p[0], a0), q1 = Math.min(p[1], a1);
      if (q1 - q0 < 0.5) return;
      const j0 = Math.round(q0) + shift;
      hline(g, j0, Y, Math.max(1, Math.round(q1) + shift - j0), rowPup);
    };
    if (smileK > 1e-6 && Y > smileBase) {
      const h = Math.sqrt((Y - smileBase) / smileK);
      seg(bx0, Math.min(bx1, ex - h));
      seg(Math.max(bx0, ex + h), bx1);
    } else seg(bx0, bx1);
  }

  const F = { px: ppx, py: pivot + (ppy - pivot) * open, rx, ry: ry * open, side, bodyCss, pupCss, bodyRgb, pupRgb };
  if (eye.fx !== 0 && eye.fx !== 5 && eye.fx !== 19 && (open > 0.3 || eye.fx === 11)) {
    drawFX(g, eye, T(ex), T(pivot + (ey - pivot) * open), F);
  }
}

export function drawEyesPreview(g, cfg, eye, now) {
  g.fillStyle = '#000';
  g.fillRect(0, 0, 240, 240);
  if (eye.fx === 5) { drawFXMatrix(g, now); return; }
  if (eye.fx === 19) { drawFXStarfield(g, eye.fxP); return; }
  drawOneEye(g, CX - 52, CY, true, eye, cfg, now);
  drawOneEye(g, CX + 52, CY, false, eye, cfg, now);
}

// 240x240 Vinyl Now-Playing simulator preview matching firmware/src/vinyl.cpp
export function drawVinylPreview(ctx, coverCanvas, ringCanvas, accent, angleRad, textRgb = null) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 240, 240);

  let [ar, ag, ab] = accent;
  const mx = Math.max(ar, ag, ab);
  if (mx < 150) {
    if (mx === 0) [ar, ag, ab] = [210, 96, 82];
    else {
      const k = 150 / mx;
      [ar, ag, ab] = [Math.min(255, Math.round(ar * k)), Math.min(255, Math.round(ag * k)), Math.min(255, Math.round(ab * k))];
    }
  }
  const [tr, tg, tb] = textRgb || [Math.round(ar * 0.2), Math.round(ag * 0.16), Math.round(ab * 0.18)];
  const ribbonCss = `rgb(${ar},${ag},${ab})`;
  const rimCss = `rgb(${(ar * 0.35) | 0},${(ag * 0.35) | 0},${(ab * 0.35) | 0})`;
  const textCss = `rgb(${tr},${tg},${tb})`;

  // Outer rim + solid accent ribbon (r = 90..118) + crisp inner separator
  ctx.fillStyle = rimCss;
  ctx.beginPath(); ctx.arc(CX, CY, 119, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = ribbonCss;
  ctx.beginPath(); ctx.arc(CX, CY, 118, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = rimCss;
  ctx.beginPath(); ctx.arc(CX, CY, 90, 0, Math.PI * 2); ctx.fill();

  // Album cover disc rotating clockwise (r = 89)
  ctx.save();
  ctx.beginPath();
  ctx.arc(CX, CY, 89, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(CX, CY);
  ctx.rotate(angleRad);
  if (coverCanvas) {
    ctx.drawImage(coverCanvas, -90, -90, 180, 180);
  } else {
    ctx.fillStyle = `rgb(${(ar * 0.5) | 0},${(ag * 0.5) | 0},${(ab * 0.5) | 0})`;
    ctx.fillRect(-90, -90, 180, 180);
    ctx.fillStyle = `rgb(${(ar * 0.72) | 0},${(ag * 0.72) | 0},${(ab * 0.72) | 0})`;
    ctx.beginPath(); ctx.arc(0, 0, 54, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = textCss;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 89, -Math.PI / 2, -Math.PI / 2 + 0.45); ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  // Smaller center spindle hole matching the ribbon accent
  ctx.fillStyle = rimCss;
  ctx.beginPath(); ctx.arc(CX, CY, 8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = ribbonCss;
  ctx.beginPath(); ctx.arc(CX, CY, 7, 0, Math.PI * 2); ctx.fill();

  // Co-rotating sharp perimeter text spanning full ribbon height (r = 93..115)
  if (ringCanvas) {
    const rCtx = ringCanvas.getContext('2d');
    const data = rCtx.getImageData(0, 0, 1024, 24).data;
    const shift = Math.round(angleRad * (1024 / (Math.PI * 2))) & 1023;
    ctx.fillStyle = textCss;
    for (let v = 0; v < 24; v++) {
      const rA = 115 - v * 0.92;
      const rB = rA - 0.46;
      for (let u = 0; u < 1024; u += 1) {
        if (data[(v * 1024 + u) * 4 + 3] < 120) continue;
        const idx = (u + shift) & 1023;
        const a = (2 * Math.PI * (idx + 0.5)) / 1024;
        const sa = Math.sin(a), ca = Math.cos(a);
        ctx.fillRect(Math.round(CX + rA * sa), Math.round(CY - rA * ca), 1, 1);
        ctx.fillRect(Math.round(CX + rB * sa), Math.round(CY - rB * ca), 1, 1);
      }
    }
  }
}
