#pragma once
#include <stdint.h>

class BuzzerManager {
 public:
  void begin();
  void chirp(uint32_t now);
  void update(uint32_t now);

 private:
  uint32_t started_ = 0;
  uint8_t phase_ = 0;
};
