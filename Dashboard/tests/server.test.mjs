import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const token = 'synthetic-tests-forestguard-token';
const fixture = JSON.parse((await readFile(new URL('../examples/SYNTHETIC-iot-g4-up.json', import.meta.url), 'utf8')).replace(/^\uFEFF/, ''));
const script = fileURLToPath(new URL('../server/index.mjs', import.meta.url));

async function getPort() {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  return port;
}

async function start(dataFile, enabled) {
  const url = 'http://127.0.0.1:' + await getPort();
  const child = spawn(process.execPath, [script], {
    windowsHide: true,
    env: { ...process.env, FG_PORT: new URL(url).port, FG_DATA_FILE: dataFile,
      FG_WEBHOOK_TOKEN: enabled ? token : '', FG_DEVICE_EUI: '0000000000000001', FG_ESIB_GATEWAY_ID: '0000000000000002' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stopped = once(child, 'exit');
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const stop = async () => {
    child.kill();
    await stopped;
  };
  const get = (path, options = {}) => fetch(url + path, { signal: AbortSignal.timeout(5000), ...options });
  for (let retry = 0; retry < 60; retry++) {
    if (child.exitCode !== null) break;
    try {
      if ((await get('/api/uplinks')).ok) return { get, stop };
    } catch {
      await new Promise(resolve => setTimeout(resolve, 40));
    }
  }
  await stop();
  throw new Error('Server failed to start: ' + output);
}

test('packaged dashboard serves bundled assets and starts with ingestion disabled', { timeout: 15000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forestguard-test-'));
  const service = await start(join(dir, 'store.json'), false);
  try {
    const index = await service.get('/');
    assert.equal(index.status, 200);
    assert.equal(index.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await index.text(), /ForestGuard AI/);
    const asset = await service.get('/assets/relief-liban.webp', { method: 'HEAD' });
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get('content-type'), 'image/webp');
    assert.equal(await asset.text(), '');
    assert.equal((await service.get('/src/uplink.mjs')).status, 404);
    assert.equal((await service.get('/api/uplinks')).headers.get('cache-control'), 'no-store');
    assert.deepEqual((await (await service.get('/api/uplinks')).json()).uplinks, []);
    assert.equal((await service.get('/api/chirpstack?event=up', { method: 'POST' })).status, 503);
  } finally {
    await service.stop();
    await rm(dir, { recursive: true });
  }
});

test('webhook rejects malformed requests, deduplicates concurrent deliveries and persists normalized data', { timeout: 25000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'forestguard-test-'));
  t.after(() => rm(dir, { recursive: true }));
  const dataFile = join(dir, 'store.json');
  const service = await start(dataFile, true);
  const getLog = async () => (await service.get('/api/uplinks')).json();
  const post = (body, options = {}) => {
    const { secret = token, type = 'application/json', event = 'up' } = options;
    return service.get('/api/chirpstack?event=' + event, { method: 'POST',
      headers: { 'X-ForestGuard-Token': secret, 'Content-Type': type }, body });
  };
  let recorded;
  try {
    const raw = JSON.stringify(fixture);
    assert.equal((await post(raw, { secret: 'wrong-token' })).status, 401);
    assert.equal((await post(raw, { event: 'join' })).status, 204);
    assert.equal((await post(raw, { type: 'text/plain' })).status, 415);
    assert.equal((await post('{broken')).status, 400);
    assert.equal((await post(' '.repeat(100001))).status, 413);
    assert.equal((await post(JSON.stringify({ ...fixture, fPort: 5 }))).status, 422);
    assert.equal((await post(JSON.stringify({ ...fixture, deviceInfo: { ...fixture.deviceInfo, devEui: '0000000000000010' } }))).status, 204);
    assert.deepEqual((await getLog()).uplinks, []);

    const retry = await Promise.all(Array.from({ length: 10 }, () => post(raw, { type: 'Application/JSON; charset=utf-8' })));
    assert.ok(retry.every(response => response.status === 204));
    recorded = await getLog();
    assert.equal(recorded.ingestionEnabled, true);
    assert.equal(recorded.esibGatewayId, '0000000000000002');
    assert.equal(recorded.uplinks.length, 1);
    assert.deepEqual(recorded.uplinks[0].receivers[0], { gatewayId: '0000000000000002', rssi: -94, snr: 4.5 });
    assert.equal(recorded.uplinks[0].time, '2026-12-12T14:34:00.000Z');
  } finally {
    await service.stop();
  }

  const reopened = await start(dataFile, true);
  try {
    assert.deepEqual(await (await reopened.get('/api/uplinks')).json(), recorded);
  } finally {
    await reopened.stop();
  }
});

test('v2 retries with new uplink IDs persist once and conflicting confidence is rejected', { timeout: 15000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'forestguard-v2-test-'));
  t.after(() => rm(dir, { recursive: true }));
  const service = await start(join(dir, 'store.json'), true);
  const bytes = Buffer.from('46470201015f000000000000007d', 'hex');
  const post = async (data, deduplicationId) => service.get('/api/chirpstack?event=up', {
    method: 'POST', headers: { 'X-ForestGuard-Token': token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...fixture, deduplicationId, data: data.toString('base64'), rxInfo: [] }),
  });
  try {
    assert.equal((await post(bytes, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')).status, 204);
    assert.equal((await post(bytes, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')).status, 204);
    const changed = Buffer.from(bytes); changed[5] = 94;
    assert.equal((await post(changed, 'cccccccc-cccc-cccc-cccc-cccccccccccc')).status, 409);
    const { uplinks } = await (await service.get('/api/uplinks')).json();
    assert.equal(uplinks.length, 1);
    assert.equal(uplinks[0].eventId, '000000000000007d');
    assert.equal(uplinks[0].confidence, 95);
    assert.equal(uplinks[0].eventSource, 'SIMULATED');
  } finally {
    await service.stop();
  }
});

test('the Windows launcher can use a free port while another dashboard is open', { timeout: 10000 }, async () => {
  const occupied = createServer();
  occupied.listen(0, '127.0.0.1');
  await once(occupied, 'listening');
  const dir = await mkdtemp(join(tmpdir(), 'forestguard-test-'));
  const port = occupied.address().port;
  const child = spawn(process.execPath, [script, '--auto-port'], {
    windowsHide: true, env: { ...process.env, FG_PORT: String(port), FG_WEBHOOK_TOKEN: '', FG_ESIB_GATEWAY_ID: '', FG_DATA_FILE: join(dir, 'store.json') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stopped = once(child, 'exit');
  try {
    const url = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error('No fallback URL was reported.')), 4000);
      child.stdout.on('data', chunk => {
        output += chunk;
        const match = /http:\/\/127\.0\.0\.1:\d+/.exec(output);
        if (match) {
          clearTimeout(timer);
          resolve(match[0]);
        }
      });
      stopped.then(([code]) => {
        clearTimeout(timer);
        reject(new Error('Launcher exited with status ' + code));
      });
    });
    assert.notEqual(new URL(url).port, String(port));
    assert.equal((await fetch(url + '/', { signal: AbortSignal.timeout(3000) })).status, 200);
    assert.equal(occupied.address().port, port);
  } finally {
    child.kill();
    await stopped;
    await new Promise(resolve => occupied.close(resolve));
    await rm(dir, { recursive: true });
  }
});
