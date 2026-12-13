# Wiring

| XIAO ESP32-C3 | GPIO | GC9A01 7-pin module |
|---|---|---|
| 3V3 | – | 1 VCC |
| GND | – | 2 GND |
| D8 | 8 | 3 SCL (SPI2 SCK) |
| D10 | 10 | 4 SDA (SPI2 MOSI) |
| D3 | 5 | 5 DC |
| D1 | 3 | 6 CS |
| D2 | 4 | 7 RST |

Leave D0/GPIO2 and D9/GPIO9 unconnected (strapping). MISO unused. No backlight pin:
the backlight is always on, so brightness cannot be dimmed in software (expect ~40–60 mA
total while awake; a 400 mAh cell lasts roughly 6–9 h).

Battery: LiPo `+` → SPDT slide switch → XIAO `BAT+`; LiPo `−` → `BAT−`. Charges via USB-C.

Note: GPIO8 is a boot-strapping pin on the C3; it is only sampled at reset and an SPI clock
line to the display does not interfere with it on this module.
