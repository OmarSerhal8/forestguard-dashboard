function unwrap(input) {
  return input?.up ?? (input?.event === 'up' ? input.data : input);
}

function eui(value) {
  if (typeof value !== 'string') return null;
  if (/^[0-9a-f]{16}$/i.test(value)) return value.toLowerCase();
  if (/^[A-Za-z0-9+/]{11}=$/.test(value)) {
    return Array.from(atob(value), character => character.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  }
  return null;
}

export function eventDeviceEui(input) {
  const event = unwrap(input);
  return eui(event?.deviceInfo?.devEui ?? event?.devEUI);
}

/** Normalize application uplinks from ChirpStack 3 or 4. */
export function normalizeUplink(input) {
  const event = unwrap(input);
  const device = event?.deviceInfo ?? event;
  if (device?.deviceName !== 'IoT-G4' || device?.applicationName !== 'IoTCourse-26-27') {
    throw new Error('Select an IoT-G4 uplink from IoTCourse-26-27.');
  }
  const rawReceivers = Array.isArray(event.rxInfo) ? event.rxInfo.slice(0, 32) : [];
  const legacy = !event.deviceInfo;
  const stamps = [event.time, input?.time, ...rawReceivers.map(row => row?.time)];
  const time = stamps.map(parseTimestamp).find(Number.isFinite);
  if ((!legacy && time === undefined) || event.fPort !== 42) {
    throw new Error('Invalid ForestGuard uplink. Check the timestamp and FPort 42.');
  }

  const payload = decodeForestGuard(event);
  const deviceEui = eventDeviceEui(input);
  if (payload.protocolVersion === 2 && !deviceEui) throw new Error('Missing v2 device EUI.');
  const radio = event.txInfo?.modulation?.lora ?? event.txInfo?.loRaModulationInfo ?? event.txInfo?.dr;
  const bandwidth = numeric(radio?.bandwidth);
  const receivers = rawReceivers.flatMap(row => {
    const gatewayId = eui(row?.gatewayId ?? row?.gatewayID);
    return gatewayId ? [{ gatewayId, rssi: numeric(row.rssi), snr: numeric(row.snr ?? row.loRaSNR) }] : [];
  });
  const deduplicationId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(event.deduplicationId)
    ? event.deduplicationId.toLowerCase()
    : null;
  const legacyId = rawReceivers.find(row => /^[A-Za-z0-9+/]{22}==$/.test(row?.uplinkID))?.uplinkID;
  return {
    id: payload.protocolVersion === 2 ? `v2:${deviceEui}:${payload.eventId}` :
      deduplicationId ?? legacyId ?? [time, numeric(event.fCnt), payload.runId, payload.sequence, payload.uptime].join('-'),
    time: time === undefined ? null : new Date(time).toISOString(),
    type: payload.type,
    ...(payload.protocolVersion === 2 ? {
      protocolVersion: 2, eventId: payload.eventId, eventSource: 'SIMULATED', confidence: payload.confidence
    } : { sequence: payload.sequence, runId: payload.runId }),
    frequency: numeric(event.txInfo?.frequency),
    sf: numeric(radio?.spreadingFactor ?? radio?.spreadFactor),
    bandwidth: legacy && bandwidth !== null && bandwidth < 1000 ? bandwidth * 1000 : bandwidth,
    receivers
  };
}

function decodeForestGuard(event) {
  if (typeof event.data === 'string' && event.data.length === 20) {
    let bytes;
    try {
      bytes = Uint8Array.from(atob(event.data), character => character.charCodeAt(0));
    } catch {
      throw new Error('Invalid Base64 payload.');
    }
    if (bytes.length !== 14 || bytes[0] !== 70 || bytes[1] !== 71) {
      throw new Error('Unrecognized ForestGuard signature or version.');
    }
    const data = new DataView(bytes.buffer);
    if (bytes[2] === 2) {
      if (bytes[3] !== 1 || bytes[4] !== 1 || bytes[5] > 100) {
        throw new Error('Invalid v2 chainsaw event; only simulated input is enabled.');
      }
      const eventId = data.getBigUint64(6).toString(16).padStart(16, '0');
      if (eventId === '0000000000000000') throw new Error('Invalid v2 event ID.');
      return { protocolVersion: 2, type: 'simulated_alert', eventId, confidence: bytes[5] };
    }
    if (bytes[2] !== 1 || bytes[3] > 1) throw new Error('Unrecognized ForestGuard signature or version.');
    return { type: bytes[3] === 1 ? 'simulated_alert' : 'link_test', sequence: data.getUint16(4), runId: data.getUint32(6), uptime: data.getUint32(10) };
  }
  let object = event.object;
  if (!object && typeof event.objectJSON === 'string') {
    try { object = JSON.parse(event.objectJSON); }
    catch { throw new Error('Invalid decoded payload JSON.'); }
  }
  if (event.data == null && object?.project === 'ForestGuard' && object?.schema === 1 && object?.simulated === true &&
      ['link_test', 'simulated_alert'].includes(object.type) && uint(object.sequence, 65535) && uint(object.run_id, 4294967295)) {
    return { type: object.type, sequence: object.sequence, runId: object.run_id, uptime: numeric(object.uptime_s) };
  }
  throw new Error('Missing or unrecognized ForestGuard payload.');
}

function numeric(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function uint(value, max) {
  return Number.isInteger(value) && value >= 0 && value <= max;
}

function parseTimestamp(value) {
  if (typeof value !== 'string') return NaN;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.exec(value);
  if (!parts) return NaN;
  const [year, month, day] = parts.slice(1).map(Number);
  const check = new Date(0);
  check.setUTCFullYear(year, month - 1, day);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return NaN;
  return Date.parse(value);
}

function metric(value) {
  return value === null || numeric(value) !== null;
}

export function isStoredUplink(row) {
  return typeof row?.id === 'string' && row.id.length > 0 &&
    (row.time === null || Number.isFinite(parseTimestamp(row.time))) &&
    (row.protocolVersion === 2 ?
      row.type === 'simulated_alert' && row.eventSource === 'SIMULATED' && uint(row.confidence, 100) &&
      /^[0-9a-f]{16}$/.test(row.eventId) && row.eventId !== '0000000000000000' &&
      /^v2:[0-9a-f]{16}:[0-9a-f]{16}$/.test(row.id) && row.id.endsWith(':' + row.eventId) :
      row.protocolVersion == null && ['link_test', 'simulated_alert'].includes(row.type) &&
      uint(row.sequence, 65535) && uint(row.runId, 4294967295)) &&
    metric(row.frequency) && metric(row.sf) && metric(row.bandwidth) &&
    Array.isArray(row.receivers) && row.receivers.every(receiver =>
      typeof receiver?.gatewayId === 'string' && /^[0-9a-f]{16}$/i.test(receiver.gatewayId) &&
      metric(receiver.rssi) && metric(receiver.snr)
    );
}
