# ESP32-C3 Round-Display Charm

Pocket-sized round-display charm powered by a **Seeed Studio XIAO ESP32-C3** and a **GoldenMorning 1.28" 240×240 GC9A01 IPS TFT**, controlled over BLE by a zero-install Web Bluetooth companion page. The companion supplies location. The onboard BOOT button supports wake and pairing reset.

## Operating Modes

1. **Idle Pet Mode (default)** — Replicated from [starboy-diy](https://github.com/nadellasripad11/starboy-diy) with all external sensor code stripped (`firmware/src/eyes.cpp`): 100 weighted colorways × 4 pupil shapes (`dot`, `circle`, `cat`, `acorn`), 50 parametric expressions, weighted micro-expression cycling, natural blinking/double-blinks, micro-saccades, doze/sleep/REM-dream states, all 20 rare special effects (`rainbow`, `hearts`, `stars`, `glitch`, `matrix`, `spiral`, `loading`, `error`, `derp`, `smug`, `cry`, `laugh`, `shocked`, `dead`, `galaxy`, `heartbeat`, `fire`, `hypno`, `starfield`, `rgb glitch`), and BLE event reactions.
2. **Vinyl Now-Playing Mode (automatic over BLE)** — Switches via a circular iris wipe when playback is active:
   - **Co-rotating disc:** Full album cover (`r = 12..83`) mapped via 16.16 fixed-point inverse rotation inside a 35 px wide album-accent outer ribbon (`r = 84..118`) and matching accent center spindle hole (`r = 0..11`).
   - **Perimeter text ribbon:** `1024×24` 1-bit strip pre-rendered in a geometric sans font with an album-harmonized high-contrast dark ink color, spinning clockwise in lockstep with the cover art.
   - Reverts automatically to Idle Pet on pause, disconnect, or after 45 s without a playback heartbeat.

3. **Map** — Tap **map** in the companion. The phone supplies a location estimate and uploads live roads to supported firmware. Offline sightings are time-stamped. The ESP32 has no GPS.
4. **Pairing** — Tap the name in the upper corner and enter the code shown on the display. Use **sign in → Link Charm** to claim the paired device. See [account, location and deployment setup](docs/ACCOUNTS.md).

## Hardware & Wiring

- **MCU:** Seeed Studio XIAO ESP32-C3 (RISC-V 160 MHz, 400 KB SRAM, 0 MB PSRAM, 4 MB Flash)
- **Display:** GoldenMorning 1.28" Round IPS TFT LCD (240×240 RGB565, GC9A01, 4-wire write-only SPI, 7-pin header; backlight tied on internally)
- **Battery:** 3.7V 400–500 mAh single-cell PCM LiPo → SPDT slide switch → `BAT+` / `BAT−`

| XIAO ESP32-C3 | GPIO | GC9A01 Pin |
|---|---|---|
| `3V3` | – | `1. VCC` |
| `GND` | – | `2. GND` |
| `D10` | `GPIO10` | `3. SCL` (SPI2 SCK) |
| `D8` | `GPIO8` | `4. SDA` (SPI2 MOSI) |
| `D1` | `GPIO3` | `5. DC` |
| `D2` | `GPIO4` | `6. CS` |
| `D3` | `GPIO5` | `7. RST` |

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
python serve.py
```

Open `http://localhost:8080` in Chrome or Edge (desktop/Android), or Bluefy on iOS. For phone use over a LAN or GitHub Pages, serve over **HTTPS** (required for Web Bluetooth and Spotify PKCE).

- **3D Interactive Companion (`web/`):** Dark ambient stage with a 3D spherical cursor-tracking blob, orbiting shape previews, dynamic leader lines, custom spectrum eye/pupil color pickers with perceptual color naming, and BLE sync.
- **Dev Studio (`?dev=1`):** Append `?dev=1` (or `#dev`) to access the 240×240 GC9A01 hardware simulator, Vinyl test bench (manual cover/track & Spotify PKCE), all 50 expressions, 20 rare FX, and BLE logs.

## Android Companion App (`android/`) & Cloud APK Build

For Android users, `android/` provides a native Kotlin WebView + BLE + `NotificationListenerService` wrapper that reads system Now Playing metadata & album art (Spotify, YouTube Music, Apple Music, etc.) after optional notification access is enabled from **find → Enable music sync**.

- GitHub Actions workflow ([build-android.yml](.github/workflows/build-android.yml)) builds `CharmCompanion-debug.apk` in the cloud without requiring local Android Studio installation.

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