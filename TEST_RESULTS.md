# ForestGuard AI test results

Verified on 13 December 2026 on Windows with Node.js 22.17.1. A clean install from the package lock completed and produced the same application assets as the working build.

## Automated tests

**22 passed, 0 failed.** Run `npm test` from this folder against the bundled build.

- Map proportions, pan and pinch geometry, zoom bounds and off-edge clamping across desktop, expanded and phone dimensions.
- Rolling time-filter and chart boundaries.
- ChirpStack v3 and v4 payloads, wrapped exports, sequence and run limits, missing metrics and invalid records.
- Offline assets, webhook authentication and input validation, duplicate delivery under concurrency, gateway metadata, persistence after restart and launcher port fallback.

## Browser tests

**12 scenarios passed in Chrome and Microsoft Edge.** Phone actions were emulated with touch events. The checks confirmed the date badge is absent on desktop and phone, with no page errors or outbound requests.

- Desktop overview, bundled image and local fonts
- Map full view, zoom limits and reset
- Mouse drag and map bounds throughout a long drag
- Keyboard pan, zoom, reset and pointer-anchored double-click
- Ctrl-wheel zoom and ordinary wheel page scrolling
- Map marker, selected-zone details, center and region filter
- Period filter, detection detail, status persistence and CSV content
- Uplink JSON import validation, duplicate handling, persistence and unverified origin
- Invalid saved records do not stop the dashboard
- Phone layout, menu, map gestures and touch pinch
- Narrow phone and tablet views do not overflow
- No UI errors or outbound requests

## Field verification

The zones, sensors and detections in the overview are demonstration data. The webhook tests use synthetic IoT-G4 uplinks. Reception by the university gateway requires an actual ChirpStack uplink and the gateway EUI from ESIB.
