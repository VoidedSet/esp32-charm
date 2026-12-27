# Implementation Plan — ESP32-C3 Round-Display Charm

This is the original design plan. For current setup use [the README](../README.md), [the BLE protocol](PROTOCOL.md) and [account and location setup](ACCOUNTS.md).

## 0. Reference & licensing decision

The reference repo (`nadellasripad11/starboy-diy`) was inspected. Its `LICENSE` is
**"All rights reserved … no permission to copy, modify, redistribute … or build derivative
works."** Therefore **no code, colorway tables or expression tables were copied or adapted.**
Only non-copyrightable *ideas* are reused: two big ovals on black, flat-colour eyes with a
second-colour pupil, a table of parametric expressions, blink/saccade/doze behaviours,
a sprite/framebuffer approach to avoid flicker. Everything here (engine, tables, protocol,
web app) is an independent implementation. If the author grants written permission, a
closer port could be revisited. All MPU6050 / MAX4466 / DS18B20 concepts are simply absent.

## 1. Current architecture

The browser and Android WebView share the same UI. The browser uses Web Bluetooth. Android supplies native GATT, foreground beacon scanning and media sessions. Both clients use the same Supabase project for accounts, claims and sightings.

The device accepts one BLE connection. The main loop prioritizes pairing, map, vinyl and idle in that order. Vinyl needs a playback heartbeat within 45 seconds. A circular wipe transitions between modes.

## 2. Display memory

The 240×240 RGB565 framebuffer needs 115,200 bytes. Cover art uses two 28,800-byte buffers. The monochrome 1024×24 text strip uses two 3,072-byte buffers. Vector maps use two 4,096-byte buffers. Additional memory is needed for BLE, lookup tables, stacks and other state. Check serial heap logs on the physical board.

The main loop verifies Fletcher-16 and lengths before activating received data. The vinyl renderer rotates the cover and text together. The vector renderer draws the received roads and pin. The eye engine handles 100 colorways, four pupil shapes, 50 expressions and 20 effects.

## 3. Verification

Build with `pio run -d firmware`. Run `node --test web/test/*.test.mjs`. CI builds the Android debug APK with JDK 17 and Gradle 8.9. See [account setup](ACCOUNTS.md) for the database tests and the two-phone check.

## Original design notes (historical)

The following pre-implementation estimates and mode descriptions are retained for reference. They predate the 24-pixel text ring, pairing and map support.

### 1. Architecture

```
 Phone browser (static page, Web Bluetooth)          XIAO ESP32-C3
 ┌────────────────────────────────┐   BLE GATT   ┌─────────────────────────────┐
 │ Spotify (PKCE) / manual source │──────────────▶ NimBLE peripheral (1 conn)  │
 │ cover → 120×120 RGB565, accent │  ctrl/data   │  events → main loop         │
 │ title → 1024×16 1‑bit text ring│              │  Idle: EyeEngine            │
 │ eye colours / expressions UI   │◀─────────────│  Vinyl: VinylRenderer       │
 └────────────────────────────────┘   status     │  240×240 RGB565 framebuffer │
                                                 │  → LovyanGFX → GC9A01 (SPI) │
                                                 └─────────────────────────────┘
```

#### Mode logic (firmware `main.cpp`)
- `vinyl wanted = connected && playing && (last playback msg < 45 s ago)`.
- Otherwise **Idle Pet** (default at boot, on disconnect, on pause, on heartbeat timeout).
- Transitions use a circular iris-wipe (`reveal` radius) – no extra buffers.

### 2. Memory budget (400 KB SRAM, no PSRAM)

| Item | Bytes | Notes |
|---|---|---|
| Framebuffer 240×240 RGB565 | 115,200 | one contiguous block, allocated once in `setup()` **before** BLE init |
| Cover active + staging (120×120×2 ×2) | 57,600 | staging receives BLE chunks; swapped by main loop after checksum |
| Text ring active + staging (1024×16/8 ×2) | 4,096 | 1-bit |
| Trig LUT (1024×2×int16) + radius-zone LUT | ~14,000 | built once |
| NimBLE (1 connection, peripheral only) | ~45,000 | build flags trim central/observer roles |
| **Total** | **≈235 KB** | leaves ≈50–70 KB free heap for stacks / NimBLE |

Rules that avoid fragmentation and WDT resets:
1. All large buffers allocated once at boot; **no `new`/`String`/`std::string` in the loop**.
2. BLE callbacks only `memcpy` into staging buffers and set event bits (spinlock). No drawing,
   no flash writes, no checksum work in the BLE host task.
3. Cover/ring swap happens in the main loop after a Fletcher-16 check; BLE ignores data
   while a commit is pending (the web app waits for the ACK notification).
4. Every frame ends with `vTaskDelay`, so the idle task always feeds the watchdog.
5. NVS writes are debounced (2 s) and happen in the main loop.
6. `Serial` TX timeout 0 – never blocks when no USB host is attached.

### 3. Vinyl renderer (all in SRAM, no sprite rotation library)

- **Centre cover**: 120×120 RGB565 sprite, circular crop r=59, rotated clockwise by
  inverse mapping with 16.16 fixed-point row stepping (≈11 k px/frame, no per-pixel mult).
- **Vinyl body**: r 62–90 grooves from an r²→zone LUT, two static glare wedges (integer
  cross-product wedge test – no `atan2`).
- **Accent ring** r 92–97 in the album's dominant colour with a rotating bright sweep.
- **Text ring** r 101–116 rotates *counter-clockwise*: phone pre-renders title/artist to a
  1024×16 1-bit strip (full Unicode, any font); firmware forward-maps set bits through a
  sin/cos LUT. 1024 columns oversample the arc so no holes appear.
- Target ≈ 30 fps (render ≈ 6–8 ms, SPI push 40 MHz ≈ 23 ms).

### 4. Idle Pet renderer

Replicated from `nadellasripad11/starboy-diy` with external sensor code (MPU6050, MAX4466, DS18B20, backlight PWM) stripped:
- 100 weighted colorways × 4 pupil shapes (`dot`, `circle`, `cat`, `acorn`) with seed-based weighted rolling on first boot or `OP_REROLL`.
- Rotated oval scan-line renderer (`ellSpan`), pivot-squash blinking, brow slant cuts, parabolic smile cheek cut, 50 parametric expressions, weighted idle micro-expression cycling, saccades, doze/sleep/REM-dream progression, and all 20 rare special effects (`rainbow`, `hearts`, `stars`, `glitch`, `matrix`, `spiral`, `loading`, `error`, `derp`, `smug`, `cry`, `laugh`, `shocked`, `dead`, `galaxy`, `heartbeat`, `fire`, `hypno`, `starfield`, `rgb glitch`).

### 5. BLE protocol (see `docs/PROTOCOL.md`)

One service, 5 characteristics: `CONFIG` (r/w 16 B), `CONTROL` (w), `DATA` (w-no-rsp chunks),
`STATUS` (notify), `INFO` (r). Cover ≈ 28.8 KB → ~180 chunks, typically 1.5–5 s.

### 6. Web app (`web/`, zero build, zero install)

`index.html` + ES modules. Sources: **Spotify Web API (PKCE, user's own client ID)** and
**manual** (title/artist/image/play-pause). Pipeline: image → canvas → 120×120 → RGB565
BE bytes; dominant colour = saturation-weighted histogram; title → canvas text ring bitmap.
UI: colour presets/pickers, shape, expression grid (live preview on device), energy, spin.

> **Platform limits (honest):** browsers cannot read other apps' now-playing metadata, so a
> source with a web API (Spotify) or manual entry is required. Web Bluetooth works in
> Chrome/Edge on Android and desktop; iOS needs a Web-Bluetooth browser (e.g. Bluefy). The
> page must stay open (screen wake-lock is requested) while bridging.

### 7. Milestones / commits

1. `docs`: plan, protocol, wiring, licensing note
2. `firmware`: project, display, framebuffer, eye engine, vinyl renderer, BLE, main — builds clean
3. `web`: protocol/imaging libs + node tests, UI, Spotify/manual sources
4. `docs`: README, build/flash/test guides

### 8. Verification

- `pio run` compiles; report flash/RAM usage.
- `node --test web/test` – protocol, Fletcher-16, RGB565, dominant colour, ring packing,
  expression-table parity with firmware.
- On-device checklist in README (colour order, `invert`, heap/min-free logs over serial).
