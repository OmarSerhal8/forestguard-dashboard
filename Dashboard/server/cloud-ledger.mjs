import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'node:module';
const { decodeUplink } = createRequire(import.meta.url)('../../LoRaWAN/forestguard.js');

function checked(result) {
  if (result.error) throw new Error('Cloud database request failed');
  return result.data;
}

const epoch = value => Date.parse(value) / 1000;

export function cloudLedger({ url, publicKey, serviceKey }) {
  if (new URL(url).protocol !== 'https:' || !publicKey || !serviceKey) throw new Error('Invalid Supabase configuration');
  const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
  const db = createClient(url, serviceKey, { auth });
  const publicClient = createClient(url, publicKey, { auth });

  return {
    publicConfig: { url, publicKey },
    async member(token) {
      if (!token) return null;
      const user = await publicClient.auth.getUser(token);
      if (user.error || !user.data.user) return null;
      const row = checked(await db.from('project_members').select('role').eq('user_id', user.data.user.id).maybeSingle());
      return row ? { id: user.data.user.id, role: row.role } : null;
    },
    async location() {
      const row = checked(await db.from('devices').select('name,latitude,longitude,location_source').eq('id','FG-01').single());
      return {name:row.name,lat:row.latitude,lon:row.longitude,source:row.location_source === 'IP_APPROXIMATE' ? 'IP geolocation (approximate)' : 'Demo fallback (approximate)'};
    },
    async updateLocation(location) {
      checked(await db.rpc('set_prototype_location', {p_name:location.name,p_lat:location.lat,p_lon:location.lon,p_source:location.source}));
    },
    async radioObservations() {
      return checked(await db.from('radio_observations').select('delivery_id,observation,received_at').order('observed_at',{ascending:false}).limit(100));
    },
    async recordRadioObservation(observation) {
      if (!observation || observation.evidenceSource !== 'ARDUINO_USB' || observation.networkAck !== true ||
          !/^[0-9a-f]{70}$/.test(observation.payloadHex ?? '')) return [422,{}];
      const raw = Buffer.from(observation.payloadHex,'hex');
      const data = decodeUplink({bytes:[...raw],fPort:42}).data;
      if (data?.schema !== 3 || data.eventId !== observation.deliveryId ||
          data.incidentId !== observation.incidentId || data.source !== observation.audioSource ||
          data.status !== observation.status || data.confidence !== observation.confidence) return [422,{}];
      const times = [observation.joinedAt,observation.txAt,observation.ackAt].map(Date.parse);
      if (!times.every(Number.isFinite) || times[0] > times[1] || times[1] > times[2]) return [422,{}];
      const row = {delivery_id:data.eventId,device_id:'FG-01',observed_at:new Date(times[2]).toISOString(),observation};
      const result = await db.from('radio_observations').insert(row);
      if (result.error?.code === '23505') {
        const previous = checked(await db.from('radio_observations').select('observation').eq('delivery_id',data.eventId).single());
        const old = previous.observation;
        const same = Object.keys(observation).length === Object.keys(old).length &&
            Object.entries(observation).every(([key,value])=>old[key]===value);
        return same ? [200,{stored:true,duplicate:true}] : [409,{error:'Conflicting observation'}];
      }
      checked(result);
      return [200,{stored:true,duplicate:false}];
    },
    async mode() {
      return checked(await db.from('project_settings').select('mode,updated_at').eq('id', true).single());
    },
    async setMode(token, mode) {
      const requester = createClient(url, publicKey, { auth, global: { headers: { Authorization: `Bearer ${token}` } } });
      checked(await requester.rpc('set_project_mode', { requested_mode: mode }));
    },
    async list() {
      const rows = checked(await db.from('deliveries').select('*,incidents(source)').order('received_at', { ascending: false }).limit(500));
      return rows.map(row => ({ eventId: row.delivery_id, incidentId: row.incident_id, source: row.incidents.source,
        transport: row.transport, status: row.status, confidence: row.confidence, updatedAt: epoch(row.event_at), received: row.received_at }));
    },
    async incidents() {
      const rows = checked(await db.from('incidents').select('*, deliveries(count)').order('updated_at', { ascending: false }).limit(500));
      return rows.map(row => ({ key: `${row.transport}:${row.device_id}:${row.incident_id}`,
        deviceId: row.device_id, incidentId: row.incident_id, source: row.source, transport: row.transport,
        status: row.status, confidence: row.confidence, startedAt: epoch(row.started_at), updatedAt: epoch(row.updated_at),
        durationSeconds: epoch(row.updated_at) - epoch(row.started_at), deliveries: row.deliveries[0]?.count ?? 0 }));
    },
    async accept(event, transport) {
      const device = event.deviceInfo?.devEui?.toLowerCase();
      if (!/^[0-9a-f]{16}$/.test(device) || !['SIMULATION','WEBHOOK_UNVERIFIED','LORAWAN'].includes(transport) ||
        typeof event.data !== 'string' || event.data.length !== 48) return [422,{}];
      const raw = Buffer.from(event.data, 'base64');
      if (raw.toString('base64') !== event.data) return [422,{}];
      const data = decodeUplink({ bytes: Array.from(raw), fPort: event.fPort }).data;
      if (data?.schema !== 3) return [422,{}];
      const result = checked(await db.rpc('accept_fg3', {
        p_transport: transport, p_device: 'FG-01', p_delivery: data.eventId, p_incident: data.incidentId,
        p_source: data.source, p_status: data.status, p_confidence: data.confidence,
        p_event_at: new Date(data.updatedAt * 1000).toISOString(), p_packet: event.data
      }));
      if (result === 'CONFLICT' || result === 'MODE_MISMATCH') return [409,{error:result}];
      if (!['STORED','DUPLICATE'].includes(result)) throw new Error('Unexpected cloud receipt');
      return [200,{ transport, duplicate: result === 'DUPLICATE', fPort:43, ack:'46470301'+data.eventId }];
    }
  };
}
