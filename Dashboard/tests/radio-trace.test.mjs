import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRadioTrace} from '../src/radio-trace.mjs';

const stamp = '2026-12-21T15:59:33.3967616+02:00';
const id = 'D22BCF4911000001';
const logs = (...lines) => lines.map(line => stamp+' '+line).join('\n');

test('correlates a real acknowledgement with the completed delivery and reports later lock', () => {
  const result = parseRadioTrace(logs('REAL,JOINED','REAL,ACCEPTED,'+id,'REAL,TX_START,'+id,'REAL,TX_COMPLETE,'+id,'REAL,NET_ACK,'+id,'REAL,LOCKED_UNKNOWN'));
  assert.equal(result.eventId,id.toLowerCase());
  assert.equal(result.networkAckAt,stamp);
  assert.equal(result.appAckAt,null);
  assert.equal(result.locked,true);
});

test('ignores simulation and acknowledgements for other delivery IDs', () => {
  assert.equal(parseRadioTrace(logs('SIM,JOINED','SIM,ACCEPTED,'+id,'SIM,TX_START,'+id,'SIM,TX_COMPLETE,'+id,'SIM,NET_ACK,'+id)),null);
  const result = parseRadioTrace(logs('REAL,JOINED','REAL,ACCEPTED,'+id,'REAL,TX_START,'+id,'REAL,TX_COMPLETE,'+id,'REAL,NET_ACK,0000000000000001'));
  assert.equal(result.networkAckAt,null);
});
