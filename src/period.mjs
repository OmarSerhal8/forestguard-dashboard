export const DAY_MS = 86_400_000;

// Count from the snapshot instant so chart buckets and rolling filters share the same boundaries.
export function periodBucket(timestamp, reference, days) {
  const age = reference - timestamp;
  if (!Number.isFinite(age) || age < 0 || age >= days * DAY_MS) return null;
  return days - 1 - Math.floor(age / DAY_MS);
}
