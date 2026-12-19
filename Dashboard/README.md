# ForestGuard AI

A light, English-language Angular 21 dashboard for the USJ–ESIB ForestGuard project. The overview, map, alerts and field fleet use a clearly labeled demonstration snapshot. The LoRaWAN view lists separately sourced IoT-G4 uplinks.

## Open the dashboard

Extract the entire ZIP to a folder. On Windows, double-click **Start Dashboard.cmd**. Keep its console open. The dashboard usually opens at http://127.0.0.1:4208. If another copy is running, the Windows launcher opens this copy on an available port. Node.js 22 LTS is required. The included build, map and fonts work offline and require no npm installation to launch.

On other platforms or from a terminal, run `node server/index.mjs` in the extracted folder and open the same address.

## Present the project

- **Overview and zone map.** Explore Shouf, Horsh Ehden, Tannourine and Jabal Moussa. Drag to pan and use the zoom buttons, double-click or pinch to zoom. With the terrain focused, arrow keys pan, + and − zoom, and Home resets. The crosshair centers on the selected zone. The terrain depicts real landforms. The markers represent illustrative sites and the 12 sensor records are synthetic.
- **Alert log.** Filter by zone, period and review status. Open a detection to update its status in this browser. Export the current results to CSV. Acoustic classifications require on-site verification.
- **Sensors.** Inspect simulated battery, RSSI, SNR, spreading factor and last uplink. The role of RSSI and SNR is link diagnosis. Reserve markers alone cannot establish coverage.
- **LoRaWAN network.** Follow Arduino + Dragino → receiving gateway → ChirpStack → the dashboard. Inspect frequency, spreading factor, bandwidth, and RSSI/SNR for each receiving gateway supplied by ChirpStack. Click **Import JSON** to inspect a ChirpStack v3 or v4 uplink export. The included `examples/SYNTHETIC-iot-g4-up.json` is a fictional event for rehearsals. Imports are marked **Local import** and stay in the browser.

## Connect the ESIB gateway feed

The local test record documents an OTAA join and one diagnostic transmission on 19 November 2026. To establish reception through the university gateway, compare a matching ChirpStack `up` event’s gateway identifier in `rxInfo` with the gateway EUI issued by ESIB. Confirm the application, device, time and test sequence.

1. Obtain the device EUI, gateway EUI, and permission to configure the application’s HTTP integration from the ESIB administrator. A JSON export is sufficient to inspect a recorded event locally.
2. Choose a new, random secret for this webhook. Start the included Node service with the following environment variables. Set the gateway EUI that ESIB confirms as the receiver to verify.
   
   | Environment variable | Value |
   | --- | --- |
   | `FG_WEBHOOK_TOKEN` | Dedicated secret of at least 24 characters |
   | `FG_DEVICE_EUI` | IoT-G4 device EUI as 16 hex characters |
   | `FG_ESIB_GATEWAY_ID` | University gateway EUI as 16 hex characters |
   | `FG_PORT` | Optional loopback listener port, default 4208 |
   | `FG_DATA_FILE` | Optional data file path, default `data/uplinks.json` |
3. Make only `POST /api/chirpstack` reachable over HTTPS from the approved ChirpStack host through the team’s reverse proxy. Configure its HTTP integration for JSON and set the HTTP header `X-ForestGuard-Token` to the dedicated secret. The loopback dashboard and `GET /api/uplinks` can remain local.
4. After a known test, open **LoRaWAN network**. Authenticated events appear as **Webhook**. The ESIB badge requires the configured gateway’s exact ID in that event’s receiver list. A local import can help inspect the ID while preserving its unverified origin.

The current decoder accepts the ForestGuard v1 payload on FPort 42, a 14-byte diagnostic or simulated alert. A future real acoustic model needs an agreed alert payload and device-to-zone registry before its results appear in the field alerts. Keep LoRaWAN keys in ChirpStack and device provisioning storage. The webhook uses its own secret.

ChirpStack documentation for [HTTP integration](https://www.chirpstack.io/docs/chirpstack/integrations/http.html) and [v4 uplink event fields](https://www.chirpstack.io/docs/chirpstack/integrations/events.html) and [v3 uplink event fields](https://github.com/brocaar/chirpstack-docs/blob/master/docs/application-server/integrations/events.md).

## Develop

With supported Node.js installed, run `npm ci` and `npm run build`. Use `npm start` to serve the result. For development, leave the local service running in one terminal and use `npm run dev` in a second terminal. The Angular dev server proxies its API requests to port 4208.

Run `npm test` against the included build to repeat the map geometry, codec and local HTTP tests. The tests use synthetic events and temporary files. `TEST_RESULTS.md` records the checks run on this release.

### Proposed v2 simulated integration

The `integration-v2-simulated` branch accepts the proposed 14-byte ForestGuard v2 chainsaw payload on port 42 with source `SIMULATED`, confidence 0–100 and a 64-bit event ID. The existing v1 decoder remains supported. The LoRaWAN log shows the simulation label, score and event ID. The receiver and radio metadata remain empty for the local mock.

To exercise the contract locally, build the dashboard and start an isolated server from PowerShell:

```powershell
$env:FG_PORT = '4218'
$env:FG_DATA_FILE = 'data/simulated-uplinks.json'
$env:FG_DEVICE_EUI = '0000000000000001'
$env:FG_ESIB_GATEWAY_ID = ''
$env:FG_WEBHOOK_TOKEN = 'synthetic-local-bench-only-token'
npm start
```

In another PowerShell terminal, run the Python standard-library simulator and replay its first event:

```powershell
$env:FG_WEBHOOK_TOKEN = 'synthetic-local-bench-only-token'
python tools/simulate_event.py --db data/simulator.sqlite3 --endpoint http://127.0.0.1:4218 --confidence 95
python tools/simulate_event.py --db data/simulator.sqlite3 --endpoint http://127.0.0.1:4218 --replay 0000000000000001
```

Open `http://127.0.0.1:4218` and select **LoRaWAN network**. The replay should leave one matching event. The simulator durably allocates its ID in a local SQLite database before dispatch. The mock converts a serial frame to a fictional ChirpStack uplink and verifies the persisted dashboard API record. The existing backend still uses a bounded JSON store. Hardware serial, the production database and application receipt, the radio path, ESIB reception and real inference integration remain pending.

To repeat the optional browser suite, use a terminal in this folder and run `npm install --no-save playwright`. Start this release and run `npm run test:browser` in a second terminal with Chrome installed. Set `FG_BROWSER_CHANNEL=msedge` for Edge, and set `FORESTGUARD_QA_URL` to the address printed by the launcher if it uses a different port. The browser checks write screenshots and scenario results to `qa-output/`.

## Source notes

- Project content follows the supplied ForestGuard proposal and local test record. The LoRaWAN views use the terminology from the supplied *LoRaWAN Specification*, *LoRaWAN Design Principles and Radio Interface*, and *LoRaWAN Network Planning* course material.
- Reference for browsing zones and alert queues: [Forest Watcher](https://fw.globalforestwatch.org/).
- Relief generated from [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/). SRTM and GMTED terrain data courtesy of the U.S. Geological Survey, with global bathymetry from NOAA ETOPO1 as applicable. See [terrain data attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
- Cedar banner at `public/assets/cedar-hero.webp` was created with the built-in ImageGen tool for this dashboard. The prompt was “Photorealistic cinematic landscape photograph for the right side of a shallow panoramic banner in a bright Lebanon forest monitoring dashboard. Layered ridges of Mount Lebanon, a lush real-looking grove of mature Lebanese cedars with broad table-shaped crowns clustered in the RIGHT half especially at lower and right edges, pale fog between mountains, textured dark sage and desaturated fern-green foreground, softly luminous warm ivory sky and light mist in the LEFT half leaving room for an overlay. Fine subtle natural film grain. Scenic mountains fading left into airy sage, overall soft daytime light, sophisticated editorial nature photography, realistic terrain, no person or buildings or road or objects, absolutely no text, no graphics, no borders. Wide landscape ratio 3:1 composition, focal trees at right side and mid-height to allow a thin panoramic crop.”
