#include "eyes.h"

// Independent expression table (ids are part of the BLE protocol; keep in sync with
// web/expressions.js — checked by web/test/parity.test.mjs).
const ExprDef EXPRS[EXPR_COUNT] = {
  //  gx    gy    lidT  lidB  smile tilt   pupil sx    sy    w
  {  0.00f, 0.00f, 0.00f, 0.00f, 0.00f,  0.00f, 1.00f, 1.00f, 1.00f, 30 }, // 0 neutral
  {  0.00f,-0.10f, 0.00f, 0.00f, 0.65f,  0.00f, 1.05f, 1.00f, 0.97f, 18 }, // 1 happy
  {  0.55f,-0.45f, 0.00f, 0.00f, 0.00f, -0.15f, 1.12f, 1.05f, 1.07f, 14 }, // 2 curious
  {  0.00f, 0.35f, 0.48f, 0.00f, 0.00f, -0.25f, 0.90f, 1.00f, 0.95f,  4 }, // 3 sleepy
  {  0.00f, 0.10f, 0.22f, 0.00f, 0.00f,  0.95f, 0.80f, 1.00f, 0.95f,  2 }, // 4 angry
  {  0.00f,-0.10f, 0.00f, 0.00f, 0.00f,  0.00f, 0.65f, 1.08f, 1.14f,  4 }, // 5 surprised
  { -0.70f, 0.05f, 0.34f, 0.18f, 0.00f,  0.30f, 0.85f, 1.00f, 0.90f,  6 }, // 6 suspicious
  {  0.00f, 0.30f, 0.12f, 0.00f, 0.00f, -0.90f, 1.12f, 1.00f, 1.00f,  2 }, // 7 sad
  {  0.35f, 0.00f, 0.38f, 0.00f, 0.25f,  0.15f, 1.00f, 1.00f, 0.95f,  6 }, // 8 smug
  {  0.00f,-0.15f, 0.00f, 0.00f, 0.40f,  0.00f, 1.22f, 1.07f, 1.07f,  6 }, // 9 excited
  {  0.50f, 0.25f, 0.42f, 0.00f, 0.00f,  0.00f, 0.90f, 1.00f, 0.92f,  5 }, // 10 bored
  {  0.00f,-0.05f, 0.55f, 0.00f, 0.55f, -0.20f, 1.10f, 1.00f, 1.00f,  6 }, // 11 dreamy
  {  0.00f, 0.20f, 1.00f, 1.00f, 0.00f,  0.00f, 1.00f, 1.00f, 1.00f,  0 }, // 12 asleep
};
const char* const EXPR_NAMES[EXPR_COUNT] = {
  "neutral", "happy", "curious", "sleepy", "angry", "surprised", "suspicious",
  "sad", "smug", "excited", "bored", "dreamy", "asleep"
};

// ---- geometry ----
static constexpr int   EYE_DX  = 50;     // eye centre offset from screen centre
static constexpr float EYE_RX  = 46.0f;
static constexpr float EYE_RY  = 58.0f;
static constexpr float TILT_PX = 34.0f;  // lid slant at |tilt| = 1

static const uint32_t SLEEP_AFTER_MS[3] = { 150000UL, 480000UL, 0UL };  // calm / normal / lively(never)
static const float    TEMPO[3]          = { 1.5f, 1.0f, 0.65f };         // scheduler interval scale

static inline float smooth(float t) { t = clampf(t, 0, 1); return t * t * (3 - 2 * t); }
static inline float approach(float cur, float tgt, float k) { return cur + (tgt - cur) * k; }

void EyeEngine::begin(FrameBuf* fb, const CharmConfig& cfg, uint32_t now) {
  fb_ = fb; now_ = now;
  setConfig(cfg);
  lastInteract_ = now; nextBlink_ = now + 1500; nextSaccade_ = now + 1200;
  autoId_ = 0; autoUntil_ = now + 3000;
  const ExprDef& e = EXPRS[12];     // wake up from closed eyes
  cur_ = { e.gx, e.gy, e.lidT, e.lidB, e.smile, e.tilt, e.pupil, e.sx, e.sy };
  pose(5, 500, 0, 1200);
}

void EyeEngine::setConfig(const CharmConfig& c) {
  cfg_ = c;
  if (cfg_.shape > 3) cfg_.shape = 0;
  if (cfg_.energy > 2) cfg_.energy = 1;
  cBody_ = fb_->rgb(c.body[0], c.body[1], c.body[2]);
  cPupL_ = fb_->rgb(c.pupL[0], c.pupL[1], c.pupL[2]);
  cPupR_ = fb_->rgb(c.pupR[0], c.pupR[1], c.pupR[2]);
}

void EyeEngine::pose(uint8_t id, uint32_t holdMs, uint8_t chainId, uint32_t chainHold) {
  if (id >= EXPR_COUNT) return;
  poseId_ = id; poseUntil_ = now_ + holdMs; chainId_ = chainId; chainHold_ = chainHold;
  poke();
}

void EyeEngine::poke() {
  lastInteract_ = now_;
  if (asleep_) { asleep_ = false; autoId_ = 0; autoUntil_ = now_ + 2500; }
}

void EyeEngine::react(Reaction r) {
  switch (r) {
    case R_CONNECT:     pose(5, 600, 1, 2500); break;
    case R_DISCONNECT:  pose(7, 1600, 0, 0); break;
    case R_WAKE:        pose(5, 500, 1, 1500); break;
    case R_MUSIC_START: pose(9, 1500); break;
    case R_MUSIC_STOP:  pose(11, 1800, 0, 0); break;
  }
}

uint8_t EyeEngine::pickAuto() {
  uint32_t total = 0;
  for (int i = 0; i < EXPR_COUNT; i++) total += EXPRS[i].weight;
  uint32_t r = rnd(total);
  for (int i = 0; i < EXPR_COUNT; i++) {
    if (r < EXPRS[i].weight) return i;
    r -= EXPRS[i].weight;
  }
  return 0;
}

void EyeEngine::update(uint32_t now, float dt) {
  now_ = now;
  const float tempo = TEMPO[cfg_.energy];
  const bool autoMode = (cfg_.expr == EXPR_AUTO);

  // ---- temporary pose expiry / chain
  if (poseId_ != EXPR_AUTO && now >= poseUntil_) {
    if (chainId_ != EXPR_AUTO) { uint8_t id = chainId_; uint32_t h = chainHold_; chainId_ = EXPR_AUTO; poseId_ = id; poseUntil_ = now + h; }
    else poseId_ = EXPR_AUTO;
  }

  // ---- auto scheduler + sleep
  if (autoMode) {
    uint32_t sleepAfter = SLEEP_AFTER_MS[cfg_.energy];
    if (!asleep_ && sleepAfter && poseId_ == EXPR_AUTO && now - lastInteract_ > sleepAfter) {
      asleep_ = true; nextPeek_ = now + 20000 + rnd(20000); peekUntil_ = 0;
    }
    if (!asleep_ && now >= autoUntil_) {
      autoId_ = pickAuto();
      autoUntil_ = now + (uint32_t)((3500 + rnd(7000)) * tempo);
    }
    if (asleep_ && now >= nextPeek_ && peekUntil_ == 0) { peekUntil_ = now + 1800; }
    if (asleep_ && peekUntil_ && now >= peekUntil_) { peekUntil_ = 0; nextPeek_ = now + 20000 + rnd(30000); }
  } else {
    asleep_ = false;
  }

  uint8_t want;
  if (poseId_ != EXPR_AUTO) want = poseId_;
  else if (!autoMode) want = cfg_.expr < EXPR_COUNT ? cfg_.expr : 0;
  else if (asleep_) want = peekUntil_ ? 3 : 12;
  else want = autoId_;
  const ExprDef& e = EXPRS[want];

  // ---- blink (not while closed anyway)
  if (!blinking_ && now >= nextBlink_ && want != 12) { blinking_ = true; blinkStart_ = now; }
  if (blinking_) {
    float t = (float)(now - blinkStart_);
    if (t < 70) blink_ = smooth(t / 70.0f);
    else if (t < 95) blink_ = 1;
    else if (t < 190) blink_ = 1 - smooth((t - 95) / 95.0f);
    else {
      blink_ = 0; blinking_ = false;
      if (!doubleBlink_ && rnd(100) < 15) { doubleBlink_ = true; nextBlink_ = now + 120; }
      else { doubleBlink_ = false; nextBlink_ = now + (uint32_t)((2200 + rnd(4500)) * tempo); }
    }
  } else blink_ = 0;

  // ---- saccades (wandering gaze, damped for lid-heavy / gaze-fixed expressions)
  if (now >= nextSaccade_) {
    if (rnd(100) < 25) { sacX_ = 0; sacY_ = 0; }
    else { sacX_ = (rndf() * 2 - 1) * 0.8f; sacY_ = (rndf() * 2 - 1) * 0.45f; }
    nextSaccade_ = now + (uint32_t)((700 + rnd(2600)) * tempo);
  }
  const float sacScale = (want == 12) ? 0.0f : 0.6f * (1.0f - e.lidT * 0.7f);
  tgt_ = { clampf(e.gx + sacX_ * sacScale, -1, 1), clampf(e.gy + sacY_ * sacScale, -1, 1),
           e.lidT, e.lidB, e.smile, e.tilt, e.pupil, e.sx, e.sy };

  // ---- critically damped-ish smoothing, frame-rate independent
  const float kG = 1 - expf(-dt * 20.0f);
  const float kS = 1 - expf(-dt * 9.0f);
  cur_.gx = approach(cur_.gx, tgt_.gx, kG);  cur_.gy = approach(cur_.gy, tgt_.gy, kG);
  cur_.lidT = approach(cur_.lidT, tgt_.lidT, kS); cur_.lidB = approach(cur_.lidB, tgt_.lidB, kS);
  cur_.smile = approach(cur_.smile, tgt_.smile, kS); cur_.tilt = approach(cur_.tilt, tgt_.tilt, kS);
  cur_.pupil = approach(cur_.pupil, tgt_.pupil, kS);
  cur_.sx = approach(cur_.sx, tgt_.sx, kS); cur_.sy = approach(cur_.sy, tgt_.sy, kS);
  breathe_ += dt * (asleep_ ? 1.6f : 2.4f);
  if (breathe_ > 6283.0f) breathe_ = 0;
}

void EyeEngine::render() {
  fb_->clear();
  drawEye(CX - EYE_DX, CY, true,  cBody_, cPupL_, blink_);
  drawEye(CX + EYE_DX, CY, false, cBody_, cPupR_, blink_);
}

void EyeEngine::drawEye(int ecx, int ecy, bool left, uint16_t body, uint16_t pup, float blink) {
  const float rx = EYE_RX * cur_.sx;
  const float ry = EYE_RY * cur_.sy * (1.0f + 0.012f * sinf(breathe_));

  // lids
  const float t = cur_.lidT + blink * (1 - cur_.lidT);
  const float b = cur_.lidB + blink * (1 - cur_.lidB);
  float yT0 = ecy - ry + ry * t;
  float yB  = ecy + ry - ry * b;
  if (yT0 > yB - 3.0f) { float m = 0.5f * (yT0 + yB); yT0 = m - 1.5f; yB = m + 1.5f; }  // closed = thin line
  const float slope = (left ? 1.0f : -1.0f) * cur_.tilt * (1 - blink) * TILT_PX / rx;   // px of lid drop per px x

  // curved cheek lid
  const float cheekTop = ecy + ry - cur_.smile * ry * 1.3f;
  const float cry = ry * 1.1f, crx = rx * 1.35f, ccy = cheekTop + cry;
  const bool cheek = cur_.smile > 0.01f;

  // pupil
  float prx = 0, pry = 0;
  switch (cfg_.shape) {
    case 0: prx = pry = 19.0f * cur_.pupil; break;
    case 1: prx = 6.0f * cur_.pupil; pry = ry * 0.82f; break;
    case 2: prx = pry = 9.0f * cur_.pupil; break;
    default: break;  // solid: no pupil
  }
  const float maxX = fmaxf(0, rx - prx - 3) * 0.8f, maxY = fmaxf(0, ry - pry - 3) * 0.8f;
  const float pcx = ecx + cur_.gx * maxX, pcy = ecy + cur_.gy * maxY;

  const int y0 = (int)fmaxf(0, ecy - ry), y1 = (int)fminf(SCREEN - 1, ecy + ry);
  for (int y = y0; y <= y1; y++) {
    const float yc = y + 0.5f;
    if (yc > yB) break;
    const float q = (yc - ecy) / ry;
    if (q <= -1 || q >= 1) continue;
    const float half = rx * sqrtf(1 - q * q);
    int a = (int)ceilf(ecx - half), c = (int)floorf(ecx + half - 1);

    // top lid half-plane:  yT0 + slope*(x-ecx) <= yc
    const float d = yc - yT0;
    if (fabsf(slope) < 1e-4f) { if (d < 0) continue; }
    else if (slope > 0) { int lim = (int)floorf(ecx + d / slope); if (lim < c) c = lim; }
    else                { int lim = (int)ceilf(ecx + d / slope);  if (lim > a) a = lim; }
    if (a > c) continue;

    // cheek lid removes a middle chunk -> up to two pieces
    int pa[2] = {a, 0}, pb[2] = {c, 0}, n = 1;
    if (cheek) {
      const float cq = (yc - ccy) / cry;
      if (cq > -1 && cq < 1) {
        const float h = crx * sqrtf(1 - cq * cq);
        const int hl = (int)floorf(ecx - h), hr = (int)ceilf(ecx + h);
        n = 0;
        if (hl >= a) { pa[n] = a; pb[n] = c < hl ? c : hl; n++; }
        if (hr <= c) { pa[n] = a > hr ? a : hr; pb[n] = c; n++; }
      }
    }
    // pupil span for this row
    int sa = 1, sb = 0;
    if (prx > 0) {
      const float pq = (yc - pcy) / pry;
      if (pq > -1 && pq < 1) { const float ph = prx * sqrtf(1 - pq * pq); sa = (int)ceilf(pcx - ph); sb = (int)floorf(pcx + ph - 1); }
    }
    for (int i = 0; i < n; i++) {
      if (pa[i] > pb[i]) continue;
      fb_->hline(y, pa[i], pb[i], body);
      if (sa <= sb) {
        const int xa = pa[i] > sa ? pa[i] : sa, xb = pb[i] < sb ? pb[i] : sb;
        if (xa <= xb) fb_->hline(y, xa, xb, pup);
      }
    }
  }
}
