## 2026-12-19 | Current V2 checkpoint
V1 still installed per prior evidence. Node V2 compiled, software simulation verified, physical USB and RF pending. Pi model backed up. See Documentation/V2.

# Current state — 18 December 2026

## Confirmed user decisions
- ForestGuard AI aims to identify possible chainsaw sounds and notify forest guards. Detection does not prove illegal logging. University proof of concept, not production forest deployment.
- Raspberry Pi 5, 8 GB RAM replaces original ESP32-S3 design. User has the Pi and reports the model was fixed on another laptop; updated code/checkpoint not in this bundle. Actual Pi setup and model execution not verified here.
- Prioritize communication with synthetic data; leave microphone/model integration to the end. Preferred future mic: INMP441 I2S (3.3 V); driver on Pi 5 and model format still require testing. Not needed now.
- No solar panel, battery or charging implementation in current scope. Use existing mains USB-C supply.

## Equipment inventory (user photos / discussion)
Pi 5 8 GB, microSD 64 GB, reader, active cooler, USB-C power supply, Ethernet/HDMI accessories, Arduino Uno, Dragino LoRa Shield v95 (868 MHz label discussed), antenna. Need a USB-A to USB-B data cable for Uno; confirm actual cable and power rating. Check shield seating, band, antenna label and Pi power supply before RF. Pi OS install/SSH status unknown. No additional equipment purchase necessary for initial test if those pieces are available. No claim of hardware inspection by Codex until it sees it.

## Authoritative existing communication baseline
Original archive: `sources/private/ForestGuard_Equipe_PRIVE_20261119.zip` (extract contains `ForestGuard/`). Read `README.txt`, `docs/RESULTAT_TEST_20261119.md`, `docs/TECHNICAL_NOTES.md`, `docs/VALIDATION.json`, `evidence/`, `firmware/`, `server/`, `tests/`. Original archive contains private device secret; do not print it.

- Arduino target `arduino:avr:uno`, AVR core 1.8.6, bundled isolated MCCI LMIC 4.1.1, EU868/SX1276, LoRaWAN 1.0.2 regional parameters A, OTAA, Class A (verify server profile matches). Application `IoTCourse-26-27`, device `IoT-G4`. DevEUI in private baseline. Do not assume JoinEUI/profile/gateway settings from other devices.
- SPI pinmap: NSS D10, RESET D9, DIO0 D2, DIO1 D6, DIO2 D7. Uno SPI D11/D12/D13 or correct shield ICSP routing. Radio version 0x12 is SPI response, not frequency verification.
- Installed final sketch: `firmware/ForestGuard_LinkTest/ForestGuard_LinkTest.ino`; baud 115200. Boot is passive (`RADIO_OK`, `EEPROM_NEXT_NONCE=...`, `READY_NO_RF`). Only exact `START` + newline triggers RF. `X` stops test. Maximum one application packet, three joins and ten-minute join timeout; LMIC duty cycle. A reset/opening USB may restart the board but should not send RF. No `ALERT` or `A` command supported by final firmware. Do not send START in serial-only phase.
- `nonce_store.h` journals next unused DevNonce in last 128 EEPROM bytes. Save before join TX. Maintain persistence across future firmware changes; never clear or reuse nonces. `start_gate.h` exact command gate.
- Baseline payload: FPort 42, 14 bytes big-endian: bytes 0–1 ASCII FG, 2 schema=1, 3 type=0 diagnostic (type=1 reserved simulated alert in decoder only), 4–5 sequence, 6–9 run ID, 10–13 uptime seconds. `server/chirpstack_codec.js` supports v4 `decodeUplink` and v3 `Decode` and marks baseline payload simulated. Final firmware emits only type 0. No score in schema 1.
- `ForestGuard_FIXED.ps1` is a separate Windows variant, not authoritative; offers obsolete `A` command. Compare with original before reusing any port-detection changes. Original Windows scripts are not Linux tools. Guide HTML may link to old D: paths; use extracted relative files instead.

## What was measured on 19 Nov 2026 (+02:00)
| Time | Actual historical result |
|---|---|
| 10:50:49 | RADIO_VERSION=0x12; passive boot; explicit START |
| 10:50:52 | One OTAA join request, DevNonce 0, 868.5 MHz, DR5 |
| 10:50:57 | Valid JOINED; one unconfirmed FPort 42 uplink started, 868.3 MHz, DR5 |
| 10:50:58 | TX_COMPLETE count=1; TEST_DONE; radio shutdown |
| 10:52:53 | Final revised firmware passive boot; EEPROM_NEXT_NONCE=1 |

Original final build passed (24650 bytes flash, 1171 bytes globals, 877 bytes left for stack/locals; extracted path build 24754 / 1275 / 773). Native and codec checks passed historically. No new build/test in this handoff. Final revision's RF path was not retested; original flash backup not included, and the purported EEPROM backup was invalid. Do not restore it.

**Still unverified:** current Pi/board state; current server/device profile; actual ESIB gateway ID and ownership; matching genuine server UP event, RSSI/SNR/fCnt; reception of unconfirmed diagnostic uplink; current network coverage; backend integration permission. OTAA success proves bidirectional connectivity to a LoRaWAN network historically, not reception of the application packet or specific campus gateway. Do not invent values.

## Academic requirements
Professor's Oct 2026 project brief requires end-to-end service over ESIB LoRaWAN, at least one task per layer (implementation/design/study), working code, proof of concept and technical documentation. Course model: Device, Network, Service/Application Support, Application, plus cross-cutting Management and Security. Team size in official brief is five; old slides say six. Confirm instructor approval before final report. Current mains-powered PoC does not claim autonomous field operation. Future work may mention solar as optional only.
