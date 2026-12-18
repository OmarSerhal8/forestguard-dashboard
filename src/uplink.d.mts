export interface Receiver {
  gatewayId: string;
  rssi: number | null;
  snr: number | null;
}

export interface Uplink {
  id: string;
  time: string | null;
  type: 'link_test' | 'simulated_alert';
  sequence?: number;
  runId?: number;
  protocolVersion?: 2;
  eventId?: string;
  eventSource?: 'SIMULATED';
  confidence?: number;
  frequency: number | null;
  sf: number | null;
  bandwidth: number | null;
  receivers: Receiver[];
}

export function normalizeUplink(input: unknown): Uplink;

export function eventDeviceEui(input: unknown): string | null;

export function isStoredUplink(input: unknown): input is Uplink;
