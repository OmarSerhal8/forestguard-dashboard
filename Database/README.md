# Shared deployment preparation

The local system remains available without any cloud account. `001_shared_schema.sql` is the initial migration for a **new team-owned Supabase project**. It creates project membership, shared mode, devices, incidents and deliveries, plus atomic FG3 ingestion and admin-only mode switching. GPS seed coordinates are illustrative. The shared Supabase project has been exercised in SIMULATION mode.

1. In the team's Supabase project, apply the migration once through the SQL editor. Invite/create team user accounts through Supabase Auth. Insert each authenticated team's `auth.users.id` into `project_members`, assigning `admin` only to responsible operators.
2. Keep server variables in a private host configuration. `FG_SUPABASE_URL` and `FG_SUPABASE_PUBLIC_KEY` identify the public project endpoint and publishable key. `FG_SUPABASE_SERVICE_KEY` is server-only. `FG_SIM_TOKEN` is a distinct randomly generated 64-hex-character producer token. `FG_WEBHOOK_TOKEN` is only required for the separate authorized ESIB ingress; `FG_DEVICE_EUI` and `FG_ESIB_GATEWAY_ID` must be provided from the confirmed ESIB configuration. Never place these secrets in Git.
3. Build `Dashboard` with `npm ci` and `npm run build`, then deploy `node server/index.mjs` to a Node.js 24 HTTPS hosting service with the private environment above and `FG_HOST=0.0.0.0`. The server accepts the hosting provider's `PORT` or an explicit `FG_PORT`. The Angular application displays team login when cloud configuration is present. API reads require project membership; the mode command requires admin membership. The dashboard polls the shared records every three seconds.
4. For a Pi SIM producer using the existing local SSH launcher, load the same cloud project configuration and `FG_SIM_TOKEN` privately on the laptop, then run `pwsh -File Start-Local.ps1 -Shared -Mic`. The launcher uses a loopback backend to commit to the shared PostgreSQL database. The hosted dashboard reads the same incident and delivery rows. The shared mode must be SIMULATION for SIM ingestion.
5. Test with two authenticated team members and a nonmember. Verify shared state, denied anonymous/nonmember access, successful database commit, matched USB application receipt in SIM, unchanged duplicate delivery counts and denial of mismatched mode. The REAL selection changes the server-side preferred transport; the physical Uno is never armed by this dashboard. Real ChirpStack downlink scheduling and application receipt validation over RF remain separate tasks.

The schema was also checked in an isolated PostgreSQL-compatible test engine with a mock Auth schema. The current campus MQTT integration still needs a live test.

## Real LoRaWAN through the authorized ChirpStack MQTT integration

ChirpStack publishes received uplinks as JSON. The subscriber in Dashboard/tools/chirpstack_mqtt_bridge.py checks the event and forwards it to the local backend. The backend decodes FG3, stores the incident and delivery in Supabase, and serves the records to **Alert Log**. The subscriber only reads the configured uplink topic.

Required from the university: current MQTT broker URL, actual ChirpStack Application ID, and read access to the IoT-G4 uplink topic. Use TLS for credentialed MQTT connections. The Arduino AppKey belongs to OTAA.

Configure the backend and subscriber with matching FG_WEBHOOK_TOKEN and FG_DEVICE_EUI values. Set FG_ESIB_GATEWAY_ID in both when the official ID is available. A matching gateway is labeled LORAWAN. With no configured ID, the backend can store the event as WEBHOOK_UNVERIFIED. Select REAL mode through a shared administrator and restart the backend with the ingress variables. The subscriber also reads FG_CHIRPSTACK_APPLICATION_ID and FG_MQTT_URL, plus FG_MQTT_USERNAME and FG_MQTT_PASSWORD when required. From the repository root:

    python -m pip install -r Dashboard/tools/requirements-mqtt.txt
    python Dashboard/tools/chirpstack_mqtt_bridge.py

Start one subscriber for the device before sending the supervised test uplink. Match the delivery ID in the subscriber log and Alert Log. The backend deduplicates repeated deliveries. On storage failure the subscriber exits with an error. A persistent MQTT session can redeliver an unacknowledged QoS 1 event after restart. QoS 0 events have no retry guarantee.

Isolated bridge tests:

    python Dashboard/tools/test_chirpstack_mqtt_bridge.py

References:
- https://www.chirpstack.io/docs/chirpstack/integrations/mqtt.html

## Arduino network-ACK observation storage

Apply Database/003_radio_observations.sql after the earlier migrations. When a physical radio test yields a matching REAL network ACK, the serial trace can be parsed and stored in the separate radio_observations table. This records the actual network ACK and originating FG3 packet as Arduino USB evidence. It does not assert that a ChirpStack application returned a JSON payload or an FPort 43 application ACK.

For a shared loopback backend started with its private Supabase configuration and FG_SIM_TOKEN, run:

    python Dashboard/tools/record_radio_observation.py PATH_TO_TIMESTAMPED_REAL_TRACE.log

The network page shows a corresponding stored observation, if present. Keep the trace and private producer token outside Git. The 21 December SF9 test has an actual observation stored in the live Supabase project.
