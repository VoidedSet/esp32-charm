#pragma once
#include "Types.h"

class BLEManager {
 public:
  bool begin();
  void update(uint32_t now);
  bool connected() const;
  bool takeCommand(Command& command);
  void notify(Event type, uint8_t value);
  void setSos(bool active);
 private:
  bool sos_ = false, broadcast_ = false, restart_ = true;
  uint32_t changed_ = 0;
};
