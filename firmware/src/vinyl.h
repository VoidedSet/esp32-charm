#pragma once
#include "config.h"
#include "fb.h"

class VinylRenderer {
 public:
  bool begin(FrameBuf* fb);                       // allocates LUTs once
  void setCover(const uint8_t* rgb565, bool coverWordsMatchFb) { cover_ = (const uint16_t*)rgb565; (void)coverWordsMatchFb; }
  void clearCover() { cover_ = nullptr; }
  void setRing(const uint8_t* bits) { ring_ = bits; }
  void setAccent(uint8_t r, uint8_t g, uint8_t b);
  void setSpin(float degPerSec) { spin_ = degPerSec; }
  void update(float dt);
  void render();

 private:
  void buildPalette();
  void drawRing();

  FrameBuf* fb_ = nullptr;
  const uint16_t* cover_ = nullptr;     // COVER_SIZE^2 words, already in framebuffer word order
  const uint8_t* ring_ = nullptr;       // RING_BYTES
  uint8_t acc_[3] = {255, 176, 0};
  float spin_ = 120.0f;
  float angle_ = 0;                     // cover angle, radians, clockwise
  float ringPos_ = 0;                   // ring offset in columns (decreasing = counter-clockwise)
  float sweep_ = 0;                     // accent sweep angle, radians

  uint16_t pal_[8];                     // 0 unused/black,1 grooveA,2 grooveB,3 glareA,4 glareB,5 accent,6 accent bright,7 text
  uint8_t* zone_ = nullptr;             // r^2 -> palette index
  int16_t* trig_ = nullptr;             // [RING_W] sin, [RING_W] cos (Q14)
};
