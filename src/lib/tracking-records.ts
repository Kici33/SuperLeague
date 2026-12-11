export function trackingRecords(raw: unknown): Record<string, unknown>[] {
  const entries = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' ? Object.values(raw) : [];
  return entries.filter((entry): entry is Record<string, unknown> =>
    Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry),
  );
}

export function trackingCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}
