#pragma once
#include <stdint.h>
#include "fb.h"

// Real-time OpenStreetMap vector-polyline renderer for the 240x240 GC9A01 display.
class MapRenderer {
 public:
  void begin(FrameBuf* fb);
  void setMapData(const uint8_t* data, uint16_t len);
  void setTimeOfDay(uint8_t tod);
  void setFallbackPin(uint8_t r, uint8_t g, uint8_t b);
  void update(float dt);
  void render();

 private:
  FrameBuf* fb_ = nullptr;
  const uint8_t* data_ = nullptr;
  uint16_t len_ = 0;
  uint8_t tod_ = 2; // 0=day, 1=evening, 2=night
  uint8_t pinR_ = 249, pinG_ = 159, pinB_ = 5;
  float pulsePhase_ = 0.0f;
};
