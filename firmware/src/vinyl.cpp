#include "vinyl.h"
#include <esp_heap_caps.h>

namespace {
constexpr int R_COVER   = 59;    // cover disc radius actually drawn
constexpr int R_GROOVE0 = 62;    // vinyl grooves start
constexpr int R_GROOVE1 = 90;
constexpr int R_ACC0    = 92;    // accent ring
constexpr int R_ACC1    = 97;
constexpr int R_MAX     = R_ACC1;
constexpr int R_TEXT_OUT = 116;  // outer radius of text ring (row 0)
constexpr float PI_F = 3.14159265f;

enum : uint8_t { Z_NONE = 0, Z_GA, Z_GB, Z_GLA, Z_GLB, Z_ACC, Z_ACCB, Z_TEXT };

struct Dir { int32_t x, y; };   // Q8 direction
inline Dir dirOf(float phi) { return { (int32_t)lroundf(sinf(phi) * 256), (int32_t)lroundf(-cosf(phi) * 256) }; }
// wedge between clockwise angles phi1 -> phi2 (< 180 deg)
inline bool inWedge(int px, int py, const Dir& u1, const Dir& u2) {
  return (u1.x * py - u1.y * px) >= 0 && (px * u2.y - py * u2.x) >= 0;
}
inline bool inWedgeOpp(int px, int py, const Dir& u1, const Dir& u2) { return inWedge(-px, -py, u1, u2); }
}  // namespace

bool VinylRenderer::begin(FrameBuf* fb) {
  fb_ = fb;
  const int n = R_MAX * R_MAX + 1;
  zone_ = (uint8_t*)heap_caps_malloc(n, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  trig_ = (int16_t*)heap_caps_malloc(RING_W * 2 * sizeof(int16_t), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  if (!zone_ || !trig_) return false;
  for (int r2 = 0; r2 < n; r2++) {
    float r = sqrtf((float)r2);
    uint8_t z = Z_NONE;
    if (r >= R_GROOVE0 && r < R_GROOVE1) {
      int k = (int)r - R_GROOVE0;
      if (k % 9 == 8) z = Z_NONE;                 // smooth track gap
      else z = ((int)(r * 0.9f) & 1) ? Z_GA : Z_GB;
    } else if (r >= R_ACC0 && r <= R_ACC1) z = Z_ACC;
    zone_[r2] = z;
  }
  for (int i = 0; i < RING_W; i++) {
    float a = 2.0f * PI_F * (i + 0.5f) / RING_W;
    trig_[i] = (int16_t)lroundf(sinf(a) * 16384);              // x factor
    trig_[RING_W + i] = (int16_t)lroundf(-cosf(a) * 16384);    // y factor (screen y down)
  }
  buildPalette();
  return true;
}

void VinylRenderer::setAccent(uint8_t r, uint8_t g, uint8_t b) {
  // keep the ring visible on black: lift very dark colours
  int mx = max((int)r, max((int)g, (int)b));
  if (mx < 110) {
    float k = mx ? 110.0f / mx : 0;
    if (mx == 0) { r = g = b = 110; }
    else {
      r = (uint8_t)min(255, (int)(r * k));
      g = (uint8_t)min(255, (int)(g * k));
      b = (uint8_t)min(255, (int)(b * k));
    }
  }
  acc_[0] = r; acc_[1] = g; acc_[2] = b;
  buildPalette();
}

void VinylRenderer::buildPalette() {
  pal_[Z_NONE] = 0;
  pal_[Z_GA]   = fb_->rgb(14, 14, 17);
  pal_[Z_GB]   = fb_->rgb(30, 30, 36);
  pal_[Z_GLA]  = fb_->rgb(58, 58, 68);
  pal_[Z_GLB]  = fb_->rgb(92, 92, 106);
  pal_[Z_ACC]  = fb_->rgb((uint8_t)(acc_[0] * 0.55f), (uint8_t)(acc_[1] * 0.55f), (uint8_t)(acc_[2] * 0.55f));
  pal_[Z_ACCB] = fb_->rgb((uint8_t)(acc_[0] + (255 - acc_[0]) * 0.35f),
                          (uint8_t)(acc_[1] + (255 - acc_[1]) * 0.35f),
                          (uint8_t)(acc_[2] + (255 - acc_[2]) * 0.35f));
  pal_[Z_TEXT] = fb_->rgb((uint8_t)(235 - (255 - acc_[0]) * 0.1f),
                          (uint8_t)(235 - (255 - acc_[1]) * 0.1f),
                          (uint8_t)(235 - (255 - acc_[2]) * 0.1f));
}

void VinylRenderer::update(float dt) {
  angle_ += spin_ * dt * (PI_F / 180.0f);
  while (angle_ >= 2 * PI_F) angle_ -= 2 * PI_F;
  while (angle_ < 0) angle_ += 2 * PI_F;
  // text ring moves the opposite way, slower so it stays readable
  ringPos_ -= (spin_ * 0.30f + 14.0f) * dt * (RING_W / 360.0f);
  while (ringPos_ < 0) ringPos_ += RING_W;
  while (ringPos_ >= RING_W) ringPos_ -= RING_W;
  sweep_ += 2.2f * dt;
  while (sweep_ >= 2 * PI_F) sweep_ -= 2 * PI_F;
}

void VinylRenderer::render() {
  uint16_t* px = fb_->px;
  fb_->clear();

  // ---- vinyl annulus + accent ring (per pixel via r^2 LUT, wedge tests for glare / sweep)
  const Dir g1a = dirOf(0.42f), g1b = dirOf(0.86f);          // static glare wedge (~24..49 deg), mirrored
  const Dir g2a = dirOf(0.50f), g2b = dirOf(0.78f);          // brighter core
  const Dir s1 = dirOf(sweep_), s2 = dirOf(sweep_ + 0.9f);   // accent sweep (~50 deg)
  for (int dy = -R_MAX; dy <= R_MAX; dy++) {
    const int y = CY + dy;
    if (y < 0 || y >= SCREEN) continue;
    const int half = (int)sqrtf((float)(R_MAX * R_MAX - dy * dy));
    const int inner = (abs(dy) < R_GROOVE0) ? (int)sqrtf((float)(R_GROOVE0 * R_GROOVE0 - dy * dy)) : -1;
    uint16_t* row = px + y * SCREEN;
    for (int side = 0; side < 2; side++) {
      int x0, x1;
      if (side == 0) { x0 = -half; x1 = (inner >= 0) ? -inner - 1 : half; }
      else { if (inner < 0) break; x0 = inner + 1; x1 = half; }
      for (int dx = x0; dx <= x1; dx++) {
        uint8_t z = zone_[dx * dx + dy * dy];
        if (!z) continue;
        if (z <= Z_GB) {
          if (inWedge(dx, dy, g2a, g2b) || inWedgeOpp(dx, dy, g2a, g2b)) z = Z_GLB;
          else if (inWedge(dx, dy, g1a, g1b) || inWedgeOpp(dx, dy, g1a, g1b)) z = (z == Z_GA) ? Z_GLA : Z_GLB;
        } else if (z == Z_ACC) {
          if (inWedge(dx, dy, s1, s2)) z = Z_ACCB;
        }
        row[CX + dx] = pal_[z];
      }
    }
  }

  // ---- cover (or placeholder label) rotating clockwise
  const float c = cosf(angle_), s = sinf(angle_);
  const int32_t ci = (int32_t)(c * 65536), si = (int32_t)(s * 65536);
  const int32_t mid = (COVER_SIZE / 2) << 16;
  const Dir mk1 = dirOf(angle_), mk2 = dirOf(angle_ + 0.5f);
  const uint16_t labelA = fb_->rgb((uint8_t)(acc_[0] * 0.5f), (uint8_t)(acc_[1] * 0.5f), (uint8_t)(acc_[2] * 0.5f));
  const uint16_t labelB = fb_->rgb((uint8_t)(acc_[0] * 0.8f), (uint8_t)(acc_[1] * 0.8f), (uint8_t)(acc_[2] * 0.8f));
  for (int dy = -R_COVER; dy <= R_COVER; dy++) {
    const int y = CY + dy;
    const int h = (int)sqrtf((float)(R_COVER * R_COVER - dy * dy));
    uint16_t* row = px + y * SCREEN;
    if (cover_) {
      // src = R(-theta) * (dx,dy)
      int32_t u = mid + (-h) * ci + dy * si;
      int32_t v = mid + h * si + dy * ci;
      for (int dx = -h; dx <= h; dx++, u += ci, v -= si) {
        const int sx = u >> 16, sy = v >> 16;
        if ((unsigned)sx >= (unsigned)COVER_SIZE || (unsigned)sy >= (unsigned)COVER_SIZE) continue;
        row[CX + dx] = cover_[sy * COVER_SIZE + sx];
      }
    } else {
      for (int dx = -h; dx <= h; dx++) {
        const int r2 = dx * dx + dy * dy;
        uint16_t col = (r2 / 90 & 1) ? labelA : labelB;     // concentric bands
        if (inWedge(dx, dy, mk1, mk2)) col = pal_[Z_TEXT];   // marker so the spin is visible
        row[CX + dx] = col;
      }
    }
  }
  // spindle hole
  fb_->disc(CX, CY, 7, fb_->rgb(10, 10, 12));
  fb_->disc(CX, CY, 3, fb_->rgb(170, 170, 180));

  drawRing();
}

void VinylRenderer::drawRing() {
  if (!ring_) return;
  const uint16_t col = pal_[Z_TEXT];
  const int shift = (int)floorf(ringPos_);
  for (int v = 0; v < RING_H; v++) {
    const int R = R_TEXT_OUT - v;
    const uint8_t* row = ring_ + v * RING_STRIDE;
    for (int bx = 0; bx < RING_STRIDE; bx++) {
      const uint8_t byte = row[bx];
      if (!byte) continue;
      for (int bit = 0; bit < 8; bit++) {
        if (!(byte & (0x80 >> bit))) continue;
        const int u = (bx * 8 + bit + shift) & (RING_W - 1);
        const int x = CX + ((R * trig_[u] + 8192) >> 14);
        const int y = CY + ((R * trig_[RING_W + u] + 8192) >> 14);
        fb_->put(x, y, col);
      }
    }
  }
}
