import { createServer } from 'node:http';
import { readFile, mkdir, rename, writeFile } from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { eventDeviceEui, isStoredUplink, normalizeUplink } from '../src/uplink.mjs';

const cloud = process.env.FG_SUPABASE_URL ? (await import('./cloud-ledger.mjs')).cloudLedger({
  url: process.env.FG_SUPABASE_URL, publicKey: process.env.FG_SUPABASE_PUBLIC_KEY, serviceKey: process.env.FG_SUPABASE_SERVICE_KEY
}) : null;
const localDemo = Boolean(cloud && process.env.FG_LOCAL_DEMO === '1' && process.env.FG_HOST === '127.0.0.1');
const journal=cloud ?? (process.env.FG_LEDGER ? (await import('./deliveries.mjs')).ledger(process.env.FG_LEDGER) : null);
const root = fileURLToPath(new URL('../dist/browser/', import.meta.url));
const dataFile = resolve(process.env.FG_DATA_FILE || fileURLToPath(new URL('../data/uplinks.json', import.meta.url)));
const secret = process.env.FG_WEBHOOK_TOKEN;
const simSecret = process.env.FG_SIM_TOKEN;
const deviceEui = process.env.FG_DEVICE_EUI?.trim().toLowerCase();
const esibGatewayId = process.env.FG_ESIB_GATEWAY_ID?.trim().toLowerCase() || null;
const port = Number(process.env.FG_PORT || (cloud ? process.env.PORT : undefined) || 4208);
const eui = /^[a-f0-9]{16}$/;

if (secret && (secret.length < 24 || !eui.test(deviceEui || ''))) {
  throw new Error('Set a webhook token of at least 24 characters and a valid FG_DEVICE_EUI to enable ingestion.');
}
if (esibGatewayId && !eui.test(esibGatewayId)) throw new Error('FG_ESIB_GATEWAY_ID must be a 16-digit hexadecimal EUI.');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('FG_PORT must be between 1 and 65535.');

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webp': 'image/webp',
  '.png': 'image/png',
};

const sha = value => createHash('sha256').update(value).digest();
const expectedToken = secret ? sha(secret) : null;
const expectedSimToken = simSecret ? sha(simSecret) : expectedToken;
if (cloud && (!simSecret || simSecret.length < 24 || secret === simSecret)) throw new Error('Cloud mode requires a dedicated simulation token');
const benchFile = process.env.FG_BENCH_FILE ? resolve(process.env.FG_BENCH_FILE) : null;
let benchAlerts = [];
if (benchFile) {
  try {
    benchAlerts = JSON.parse(await readFile(benchFile, 'utf8'));
    if (!Array.isArray(benchAlerts)) throw new Error('Invalid local detector alert store');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
let benchQueue = Promise.resolve();
const localOrigin = 'http://127.0.0.1';
const autoPort = process.argv.includes('--auto-port');
let portFallbackUsed = false;
let uplinks;
try {
  uplinks = JSON.parse(await readFile(dataFile, 'utf8'));
  if (!Array.isArray(uplinks)) throw new Error('Expected an array of stored uplinks.');
  uplinks = uplinks.filter(isStoredUplink);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  uplinks = [];
}
let writeQueue = Promise.resolve();

function send(response, code, body) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function ingestBenchAlert(request, response) {
  const candidate = request.headers['x-forestguard-token'];
  if (!expectedToken || typeof candidate !== 'string' || !timingSafeEqual(sha(candidate), expectedToken)) {
    return send(response, 401, { error: 'Invalid detector token.' });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 2048) {
      response.setHeader('Connection', 'close');
      return send(response, 413, { error: 'Detector event too large.' });
    }
    chunks.push(chunk);
  }
  let alert;
  try { alert = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { return send(response, 400, { error: 'Invalid JSON.' }); }
  if (typeof alert?.id !== 'string' || !/^[0-9a-f]{32}$/.test(alert.id) || alert.deviceId !== 'FG-01' ||
      !['WAV replay', 'Microphone'].includes(alert.source) || typeof alert.time !== 'string' ||
      !Number.isFinite(Date.parse(alert.time)) || !Number.isFinite(alert.score) ||
      alert.score < 0.75 || alert.score > 1 || !Number.isInteger(alert.windowEnd) ||
      (alert.windowSize === 5 ?
        alert.windowEnd < 7 || !Number.isInteger(alert.positiveCount) ||
        alert.positiveCount < (alert.status && alert.status !== 'STARTED' ? 0 : 3) || alert.positiveCount > 5 :
        alert.windowSize !== undefined || alert.windowEnd < 12)) {
    return send(response, 422, { error: 'Invalid detector event.' });
  }
  const { id, deviceId, source, time, score, windowEnd, windowSize, positiveCount, status, updatedAt, durationSeconds } = alert;
  if (status !== undefined && (windowSize !== 5 || !['STARTED', 'ONGOING', 'ENDED', 'INTERRUPTED'].includes(status) ||
      typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt)) ||
      !Number.isInteger(durationSeconds) || durationSeconds < 0 ||
      (status === 'STARTED' && durationSeconds !== 0))) {
    return send(response, 422, { error: 'Invalid incident update.' });
  }
  const saved = benchQueue.then(async () => {
    const previous = benchAlerts.find(row => row.id === id);
    if (previous && (!status || !previous.status || previous.source !== source || previous.time !== time ||
        ['ENDED', 'INTERRUPTED'].includes(previous.status) || (windowEnd < previous.windowEnd || (windowEnd === previous.windowEnd && status !== "INTERRUPTED")) ||
        durationSeconds < previous.durationSeconds || status === 'STARTED')) return;
    if (!previous && status && status !== 'STARTED') return;
    const next = [{ id, deviceId, source, time, score, windowEnd, windowSize, positiveCount, status, updatedAt, durationSeconds },
      ...benchAlerts.filter(row => row.id !== id)].slice(0, 100);
    await mkdir(dirname(benchFile), { recursive: true });
    await writeFile(benchFile + '.tmp', JSON.stringify(next), { mode: 0o600 });
    await rename(benchFile + '.tmp', benchFile);
    benchAlerts = next;
  });
  benchQueue = saved.catch(() => {});
  await saved;
  return response.writeHead(204).end();
}

async function save(frame) {
  const update = writeQueue.then(async () => {
    const previous = uplinks.find(item => item.id === frame.id);
    if (previous) {
      if (frame.protocolVersion === 2 && previous.confidence !== frame.confidence) return 'conflict';
      return 'duplicate';
    }
    const next = [frame, ...uplinks].sort((a, b) => (b.time ?? '').localeCompare(a.time ?? '')).slice(0, 500);
    await mkdir(dirname(dataFile), { recursive: true });
    const temp = dataFile + '.tmp';
    await writeFile(temp, JSON.stringify(next), { mode: 0o600 });
    await rename(temp, dataFile);
    uplinks = next;
    return 'stored';
  });
  writeQueue = update.catch(() => {});
  return update;
}

async function ingest(request, response, url) {
  const mock=url.pathname==='/api/sim/up';
  const token = mock ? expectedSimToken : expectedToken;
  if (!token) return send(response, 503, { error: 'Webhook is disabled.' });
  const candidate = request.headers['x-forestguard-token'];
  if (typeof candidate !== 'string' || !timingSafeEqual(sha(candidate), token)) {
    return send(response, 401, { error: 'Invalid webhook token.' });
  }
  if (url.searchParams.get('event') !== 'up') return response.writeHead(204).end();
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return send(response, 415, { error: 'Use ChirpStack JSON encoding.' });
  }

  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 100_000) {
      response.setHeader('Connection', 'close');
      return send(response, 413, { error: 'Uplink exceeds the size limit.' });
    }
    chunks.push(chunk);
  }

  let event;
  try {
    event = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return send(response, 400, { error: 'Invalid JSON.' });
  }
  if(mock || (event?.fPort===42 && typeof event.data==='string' && Buffer.from(event.data,'base64')[2]===3)){
    if(!journal)return send(response,503,{error:'Ledger disabled'})
    if (mock ? ((!cloud && (esibGatewayId || deviceEui!=='0000000000000001')) || event?.deviceInfo?.devEui!=='0000000000000001' || event?.rxInfo?.length!==0)
             : (deviceEui==='0000000000000001' || event?.deviceInfo?.devEui?.toLowerCase()!==deviceEui))return send(response,403,{})
    const verified = !mock && cloud && esibGatewayId && Array.isArray(event.rxInfo) && event.rxInfo.some(info=>info?.gatewayId?.toLowerCase()===esibGatewayId);
    const [code,result]=await journal.accept(event,mock?'SIMULATION':verified?'LORAWAN':'WEBHOOK_UNVERIFIED')
    return send(response,code,result)
  }
  if (eventDeviceEui(event) !== deviceEui) return response.writeHead(204).end();
  let frame;
  try {
    frame = normalizeUplink(event);
  } catch (error) {
    return send(response, 422, { error: error.message });
  }
  if (await save(frame) === 'conflict') {
    return send(response, 409, { error: 'Conflicting content for the same v2 event ID.' });
  }
  response.writeHead(204).end();
}

let localLocation = {name:'Mansourieh',lat:33.861,lon:35.557,source:'Demo fallback (approximate)'};
async function updateLocation(request,response) {
  const candidate=request.headers['x-forestguard-token'];
  if (!expectedSimToken || typeof candidate !== 'string' || !timingSafeEqual(sha(candidate),expectedSimToken)) return send(response,403,{});
  let raw='';
  for await (const chunk of request) {
    raw += chunk;
    if(raw.length>1024) return send(response,413,{});
  }
  let value;
  try { value=JSON.parse(raw); } catch { return send(response,400,{}); }
  if (!value || typeof value.name!=='string' || value.name.length<1 || value.name.length>100 ||
      !Number.isFinite(value.lat) || !Number.isFinite(value.lon) ||
      value.lat<33.4 || value.lat>34.6 || value.lon<35.0 || value.lon>36.7 ||
      !['IP_APPROXIMATE','MOCK'].includes(value.source)) return send(response,422,{});
  if(cloud) await cloud.updateLocation(value);
  else localLocation={...value,source:value.source==='IP_APPROXIMATE'?'IP geolocation (approximate)':'Demo fallback (approximate)'};
  return send(response,200,{stored:true});
}

const server = createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const url = new URL(request.url, localOrigin);
    const demoRead = localDemo && request.socket.remoteAddress === '127.0.0.1' &&
      request.headers.host === `127.0.0.1:${port}` && request.method === 'GET';
    if (url.pathname === '/api/config' && request.method === 'GET') return send(response,200,{cloud:cloud?.publicConfig ?? null,localDemo:demoRead});
    if (url.pathname === '/api/radio-observations' && request.method === 'POST') {
      const candidate = request.headers['x-forestguard-token'];
      if (!cloud) return send(response,503,{error:'Shared database required'});
      if (!expectedSimToken || typeof candidate !== 'string' || !timingSafeEqual(sha(candidate),expectedSimToken)) return send(response,403,{});
      let raw = '';
      for await (const chunk of request) {
        raw += chunk;
        if (raw.length > 4096) return send(response,413,{});
      }
      let observation;
      try { observation = JSON.parse(raw); } catch { return send(response,400,{}); }
      const [code,result] = await cloud.recordRadioObservation(observation);
      return send(response,code,result);
    }
    if (url.pathname === '/api/device-location' && request.method === 'POST') return await updateLocation(request,response);
    const ingestPath = request.method === 'POST' && ['/api/sim/up','/api/chirpstack'].includes(url.pathname);
    let member, bearer;
    if (cloud && url.pathname.startsWith('/api/') && !ingestPath && !demoRead) {
      bearer = request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
      member = await cloud.member(bearer);
      if (!member) return send(response,401,{error:'Team member authentication required'});
    }
    if (url.pathname === '/api/radio-observations' && request.method === 'GET') return send(response,200,{observations:cloud ? await cloud.radioObservations() : []});
    if (url.pathname === '/api/device-location' && request.method === 'GET') return send(response,200,cloud ? await cloud.location() : localLocation);
    if (url.pathname === '/api/mode' && request.method === 'GET') return send(response,200,cloud ? {...await cloud.mode(),role:member?.role ?? 'local'} : {mode:'SIMULATION',role:'local'});
    if (cloud && url.pathname === '/api/mode' && request.method === 'POST') {
      if (member.role !== 'admin') return send(response,403,{error:'Administrator required'});
      const mode=url.searchParams.get('mode');
      if (!['SIMULATION','REAL'].includes(mode)) return send(response,422,{error:'Invalid mode'});
      await cloud.setMode(bearer,mode);
      return send(response,200,{...await cloud.mode(),role:member.role});
    }
    if (url.pathname === '/api/detector-alerts' && request.method === 'GET') {
      return send(response, 200, { alerts: benchAlerts });
    }
    if (benchFile && url.pathname === '/api/detector-alerts' && request.method === 'POST') {
      return await ingestBenchAlert(request, response);
    }
    if(url.pathname==='/api/deliveries' && request.method==='GET')return send(response,200,{events:await journal?.list()??[],enabled:!!journal})
    if(url.pathname==='/api/incidents' && request.method==='GET')return send(response,200,{incidents:await journal?.incidents()??[],enabled:!!journal})
    if(url.pathname==='/api/sim/up' && request.method==='POST'){
      url.searchParams.set('event','up')
      return await ingest(request,response,url)
    }
    if (url.pathname === '/api/uplinks' && request.method === 'GET') {
      return send(response, 200, { uplinks, esibGatewayId, ingestionEnabled: Boolean(expectedToken) });
    }
    if (url.pathname === '/api/chirpstack' && request.method === 'POST') return await ingest(request, response, url);
    if (!['GET', 'HEAD'].includes(request.method) || url.pathname.startsWith('/api/')) {
      return send(response, 404, { error: 'Route not found.' });
    }

    const relative = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const file = resolve(root, relative);
    if (!file.startsWith(resolve(root) + sep)) return send(response, 404, { error: 'File not found.' });
    const content = await readFile(file);
    response.writeHead(200, { 'Content-Type': contentTypes[extname(file)] || 'application/octet-stream' });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR' || error instanceof URIError) {
      return send(response, 404, { error: 'File not found.' });
    }
    console.error('ForestGuard local service error:', error.message);
    if (response.headersSent) return response.end();
    send(response, 500, { error: 'Local service error.' });
  }
});

server.requestTimeout = 15000;
server.on('error', error => {
  if (error.code === 'EADDRINUSE' && autoPort && !portFallbackUsed) {
    portFallbackUsed = true;
    server.listen(0, '127.0.0.1');
    return;
  }
  console.error(error.code === 'EADDRINUSE'
    ? 'Port ' + port + ' is already in use. Set FG_PORT or pass --auto-port.'
    : error.message);
  process.exitCode = 1;
});
server.on('listening', () => {
  const dashboardUrl = localOrigin + ':' + server.address().port;
  console.log('ForestGuard AI  ' + dashboardUrl);
  console.log('Close this window or press Ctrl+C to stop the dashboard.');
  if (process.argv.includes('--open') && process.platform === 'win32') {
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', dashboardUrl], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
  }
});
server.listen(port, cloud && process.env.FG_HOST === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1');
