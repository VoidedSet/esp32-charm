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

  inline uint16_t raw565(uint16_t v) const {
    return swapped ? (uint16_t)((v >> 8) | (v << 8)) : v;
  }
  inline uint16_t rgb(uint8_t r, uint8_t g, uint8_t b) const {
    uint16_t v = ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3);
    return raw565(v);
  }
  inline uint16_t hue565(float p) const {
    return rgb((uint8_t)(128 + 127 * sinf(p)),
               (uint8_t)(128 + 127 * sinf(p + 2.094f)),
               (uint8_t)(128 + 127 * sinf(p + 4.189f)));
  }
  inline uint16_t blend565(uint16_t a, uint16_t b, float t) const {
    if (t < 0.0f) t = 0.0f; else if (t > 1.0f) t = 1.0f;
    uint16_t ua = raw565(a), ub = raw565(b);
    uint8_t ar = (ua >> 11) & 0x1F, ag = (ua >> 5) & 0x3F, ab = ua & 0x1F;
    uint8_t br = (ub >> 11) & 0x1F, bg = (ub >> 5) & 0x3F, bb = ub & 0x1F;
    uint16_t out = ((uint16_t)((uint8_t)(ar + (br - ar) * t) & 0x1F) << 11) |
                   ((uint16_t)((uint8_t)(ag + (bg - ag) * t) & 0x3F) << 5) |
                    (uint16_t)((uint8_t)(ab + (bb - ab) * t) & 0x1F);
    return raw565(out);
  }

  void clear() { memset(px, 0, SCREEN * SCREEN * 2); }

  // inclusive horizontal span, clipped
  inline void hline(int y, int x0, int x1, uint16_t c) {
    if ((unsigned)y >= (unsigned)SCREEN) return;
    if (x0 > x1) return;
    if (x0 < 0) x0 = 0;
    if (x1 >= SCREEN) x1 = SCREEN - 1;
    uint16_t* row = px + y * SCREEN;
    for (int x = x0; x <= x1; x++) row[x] = c;
  }
  inline void put(int x, int y, uint16_t c) {
    if ((unsigned)x < (unsigned)SCREEN && (unsigned)y < (unsigned)SCREEN) px[y * SCREEN + x] = c;
  }
  void fillRect(int x, int y, int w, int h, uint16_t c) {
    if (w <= 0 || h <= 0) return;
    int y0 = y < 0 ? 0 : y;
    int y1 = (y + h - 1 >= SCREEN) ? SCREEN - 1 : (y + h - 1);
    for (int yy = y0; yy <= y1; yy++) hline(yy, x, x + w - 1, c);
  }
  void disc(int cx, int cy, int r, uint16_t c) {
    if (r < 0) return;
    for (int dy = -r; dy <= r; dy++) {
      int h = (int)sqrtf((float)(r * r - dy * dy));
      hline(cy + dy, cx - h, cx + h, c);
    }
  }
  inline void fillCircle(int cx, int cy, int r, uint16_t c) { disc(cx, cy, r, c); }

  void fillTriangle(int x0, int y0, int x1, int y1, int x2, int y2, uint16_t c) {
    if (y0 > y1) { int t = y0; y0 = y1; y1 = t; t = x0; x0 = x1; x1 = t; }
    if (y1 > y2) { int t = y1; y1 = y2; y2 = t; t = x1; x1 = x2; x2 = t; }
    if (y0 > y1) { int t = y0; y0 = y1; y1 = t; t = x0; x0 = x1; x1 = t; }
    if (y0 == y2) {
      int a = x0 < x1 ? (x0 < x2 ? x0 : x2) : (x1 < x2 ? x1 : x2);
      int b = x0 > x1 ? (x0 > x2 ? x0 : x2) : (x1 > x2 ? x1 : x2);
      hline(y0, a, b, c);
      return;
    }
    int totalH = y2 - y0;
    for (int y = y0; y <= y2; y++) {
      bool second = y > y1 || y1 == y0;
      int segH = second ? (y2 - y1) : (y1 - y0);
      if (segH == 0) continue;
      float alpha = (float)(y - y0) / totalH;
      float beta  = (float)(y - (second ? y1 : y0)) / segH;
      int ax = x0 + (int)((x2 - x0) * alpha);
      int bx = second ? (x1 + (int)((x2 - x1) * beta)) : (x0 + (int)((x1 - x0) * beta));
      if (ax > bx) { int t = ax; ax = bx; bx = t; }
      hline(y, ax, bx, c);
    }
  }

  // Compact 5x7 matrix glyph (supports A-Z and 0-9) with optional integer scaling
  void drawMatrixChar(int x, int y, char ch, uint16_t c, int scale = 1) {
    static const uint8_t GLYPHS[36][5] = {
      {0x7E,0x11,0x11,0x11,0x7E}, {0x7F,0x49,0x49,0x49,0x36}, {0x3E,0x41,0x41,0x41,0x22}, // A B C
      {0x7F,0x41,0x41,0x22,0x1C}, {0x7F,0x49,0x49,0x49,0x41}, {0x7F,0x09,0x09,0x09,0x01}, // D E F
      {0x3E,0x41,0x49,0x49,0x7A}, {0x7F,0x08,0x08,0x08,0x7F}, {0x00,0x41,0x7F,0x41,0x00}, // G H I
      {0x20,0x40,0x41,0x3F,0x01}, {0x7F,0x08,0x14,0x22,0x41}, {0x7F,0x40,0x40,0x40,0x40}, // J K L
      {0x7F,0x02,0x0C,0x02,0x7F}, {0x7F,0x04,0x08,0x10,0x7F}, {0x3E,0x41,0x41,0x41,0x3E}, // M N O
      {0x7F,0x09,0x09,0x09,0x06}, {0x3E,0x41,0x51,0x21,0x5E}, {0x7F,0x09,0x19,0x29,0x46}, // P Q R
      {0x46,0x49,0x49,0x49,0x31}, {0x01,0x01,0x7F,0x01,0x01}, {0x3F,0x40,0x40,0x40,0x3F}, // S T U
      {0x1F,0x20,0x40,0x20,0x1F}, {0x3F,0x40,0x38,0x40,0x3F}, {0x63,0x14,0x08,0x14,0x63}, // V W X
      {0x07,0x08,0x70,0x08,0x07}, {0x61,0x51,0x49,0x45,0x43},                             // Y Z
      {0x3E,0x51,0x49,0x45,0x3E}, {0x00,0x42,0x7F,0x40,0x00}, {0x42,0x61,0x51,0x49,0x46}, // 0 1 2
      {0x21,0x41,0x45,0x4B,0x31}, {0x18,0x14,0x12,0x7F,0x10}, {0x27,0x45,0x45,0x45,0x39}, // 3 4 5
      {0x3C,0x4A,0x49,0x49,0x30}, {0x01,0x71,0x09,0x05,0x03}, {0x36,0x49,0x49,0x49,0x36}, // 6 7 8
      {0x06,0x49,0x49,0x29,0x1E}                                                          // 9
    };
    int idx = -1;
    if (ch >= 'A' && ch <= 'Z') idx = ch - 'A';
    else if (ch >= 'a' && ch <= 'z') idx = ch - 'a';
    else if (ch >= '0' && ch <= '9') idx = 26 + (ch - '0');
    if (idx < 0) return;
    if (scale < 1) scale = 1;
    for (int col = 0; col < 5; col++) {
      uint8_t bits = GLYPHS[idx][col];
      for (int row = 0; row < 7; row++) {
        if (bits & (1 << row)) {
          if (scale == 1) put(x + col, y + row, c);
          else fillRect(x + col * scale, y + row * scale, scale, scale, c);
        }
      }
    }
  }

  // Draw an uppercase/digit/space string horizontally centered at (cx, y)
  void drawText(int cx, int y, const char* s, uint16_t c, int scale = 1) {
    if (!s || !*s) return;
    if (scale < 1) scale = 1;
    int len = (int)strlen(s);
    int step = 6 * scale;
    int totalW = len * step - scale;
    int x0 = cx - totalW / 2;
    for (int i = 0; i < len; i++) {
      if (s[i] != ' ') drawMatrixChar(x0 + i * step, y, s[i], c, scale);
    }
  }

  void drawLine(int x0, int y0, int x1, int y1, uint16_t c, int thickness = 1) {
    int dx = abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    int dy = -abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    int err = dx + dy;
    const int rad = thickness > 1 ? (thickness / 2) : 0;
    for (;;) {
      if (rad == 0) put(x0, y0, c);
      else disc(x0, y0, rad, c);
      if (x0 == x1 && y0 == y1) break;
      int e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  void drawCircleOutline(int cx, int cy, int r, uint16_t c) {
    if (r <= 0) return;
    int x = r, y = 0, err = 1 - r;
    while (x >= y) {
      put(cx + x, cy + y, c); put(cx + y, cy + x, c);
      put(cx - y, cy + x, c); put(cx - x, cy + y, c);
      put(cx - x, cy - y, c); put(cx - y, cy - x, c);
      put(cx + y, cy - x, c); put(cx + x, cy - y, c);
      y++;
      if (err < 0) err += 2 * y + 1;
      else { x--; err += 2 * (y - x) + 1; }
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
