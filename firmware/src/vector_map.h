#pragma once
#include "config.h"

// Validate the complete v1 packet before it can replace the displayed map.
inline bool validMap(const uint8_t* data, size_t size) {
  if (size < 12 || size > MAP_MAX_BYTES || data[0] != 1 || data[1] > 2) return false;
  size_t pos = 12;
  for (unsigned i = 0; i < data[3]; ++i) {
    if (pos + 2 > size || data[pos] > 2) return false;
    size_t points = data[pos + 1];
    pos += 2;
    if (points < 2 || pos + 2 * points > size) return false;
    for (size_t j = 0; j < 2 * points; ++j) {
      if (data[pos++] > SCREEN) return false;
    }
  }
  return pos == size;
}

struct FrameBuf;
void drawMap(FrameBuf& fb, const uint8_t* data, uint8_t timeOfDay);
