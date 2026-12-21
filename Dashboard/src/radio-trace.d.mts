export interface RadioTrace {
  eventId: string;
  joinedAt: string;
  acceptedAt: string;
  txAt: string;
  completedAt: string;
  networkAckAt: string | null;
  appAckAt: string | null;
  locked: boolean;
}
export function parseRadioTrace(text: string): RadioTrace | null;
