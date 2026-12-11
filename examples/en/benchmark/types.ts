export type LibraryName = "Behavon" | "Zustand" | "Redux Toolkit";

export type ScenarioId =
  | "pure-updates"
  | "high-freq-boundary"
  | "isolated-concerns"
  | "subscriber-fanout"
  | "incremental-array"
  | "atomic-transaction"
  | "react-e2e";

export type LoadPreset = "normal" | "heavy" | "extreme";


export const variants = ["A", "B", "C"] as const;
export type Variant = typeof variants[number];
export type CaseId = `${ScenarioId}/${Variant}`;
export const scenarios: readonly ScenarioId[] = [
  "pure-updates", "high-freq-boundary", "isolated-concerns", "subscriber-fanout",
  "incremental-array", "atomic-transaction", "react-e2e",
];

export interface BenchmarkProgress {
  id: CaseId;
  library: LibraryName;
  round?: number;
  completed: number;
  total: number;
}

export interface Measurement {
  library: LibraryName;
  totalMs: number;
  perOpUs: number;
  chunkMs?: number[];
  checksum: number;
  notifications: number;
  checks: number;
  unrelated: number;
  glitches: number;
  renders: number;
  rows: number;
  accepted: number;
  rejected: number;
  rawSuccess: number;
  rawFailure: number;
  rawConsistent?: boolean;
  audit: number;
  wrong: number;
  setupMs: number;
  valid: boolean;
}

export interface ScenarioResult {
  repeats: number;
  distributions?: Partial<Record<LibraryName, ReturnType<typeof import("./statistics").distribution>>>;
  samples?: Measurement[][];
  id: CaseId;
  operations: number;
  size: number;
  measurements: Measurement[];
}

export interface Driver {
  step(i: number): void;
  // Only asynchronous state transitions need to drain before the next input.
  deferred?: boolean;
  finish?(): void;
  read(): number;
  dispose?(): void;
}

export interface Workload {
  scenario: ScenarioId;
  variant: Variant;
  size: number;
  operations: number;
  metrics: Measurement;
}
export type Factory = (job: Workload) => Driver;

export function increment(i: number) { return i % 17 + 1; }
export function target(i: number, size: number) { return (i - 1) % Math.min(8, size); }
export function edit(i: number, size: number) {
  return { row: (i - 1) % size, col: (i - 1) % 10, value: (i - 1) % 19 + 2 };
}
export function amount(i: number) { return i % 5 === 0 ? 99_999 : 1; }

export function band(values: readonly number[], scale: number) {
  let total = 0;
  for (const n of values) total += n;
  return values.length ? Math.round(total / values.length * scale) / scale : 20;
}

/** Deterministic input stream for Scenario 2: changes raw values every tick, but changes the rounded band rarely. */
export function sensorReading(tick: number): number {
  return 20 + Math.sin(tick / 40) * 4 + ((tick % 5) - 2) * 0.05;
}

/** Flushes pending microtasks for deferred updates so every step actually commits. */
export async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

/** Yields to the browser paint loop between timed chunks (excluded from measured elapsedMs). */
export function yieldToPaint(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
export interface Totals { count: number; sum: number; peak: number; checksum: number }
export const initial: Totals = { count: 0, sum: 0, peak: 0, checksum: 0 };

export function reduceTotals(state: Totals, action: { value: number }): Totals {
  const count = state.count + 1;
  const sum = state.sum + action.value;
  const peak = Math.max(state.peak, action.value);
  return { count, sum, peak, checksum: Math.round(sum / count * 100) + sum + peak };
}
