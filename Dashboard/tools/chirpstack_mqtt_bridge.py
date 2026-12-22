"""Receive ForestGuard uplinks from an authorized ChirpStack v4 MQTT integration."""
import argparse
import base64
import json
import os
import re
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def uplink_topic(application_id, dev_eui):
    if not re.fullmatch(r"[0-9a-fA-F-]{1,36}", application_id):
        raise ValueError("Invalid ChirpStack application ID")
    if not re.fullmatch(r"[0-9a-f]{16}", dev_eui):
        raise ValueError("Invalid DevEUI")
    return f"application/{application_id}/device/{dev_eui}/event/up"


def verified_packet(event, application_id, dev_eui, gateway_id):
    """Check the device and application envelope and, when configured, the gateway."""
    if not isinstance(event, dict):
        return None
    info = event.get("deviceInfo")
    if not isinstance(info, dict) or str(info.get("applicationId")) != application_id:
        return None
    if str(info.get("devEui")).lower() != dev_eui or event.get("fPort") != 42:
        return None
    if gateway_id:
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


def backend_endpoint(base):
    url = urlsplit(base)
    if url.scheme != "http" or url.hostname != "127.0.0.1" or not url.port or (
        url.path not in ("", "/") or url.query or url.fragment or url.username or url.password
    ):
        raise ValueError("Use a local authenticated backend endpoint")
    return f"http://127.0.0.1:{url.port}/api/chirpstack?event=up"


def store_at_backend(endpoint, token, body):
    request = Request(
        endpoint,
        data=body,
        headers={"Content-Type": "application/json", "X-ForestGuard-Token": token},
    )
    with urlopen(request, timeout=8) as response:
        if response.status != 200:
            raise RuntimeError("Backend did not confirm storage")
        return json.load(response)


def relay(raw, app, dev_eui, gateway_id, store):
    """Forward the original ChirpStack JSON and check the database receipt."""
    if len(raw) > 100_000:
        return None
    try:
        event = json.loads(raw)
    except (ValueError, UnicodeError):
        return None
    packet = verified_packet(event, app, dev_eui, gateway_id)
    if packet is None:
        return None
    receipt = store(raw)
    expected_transport = "LORAWAN" if gateway_id else "WEBHOOK_UNVERIFIED"
    if not isinstance(receipt, dict) or receipt.get("transport") != expected_transport or (
        receipt.get("ack") != (b"FG\x03\x01" + packet[6:14]).hex()
    ):
        raise RuntimeError("No matching database receipt. Check the backend gateway configuration.")
    return packet[6:14].hex(), expected_transport, bool(receipt.get("duplicate"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", default="http://127.0.0.1:4219")
    args = parser.parse_args()
    import paho.mqtt.client as mqtt

    endpoint = backend_endpoint(args.backend)
    app = os.environ["FG_CHIRPSTACK_APPLICATION_ID"]
    dev_eui = os.environ["FG_DEVICE_EUI"].lower()
    gateway = os.environ.get("FG_ESIB_GATEWAY_ID", "").lower()
    if gateway and not re.fullmatch(r"[0-9a-f]{16}", gateway):
        raise ValueError("Invalid ESIB gateway ID")
    topic = uplink_topic(app, dev_eui)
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
    if (username or password) and url.scheme != "mqtts":
        raise ValueError("Use TLS for MQTT credentials")
    if password and not username:
        raise ValueError("Set FG_MQTT_USERNAME with the MQTT password")

    # A stable session lets the broker redeliver an unacknowledged QoS 1 event.
    client = mqtt.Client(
        mqtt.CallbackAPIVersion.VERSION2, client_id=f"forestguard-{dev_eui}",
        clean_session=False, manual_ack=True,
    )
    if username:
        client.username_pw_set(username, password)
    if url.scheme == "mqtts":
        client.tls_set()
    failure = None

    def stop(reason):
        nonlocal failure
        failure = reason
        client.disconnect()

    def on_connect(client, userdata, flags, reason, properties):
        if reason.is_failure:
            stop(f"MQTT connection refused: {reason}")
        elif client.subscribe(topic, qos=1)[0] != mqtt.MQTT_ERR_SUCCESS:
            stop("MQTT subscription request failed")

    def on_subscribe(client, userdata, mid, reasons, properties):
        if not reasons or any(reason.is_failure for reason in reasons):
            stop("MQTT subscription refused. Check read access for the device's uplink topic.")
        else:
            print(f"Listening for MQTT uplinks on {topic}", flush=True)

    def on_message(client, userdata, message):
        if failure:
            return
        if message.topic == topic and not message.retain:
            try:
                stored = relay(message.payload, app, dev_eui, gateway,
                               lambda body: store_at_backend(endpoint, token, body))
            except HTTPError as error:
                # Invalid frames can be dropped. Configuration and storage errors
                # keep their MQTT QoS 1 acknowledgement pending.
                if error.code == 422:
                    print("Rejected invalid FG3 uplink", flush=True)
                else:
                    detail = " Check REAL mode and delivery conflicts." if error.code == 409 else ""
                    stop(f"Backend returned HTTP {error.code}.{detail}")
                    return
            except (OSError, RuntimeError, ValueError) as error:
                stop(f"Storage could not be confirmed ({type(error).__name__}). Check the backend and gateway configuration.")
                return
            else:
                if stored:
                    eid, transport, duplicate = stored
                    print(eid, transport, "ALREADY_STORED" if duplicate else "STORED", flush=True)
        if message.qos and client.ack(message.mid, message.qos) != mqtt.MQTT_ERR_SUCCESS:
            stop("MQTT acknowledgement failed after handling the uplink")

    client.on_connect = on_connect
    client.on_subscribe = on_subscribe
    client.on_message = on_message
    try:
        client.connect(url.hostname, url.port or (8883 if url.scheme == "mqtts" else 1883))
        code = client.loop_forever()
        if failure or code != mqtt.MQTT_ERR_SUCCESS:
            raise SystemExit(failure or f"MQTT listener stopped ({code})")
    except OSError as error:
        raise SystemExit(f"Could not connect to the configured MQTT broker: {error.strerror or type(error).__name__}") from error
    except KeyboardInterrupt:
        client.disconnect()


if __name__ == "__main__":
    main()
