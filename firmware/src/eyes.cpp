#include "eyes.h"

// Replicated from starboy-diy (nadellasripad11/starboy-diy) with sensor code stripped.

const Colorway COLORWAYS[COLORWAY_COUNT] = {
  { "tangerine",    0xF99F05, 0x6E6123, 0x6E6123, 10 },
  { "pistachio",    0xC7FBA6, 0x5E6E06, 0x5E6E06, 10 },
  { "fern",         0x039442, 0x71FF6F, 0x71FF6F, 10 },
  { "lagoon",       0x6FF5D0, 0x106E54, 0x106E54, 10 },
  { "deepsea",      0x0059A3, 0x0095FF, 0x0095FF, 10 },
  { "cricket",      0x42DE86, 0x436A16, 0x436A16, 10 },
  { "chambray",     0x6C92F8, 0x102A6E, 0x102A6E, 10 },
  { "orchid",       0xF8AFFB, 0xF006B4, 0xF006B4, 10 },
  { "raspberry",    0xA10180, 0xFC609C, 0xFC609C, 10 },
  { "grapefruit",   0xF6759F, 0x56031F, 0x56031F, 10 },
  { "ruby",         0xAE0002, 0xFF5252, 0xFF5252, 10 },
  { "slate",        0x645252, 0xA4A4A4, 0xA4A4A4, 10 },
  { "fuchsia",      0xDD06CB, 0x7B1612, 0x7B1612, 10 },
  { "violet",       0x7260E6, 0x622058, 0x622058, 10 },
  { "firetruck",    0xF20F07, 0xFFFFFF, 0xFFFFFF,  8 },
  { "clover",       0x59BF05, 0xFFFFFF, 0xFFFFFF,  8 },
  { "skyline",      0x05A8F9, 0xFCEEEE, 0xFCEEEE,  8 },
  { "midnight",     0x4028FF, 0xEBFFFC, 0xEBFFFC,  8 },
  { "confetti",     0xF442E7, 0xFFFFFF, 0xFFFFFF,  8 },
  { "frost",        0xFBFBFB, 0x167B61, 0x167B61,  9 },
  { "redeye",       0xFFFFFF, 0xFF0000, 0xFF0000,  9 },
  { "cloud",        0xFFFFFF, 0x5A79F3, 0x5A79F3,  9 },
  { "yogurt",       0xFFECE0, 0xCE0959, 0xCE0959,  9 },
  { "apricot",      0xFDFBE2, 0xF76E5D, 0xF76E5D,  9 },
  { "sunbeam",      0xE0F4FB, 0xDE9109, 0xDE9109,  9 },
  { "porcelain",    0xFCD9CF, 0x070571, 0x070571,  9 },
  { "lavender",     0xE1BFE1, 0x2722DB, 0x2722DB,  9 },
  { "lemonade",     0xF9FFB2, 0xCA00CA, 0xCA00CA,  9 },
  { "mojito",       0xEAFCC5, 0x09B6CE, 0x09B6CE,  9 },
  { "butter",       0xF6E5A5, 0x0D73F7, 0x0D73F7,  9 },
  { "peppermint",   0x9CFBD5, 0x790C05, 0x790C05,  9 },
  { "beetle",       0xC3110E, 0x000000, 0x000000,  7 },
  { "olive",        0x8BD67C, 0x230606, 0x230606,  7 },
  { "abyss",        0x0F7BA9, 0x000000, 0x000000,  7 },
  { "amethyst",     0xE202E8, 0x0A0A0A, 0x0A0A0A,  7 },
  { "classic",      0xFFFFFF, 0x000000, 0x000000,  7 },
  { "coral",        0xF95320, 0x044A5F, 0x044A5F,  3 },
  { "halloween",    0xE87102, 0x55FC6E, 0x55FC6E,  3 },
  { "citrus",       0xF6FD21, 0x1C9DE3, 0x1C9DE3,  3 },
  { "radioactive",  0xE9F905, 0x360342, 0x360342,  3 },
  { "electric",     0xC4F41D, 0x530AEC, 0x530AEC,  3 },
  { "neon",         0x95F124, 0xF50DCF, 0xF50DCF,  3 },
  { "parrot",       0x55F927, 0x9F7717, 0x9F7717,  3 },
  { "venus",        0x15F817, 0x5E045E, 0x5E045E,  3 },
  { "emerald",      0x14DA70, 0x3516AF, 0x3516AF,  3 },
  { "dusk",         0xAE2400, 0xF855FC, 0xF855FC,  3 },
  { "bluebird",     0x15ABF8, 0x5E2304, 0x5E2304,  3 },
  { "disco",        0x024BDE, 0xFB4CC3, 0xFB4CC3,  3 },
  { "starlight",    0x7B43F5, 0xF6BD49, 0xF6BD49,  3 },
  { "radar",        0x126487, 0x2EE605, 0x2EE605,  3 },
  { "papaya",       0x84FB8E, 0xF64982, 0xF64982,  3 },
  { "uv",           0x6922F0, 0xA3F410, 0xA3F410,  3 },
  { "bubblewrap",   0xF474DC, 0xE8FCA6, 0xE8FCA6,  3 },
  { "grape",        0x7202FC, 0xFDB0CE, 0xFDB0CE,  3 },
  { "firefly",      0x7768FE, 0x55FC87, 0x55FC87,  3 },
  { "magenta",      0xD602E8, 0xFBF823, 0xFBF823,  3 },
  { "forest",       0x1E6935, 0xFC7AC0, 0xFC7AC0,  3 },
  { "tropic",       0x018335, 0x23FAFB, 0x23FAFB,  3 },
  { "alien",        0xF40DF8, 0x19F515, 0x19F515,  3 },
  { "wintergreen",  0x9CFBCE, 0x790572, 0x790572,  3 },
  { "arcade",       0xFA486F, 0x92FABE, 0x92FABE,  3 },
  { "harbor",       0x14ABD6, 0xEEFA24, 0xEEFA24,  3 },
  { "snowcone",     0xC206AD, 0x49F6D9, 0x49F6D9,  3 },
  { "alarm",        0xFD0C0D, 0x2905E6, 0x2905E6,  3 },
  { "heatwave",     0x994400, 0x00EEFF, 0x00EEFF,  3 },
  { "bruise",       0xB60080, 0x429EFB, 0x429EFB,  3 },
  { "iceberg",      0x71FEAE, 0x5598FC, 0x5598FC,  3 },
  { "pitaya",       0xB60053, 0xCFFA0F, 0xCFFA0F,  3 },
  { "rosehip",      0xB6003C, 0x05E605, 0x05E605,  3 },
  { "beet",         0xC5013C, 0x09CE93, 0x09CE93,  3 },
  { "wax",          0x973849, 0xF7FBBC, 0xF7FBBC,  3 },
  { "pixel",        0x737373, 0x09E151, 0x09E151,  3 },
  { "chime",        0xBEBEBE, 0xE42D06, 0xE42D06,  3 },
  { "letter",       0xBE6A6A, 0x76D8EB, 0x76D8EB,  5 },
  { "terracotta",   0xCC6262, 0x3E4002, 0x3E4002,  5 },
  { "fruitpunch",   0xF6826C, 0x95059B, 0x95059B,  5 },
  { "duckpond",     0x7B8401, 0x0737A7, 0x0737A7,  5 },
  { "ketchup",      0x60A611, 0xB4040F, 0xB4040F,  5 },
  { "honey",        0x509156, 0xF4C524, 0xF4C524,  5 },
  { "mermaid",      0x02B0B6, 0x7923FB, 0x7923FB,  5 },
  { "sandcastle",   0xB8804A, 0xF7F574, 0xF7F574,  5 },
  { "balloon",      0x7DB5F4, 0xC10787, 0xC10787,  5 },
  { "swamp",        0xA7AFF6, 0x837605, 0x837605,  5 },
  { "dustbunny",    0xEC75F6, 0x564803, 0x564803,  5 },
  { "sakura",       0xFCB7F2, 0x069A1E, 0x069A1E,  5 },
  { "riverbank",    0xFCB7C3, 0x068F9A, 0x068F9A,  5 },
  { "tv",           0x666666, 0x000000, 0xFFFFFF,  2 },
  { "pencil",       0x666666, 0xFFEDED, 0x000000,  2 },
  { "pinwheel",     0xB60207, 0xD2F9F9, 0x60D105,  2 },
  { "argyle",       0xB865A8, 0x76D8EB, 0x8F1716,  2 },
  { "carp",         0xFE6873, 0x0A0A0A, 0xD0F910,  2 },
  { "pearl",        0xD1D9FA, 0xC11207, 0xD20ADF,  2 },
  { "traffic",      0x34F7FD, 0x038C03, 0xF91024,  2 },
  { "wasp",         0xFDCB21, 0x0A0A0A, 0xD10566,  2 },
  { "pond",         0xD1F63B, 0x10812B, 0x0F91F4,  2 },
  { "movie",        0xEAF66E, 0xBB240A, 0x0964E7,  2 },
  { "tricolor",     0xF6EAB9, 0x177E39, 0x2722DB,  2 },
  { "parasol",      0xE7E3E9, 0xF65F28, 0x4F6BF8,  2 },
  { "gelato",       0xE4F4E2, 0x4A0A99, 0xDB8405,  2 },
  { "triple",       0x87493B, 0xEB76DD, 0xB7ABF3,  2 },
};

const char* const SHAPE_NAMES[4] = { "dot", "circle", "cat", "acorn" };
const uint8_t SHAPE_WEIGHT[4]    = { 10, 40, 30, 20 };

const PupilDef PUPILS[4] = {
  { 0.50f, 0.00f, 0.11f, 0.00f, 0.00f, true  },  // dot
  { 0.33f, 0.03f, 0.50f, 0.00f, 0.00f, true  },  // circle
  { 0.36f, 0.00f, 0.21f, 0.66f, 0.14f, false },  // cat
  { 0.19f, 0.24f, 0.50f, 0.92f, 0.06f, false },  // acorn
};

const ExprDef EXPR[EXPR_COUNT] = {
// gx  gy  bl  pr  ix  iy  bwL  bwR bwY
 {  0,  0,  0,100,100,100,   0,   0,  0 }, // 00 neutral
 {  0, -2,  8,110,100, 90,  -3,  -3, -2 }, // 01 happy
 {  2, -3,  0,115,100,100,   2,   2, -4 }, // 02 curious
 {  0,  3, 30, 90,100, 85,   0,   0,  3 }, // 03 bored
 {  0,  0,  0,125,105,105,   5,   5, -3 }, // 04 startled/alert
 { -4,  0, 15, 85,100, 90,  -2,   2,  1 }, // 05 suspicious
 {  0,  0, 50, 85,100, 85,   8,   8,  2 }, // 06 annoyed
 {  0,  0, 60, 75,100, 80,  14,  14,  4 }, // 07 angry
 {  0,  0, 70, 65,100, 75,  20,  20,  6 }, // 08 rage
 {  0,  0, 40, 90,110, 80,   4,   4,  0 }, // 09 squinting
 {  0, -1, 20,100,100, 95,  -1,  -1, -1 }, // 10 content/peaceful
 {  3,  2,  0,100,100,100,   0,   0,  0 }, // 11 glance right
 { -3,  2,  0,100,100,100,   0,   0,  0 }, // 12 glance left
 {  0, -4,  0,100,100,100,   0,   0,  0 }, // 13 look up
 {  0,  4,  5, 95,100, 97,   0,   0,  0 }, // 14 look down
 {  0,  0, 90, 90,100, 90,   0,   0,  3 }, // 15 nearly closed
 {  0,  0,100, 90,100, 90,   0,   0,  3 }, // 16 fully closed
 {  2, -2,  0,120,110,100,   3,   0, -2 }, // 17 smug R
 { -2, -2,  0,120,110,100,   0,   3, -2 }, // 18 smug L
 {  0,  0, 35, 70, 90,120,   6,   6,  2 }, // 19 tired squint
 {  0, -1, 10,130,105, 90,  -2,  -2, -3 }, // 20 excited
 { -3, -1,  0, 70, 85,110,   3,  -1,  0 }, // 21 shifty L
 {  3, -1,  0, 70, 85,110,  -1,   3,  0 }, // 22 shifty R
 {  0,  0, 45, 60,100,120,  12,  12,  5 }, // 23 squint hard
 {  0,  2, 55, 95,100, 80,   0,   0,  4 }, // 24 drowsy
 {  0,  3, 70, 90,100, 75,   0,   0,  5 }, // 25 very drowsy
 {  0,  0, 15, 95, 95, 95,  -2,  -2, -1 }, // 26 gentle/soft
 {  0, -3,  5,105,100,105,  -1,  -1, -4 }, // 27 wondering
 {  0,  0, 30, 80, 90, 90,  10,  10,  3 }, // 28 unamused
 {  1, -1, 10,110,100,100,   2,  -2, -2 }, // 29 playful
 {  0,  0,  0,140,110,100,  -3,  -3, -5 }, // 30 shocked wide
 {  0,  0, 10, 60, 85,115,   5,   5,  0 }, // 31 narrow suspicious
 {  0, -1, 25,105,100, 92,  -1,  -1,  0 }, // 32 relaxed happy
 {  0,  1, 40, 85,100, 88,   7,   7,  2 }, // 33 mildly irritated
 {  0,  0,  0,100,115,115,   0,   0, -1 }, // 34 round cute
 {  5,  0,  0,100, 70,120,   0,   0,  0 }, // 35 extreme look R
 { -5,  0,  0,100, 70,120,   0,   0,  0 }, // 36 extreme look L
 {  0,  0, 50, 50, 80,130,  10,  10,  4 }, // 37 slit/cat eyes
 {  0, -2, 20,115,105, 95,   0,   0, -3 }, // 38 warm happy
 {  0,  0, 65, 70, 95, 90,  15,  15,  6 }, // 39 seething
 {  2,  2, 20, 90,100, 95,   1,   0,  1 }, // 40 glance relax R
 { -2,  2, 20, 90,100, 95,   0,   1,  1 }, // 41 glance relax L
 {  0,  0, 10,125,110,105,  -4,  -4, -4 }, // 42 wide surprised
 {  0,  0, 80, 85,100, 82,   0,   0,  6 }, // 43 barely open
 {  0,  0,100, 90,100, 85,   0,   0,  4 }, // 44 dreaming sleep
 {  0, -1,  5,100,105,105,   0,   0, -2 }, // 45 just woke
 {  0, -2,  0,100,110, 95,  -1,  -1, -2 }, // 46 bright cheerful
 {  4, -4,  0,110,100,100,   0,   0, -1 }, // 47 noticing R
 { -4, -4,  0,110,100,100,   0,   0, -1 }, // 48 noticing L
 {  0,  0, 55, 55, 70,150,  12,  12,  6 }, // 49 horizontal slit angry
};

const char* const EXPR_NAMES[EXPR_COUNT] = {
  "neutral", "happy", "curious", "bored", "alert", "suspicious", "annoyed", "angry", "rage", "squinting",
  "content", "glance R", "glance L", "look up", "look down", "nearly closed", "closed", "smug R", "smug L", "tired squint",
  "excited", "shifty L", "shifty R", "squint hard", "drowsy", "very drowsy", "gentle", "wondering", "unamused", "playful",
  "shocked wide", "narrow", "relaxed", "irritated", "round cute", "extreme R", "extreme L", "slit", "warm happy", "seething",
  "relax R", "relax L", "surprised", "barely open", "dreaming", "just woke", "cheerful", "notice R", "notice L", "slit angry"
};

const char* const RARE_NAMES[RARE_COUNT] = {
  "rainbow", "hearts", "stars", "glitch", "matrix", "spiral", "loading", "error", "derp", "smug",
  "cry", "laugh", "shocked", "dead", "galaxy", "heartbeat", "fire", "hypno", "starfield", "rgb glitch"
};

// ---- Geometry ----
static constexpr int   EYE_L_X  = CX - 52;
static constexpr int   EYE_R_X  = CX + 52;
static constexpr int   EYE_Y    = CY;
static constexpr float IRIS_RX  = 48.0f;
static constexpr float IRIS_RY  = 56.0f;
static constexpr float EYE_TILT = 0.10f;
static constexpr float PI_F     = 3.14159265f;

// Energy scaling for auto idle/doze/sleep timers (0=calm, 1=normal, 2=lively/no-sleep)
static const uint32_t DOZE_MS[3]  = { 18000UL, 25000UL, 0UL };
static const uint32_t SLEEP_MS[3] = { 45000UL, 75000UL, 0UL };
static const uint32_t RARE_MS[3]  = { 120000UL, 90000UL, 45000UL };
static const float    TEMPO[3]    = { 1.35f, 1.0f, 0.70f };

static inline float lerpF(float a, float b, float t) { return a + (b - a) * t; }
static inline float easeInOut(float t) {
  t = clampf(t, 0.0f, 1.0f);
  return t < 0.5f ? 2.0f * t * t : -1.0f + (4.0f - 2.0f * t) * t;
}
static inline void setRgbBytes(uint8_t dst[3], uint32_t c) {
  dst[0] = (uint8_t)((c >> 16) & 0xFF);
  dst[1] = (uint8_t)((c >> 8) & 0xFF);
  dst[2] = (uint8_t)(c & 0xFF);
}

void rollDesign(uint32_t seed, CharmConfig& cfg, uint8_t* outColorway) {
  uint32_t s = seed ? seed : 0xDEADBEEFu;
  auto nextRnd = [&](uint16_t n) -> uint16_t {
    s = s * 1664525u + 1013904223u;
    return (uint16_t)((s >> 8) % n);
  };
  uint16_t total = 0;
  for (int i = 0; i < COLORWAY_COUNT; i++) total += COLORWAYS[i].weight;
  uint16_t pick = nextRnd(total);
  uint8_t cwIdx = COLORWAY_COUNT - 1;
  for (int i = 0; i < COLORWAY_COUNT; i++) {
    if (pick < COLORWAYS[i].weight) { cwIdx = (uint8_t)i; break; }
    pick -= COLORWAYS[i].weight;
  }
  pick = nextRnd(100);
  uint8_t sh = SHAPE_ACORN;
  for (int i = 0; i < 4; i++) {
    if (pick < SHAPE_WEIGHT[i]) { sh = (uint8_t)i; break; }
    pick -= SHAPE_WEIGHT[i];
  }
  const Colorway& cw = COLORWAYS[cwIdx];
  cfg.shape = sh;
  setRgbBytes(cfg.body, cw.body);
  setRgbBytes(cfg.pupL, cw.pupL);
  setRgbBytes(cfg.pupR, cw.pupR);
  if (outColorway) *outColorway = cwIdx;
}

static bool ellSpan(float cx, float cy, float rx, float ry, float ang, float y, float& x0, float& x1) {
  if (rx < 0.5f || ry < 0.5f) return false;
  float c = cosf(ang), s = sinf(ang), dy = y - cy;
  float irx = 1.0f / (rx * rx), iry = 1.0f / (ry * ry);
  float A = c * c * irx + s * s * iry;
  float B = 2.0f * dy * c * s * (irx - iry);
  float C = dy * dy * (s * s * irx + c * c * iry) - 1.0f;
  float disc = B * B - 4.0f * A * C;
  if (disc <= 0) return false;
  float r = sqrtf(disc);
  x0 = cx + (-B - r) / (2.0f * A);
  x1 = cx + (-B + r) / (2.0f * A);
  return true;
}

static bool fxReplacesPupil(uint8_t fx) {
  return fx == 2 || fx == 3 || fx == 6 || fx == 7 || fx == 8 ||
         fx == 15 || fx == 16 || fx == 18;
}

void EyeEngine::begin(FrameBuf* fb, const CharmConfig& cfg, uint32_t now, uint32_t seed) {
  fb_ = fb;
  now_ = now;
  setSeed(seed);
  setConfig(cfg);
  memset(&eye_, 0, sizeof(eye_));
  eye_.pupR = 1.0f; eye_.irX = 1.0f; eye_.irY = 1.0f;
  eyeT_ = eye_;
  setTarget(45);   // "just woke up" expression to start
  curState_ = S_IDLE;
  stateMs_ = now;
  lastInteract_ = now;
  lastBlink_ = now;
  nextBlink_ = 2000 + rnd(2500);
  lastSaccade_ = now;
  nextSaccade_ = 1200 + rnd(1500);
  idleSubMs_ = now;
  nextGazeShift_ = 3000 + rnd(3000);
  lastRareCheck_ = now;
}

void EyeEngine::setConfig(const CharmConfig& c) {
  const bool expressionChanged = c.expr != cfg_.expr;
  cfg_ = c;
  if (cfg_.shape > 3) cfg_.shape = SHAPE_CIRCLE;
  if (cfg_.energy > 2) cfg_.energy = 1;
  cBody_ = fb_->rgb(cfg_.body[0], cfg_.body[1], cfg_.body[2]);
  cPupL_ = fb_->rgb(cfg_.pupL[0], cfg_.pupL[1], cfg_.pupL[2]);
  cPupR_ = fb_->rgb(cfg_.pupR[0], cfg_.pupR[1], cfg_.pupR[2]);
  if (expressionChanged && !waitingForSetup_ && curState_ != S_INTRO_WAKEUP) {
    resumeIdle(0);
  }
}

void EyeEngine::setImuTilt(float tx, float ty) {
  imuGx_ = clampf(tx, -1.0f, 1.0f) * 20.0f;
  imuGy_ = clampf(ty, -1.0f, 1.0f) * 13.0f;
}

void EyeEngine::addImuImpulse(float ix, float iy) {
  sloshVx_ = clampf(sloshVx_ + ix, -180.0f, 180.0f);
  sloshVy_ = clampf(sloshVy_ + iy, -140.0f, 140.0f);
}

void EyeEngine::setTarget(uint8_t idx) {
  if (idx >= EXPR_COUNT) idx = 0;
  const ExprDef& e = EXPR[idx];
  eyeT_.gx = e.gx;
  eyeT_.gy = e.gy;
  eyeT_.blinkT = e.bl / 100.0f;
  eyeT_.blinkB = eyeT_.blinkT * 0.45f;
  eyeT_.pupR = e.pr / 100.0f;
  eyeT_.irX = e.ix / 100.0f;
  eyeT_.irY = e.iy / 100.0f;
  eyeT_.bwL = e.bwl;
  eyeT_.bwR = e.bwr;
  eyeT_.bwY = e.bwy;
  eyeT_.colMix = 0;
  eyeT_.fx = 0;
  baseGx_ = eyeT_.gx;
  baseGy_ = eyeT_.gy;
  switch (idx) {
    case 1: case 38: eyeT_.smile = 0.8f; break;
    case 20: case 46: eyeT_.smile = 0.6f; break;
    case 32:          eyeT_.smile = 0.5f; break;
    case 10:          eyeT_.smile = 0.3f; break;
    default:          eyeT_.smile = 0.0f; break;
  }
}

void EyeEngine::setState(StarState s) {
  curState_ = s;
  stateMs_ = now_;
  rarePhase_ = 0;
  blinking_ = false;
  eyeT_.fx = 0;
  eyeT_.fxP = 0;
  if (s == S_SLEEP) setTarget(16);
}

void EyeEngine::resumeIdle(uint8_t autoExpression) {
  setState(S_IDLE);
  poseId_ = chainId_ = EXPR_AUTO;
  dozeLevel_ = 0;
  noddedOff_ = false;
  lastInteract_ = idleSubMs_ = lastSaccade_ = lastBlink_ = now_;
  nextBlink_ = 1300 + rnd(2000);
  setTarget(cfg_.expr == EXPR_AUTO ? autoExpression : cfg_.expr);
}

void EyeEngine::pose(uint8_t id, uint32_t holdMs, uint8_t chainId, uint32_t chainHold) {
  if (waitingForSetup_ || id >= EXPR_COUNT) return;
  resumeIdle(0);
  if (!holdMs) return;
  poseId_ = id;
  poseUntil_ = now_ + holdMs;
  chainId_ = chainHold && chainId < EXPR_COUNT ? chainId : EXPR_AUTO;
  chainHold_ = chainHold;
  setTarget(id);
}

void EyeEngine::triggerRare(uint8_t rareIdx) {
  if (waitingForSetup_ || rareIdx >= RARE_COUNT) return;
  resumeIdle(0);
  lastRarePick_ = rareIdx;
  lastRareCheck_ = now_;
  // Replaying the same effect starts a fresh lifetime.
  setState((StarState)(S_RARE_RAINBOW + rareIdx));
  setupRareTarget(curState_);
}

void EyeEngine::startIntroWakeup() {
  waitingForSetup_ = false;
  lastInteract_ = now_;
  dozeLevel_ = 0;
  poseId_ = EXPR_AUTO;
  chainId_ = EXPR_AUTO;
  setState(S_INTRO_WAKEUP);
  setTarget(16); // start from closed eyes
  eye_.blinkT = 1.0f;
  eye_.blinkB = 0.45f;
}

void EyeEngine::startWaitingForSetup() {
  waitingForSetup_ = true;
  lastInteract_ = now_;
  dozeLevel_ = 1.0f;
  poseId_ = EXPR_AUTO;
  chainId_ = EXPR_AUTO;
  setState(S_SLEEP);
  setTarget(16);
  eye_.blinkT = 1.0f;
  eye_.blinkB = 0.45f;
}

void EyeEngine::poke() {
  if (waitingForSetup_) return;
  lastInteract_ = now_;
  dozeLevel_ = 0;
  if (dozing() || sleeping()) resumeIdle(45);
}

void EyeEngine::react(Reaction r) {
  // Background notifications should not cut off the first wake sequence.
  if (curState_ == S_INTRO_WAKEUP && r != R_WAKE &&
      now_ - stateMs_ < 4500) return;
  switch (r) {
    case R_CONNECT:     pose(2, 750, 46, 1500); break;
    case R_DISCONNECT:  pose(14, 1200, 26, 1000); break;
    case R_WAKE:        pose(45, 900, 46, 1200); break;
    case R_MUSIC_START: pose(20, 1400); break;
    case R_MUSIC_STOP:  pose(38, 1200, 10, 1000); break;
  }
}

void EyeEngine::checkRare() {
  if (now_ - lastRareCheck_ < RARE_MS[cfg_.energy]) return;
  lastRareCheck_ = now_;
  if (rnd(100) >= 40) return;
  uint8_t pick = (uint8_t)rnd(lastRarePick_ < RARE_COUNT ? RARE_COUNT - 1 : RARE_COUNT);
  if (lastRarePick_ < RARE_COUNT && pick >= lastRarePick_) pick++;
  triggerRare(pick);
}

void EyeEngine::setupRareTarget(StarState s) {
  switch (s) {
    case S_RARE_RAINBOW:   setTarget(46); eyeT_.fx = 1; break;
    case S_RARE_HEARTS:    setTarget(32); eyeT_.fx = 2; break;
    case S_RARE_STARS:     setTarget(42); eyeT_.fx = 3; break;
    case S_RARE_GLITCH:    setTarget(4);  eyeT_.fx = 4; break;
    case S_RARE_MATRIX:    setTarget(0);  eyeT_.fx = 5; break;
    case S_RARE_SPIRAL:    setTarget(2);  eyeT_.fx = 6; break;
    case S_RARE_LOADING:   setTarget(0);  eyeT_.fx = 7; break;
    case S_RARE_ERROR:     setTarget(30); eyeT_.fx = 8; break;
    case S_RARE_DERP:      setTarget(9);  eyeT_.fx = 9; break;
    case S_RARE_SMUG:      setTarget(17); eyeT_.fx = 0; break;
    case S_RARE_CRY:       setTarget(24); eyeT_.fx = 12; break;
    case S_RARE_LAUGH:
      setTarget(1); eyeT_.fx = 13; eyeT_.smile = 1.0f;
      eyeT_.gy = sinf(rarePhase_ * 6.0f) * 3.0f;
      break;
    case S_RARE_SHOCKED:   setTarget(30); eyeT_.fx = 14; eyeT_.pupR = 0.45f; break;
    case S_RARE_DEAD:      setTarget(0);  eyeT_.fx = 15; break;
    case S_RARE_GALAXY:    setTarget(34); eyeT_.fx = 16; break;
    case S_RARE_HEARTBEAT: setTarget(32); eyeT_.fx = 17; break;
    case S_RARE_FIRE:      setTarget(33); eyeT_.fx = 18; break;
    case S_RARE_HYPNO:     setTarget(2);  eyeT_.fx = 6; break;
    case S_RARE_STARFIELD: setTarget(44); eyeT_.fx = 19; break;
    case S_RARE_GLITCH2:   setTarget(5);  eyeT_.fx = 20; break;
    default: break;
  }
}

void EyeEngine::update(uint32_t now, float dt) {
  now_ = now;
  floatT_ += dt;
  if (floatT_ > 628.3185f) floatT_ -= 628.3185f;
  const float tempo = TEMPO[cfg_.energy];
  const float frameScale = clampf(dt * 30.0f, 0.25f, 4.0f);
  const bool autoMode = (cfg_.expr == EXPR_AUTO);

  // Temporary pose expiry / chain
  // Signed deltas handle millis() rollover. A long-hidden pose chain should
  // not start its second step after returning from vinyl or the map.
  if (poseId_ != EXPR_AUTO && (int32_t)(now - poseUntil_) >= 0) {
    if (chainId_ != EXPR_AUTO) {
      uint8_t id = chainId_; uint32_t h = chainHold_;
      chainId_ = EXPR_AUTO;
      poseId_ = id; poseUntil_ += h;
      setTarget(id);
    }
    if ((int32_t)(now - poseUntil_) >= 0) resumeIdle(0);
  }

  const uint32_t idle = now - lastInteract_;
  // Locked expression mode overrides auto state machine (unless playing intro or rare FX)
  if (waitingForSetup_) {
    // Keep closed eyes even if pairing was reset with a locked expression.
  } else if (!autoMode && poseId_ == EXPR_AUTO && curState_ < S_INTRO_WAKEUP) {
    if (curState_ != S_IDLE) setState(S_IDLE);
    setTarget(cfg_.expr < EXPR_COUNT ? cfg_.expr : 0);
  } else if (curState_ < S_INTRO_WAKEUP) {
    // Sleep / doze transitions
    switch (curState_) {
      case S_DOZE:
        dozeLevel_ = fminf(1.0f, dozeLevel_ + 0.002f * frameScale);
        if (SLEEP_MS[cfg_.energy] && idle > SLEEP_MS[cfg_.energy]) setState(S_SLEEP);
        else if (!noddedOff_ && dozeLevel_ > 0.6f) {
          noddedOff_ = true;
          setState(S_MICROSLEEP);
        }
        break;
      case S_MICROSLEEP:
        if (now - stateMs_ > 1500) setState(S_DOZE);
        break;
      case S_SLEEP:
        if (rnd(500) == 0) setState(S_DREAMING);
        break;
      case S_DREAMING:
        if (now - stateMs_ > 6000) setState(S_SLEEP);
        break;
      case S_IDLE:
        if (poseId_ == EXPR_AUTO) {
          if (DOZE_MS[cfg_.energy] && idle > DOZE_MS[cfg_.energy]) setState(S_DOZE);
          else if (idle > 3000) checkRare();

          // Weighted random idle micro-expressions (same odds as ref)
          if (curState_ == S_IDLE && now - idleSubMs_ > nextGazeShift_) {
            idleSubMs_ = now;
            nextGazeShift_ = (uint32_t)((2500 + rnd(4500)) * tempo);
            uint8_t r = (uint8_t)rnd(100);
            if      (r < 25) setTarget(0);
            else if (r < 40) setTarget(10);
            else if (r < 50) setTarget(1);
            else if (r < 58) setTarget(2);
            else if (r < 64) setTarget(3);
            else if (r < 70) setTarget(27);
            else if (r < 75) setTarget(29);
            else if (r < 80) setTarget((uint8_t)(11 + rnd(2)));
            else if (r < 85) setTarget(46);
            else if (r < 90) setTarget((uint8_t)(40 + rnd(2)));
            else if (r < 95) setTarget((uint8_t)(21 + rnd(2)));
            else             setTarget((uint8_t)(47 + rnd(2)));
          }

          // Quick glances (saccades)
          if (curState_ == S_IDLE && now - lastSaccade_ > nextSaccade_) {
            lastSaccade_ = now;
            nextSaccade_ = (uint32_t)((900 + rnd(2300)) * tempo);
            if (rnd(3) == 0) {
              eyeT_.gx = baseGx_; eyeT_.gy = baseGy_;
            } else {
              eyeT_.gx = clampf(baseGx_ + (float)((int)rnd(29) - 14), -22.0f, 22.0f);
              eyeT_.gy = clampf(baseGy_ + (float)((int)rnd(13) - 6),  -12.0f, 12.0f);
            }
          }
        }
        break;
      default: break;
    }
  }

  // Apply the blink over the expression, preserving its original lid position.
  float blink = 0;
  if (curState_ == S_IDLE && !blinking_ && eyeT_.blinkT < 0.9f && now - lastBlink_ > nextBlink_) {
    blinking_ = true;
    blinkPhaseMs_ = lastBlink_ = now;
    nextBlink_ = (rnd(10) == 0) ? 270 : (uint32_t)((2200 + rnd(4300)) * tempo);
  }
  if (blinking_) {
    uint32_t bp = now - blinkPhaseMs_;
    if (bp >= 200) blinking_ = false;
    else blink = bp < 80 ? easeInOut(bp / 80.0f) : 1.0f - easeInOut((bp - 80) / 120.0f);
  }

  // Automatic effects may have started in this frame.
  const uint32_t age = now - stateMs_;

  // Per-state target updates (doze/sleep/dream/rare)
  if (curState_ == S_DOZE) {
    float dl = fminf(1.0f, dozeLevel_);
    eyeT_.blinkT = 0.45f + dl * 0.35f;
    eyeT_.blinkB = eyeT_.blinkT * 0.55f;
    eyeT_.gy = 6.0f * dl;
    eyeT_.gx *= 0.95f;
    eyeT_.bwY = 5.0f * dl;
    eyeT_.pupR = 0.85f;
    eyeT_.smile = 0;
  } else if (curState_ == S_MICROSLEEP) {
    eyeT_.blinkT = 0.9f; eyeT_.blinkB = 0.4f;
  } else if (curState_ == S_SLEEP) {
    eyeT_.blinkT = 1.0f - 0.03f * (0.5f + 0.5f * sinf(now * 0.0015f));
    eyeT_.blinkB = 0.45f;
    eyeT_.pupR = 0.7f;
    eyeT_.smile = 0;
  } else if (curState_ == S_DREAMING) {
    rarePhase_ += dt * 3.6f;
    eyeT_.blinkT = 0.8f + 0.15f * sinf(rarePhase_);
    eyeT_.blinkB = 0.35f;
    eyeT_.gx = sinf(rarePhase_ * 1.7f) * 14.0f;
    eyeT_.gy = cosf(rarePhase_ * 2.3f) * 8.0f;
    eyeT_.fx = 11;
    eyeT_.fxP = rarePhase_;
  } else if (curState_ == S_INTRO_WAKEUP) {
    float t = age / 1000.0f;
    if (t < 1.0f) {
      setTarget(16);
      eyeT_.blinkT = 1.0f - 0.55f * easeInOut(t);
      eyeT_.blinkB = eyeT_.blinkT * 0.45f;
      eyeT_.gy = 2.0f;
      eyeT_.pupR = 0.90f;
    } else if (t < 1.8f) {
      setTarget(45);
      eyeT_.pupR = 1.25f;
      eyeT_.irX = 1.06f;
      eyeT_.irY = 1.06f;
    } else if (t < 2.8f) {
      setTarget(2);
      eyeT_.gx = sinf((t - 1.8f) * PI_F * 2.0f) * -16.0f;
      eyeT_.gy = -3.0f;
      eyeT_.blinkT = 0.05f;
      eyeT_.blinkB = 0.02f;
      eyeT_.pupR = 1.15f;
    } else if (t < 4.5f) {
      setTarget(46);
      eyeT_.smile = 0.9f;
      eyeT_.fx = 10;
      eyeT_.fxP = t * 2.0f;
    } else {
      resumeIdle(10);
    }
  } else if (curState_ >= S_RARE_RAINBOW) {
    rarePhase_ += dt * 1.5f;
    setupRareTarget(curState_);
    eyeT_.fxP = rarePhase_;
    if (age >= 5500) resumeIdle(10);
  }

  // Frame-rate-independent interpolation matching ref's per-frame speeds at 30fps
  float gazeSpd = 0.10f;
  if (curState_ == S_IDLE && now - lastSaccade_ < 140) gazeSpd = 0.40f;
  auto kOf = [&](float spd) { return 1.0f - powf(1.0f - spd, frameScale); };

  const float kG = kOf(gazeSpd);
  const float kB = kOf(0.18f);
  const float kP = kOf(0.08f);
  const float kW = kOf(0.07f);
  const float kC = kOf(0.10f);

  // Semi-solid jelly spring-damper physics (underdamped slosh on movement)
  constexpr float kSpring = 72.0f;
  constexpr float kDamp = 5.4f;
  float axS = -kSpring * sloshX_ - kDamp * sloshVx_;
  float ayS = -kSpring * sloshY_ - kDamp * sloshVy_;
  sloshVx_ += axS * dt;
  sloshVy_ += ayS * dt;
  sloshX_ = clampf(sloshX_ + sloshVx_ * dt, -22.0f, 22.0f);
  sloshY_ = clampf(sloshY_ + sloshVy_ * dt, -16.0f, 16.0f);

  const float targetGx = (curState_ == S_IDLE && poseId_ == EXPR_AUTO)
                           ? clampf(eyeT_.gx + imuGx_, -24.0f, 24.0f) : eyeT_.gx;
  const float targetGy = (curState_ == S_IDLE && poseId_ == EXPR_AUTO)
                           ? clampf(eyeT_.gy + imuGy_, -16.0f, 16.0f) : eyeT_.gy;
  eye_.gx     = lerpF(eye_.gx,     targetGx,       kG);
  eye_.gy     = lerpF(eye_.gy,     targetGy,       kG);
  eye_.blinkT = lerpF(eye_.blinkT, lerpF(eyeT_.blinkT, 1.0f, blink), kB);
  eye_.blinkB = lerpF(eye_.blinkB, lerpF(eyeT_.blinkB, 0.45f, blink), kB);
  eye_.pupR   = lerpF(eye_.pupR,   eyeT_.pupR,   kP);
  eye_.irX    = lerpF(eye_.irX,    eyeT_.irX,    kP);
  eye_.irY    = lerpF(eye_.irY,    eyeT_.irY,    kP);
  eye_.bwL    = lerpF(eye_.bwL,    eyeT_.bwL,    kW);
  eye_.bwR    = lerpF(eye_.bwR,    eyeT_.bwR,    kW);
  eye_.bwY    = lerpF(eye_.bwY,    eyeT_.bwY,    kW);
  eye_.smile  = lerpF(eye_.smile,  eyeT_.smile,  kW);
  eye_.colMix = lerpF(eye_.colMix, eyeT_.colMix, kC);
  eye_.colOvr = eyeT_.colOvr;
  eye_.fx     = eyeT_.fx;
  eye_.fxP    = eyeT_.fxP;
}

void EyeEngine::render() {
  fb_->clear();
  if (eye_.fx == 5) { drawFXMatrix(); return; }
  if (eye_.fx == 19) { drawFXStarfield(); return; }
  float floatScale = sleeping() ? 0.25f : (dozing() ? 0.55f : 1.0f);
  float fx = sinf(floatT_ * 0.92f) * 5.0f * floatScale;
  float fy = sinf(floatT_ * 1.38f) * 6.0f * floatScale;
  float rot = sinf(floatT_ * 0.74f) * (3.2f * PI_F / 180.0f) * floatScale;
  float breath = 1.0f + 0.018f * sinf(floatT_ * 1.65f) * floatScale;
  float c = cosf(rot), s = sinf(rot);
  float dx = (float)(EYE_L_X - CX);
  float lx = CX + fx + sloshX_ * 0.78f + dx * c;
  float ly = EYE_Y + fy + sloshY_ * 0.78f + dx * s;
  float rx = CX + fx + sloshX_ * 0.78f - dx * c;
  float ry = EYE_Y + fy + sloshY_ * 0.78f - dx * s;
  drawEye(lx, ly, true, rot + sloshX_ * 0.012f, breath);
  drawEye(rx, ry, false, rot + sloshX_ * 0.012f, breath);
}

void EyeEngine::drawEye(float cx, float cy, bool isLeft, float headRot, float breathScale) {
  const float side = isLeft ? 1.0f : -1.0f;
  const float gx = clampf(eye_.gx + sloshX_ * 0.42f, -26.0f, 26.0f);
  const float gy = clampf(eye_.gy + sloshY_ * 0.42f, -18.0f, 18.0f);

  const float squashX = 1.0f + clampf(fabsf(sloshVx_) * 0.0007f, 0.0f, 0.09f) - clampf(fabsf(sloshVy_) * 0.0004f, 0.0f, 0.05f);
  const float squashY = 1.0f + clampf(fabsf(sloshVy_) * 0.0007f, 0.0f, 0.09f) - clampf(fabsf(sloshVx_) * 0.0004f, 0.0f, 0.05f);
  float rx = IRIS_RX * clampf(eye_.irX, 0.5f, 1.02f) * breathScale * squashX;
  float ry = IRIS_RY * clampf(eye_.irY, 0.5f, 1.2f) * breathScale * squashY;
  if (eye_.fx == 17) {
    float a = fmaxf(0.0f, sinf(eye_.fxP * 3.0f));
    float b = fmaxf(0.0f, sinf(eye_.fxP * 3.0f - 0.7f));
    float beat = powf(a, 12.0f) + 0.6f * powf(b, 12.0f);
    rx *= 1.0f + 0.06f * beat;
    ry *= 1.0f + 0.06f * beat;
  }
  const float ex = cx + gx * 0.35f;
  const float ey = cy + gy * 0.35f;
  const float bodyAng = -side * EYE_TILT + headRot;

  const float open  = 1.0f - 0.94f * clampf(eye_.blinkT, 0.0f, 1.0f);
  const float pivot = ey + ry * 0.45f;

  const PupilDef& pd = PUPILS[cfg_.shape];
  const float pupScale = clampf(eye_.pupR, 0.4f, 1.6f);
  const float prx = pd.rxF * rx * pupScale;
  const float pry = pd.round ? prx : pd.ryF * ry * pupScale;
  float pu = pd.u, pv = pd.v;
  if (eye_.fx == 9) { pu = fminf(0.62f, pu + 0.30f); pv -= 0.10f; }
  const float ppx = ex + side * pu * rx + gx * 0.65f;
  const float ppy = ey + pv * ry + gy * 0.55f;
  const float pupAng = side * pd.tilt + headRot;
  const bool drawPupil = !fxReplacesPupil(eye_.fx);

  uint16_t ovrC = fb_->raw565(eye_.colOvr);
  uint16_t bodyC = (eye_.colMix > 0.5f) ? ovrC : fb_->blend565(cBody_, ovrC, eye_.colMix);
  if (eye_.fx == 1)  bodyC = fb_->hue565(eye_.fxP * 1.5f + (isLeft ? 0.0f : 0.6f));
  if (eye_.fx == 16) bodyC = fb_->blend565(bodyC, fb_->raw565(0x0009), 0.8f);
  const uint16_t pupC = isLeft ? cPupL_ : cPupR_;

  const float top = pivot + (ey - ry - pivot) * open;
  const float bot = pivot + (ey + ry - pivot) * open;
  const float bw  = isLeft ? eye_.bwL : eye_.bwR;
  const float cutDepth = fmaxf(0.0f, eye_.bwY) * 1.6f + fmaxf(0.0f, bw) * 0.9f;
  const float cutSlope = fmaxf(0.0f, bw) * 0.025f * side;
  const float cutA     = top + cutDepth - cutSlope * ex;
  const float botCut   = bot - fmaxf(0.0f, eye_.blinkB - 0.45f * eye_.blinkT) * ry * 1.4f;

  const float smile     = clampf(eye_.smile, 0.0f, 1.0f);
  const float smileBase = bot - smile * ry * 0.45f * open;
  const float smileK    = smile * ry * 0.45f * open / (1.69f * rx * rx);

  const int y0 = max(0,          (int)floorf(pivot + (ey - ry - 2 - pivot) * open));
  const int y1 = min(SCREEN - 1, (int)ceilf (pivot + (ey + ry + 2 - pivot) * open));
  const uint32_t glitchSeed = now_ / 90;
  const uint16_t cRed  = fb_->raw565(0xF800);
  const uint16_t cCyan = fb_->raw565(0x07FF);

  for (int Y = y0; Y <= y1; Y++) {
    if (Y > botCut) break;
    const float sy = pivot + (Y - pivot) / open;
    float bx0, bx1;
    if (!ellSpan(ex, ey, rx, ry, bodyAng, sy, bx0, bx1)) continue;

    if (cutDepth > 0.3f || cutSlope != 0.0f) {
      if (fabsf(cutSlope) < 1e-4f) {
        if (Y < cutA) continue;
      } else {
        float xl = (Y - cutA) / cutSlope;
        if (cutSlope > 0) bx1 = fminf(bx1, xl);
        else              bx0 = fmaxf(bx0, xl);
      }
    }
    if (bx1 - bx0 < 0.5f) continue;

    int shift = 0;
    bool swapC = false;
    if (eye_.fx == 4) {
      uint32_t h = (uint32_t)(Y / 7) * 2654435761u ^ glitchSeed * 40503u;
      h ^= h >> 13;
      if ((h & 7) == 0) { shift = (int)((h >> 4) % 17) - 8; swapC = (h >> 9) & 1; }
    }
    const uint16_t rowBody = swapC ? pupC : bodyC;
    const uint16_t rowPup  = swapC ? bodyC : pupC;

    float px0 = 0, px1 = 0;
    const bool pupRow = drawPupil && ellSpan(ppx, ppy, prx, pry, pupAng, sy, px0, px1);

    auto seg = [&](float a0, float a1) {
      if (a1 - a0 < 0.5f) return;
      int i0 = (int)lroundf(a0) + shift, i1 = (int)lroundf(a1) + shift;
      if (eye_.fx == 20) {
        fb_->hline(Y, i0 - 3, i1 - 4, cRed);
        fb_->hline(Y, i0 + 3, i1 + 2, cCyan);
      }
      fb_->hline(Y, i0, i1 - 1, rowBody);
      if (!pupRow) return;
      float q0 = fmaxf(px0, a0), q1 = fminf(px1, a1);
      if (q1 - q0 < 0.5f) return;
      int j0 = (int)lroundf(q0) + shift;
      int j1 = max(j0, (int)lroundf(q1) + shift - 1);
      fb_->hline(Y, j0, j1, rowPup);
    };

    if (smileK > 1e-6f && Y > smileBase) {
      float h = sqrtf((Y - smileBase) / smileK);
      seg(bx0, fminf(bx1, ex - h));
      seg(fmaxf(bx0, ex + h), bx1);
    } else {
      seg(bx0, bx1);
    }
  }

  fxPx_ = ppx;
  fxPy_ = pivot + (ppy - pivot) * open;
  fxRx_ = rx;
  fxRy_ = ry * open;
  fxSide_ = side;
  fxBodyC_ = bodyC;
  fxPupC_ = pupC;
  if (eye_.fx != 0 && eye_.fx != 5 && eye_.fx != 19 && (open > 0.3f || eye_.fx == 11)) {
    drawSpecialFX((int)ex, (int)(pivot + (ey - pivot) * open));
  }
}

// ---- Flat shapes for special FX ----
static void fillThickLine(FrameBuf* fb, float x0, float y0, float x1, float y1, float w, uint16_t c) {
  float dx = x1 - x0, dy = y1 - y0, len = sqrtf(dx * dx + dy * dy);
  if (len < 0.01f) return;
  float nx = -dy / len * w * 0.5f, ny = dx / len * w * 0.5f;
  fb->fillTriangle((int)(x0 + nx), (int)(y0 + ny), (int)(x1 + nx), (int)(y1 + ny),
                   (int)(x1 - nx), (int)(y1 - ny), c);
  fb->fillTriangle((int)(x0 + nx), (int)(y0 + ny), (int)(x1 - nx), (int)(y1 - ny),
                   (int)(x0 - nx), (int)(y0 - ny), c);
  fb->fillCircle((int)x0, (int)y0, (int)(w * 0.5f), c);
  fb->fillCircle((int)x1, (int)y1, (int)(w * 0.5f), c);
}

static void fillHeart(FrameBuf* fb, int x, int y, int r, uint16_t c) {
  fb->fillCircle(x - r / 2, y - r / 4, r / 2 + 1, c);
  fb->fillCircle(x + r / 2, y - r / 4, r / 2 + 1, c);
  fb->fillTriangle(x - r - 1, y - r / 8, x + r + 1, y - r / 8, x, y + r + 2, c);
}

static void fillStar(FrameBuf* fb, int x, int y, int r, float rot, uint16_t c) {
  int ir = r * 45 / 100;
  for (int i = 0; i < 5; i++) {
    float a0 = rot - PI_F / 2 + i * 2 * PI_F / 5;
    float a1 = a0 + PI_F / 5, a2 = a0 + 2 * PI_F / 5;
    int tx = x + (int)(r * cosf(a0)),  ty = y + (int)(r * sinf(a0));
    int ix = x + (int)(ir * cosf(a1)), iy = y + (int)(ir * sinf(a1));
    int nx = x + (int)(r * cosf(a2)),  ny = y + (int)(r * sinf(a2));
    fb->fillTriangle(x, y, tx, ty, ix, iy, c);
    fb->fillTriangle(x, y, ix, iy, nx, ny, c);
  }
}

static void fillDrop(FrameBuf* fb, int x, int y, int r, int tip, uint16_t c) {
  fb->fillCircle(x, y, r, c);
  fb->fillTriangle(x - r, y, x + r, y, x, y - tip, c);
}

static void fillDiamond(FrameBuf* fb, int x, int y, int r, uint16_t c) {
  fb->fillTriangle(x - r, y, x + r, y, x, y - r, c);
  fb->fillTriangle(x - r, y, x + r, y, x, y + r, c);
}

void EyeEngine::drawSpecialFX(int cx, int cy) {
  const float p = eye_.fxP;
  const int px = (int)fxPx_, py = (int)fxPy_;
  const int r = max(4, (int)(fxRx_ * 0.42f));

  switch (eye_.fx) {
    case 2: {
      float s = 1.0f + 0.15f * fmaxf(0.0f, sinf(p * 4.0f));
      fillHeart(fb_, px, py, (int)(r * s), fb_->raw565(0xF8A6));
      break;
    }
    case 3:
      fillStar(fb_, px, py, r * 115 / 100, p * 0.6f * fxSide_, fb_->raw565(0xFE60));
      break;
    case 6: {
      int maxR = (int)(fminf(fxRx_, fxRy_) * 0.78f);
      int off  = (int)fmodf(p * 10.0f, 12.0f);
      for (int ring = maxR + 12; ring > 2; ring -= 6) {
        int rr = ring - off;
        if (rr < 2 || rr > maxR) continue;
        fb_->fillCircle(cx, cy, rr, ((ring / 6) % 2) ? fxPupC_ : fxBodyC_);
      }
      break;
    }
    case 7: {
      int head = (int)(p * 8.0f) % 8;
      int dr   = max(3, (int)(fxRx_ * 0.09f));
      for (int i = 0; i < 8; i++) {
        float a = i * PI_F / 4.0f * fxSide_ - PI_F / 2.0f;
        int age = (head - i + 8) % 8;
        fb_->fillCircle(cx + (int)(fxRx_ * 0.48f * cosf(a)),
                        cy + (int)(fxRy_ * 0.48f * sinf(a)),
                        dr, fb_->blend565(fxPupC_, fxBodyC_, age / 8.0f));
      }
      break;
    }
    case 8:
      if ((int)(p * 6.0f) % 2 == 0)
        fb_->fillRect(px - r * 6 / 10, py - r * 6 / 10, r * 12 / 10, r * 12 / 10, fxPupC_);
      break;
    case 10: {
      const float SP[3][2] = { { -0.35f, -0.40f }, { 0.30f, -0.10f }, { -0.10f, 0.45f } };
      for (int i = 0; i < 3; i++) {
        int s = 2 + (int)(3.0f * fabsf(sinf(p * 0.8f + i * 2.1f)));
        fillDiamond(fb_, cx + (int)(SP[i][0] * fxRx_ * fxSide_), cy + (int)(SP[i][1] * fxRy_), s, fb_->raw565(0xDFFF));
      }
      break;
    }
    case 11:
      for (int i = 0; i < 3; i++) {
        float t = fmodf(p * 0.25f + i * 0.33f, 1.0f);
        int by = cy - (int)fxRy_ - 6 - (int)(t * 34.0f);
        if (by >= 2) fb_->fillCircle(cx - (int)(fxSide_ * (8 - i * 8)), by, 2 + i, fxBodyC_);
      }
      break;
    case 12: {
      float t = fmodf(p * 0.8f, 1.0f);
      int tx = cx + (int)(fxSide_ * fxRx_ * 0.45f);
      int ty = cy + (int)(fxRy_ * 0.55f) + (int)(t * 46.0f);
      if (ty < SCREEN - 6) fillDrop(fb_, tx, ty, 5, 12, fb_->raw565(0x5D1F));
      break;
    }
    case 15: {
      int xr = (int)(fminf(fxRx_, fxRy_) * 0.5f);
      float w = fmaxf(5.0f, xr * 0.45f);
      fillThickLine(fb_, cx - xr, cy - xr, cx + xr, cy + xr, w, fxPupC_);
      fillThickLine(fb_, cx + xr, cy - xr, cx - xr, cy + xr, w, fxPupC_);
      break;
    }
    case 16: {
      float lim = fminf(fxRx_, fxRy_) * 0.78f;
      uint16_t white = fb_->raw565(0xFFFF);
      for (int i = 0; i < 14; i++) {
        float ang = p * (0.6f + 0.08f * i) * fxSide_ + i * 2.4f;
        float rad = fminf(lim, fxRx_ * (0.10f + 0.05f * i));
        int sx = cx + (int)(rad * cosf(ang));
        int sy = cy + (int)(rad * sinf(ang) * fxRy_ / fxRx_);
        fb_->fillCircle(sx, sy, (i % 4 == 0) ? 2 : 1, (i % 3 == 0) ? white : fxPupC_);
      }
      break;
    }
    case 18: {
      float f1 = sinf(p * 9.0f + fxSide_), f2 = sinf(p * 11.0f - fxSide_);
      int base = py + r / 3;
      fillDrop(fb_, px, base,         r * 80 / 100, (int)(r * (2.2f + 0.4f * f1)), fb_->raw565(0xF800));
      fillDrop(fb_, px, base + r / 8, r * 55 / 100, (int)(r * (1.6f + 0.3f * f2)), fb_->raw565(0xFC00));
      fillDrop(fb_, px, base + r / 4, r * 30 / 100, r,                             fb_->raw565(0xFFE0));
      break;
    }
    default: break;
  }
}

void EyeEngine::drawFXMatrix() {
  if (now_ - matDropMs_ > 80) {
    matDropMs_ = now_;
    for (int c = 0; c < 20; c++) {
      if (matCol_[c] > 0 || rnd(5) == 0) {
        matCol_[c] = (matCol_[c] < 15) ? (uint8_t)(matCol_[c] + 1) : 0;
        matChar_[c] = (char)('A' + rnd(26));
      }
    }
  }
  const uint16_t cHead  = fb_->raw565(0x07E0);
  const uint16_t cTrail = fb_->raw565(0x0320);
  for (int c = 0; c < 20; c++) {
    if (matCol_[c] == 0) continue;
    int x = c * 12 + 3;
    fb_->drawMatrixChar(x, matCol_[c] * 16, matChar_[c], cHead);
    if (matCol_[c] > 1)
      fb_->drawMatrixChar(x, (matCol_[c] - 1) * 16, (char)('0' + ((c + matCol_[c]) % 10)), cTrail);
  }
}

void EyeEngine::drawFXStarfield() {
  float sp = rarePhase_;
  uint32_t s = eyeSeed_;
  for (int i = 0; i < 80; i++) {
    s = s * 1664525u + 1013904223u;
    float x = fmodf((float)((s >> 16) & 0xFF) + sp * 15.0f, 240.0f);
    s = s * 1664525u + 1013904223u;
    float y = (float)((s >> 16) & 0xFF);
    float bright = 0.4f + 0.6f * fabsf(sinf(sp + i));
    uint8_t b = (uint8_t)(bright * 255.0f);
    uint8_t g = (uint8_t)(bright * 127.0f);
    fb_->fillCircle((int)x % SCREEN, (int)y % SCREEN, (i % 3 == 0) ? 2 : 1, fb_->rgb(g, g, b));
  }
}
