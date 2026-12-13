# ESP32-C3 Round-Display Charm

Pocket-sized round-display charm powered by a **Seeed Studio XIAO ESP32-C3** and a **GoldenMorning 1.28" 240×240 GC9A01 IPS TFT**, controlled over BLE by a zero-install Web Bluetooth companion page. No external sensors, buttons, or touch input.

## Operating Modes

1. **Idle Pet Mode (default)** — Replicated from [starboy-diy](https://github.com/nadellasripad11/starboy-diy) with all external sensor code stripped (`firmware/src/eyes.cpp`): 100 weighted colorways × 4 pupil shapes (`dot`, `circle`, `cat`, `acorn`), 50 parametric expressions, weighted micro-expression cycling, natural blinking/double-blinks, micro-saccades, doze/sleep/REM-dream states, all 20 rare special effects (`rainbow`, `hearts`, `stars`, `glitch`, `matrix`, `spiral`, `loading`, `error`, `derp`, `smug`, `cry`, `laugh`, `shocked`, `dead`, `galaxy`, `heartbeat`, `fire`, `hypno`, `starfield`, `rgb glitch`), and BLE event reactions.
2. **Vinyl Now-Playing Mode (automatic over BLE)** — Switches via a circular iris wipe when a connected phone reports active playback:
   - **Centre cover:** 120×120 RGB565 album art cropped to a disc (`r = 59`) and rotated clockwise in SRAM using 16.16 fixed-point inverse mapping.
   - **Vinyl grooves & glare:** static concentric groove LUT with integer cross-product glare wedges.
   - **Dominant accent ring:** matched to the album art's dominant hue with a rotating highlight sweep.
   - **Perimeter text ring:** 1024×16 1-bit strip pre-rendered by the browser (supporting full Unicode) and forward-mapped counter-clockwise through a Q14 sin/cos LUT.
   - Reverts automatically to Idle Pet on pause, disconnect, or after 45 s without a playback heartbeat.

## Hardware & Wiring

- **MCU:** Seeed Studio XIAO ESP32-C3 (RISC-V 160 MHz, 400 KB SRAM, 0 MB PSRAM, 4 MB Flash)
- **Display:** GoldenMorning 1.28" Round IPS TFT LCD (240×240 RGB565, GC9A01, 4-wire write-only SPI, 7-pin header; backlight tied on internally)
- **Battery:** 3.7V 400–500 mAh single-cell PCM LiPo → SPDT slide switch → `BAT+` / `BAT−`

| XIAO ESP32-C3 | GPIO | GC9A01 Pin |
|---|---|---|
| `3V3` | – | `1. VCC` |
| `GND` | – | `2. GND` |
| `D8` | `GPIO8` | `3. SCL` (SPI2 SCK) |
| `D10` | `GPIO10` | `4. SDA` (SPI2 MOSI) |
| `D3` | `GPIO5` | `5. DC` |
| `D1` | `GPIO3` | `6. CS` |
| `D2` | `GPIO4` | `7. RST` |

Keep `D0/GPIO2` and `D9/GPIO9` unconnected (strapping pins); `MISO` unused. See [docs/WIRING.md](docs/WIRING.md) for power and strapping notes.

## Firmware Build & Flash (PlatformIO)

```bash
cd firmware
pio run                  # compile
pio run -t upload        # flash over USB-C
pio device monitor       # 115200 baud serial logs
```

### On-Device Bring-Up Checklist
1. **Serial heap logs:** Verify `[pre-ble]`, `[post-ble]`, and periodic `[tick]` lines report stable `free`, `largest`, and `min` internal heap with no downward drift.
2. **Colour / inversion check:** If black renders white or colours are inverted on your display batch, change `-DPANEL_INVERT=0` in `firmware/platformio.ini` (and check `c.rgb_order` in `firmware/src/main.cpp` if red/blue are swapped).
3. **SPI stability:** Default is `40000000` (40 MHz). If you see tearing or snow on longer jumper wires, lower `-DSPI_WRITE_HZ=27000000`.

## Companion Web App (`web/`)

Zero-build, zero-install static ES-module app (`web/index.html`) using Web Bluetooth:

```bash
# Serve locally (http://localhost is a secure context for Web Bluetooth)
python -m http.server -d web 8080
```

Open `http://localhost:8080` in Chrome or Edge (desktop/Android), or Bluefy on iOS. For phone use over a LAN or GitHub Pages, serve over **HTTPS** (required for Web Bluetooth and Spotify PKCE).

- **Idle Pet Customizer:** Roll Random Seed, searchable 100 colorways, body/left/right pupil colour pickers, 4 pupil shapes (`dot`, `circle`, `cat`, `acorn`), 50 expressions + `auto`, 20 rare special effects triggers, energy tempo, and vinyl spin speed (persisted in ESP32 NVS).
- **Vinyl Bridge:**
  - **Manual / Local:** Enter track/artist, upload cover art or generate procedural art, tweak dominant accent, and push to Charm.
  - **Spotify Web API (PKCE):** Add the page URL as a Redirect URI in your Spotify Developer app and paste your Client ID for automatic track/cover/pause syncing.
- **Platform notes:** Browsers cannot read metadata from unrelated native music apps; keep the browser tab open while bridging (Screen Wake Lock is requested automatically).

## Running Unit Tests

```bash
node --test web/test/*.test.mjs
```

Tests cover Fletcher-16, BLE config/control/data packet encoding, RGB565 BE conversion, dominant colour extraction, 1-bit ring packing, and exact constant/expression-table parity between `web/` and `firmware/src/`.

## Architecture & Protocol Docs

- [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [BLE GATT Protocol v1](docs/PROTOCOL.md)
- [Wiring Guide](docs/WIRING.md)

## Licensing & Reference Note

The reference repository (`nadellasripad11/starboy-diy`) was refered for this wirk.