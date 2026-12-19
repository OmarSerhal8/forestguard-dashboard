import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { eventDeviceEui, isStoredUplink, normalizeUplink } from '../src/uplink.mjs';

const v4 = JSON.parse((await readFile(new URL('../examples/SYNTHETIC-iot-g4-up.json', import.meta.url), 'utf8')).replace(/^\uFEFF/, ''));
const v3 = {
  applicationName: 'IoTCourse-26-27', deviceName: 'IoT-G4', devEUI: 'AAAAAAAAAAE=',
  fPort: 42, fCnt: 4, data: v4.data,
  rxInfo: [{ gatewayID: 'AAAAAAAAAAI=', loRaSNR: 4.5, rssi: -94, time: v4.time }],
  txInfo: { frequency: 868300000, loRaModulationInfo: { bandwidth: 125, spreadingFactor: 7 } },
};

test('ChirpStack v4 accepts raw, named and tagged exports', () => {
  const expected = normalizeUplink(v4);
  for (const envelope of [v4, { up: v4 }, { event: 'up', data: v4 }]) {
    assert.equal(eventDeviceEui(envelope), '0000000000000001');
    assert.deepEqual(normalizeUplink(envelope), expected);
  }
  assert.equal(expected.type, 'link_test');
  assert.equal(expected.time, '2026-12-12T14:34:00.000Z');
  assert.equal(expected.sf, 7);
  assert.equal(expected.bandwidth, 125000);
  assert.deepEqual(expected.receivers.map(row => row.gatewayId), ['0000000000000002', '0000000000000003']);
});

test('ChirpStack v3 converts receiver clock, Base64 EUI and bandwidth units', () => {
  assert.equal(eventDeviceEui(v3), '0000000000000001');
  const normalized = normalizeUplink(v3);
  assert.equal(normalized.time, '2026-12-12T14:34:00.000Z');
  assert.deepEqual(normalized.receivers, [{ gatewayId: '0000000000000002', rssi: -94, snr: 4.5 }]);
  assert.equal(normalized.bandwidth, 125000);
  assert.equal(normalizeUplink({ ...v3, rxInfo: [] }).time, null);
});

test('unsigned ForestGuard binary fields preserve max values and alert type', () => {
  const data = Buffer.alloc(14, 255);
  data.set([70, 71, 1, 1], 0);
  const row = normalizeUplink({ ...v4, data: data.toString('base64') });
  assert.equal(row.type, 'simulated_alert');
  assert.equal(row.runId, 4294967295);
  assert.equal(row.sequence, 65535);
});

test('v2 simulated chainsaw events preserve 64-bit IDs and confidence across retries', () => {
  const data = Buffer.alloc(14);
  data.set([70, 71, 2, 1, 1, 95]);
  data.writeBigUInt64BE(0xffffffffffffffffn, 6);
  const raw = { ...v4, data: data.toString('base64'), rxInfo: [] };
  const row = normalizeUplink(raw);
  assert.equal(row.id, 'v2:0000000000000001:ffffffffffffffff');
  assert.equal(row.eventId, 'ffffffffffffffff');
  assert.equal(row.eventSource, 'SIMULATED');
  assert.equal(row.confidence, 95);
  assert.ok(isStoredUplink(row));
  assert.equal(normalizeUplink({ ...raw, deduplicationId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }).id, row.id);
  for (const [index, value] of [[3, 2], [4, 2], [5, 101]]) {
    const invalid = Buffer.from(data); invalid[index] = value;
    assert.throws(() => normalizeUplink({ ...raw, data: invalid.toString('base64') }));
  }
  assert.throws(() => normalizeUplink({ ...raw, deviceInfo: { ...raw.deviceInfo, devEui: '' } }));
});

test('the codec object is accepted when raw payload is absent', () => {
  const object = { project: 'ForestGuard', schema: 1, simulated: true, type: 'simulated_alert', sequence: 8, run_id: 20 };
  assert.equal(normalizeUplink({ ...v4, data: undefined, object }).sequence, 8);
  assert.equal(normalizeUplink({ ...v3, data: undefined, objectJSON: JSON.stringify(object) }).runId, 20);
  assert.throws(() => normalizeUplink({ ...v4, data: undefined, object: { ...object, simulated: false } }));
  assert.throws(() => normalizeUplink({ ...v4, data: undefined, object: { ...object, sequence: -1 } }));
});

test('bad timestamps, ports, payloads and device names are rejected', () => {
  for (const override of [
    { time: 'invalid' }, { time: '0' }, { time: '2026-02-31T04:00:00Z' },
    { fPort: 43 }, { fPort: '42' }, { data: 'not-base64' }, { data: '!!!!!!AAAAAAAAAAA==!' },
    { data: Buffer.alloc(14).toString('base64') },
    { deviceInfo: { ...v4.deviceInfo, deviceName: 'Another device' } },
    { deviceInfo: { ...v4.deviceInfo, applicationName: 'Another app' } },
  ]) assert.throws(() => normalizeUplink({ ...v4, ...override }), JSON.stringify(override));
});

test('partial receiver metadata stays missing, malformed persisted rows are ignored', () => {
  const normalized = normalizeUplink({ ...v4, rxInfo: [null, { gatewayId: 'missing' }, { gatewayId: '0000000000000002' }] });
  assert.deepEqual(normalized.receivers, [{ gatewayId: '0000000000000002', rssi: null, snr: null }]);
  assert.ok(isStoredUplink(normalized));
  for (const row of [null, {}, { ...normalized, time: 'bad' }, { ...normalized, receivers: [{ rssi: 'high' }] }]) {
    assert.equal(isStoredUplink(row), false);
  }
});
