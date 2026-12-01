export type LangfuseObservation = {
  id: string;
  traceId: string;
  parentObservationId?: string | null;
  isRootObservation?: boolean;
  name?: string | null;
  traceName?: string | null;
  startTime?: string | null;
  input?: string | null;
  output?: string | null;
  usageDetails?: Record<string, number> | null;
  totalCost?: string | null;
  type?: string | null;
};

export function normalizeReplayTraceId(value: string) {
  const normalized = value.replaceAll('-', '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(normalized)) throw new Error('Trace ID must contain 32 hexadecimal characters.');
  return normalized;
}

function parseIo(value: string | null | undefined) {
  if (value == null) return null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export function groupReplayObservations(observations: LangfuseObservation[]) {
  const grouped = new Map<string, LangfuseObservation[]>();
  for (const observation of observations) {
    const group = grouped.get(observation.traceId) ?? [];
    group.push(observation);
    grouped.set(observation.traceId, group);
  }
  return [...grouped.entries()].map(([id, items]) => {
    items.sort((left, right) => String(left.startTime).localeCompare(String(right.startTime)));
    const root = items.find((item) => item.isRootObservation) ?? items.find((item) => !item.parentObservationId) ?? items[0];
    return {
      id,
      name: root.traceName ?? root.name ?? null,
      input: parseIo(root.input),
      recordedOutput: parseIo(root.output),
      usage: root.usageDetails ?? null,
      cost: root.totalCost ?? null,
      observations: items.map((item) => ({
        id: item.id,
        type: item.type ?? null,
        name: item.name ?? null,
        input: parseIo(item.input),
        output: parseIo(item.output),
        usage: item.usageDetails ?? null,
      })),
    };
  });
}
