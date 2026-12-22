import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  Activity, ArrowDownToLine, ArrowLeft, ArrowRight, AudioLines, Bell, Check, ChevronDown,
  ChevronRight, CircleHelp, Clock3, Cpu, Filter, Focus, LayoutGrid, Map as MapIcon, MapPin,
  Menu, Radio, RadioTower, RefreshCw, SatelliteDish, ShieldCheck, Sprout, TreePine,
  TriangleAlert, Upload, X, LucideAngularModule
} from 'lucide-angular';
import {
  AlertStatus, alertStatusLabels, demoAlerts, ForestAlert, position, referenceTime,
  sensors, zones, zoneStatusLabels
} from './data';
import { isStoredUplink, normalizeUplink, Uplink } from './uplink.mjs';

import { RadioTrace, parseRadioTrace } from './radio-trace.mjs';
import { TerrainMap } from './terrain-map';
import { DAY_MS, periodBucket } from './period.mjs';

type View = 'overview' | 'map' | 'alerts' | 'sensors' | 'network';
type Period = 1 | 3 | 7;
type DetectorAlert = { id: string; deviceId: string; time: string; score: number; source: 'WAV replay' | 'Microphone'; windowSize?: number; positiveCount?: number; status?: 'STARTED' | 'ONGOING' | 'ENDED' | 'INTERRUPTED'; durationSeconds?: number; updatedAt?: string };
const mockOffsets = [[0, 0], [.009, .012], [-.008, .013], [.012, -.01]];

@Component({
  selector: 'forestguard-app',
  imports: [LucideAngularModule, TerrainMap],
  templateUrl: './dashboard.html',
})
export class Dashboard implements OnInit, OnDestroy {
  readonly icons = { Activity, ArrowDownToLine, ArrowLeft, ArrowRight, AudioLines, Bell, Check, ChevronDown,
    ChevronRight, CircleHelp, Clock3, Cpu, Filter, Focus, LayoutGrid, Map: MapIcon, MapPin,
    Menu, Radio, RadioTower, RefreshCw, SatelliteDish, ShieldCheck, Sprout, TreePine,
    TriangleAlert, Upload, X };

  readonly nav = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid },
    { id: 'map', label: 'Zone map', icon: MapIcon },
    { id: 'alerts', label: 'Alert log', icon: Bell },
    { id: 'sensors', label: 'Sensors', icon: Cpu },
    { id: 'network', label: 'LoRaWAN network', icon: RadioTower },
  ] as const;

  readonly prototypeLocation = signal<{lat:number;lon:number;name:string;source:string}|null>(null);
  get regions() { return zones.map(zone => {
    const location = zone.id === 'prototype' ? this.prototypeLocation() : null;
    const current = location ? {...zone, name:location.name, short:location.name, lat:location.lat, lon:location.lon, region:location.source} : zone;
    return {...current, ...position(current.lat,current.lon), sensors:sensors.filter(sensor => sensor.zoneId === zone.id)};
  }); }
  readonly zoneLabels = zoneStatusLabels;
  readonly statusLabels = alertStatusLabels;
  readonly view = signal<View>('overview');
  readonly activeLabel = computed(() => this.nav.find(item => item.id === this.view())!.label);
  readonly navOpen = signal(false);
  readonly zoneId = signal('all');
  readonly selectedZone = signal('prototype');
  readonly period = signal<Period>(7);
  readonly status = signal<AlertStatus | 'all'>('all');
  readonly updates = signal(this.readStatuses());
  readonly imported = signal(this.uplinksFrom(this.readLocal('forestguard-imports')));
  readonly received = signal<Uplink[]>([]);
  readonly gatewayId = signal<string | null>(null);
  readonly refreshing = signal(false);
  readonly networkInfo = signal('');
  readonly radioTrace = signal<RadioTrace | null>(null);
  private importedRadioTrace = false;
  readonly storedRadioObservations = signal<Array<{delivery_id:string;observation:{evidenceSource:string;networkAck:boolean;audioSource:string;status:string;ackAt:string;frequencyHz?:number;dataRate?:number};received_at:string}>>([]);
  readonly storedRadioObservation = computed(() => this.storedRadioObservations().find(row => row.delivery_id === this.radioTrace()?.eventId));
  readonly radioDelivery = computed(() => {
    const trace = this.radioTrace();
    return trace ? this.deliveries().find(item => item.eventId === trace.eventId && item.transport !== 'SIMULATION') : undefined;
  });

  readonly notice = signal('');
  readonly activeAlert = signal<string | null>(null);
  readonly selectedSensor = signal('FG-01');
  readonly detectorAlerts = signal<DetectorAlert[]>([]);
  readonly detectorStatus = signal('Checking local detector…');
  get deviceLocations() { return sensors.map((sensor, index) => {
    const zone = this.regions.find(item => item.id === sensor.zoneId)!;
    const [lat, lon] = mockOffsets[index % mockOffsets.length];
    return { ...sensor, lat: (zone.lat + lat).toFixed(4), lon: (zone.lon + lon).toFixed(4) };
  }); }
  readonly selectedDevice = computed(() => this.deviceLocations.find(sensor => sensor.id === this.selectedSensor())!);

  readonly alerts = computed(() => demoAlerts.map(alert => ({ ...alert, status: this.updates()[alert.id] ?? alert.status })));
  readonly scopedAlerts = computed(() => this.alerts().filter(alert =>
    (this.zoneId() === 'all' || this.zoneId() === alert.zoneId) &&
    periodBucket(Date.parse(alert.date), referenceTime.getTime(), this.period()) !== null
  ));
  readonly visibleAlerts = computed(() => this.scopedAlerts().filter(alert => this.status() === 'all' || alert.status === this.status()));
  readonly openAlerts = computed(() => this.scopedAlerts().filter(alert => alert.status === 'new').length);
  readonly allOpen = computed(() => this.alerts().filter(alert => alert.status === 'new').length);
  readonly currentAlert = computed(() => this.alerts().find(alert => alert.id === this.activeAlert()));
  readonly filteredSensors = computed(() => this.zoneId() === 'all' ? sensors : sensors.filter(sensor => sensor.zoneId === this.zoneId()));
  readonly online = computed(() => this.filteredSensors().filter(sensor => sensor.online).length);
  readonly median = computed(() => {
    const samples = this.filteredSensors().filter(sensor => sensor.online).map(sensor => sensor.rssi).sort((a, b) => a - b);
    const center = Math.floor(samples.length / 2);
    return samples.length % 2 ? samples[center] : Math.round((samples[center - 1] + samples[center]) / 2);
  });
  readonly visibleZones = computed(() => this.regions.filter(zone => this.zoneId() === 'all' || zone.id === this.zoneId()));
  readonly selected = computed(() => this.visibleZones().find(zone => zone.id === this.selectedZone()) ?? this.visibleZones()[0]);
  readonly selectedOnline = computed(() => this.selected().sensors.filter(sensor => sensor.online).length);
  readonly selectedAlerts = computed(() => this.scopedAlerts().filter(alert => alert.zoneId === this.selected().id && alert.status === 'new').length);
  readonly history = computed(() => {
    const counts = Array.from({ length: this.period() }, () => 0);
    for (const alert of this.scopedAlerts()) {
      const bucket = periodBucket(Date.parse(alert.date), referenceTime.getTime(), this.period());
      if (bucket !== null) counts[bucket]++;
    }
    return counts.map((count, index) => {
      const date = new Date(referenceTime.getTime() - (counts.length - index - 1) * DAY_MS);
      return { label: this.calendar.format(date), count };
    });
  });
  readonly historyMax = computed(() => Math.max(1, ...this.history().map(point => point.count)));
  readonly frames = computed(() => {
    const entries = new Map(this.imported().map(item => [item.id, { ...item, source: 'Local import' }]));
    for (const item of this.received()) entries.set(item.id, { ...item, source: 'Webhook' });
    return [...entries.values()].sort((a, b) => (b.time ?? '').localeCompare(a.time ?? ''));
  });
  readonly esibMatch = computed(() => {
    const gatewayId = this.gatewayId();
    return gatewayId && this.received().some(frame => frame.receivers.some(receiver => receiver.gatewayId === gatewayId));
  });

  private readonly calendar = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Beirut', day: 'numeric', month: 'short' });
  private readonly time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Beirut', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  private readonly uplinkTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Beirut', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private poll?: ReturnType<typeof setInterval>;
  private detectorPoll?: ReturnType<typeof setInterval>;

  readonly deliveries=signal<Array<{incidentId:string,eventId:string,status:string,confidence:number,source:string,transport:string,updatedAt:number}>>([])
  readonly incidents=signal<Array<{key:string,deviceEui:string,incidentId:string,transport:string,source:string,status:string,confidence:number,startedAt:number,updatedAt:number,durationSeconds:number,deliveries:number}>>([])
  readonly transportFilter=signal<'all'|'SIMULATION'|'WEBHOOK_UNVERIFIED'|'LORAWAN'>('all');
  readonly access=signal<'loading'|'local'|'signin'|'member'|'unavailable'>('loading');
  readonly authNote=signal('');
  readonly sharedMode=signal<'SIMULATION'|'REAL'>('SIMULATION');
  readonly teamRole=signal('');
  private sharedDatabase = false;
  private cloudAuth?: SupabaseClient;
  private authSubscription?: { unsubscribe(): void };
  readonly visibleIncidents=computed(()=>this.incidents().filter(item=>this.transportFilter()==='all'||item.transport===this.transportFilter()));
  readonly visibleDeliveries=computed(()=>this.deliveries().filter(item=>this.transportFilter()==='all'||item.transport===this.transportFilter()));
  readonly deliveryNote=signal('Connecting')
  async loadDeliveries(){
    try {
      const [r, i]=await Promise.all([this.apiFetch('./api/deliveries',{cache:'no-store',signal:AbortSignal.timeout(2500)}),this.apiFetch('./api/incidents',{cache:'no-store',signal:AbortSignal.timeout(2500)})]);
      if(!r.ok || !i.ok) throw Error()
      const [data, summary]=await Promise.all([r.json(),i.json()]);
      this.deliveries.set(data.events)
      this.incidents.set(summary.incidents)
      this.deliveryNote.set(data.enabled?(this.sharedDatabase?'Supabase':'SQLite')+' • last 500 updates':'Ledger disabled')
    }catch{this.deliveryNote.set('Offline • last known data')}
  }
  when(s:number){return new Date(s*1000).toISOString()}
  ngOnInit() {
    const page = location.hash.slice(1);
    if (this.nav.some(item => item.id === page)) this.view.set(page as View);
    addEventListener('hashchange', this.syncView);
    void this.initializeAccess();
  }

  ngOnDestroy() {
    removeEventListener('hashchange', this.syncView);
    clearTimeout(this.noticeTimer);
    clearInterval(this.poll);
    clearInterval(this.detectorPoll);
    this.authSubscription?.unsubscribe();
  }

  private async initializeAccess() {
    try {
      const result = await fetch('./api/config', {cache:'no-store'});
      if (!result.ok) throw Error();
      const { cloud, localDemo } = await result.json();
      this.sharedDatabase = Boolean(cloud);
      if (!cloud || localDemo) { this.access.set('local'); this.startPolling(); return; }
      this.cloudAuth = createClient(cloud.url, cloud.publicKey);
      const { data } = this.cloudAuth.auth.onAuthStateChange(() => { setTimeout(() => void this.checkMember(), 0); });
      this.authSubscription = data.subscription;
      await this.checkMember();
    } catch { this.access.set('unavailable'); this.authNote.set('Unable to contact ForestGuard service'); }
  }

  private startPolling() {
    clearInterval(this.poll); clearInterval(this.detectorPoll);
    void this.refreshNetwork(); void this.refreshDetector();
    this.poll = setInterval(() => void this.refreshNetwork(), 15000);
    this.detectorPoll = setInterval(() => void this.refreshDetector(), 3000);
  }

  private async apiFetch(path: string, options: RequestInit = {}) {
    const headers = new Headers(options.headers);
    if (this.cloudAuth) {
      const {data} = await this.cloudAuth.auth.getSession();
      if (data.session) headers.set('Authorization', 'Bearer ' + data.session.access_token);
    }
    return fetch(path, {...options, headers});
  }

  private async checkMember() {
    try {
      const response = await this.apiFetch('./api/mode', {cache:'no-store'});
      if (!response.ok) {
        this.access.set('signin'); clearInterval(this.poll); clearInterval(this.detectorPoll); return;
      }
      const state = await response.json();
      this.sharedMode.set(state.mode); this.teamRole.set(state.role);
      this.access.set('member'); this.authNote.set(''); this.startPolling();
    } catch { this.access.set('signin'); this.authNote.set('Shared service unavailable'); }
  }

  async signIn(email: string, password: string) {
    if (!this.cloudAuth) return;
    this.authNote.set('Signing in…');
    const {error} = await this.cloudAuth.auth.signInWithPassword({email,password});
    if (error) { this.authNote.set('Sign-in failed. Check your team credentials.'); return; }
    await this.checkMember();
    if (this.access() !== 'member') this.authNote.set('Your account has not been added to the project team.');
  }

  async signOut() { await this.cloudAuth?.auth.signOut(); }

  async setSharedMode(mode: 'SIMULATION'|'REAL') {
    const response=await this.apiFetch('./api/mode?mode='+mode,{method:'POST'});
    if(!response.ok){this.toast('Mode change rejected');return;}
    this.sharedMode.set((await response.json()).mode);
  }

  async refreshDetector() {
    void this.loadDeliveries()
    try {
      if(this.cloudAuth){const mode=await this.apiFetch('./api/mode',{cache:'no-store'});if(mode.ok)this.sharedMode.set((await mode.json()).mode);}
      const location=await this.apiFetch('./api/device-location',{cache:'no-store'});if(location.ok)this.prototypeLocation.set(await location.json());
      const response = await this.apiFetch('./api/detector-alerts', { cache: 'no-store', signal: AbortSignal.timeout(2500) });
      if (!response.ok) throw new Error();
      const { alerts } = await response.json();
      this.detectorAlerts.set(alerts);
      this.detectorStatus.set('');
    } catch {
      this.detectorStatus.set('Local detector feed unavailable');
    }
  }

  scorePercent(score: number) { return (score * 100).toFixed(1); }
  incidentDuration(seconds: number) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor(seconds % 3600 / 60);
    const s = seconds % 60;
    return h ? h + 'h ' + m + 'm' : m ? m + 'm ' + s + 's' : s + 's';
  }

  private readonly syncView = () => {
    const page = location.hash.slice(1);
    const item = this.nav.find(entry => entry.id === page);
    this.view.set(item?.id ?? 'overview');
    this.navOpen.set(false);
    window.scrollTo(0, 0);
  };

  go(view: View) {
    if (location.hash !== '#' + view) location.hash = view;
    this.view.set(view);
    this.navOpen.set(false);
    window.scrollTo(0, 0);
  }

  setPeriod(value: string) {
    const days = Number(value);
    if (days === 1 || days === 3 || days === 7) this.period.set(days);
  }

  filterZone(id: string) {
    if (id !== 'all' && !this.regions.some(zone => zone.id === id)) return;
    this.zoneId.set(id);
    if (id !== 'all') this.selectedZone.set(id);
  }

  sku(id: string) {
    return this.regions.find(zone => zone.id === id);
  }

  formatDate(iso: string) { return this.calendar.format(new Date(iso)); }
  formatTime(iso: string) { return this.time.format(new Date(iso)); }

  formatUplinkTime(iso: string) { return this.uplinkTime.format(new Date(iso)); }

  openAlert(alert: ForestAlert, dialog: HTMLDialogElement) {
    this.activeAlert.set(alert.id);
    dialog.showModal();
  }

  setAlertStatus(id: string, status: AlertStatus, dialog: HTMLDialogElement) {
    this.updates.update(items => ({ ...items, [id]: status }));
    this.saveLocal('forestguard-status', this.updates());
    dialog.close();
    this.toast('Status saved');
  }

  download() {
    const cell = (value: string | number) => '"' + String(value).replaceAll('"', '""') + '"';
    const rows = this.visibleAlerts().map(alert => [alert.id, this.sku(alert.zoneId)!.name, alert.sensorId, alert.kind, alert.date,
      alert.confidence, this.statusLabels[alert.status], 'Demo']);
    const csv = [['ID', 'Zone', 'Sensor', 'Detection', 'ISO timestamp', 'Confidence (%)', 'Status', 'Source'], ...rows]
      .map(row => row.map(cell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'forestguard-demo-alerts.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.toast('CSV downloaded');
  }

  async importFrame(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    try {
      if (file.size > 100_000) throw new Error('The file exceeds the 100 KB limit.');
      const json: unknown = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
      const items = (Array.isArray(json) ? json : [json]).map(normalizeUplink);
      if (!items.length) throw new Error('The file contains no uplinks.');
      const entries = new Map(this.imported().map(item => [item.id, item]));
      for (const item of items) entries.set(item.id, item);
      this.imported.set([...entries.values()].sort((a, b) => (b.time ?? '').localeCompare(a.time ?? '')).slice(0, 250));
      this.saveLocal('forestguard-imports', this.imported());
      this.toast('Import complete · source unverified');
    } catch (error) {
      this.toast(error instanceof SyntaxError ? 'Could not read this JSON file.' : (error as Error).message);
    }
  }

  async importRadioTrace(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      if (file.size > 100_000) throw new Error();
      const trace = parseRadioTrace(await file.text());
      if (!trace) throw new Error();
      this.importedRadioTrace = true;
      this.radioTrace.set(trace);
      this.toast('Arduino serial evidence loaded');
    } catch { this.toast('No completed REAL serial transmission found in this file.'); }
  }

  async loadLocalRadioTrace() {
    if (location.hostname !== '127.0.0.1' || this.importedRadioTrace) return;
    try {
      const response = await fetch('./radio-test.log', {cache:'no-store', signal:AbortSignal.timeout(2000)});
      if (response.ok) {
        const trace = parseRadioTrace(await response.text());
        if (trace) this.radioTrace.set(trace);
      }
    } catch { /* Optional local evidence file. */ }
  }

  async refreshNetwork(interactive = false) {
    if (this.refreshing()) return;
    this.refreshing.set(true);
    void this.loadLocalRadioTrace();
    void this.apiFetch('./api/radio-observations',{cache:'no-store',signal:AbortSignal.timeout(5000)})
      .then(async response => { if(response.ok) this.storedRadioObservations.set((await response.json()).observations); })
      .catch(() => {});
    try {
      const response = await this.apiFetch('./api/uplinks', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error();
      const data = await response.json();
      if (!Array.isArray(data.uplinks)) throw new Error();
      this.received.set(this.uplinksFrom(data.uplinks));
      this.gatewayId.set(data.esibGatewayId ?? null);
      this.networkInfo.set(data.ingestionEnabled ? 'Webhook ready' : 'Webhook setup required');
      if (interactive) this.toast('Uplink log refreshed');
    } catch {
      this.networkInfo.set('Local service unavailable');
      if (interactive) this.toast('Could not reach the local service.');
    } finally {
      this.refreshing.set(false);
    }
  }

  private toast(message: string) {
    clearTimeout(this.noticeTimer);
    this.notice.set(message);
    this.noticeTimer = setTimeout(() => this.notice.set(''), 4100);
  }

  private readLocal(key: string): unknown {
    try { return JSON.parse(localStorage.getItem(key) ?? 'null'); }
    catch { return null; }
  }

  private readStatuses(): Partial<Record<string, AlertStatus>> {
    const entries = this.readLocal('forestguard-status');
    if (typeof entries !== 'object' || entries === null) return {};
    return Object.fromEntries(
      Object.entries(entries).filter(([id, status]) =>
        demoAlerts.some(alert => alert.id === id) && (status === 'new' || status === 'review' || status === 'closed')
      )
    );
  }

  private uplinksFrom(value: unknown): Uplink[] {
    return Array.isArray(value) ? value.filter(isStoredUplink) : [];
  }

  private saveLocal(key: string, value: unknown) {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { setTimeout(() => this.toast('Changes saved for this session.'), 0); }
  }
}
