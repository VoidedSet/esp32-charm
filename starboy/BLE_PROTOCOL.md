# Starboy BLE

Starboy uses a separate GATT service from Charm. Discover by service UUID, connect, negotiate MTU 247 if supported, and subscribe to TX. This prototype accepts one central without authentication. Anyone nearby could connect, change settings or interrupt SOS. Use in controlled tests only.

| Attribute | UUID | Access |
|---|---|---|
| Service | `81d60001-73e4-4b0f-92a9-106cca07c451` | Advertised |
| RX | `81d60002-73e4-4b0f-92a9-106cca07c451` | Write or write without response |
| TX | `81d60003-73e4-4b0f-92a9-106cca07c451` | Notify |

## Phone to device

One write contains a one-byte opcode followed by its payload. Keep each write within the negotiated MTU minus three bytes and the 191-byte characteristic limit. There is no app-level fragmentation. The callback validates the layout and copies into an eight-command FIFO. Malformed or excess writes are discarded. Disconnect clears pending commands. ATT success does not guarantee application delivery.

| Opcode | Payload |
|---|---|
| 01 | Fitness level 0–2, one byte |
| 02 | Mood, one byte. 0 default, 1 happy pat, 2 dizzy shake, 3 calm breathing, 4 sleepy |
| 03 | Title, LF (0A), artist. Up to 190 bytes including separator, no NUL. Limit each field to 96 bytes to avoid truncation. Use ASCII for predictable display. |
| 04 | Little-endian uint32 timeout in milliseconds followed by safe-zone flag 0 or 1. Timeout clamps to 10 seconds through 24 hours. A safe zone suppresses automatic SOS. |
| 05 | Playback, 0 paused or 1 playing |
| 06 | Mode, 0 eyes, 1 Spotify, 2 map |

For example, write `04 a0 bb 0d 00 00` for 900,000 ms outside a safe zone. Settings live in RAM.

## Device to phone

Each notification has exactly two bytes, event type then value. Media events request an action from the phone. The phone handles playback and sends the resulting metadata and state.

| Type | Values |
|---|---|
| 01 gesture | 1 front double tap, 2 pat, 3 left, 4 right, 5 shake, 6 calm |
| 02 mode | Same as RX opcode 06 |
| 03 media | 1 toggle playback, 2 next, 3 previous |
| 04 power | 0 active, 1 bag sleep, 2 standby, 3 SOS |

## SOS advertising

Without provisioning, the service stays connectable during SOS with short name `SOS` and scan response `Starboy SOS`. With both test formats provisioned, each slot lasts `cfg::BEACON_INTERVAL_MS` (10 seconds). The cycle is Starboy SOS, Apple, Starboy SOS, Google. One provisioned format alternates with Starboy SOS. Connecting pauses the scheduler and clears automatic SOS. The firmware stops advertising before changing the random address. Only connectable slots use the normal public address.

Optional lab fixtures belong in ignored `include/BeaconProvisioning.h`. Define only the formats being tested. Use comma-separated values without outer braces.

| Macro | Values |
|---|---|
| `STARBOY_APPLE_KEYS` | Quoted 56-hex-digit public keys |
| `STARBOY_GOOGLE_EIDS` | Quoted 40-hex-digit ephemeral identifiers |
| `STARBOY_GOOGLE_FLAGS` | One corresponding precomputed hashed flags byte per EID |

Each list advances one entry per slot of its format, wraps and restarts on boot. Missing or malformed entries fall back to another available format or the connectable service. No private keys belong in these files.

* The 31-byte Apple fixture follows the [OpenHaystack public-key layout](https://github.com/koenvervloesem/openhaystack-zephyr/blob/main/modules/openhaystack/src/openhaystack.c). The first six key bytes determine a static random address. The upper two bits of the first byte are preserved in byte 29.
* The 29-byte Google fixture follows the [Find Hub frame layout](https://developers.google.com/nearby/fast-pair/specifications/extensions/fmdn). Type 0x41 denotes unwanted tracking protection mode. The fixture uses a random static address per boot. It does not implement the protection protocol, key derivation, authenticated mode transitions or synchronized identifier rotation.

These are packet-format experiments for an isolated BLE test environment. A repeated public key, static EID or looping list is linkable and unsuitable for deployed tracking. Neither network is enrolled. There is no production provisioning, reporting or location retrieval in this BLE service. Do not rely on it for emergencies.

## Check the wire format

From `starboy/`, run `c++ -std=c++11 -Iinclude src/BeaconPayload.cpp test/beacon_payload.cpp -o beacon-test` and execute the resulting binary. On a test board, scan by service UUID, subscribe to TX, write `06 01` and expect `02 01`. Disconnect and issue `sos_on` over serial. Verify reconnectability and, with fixtures supplied, inspect the advertising intervals and raw frames in a BLE sniffer. Reconnect to end SOS.
