#pragma once
#include "config.h"
#include "fb.h"

class VinylRenderer {
 public:
  bool begin(FrameBuf* fb);                       // allocates LUTs once
  void setCover(const uint8_t* rgb565, bool coverWordsMatchFb) { cover_ = (const uint16_t*)rgb565; (void)coverWordsMatchFb; }
  void clearCover() { cover_ = nullptr; }
  void setRing(const uint8_t* bits) { ring_ = bits; }
  void setAccent(uint8_t r, uint8_t g, uint8_t b) { setColors(r, g, b, nullptr); }
  void setColors(uint8_t r, uint8_t g, uint8_t b, const uint8_t* textRgb = nullptr);
  void setSpin(float degPerSec) { spin_ = degPerSec; }
  void update(float dt);
  void render();

 private:
  void buildPalette();
  void drawRing();

  FrameBuf* fb_ = nullptr;
  const uint16_t* cover_ = nullptr;     // COVER_SIZE^2 words, already in framebuffer word order
  const uint8_t* ring_ = nullptr;       // RING_BYTES
  uint8_t acc_[3] = {242, 92, 80};
  uint8_t text_[3] = {48, 16, 18};
  bool customText_ = false;
  float spin_ = 44.0f;
  float angle_ = 0;                     // disc angle, radians, clockwise

  uint16_t palRibbon_ = 0;
  uint16_t palRim_ = 0;
  uint16_t palText_ = 0;
  int16_t* trig_ = nullptr;             // [RING_W] sin, [RING_W] cos (Q14)
};
