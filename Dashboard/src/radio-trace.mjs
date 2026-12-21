/** Interpret ordered REAL serial events; this is local device evidence, not a network-server receipt. */
export function parseRadioTrace(text) {
  let joinedAt = null;
  let active = null;
  let latest = null;
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^(\S+)\s+REAL,([A-Z_]+)(?:,([0-9a-f]{16}))?$/i);
    if (!match || !Number.isFinite(Date.parse(match[1]))) continue;
    const [, time, code, rawId] = match;
    const id = rawId?.toLowerCase();
    if (code === 'JOINING') { joinedAt = null; active = null; continue; }
    if (code === 'JOINED') { joinedAt = time; active = null; continue; }
    if (code === 'ACCEPTED' && joinedAt && id) {
      active = { eventId:id, joinedAt, acceptedAt:time, txAt:null, completedAt:null, networkAckAt:null, appAckAt:null, locked:false };
      continue;
    }
    if (!active) continue;
    if (code === 'LOCKED_UNKNOWN') { active.locked = true; continue; }
    if (id !== active.eventId) continue;
    if (code === 'TX_START') active.txAt = time;
    if (code === 'TX_COMPLETE' && active.txAt) { active.completedAt = time; latest = active; }
    if (code === 'NET_ACK' && active.completedAt) active.networkAckAt = time;
    if (code === 'APP_STORED' && active.completedAt) active.appAckAt = time;
  }
  return latest;
}
