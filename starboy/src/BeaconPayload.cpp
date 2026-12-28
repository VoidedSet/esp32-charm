#include "BeaconPayload.h"
#include <string.h>

namespace {
int nibble(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  return -1;
}
bool decode(const char* hex, uint8_t* dest, size_t count) {
  if (!hex || strlen(hex) != count * 2) return false;
  uint8_t any = 0;
  for (size_t i = 0; i < count; ++i) {
    int hi = nibble(hex[2*i]), lo = nibble(hex[2*i+1]);
    if (hi < 0 || lo < 0) return false;
    dest[i] = (hi << 4) | lo;
    any |= dest[i];
  }
  return any != 0;
}
}

bool beacon::apple(Frame& frame, const char* publicKeyHex) {
  frame = Frame{};
  uint8_t key[28];
  if (!decode(publicKeyHex, key, sizeof key)) return false;
  const uint8_t prefix[] = {0x1e, 0xff, 0x4c, 0x00, 0x12, 0x19, 0x00};
  memcpy(frame.bytes, prefix, sizeof prefix);
  memcpy(frame.bytes + sizeof prefix, key + 6, 22);
  frame.bytes[29] = key[0] >> 6;
  for (int i = 0; i < 6; ++i) frame.address[5-i] = key[i];
  frame.address[5] |= 0xc0;
  frame.length = 31;
  return true;
}

bool beacon::google(Frame& frame, const char* eidHex, uint8_t hashedFlags) {
  frame = Frame{};
  const uint8_t prefix[] = {0x02, 0x01, 0x06, 0x19, 0x16, 0xaa, 0xfe, 0x41};
  if (!decode(eidHex, frame.bytes + sizeof prefix, 20)) return false;
  memcpy(frame.bytes, prefix, sizeof prefix);
  frame.bytes[28] = hashedFlags;
  frame.length = 29;
  return true;
}
