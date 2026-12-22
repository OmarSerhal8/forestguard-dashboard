# Shared deployment preparation

The local system remains available without any cloud account. `001_shared_schema.sql` is the migration for a **new team-owned Supabase project**. It creates project membership, shared mode, devices, incidents and deliveries, plus atomic FG3 ingestion and admin-only mode switching. GPS seed coordinates are illustrative. The cloud adapter is implemented but has not yet been connected to an actual Supabase project.

1. In the team's Supabase project, apply the migration once through the SQL editor. Invite/create team user accounts through Supabase Auth. Insert each authenticated team's `auth.users.id` into `project_members`, assigning `admin` only to responsible operators.
2. Keep server variables in a private host configuration. `FG_SUPABASE_URL` and `FG_SUPABASE_PUBLIC_KEY` identify the public project endpoint and publishable key. `FG_SUPABASE_SERVICE_KEY` is server-only. `FG_SIM_TOKEN` is a distinct randomly generated 64-hex-character producer token. `FG_WEBHOOK_TOKEN` is only required for the separate authorized ESIB ingress; `FG_DEVICE_EUI` and `FG_ESIB_GATEWAY_ID` must be provided from the confirmed ESIB configuration. Never place these secrets in Git.
3. Build `Dashboard` with `npm ci` and `npm run build`, then deploy `node server/index.mjs` to a Node.js 24 HTTPS hosting service with the private environment above and `FG_HOST=0.0.0.0`. The server accepts the hosting provider's `PORT` or an explicit `FG_PORT`. The Angular application displays team login when cloud configuration is present. API reads require project membership; the mode command requires admin membership. The dashboard polls the shared records every three seconds.
4. For a Pi SIM producer using the existing local SSH launcher, load the same cloud project configuration and `FG_SIM_TOKEN` privately on the laptop, then run `pwsh -File Start-Local.ps1 -Shared -Mic`. The launcher uses a loopback backend to commit to the shared PostgreSQL database. The hosted dashboard reads the same incident and delivery rows. The shared mode must be SIMULATION for SIM ingestion.
5. Test with two authenticated team members and a nonmember. Verify shared state, denied anonymous/nonmember access, successful database commit, matched USB application receipt in SIM, unchanged duplicate delivery counts and denial of mismatched mode. The REAL selection changes the server-side preferred transport; the physical Uno is never armed by this dashboard. Real ChirpStack downlink scheduling and application receipt validation over RF remain separate tasks.

The schema was checked against an isolated PostgreSQL-compatible test engine with a mock Auth schema. This validates SQL, membership policies, mode authorization and transaction outcomes in that environment. Actual Supabase Auth, hosted backend, field microphone and real RF end-to-end checks remain required as applicable.

## Real LoRaWAN through the authorized ChirpStack MQTT integration

The bridge in Dashboard/tools/chirpstack_mqtt_bridge.py runs on the same host as the backend. It subscribes to the one configured application/device uplink topic, requires the configured ESIB gateway ID in rxInfo, and sends the original JSON to the local authenticated ChirpStack ingress. Only after a matching LORAWAN storage receipt does it publish the 12-byte FG3 application receipt on FPort 43 to the same device command topic. A durable local SQLite file records publish attempts, so an ambiguous publish is not automatically repeated. MQTT broker acknowledgement means that the MQTT publish succeeded. The Arduino must still report REAL,APP_STORED for the corresponding delivery ID to confirm receipt over RF.

Required from the university: current MQTT broker URL, actual ChirpStack Application ID (not its display name or JoinEUI), official ESIB gateway ID, and scoped MQTT access to event/up and command/down for IoT-G4. MQTT credentials, if required, use TLS. The AppKey on the Arduino is not an MQTT or ChirpStack credential.

Set the existing private backend variables as documented above (including a dedicated FG_WEBHOOK_TOKEN, FG_DEVICE_EUI, and FG_ESIB_GATEWAY_ID). Select REAL mode through the shared administrator or authorized Supabase configuration. Restart the backend with the real ingress variables. The bridge uses these matching environment variables plus FG_CHIRPSTACK_APPLICATION_ID, FG_MQTT_URL, and optionally FG_MQTT_USERNAME/FG_MQTT_PASSWORD. From the repository root:

    python -m pip install -r Dashboard/tools/requirements-mqtt.txt
    python Dashboard/tools/chirpstack_mqtt_bridge.py --db .local/chirpstack-receipts.sqlite --backend http://127.0.0.1:4219

Keep the receipt DB when restarting and inspect any ATTEMPTED record before trying to enqueue again. An application receipt may be transmitted in a later Class A receive window. Run the bridge before sending the next supervised real test. A real ESIB MQTT connection and radio application receipt remain unverified until this campus configuration is provided.

Isolated bridge tests:

    python Dashboard/tools/test_chirpstack_mqtt_bridge.py

References:
- https://www.chirpstack.io/docs/chirpstack/integrations/mqtt.html
- https://www.chirpstack.io/docs/chirpstack/features/device-classes.html

## Arduino network-ACK observation storage

Apply Database/003_radio_observations.sql after the earlier migrations. When a physical radio test yields a matching REAL network ACK, the serial trace can be parsed and stored in the separate radio_observations table. This records the actual network ACK and originating FG3 packet as Arduino USB evidence. It does not assert that a ChirpStack application returned a JSON payload or an FPort 43 application ACK.

For a shared loopback backend started with its private Supabase configuration and FG_SIM_TOKEN, run:

    python Dashboard/tools/record_radio_observation.py PATH_TO_TIMESTAMPED_REAL_TRACE.log

The network page shows a corresponding stored observation, if present. Keep the trace and private producer token outside Git. The 21 December SF9 test has an actual observation stored in the live Supabase project.
