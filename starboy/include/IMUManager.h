#pragma once
#include "Types.h"

class IMUManager {
 public:
  bool begin(uint32_t now);
  void update(uint32_t now);
  const Motion& motion() const { return motion_; }
  Gesture takeGesture();
  bool inject(const char* name, uint32_t now);

 private:
  void sample(uint32_t now, const uint8_t* raw);
  void tap(uint32_t now, uint8_t source);
  void emit(Gesture gesture, uint32_t now);
  Motion motion_;
  Gesture pending_ = Gesture::NONE;
  uint8_t address_ = 0;
  uint32_t sampleAt_ = 0, tapAt_ = 0, frontAt_ = 0;
  uint32_t burstAt_ = 0, peakAt_ = 0, shakeAt_ = 0;
  uint8_t peaks_ = 0;
  bool primed_ = false, frontPending_ = false, calmPending_ = false;
  bool simulatedMove_ = false;
};
