#include "ble_link.h"
#include <NimBLEDevice.h>
#include <esp_heap_caps.h>
#include <esp_mac.h>
#include <string>

#define UUID_BASE_SUFFIX "-5b1e-4f6a-9d2c-1a8e0c4b7f00"
#define UUID_SERVICE "7c3a0001" UUID_BASE_SUFFIX
#define UUID_CONFIG  "7c3a0002" UUID_BASE_SUFFIX
#define UUID_CONTROL "7c3a0003" UUID_BASE_SUFFIX
#define UUID_DATA    "7c3a0004" UUID_BASE_SUFFIX
#define UUID_STATUS  "7c3a0005" UUID_BASE_SUFFIX
#define UUID_INFO    "7c3a0006" UUID_BASE_SUFFIX

static portMUX_TYPE g_mux = portMUX_INITIALIZER_UNLOCKED;
static BleLink* g_link = nullptr;
static NimBLECharacteristic *chCfg = nullptr, *chStatus = nullptr, *chInfo = nullptr;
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
  if (!coverStage || !ringStage) return false;
  esp_efuse_mac_get_default(charmId_);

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

  chInfo = svc->createCharacteristic(UUID_INFO, NIMBLE_PROPERTY::READ);
  publishInfo(false);

  svc->start();
  updateBeacon(beaconFlags_);
  NimBLEDevice::startAdvertising();
  return true;
}

void BleLink::service() {
  if (needAdvertise_ && !connected_) {
    needAdvertise_ = false;
    updateBeacon(beaconFlags_);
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
void BleLink::getPairAuth(uint8_t outToken[8]) { portENTER_CRITICAL(&g_mux); memcpy(outToken, pairToken_, 8); portEXIT_CRITICAL(&g_mux); }
void BleLink::getPairCode(char outCode[7], uint8_t outToken[8]) {
  portENTER_CRITICAL(&g_mux);
  memcpy(outCode, pairCode_, 7);
  memcpy(outToken, pairToken_, 8);
  portEXIT_CRITICAL(&g_mux);
}
uint8_t BleLink::getBeaconFlags() { portENTER_CRITICAL(&g_mux); uint8_t f = beaconFlags_; portEXIT_CRITICAL(&g_mux); return f; }
uint16_t BleLink::getRotationDeg() { portENTER_CRITICAL(&g_mux); uint16_t r = rotDeg_; portEXIT_CRITICAL(&g_mux); return r; }

void BleLink::publishConfig(const CharmConfig& c) {
  if (chCfg) chCfg->setValue((const uint8_t*)&c, sizeof(c));
}

void BleLink::publishInfo(bool setupDone) {
  if (!chInfo) return;
  const uint8_t info[8] = {
    PROTO_VER, FW_VER_MAJOR, FW_VER_MINOR, COVER_SIZE,
    (uint8_t)(RING_W & 0xFF), (uint8_t)(RING_W >> 8), RING_H,
    (uint8_t)((setupDone ? 0x01 : 0x00) | 0x02) // bit0=setupDone, bit1=pairingEnabled
  };
  chInfo->setValue(info, sizeof(info));
}

void BleLink::getCharmId(uint8_t out[6]) const {
  memcpy(out, charmId_, 6);
}

void BleLink::updateBeacon(uint8_t flags) {
  beaconFlags_ = flags;
  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  if (!adv) return;

  NimBLEAdvertisementData advData;
  advData.setFlags(0x06);
  advData.setCompleteServices(NimBLEUUID(UUID_SERVICE));
  adv->setAdvertisementData(advData);

  uint8_t mfg[12] = {
    (uint8_t)(BEACON_COMPANY_ID & 0xFF),
    (uint8_t)((BEACON_COMPANY_ID >> 8) & 0xFF),
    'C', 'H', BEACON_VER, beaconFlags_,
    charmId_[0], charmId_[1], charmId_[2], charmId_[3], charmId_[4], charmId_[5]
  };
  NimBLEAdvertisementData scanData;
  scanData.setName("Charm");
  scanData.setManufacturerData(std::string((const char*)mfg, sizeof(mfg)));
  adv->setScanResponseData(scanData);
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
  authed_ = false;
  coverRx_ = ringRx_ = coverPending_ = ringPending_ = false;
  events_ |= EV_CONNECT;
  portEXIT_CRITICAL(&g_mux);
}

void BleLink::onDisconnect() {
  portENTER_CRITICAL(&g_mux);
  connected_ = false; authed_ = false; needAdvertise_ = true;
  coverRx_ = ringRx_ = coverPending_ = ringPending_ = false;
  events_ |= EV_DISCONNECT;
  portEXIT_CRITICAL(&g_mux);
}

void BleLink::onConfigWrite(const uint8_t* d, size_t n) {
  if (!authed_) return;
  if (n != sizeof(CharmConfig) || d[0] != 1) return;
  portENTER_CRITICAL(&g_mux);
  memcpy(&cfg_, d, sizeof(cfg_));
  events_ |= EV_CONFIG;
  portEXIT_CRITICAL(&g_mux);
}

void BleLink::onControlWrite(const uint8_t* d, size_t n) {
  if (n < 1) return;
  if (d[0] == OP_PAIR_AUTH) {
    if (n >= 9) {
      portENTER_CRITICAL(&g_mux);
      memcpy(pairToken_, d + 1, 8);
      events_ |= EV_PAIR_AUTH;
      portEXIT_CRITICAL(&g_mux);
    }
    return;
  }
  if (d[0] == OP_PAIR_CODE) {
    if (n >= 15) {
      portENTER_CRITICAL(&g_mux);
      for (int i = 0; i < 6; i++) {
        uint8_t ch = d[1 + i];
        pairCode_[i] = (ch <= 9) ? (char)('0' + ch) : (char)ch;
      }
      pairCode_[6] = '\0';
      memcpy(pairToken_, d + 7, 8);
      events_ |= EV_PAIR_CODE;
      portEXIT_CRITICAL(&g_mux);
    }
    return;
  }
  if (!authed_) return;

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
    case OP_COVER_BEGIN: if (!coverPending_) { coverCount_ = 0; coverOverflow_ = false; coverRx_ = true; } break;
    case OP_RING_BEGIN:  if (!ringPending_)  { ringCount_ = 0;  ringOverflow_ = false;  ringRx_ = true; } break;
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
    case OP_RESET: raise(EV_RESET); break;
    case OP_REROLL: raise(EV_REROLL); break;
    case OP_CLEAR_COVER: raise(EV_CLEAR_COVER); break;
    case OP_PAIR_RESET: raise(EV_PAIR_RESET); break;
    case OP_FIRST_SETUP_DONE: raise(EV_FIRST_SETUP_DONE); break;
    case OP_BEACON_FLAGS:
      if (n >= 2) {
        portENTER_CRITICAL(&g_mux);
        beaconFlags_ = d[1];
        events_ |= EV_BEACON_FLAGS;
        portEXIT_CRITICAL(&g_mux);
      }
      break;
    case OP_ROTATION:
      if (n >= 3) {
        portENTER_CRITICAL(&g_mux);
        rotDeg_ = (uint16_t)((d[1] | (d[2] << 8)) % 360);
        events_ |= EV_ROTATION;
        portEXIT_CRITICAL(&g_mux);
      } else if (n >= 2) {
        portENTER_CRITICAL(&g_mux);
        rotDeg_ = (d[1] <= 3) ? (uint16_t)(d[1] * 90) : (uint16_t)(d[1] % 360);
        events_ |= EV_ROTATION;
        portEXIT_CRITICAL(&g_mux);
      }
      break;
  }
}

void BleLink::onDataWrite(const uint8_t* d, size_t n) {
  if (!authed_ || n < 4) return;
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
