"""Create and submit JSON observations from recorded, correlated REAL Arduino network ACKs."""
import argparse
from datetime import datetime
import json
import os
from pathlib import Path
import re
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def parse_observations(text):
    joined_at = None
    radio = None
    packets = {}
    transmitted = {}
    completed = set()
    observations = {}
    for line in text.splitlines():
        try:
            time, event = line.split(" ", 1)
            if datetime.fromisoformat(time).tzinfo is None:
                continue
        except ValueError:
            continue
        if event == "REAL,JOINING":
            joined_at = None
            radio = None
            packets.clear()
            transmitted.clear()
            completed.clear()
        elif event in ("SAFE,STOPPED", "REAL,LOCKED_UNKNOWN"):
            joined_at = None
            radio = None
            packets.clear()
            transmitted.clear()
            completed.clear()
        elif event == "REAL,JOINED":
            joined_at = time
        elif event.startswith("Sending one synthetic FG3 alert: "):
            match = re.fullmatch(r"Sending one synthetic FG3 alert: ([a-fA-F0-9]{16}) payload=([a-fA-F0-9]{70})", event)
            if match:
                packet = bytes.fromhex(match[2])
                eid = match[1].lower()
                if packet[:4] == b"FG\x03\x01" and packet[6:14].hex() == eid:
                    packets[eid] = packet
        elif event.startswith("REAL,TX_RADIO,"):
            fields = event.split(",")
            if len(fields) == 5 and all(field.isdecimal() for field in fields[2:]):
                radio = dict(zip(("frequencyHz", "dataRate", "txPowerDbm"), map(int, fields[2:])))
        elif event.startswith("REAL,TX_START,") and joined_at:
            eid = event.split(",")[-1].lower()
            if eid in packets:
                transmitted[eid] = (joined_at, time, radio)
        elif event.startswith("REAL,TX_COMPLETE,"):
            eid = event.split(",")[-1].lower()
            if eid in transmitted:
                completed.add(eid)
        elif event.startswith("REAL,NET_ACK,"):
            eid = event.split(",")[-1].lower()
            if not joined_at or eid not in completed:
                continue
            packet = packets[eid]
            if not (1 <= packet[4] <= 3 and 1 <= packet[14] <= 4 and packet[5] <= 100):
                continue
            join, tx, metadata = transmitted[eid]
            observations[eid] = {
                "deliveryId": eid, "incidentId": packet[15:31].hex(),
                "evidenceSource": "ARDUINO_USB",
                "audioSource": ["SIMULATED", "WAV replay", "Microphone"][packet[4]-1],
                "status": ["STARTED", "ONGOING", "ENDED", "INTERRUPTED"][packet[14]-1],
                "confidence": packet[5], "networkAck": True, "payloadHex": packet.hex(),
                "joinedAt": join, "txAt": tx, "ackAt": time, **(metadata or {}),
            }
    return list(observations.values())


def submit(base, token, observation):
    url = urlsplit(base)
    if url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port or (
        url.path not in ("", "/") or url.username or url.password or url.query or url.fragment
    ):
        raise ValueError("Use the local ForestGuard backend")
    request = Request(
        f"http://127.0.0.1:{url.port}/api/radio-observations",
        data=json.dumps(observation).encode(),
        headers={"Content-Type": "application/json", "X-ForestGuard-Token": token},
    )
    with urlopen(request, timeout=10) as response:
        result = json.load(response)
        if response.status != 200 or result.get("stored") is not True:
            raise RuntimeError("Observation storage not confirmed")
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trace", type=Path)
    parser.add_argument("--backend", default="http://127.0.0.1:4219")
    parser.add_argument("--json-only", action="store_true")
    args = parser.parse_args()
    observations = parse_observations(args.trace.read_text(encoding="utf-8-sig"))
    if not observations:
        raise SystemExit("No matching REAL network ACK found in trace")
    if args.json_only:
        print(json.dumps(observations, indent=2))
        return
    for observation in observations:
        result = submit(args.backend, os.environ["FG_SIM_TOKEN"], observation)
        print(observation["deliveryId"], "STORED" if not result.get("duplicate") else "ALREADY_STORED")


if __name__ == "__main__":
    main()
