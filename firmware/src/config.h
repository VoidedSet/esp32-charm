#pragma once
#include <stdint.h>
#include <stddef.h>

#define FW_VER_MAJOR 1
#define FW_VER_MINOR 0
#define PROTO_VER    1

// ---- Wiring (XIAO ESP32-C3 -> GC9A01 & LSM6DSO IMU), GPIO numbers -----
constexpr int PIN_SCLK    = 10; // D10
constexpr int PIN_MOSI    = 8;  // D8
constexpr int PIN_DC      = 3;  // D1
constexpr int PIN_CS      = 4;  // D2
constexpr int PIN_RST     = 5;  // D3
constexpr int PIN_IMU_SDA = 6;  // D4 (White)
constexpr int PIN_IMU_SCL = 7;  // D5 (Yellow)
constexpr int PIN_IMU_INT = 2;  // D0 (GPIO2, RTC wake-capable)

#ifndef SPI_WRITE_HZ
#define SPI_WRITE_HZ 40000000
#endif
#ifndef PANEL_INVERT
#define PANEL_INVERT 1        // most GC9A01 round modules need inversion on
#endif

// ---- Geometry ----------------------------------------------------------
constexpr int SCREEN = 240;
constexpr int CX = 120, CY = 120;

constexpr int COVER_SIZE  = 120;                           // px, square
constexpr int COVER_BYTES = COVER_SIZE * COVER_SIZE * 2;   // RGB565 big-endian
constexpr int RING_W      = 1024;                          // columns around 360 deg
constexpr int RING_H      = 24;                            // radial rows
constexpr int RING_STRIDE = RING_W / 8;                    // bytes per row
constexpr int RING_BYTES  = RING_STRIDE * RING_H;
constexpr int MAP_MAX_BYTES = 4096;                        // compact vector road packet

// ---- Persisted / BLE-visible configuration (16 bytes on the wire) -----
struct CharmConfig {
  uint8_t version;      // 0
  uint8_t shape;        // 1  0 dot, 1 circle, 2 cat, 3 acorn
  uint8_t body[3];      // 2-4
  uint8_t pupL[3];      // 5-7
  uint8_t pupR[3];      // 8-10
  uint8_t expr;         // 11 0..49 locked, 255 auto
  uint8_t energy;       // 12 0 calm,1 normal,2 lively
  uint8_t spin;         // 13 deg/s = spin*2
  uint8_t reserved[2];  // 14-15
};
static_assert(sizeof(CharmConfig) == 16, "CharmConfig must be 16 bytes");

inline CharmConfig defaultConfig() {
  CharmConfig c = {};
  c.version = 1; c.shape = 1;                           // circle
  c.body[0] = 0xF9; c.body[1] = 0x9F; c.body[2] = 0x05; // tangerine
  c.pupL[0] = 0x6E; c.pupL[1] = 0x61; c.pupL[2] = 0x23;
  c.pupR[0] = 0x6E; c.pupR[1] = 0x61; c.pupR[2] = 0x23;
  c.expr = 255; c.energy = 1; c.spin = 22;              // 44 deg/s
  return c;
}

// ---- Shared protocol constants ----------------------------------------
enum : uint8_t {
  OP_PLAYBACK = 0x01, OP_POSE = 0x02, OP_WAKE = 0x03, OP_FX = 0x04, OP_MAP_MODE = 0x05,
  OP_COVER_BEGIN = 0x10, OP_COVER_COMMIT = 0x11,
  OP_RING_BEGIN = 0x12,  OP_RING_COMMIT = 0x13,
  OP_MAP_BEGIN = 0x14,   OP_MAP_COMMIT = 0x15,
  OP_RESET = 0x20, OP_REROLL = 0x21, OP_CLEAR_COVER = 0x30,
  OP_PAIR_AUTH = 0x40, OP_PAIR_CODE = 0x41, OP_PAIR_RESET = 0x42,
  OP_FIRST_SETUP_DONE = 0x43, OP_BEACON_FLAGS = 0x44, OP_ROTATION = 0x45,
  OP_IMU_CFG = 0x46,
};
enum : uint8_t {
  ST_COVER_OK = 0x01, ST_RING_OK = 0x02, ST_MAP_OK = 0x03,
  ST_COVER_BAD = 0x81, ST_RING_BAD = 0x82, ST_MAP_BAD = 0x83,
  ST_MODE = 0x10,
  ST_PAIR_OK = 0x20, ST_PAIR_REQ = 0x21, ST_PAIR_BAD = 0xA1,
  ST_TAP_REGION = 0x30,
};
enum : uint8_t { PKT_COVER = 1, PKT_RING = 2, PKT_MAP = 3 };

constexpr uint16_t BEACON_COMPANY_ID = 0xFFFF;
constexpr uint8_t  BEACON_VER        = 1;
constexpr uint8_t  BEACON_FLAG_LOST  = 1 << 0;
constexpr uint8_t  BEACON_FLAG_SOS   = 1 << 1;
constexpr uint8_t  BEACON_FLAG_SETUP = 1 << 2;

inline uint16_t fletcher16(const uint8_t* d, size_t n) {
  uint16_t s1 = 0, s2 = 0;
  for (size_t i = 0; i < n; i++) { s1 = (s1 + d[i]) % 255; s2 = (s2 + s1) % 255; }
  return (uint16_t)((s2 << 8) | s1);
}
