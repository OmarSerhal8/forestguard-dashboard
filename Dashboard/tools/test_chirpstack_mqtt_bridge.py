"""Isolated tests. No real broker, database or radio is involved."""
import base64
import json
import sqlite3
import unittest
from chirpstack_mqtt_bridge import relay, device_topics


class BridgeTests(unittest.TestCase):
    app = "01234567-89ab-cdef-0123-456789abcdef"
    device = "f29bd67d9954ca95"
    gateway = "0102030405060708"
    eid = "d22bcf4911000001"
    payload = bytes.fromhex("46470301014bd22bcf491100000101f845cbf78c7f4cd5be1cad7c5c153dec6b2930ba")

    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("CREATE TABLE receipts(event_id TEXT PRIMARY KEY,state TEXT NOT NULL)")
        self.actions = []
        self.event = {"deviceInfo": {"applicationId": self.app, "devEui": self.device},
                      "rxInfo": [{"gatewayId": self.gateway}], "fPort": 42,
                      "data": base64.b64encode(self.payload).decode()}

    def tearDown(self):
        self.db.close()

    def store(self, _):
        self.actions.append("store")
        return {"transport": "LORAWAN", "fPort": 43, "ack": "46470301"+self.eid}

    def publish(self, payload):
        self.actions.append(payload)

    def run_relay(self, store=None, publish=None):
        return relay(json.dumps(self.event).encode(), self.app, self.device,
                     self.gateway, store or self.store, publish or self.publish, self.db)

    def test_commit_precedes_correlated_downlink_and_duplicate_is_not_queued(self):
        self.assertEqual(self.run_relay(), "BROKER_ACK")
        self.assertEqual(self.actions[0], "store")
        self.assertEqual(self.actions[1]["fPort"], 43)
        self.assertEqual(base64.b64decode(self.actions[1]["data"]).hex(), "46470301"+self.eid)
        self.assertEqual(self.run_relay(), "ALREADY_ATTEMPTED")
        self.assertEqual(len([x for x in self.actions if isinstance(x, dict)]), 1)

    def test_wrong_gateway_cannot_reach_storage(self):
        self.event["rxInfo"] = []
        self.assertEqual(self.run_relay(), "REJECTED")
        self.assertEqual(self.actions, [])

    def test_unverified_database_receipt_cannot_publish(self):
        with self.assertRaises(RuntimeError):
            self.run_relay(store=lambda _: {"transport": "WEBHOOK_UNVERIFIED", "fPort": 43})
        self.assertEqual(self.actions, [])

    def test_publish_timeout_never_automatically_queues_again(self):
        def fail(_):
            raise RuntimeError("ambiguous publish")
        with self.assertRaises(RuntimeError):
            self.run_relay(publish=fail)
        self.assertEqual(self.run_relay(), "ALREADY_ATTEMPTED")

    def test_topics_are_scoped_to_the_device(self):
        up, down = device_topics(self.app, self.device)
        self.assertTrue(up.endswith(f"device/{self.device}/event/up"))
        self.assertTrue(down.endswith(f"device/{self.device}/command/down"))


if __name__ == "__main__":
    unittest.main()
