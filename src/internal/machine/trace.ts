import { reportUncaughtError } from "../report-error.js";
import type { MachineTrace, MachineTraceEntry } from "../../index.js";

export interface TraceRecorder {
  readonly enabled: boolean;
  readonly source: MachineTrace;
  record(entry: MachineTraceEntry): void;
  dispose(): void;
}

const TRACE_COPY_LIMIT = 64;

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
  // The kept entries are `entries[oldest..]`. Up to TRACE_COPY_LIMIT kept entries, a record past the
  // limit copies the kept range and `oldest` stays 0. Above it, the dropped entry's slot is cleared at
  // once and the cleared prefix is cut off once per `limit` records, so one record does not copy the
  // kept range.
  const batched = limit > TRACE_COPY_LIMIT && limit !== Number.POSITIVE_INFINITY;
  let entries: (MachineTraceEntry | undefined)[] = [];
  let oldest = 0;
  const listeners = new Set<(entry: MachineTraceEntry) => void>();
  const dropBatched = (): void => {
    if (entries.length - oldest <= limit) return;
    entries[oldest] = undefined;
    oldest += 1;
    if (oldest >= limit) {
      entries = entries.slice(oldest);
      oldest = 0;
    }
  };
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
        return (oldest === 0 ? entries.slice() : entries.slice(oldest)) as MachineTraceEntry[];
      },
    }),
    record(entry: MachineTraceEntry): void {
      if (!enabled) return;
      const frozen = Object.freeze(entry);
      entries.push(frozen);
      if (batched) dropBatched();
      else if (entries.length > limit) entries = entries.slice(entries.length - limit);
      // A trace listener only observes; its failure reaches no caller and does not stop the machine or other listeners.
      for (const listener of [...listeners]) {
        try {
          listener(frozen);
        } catch (error: unknown) {
          reportUncaughtError(error);
        }
      }
    },
    dispose(): void {
      entries = [];
      oldest = 0;
      listeners.clear();
    },
  };
}
