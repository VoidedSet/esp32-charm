#include "BuzzerManager.h"
#include "config.h"
#include <Arduino.h>

// Passive piezo only. Keep the pin untouched on builds without a buzzer.
#if ENABLE_BUZZER
namespace {
constexpr uint8_t kChannel = 3;
void toneHz(uint32_t hz) {
  if (hz) ledcWriteTone(kChannel, hz);
  else ledcWrite(kChannel, 0);
}
}
#endif

void BuzzerManager::begin() {
#if ENABLE_BUZZER
  ledcSetup(kChannel, 1600, 10);
  ledcAttachPin(cfg::PIN_BUZZER, kChannel);
  toneHz(0);
#endif
}

void BuzzerManager::chirp(uint32_t now) {
#if ENABLE_BUZZER
  started_ = now;
  phase_ = 1;
  toneHz(1568);
#endif
}

void BuzzerManager::update(uint32_t now) {
#if ENABLE_BUZZER
  if (!phase_) return;
  const uint32_t elapsed = now - started_;
  if (elapsed >= 105) {
    phase_ = 0;
    toneHz(0);
  } else if (phase_ == 1 && elapsed >= 45) {
    phase_ = 2;
    toneHz(2093);
  }
#endif
}
