#include "vinyl.h"
#include <esp_heap_caps.h>

namespace {
constexpr int R_OUTER      = 119;  // 1px outer dark rim
constexpr int R_RIBBON_IN  = 90;   // 1px crisp inner rim (28px ribbon)
constexpr int R_COVER      = 89;   // larger album cover disc radius
constexpr int R_HOLE_RIM   = 8;    // 1px crisp rim around center hole
constexpr int R_HOLE       = 7;    // smaller center spindle hole matching ribbon color
constexpr float R_TEXT_OUT = 115.0f;
constexpr float R_TEXT_STEP = 0.92f;
constexpr float PI_F = 3.14159265f;

struct Dir { int32_t x, y; };   // Q8 direction
inline Dir dirOf(float phi) { return { (int32_t)lroundf(sinf(phi) * 256), (int32_t)lroundf(-cosf(phi) * 256) }; }
inline bool inWedge(int px, int py, const Dir& u1, const Dir& u2) {
  return (u1.x * py - u1.y * px) >= 0 && (px * u2.y - py * u2.x) >= 0;
}
}  // namespace

bool VinylRenderer::begin(FrameBuf* fb) {
  fb_ = fb;
  trig_ = (int16_t*)heap_caps_malloc(RING_W * 2 * sizeof(int16_t), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  if (!trig_) return false;
  for (int i = 0; i < RING_W; i++) {
    float a = 2.0f * PI_F * (i + 0.5f) / RING_W;
    trig_[i] = (int16_t)lroundf(sinf(a) * 16384);              // x factor
    trig_[RING_W + i] = (int16_t)lroundf(-cosf(a) * 16384);    // y factor (screen y down)
  }
  buildPalette();
  return true;
}

void VinylRenderer::setColors(uint8_t r, uint8_t g, uint8_t b, const uint8_t* textRgb) {
  // Keep ribbon vibrant on OLED/IPS black while preserving hue
  int mx = max((int)r, max((int)g, (int)b));
  if (mx < 150) {
    if (mx == 0) {
      r = 210; g = 96; b = 82;
    } else {
      float k = 150.0f / mx;
      r = (uint8_t)min(255, (int)(r * k));
      g = (uint8_t)min(255, (int)(g * k));
      b = (uint8_t)min(255, (int)(b * k));
    }
  }
  acc_[0] = r; acc_[1] = g; acc_[2] = b;
  if (textRgb) {
    customText_ = true;
    text_[0] = textRgb[0];
    text_[1] = textRgb[1];
    text_[2] = textRgb[2];
  } else {
    customText_ = false;
  }
  buildPalette();
}

void VinylRenderer::buildPalette() {
  palRibbon_ = fb_->rgb(acc_[0], acc_[1], acc_[2]);
  palRim_ = fb_->rgb((uint8_t)(acc_[0] * 0.35f), (uint8_t)(acc_[1] * 0.35f), (uint8_t)(acc_[2] * 0.35f));
  if (customText_) {
    palText_ = fb_->rgb(text_[0], text_[1], text_[2]);
  } else {
    palText_ = fb_->rgb((uint8_t)(acc_[0] * 0.20f), (uint8_t)(acc_[1] * 0.16f), (uint8_t)(acc_[2] * 0.18f));
  }
}

void VinylRenderer::update(float dt) {
  angle_ += spin_ * dt * (PI_F / 180.0f);
  while (angle_ >= 2 * PI_F) angle_ -= 2 * PI_F;
  while (angle_ < 0) angle_ += 2 * PI_F;
}

void VinylRenderer::render() {
  uint16_t* px = fb_->px;
  fb_->clear();

  // ---- Outer accent ribbon (r = 84..119) with subtle rim lines
  fb_->disc(CX, CY, R_OUTER, palRim_);
  fb_->disc(CX, CY, R_OUTER - 1, palRibbon_);
  fb_->disc(CX, CY, R_RIBBON_IN, palRim_);

  // ---- Album cover disc (r = 12..83) rotating clockwise with the ribbon
  const float invScale = (COVER_SIZE * 0.5f) / (float)(R_COVER + 1);
  const float c = cosf(angle_) * invScale;
  const float s = sinf(angle_) * invScale;
  const int32_t ci = (int32_t)(c * 65536);
  const int32_t si = (int32_t)(s * 65536);
  const int32_t mid = (COVER_SIZE / 2) << 16;
  const Dir mk1 = dirOf(angle_), mk2 = dirOf(angle_ + 0.45f);
  const uint16_t labelA = fb_->rgb((uint8_t)(acc_[0] * 0.50f), (uint8_t)(acc_[1] * 0.50f), (uint8_t)(acc_[2] * 0.50f));
  const uint16_t labelB = fb_->rgb((uint8_t)(acc_[0] * 0.72f), (uint8_t)(acc_[1] * 0.72f), (uint8_t)(acc_[2] * 0.72f));

  for (int dy = -R_COVER; dy <= R_COVER; dy++) {
    const int y = CY + dy;
    const int h = (int)sqrtf((float)(R_COVER * R_COVER - dy * dy));
    uint16_t* row = px + y * SCREEN;
    if (cover_) {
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
        uint16_t col = (r2 / 140 & 1) ? labelA : labelB;
        if (inWedge(dx, dy, mk1, mk2)) col = palText_;
        row[CX + dx] = col;
      }
    }
  }

  // ---- Center spindle hole matching the ribbon accent
  fb_->disc(CX, CY, R_HOLE_RIM, palRim_);
  fb_->disc(CX, CY, R_HOLE, palRibbon_);

  drawRing();
}

void VinylRenderer::drawRing() {
  if (!ring_) return;
  const int shift = ((int)lroundf(angle_ * (RING_W / (2.0f * PI_F)))) & (RING_W - 1);
  for (int v = 0; v < RING_H; v++) {
    const float rOuter = R_TEXT_OUT - v * R_TEXT_STEP;
    const int32_t R_q4a = (int32_t)lroundf(rOuter * 16.0f);
    const int32_t R_q4b = (int32_t)lroundf((rOuter - R_TEXT_STEP * 0.5f) * 16.0f);
    const uint8_t* row = ring_ + v * RING_STRIDE;
    for (int bx = 0; bx < RING_STRIDE; bx++) {
      const uint8_t byte = row[bx];
      if (!byte) continue;
      for (int bit = 0; bit < 8; bit++) {
        if (!(byte & (0x80 >> bit))) continue;
        const int u = (bx * 8 + bit + shift) & (RING_W - 1);
        const int32_t tx = trig_[u], ty = trig_[RING_W + u];
        fb_->put(CX + ((R_q4a * tx + 131072) >> 18), CY + ((R_q4a * ty + 131072) >> 18), palText_);
        fb_->put(CX + ((R_q4b * tx + 131072) >> 18), CY + ((R_q4b * ty + 131072) >> 18), palText_);
      }
    }
  }
}
