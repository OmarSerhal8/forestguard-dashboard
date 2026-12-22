"""Unit checks for receive-only MQTT routing and receipt verification."""
import base64
import json
import unittest

from chirpstack_mqtt_bridge import relay, uplink_topic


class BridgeTests(unittest.TestCase):
    app = "01234567-89ab-cdef-0123-456789abcdef"
    device = "f29bd67d9954ca95"
    gateway = "0102030405060708"
    eid = "d22bcf4911000001"
    payload = bytes.fromhex("46470301014bd22bcf491100000101f845cbf78c7f4cd5be1cad7c5c153dec6b2930ba")

    def setUp(self):
        self.received = []
        self.event = {"deviceInfo": {"applicationId": self.app, "devEui": self.device},
                      "rxInfo": [{"gatewayId": self.gateway}], "fPort": 42,
                      "data": base64.b64encode(self.payload).decode()}

    def store(self, raw, transport="LORAWAN", duplicate=False):
        self.received.append(json.loads(raw))
        return {"transport": transport, "duplicate": duplicate, "ack": "46470301"+self.eid}

    def run_relay(self, store=None, gateway=None):
        return relay(json.dumps(self.event).encode(), self.app, self.device,
                     self.gateway if gateway is None else gateway, store or self.store)

    def test_preserves_json_and_correlates_storage(self):
        self.assertEqual(self.run_relay(), (self.eid, "LORAWAN", False))
        self.assertEqual(self.received, [self.event])

    def test_already_stored_delivery_is_reported(self):
        self.assertEqual(self.run_relay(store=lambda raw: self.store(raw, duplicate=True)),
                         (self.eid, "LORAWAN", True))

    def test_wrong_configured_gateway_does_not_reach_storage(self):
        self.event["rxInfo"] = []
        self.assertIsNone(self.run_relay())
        self.assertEqual(self.received, [])

    def test_unknown_gateway_can_be_stored_with_unverified_label(self):
        self.assertEqual(self.run_relay(store=lambda raw: self.store(raw, "WEBHOOK_UNVERIFIED"), gateway=""),
                         (self.eid, "WEBHOOK_UNVERIFIED", False))

    def test_wrong_receipt_does_not_confirm_storage(self):
        with self.assertRaises(RuntimeError):
            self.run_relay(store=lambda _: {"transport": "LORAWAN", "ack": "464703010000000000000001"})

    def test_topic_is_scoped_to_one_device(self):
        self.assertEqual(uplink_topic(self.app, self.device), f"application/{self.app}/device/{self.device}/event/up")
        with self.assertRaises(ValueError):
            uplink_topic("#", self.device)


if __name__ == "__main__":
    unittest.main()
