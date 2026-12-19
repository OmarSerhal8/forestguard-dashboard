export type ZoneStatus = 'watch' | 'normal' | 'offline';
export type AlertStatus = 'new' | 'review' | 'closed';

export interface Zone {
  id: string;
  name: string;
  short: string;
  region: string;
  lat: number;
  lon: number;
  status: ZoneStatus;
  labelSide: 'left' | 'right';
}

export interface Sensor {
  id: string;
  zoneId: string;
  battery: number;
  rssi: number;
  snr: number;
  sf: number;
  minutesAgo: number;
  online: boolean;
}

export interface ForestAlert {
  id: string;
  zoneId: string;
  sensorId: string;
  kind: string;
  date: string;
  confidence: number;
  status: AlertStatus;
}

export const zones: Zone[] = [
  { id: 'prototype', name: 'Mansourieh', short: 'Mansourieh', region: 'Mount Lebanon � Prototype (approximate)', lat: 33.861, lon: 35.557, status: 'watch', labelSide: 'left' },
  { id: 'shouf', name: 'Shouf Cedar Reserve', short: 'Shouf', region: 'Mount Lebanon · Barouk', lat: 33.689, lon: 35.704, status: 'watch', labelSide: 'right' },
  { id: 'ehden', name: 'Horsh Ehden', short: 'Horsh Ehden', region: 'North Lebanon · Zgharta', lat: 34.309, lon: 35.992, status: 'normal', labelSide: 'left' },
  { id: 'tannourine', name: 'Tannourine Cedar Reserve', short: 'Tannourine', region: 'North Lebanon · Batroun', lat: 34.211, lon: 35.923, status: 'watch', labelSide: 'right' },
  { id: 'moussa', name: 'Jabal Moussa', short: 'Jabal Moussa', region: 'Mount Lebanon · Kesrouan', lat: 34.067, lon: 35.783, status: 'offline', labelSide: 'left' },
];

export const zoneStatusLabels = { watch: 'Under watch', normal: 'Normal conditions', offline: 'Sensor offline' };
export const alertStatusLabels = { new: 'To verify', review: 'In review', closed: 'Closed' };
export const referenceTime = new Date('2026-12-12T16:40:00+02:00');

export const sensors: Sensor[] = [
  { id: 'FG-01', zoneId: 'prototype', battery: 88, rssi: -89, snr: 8.5, sf: 7, minutesAgo: 2, online: true },
  { id: 'FG-02', zoneId: 'shouf', battery: 74, rssi: -96, snr: 4.2, sf: 8, minutesAgo: 4, online: true },
  { id: 'FG-03', zoneId: 'shouf', battery: 81, rssi: -93, snr: 6.1, sf: 7, minutesAgo: 8, online: true },
  { id: 'FG-04', zoneId: 'shouf', battery: 67, rssi: -100, snr: 2.2, sf: 8, minutesAgo: 9, online: true },
  { id: 'FG-05', zoneId: 'ehden', battery: 95, rssi: -87, snr: 9, sf: 7, minutesAgo: 5, online: true },
  { id: 'FG-06', zoneId: 'ehden', battery: 83, rssi: -94, snr: 5.1, sf: 7, minutesAgo: 6, online: true },
  { id: 'FG-07', zoneId: 'ehden', battery: 72, rssi: -96, snr: 4, sf: 8, minutesAgo: 7, online: true },
  { id: 'FG-08', zoneId: 'tannourine', battery: 69, rssi: -104, snr: 0.8, sf: 9, minutesAgo: 3, online: true },
  { id: 'FG-09', zoneId: 'tannourine', battery: 79, rssi: -101, snr: 1.6, sf: 8, minutesAgo: 10, online: true },
  { id: 'FG-10', zoneId: 'tannourine', battery: 92, rssi: -90, snr: 7.8, sf: 7, minutesAgo: 12, online: true },
  { id: 'FG-11', zoneId: 'moussa', battery: 55, rssi: -106, snr: -0.5, sf: 9, minutesAgo: 13, online: true },
  { id: 'FG-12', zoneId: 'moussa', battery: 13, rssi: -112, snr: -4.3, sf: 10, minutesAgo: 178, online: false },
];

export const demoAlerts: ForestAlert[] = [
  { id: 'FG-A108', zoneId: 'shouf', sensorId: 'FG-02', kind: 'Probable chainsaw', date: '2026-12-12T16:32:00+02:00', confidence: 94, status: 'new' },
  { id: 'FG-A107', zoneId: 'shouf', sensorId: 'FG-04', kind: 'Probable chainsaw', date: '2026-12-12T14:10:00+02:00', confidence: 87, status: 'new' },
  { id: 'FG-A106', zoneId: 'tannourine', sensorId: 'FG-08', kind: 'Probable chainsaw', date: '2026-12-12T11:24:00+02:00', confidence: 89, status: 'new' },
  { id: 'FG-A105', zoneId: 'moussa', sensorId: 'FG-11', kind: 'Engine noise', date: '2026-12-11T15:07:00+02:00', confidence: 76, status: 'review' },
  { id: 'FG-A104', zoneId: 'shouf', sensorId: 'FG-03', kind: 'Engine noise', date: '2026-12-10T10:05:00+02:00', confidence: 71, status: 'closed' },
  { id: 'FG-A103', zoneId: 'ehden', sensorId: 'FG-05', kind: 'Engine noise', date: '2026-12-09T09:45:00+02:00', confidence: 78, status: 'closed' },
  { id: 'FG-A102', zoneId: 'tannourine', sensorId: 'FG-09', kind: 'Probable chainsaw', date: '2026-12-08T11:22:00+02:00', confidence: 82, status: 'closed' },
  { id: 'FG-A101', zoneId: 'ehden', sensorId: 'FG-07', kind: 'Engine noise', date: '2026-12-06T12:43:00+02:00', confidence: 68, status: 'closed' },
];

export function position(lat: number, lon: number) {
  const mercator = (latitude: number) => Math.asinh(Math.tan(latitude * Math.PI / 180));
  return {
    x: (lon - 34.62) / (36.98 - 34.62) * 100,
    y: (mercator(34.51) - mercator(lat)) / (mercator(34.51) - mercator(33.46)) * 100,
  };
}
