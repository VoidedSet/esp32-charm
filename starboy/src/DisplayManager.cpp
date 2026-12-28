#include "DisplayManager.h"
#include "config.h"
#include <Arduino_GFX_Library.h>
#include <LittleFS.h>
#include <math.h>
#include <string.h>

namespace {
constexpr int C = cfg::SCREEN / 2;
constexpr uint16_t ink = 0x0000, snow = 0xffff, mint = 0x5ff6, iris = 0x91ff;
constexpr uint16_t pink = 0xfb53, gold = 0xfe28, slate = 0x4290;
constexpr float turn = 6.2831853f;
Arduino_ESP32SPI bus(cfg::PIN_DC, cfg::PIN_CS, cfg::PIN_SCLK, cfg::PIN_MOSI, -1);
Arduino_GC9A01 panel(&bus, cfg::PIN_RST, 0, false);  // PANEL_INVERT selects the actual controller command.
Arduino_Canvas frame(cfg::SCREEN, cfg::SCREEN, &panel);

// Use the built-in 6x8 font. Keep labels inside the round display and never
// read past the visible prefix of a metadata field.
void label(const char* s, int y, int limit, int scale, uint16_t color) {
  if (!s) return;
  int n = 0;
  while (n < limit && s[n]) ++n;
  frame.setTextColor(color);
  frame.setTextSize(scale);
  frame.setCursor(C - n * 3 * scale, y);
  for (int i = 0; i < n; ++i) frame.write(s[i] >= 32 && s[i] <= 126 ? s[i] : '?');
}

void star(int x, int y, int radius) {
  for (int i = -radius; i <= radius; ++i) {
    int w = radius - abs(i);
    w = w * w / (2 * radius);
    frame.drawFastHLine(x - w, y + i, 2 * w + 1, snow);
  }
}

void spiral(int x, int y, float phase) {
  int px = x, py = y;
  for (int i = 1; i <= 48; ++i) {
    const float a = phase + i * 0.31f;
    int nx = x + lroundf(i * 0.5f * cosf(a)), ny = y + lroundf(i * 0.5f * sinf(a));
    frame.drawLine(px, py, nx, ny, mint);
    frame.fillCircle(nx, ny, 2, mint);
    px = nx;
    py = ny;
  }
}
}  // namespace

bool DisplayManager::begin() {
  if (ready_) return true;
  if (!frame.begin(40000000)) return false;
  panel.invertDisplay(PANEL_INVERT != 0);
  frame.setTextWrap(false);
  frame.fillScreen(ink);
  frame.flush();
  loadRoads();
  ready_ = on_ = requestedOn_ = true;
  return true;
}

void DisplayManager::setPanel(bool on) {
  if (!ready_) return;
  requestedOn_ = on;
  // GFX displayOn/Off block for 120 ms. Service that guard period in loop()
  // instead, including rapid reversals while a sleep command is settling.
  const uint32_t now = millis();
  if (now - transitionAt_ < transitionMs_) return;
  transitionMs_ = 0;
  if (on_ == on) return;
  bus.sendCommand(on ? GC9A01_SLPOUT : GC9A01_SLPIN);
  transitionAt_ = now;
  transitionMs_ = on ? GC9A01_SLPOUT_DELAY : GC9A01_SLPIN_DELAY;
  on_ = on;
}

// /roads.bin: ASCII SB01, then 1..192 packed x0,y0,x1,y1 byte records.
// Only preprojected screen coordinates are accepted. Format an uninitialized
// filesystem once so first boot does not leave LittleFS unavailable.
void DisplayManager::loadRoads() {
  if (!LittleFS.begin(true)) return;
  File f = LittleFS.open("/roads.bin", "r");
  const size_t n = f ? f.size() : 0;
  uint8_t magic[4];
  if (n >= 8 && n <= 4 + sizeof(roads_) && n % 4 == 0 &&
      f.read(magic, 4) == 4 && memcmp(magic, "SB01", 4) == 0 &&
      f.read(reinterpret_cast<uint8_t*>(roads_), n - 4) == n - 4) {
    roadCount_ = (n - 4) / 4;
    for (uint16_t i = 0; i < roadCount_; ++i) {
      for (uint8_t v : roads_[i]) if (v >= cfg::SCREEN) roadCount_ = 0;
    }
  }
  f.close();
  LittleFS.end();
}

void DisplayManager::drawMap(uint32_t now) {
  for (int i = 0; i < cfg::SCREEN; i += 24) {
    frame.drawFastHLine(0, i, cfg::SCREEN, 0x10a4);
    frame.drawFastVLine(i, 0, cfg::SCREEN, 0x10a4);
  }
  for (uint16_t i = 0; i < roadCount_; ++i) {
    const uint8_t* p = roads_[i];
    frame.drawLine(p[0], p[1], p[2], p[3], slate);
    if (p[0] < 239 && p[2] < 239) frame.drawLine(p[0]+1, p[1], p[2]+1, p[3], slate);
  }
  frame.drawCircle(C, C, 12 + (now % 1500) / 100, mint);
  frame.fillCircle(C, C, 9, snow);
  frame.fillCircle(C, C, 6, 0x24bf);
  frame.fillRoundRect(62, 182, 116, 20, 10, ink);
  label(roadCount_ ? "OFFLINE MAP" : "NO ROAD DATA", 188, 16, 1, mint);
}

void DisplayManager::drawRecord(uint32_t dt, bool playing, const char* title, const char* artist) {
  if (playing) phase_ = fmodf(phase_ + dt * 0.00349f, turn);
  constexpr int y = 96;
  frame.fillCircle(C, y, 77, 0x10a4);
  for (int r = 35; r <= 77; r += 4) frame.drawCircle(C, y, r, 0x2127);
  for (int side : {-1, 1}) {
    for (int i = -6; i <= 6; ++i) {
      const float a = phase_ + i * 0.016f;
      const float x = side * cosf(a), v = side * sinf(a);
      frame.drawLine(C + x*35, y + v*35, C + x*74, y + v*74, i ? slate : mint);
    }
  }
  frame.fillCircle(C, y, 32, playing ? mint : iris);
  frame.drawCircle(C, y, 27, ink);
  frame.fillCircle(C + 17*cosf(phase_), y + 17*sinf(phase_), 3, snow);
  frame.fillCircle(C, y, 5, ink);
  label(playing ? "PLAY" : "PAUSE", y+9, 5, 1, ink);
  label(title && *title ? title : "SPOTIFY", 182, 14, 2, snow);
  label(artist, 205, 23, 1, mint);
}

void DisplayManager::drawEyes(uint32_t now, Mood mood, uint8_t fitness, const Motion& m) {
  const bool lazy = fitness == 0, fit = fitness == 2;
  const bool calm = mood == Mood::CALM_BREATHE, happy = mood == Mood::HAPPY_PAT;
  const bool asleep = mood == Mood::SLEEPY;
  const bool yawning = lazy && mood == Mood::NORMAL && now % 11200 >= 9800;
  const float breath = sinf(turn * (now % 4800) / 4800);
  const float ease = fminf(1, (now - previous_) / 120.f);
  gazeX_ += (m.pupilX - gazeX_) * ease;
  gazeY_ += (m.pupilY - gazeY_) * ease;
  const int y = 111 + lroundf((calm ? 8 : 3) * breath);
  const int blink = now % (lazy ? 3100 : fit ? 4900 : 4050);
  const float open = fminf(1, fabsf(blink - 1200.f) / (lazy ? 225 : 95));
  const int h = 6 + lroundf(open * (lazy ? 34 : fit ? 75 : 59));
  const uint16_t color = calm ? mint : fit ? gold : iris;
  if (calm) {
    frame.drawCircle(C, C, 100 + 13 * breath, 0x128a);
    frame.drawCircle(C, C, 102 + 13 * breath, mint);
  }
  for (int side : {-1, 1}) {
    const int x = C + side * 46;
    if (mood == Mood::DIZZY_SHAKE) {
      spiral(x, y, side * (now % 750) * turn / 750);
    } else if (happy || asleep || yawning || calm) {
      for (int i = -24; i <= 24; i += 2) {
        const int curve = (i * i - 280) / (happy ? 26 : 56);
        frame.fillCircle(x+i, y + (happy ? curve : -curve), 5, happy ? pink : color);
      }
      if (happy) frame.fillRoundRect(x + side * 12 - 13, y+28, 26, 10, 5, pink);
    } else {
      const int r = h < 54 ? h / 2 : 27;
      frame.fillRoundRect(x-27, y-h/2, 54, h, r, color);
      if (h > 25) {
        const int px = x + lroundf(10 * gazeX_);
        const int py = y + lroundf((h - 26) * .23f * gazeY_);
        frame.fillCircle(px, py, 12, ink);
        frame.fillCircle(px-4, py-4, 4, snow);
        if (fit) star(x+13, y-h/4, 7 + (now / 160) % 4);
      }
    }
  }
  if (yawning) {
    const float amount = sinf((now % 11200 - 9800) * 3.14159f / 1400);
    frame.drawCircle(C, 157, 3 + amount * 12, pink);
  } else if (asleep) {
    label("z Z", 54 + 5 * breath, 3, 2, slate);
  } else if (happy || fit) {
    for (int i = -11; i <= 11; ++i) frame.fillCircle(C+i, y+42-i*i/18, 2, snow);
  }
}

void DisplayManager::render(uint32_t now, Mode mode, Mood mood, uint8_t fitness,
                            const Motion& motion, bool playing, const char* title, const char* artist) {
  if (!requestedOn_) return;
  if (transitionMs_) setPanel(true);
  if (!on_ || transitionMs_) return;
  frame.fillScreen(ink);
  switch (mode) {
    case Mode::EYES:    drawEyes(now, mood, fitness, motion); break;
    case Mode::SPOTIFY: drawRecord(now - previous_, playing, title, artist); break;
    case Mode::MAP:     drawMap(now); break;
  }
  previous_ = now;
  frame.flush();
}
