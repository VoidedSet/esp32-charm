// Perceptual RGB -> CIE Lab color naming + custom harmonious palette generator.
// Pure ES module (no DOM) so it can be unit-tested in Node.

const NAMED_COLORS = [
  // Neutrals & whites/blacks
  ['obsidian',      [10, 10, 14]],
  ['charcoal',      [38, 40, 48]],
  ['slate',         [92, 98, 114]],
  ['silver',        [186, 192, 206]],
  ['pearl',         [232, 234, 244]],
  ['ivory',         [249, 244, 228]],
  ['snow',          [252, 252, 255]],

  // Reds & pinks
  ['crimson',       [192, 16, 36]],
  ['cherry',        [235, 24, 52]],
  ['gumball',       [242, 24, 24]],
  ['scarlet',       [245, 56, 34]],
  ['ruby',          [174, 0, 32]],
  ['coral',         [249, 88, 62]],
  ['watermelon',    [250, 74, 114]],
  ['bubblegum',     [252, 116, 204]],
  ['cotton candy',  [255, 178, 214]],
  ['blush',         [250, 198, 208]],
  ['rosewood',      [152, 48, 72]],
  ['grapefruit',    [246, 117, 159]],
  ['magenta',       [222, 16, 212]],
  ['orchid',        [244, 164, 250]],
  ['raspberry',     [184, 14, 128]],

  // Oranges & yellows
  ['terracotta',    [204, 98, 86]],
  ['tangerine',     [249, 159, 5]],
  ['apricot',       [252, 186, 122]],
  ['peach',         [255, 208, 172]],
  ['amber',         [240, 134, 12]],
  ['marigold',      [252, 186, 22]],
  ['honey',         [235, 188, 42]],
  ['butter',        [246, 229, 165]],
  ['canary',        [250, 232, 28]],
  ['lemonade',      [249, 255, 178]],
  ['citrus',        [242, 248, 34]],

  // Greens
  ['lime',          [166, 246, 28]],
  ['blacklight',    [172, 248, 24]],
  ['electric lime', [196, 244, 29]],
  ['pistachio',     [199, 251, 166]],
  ['matcha',        [146, 204, 98]],
  ['moss',          [94, 118, 42]],
  ['olive',         [130, 152, 64]],
  ['clover',        [89, 191, 5]],
  ['emerald',       [20, 218, 112]],
  ['fern',          [14, 152, 68]],
  ['forest',        [26, 108, 56]],
  ['mint',          [148, 248, 198]],
  ['seafoam',       [111, 245, 208]],
  ['jade',          [24, 168, 128]],

  // Cyans & blues
  ['lagoon',        [36, 224, 202]],
  ['turquoise',     [32, 214, 228]],
  ['cyan',          [18, 234, 252]],
  ['glacier',       [162, 236, 252]],
  ['skyline',       [18, 172, 250]],
  ['cerulean',      [34, 138, 238]],
  ['azure',         [16, 122, 248]],
  ['cobalt',        [28, 78, 232]],
  ['deepsea',       [12, 88, 172]],
  ['navy',          [18, 42, 118]],
  ['chambray',      [108, 146, 248]],
  ['periwinkle',    [146, 162, 252]],
  ['iceberg',       [186, 218, 252]],

  // Purples & violets
  ['indigo',        [74, 42, 236]],
  ['electric violet', [122, 18, 255]],
  ['ultraviolet',   [114, 34, 244]],
  ['grape',         [136, 22, 242]],
  ['amethyst',      [194, 42, 232]],
  ['lilac',         [196, 148, 244]],
  ['lavender',      [225, 191, 225]],
  ['plum',          [116, 26, 118]],
  ['wine',          [104, 18, 52]],

  // Earthy / warm browns
  ['cocoa',         [104, 66, 46]],
  ['sandcastle',    [194, 148, 92]],
  ['espresso',      [64, 42, 32]],
];

function srgbToLab([r8, g8, b8]) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const r = lin(r8), g = lin(g8), b = lin(b8);
  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const y = (r * 0.2126729 + g * 0.7151522 + b * 0.0721750);
  const z = (r * 0.0193339 + g * 0.1191920 + b * 0.9503041) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const LAB_TABLE = NAMED_COLORS.map(([name, rgb]) => ({ name, lab: srgbToLab(rgb) }));

export function nameColor(rgb) {
  const [L, a, b] = srgbToLab(rgb);
  let best = LAB_TABLE[0].name;
  let bestDist = Infinity;
  for (let i = 0; i < LAB_TABLE.length; i++) {
    const [L2, a2, b2] = LAB_TABLE[i].lab;
    const dL = L - L2, da = a - a2, db = b - b2;
    const d2 = dL * dL + da * da + db * db;
    if (d2 < bestDist) {
      bestDist = d2;
      best = LAB_TABLE[i].name;
    }
  }
  return best;
}

export function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = ((h % 360) + 360) % 360 / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

export function randomHarmoniousPair(rng = Math.random) {
  const h1 = rng() * 360;
  const s1 = 0.72 + rng() * 0.26;
  const l1 = 0.46 + rng() * 0.16;
  const body = hslToRgb(h1, s1, l1);

  const offsets = [150, 180, 210, 38, -38];
  const off = offsets[Math.floor(rng() * offsets.length)];
  const h2 = (h1 + off + 360) % 360;
  const s2 = 0.65 + rng() * 0.30;
  const l2 = l1 > 0.56 ? (0.18 + rng() * 0.18) : (0.72 + rng() * 0.18);
  const pupil = rng() < 0.12 ? [248, 248, 252] : (rng() < 0.08 ? [12, 12, 16] : hslToRgb(h2, s2, l2));
  return { body, pupil };
}
