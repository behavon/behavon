import type { MachineTrace, MachineTraceEntry } from "../../index.js";

export interface TraceRecorder {
  readonly enabled: boolean;
  readonly source: MachineTrace;
  record(entry: MachineTraceEntry): void;
  dispose(): void;
}

/** History of one machine. Kept apart from the publication listeners that schedule the owner Model. */
export function createTraceRecorder(
  option: boolean | { readonly limit: number } | undefined,
  requireLive: (operation: string) => void,
): TraceRecorder {
  const enabled = option !== undefined && option !== false;
  const limit = typeof option === "object" ? option.limit : Number.POSITIVE_INFINITY;
  if (typeof option === "object" && (!Number.isInteger(limit) || limit < 1)) {
    throw new Error("Behavon useMachine trace limit must be a positive integer");
  }
  let entries: MachineTraceEntry[] = [];
  const listeners = new Set<(entry: MachineTraceEntry) => void>();
  return {
    enabled,
    source: Object.freeze({
      subscribe(listener: (entry: MachineTraceEntry) => void): () => void {
        requireLive("trace subscription");
        if (!enabled) throw new Error("Behavon useMachine trace is not enabled; pass the trace option");
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      read(): readonly MachineTraceEntry[] {
        requireLive("trace read");
        return entries.slice();
      },
    }),
    record(entry: MachineTraceEntry): void {
      if (!enabled) return;
      const frozen = Object.freeze(entry);
      entries.push(frozen);
      if (entries.length > limit) entries = entries.slice(entries.length - limit);
      for (const listener of [...listeners]) listener(frozen);
    },
    dispose(): void {
      entries = [];
      listeners.clear();
    },
  };
}
