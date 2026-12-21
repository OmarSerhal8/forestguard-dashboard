"""Bridge an authorized ChirpStack v4 MQTT device to the existing ForestGuard backend."""
import argparse
import base64
import json
import os
from pathlib import Path
import queue
import re
import sqlite3
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def device_topics(application_id, dev_eui):
    if not re.fullmatch(r"[0-9a-fA-F-]{1,36}", application_id):
        raise ValueError("Invalid ChirpStack application ID")
    if not re.fullmatch(r"[0-9a-f]{16}", dev_eui):
        raise ValueError("Invalid DevEUI")
    root = f"application/{application_id}/device/{dev_eui}"
    return root + "/event/up", root + "/command/down"


def verified_packet(event, application_id, dev_eui, gateway_id):
    """Scope the payload to that application, device and confirmed gateway."""
    if not isinstance(event, dict):
        return None
    info = event.get("deviceInfo")
    if not isinstance(info, dict) or str(info.get("applicationId")) != application_id:
        return None
    if str(info.get("devEui")).lower() != dev_eui or event.get("fPort") != 42:
        return None
    receivers = event.get("rxInfo")
    if not isinstance(receivers, list) or not any(
        isinstance(rx, dict) and str(rx.get("gatewayId")).lower() == gateway_id
        for rx in receivers
    ):
        return None
    try:
        packet = base64.b64decode(event.get("data", ""), validate=True)
    except (ValueError, TypeError):
        return None
    if len(packet) != 35 or packet[:4] != b"FG\x03\x01" or not any(packet[6:14]):
        return None
    return packet


def store_at_backend(base, token, body):
    url = urlsplit(base)
    if url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port or (
        url.path not in ("", "/") or url.query or url.fragment or url.username or url.password
    ):
        raise ValueError("Use a local authenticated backend endpoint")
    request = Request(
        f"http://127.0.0.1:{url.port}/api/chirpstack?event=up",
        data=body,
        headers={"Content-Type": "application/json", "X-ForestGuard-Token": token},
    )
    with urlopen(request, timeout=8) as response:
        if response.status != 200:
            raise RuntimeError("Backend did not confirm storage")
        return json.load(response)


def relay(raw, app, dev_eui, gateway_id, store, publish, db):
    """Store a verified event before attempting its single application receipt."""
    if len(raw) > 100_000:
        return "REJECTED"
    try:
        event = json.loads(raw)
    except (ValueError, UnicodeError):
        return "REJECTED"
    packet = verified_packet(event, app, dev_eui, gateway_id)
    if packet is None:
        return "REJECTED"
    receipt = store(raw)
    expected = (b"FG\x03\x01" + packet[6:14]).hex()
    if not isinstance(receipt, dict) or receipt.get("transport") != "LORAWAN" or (
        receipt.get("fPort") != 43 or receipt.get("ack") != expected
    ):
        raise RuntimeError("No verified, matching database receipt")
    eid = packet[6:14].hex()
    # Persist before publishing. A timeout after publish is ambiguous; inspect
    # the ChirpStack queue instead of automatically enqueueing another receipt.
    with db:
        reserved = db.execute(
            "INSERT OR IGNORE INTO receipts(event_id,state) VALUES (?, 'ATTEMPTED')", (eid,)
        ).rowcount
    if not reserved:
        return "ALREADY_ATTEMPTED"
    payload = {
        "devEui": dev_eui,
        "confirmed": False,
        "fPort": 43,
        "data": base64.b64encode(bytes.fromhex(expected)).decode("ascii"),
    }
    publish(payload)
    with db:
        db.execute("UPDATE receipts SET state='BROKER_ACK' WHERE event_id=?", (eid,))
    return "BROKER_ACK"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, required=True)
    parser.add_argument("--backend", default="http://127.0.0.1:4219")
    args = parser.parse_args()
    import paho.mqtt.client as mqtt

    app = os.environ["FG_CHIRPSTACK_APPLICATION_ID"]
    dev_eui = os.environ["FG_DEVICE_EUI"].lower()
    gateway = os.environ["FG_ESIB_GATEWAY_ID"].lower()
    if not re.fullmatch(r"[0-9a-f]{16}", gateway):
        raise ValueError("Confirmed ESIB gateway ID required")
    up, down = device_topics(app, dev_eui)
    url = urlsplit(os.environ["FG_MQTT_URL"])
    if url.scheme not in ("mqtt", "mqtts") or not url.hostname or (
        url.path not in ("", "/") or url.username or url.password or url.query or url.fragment
    ):
        raise ValueError("Use the authorized MQTT broker URL")
    token = os.environ["FG_WEBHOOK_TOKEN"]
    if len(token) < 24:
        raise ValueError("Private webhook token required")
    username = os.environ.get("FG_MQTT_USERNAME")
    password = os.environ.get("FG_MQTT_PASSWORD")
    if username and url.scheme != "mqtts":
        raise ValueError("Use TLS for MQTT credentials")

    db = sqlite3.connect(args.db)
    db.execute("CREATE TABLE IF NOT EXISTS receipts(event_id TEXT PRIMARY KEY,state TEXT NOT NULL)")
    inbox = queue.Queue()
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    if username:
        client.username_pw_set(username, password)
    if url.scheme == "mqtts":
        client.tls_set()

    def on_connect(client, userdata, flags, reason, properties):
        if reason.is_failure:
            print("MQTT connection rejected", flush=True)
        else:
            client.subscribe(up, qos=1)
            print("MQTT connected; listening for the configured device", flush=True)

    def on_message(client, userdata, message):
        if message.topic == up and not message.retain:
            inbox.put(message.payload)

    def publish(payload):
        if not client.is_connected():
            raise RuntimeError("Broker disconnected")
        info = client.publish(down, json.dumps(payload), qos=1, retain=False)
        info.wait_for_publish(timeout=10)
        if not info.is_published():
            raise RuntimeError("Downlink publish outcome unknown")

    client.on_connect = on_connect
    client.on_message = on_message
    client.connect(url.hostname, url.port or (8883 if url.scheme == "mqtts" else 1883))
    client.loop_start()
    try:
        while True:
            raw = inbox.get()
            try:
                status = relay(raw, app, dev_eui, gateway,
                               lambda body: store_at_backend(args.backend, token, body),
                               publish, db)
                print("FG3 bridge:", status, flush=True)
            except (HTTPError, OSError, RuntimeError, ValueError) as error:
                print("FG3 bridge error:", type(error).__name__, flush=True)
    except KeyboardInterrupt:
        pass
    finally:
        client.disconnect()
        client.loop_stop()
        db.close()


if __name__ == "__main__":
    main()
