// ESP32-C3 round-display charm: Idle Pet eyes <-> Vinyl Now-Playing, driven over BLE.
#include <Arduino.h>
#include <Preferences.h>
#include <esp_heap_caps.h>
#include <esp_sleep.h>
#include <esp_system.h>
#define LGFX_USE_V1
#include <LovyanGFX.hpp>
#include "config.h"
#include "fb.h"
#include "eyes.h"
#include "vinyl.h"
#include "ble_link.h"
#include "imu.h"
#include "vector_map.h"

// ---------------- display ----------------
class LGFX : public lgfx::LGFX_Device {
  lgfx::Panel_GC9A01 panel_;
  lgfx::Bus_SPI bus_;
 public:
  LGFX() {
    {
      auto c = bus_.config();
      c.spi_host = SPI2_HOST;
      c.spi_mode = 0;
      c.freq_write = SPI_WRITE_HZ;
      c.freq_read = 0;
      c.spi_3wire = false;
      c.use_lock = false;
      c.dma_channel = SPI_DMA_CH_AUTO;
      c.pin_sclk = PIN_SCLK;
      c.pin_mosi = PIN_MOSI;
      c.pin_miso = -1;
      c.pin_dc = PIN_DC;
      bus_.config(c);
      panel_.setBus(&bus_);
    }
    {
      auto c = panel_.config();
      c.pin_cs = PIN_CS;
      c.pin_rst = PIN_RST;
      c.pin_busy = -1;
      c.memory_width = c.panel_width = SCREEN;
      c.memory_height = c.panel_height = SCREEN;
      c.offset_x = c.offset_y = 0;
      c.readable = false;
      c.invert = PANEL_INVERT;
      c.rgb_order = false;
      c.bus_shared = false;
      panel_.config(c);
    }
    setPanel(&panel_);
  }
};

static LGFX tft;
static LGFX_Sprite canvas(&tft);
static FrameBuf fb;

// ---------------- app state ----------------
enum Mode : uint8_t { M_IDLE = 0, M_VINYL = 1, M_PAIR = 2, M_MAP = 3 };
static const uint8_t* mapActive = nullptr;
static bool mapEnabled = false, mapDirty = false;
static uint8_t mapTime = 0;
enum Phase : uint8_t { P_NONE, P_OUT, P_IN };

static EyeEngine eyes;
static VinylRenderer vinyl;
static BleLink ble;
static ImuSensor imu;
static Preferences prefs;

static CharmConfig cfg;
static uint32_t eyeSeed = 0;
static uint8_t* coverActive = nullptr;
static uint8_t* ringActive = nullptr;

static Mode mode = M_IDLE;
static Phase phase = P_NONE;
static float reveal = 1.0f;
static PlaybackMsg play = {false, 242, 92, 80, false, 48, 16, 18, 0};

static uint32_t cfgDirtyAt = 0;
static uint32_t lastLog = 0;

constexpr int PIN_BOOT_BTN = 9; // XIAO ESP32-C3 onboard BOOT button (active LOW after boot)
constexpr int MAX_TRUSTED_TOKENS = 4;

static bool setupDone = false;
static bool pairingActive = false;
static bool pairChallengePending = false;
static uint8_t challengedToken[8] = {};
static char activePairCode[7] = "000000";
static uint8_t pairAttempts = 3;
static uint8_t beaconFlags = 0;
static uint16_t displayAngle = 180; // 0..359 deg (0/90/180/270 use hardware rotation; others use pushRotateZoom)
static bool imuDebug = false;
static uint32_t lastImuLog = 0;
static uint32_t lastActiveMs = 0;
static constexpr uint32_t DEEP_SLEEP_IDLE_MS = 180000UL;
static uint8_t trustedTokens[MAX_TRUSTED_TOKENS][8] = {};
static uint8_t trustedCount = 0;
static uint8_t trustedNext = 0;

static void logHeap(const char* tag);

static void applyDisplayAngle() {
  if (displayAngle % 90 == 0) {
    tft.setRotation((displayAngle / 90) % 4);
  } else {
    tft.setRotation(0);
    tft.fillScreen(0);
  }
}

static void refreshBeacon() {
  uint8_t flags = (uint8_t)((beaconFlags & (BEACON_FLAG_LOST | BEACON_FLAG_SOS)) |
                            (setupDone ? BEACON_FLAG_SETUP : 0));
  ble.updateBeacon(flags);
}

static bool isTokenTrusted(const uint8_t tok[8]) {
  for (uint8_t i = 0; i < trustedCount && i < MAX_TRUSTED_TOKENS; i++) {
    if (memcmp(trustedTokens[i], tok, 8) == 0) return true;
  }
  return false;
}

static void saveTrustedToken(const uint8_t tok[8]) {
  if (isTokenTrusted(tok)) return;
  uint8_t slot = trustedCount < MAX_TRUSTED_TOKENS ? trustedCount++ : trustedNext;
  if (trustedCount >= MAX_TRUSTED_TOKENS) {
    trustedNext = (uint8_t)((slot + 1) % MAX_TRUSTED_TOKENS);
  }
  memcpy(trustedTokens[slot], tok, 8);
  char key[8];
  snprintf(key, sizeof(key), "tok%u", slot);
  prefs.putBytes(key, tok, 8);
  prefs.putUChar("tokN", trustedCount);
  prefs.putUChar("tokI", trustedNext);
}

static void clearPairingState() {
  ble.setAuthed(false);
  mapActive = nullptr;
  mapEnabled = false;
  pairChallengePending = false;
  trustedCount = 0;
  trustedNext = 0;
  setupDone = false;
  memset(trustedTokens, 0, sizeof(trustedTokens));
  prefs.putBool("setup", false);
  prefs.putUChar("tokN", 0);
  prefs.putUChar("tokI", 0);
  for (int i = 0; i < MAX_TRUSTED_TOKENS; i++) {
    char key[8];
    snprintf(key, sizeof(key), "tok%d", i);
    prefs.remove(key);
  }
  ble.publishInfo(false);
  refreshBeacon();
}

static void enterImuDeepSleep() {
  Serial.println("[sleep] entering deep sleep (wake on D0/INT1 HIGH)");
  Serial.flush();
  tft.sleep();
  pinMode(PIN_IMU_INT, INPUT_PULLDOWN);
  esp_deep_sleep_enable_gpio_wakeup(1ULL << PIN_IMU_INT, ESP_GPIO_WAKEUP_GPIO_HIGH);
  esp_deep_sleep_start();
}

static void generatePairCode() {
  uint32_t v = esp_random() % 1000000u;
  snprintf(activePairCode, sizeof(activePairCode), "%06u", (unsigned)v);
  pairAttempts = 3;
}

static void pollTestInputs(uint32_t now) {
  // 1) Onboard BOOT button (GPIO9, active LOW):
  //    short press = wake/poke, hold 3.5s = clear pairing & reset first setup
  static bool lastRaw = true;
  static bool stablePressed = false;
  static uint32_t changedAt = 0;
  static uint32_t pressedAt = 0;
  static bool longFired = false;

  bool rawPressed = (digitalRead(PIN_BOOT_BTN) == LOW);
  if (rawPressed != lastRaw) {
    lastRaw = rawPressed;
    changedAt = now;
  } else if ((now - changedAt) > 35 && rawPressed != stablePressed) {
    stablePressed = rawPressed;
    if (stablePressed) {
      pressedAt = now;
      longFired = false;
    } else if (!longFired) {
      eyes.poke();
      eyes.react(R_WAKE);
      Serial.println("btn: wake");
    }
  }
  if (stablePressed && !longFired && (now - pressedAt) > 3500) {
    longFired = true;
    clearPairingState();
    pairingActive = false;
    eyes.startWaitingForSetup();
    Serial.println("btn: pairing reset");
  }

  // 2) USB Serial commands from laptop / Dev Studio Serial Viewer (115200 baud)
  while (Serial.available() > 0) {
    int ch = Serial.read();
    if (ch == '\r' || ch == '\n' || ch == ' ') continue;
    if (ch == 'p' || ch == 'P') {
      pairingActive = !pairingActive;
      pairChallengePending = false; // Serial preview is display-only.
      if (pairingActive) generatePairCode();
      Serial.printf("pair preview -> %s (%s)\n", pairingActive ? "ON" : "OFF", activePairCode);
    } else if (ch == 'w' || ch == 'W') {
      eyes.startIntroWakeup();
      Serial.println("intro wakeup");
    } else if (ch == 'r' || ch == 'R') {
      clearPairingState();
      pairingActive = false;
      eyes.startWaitingForSetup();
      Serial.println("pairing reset");
    } else if (ch == 'b' || ch == 'B') {
      beaconFlags ^= BEACON_FLAG_LOST;
      refreshBeacon();
      Serial.printf("beacon lost -> %s\n", (beaconFlags & BEACON_FLAG_LOST) ? "ON" : "OFF");
    } else if (ch == 'g' || ch == 'G') {
      imuDebug = !imuDebug;
      Serial.printf("imu debug -> %s (ready=%d addr=0x%02X who=0x%02X)\n",
                    imuDebug ? "ON" : "OFF", imu.ready() ? 1 : 0, imu.addr(), imu.whoAmI());
    } else if (ch == 'z' || ch == 'Z') {
      enterImuDeepSleep();
    } else if (ch == 'o' || ch == 'O') {
      displayAngle = (uint16_t)((((displayAngle / 90) + 1) % 4) * 90);
      prefs.putUShort("ang", displayAngle);
      applyDisplayAngle();
      Serial.printf("display angle -> %u deg\n", (unsigned)displayAngle);
    } else if (ch == 'a' || ch == 'A') {
      Serial.setTimeout(30);
      long deg = Serial.parseInt();
      displayAngle = (uint16_t)(((deg % 360) + 360) % 360);
      prefs.putUShort("ang", displayAngle);
      applyDisplayAngle();
      Serial.printf("display angle -> %u deg\n", (unsigned)displayAngle);
    } else if (ch == 'h' || ch == '?') {
      uint8_t id[6];
      ble.getCharmId(id);
      Serial.printf("cmds: p=pair preview, w=wakeup, r=reset pair, b=toggle lost beacon, g=imu debug, o=rotate 90, a<deg>=custom angle, h=help\n");
      Serial.printf("state: setup=%d conn=%d auth=%d mode=%u angle=%u imu=%d beacon=0x%02X id=%02X:%02X:%02X:%02X:%02X:%02X\n",
                    setupDone ? 1 : 0, ble.connected() ? 1 : 0, ble.authed() ? 1 : 0,
                    (unsigned)mode, (unsigned)displayAngle, imu.ready() ? 1 : 0, (unsigned)beaconFlags,
                    id[0], id[1], id[2], id[3], id[4], id[5]);
      logHeap("info");
    }
  }
}

static const uint32_t PLAYBACK_TIMEOUT_MS = 45000;
static const uint32_t FRAME_MS_ACTIVE = 33;
static const uint32_t FRAME_MS_ASLEEP = 100;

static void loadConfig() {
  cfg = defaultConfig();
  prefs.begin("charm", false);
  eyeSeed = prefs.getUInt("seed", 0);
  if (eyeSeed == 0) {
    eyeSeed = (uint32_t)esp_random();
    if (eyeSeed == 0) eyeSeed = 0xDEADBEEFu;
    prefs.putUInt("seed", eyeSeed);
  }
  CharmConfig tmp;
  if (prefs.getBytesLength("cfg") == sizeof(tmp)) {
    prefs.getBytes("cfg", &tmp, sizeof(tmp));
    if (tmp.version == 1) cfg = tmp;
  } else {
    rollDesign(eyeSeed, cfg);
    prefs.putBytes("cfg", &cfg, sizeof(cfg));
  }
  setupDone = prefs.getBool("setup", false);
  displayAngle = prefs.getUShort("ang", 180) % 360;
  imu.setAxisConfig(prefs.getUChar("imuF", 0x00), prefs.getUShort("imuA", 0));
  trustedCount = prefs.getUChar("tokN", 0);
  if (trustedCount > MAX_TRUSTED_TOKENS) trustedCount = MAX_TRUSTED_TOKENS;
  trustedNext = prefs.getUChar("tokI", 0) % MAX_TRUSTED_TOKENS;
  for (uint8_t i = 0; i < trustedCount; i++) {
    char key[8];
    snprintf(key, sizeof(key), "tok%u", i);
    if (prefs.getBytesLength(key) == 8) {
      prefs.getBytes(key, trustedTokens[i], 8);
    }
  }
}

static void saveConfigIfDue(uint32_t now) {
  if (cfgDirtyAt && now - cfgDirtyAt > 2000) {
    prefs.putBytes("cfg", &cfg, sizeof(cfg));
    cfgDirtyAt = 0;
  }
}

static void applyConfig() {
  eyes.setConfig(cfg);
  vinyl.setSpin(cfg.spin * 2.0f);
  ble.publishConfig(cfg);
}

// Detect how the sprite stores 16-bit words so raw writes are always right.
static bool detectSwapped() {
  canvas.fillScreen(0);
  canvas.drawPixel(0, 0, canvas.color565(255, 0, 0));
  uint16_t raw = ((uint16_t*)canvas.getBuffer())[0];
  canvas.fillScreen(0);
  return raw == 0x00F8;   // pure red 0xF800, byte-swapped
}

static void logHeap(const char* tag) {
  Serial.printf("[%s] free=%u largest=%u min=%u\n", tag, (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL),
                (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL),
                (unsigned)heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL));
}

void setup() {
  Serial.begin(115200);
  Serial.setTxTimeoutMs(0);      // never block when no USB host is listening
  Serial.printf("\n[boot] reset_reason=%d\n", (int)esp_reset_reason());
  loadConfig();

  tft.init();
  applyDisplayAngle();
  tft.fillScreen(0);

  canvas.setColorDepth(16);
  if (!canvas.createSprite(SCREEN, SCREEN)) {
    Serial.println("framebuffer alloc failed");
    for (;;) delay(1000);
  }
  canvas.setPivot((float)CX, (float)CY);
  fb.px = (uint16_t*)canvas.getBuffer();
  fb.swapped = detectSwapped();

  // All large buffers are allocated once, here, BEFORE the BLE stack grabs its heap.
  coverActive = (uint8_t*)heap_caps_malloc(COVER_BYTES, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  ringActive = (uint8_t*)heap_caps_calloc(1, RING_BYTES, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  if (!coverActive || !ringActive || !vinyl.begin(&fb)) {
    Serial.println("buffer alloc failed");
    for (;;) delay(1000);
  }
  memset(coverActive, 0, COVER_BYTES);
  logHeap("pre-ble");

  if (!ble.begin(cfg)) { Serial.println("ble init failed"); for (;;) delay(1000); }
  ble.publishInfo(setupDone);
  refreshBeacon();
  logHeap("post-ble");

  pinMode(PIN_BOOT_BTN, INPUT_PULLUP);
  lastActiveMs = millis();
  if (imu.begin()) {
    Serial.printf("[imu] LSM6DSO ready at 0x%02X (WHO_AM_I=0x%02X) on SDA=%d SCL=%d\n",
                  imu.addr(), imu.whoAmI(), PIN_IMU_SDA, PIN_IMU_SCL);
  } else {
    Serial.printf("[imu] not found on SDA=%d SCL=%d\n", PIN_IMU_SDA, PIN_IMU_SCL);
  }
  eyes.begin(&fb, cfg, millis(), eyeSeed);
  applyConfig();
  if (!setupDone) {
    eyes.startWaitingForSetup();
  }
  uint8_t id[6];
  ble.getCharmId(id);
  Serial.printf("charm ready, seed 0x%08X, fb %s, angle=%u, setup=%d, id=%02X:%02X:%02X:%02X:%02X:%02X\n",
                eyeSeed, fb.swapped ? "swapped" : "native", (unsigned)displayAngle, setupDone ? 1 : 0,
                id[0], id[1], id[2], id[3], id[4], id[5]);
  Serial.println("cmds: p=pair preview, w=wakeup, r=reset pair, b=toggle lost beacon, o=rotate 90, a<deg>=custom angle, h=help");
}

static bool wantVinyl(uint32_t now) {
  return ble.connected() && ble.authed() && play.playing && (now - play.atMs) < PLAYBACK_TIMEOUT_MS;
}

static void renderPairScreen(uint32_t now) {
  fb.clear();
  uint16_t accent = fb.rgb(cfg.body[0], cfg.body[1], cfg.body[2]);
  uint16_t bg = fb.rgb(6, 7, 10);
  uint16_t rim = fb.blend565(accent, bg, 0.45f);
  fb.drawCircleOutline(CX, CY, 114, rim);
  fb.drawCircleOutline(CX, CY, 113, rim);

  fb.drawText(CX, 54, "PAIR", rim, 2);
  char spaced[8] = {
    activePairCode[0], activePairCode[1], activePairCode[2], ' ',
    activePairCode[3], activePairCode[4], activePairCode[5], '\0'
  };
  fb.drawText(CX, 106, spaced, fb.rgb(255, 255, 255), 4);

  float pulse = 0.5f + 0.5f * sinf(now * 0.006f);
  uint16_t dotCol = fb.blend565(bg, accent, 0.35f + 0.65f * pulse);
  fb.disc(CX, 166, 4, dotCol);
}

static void handleEvents(uint32_t now) {
  uint32_t ev = ble.takeEvents();
  if (!ev) return;

  if (ev & EV_CONNECT) {
    Serial.println("ble: connected");
  }
  if (ev & EV_DISCONNECT) {
    mapActive = nullptr;
    mapEnabled = false;
    pairChallengePending = false;
    play.playing = false;
    pairingActive = false;
    if (setupDone) eyes.react(R_DISCONNECT);
    Serial.println("ble: disconnected");
  }
  if ((ev & EV_PAIR_AUTH) && ble.connected()) {
    uint8_t tok[8];
    ble.getPairAuth(tok);
    if (isTokenTrusted(tok)) {
      pairChallengePending = false;
      ble.setAuthed(true);
      pairingActive = false;
      ble.notify(ST_PAIR_OK, setupDone ? 1 : 0);
      if (setupDone) eyes.react(R_CONNECT);
      Serial.println("pair: trusted device authed");
    } else {
      memcpy(challengedToken, tok, sizeof(challengedToken));
      pairChallengePending = true;
      generatePairCode();
      pairingActive = true;
      ble.notify(ST_PAIR_REQ);
      Serial.printf("pair: code required -> %s\n", activePairCode);
    }
  }
  if ((ev & EV_PAIR_CODE) && ble.connected()) {
    char code[7];
    uint8_t tok[8];
    ble.getPairCode(code, tok);
    if (!pairChallengePending || memcmp(challengedToken, tok, sizeof(challengedToken)) != 0) {
      ble.notify(ST_PAIR_BAD, 0);
    } else if (strcmp(code, activePairCode) == 0) {
      pairChallengePending = false;
      saveTrustedToken(tok);
      ble.setAuthed(true);
      pairingActive = false;
      ble.notify(ST_PAIR_OK, setupDone ? 1 : 0);
      if (setupDone) eyes.react(R_CONNECT);
      Serial.println("pair: code accepted & device trusted");
    } else {
      if (pairAttempts > 1) {
        pairAttempts--;
      } else {
        generatePairCode();
        Serial.printf("pair: regenerated code -> %s\n", activePairCode);
      }
      ble.notify(ST_PAIR_BAD, pairAttempts);
      Serial.printf("pair: bad code (%u left)\n", (unsigned)pairAttempts);
    }
  }
  if (ev & EV_FIRST_SETUP_DONE) {
    setupDone = true;
    prefs.putBool("setup", true);
    ble.publishInfo(true);
    refreshBeacon();
    eyes.startIntroWakeup();
    Serial.println("pair: first setup complete -> intro wakeup");
  }
  if (ev & EV_PAIR_RESET) {
    clearPairingState();
    pairingActive = false;
    eyes.startWaitingForSetup();
    Serial.println("pair: reset via BLE");
  }
  if (ev & EV_BEACON_FLAGS) {
    beaconFlags = ble.getBeaconFlags();
    refreshBeacon();
    Serial.printf("beacon: flags=0x%02X\n", (unsigned)beaconFlags);
  }
  if (ev & EV_ROTATION) {
    displayAngle = ble.getRotationDeg() % 360;
    prefs.putUShort("ang", displayAngle);
    applyDisplayAngle();
    Serial.printf("display angle -> %u deg\n", (unsigned)displayAngle);
  }
  if (ev & EV_IMU_CFG) {
    uint8_t f = 0x01;
    uint16_t ang = 0;
    ble.getImuConfig(f, ang);
    prefs.putUChar("imuF", f);
    prefs.putUShort("imuA", ang);
    imu.setAxisConfig(f, ang);
    Serial.printf("imu cfg -> flags=0x%02X angle=%u\n", (unsigned)f, (unsigned)ang);
  }
  if (ev & EV_CONFIG) {
    cfg = ble.getConfig();
    applyConfig();
    cfgDirtyAt = now ? now : 1;
    if (setupDone) eyes.poke();
  }
  if (ev & EV_RESET) {
    cfg = defaultConfig(); applyConfig(); cfgDirtyAt = now ? now : 1;
  }
  if (ev & EV_REROLL) {
    eyeSeed = (uint32_t)esp_random();
    if (eyeSeed == 0) eyeSeed = 0xDEADBEEFu;
    prefs.putUInt("seed", eyeSeed);
    rollDesign(eyeSeed, cfg);
    eyes.setSeed(eyeSeed);
    applyConfig();
    cfgDirtyAt = now ? now : 1;
    eyes.react(R_WAKE);
  }
  if (ev & EV_FX) {
    eyes.triggerRare(ble.getFx());
  }
  if (ev & EV_PLAYBACK) {
    PlaybackMsg p = ble.getPlayback();
    bool started = p.playing && !play.playing;
    bool stopped = !p.playing && play.playing;
    play = p; play.atMs = now;
    const uint8_t txt[3] = {p.tr, p.tg, p.tb};
    vinyl.setColors(p.r, p.g, p.b, p.hasText ? txt : nullptr);
    if (started) eyes.react(R_MUSIC_START);
    if (stopped) eyes.react(R_MUSIC_STOP);
  }
  if (ev & EV_POSE) { uint8_t id, h; ble.getPose(id, h); eyes.pose(id, h * 1000UL); }
  if (ev & EV_WAKE) { eyes.poke(); eyes.react(R_WAKE); }
  if (ev & EV_CLEAR_COVER) vinyl.clearCover();
  if (ev & EV_COVER) {
    if (ble.finishCover(coverActive, !fb.swapped)) vinyl.setCover(coverActive);
  }
  if (ev & EV_RING) {
    if (ble.finishRing(ringActive)) vinyl.setRing(ringActive);
  }
  if ((ev & EV_MAP) && ble.finishMap(mapActive)) {
    mapTime = mapActive[1];
    mapDirty = true;
  }
  if ((ev & EV_MAP_MODE) && ble.authed()) {
    ble.getMapMode(mapEnabled, mapTime);
    mapDirty = true;
  }
}

static void updateMode(uint32_t now, float dt) {
  const Mode target = pairingActive ? M_PAIR : (mapEnabled && ble.authed()) ? M_MAP :
                      wantVinyl(now) ? M_VINYL : M_IDLE;
  if (phase == P_NONE) {
    if (mode != target) phase = P_OUT;
  }
  if (phase == P_OUT) {
    reveal -= dt / 0.22f;
    if (reveal <= 0) {
      reveal = 0;
      mode = target;
      phase = P_IN;
      ble.notify(ST_MODE, mode);
      Serial.printf("mode -> %s\n", mode == M_MAP ? "map" : mode == M_VINYL ? "vinyl" : (mode == M_PAIR ? "pair" : "idle"));
    }
  } else if (phase == P_IN) {
    reveal += dt / 0.35f;
    if (reveal >= 1) { reveal = 1; phase = P_NONE; }
  }
}

void loop() {
  static uint32_t prev = millis();
  const uint32_t t0 = millis();
  float dt = (t0 - prev) / 1000.0f;
  prev = t0;
  if (dt > 0.1f) dt = 0.1f;

  ble.service();
  eyes.syncClock(t0);
  handleEvents(t0);
  if (play.playing && t0 - play.atMs >= PLAYBACK_TIMEOUT_MS) {
    play.playing = false;
    eyes.react(R_MUSIC_STOP);
  }
  pollTestInputs(t0);
  imu.update(t0);
  if (imu.ready()) {
    static float prevTx = 0, prevTy = 0;
    float tx = imu.tiltX(), ty = imu.tiltY();
    if (fabsf(tx - prevTx) > 0.08f || fabsf(ty - prevTy) > 0.08f) {
      lastActiveMs = t0;
    }
    eyes.setImuTilt(tx, ty);
    eyes.addImuImpulse(imu.sloshImpulseX() * 0.45f, imu.sloshImpulseY() * 0.45f);
    prevTx = tx; prevTy = ty;

    static const char* const TAP_NAMES[5] = {"TOP", "RIGHT", "BOTTOM", "LEFT", "CENTER"};
    static const uint8_t TAP_POSE[5] = {6, 11, 7, 12, 4}; // up, right, down, left, alert
    if (imu.takeDoubleTap()) {
      lastActiveMs = t0;
      uint8_t reg = imu.tapRegion();
      if (reg > TAP_CENTER) reg = TAP_CENTER;
      if (eyes.sleeping() || eyes.dozing()) {
        eyes.poke();
        eyes.react(R_WAKE);
      } else {
        eyes.pose(20, 1400); // excited
      }
      if (ble.connected() && ble.authed()) ble.notify(ST_TAP_REGION, reg, 1, imu.tapStrength());
      Serial.printf("imu: double tap region=%s (%u) str=%u\n", TAP_NAMES[reg], (unsigned)reg, (unsigned)imu.tapStrength());
    } else if (imu.takeTap()) {
      lastActiveMs = t0;
      uint8_t reg = imu.tapRegion();
      if (reg > TAP_CENTER) reg = TAP_CENTER;
      eyes.poke();
      eyes.pose(TAP_POSE[reg], 750);
      if (reg == TAP_LEFT) eyes.addImuImpulse(95.0f, 0.0f);
      else if (reg == TAP_RIGHT) eyes.addImuImpulse(-95.0f, 0.0f);
      else if (reg == TAP_TOP) eyes.addImuImpulse(0.0f, 85.0f);
      else if (reg == TAP_BOTTOM) eyes.addImuImpulse(0.0f, -85.0f);
      if (ble.connected() && ble.authed()) ble.notify(ST_TAP_REGION, reg, 0, imu.tapStrength());
      Serial.printf("imu: single tap region=%s (%u) str=%u\n", TAP_NAMES[reg], (unsigned)reg, (unsigned)imu.tapStrength());
    }
    if (imu.takeShake()) {
      lastActiveMs = t0;
      if (eyes.sleeping() || eyes.dozing()) {
        eyes.poke();
        eyes.react(R_WAKE);
      } else {
        eyes.triggerRare((uint8_t)(esp_random() % RARE_COUNT));
      }
      Serial.println("imu: shake");
    }
    if (imuDebug && (t0 - lastImuLog) >= 200) {
      lastImuLog = t0;
      Serial.printf("imu: GYRO=(%.1f, %.1f, %.1f) ACC=(%.2f, %.2f, %.2f) tilt=(%.2f, %.2f)\n",
                    imu.gx(), imu.gy(), imu.gz(), imu.ax(), imu.ay(), imu.az(),
                    imu.tiltX(), imu.tiltY());
    }
    if (!ble.connected() && (t0 - lastActiveMs) > DEEP_SLEEP_IDLE_MS) {
      enterImuDeepSleep();
    }
  }
  saveConfigIfDue(t0);
  updateMode(t0, dt);

  if (mode == M_VINYL) { vinyl.update(dt); vinyl.render(); }
  else if (mode == M_MAP) {
    if (mapDirty || phase != P_NONE) drawMap(fb, mapActive, mapTime);
    mapDirty = phase != P_NONE; // Restore unmasked pixels after the last iris frame.
  }
  else if (mode == M_PAIR) { renderPairScreen(t0); }
  else { eyes.update(t0, dt); eyes.render(); }
  if (reveal < 1.0f) {
    float e = reveal * reveal * (3 - 2 * reveal);
    fb.maskOutside((int)(e * 121));
  }
  if (displayAngle % 90 == 0) canvas.pushSprite(0, 0);
  else canvas.pushRotateZoom((float)CX, (float)CY, (float)displayAngle, 1.0f, 1.0f);

  if (t0 - lastLog > 30000) { lastLog = t0; logHeap("tick"); }

  const uint32_t target = (mode == M_IDLE && eyes.sleeping()) ? FRAME_MS_ASLEEP : FRAME_MS_ACTIVE;
  const uint32_t spent = millis() - t0;
  vTaskDelay(pdMS_TO_TICKS(spent < target ? target - spent : 1));
}
