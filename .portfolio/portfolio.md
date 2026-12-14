---
slug: esp32-charm
title: ESP32-C3 Round-Display Charm
displayName: Charm
publish: true
visibility: public
featured: false
status: shipped
year: 2026
role: Embedded + Full-Stack
stack: C++ · NimBLE · Web Bluetooth · Kotlin
tag: Embedded Hardware & Companion · 2026
theme: systems-dark
live: https://charms.kshayik.com
metrics:
  - 240×240 RGB565 framebuffer (115,200 B) in 400 KB SRAM with zero PSRAM
  - 100 weighted colorways × 4 pupil shapes, 50 expressions, 20 rare FX
  - 28,800 B cover + 3,072 B 1024×24 1-bit ring verified via Fletcher-16 over BLE
  - 33 ms active frame pacing (~30 FPS) over 40 MHz SPI
  - 15/15 Node unit tests verifying firmware/web protocol and table parity
redact: []
showcase: false
---

### A Pocket Display With No Buttons or Sensors
Built around a Seeed Studio XIAO ESP32-C3 (RISC-V 160 MHz, 400 KB SRAM, 0 MB PSRAM) and a GoldenMorning 1.28" 240×240 GC9A01 round IPS TFT over 40 MHz SPI, **Charm** runs entirely over BLE without external sensors or physical buttons. By default it acts as an expressive **Idle Pet** with 100 weighted colorways × 4 pupil shapes (`dot`, `circle`, `cat`, `acorn`), 50 parametric expressions, natural blinking and saccades, doze/sleep/REM-dream progression, and 20 rare special effects.

### Static SRAM Budget & Lockstep Vinyl Rendering
With 400 KB of internal SRAM and no PSRAM, every large buffer is allocated once at boot before NimBLE initializes to prevent heap fragmentation:
- **Display & Staging:** A contiguous 240×240 RGB565 framebuffer (`115,200` B), active + staging cover buffers (`120×120` RGB565 big-endian, `28,800` B each), and active + staging perimeter ring buffers (`1024×24` 1-bit, `3,072` B each), plus a `4,096` B precomputed `int16` trig LUT.
- **Vinyl Now-Playing Mode:** When music starts, the display transitions via a circular iris wipe into a co-rotating `120×120` album cover (16.16 fixed-point inverse rotation) framed by an album-accent ribbon and spinning `1024×24` 1-bit perimeter track text in high-contrast ink.
- **Deterministic Loop:** BLE callbacks only copy into staging buffers and raise spinlock event flags; the main loop validates transfers via Fletcher-16, debounces NVS config writes (`2 s`), paces active frames at `33 ms` (~30 FPS, `100 ms` asleep), and reverts to Idle Pet after `45 s` without a playback heartbeat.

### Custom BLE Protocol, Web Companion & Android Media Bridge
A custom 5-characteristic BLE GATT service (`CONFIG`, `CONTROL`, `DATA`, `STATUS`, `INFO`) with `ATT MTU 247` drives two companion clients:
- **Zero-Build Web Bluetooth Companion (`web/`):** A static ES-module app featuring a 3D spherical cursor-tracking companion, orbiting pupil-shape switchers, an in-eye spectrum color wheel with perceptual color naming, and a `?dev=1` Dev Studio with a live 240×240 GC9A01 simulator, Spotify PKCE integration, and manual Vinyl bench.
- **Native Android Companion (`android/`):** A Kotlin WebView + `BluetoothGatt` + `NotificationListenerService` wrapper that reads system Now Playing metadata and album art (Spotify, YouTube Music, Apple Music, etc.) silently in the background with the screen off, built automatically via GitHub Actions.
- **Cross-Stack Verification:** `15` passing Node unit tests (`node --test web/test/*.test.mjs`) enforce Fletcher-16, packet encoding, RGB565 big-endian conversion, dominant color extraction, 1-bit ring packing, and exact constant/table parity between `web/` and `firmware/src/`.
