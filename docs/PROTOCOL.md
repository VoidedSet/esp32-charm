# BLE Protocol v1

Device name: `Charm`. Advertises the service UUID below (Web Bluetooth filters on it).

| Item | UUID |
|---|---|
| Service | `7c3a0001-5b1e-4f6a-9d2c-1a8e0c4b7f00` |
| CONFIG  (read, write) | `7c3a0002-…` |
| CONTROL (write)       | `7c3a0003-…` |
| DATA    (write w/o response) | `7c3a0004-…` |
| STATUS  (read, notify)| `7c3a0005-…` |
| INFO    (read)        | `7c3a0006-…` |

(`…` = `-5b1e-4f6a-9d2c-1a8e0c4b7f00`.) All multi-byte ints little-endian.

## INFO (read, v1 with optional extensions)
`[protoVer, fwMajor, fwMinor, coverSize, ringW lo, ringW hi, ringH, flags]`
→ v1: `1, 1, 0, 120, 0x00, 0x04 (=1024), 24, flags` (`bit0=setupDone`, `bit1=pairingEnabled`, `bit2=mapEnabled`).

Legacy devices can return just the first eight bytes. New devices append the six raw beacon ID bytes at offsets 8–13. After app pairing succeeds an INFO reread also includes a 16-byte ownership secret at offsets 14–29. Only the account link flow should request this value. Never log it. See [account setup](ACCOUNTS.md).

## CONFIG (16 bytes, persisted in NVS after 2 s)
| idx | field |
|---|---|
| 0 | version (=1) |
| 1 | shape: 0 dot, 1 circle, 2 cat, 3 acorn |
| 2-4 | eye body RGB |
| 5-7 | left pupil RGB |
| 8-10 | right pupil RGB |
| 11 | expression: 0..49 locked, 255 auto |
| 12 | energy: 0 calm, 1 normal, 2 lively |
| 13 | vinyl spin, deg/s = value × 2 |
| 14-15 | reserved (0) |

## CONTROL opcodes (write with response)
| op | payload | meaning |
|---|---|---|
| 0x01 | state(0/1), r, g, b [, tr, tg, tb] | PLAYBACK. Optional `tr, tg, tb` sets ribbon text ink. Resend every ≤10 s while playing (device reverts to Idle after 45 s of silence) |
| 0x02 | expr, holdSec | POSE: show expression temporarily |
| 0x03 | – | WAKE / poke |
| 0x04 | rareIdx (0..19) | FX: trigger one of the 20 rare animations |
| 0x05 | active(0/1), timeOfDay(0=day, 1=evening, 2=night) | MAP_MODE: switch to/from Vector Map |
| 0x10 | – | COVER_BEGIN (reset receive counter) |
| 0x11 | len u16, fletcher16 u16 | COVER_COMMIT |
| 0x12 | – | RING_BEGIN |
| 0x13 | len u16, fletcher16 u16 | RING_COMMIT |
| 0x14 | – | MAP_BEGIN |
| 0x15 | len u16, fletcher16 u16 | MAP_COMMIT |
| 0x20 | – | RESET config to defaults |
| 0x21 | – | REROLL weighted seed colorway + shape |
| 0x30 | – | CLEAR_COVER (placeholder label, no art) |
| 0x40 | token[8] | PAIR_AUTH: authenticate with remembered 8-byte client token |
| 0x41 | code[6], token[8] | PAIR_CODE: verify 6-digit pairing code shown on device & trust token |
| 0x42 | – | PAIR_RESET: clear trusted tokens & reset `setupDone` |
| 0x43 | – | FIRST_SETUP_DONE: mark `setupDone` in NVS & trigger one-time intro wakeup |
| 0x44 | flags(u8) | BEACON_FLAGS: `bit0=lost`, `bit1=sos` |
| 0x45 | deg u16 | ROTATION: custom screen angle (`0..359` deg, persisted in NVS) |
| 0x46 | flags(u8), deg u16 | IMU_CFG: axis calibration (`bit0=swapXY`, `bit1=invX`, `bit2=invY`, `bit3=invZ`) + yaw offset (`0..359` deg) |

## DATA packet (write without response)
`[type, offset u16, payload…]` — type 1 = cover bytes, 2 = ring bytes, 3 = vector map bytes. `offset` is a byte
offset, chunks are sequential. Chunk payload ≤ MTU-6 (web app uses 160, halves on error).

- **Cover**: 120×120 RGB565, **big-endian** (high byte first), row-major, 28 800 B.
- **Ring**: 1024×24, 1 bit/pixel, row-major, 128 B/row (3,072 B), MSB = leftmost column, 1 = ink,
  row 0 = outer (top of glyphs), column 0 = 12 o'clock, increasing clockwise. Seamless wrap.
- **Vector Map**: ≤ 4,096 B compact polyline packet:
  - 12-byte header: `[version=1, timeOfDay(0..2), flags(bit0=hasFix, bit1=sos), roadCount, headingLo, headingHi, scaleLo, scaleHi, pinR, pinG, pinB, 0]`
  - Followed by `roadCount` polylines: `[roadClass(0=minor, 1=secondary, 2=major), pointCount(2..255), x0, y0, x1, y1, …]` (`x, y` in `0..240`).

Fletcher-16: `s1=(s1+b)%255; s2=(s2+s1)%255; return s2<<8|s1`.

## STATUS notifications `[code, a, b, c]`
`0x01` cover ok · `0x02` ring ok · `0x03` map ok · `0x81` cover rejected · `0x82` ring rejected · `0x83` map rejected ·
`0x10` mode (a: 0 idle, 1 vinyl, 2 pair, 3 map) ·
`0x20` pair ok (a: setupDone 0/1) · `0x21` pair code required (displayed on screen) · `0xA1` pair bad code (a: attempts left).

## BLE Crowdsourcing Beacon (Scan Response Manufacturer Data)
Company ID `0xFFFF`, 10-byte payload (`12` bytes on wire with Company ID):
`['C', 'H', version=1, flags(bit0=lost, bit1=sos, bit2=setupDone), charmId[0..5]]`

## Transfer sequence
`COVER_BEGIN → DATA… → COVER_COMMIT → wait STATUS 0x01/0x81`, then same for ring, then
`PLAYBACK(1, accent)`. Use the same sequence with MAP_BEGIN, DATA, MAP_COMMIT and STATUS 0x03 for live roads. Send MAP_MODE only after acknowledgement. The display priority is pairing, map, vinyl, idle. Disconnect clears map state.
