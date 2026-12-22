# ForestGuard AI

ForestGuard uses a Raspberry Pi to detect chainsaw sounds and an Arduino to handle event transport. The dashboard displays incident history and delivery status.

| Component | Source |
| --- | --- |
| Arduino V2 firmware | [Arduino sketch](Arduino/ForestGuard_Node_V2/ForestGuard_Node_V2.ino) |
| Raspberry Pi audio inference | [Microphone monitor](Dashboard/tools/pi_monitor.py) |
| Raspberry Pi event transport | [Sender](Raspberry_Pi/transport.py) |
| Dashboard and backend | [Dashboard](Dashboard/) |
| Database migrations | [Database](Database/) |
| LoRaWAN payload codec | [LoRaWAN](LoRaWAN/) |
| Simulation and tests | [Simulation](Simulation/) and [Tests](Tests/) |

The microphone-to-dashboard path has been exercised through the physical Arduino in USB simulation mode with a Supabase storage receipt. Reception through the ESIB gateway and the radio application acknowledgement still require field verification.

See the [project state](PROJECT_STATE.md) and [communication protocol](Documentation/COMMUNICATION_PROTOCOL.md). Running the hardware integration requires the separately supplied model weights and private device configuration.

## Source coverage

The final branch includes the [Pi model runtime and preprocessing](AI_Model/ForestGuard_AI_Model/), the [Arduino LMIC dependency with its upstream license](Libraries/ForestGuard_LMIC/), and the integration code listed above. The model package separately supplies the weights and reference WAV recordings. Arduino builds require the private `device_secrets.h` and a local Arduino AVR toolchain. Earlier model-training experiments and datasets are managed separately from this deployment repository.

## Campus radio evidence in the dashboard

Open the LoRaWAN Network page and import a timestamped Arduino REAL trace. The card correlates the OTAA join, uplink completion and matching network ACK by delivery ID. It displays application ACK and backend storage independently. The import is local to the viewer and does not create database records. For a local demonstration, a filtered trace can also be placed at Dashboard/dist/browser/radio-test.log after each Angular build; the loopback dashboard refreshes that file. Keep raw traces and credentials outside the public repository.

Campus RF follow-up (21 December 2026): a confirmed 35-byte FG3 diagnostic at EU868 DR3 (SF9), 868.1 MHz and 14 dBm received a network ACK on its first attempt. The downlink contained no application bytes. The final V2 firmware now starts data uplinks at DR3 with ADR disabled for the campus demo; standard OTAA, duty scheduling, nonce journal and physical arm interlock are preserved. This is one diagnostic result and does not establish overall packet reliability. The ChirpStack/ESIB JSON integration remains required for backend storage.

### One-command shared microphone demo (Windows)

From any PowerShell terminal, run:

    pwsh -File .\Start-ForestGuard.ps1

When running from a different directory, use the absolute path to the script. It builds the dashboard, reuses the process's Supabase settings or the local Windows DPAPI credential file at %LOCALAPPDATA%/ForestGuard/demo-credentials.xml, or prompts for the two keys when neither is available, opens the local dashboard, and starts the Pi microphone monitor in SIMULATION transport mode. Use -Pi HOST if the Pi is reachable under a different hostname. The private key is passed to the backend process via its environment.
