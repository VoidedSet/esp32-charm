#pragma once
// Raw RGB565 framebuffer helpers. The buffer is owned by an LGFX_Sprite; whether
// its words are byte-swapped is detected at boot (see main.cpp) so we never guess.
#include <Arduino.h>
#include <math.h>
#include <string.h>
#include "config.h"

struct FrameBuf {
  uint16_t* px = nullptr;
  bool swapped = true;   // true: stored byte-swapped (panel order)

  uint16_t rgb(uint8_t r, uint8_t g, uint8_t b) const {
    uint16_t v = ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3);
    return swapped ? (uint16_t)((v >> 8) | (v << 8)) : v;
  }
  void clear() { memset(px, 0, SCREEN * SCREEN * 2); }

  // inclusive horizontal span, clipped
  inline void hline(int y, int x0, int x1, uint16_t c) {
    if ((unsigned)y >= (unsigned)SCREEN) return;
    if (x0 < 0) x0 = 0;
    if (x1 >= SCREEN) x1 = SCREEN - 1;
    uint16_t* row = px + y * SCREEN;
    for (int x = x0; x <= x1; x++) row[x] = c;
  }
  inline void put(int x, int y, uint16_t c) {
    if ((unsigned)x < (unsigned)SCREEN && (unsigned)y < (unsigned)SCREEN) px[y * SCREEN + x] = c;
  }
  // filled disc / helper via spans
  void disc(int cx, int cy, int r, uint16_t c) {
    for (int dy = -r; dy <= r; dy++) {
      int h = (int)sqrtf((float)(r * r - dy * dy));
      hline(cy + dy, cx - h, cx + h, c);
    }
  }
  // blank everything outside radius r around the screen centre (iris wipe)
  void maskOutside(int r) {
    if (r >= 120) return;
    for (int y = 0; y < SCREEN; y++) {
      int dy = y - CY;
      uint16_t* row = px + y * SCREEN;
      if (r <= 0 || abs(dy) >= r) { memset(row, 0, SCREEN * 2); continue; }
      int h = (int)sqrtf((float)(r * r - dy * dy));
      if (CX - h > 0) memset(row, 0, (CX - h) * 2);
      if (CX + h + 1 < SCREEN) memset(row + CX + h + 1, 0, (SCREEN - (CX + h + 1)) * 2);
    }
  }
};

inline uint32_t rnd(uint32_t n) { return n ? esp_random() % n : 0; }
inline float rndf() { return (esp_random() & 0xFFFF) / 65535.0f; }
inline float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }
