#pragma once
#include <stdint.h>

namespace beacon {
struct Frame {
  uint8_t bytes[31] = {};
  uint8_t length = 0;
  uint8_t address[6] = {};  // NimBLE byte order, Apple only
};
bool apple(Frame& frame, const char* publicKeyHex);
bool google(Frame& frame, const char* eidHex, uint8_t hashedFlags);
}
