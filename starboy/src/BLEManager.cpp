#include "BLEManager.h"
#include "BeaconPayload.h"
#include "config.h"
#include <Arduino.h>
#include <NimBLEDevice.h>
#include <atomic>
#include <freertos/queue.h>
#if __has_include("BeaconProvisioning.h")
#include "BeaconProvisioning.h"
#endif

namespace {
constexpr char serviceId[] = "81d60001-73e4-4b0f-92a9-106cca07c451";
constexpr char rxId[]      = "81d60002-73e4-4b0f-92a9-106cca07c451";
constexpr char txId[]      = "81d60003-73e4-4b0f-92a9-106cca07c451";
QueueHandle_t commands = nullptr;
std::atomic<bool> linked{false};
NimBLECharacteristic* tx = nullptr;
NimBLEAdvertising* adv = nullptr;

struct LinkCallbacks : NimBLEServerCallbacks {
  void onConnect(NimBLEServer*) override { linked = true; }
  void onDisconnect(NimBLEServer*) override {
    xQueueReset(commands);
    linked = false;
  }
} linkCallbacks;

struct WriteCallbacks : NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* rx) override {
    const auto value = rx->getValue();
    if (!linked || value.size() < 2 || value.size() > 191) return;
    Command cmd;
    cmd.op = value.data()[0];
    cmd.len = value.size() - 1;
    memcpy(cmd.data, value.data() + 1, cmd.len);
    switch (cmd.op) {
      case 1:
      case 6: if (cmd.len != 1 || cmd.data[0] > 2) return; break;
      case 2: if (cmd.len != 1 || cmd.data[0] > uint8_t(Mood::SLEEPY)) return; break;
      case 3:
        if (memchr(cmd.data, 0, cmd.len) || !memchr(cmd.data, '\n', cmd.len)) return;
        break;
      case 4: if (cmd.len != 5 || cmd.data[4] > 1) return; break;
      case 5: if (cmd.len != 1 || cmd.data[0] > 1) return; break;
      default: return;
    }
    xQueueSend(commands, &cmd, 0);
  }
} writeCallbacks;

bool advertiseStarboy(bool sos) {
  NimBLEAdvertisementData data;
  data.setFlags(0x06);
  data.setCompleteServices(NimBLEUUID(serviceId));
  data.setName(sos ? "SOS" : "Starboy");
  adv->setAdvertisementData(data);
  NimBLEAdvertisementData scan;
  scan.setName(sos ? "Starboy SOS" : "Starboy");
  adv->setScanResponseData(scan);
  return adv->start();
}

bool nextFrame(beacon::Frame& frame, bool google) {
  if (google) {
#if defined(STARBOY_GOOGLE_EIDS) && defined(STARBOY_GOOGLE_FLAGS)
    static const char* const eids[] = {STARBOY_GOOGLE_EIDS};
    static constexpr uint8_t flags[] = {STARBOY_GOOGLE_FLAGS};
    static_assert(sizeof(eids)/sizeof(*eids) == sizeof(flags), "One flags byte per EID");
    static size_t i = 0;
    const size_t index = i++ % sizeof(flags);
    return beacon::google(frame, eids[index], flags[index]);
#endif
  } else {
#ifdef STARBOY_APPLE_KEYS
    static const char* const keys[] = {STARBOY_APPLE_KEYS};
    static size_t i = 0;
    return beacon::apple(frame, keys[i++ % (sizeof(keys)/sizeof(*keys))]);
#endif
  }
  return false;
}

// Use the C GAP API only for non-connectable slots. The NimBLE C++ server
// keeps its public address and its normal GAP callback for reconnection.
bool startBeacon() {
  static bool google = false;
  beacon::Frame frame;
  if (!nextFrame(frame, google)) {
    google = !google;
    if (!nextFrame(frame, google)) return false;
  }
  const bool isGoogle = google;
  google = !google;
  static ble_addr_t googleAddress{};
  static bool addressReady = false;
  if (isGoogle && !addressReady) {
    if (ble_hs_id_gen_rnd(0, &googleAddress)) return false;
    addressReady = true;
  }
  if (ble_hs_id_set_rnd(isGoogle ? googleAddress.val : frame.address) ||
      ble_gap_adv_set_data(frame.bytes, frame.length)) return false;
  ble_gap_adv_params params{};
  params.conn_mode = BLE_GAP_CONN_MODE_NON;
  params.disc_mode = BLE_GAP_DISC_MODE_NON;
  params.itvl_min = params.itvl_max = 1600;  // 1 second
  return ble_gap_adv_start(BLE_OWN_ADDR_RANDOM, nullptr, BLE_HS_FOREVER,
                           &params, nullptr, nullptr) == 0;
}
}

bool BLEManager::begin() {
  commands = xQueueCreate(8, sizeof(Command));
  if (!commands) return false;
  NimBLEDevice::init("Starboy");
  NimBLEDevice::setMTU(247);
  auto* server = NimBLEDevice::createServer();
  server->setCallbacks(&linkCallbacks, false);
  server->advertiseOnDisconnect(false);
  auto* service = server->createService(serviceId);
  auto* rx = service->createCharacteristic(rxId, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR, 191);
  rx->setCallbacks(&writeCallbacks);
  tx = service->createCharacteristic(txId, NIMBLE_PROPERTY::NOTIFY, 2);
  if (!service->start()) return false;
  adv = NimBLEDevice::getAdvertising();
  restart_ = !advertiseStarboy(false);
  return !restart_;
}

bool BLEManager::connected() const { return linked.load(); }
bool BLEManager::takeCommand(Command& cmd) {
  return commands && xQueueReceive(commands, &cmd, 0) == pdTRUE;
}
void BLEManager::notify(Event type, uint8_t value) {
  const uint8_t bytes[] = {uint8_t(type), value};
  if (tx && connected()) tx->notify(bytes, sizeof bytes);
}
void BLEManager::setSos(bool active) {
  if (sos_ != active) restart_ = true;
  sos_ = active;
}
void BLEManager::update(uint32_t now) {
  if (!adv || connected()) return;
  bool due = false;
#if defined(STARBOY_APPLE_KEYS) || (defined(STARBOY_GOOGLE_EIDS) && defined(STARBOY_GOOGLE_FLAGS))
  due = sos_ && now - changed_ >= cfg::BEACON_INTERVAL_MS;
#endif
  if (!restart_ && !due && adv->isAdvertising()) return;
  if (!adv->stop() || connected()) return;
  changed_ = now;
  broadcast_ = !restart_ && due && !broadcast_ && startBeacon();
  restart_ = !broadcast_ && !advertiseStarboy(sos_);
}
