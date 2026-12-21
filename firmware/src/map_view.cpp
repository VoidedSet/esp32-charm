#include "map_view.h"

namespace {
// Sleek colorful dark editorial road palette harmonized with Charm's aesthetic
constexpr uint8_t BG_RGB[3] = {13, 17, 25};
constexpr uint8_t ROAD_RGB[3][3] = {
  {62, 76, 102},    // 0: minor alleys
  {142, 166, 204},  // 1: secondary streets
  {244, 194, 116},  // 2: major golden-amber avenues
};
}  // namespace

void MapRenderer::begin(FrameBuf* fb) {
  fb_ = fb;
  pulsePhase_ = 0.0f;
}

void MapRenderer::setMapData(const uint8_t* data, uint16_t len) {
  data_ = data;
  len_ = len;
}

void MapRenderer::setTimeOfDay(uint8_t tod) {
  tod_ = tod % 3;
}

void MapRenderer::setFallbackPin(uint8_t r, uint8_t g, uint8_t b) {
  pinR_ = r;
  pinG_ = g;
  pinB_ = b;
}

void MapRenderer::update(float dt) {
  pulsePhase_ += dt * 0.35f;
  if (pulsePhase_ >= 1.0f) pulsePhase_ -= 1.0f;
}

void MapRenderer::render() {
  if (!fb_ || !fb_->px) return;

  bool hasPacket = (data_ != nullptr && len_ >= 12 && data_[0] == 1);
  uint8_t pr = hasPacket ? data_[8] : pinR_;
  uint8_t pg = hasPacket ? data_[9] : pinG_;
  uint8_t pb = hasPacket ? data_[10] : pinB_;

  const uint16_t bgCol = fb_->rgb(BG_RGB[0], BG_RGB[1], BG_RGB[2]);
  for (int y = 0; y < SCREEN; y++) {
    fb_->hline(y, 0, SCREEN - 1, bgCol);
  }

  // Plot vector polylines in 3 class passes (minor -> secondary -> major)
  if (hasPacket) {
    const uint8_t roadCount = data_[3];
    const uint16_t roadCols[3] = {
      fb_->rgb(ROAD_RGB[0][0], ROAD_RGB[0][1], ROAD_RGB[0][2]),
      fb_->rgb(ROAD_RGB[1][0], ROAD_RGB[1][1], ROAD_RGB[1][2]),
      fb_->rgb(ROAD_RGB[2][0], ROAD_RGB[2][1], ROAD_RGB[2][2]),
    };
    const int widths[3] = {1, 2, 3};

    for (uint8_t pass = 0; pass < 3; pass++) {
      uint16_t off = 12;
      for (uint8_t i = 0; i < roadCount && off + 2 <= len_; i++) {
        uint8_t cls = data_[off++];
        uint8_t n = data_[off++];
        if (off + (uint16_t)n * 2 > len_) break;
        if (cls == pass && n >= 2) {
          for (uint8_t j = 0; j + 1 < n; j++) {
            int x0 = data_[off + j * 2];
            int y0 = data_[off + j * 2 + 1];
            int x1 = data_[off + (j + 1) * 2];
            int y1 = data_[off + (j + 1) * 2 + 1];
            fb_->drawLine(x0, y0, x1, y1, roadCols[pass], widths[pass]);
          }
        }
        off += (uint16_t)n * 2;
      }
    }
  }

  // Miniature charm-face avatar at center (no radar rings)
  const uint16_t pinCol = fb_->rgb(pr, pg, pb);
  const uint16_t rimCol = fb_->blend565(pinCol, bgCol, 0.45f);
  fb_->drawCircleOutline(CX, CY, 11, rimCol);
  fb_->disc(CX, CY, 10, fb_->rgb(5, 6, 10));
  const bool blinking = pulsePhase_ > 0.94f;
  if (blinking) {
    fb_->hline(CY, CX - 6, CX - 2, pinCol);
    fb_->hline(CY, CX + 2, CX + 6, pinCol);
  } else {
    fb_->disc(CX - 4, CY, 2, pinCol);
    fb_->disc(CX + 4, CY, 2, pinCol);
  }
}
