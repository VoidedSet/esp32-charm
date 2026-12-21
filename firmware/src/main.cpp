// ESP32-C3 round-display charm: Idle Pet eyes <-> Vinyl Now-Playing, driven over BLE.
#include <Arduino.h>
#include <Preferences.h>
#include <esp_heap_caps.h>
#define LGFX_USE_V1
#include <LovyanGFX.hpp>
#include "config.h"
#include "fb.h"
#include "eyes.h"
#include "vinyl.h"
#include "map_view.h"
#include "ble_link.h"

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
enum Mode : uint8_t { M_IDLE = 0, M_VINYL = 1, M_MAP = 2 };
enum Phase : uint8_t { P_NONE, P_OUT, P_IN };

static EyeEngine eyes;
static VinylRenderer vinyl;
static MapRenderer mapView;
static BleLink ble;
static Preferences prefs;

static CharmConfig cfg;
static uint32_t eyeSeed = 0;
static uint8_t* coverActive = nullptr;
static uint8_t* ringActive = nullptr;
static uint8_t* mapActive = nullptr;
static uint16_t mapActiveLen = 0;
static bool mapModeActive = false;
static bool haveCover = false;

static Mode mode = M_IDLE;
static Phase phase = P_NONE;
static float reveal = 1.0f;
static PlaybackMsg play = {false, 242, 92, 80, false, 48, 16, 18, 0};

static uint32_t cfgDirtyAt = 0;
static uint32_t lastLog = 0;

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
  mapView.setFallbackPin(cfg.body[0], cfg.body[1], cfg.body[2]);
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
  loadConfig();

  tft.init();
  tft.setRotation(0);
  tft.fillScreen(0);

  canvas.setColorDepth(16);
  if (!canvas.createSprite(SCREEN, SCREEN)) {
    Serial.println("framebuffer alloc failed");
    for (;;) delay(1000);
  }
  fb.px = (uint16_t*)canvas.getBuffer();
  fb.swapped = detectSwapped();

  // All large buffers are allocated once, here, BEFORE the BLE stack grabs its heap.
  coverActive = (uint8_t*)heap_caps_malloc(COVER_BYTES, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  ringActive = (uint8_t*)heap_caps_calloc(1, RING_BYTES, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  mapActive = (uint8_t*)heap_caps_calloc(1, MAP_MAX_BYTES, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  if (!coverActive || !ringActive || !mapActive || !vinyl.begin(&fb)) {
    Serial.println("buffer alloc failed");
    for (;;) delay(1000);
  }
  mapView.begin(&fb);
  memset(coverActive, 0, COVER_BYTES);
  logHeap("pre-ble");

  if (!ble.begin(cfg)) { Serial.println("ble init failed"); for (;;) delay(1000); }
  logHeap("post-ble");

  eyes.begin(&fb, cfg, millis(), eyeSeed);
  applyConfig();
  Serial.printf("charm ready, seed 0x%08X, fb %s\n", eyeSeed, fb.swapped ? "swapped" : "native");
}

static bool wantVinyl(uint32_t now) {
  return ble.connected() && play.playing && (now - play.atMs) < PLAYBACK_TIMEOUT_MS;
}

static void handleEvents(uint32_t now) {
  uint32_t ev = ble.takeEvents();
  if (!ev) return;

  if (ev & EV_CONNECT) eyes.react(R_CONNECT);
  if (ev & EV_DISCONNECT) { play.playing = false; eyes.react(R_DISCONNECT); }
  if (ev & EV_CONFIG) {
    cfg = ble.getConfig();
    applyConfig();
    cfgDirtyAt = now ? now : 1;
    eyes.poke();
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
  if (ev & EV_CLEAR_COVER) { haveCover = false; vinyl.clearCover(); }
  if (ev & EV_COVER) {
    if (ble.finishCover(coverActive, !fb.swapped)) { vinyl.setCover(coverActive, true); haveCover = true; }
  }
  if (ev & EV_RING) {
    if (ble.finishRing(ringActive)) vinyl.setRing(ringActive);
  }
  if (ev & EV_MAP_MODE) {
    uint8_t tod = 2;
    ble.getMapMode(mapModeActive, tod);
    mapView.setTimeOfDay(tod);
  }
  if (ev & EV_MAP_DATA) {
    if (ble.finishMap(mapActive, mapActiveLen)) mapView.setMapData(mapActive, mapActiveLen);
  }
}

static void updateMode(uint32_t now, float dt) {
  const Mode target = wantVinyl(now) ? M_VINYL : (mapModeActive ? M_MAP : M_IDLE);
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
      Serial.printf("mode -> %s\n", mode == M_VINYL ? "vinyl" : (mode == M_MAP ? "map" : "idle"));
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
  handleEvents(t0);
  saveConfigIfDue(t0);
  updateMode(t0, dt);

  if (mode == M_VINYL) { vinyl.update(dt); vinyl.render(); }
  else if (mode == M_MAP) { mapView.update(dt); mapView.render(); }
  else { eyes.update(t0, dt); eyes.render(); }
  if (reveal < 1.0f) {
    float e = reveal * reveal * (3 - 2 * reveal);
    fb.maskOutside((int)(e * 121));
  }
  canvas.pushSprite(0, 0);

  if (t0 - lastLog > 30000) { lastLog = t0; logHeap("tick"); }

  const uint32_t target = (mode == M_IDLE && eyes.sleeping()) ? FRAME_MS_ASLEEP : FRAME_MS_ACTIVE;
  const uint32_t spent = millis() - t0;
  vTaskDelay(pdMS_TO_TICKS(spent < target ? target - spent : 1));
}
