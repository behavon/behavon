import { BLOCK, WORDS, type Backend, type Columns, type Kernel, type Query, type Result } from "./mobility-types";

type Engine = Exclude<Backend, "auto">;
export type Factory = (backend: Engine) => Kernel | Promise<Kernel>;
export interface Comparison {
  backend: Engine;
  status: "reference" | "match" | "mismatch" | "error";
  samples: number[];
  counters?: Kernel["counters"];
  initMs: number;
  error?: string;
}
export function currentOnly() {
  let generation = 0, dead = false;
  return {
    next: () => ++generation,
    accept: (id: number) => !dead && generation === id,
    dispose: () => { dead = true; },
  };
}
export function validate(q: Query) {
  if (![q.zone,q.period,q.from,q.to,q.minMeters,q.maxMeters].every(Number.isInteger)
    || q.zone < -1 || q.zone > 15 || q.period < -1 || q.period > 1
    || q.from < 0 || q.to > 24 || q.from >= q.to
    || q.minMeters < 0 || q.maxMeters > 50000 || q.minMeters > q.maxMeters) {
    throw new RangeError("Invalid trip filter");
  }
}
function check(cancel: () => boolean) {
  if (cancel()) throw new Error("Cancelled");
}
export const yieldTask = () => new Promise<void>(resolve => setTimeout(resolve, 0));
async function scan(data: Columns, q: Query, kernel: Kernel, cancel: () => boolean) {
  const stats = new Array<number>(WORDS).fill(0);
  stats[4] = 0xffffffff;
  let blocks = 0;
  const start = performance.now();
  if (kernel.prepare) await kernel.prepare(data);
  check(cancel);
  let last = start;
  // A pair owns separate slots. Merge in input order even when mapping finishes out of order.
  const batch = kernel.runBatch;
  const stride = batch ? 3 * BLOCK : BLOCK;
  for (let i = 0; i < data.hour.length;) {
    check(cancel);
    const length = Math.min(stride, data.hour.length - i);
    const remaining = data.hour.length - i - length;
    const tail = batch && !kernel.serial ? Math.min(stride, remaining) : 0;
    const parts = batch
      ? await Promise.all([batch.call(kernel, data, i, length, q),
        ...(tail ? [batch.call(kernel, data, i + length, tail, q)] : [])])
      : [await kernel.run(data, i, length, q)];
    check(cancel);
    const mergeStart = kernel.counters ? performance.now() : 0;
    for (const part of parts) {
      if (part.length !== WORDS) throw new Error("Invalid aggregate layout");
      for (let j = 0; j < WORDS; j++) {
        if (j === 4) { if (part[0]) stats[j] = Math.min(stats[j], part[j]); }
        else if (j === 5) stats[j] = Math.max(stats[j], part[j]);
        else stats[j] += part[j];
      }
    }
    if (kernel.counters) kernel.counters.mergeMs = (kernel.counters.mergeMs ?? 0) + performance.now() - mergeStart;
    blocks += Math.ceil((length + tail) / BLOCK);
    i += length + tail;
    if (performance.now() - last >= 32 && i < data.hour.length) {
      await yieldTask();
      last = performance.now();
    }
  }
  if (!stats[0]) stats[4] = 0;
  return { stats, blocks, elapsed: performance.now() - start };
}

export async function analyze(data: Columns, q: Query, requested: Backend, create: Factory,
  cancel = () => false): Promise<Result> {
  validate(q);
  check(cancel);
  const backend = requested === "auto" ? "js" : requested;
  const start = performance.now();
  const kernel = await create(backend);
  const initMs = performance.now() - start;
  try {
    const before = kernel.counters?.inputBytes ?? 0;
    const result = await scan(data,q,kernel,cancel);
    const reason = requested === "auto" ? "auto → JS" : backend;
    const gpu = backend === "webgpu" && kernel.counters?.inputBytes !== undefined
      ? " · GPU " + (kernel.counters.residentBytes ?? 0)/1e6 + " MB · ↑ " + (kernel.counters.inputBytes-before)/1e6 + " MB" : "";
    return { backend, reason: reason + gpu, initMs, ...result };
  } finally { kernel.dispose(); }
}

export async function compare(data: Columns, q: Query, repeats: number, create: Factory,
  cancel = () => false, progress?: (step: number, total: number) => void): Promise<Comparison[]> {
  validate(q);
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 34) throw new RangeError("Invalid repeats");
  const engines: Engine[] = ["js", "wasm", "webgpu"];
  const results = engines.map((backend): Comparison => ({
    backend, samples: [], initMs: 0, status: backend === "js" ? "reference" : "match",
  }));
  const kernels = new Map<Engine, Kernel>();
  let reference: number[] | undefined;
  try {
    for (let r = 0; r < repeats; r++) {
      for (let k = 0; k < engines.length; k++) {
        check(cancel);
        const row = results[(k + r) % 3];
        if (row.status === "error") continue;
        const name = row.backend;
        try {
          let kernel = kernels.get(name);
          if (!kernel) {
            const start = performance.now();
            kernel = await create(name);
            kernels.set(name, kernel);
            row.initMs = performance.now() - start;
          }
          const { stats, elapsed } = await scan(data, q, kernel, cancel);
          row.samples.push(elapsed);
          if (kernel.counters) row.counters = { ...kernel.counters };
          if (!reference) reference = stats;
          else {
            const diff = stats.findIndex((n, i) => n !== reference![i]);
            if (diff >= 0) {
              row.status = "mismatch";
              row.error = "stat[" + diff + "]: " + stats[diff] + " ≠ " + reference[diff];
            }
          }
        } catch (error) {
          check(cancel);
          if (name === "js") throw error;
          row.status = "error";
          row.error = String(error);
        }
        progress?.(r * 3 + k + 1, repeats * 3);
      }
    }
    return results;
  } finally { for (const kernel of kernels.values()) kernel.dispose(); }
}

export type Request = { id: number; op: "prepare" | "query" | "compare"; size: number; query: Query; backend: Backend; repeats: number };
export type Response = { id: number } & (
  | { type: "progress"; fraction: number }
  | { type: "error"; message: string }
  | { type: "result"; result: Result; size: number; prepareMs: number }
  | { type: "report"; report: Comparison[] }
);

export function assessLatency(size: number, row: Comparison) {
  if (row.status === "error" || row.status === "mismatch" ||
      row.samples.some(ms => !Number.isFinite(ms) || ms < 0)) return "invalid";
  const target = size === 1_000_000 ? 100 : size === 10_000_000 ? 300 : undefined;
  if (target === undefined || row.samples.length !== 34) return "unmeasured";
  const sorted = row.samples.slice(4).sort((a,b) => a-b);
  return sorted[Math.ceil(sorted.length * 0.95)-1] <= target ? "met" : "missed";
}
