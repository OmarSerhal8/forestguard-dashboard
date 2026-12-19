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
