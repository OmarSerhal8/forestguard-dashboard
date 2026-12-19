# Local shared integration checkpoint — 19 December 2026

Branch `integration/forestguard-shared-v2` is based on Tarek's handoff, commit 1599563.

## Verified local path

The new root launcher starts the loopback SQLite ledger on port 4219, uploads the current Python source to an isolated Pi working directory, creates an SSH reverse tunnel, and invokes the actual Uno V2 SIM transport. It never activates REAL or writes the EEPROM.

- Actual Pi WAV: two matching Arduino `SIM,APP_STORED` receipts; one WAV incident, STARTED and INTERRUPTED.
- Actual INMP441 microphone with chainsaw video playback: source `Microphone`, STARTED at 96%, INTERRUPTED at 98% after the finite 60-second session, both matching Arduino `SIM,APP_STORED` and durable SQLite records. Incident UUID is identical across its two updates. This is one controlled playback integration test, not a field accuracy measurement.
- Database persisted across backend restart. The incident summary shows the same two microphone deliveries and one incident of approximately 50 seconds. SIMULATION is explicitly displayed.
- New outboxes allocate persistent independent namespaces and monotonically increasing counters within those namespaces; historical delivery IDs and payloads are unaffected. The previous two-outbox HTTP 409 collision test now succeeds.

## Start the local project

Prerequisites: Node.js 24, npm, PowerShell 7, the deployed model and V2 Arduino on the Pi, configured microphone, same reachable local network. Run `npm ci` and `npm run build` from `Dashboard` if needed. Then run from the repository root:

```powershell
pwsh -File Start-Local.ps1                  # WAV, physical USB SIM
pwsh -File Start-Local.ps1 -Mic              # continuous microphone, physical USB SIM
pwsh -File Start-Local.ps1 -Mic -Seconds 60  # bounded microphone check
```

Or double-click `Start ForestGuard SIM.cmd` for the microphone mode. Enter the Pi SSH password when prompted. Open http://127.0.0.1:4219/#alerts. The local UI aggregates incident updates and retains the delivery history. The token and SQLite data are ignored by Git. There is no public endpoint for the local launcher.

Progress is limited to local SIM. Real ESIB mode and authenticated shared online deployment require the separate authorized configurations. Model weights, hardware configuration, EEPROM and Tarek's original sender/database files were preserved. Use the physical SIM sender only with the assigned Uno V2.

Demo update: ONGOING every 10 seconds and ENDED after 20 consecutive negative predictions. The dashboard shows start and last update times instead of duration.
