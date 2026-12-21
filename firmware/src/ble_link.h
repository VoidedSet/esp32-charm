#pragma once
#include <Arduino.h>
#include "config.h"

struct PlaybackMsg {
  bool playing;
  uint8_t r, g, b;
  bool hasText;
  uint8_t tr, tg, tb;
  uint32_t atMs;
};

enum : uint32_t {
  EV_CONNECT = 1 << 0, EV_DISCONNECT = 1 << 1, EV_CONFIG = 1 << 2, EV_PLAYBACK = 1 << 3,
  EV_POSE = 1 << 4, EV_WAKE = 1 << 5, EV_COVER = 1 << 6, EV_RING = 1 << 7,
  EV_CLEAR_COVER = 1 << 8, EV_RESET = 1 << 9, EV_FX = 1 << 10, EV_REROLL = 1 << 11,
  EV_MAP_MODE = 1 << 12, EV_MAP_DATA = 1 << 13,
};

// BLE peripheral. Callbacks run in the NimBLE host task: they only copy bytes into
// pre-allocated staging buffers and raise event bits. The main loop does everything else.
class BleLink {
 public:
  bool begin(const CharmConfig& cfg);           // call AFTER large buffers are allocated
  void service();                               // main loop: restarts advertising
  bool connected() const { return connected_; }

  uint32_t takeEvents();                        // atomically fetch+clear event bits
  CharmConfig getConfig();
  PlaybackMsg getPlayback();
  void getPose(uint8_t& id, uint8_t& holdSec);
  uint8_t getFx();
  void getMapMode(bool& active, uint8_t& tod);

  // Verify the staged cover/ring/map, swap it with `active`; returns true on success.
  // swapWords: byte-swap each 16-bit word in the staged cover before activating.
  bool finishCover(uint8_t*& active, bool swapWords);
  bool finishRing(uint8_t*& active);
  bool finishMap(uint8_t*& active, uint16_t& activeLen);

  void publishConfig(const CharmConfig& cfg);
  void notify(uint8_t code, uint8_t a = 0, uint8_t b = 0, uint8_t c = 0);

  // ---- internal (used by callbacks)
  void onConnect(uint16_t handle);
  void onDisconnect();
  void onConfigWrite(const uint8_t* d, size_t n);
  void onControlWrite(const uint8_t* d, size_t n);
  void onDataWrite(const uint8_t* d, size_t n);

  uint8_t* coverStage = nullptr;
  uint8_t* ringStage = nullptr;
  uint8_t* mapStage = nullptr;

 private:
  void raise(uint32_t ev);
  volatile bool connected_ = false;
  volatile bool needAdvertise_ = false;
  volatile uint32_t events_ = 0;
  CharmConfig cfg_ = {};
  PlaybackMsg play_ = {false, 255, 176, 0, false, 40, 24, 18, 0};
  uint8_t poseId_ = 0, poseHold_ = 0, fxId_ = 0;
  bool mapActive_ = false;
  uint8_t mapTod_ = 2;
  // staging state
  volatile bool coverRx_ = false, ringRx_ = false, mapRx_ = false; // between BEGIN and COMMIT
  volatile bool coverPending_ = false, ringPending_ = false, mapPending_ = false;
  uint32_t coverCount_ = 0, ringCount_ = 0, mapCount_ = 0;
  bool coverOverflow_ = false, ringOverflow_ = false, mapOverflow_ = false;
  uint16_t coverLen_ = 0, coverSum_ = 0, ringLen_ = 0, ringSum_ = 0, mapLen_ = 0, mapSum_ = 0;
};
