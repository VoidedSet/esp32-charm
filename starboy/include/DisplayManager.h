#pragma once
#include "Types.h"

class DisplayManager {
 public:
  bool begin();
  void setPanel(bool on);
  void render(uint32_t now, Mode mode, Mood mood, uint8_t fitness,
              const Motion& motion, bool playing, const char* title, const char* artist);

 private:
  void loadRoads();
  void drawMap(uint32_t now);
  void drawEyes(uint32_t now, Mood mood, uint8_t fitness, const Motion& motion);
  void drawRecord(uint32_t dt, bool playing, const char* title, const char* artist);
  bool ready_ = false, on_ = false, requestedOn_ = false;
  uint32_t transitionAt_ = 0, transitionMs_ = 0;
  uint32_t previous_ = 0;
  float phase_ = 0, gazeX_ = 0, gazeY_ = 0;
  uint8_t roads_[192][4] = {};
  uint16_t roadCount_ = 0;
};
