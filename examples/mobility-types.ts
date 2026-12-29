// Synthetic trips. Day 0 starts on Monday, days 0..27 and 28..55 form equal comparison periods.
export const BLOCK = 65536;
export const SIZES = [100_000, 1_000_000, 10_000_000, 50_000_000, 100_000_000] as const;
export type Columns = {
  hour: Uint32Array; // absolute UTC hour 0..1343
  origin: Uint32Array; // zone 0..15
  destination: Uint32Array; // zone 0..15 (15 is airport)
  fare: Uint32Array; // cents 0..9999
  minutes: Uint32Array; // 1..120
  meters: Uint32Array; // 1..50000
};
export type Query = {
  zone: number; // -1 all origins
  from: number; to: number; // UTC hours [from,to) within day
  period: number; // -1 both, 0 previous, 1 current
  minMeters: number; maxMeters: number; // inclusive
};
export const ALL: Query = { zone: -1, from: 0, to: 24, period: -1, minMeters: 0, maxMeters: 50000 };
// One block only. Layout of Uint32Array: count, fare sum, minutes sum, meters sum,
// min fare (0xffffffff when empty), max fare, then counts: origins[16] at 6,
// hour of week[168] at 22, OD pairs[256] at 190 (origin*16+destination),
// fare histogram[10] at 446 (floor(cents/1000)), periods[2] at 456.
export const WORDS = 458;
export type Backend = "js" | "wasm" | "webgpu" | "auto";
export interface Kernel {
  readonly counters?: { writes: number; submissions: number; reads: number; copyMs: number; computeMs: number; gpuMs?: number; encodeMs?: number; submitMs?: number; mapMs?: number; mergeMs?: number; inputBytes?: number; residentBytes?: number; };
  readonly serial?: boolean; // Benchmark control for identical batches without overlap.
  prepare?(data: Columns): Promise<void>;
  runBatch?(data: Columns, offset: number, length: number, query: Query): Promise<Float64Array>;
  run(data: Columns, offset: number, length: number, query: Query): Uint32Array | Promise<Uint32Array>;
  dispose(): void;
}
export interface Result {
  backend: Backend;
  reason: string;
  elapsed: number;
  initMs: number;
  blocks: number;
  stats: number[]; // merged layout as above, JS integers
}
