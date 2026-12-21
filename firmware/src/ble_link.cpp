#include "ble_link.h"
#include <NimBLEDevice.h>
#include <esp_heap_caps.h>

#define UUID_BASE_SUFFIX "-5b1e-4f6a-9d2c-1a8e0c4b7f00"
#define UUID_SERVICE "7c3a0001" UUID_BASE_SUFFIX
#define UUID_CONFIG  "7c3a0002" UUID_BASE_SUFFIX
#define UUID_CONTROL "7c3a0003" UUID_BASE_SUFFIX
#define UUID_DATA    "7c3a0004" UUID_BASE_SUFFIX
#define UUID_STATUS  "7c3a0005" UUID_BASE_SUFFIX
#define UUID_INFO    "7c3a0006" UUID_BASE_SUFFIX

static portMUX_TYPE g_mux = portMUX_INITIALIZER_UNLOCKED;
static BleLink* g_link = nullptr;
static NimBLECharacteristic *chCfg = nullptr, *chStatus = nullptr;
static NimBLEServer* g_server = nullptr;

namespace {
class SrvCb : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* s, ble_gap_conn_desc* d) override {
    // ask for a fast, latency-free connection interval (15-30 ms) for bulk transfers
    s->updateConnParams(d->conn_handle, 12, 24, 0, 400);
    g_link->onConnect(d->conn_handle);
  }
  void onDisconnect(NimBLEServer*) override { g_link->onDisconnect(); }
};
class CfgCb : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c) override { NimBLEAttValue v = c->getValue(); g_link->onConfigWrite(v.data(), v.length()); }
};
class CtlCb : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c) override { NimBLEAttValue v = c->getValue(); g_link->onControlWrite(v.data(), v.length()); }
};
class DataCb : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c) override { NimBLEAttValue v = c->getValue(); g_link->onDataWrite(v.data(), v.length()); }
};
SrvCb srvCb; CfgCb cfgCb; CtlCb ctlCb; DataCb dataCb;
}  // namespace

bool BleLink::begin(const CharmConfig& cfg) {
  g_link = this;
  cfg_ = cfg;
  coverStage = (uint8_t*)heap_caps_malloc(COVER_BYTES, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  ringStage = (uint8_t*)heap_caps_malloc(RING_BYTES, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  mapStage = (uint8_t*)heap_caps_malloc(MAP_MAX_BYTES, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  if (!coverStage || !ringStage || !mapStage) return false;

  NimBLEDevice::init("Charm");
  NimBLEDevice::setMTU(247);
  NimBLEDevice::setPower(ESP_PWR_LVL_P3);
  g_server = NimBLEDevice::createServer();
  g_server->setCallbacks(&srvCb);
  NimBLEService* svc = g_server->createService(UUID_SERVICE);

  chCfg = svc->createCharacteristic(UUID_CONFIG, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::WRITE);
  chCfg->setValue((uint8_t*)&cfg_, sizeof(cfg_));
  chCfg->setCallbacks(&cfgCb);

  NimBLECharacteristic* chCtl = svc->createCharacteristic(UUID_CONTROL, NIMBLE_PROPERTY::WRITE);
  chCtl->setCallbacks(&ctlCb);

  NimBLECharacteristic* chData = svc->createCharacteristic(UUID_DATA, NIMBLE_PROPERTY::WRITE_NR | NIMBLE_PROPERTY::WRITE);
  chData->setCallbacks(&dataCb);

  chStatus = svc->createCharacteristic(UUID_STATUS, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
  uint8_t st[4] = {ST_MODE, 0, 0, 0};
  chStatus->setValue(st, 4);

  NimBLECharacteristic* chInfo = svc->createCharacteristic(UUID_INFO, NIMBLE_PROPERTY::READ);
  const uint8_t info[8] = {PROTO_VER, FW_VER_MAJOR, FW_VER_MINOR, COVER_SIZE,
                           (uint8_t)(RING_W & 0xFF), (uint8_t)(RING_W >> 8), RING_H, 0};
  chInfo->setValue(info, sizeof(info));

  svc->start();
  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID(UUID_SERVICE);
  adv->setScanResponse(true);
  adv->start();
  return true;
}

void BleLink::service() {
  if (needAdvertise_ && !connected_) {
    needAdvertise_ = false;
    NimBLEDevice::startAdvertising();
  }
}

void BleLink::raise(uint32_t ev) { portENTER_CRITICAL(&g_mux); events_ |= ev; portEXIT_CRITICAL(&g_mux); }

uint32_t BleLink::takeEvents() {
  portENTER_CRITICAL(&g_mux);
  uint32_t e = events_; events_ = 0;
  portEXIT_CRITICAL(&g_mux);
  return e;
}

CharmConfig BleLink::getConfig() { portENTER_CRITICAL(&g_mux); CharmConfig c = cfg_; portEXIT_CRITICAL(&g_mux); return c; }
PlaybackMsg BleLink::getPlayback() { portENTER_CRITICAL(&g_mux); PlaybackMsg p = play_; portEXIT_CRITICAL(&g_mux); return p; }
void BleLink::getPose(uint8_t& id, uint8_t& hold) { portENTER_CRITICAL(&g_mux); id = poseId_; hold = poseHold_; portEXIT_CRITICAL(&g_mux); }
uint8_t BleLink::getFx() { portENTER_CRITICAL(&g_mux); uint8_t f = fxId_; portEXIT_CRITICAL(&g_mux); return f; }
void BleLink::getMapMode(bool& active, uint8_t& tod) { portENTER_CRITICAL(&g_mux); active = mapActive_; tod = mapTod_; portEXIT_CRITICAL(&g_mux); }

void BleLink::publishConfig(const CharmConfig& c) {
  if (chCfg) chCfg->setValue((const uint8_t*)&c, sizeof(c));
}

void BleLink::notify(uint8_t code, uint8_t a, uint8_t b, uint8_t c) {
  if (!chStatus) return;
  uint8_t v[4] = {code, a, b, c};
  chStatus->setValue(v, 4);
  if (connected_) chStatus->notify();
}

void BleLink::onConnect(uint16_t) {
  portENTER_CRITICAL(&g_mux);
  connected_ = true;
  coverRx_ = ringRx_ = mapRx_ = coverPending_ = ringPending_ = mapPending_ = false;
  events_ |= EV_CONNECT;
  portEXIT_CRITICAL(&g_mux);
}

void BleLink::onDisconnect() {
  portENTER_CRITICAL(&g_mux);
  connected_ = false; needAdvertise_ = true;
  coverRx_ = ringRx_ = mapRx_ = coverPending_ = ringPending_ = mapPending_ = false;
  events_ |= EV_DISCONNECT;
  portEXIT_CRITICAL(&g_mux);
}

void BleLink::onConfigWrite(const uint8_t* d, size_t n) {
  if (n != sizeof(CharmConfig) || d[0] != 1) return;
  portENTER_CRITICAL(&g_mux);
  memcpy(&cfg_, d, sizeof(cfg_));
  events_ |= EV_CONFIG;
  portEXIT_CRITICAL(&g_mux);
}

void BleLink::onControlWrite(const uint8_t* d, size_t n) {
  if (n < 1) return;
  switch (d[0]) {
    case OP_PLAYBACK:
      if (n >= 5) {
        portENTER_CRITICAL(&g_mux);
        play_ = {
          d[1] != 0,
          d[2], d[3], d[4],
          n >= 8,
          (uint8_t)(n >= 8 ? d[5] : 0),
          (uint8_t)(n >= 8 ? d[6] : 0),
          (uint8_t)(n >= 8 ? d[7] : 0),
          millis()
        };
        events_ |= EV_PLAYBACK;
        portEXIT_CRITICAL(&g_mux);
      }
      break;
    case OP_POSE:
      if (n >= 3) {
        portENTER_CRITICAL(&g_mux);
        poseId_ = d[1]; poseHold_ = d[2]; events_ |= EV_POSE;
        portEXIT_CRITICAL(&g_mux);
      }
      break;
    case OP_WAKE: raise(EV_WAKE); break;
    case OP_FX:
      if (n >= 2) {
        portENTER_CRITICAL(&g_mux);
        fxId_ = d[1]; events_ |= EV_FX;
        portEXIT_CRITICAL(&g_mux);
      }
      break;
    case OP_MAP_MODE:
      if (n >= 2) {
        portENTER_CRITICAL(&g_mux);
        mapActive_ = d[1] != 0;
        mapTod_ = n >= 3 ? (d[2] % 3) : 2;
        events_ |= EV_MAP_MODE;
        portEXIT_CRITICAL(&g_mux);
      }
      break;
    case OP_COVER_BEGIN: if (!coverPending_) { coverCount_ = 0; coverOverflow_ = false; coverRx_ = true; } break;
    case OP_RING_BEGIN:  if (!ringPending_)  { ringCount_ = 0;  ringOverflow_ = false;  ringRx_ = true; } break;
    case OP_MAP_BEGIN:   if (!mapPending_)   { mapCount_ = 0;   mapOverflow_ = false;   mapRx_ = true; } break;
    case OP_COVER_COMMIT:
      if (n >= 5 && coverRx_) {
        coverLen_ = d[1] | (d[2] << 8); coverSum_ = d[3] | (d[4] << 8);
        coverRx_ = false; coverPending_ = true; raise(EV_COVER);
      }
      break;
    case OP_RING_COMMIT:
      if (n >= 5 && ringRx_) {
        ringLen_ = d[1] | (d[2] << 8); ringSum_ = d[3] | (d[4] << 8);
        ringRx_ = false; ringPending_ = true; raise(EV_RING);
      }
      break;
    case OP_MAP_COMMIT:
      if (n >= 5 && mapRx_) {
        mapLen_ = d[1] | (d[2] << 8); mapSum_ = d[3] | (d[4] << 8);
        mapRx_ = false; mapPending_ = true; raise(EV_MAP_DATA);
      }
      break;
    case OP_RESET: raise(EV_RESET); break;
    case OP_REROLL: raise(EV_REROLL); break;
    case OP_CLEAR_COVER: raise(EV_CLEAR_COVER); break;
  }
}

void BleLink::onDataWrite(const uint8_t* d, size_t n) {
  if (n < 4) return;
  const uint8_t type = d[0];
  const uint32_t off = d[1] | (d[2] << 8);
  const size_t len = n - 3;
  if (type == PKT_COVER && coverRx_ && !coverPending_) {
    if (off != coverCount_ || off + len > (uint32_t)COVER_BYTES) { coverOverflow_ = true; return; }
    memcpy(coverStage + off, d + 3, len);
    coverCount_ += len;
  } else if (type == PKT_RING && ringRx_ && !ringPending_) {
    if (off != ringCount_ || off + len > (uint32_t)RING_BYTES) { ringOverflow_ = true; return; }
    memcpy(ringStage + off, d + 3, len);
    ringCount_ += len;
  } else if (type == PKT_MAP && mapRx_ && !mapPending_) {
    if (off != mapCount_ || off + len > (uint32_t)MAP_MAX_BYTES) { mapOverflow_ = true; return; }
    memcpy(mapStage + off, d + 3, len);
    mapCount_ += len;
  }
}

bool BleLink::finishCover(uint8_t*& active, bool swapWords) {
  if (!coverPending_) return false;
  bool ok = !coverOverflow_ && coverLen_ == COVER_BYTES && coverCount_ == COVER_BYTES &&
            fletcher16(coverStage, COVER_BYTES) == coverSum_;
  if (ok) {
    if (swapWords) { uint16_t* w = (uint16_t*)coverStage; for (int i = 0; i < COVER_BYTES / 2; i++) w[i] = __builtin_bswap16(w[i]); }
    uint8_t* t = active; active = coverStage; coverStage = t;
  }
  coverPending_ = false;
  notify(ok ? ST_COVER_OK : ST_COVER_BAD);
  return ok;
}

bool BleLink::finishRing(uint8_t*& active) {
  if (!ringPending_) return false;
  bool ok = !ringOverflow_ && ringLen_ == RING_BYTES && ringCount_ == RING_BYTES &&
            fletcher16(ringStage, RING_BYTES) == ringSum_;
  if (ok) { uint8_t* t = active; active = ringStage; ringStage = t; }
  ringPending_ = false;
  notify(ok ? ST_RING_OK : ST_RING_BAD);
  return ok;
}

bool BleLink::finishMap(uint8_t*& active, uint16_t& activeLen) {
  if (!mapPending_) return false;
  bool ok = !mapOverflow_ && mapLen_ >= 12 && mapLen_ <= MAP_MAX_BYTES &&
            mapCount_ == mapLen_ && fletcher16(mapStage, mapLen_) == mapSum_;
  if (ok) {
    uint8_t* t = active; active = mapStage; mapStage = t;
    activeLen = mapLen_;
  }
  mapPending_ = false;
  notify(ok ? ST_MAP_OK : ST_MAP_BAD);
  return ok;
}
