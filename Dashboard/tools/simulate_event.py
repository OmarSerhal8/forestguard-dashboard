"""Exercise the proposed v2 event contract against an isolated local dashboard.

This tool uses a mock Arduino and no serial port or radio. All events are SIMULATED.
"""

import argparse
import base64
from datetime import datetime, timezone
import http.client
import json
import os
from pathlib import Path
import re
import sqlite3
from urllib.parse import urlsplit
from uuid import uuid4


FRAME = re.compile(r"V2,EVENT,([0-9A-F]{16}),CHAINSAW,(0|[1-9][0-9]{0,2}),SIMULATED\n")
DEVICE_EUI = "0000000000000001"


def frame_payload(frame):
    match = FRAME.fullmatch(frame)
    if not match or len(frame.rstrip("\n")) > 62:
        raise ValueError("Invalid simulated serial frame")
    event_id, confidence = match.groups()
    if int(event_id, 16) == 0 or int(confidence) > 100:
        raise ValueError("Invalid event ID or confidence")
    return b"FG\x02\x01\x01" + bytes([int(confidence)]) + bytes.fromhex(event_id)


def create_event(connection, confidence):
    if not 0 <= confidence <= 100:
        raise ValueError("Confidence must be between 0 and 100")
    connection.execute("BEGIN IMMEDIATE")
    try:
        previous = connection.execute("SELECT MAX(event_id) FROM events").fetchone()[0]
        next_id = int(previous or "0", 16) + 1
        if next_id >= 2**64:
            raise OverflowError("Event ID exhausted")
        event_id = f"{next_id:016X}"
        connection.execute("INSERT INTO events VALUES (?, ?, 0)", (event_id, confidence))
        connection.commit()
        return event_id
    except Exception:
        connection.rollback()
        raise


def mock_uplink(event_id, confidence):
    frame = f"V2,EVENT,{event_id},CHAINSAW,{confidence},SIMULATED\n"
    payload = frame_payload(frame)
    return frame, {
        "deduplicationId": str(uuid4()),
        "time": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "deviceInfo": {
            "applicationName": "IoTCourse-26-27",
            "deviceName": "IoT-G4",
            "devEui": DEVICE_EUI,
        },
        "fPort": 42,
        "data": base64.b64encode(payload).decode("ascii"),
        "rxInfo": [],
    }


def dispatch(endpoint, token, uplink, event_id, confidence):
    url = urlsplit(endpoint)
    if url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port or url.path not in ("", "/") or url.query or url.fragment:
        raise ValueError("Use an isolated loopback dashboard URL: http://127.0.0.1:PORT")
    client = http.client.HTTPConnection(url.hostname, url.port, timeout=10)
    try:
        client.request("GET", "/api/uplinks")
        response = client.getresponse()
        state = json.loads(response.read())
        if response.status != 200 or state.get("esibGatewayId") is not None or not state.get("ingestionEnabled"):
            raise RuntimeError("Use an enabled local simulation backend without an ESIB gateway configured")
        client.request("POST", "/api/chirpstack?event=up", json.dumps(uplink),
                       {"Content-Type": "application/json", "X-ForestGuard-Token": token})
        response = client.getresponse()
        response.read()
        if response.status != 204:
            raise RuntimeError(f"Local webhook rejected event: HTTP {response.status}")
        client.request("GET", "/api/uplinks")
        response = client.getresponse()
        state = json.loads(response.read())
        if response.status != 200 or state.get("esibGatewayId") is not None:
            raise RuntimeError("Use a local simulation backend without an ESIB gateway configured")
        expected = {"eventId": event_id.lower(), "eventSource": "SIMULATED", "confidence": confidence}
        matches = [row for row in state["uplinks"] if row.get("id") == f"v2:{DEVICE_EUI}:{event_id.lower()}"]
        if len(matches) != 1 or any(matches[0].get(key) != value for key, value in expected.items()):
            raise RuntimeError("Expected exactly one matching dashboard API record")
        return matches[0]
    finally:
        client.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, required=True)
    parser.add_argument("--endpoint", required=True)
    parser.add_argument("--confidence", type=int, default=95)
    parser.add_argument("--replay", help="Retry an existing event ID with its original content")
    args = parser.parse_args()
    token = os.environ["FG_WEBHOOK_TOKEN"]
    args.db.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(args.db) as connection:
        connection.execute("CREATE TABLE IF NOT EXISTS events (event_id TEXT PRIMARY KEY, confidence INTEGER NOT NULL, observed INTEGER NOT NULL)")
        event_id = args.replay.upper() if args.replay else create_event(connection, args.confidence)
        event = connection.execute("SELECT confidence FROM events WHERE event_id = ?", (event_id,)).fetchone()
        if event is None:
            raise ValueError("Unknown event ID")
        confidence = event[0]
        frame, uplink = mock_uplink(event_id, confidence)
        print("MOCK_SERIAL:", frame.strip(), flush=True)
        print("MOCK_UPLINK:", uplink["data"], flush=True)
        row = dispatch(args.endpoint, token, uplink, event_id, confidence)
        connection.execute("UPDATE events SET observed = 1 WHERE event_id = ?", (event_id,))
        print("LOCAL_DASHBOARD_RECORD:", json.dumps(row), flush=True)
        print("SIMULATED_LOCAL_TRACE_PASS; no RF or network ACK was exercised", flush=True)


if __name__ == "__main__":
    main()
