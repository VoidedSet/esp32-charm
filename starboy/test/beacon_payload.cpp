// Host-only byte layout tests. No BLE stack or private keys required.
#include "BeaconPayload.h"
#include <assert.h>
#include <string.h>

int main() {
  beacon::Frame f;
  assert(!beacon::apple(f, nullptr));
  assert(!beacon::apple(f, "AA"));
  assert(!beacon::google(f, "0000000000000000000000000000000000000000", 1));
  assert(!beacon::google(f, "000102030405060708090a0b0c0d0e0f1011121z", 1));
  assert(beacon::apple(f, "810102030405060708090a0b0c0d0e0f101112131415161718191a1b"));
  const uint8_t mac[] = {5,4,3,2,1,0xc1};
  const uint8_t start[] = {0x1e,0xff,0x4c,0,0x12,0x19,0};
  assert(!memcmp(f.address, mac, 6));
  assert(f.length == 31 && !memcmp(f.bytes, start, sizeof start));
  for (int i = 6; i <= 27; ++i) assert(f.bytes[i+1] == i);
  assert(f.bytes[29] == 2 && f.bytes[30] == 0);
  assert(beacon::google(f, "000102030405060708090A0B0C0D0E0F10111213", 0x5a));
  const uint8_t header[] = {2,1,6,0x19,0x16,0xaa,0xfe,0x41};
  assert(f.length == 29 && !memcmp(f.bytes, header, sizeof header));
  for (int i = 0; i < 20; ++i) assert(f.bytes[i+8] == i);
  assert(f.bytes[28] == 0x5a);
}
