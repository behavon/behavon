import { AcceleratorError } from "./dimension-error.js";
import { wasmSum } from "./dimension-wasm.js";
import { createGpuSession, type GpuTiming } from "./dimension-gpu.js";
import type { Selection, SelectionNode } from "./selection.js";

declare const reference: unique symbol;
declare const measureReference: unique symbol;
export interface Dimension<T, K> { readonly [reference]: (datum: T) => K }
export interface Measure<T> { readonly [measureReference]: (datum: T) => number }
export type AggregateBackend = "js" | "auto" | "wasm" | "webgpu";
export interface AggregateOptions {
  /** Opt-in host stage timings; timestamp also requests optional device timestamps. */
  timing?: boolean | "timestamp";
  backend?: AggregateBackend;
  precision?: "f32" | "f64";
  /** Opt-in, caller-calibrated minimum rows per group for auto SIMD. No universal speedup is implied. */
  minRowsForWasm?: number;
  /** Opt-in, caller-calibrated minimum rows per group for auto WebGPU. */
  minRowsForWebGPU?: number;
}
export interface AggregateResult<K> {
  readonly timing?: Readonly<GpuTiming>;
  readonly groups: ReadonlyMap<K, number>;
  readonly backend: Exclude<AggregateBackend, "auto"> | "mixed";
  readonly reason?: string;
}
export interface DimensionIndex<T, K, G> {
  upsert(datum: T): SelectionNode<T>;
  delete(key: K): boolean;
  get(key: K): SelectionNode<T> | undefined;
  sum(group: G): number | undefined;
}
export interface DimensionTool<T> {
  derive<const D extends readonly Measure<T>[]>(dependencies: D, compute: (...values: { [I in keyof D]: number }) => number): Measure<T>;
  window<G, C, P, N extends object>(rows: Selection<T, C, P, N>, group: Dimension<T, G>, value: Measure<T>, options?: { time: Measure<T>; from: number; to: number }): readonly { readonly node: SelectionNode<T>; readonly group: G; readonly value: number; readonly order: number; readonly running: number; readonly previous: number | null; readonly rank: number; readonly timeTotal: number | null }[];
  latestAggregate<G>(publish: (result: AggregateResult<G>) => void): { run(compute: () => Promise<AggregateResult<G>>): Promise<boolean>; dispose(): void };
  dimension<K>(read: (datum: T) => K): Dimension<T, K>;
  measure(read: (datum: T) => number): Measure<T>;
  index<K, G>(key: (datum: T) => K, group: Dimension<T, G>, value: Measure<T>): DimensionIndex<T, K, G>;
  aggregate<G, C, P, N extends object>(rows: Selection<T, C, P, N>, group: Dimension<T, G>,
    value: Measure<T>, options?: AggregateOptions): Promise<AggregateResult<G>>;
}

function finite(value: number) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new RangeError("Expected finite values");
  return value;
}

const binary64 = new DataView(new ArrayBuffer(8));
// Every finite binary64 is an integer multiple of the smallest subnormal.
function exactUnits(value: number): bigint {
  binary64.setFloat64(0, value);
  const bits = binary64.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  const magnitude = exponent === 0 ? fraction : ((1n << 52n) | fraction) << BigInt(exponent - 1);
  return bits >> 63n ? -magnitude : magnitude;
}

function roundedSum(units: bigint): number {
  const magnitude = units < 0n ? -units : units;
  const shift = Math.max(0, magnitude.toString(2).length - 53);
  let significand = magnitude >> BigInt(shift);
  if (shift > 0) {
    const remainder = magnitude - (significand << BigInt(shift));
    const halfway = 1n << BigInt(shift - 1);
    if (remainder > halfway || (remainder === halfway && (significand & 1n) !== 0n)) significand++;
  }
  const result = finite(Number(significand) * 2 ** (shift - 1074));
  return units < 0n ? -result : result;
}

export function dimensionTool<T>(live: () => void, invoke: <R>(fn: () => R) => R): DimensionTool<T> {
  const dimensions = new WeakMap<Dimension<T, unknown>, (datum: T) => unknown>();
  const measures = new WeakMap<Measure<T>, (datum: T, memo: Map<Measure<T>, number>) => number>();
  function evaluate(ref: Measure<T>, datum: T, memo = new Map<Measure<T>, number>()): number {
    if (memo.has(ref)) return memo.get(ref)!;
    const read = measures.get(ref);
    if (!read) throw new Error("Measure belongs to another Selection tool");
    const result = finite(read(datum, memo));
    memo.set(ref, result);
    return result;
  }
  function run<R>(fn: () => R): R { live(); return invoke(fn); }
  function readers<G>(group: Dimension<T, G>, value: Measure<T>) {
    const dimension = dimensions.get(group), measure = measures.get(value);
    if (!dimension || !measure) throw new Error("Dimension or measure belongs to another Selection tool");
    return { dimension: dimension as (datum: T) => G, measure: (datum: T) => evaluate(value, datum) };
  }
  return {
    dimension<K>(read: (datum: T) => K) {
      live();
      const ref = Object.freeze({}) as Dimension<T, K>;
      dimensions.set(ref, read);
      return ref;
    },
    measure(read) {
      live();
      const ref = Object.freeze({}) as Measure<T>;
      measures.set(ref, read);
      return ref;
    },
    derive(dependencies, compute) {
      live();
      for (const dep of dependencies) if (!measures.has(dep)) throw new Error("Measure belongs to another Selection tool");
      // Immutable references may depend only on previously registered nodes,
      // making cycles unrepresentable. Copy graph metadata, never input rows.
      const deps = [...dependencies];
      const ref = Object.freeze({}) as Measure<T>;
      measures.set(ref, (datum, memo) => compute(...deps.map(dep => evaluate(dep, datum, memo)) as { [I in keyof typeof dependencies]: number }));
      return ref;
    },
    window(rows, group, value, options) {
      return run(() => {
        const { dimension } = readers(group, value);
        if (options) {
          readers(group, options.time);
          finite(options.from); finite(options.to);
          if (options.from > options.to) throw new RangeError("Invalid time window");
        }
        const states = new Map<ReturnType<typeof dimension>, { sum: number; previous: number | null; time: number; count: number; rank: number; last: number | null }>();
        const output: { node: SelectionNode<T>; group: ReturnType<typeof dimension>; value: number; order: number; running: number; previous: number | null; rank: number; timeTotal: number | null }[] = [];
        for (const node of rows) {
          const key = dimension(node.__data__);
          let state = states.get(key);
          if (!state) states.set(key, state = { sum: 0, previous: null, time: 0, count: 0, rank: 0, last: null });
          const memo = new Map<Measure<T>, number>();
          const number = evaluate(value, node.__data__, memo);
          state.sum = finite(state.sum + number);
          if (options) {
            const time = evaluate(options.time, node.__data__, memo);
            if (time >= options.from && time <= options.to) state.time = finite(state.time + number);
          }
          output.push({ node, group: key, value: number, order: output.length, running: state.sum, previous: state.previous, rank: 0, timeTotal: null });
          state.previous = number;
        }
        // Rank the direct output in place, then restore selection order.
        output.sort((a, b) => b.value - a.value);
        for (const row of output) {
          const state = states.get(row.group)!;
          state.count++;
          if (state.last !== row.value) state.rank = state.count;
          row.rank = state.rank; state.last = row.value;
          row.timeTotal = options ? state.time : null;
        }
        output.sort((a, b) => a.order - b.order);
        live();
        for (const row of output) Object.freeze(row);
        return Object.freeze(output);
      });
    },
    latestAggregate<G>(publish: (result: AggregateResult<G>) => void) {
      live();
      let sequence = 0, disposed = false;
      return Object.freeze({
        async run(compute: () => Promise<AggregateResult<G>>) {
          live();
          if (disposed) throw new Error("Aggregate goal disposed");
          const current = ++sequence;
          let result: AggregateResult<G>;
          try { result = await run(compute); }
          catch (error) { if (disposed || current !== sequence) return false; throw error; }
          if (disposed || current !== sequence) return false;
          live();
          run(() => publish(result));
          return true;
        },
        dispose() { disposed = true; sequence++; },
      });
    },
    index<K, G>(key: (datum: T) => K, group: Dimension<T, G>, value: Measure<T>) {
      live();
      const { dimension, measure } = readers(group, value);
      const entries = new Map<K, { target: SelectionNode<T>; group: G; value: number }>();
      type GroupState = { count: number; units: bigint };
      const groups = new Map<ReturnType<typeof dimension>, GroupState>();
      // Accepted finite totals bound the accumulator to the binary64 range
      // (2098 magnitude bits), independent of row count. Never rescan entries.
      function add(base: GroupState | undefined, value: number, count: number): GroupState {
        const units = (base?.units ?? 0n) + exactUnits(value);
        roundedSum(units);
        return { count, units };
      }
      function without(group: G, value: number) {
        const current = groups.get(group)!;
        return current.count === 1 ? { count: 0, units: 0n } : add(current, -value, current.count - 1);
      }
      function save(group: G, state: GroupState) {
        if (state.count) groups.set(group, state);
        else groups.delete(group);
      }
      return Object.freeze({
        upsert(datum: T) {
          return run(() => {
            // Evaluate every user callback before changing the index.
            const id = key(datum), nextGroup = dimension(datum), nextValue = finite(measure(datum));
            live();
            const previous = entries.get(id);
            const target = previous?.target ?? { __data__: datum };
            const descriptor = Object.getOwnPropertyDescriptor(target, "__data__");
            if (!descriptor || !("value" in descriptor)) {
              throw new TypeError("Index target __data__ must not be an accessor");
            }
            const sameGroup = previous && (Object.is(previous.group, nextGroup) || previous.group === nextGroup);
            const old = previous ? without(previous.group, previous.value) : undefined;
            const base = sameGroup ? old! : groups.get(nextGroup);
            const next = add(base, nextValue, (base?.count ?? 0) + 1);
            target.__data__ = datum;
            if (previous && !sameGroup) save(previous.group, old!);
            save(nextGroup, next);
            entries.set(id, { target, group: nextGroup, value: nextValue });
            return target;
          });
        },
        delete(id: K) {
          return run(() => {
            const previous = entries.get(id);
            if (!previous) return false;
            save(previous.group, without(previous.group, previous.value));
            return entries.delete(id);
          });
        },
        get(id: K) { live(); return entries.get(id)?.target; },
        sum(group: G) {
          live();
          const state = groups.get(group);
          return state ? roundedSum(state.units) : undefined;
        },
      });
    },
    async aggregate(rows, group, value, options = {}) {
      const captured = run(() => {
        const { dimension, measure } = readers(group, value);
        const requested = options.backend ?? "auto", precision = options.precision ?? "f64";
        const timingOption = options.timing;
        if (timingOption !== undefined && timingOption !== false && timingOption !== true && timingOption !== "timestamp") {
          throw new Error("Unknown aggregate timing option");
        }
        if (!["js", "auto", "wasm", "webgpu"].includes(requested)) throw new Error("Unknown aggregate backend");
        if (precision !== "f32" && precision !== "f64") throw new Error("Unknown aggregate precision");
        if ((requested === "wasm" || requested === "webgpu") && precision !== "f32") {
          throw new Error("Accelerated aggregation requires f32 precision");
        }
        const threshold = options.minRowsForWasm, gpuThreshold = options.minRowsForWebGPU;
        for (const [name, limit] of [["minRowsForWasm", threshold], ["minRowsForWebGPU", gpuThreshold]] as const) {
          if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) {
            throw new RangeError(name + " must be a positive safe integer");
          }
        }
        const capture = precision === "f32" && (requested === "wasm" || requested === "webgpu" ||
          (requested === "auto" && (threshold !== undefined || gpuThreshold !== undefined)));
        const totals = new Map<ReturnType<typeof dimension>, number>();
        // Preserve GPU batch boundaries even when auto may fall back to WASM.
        const geometric = requested === "wasm" || (requested === "auto" && gpuThreshold === undefined);
        const storage = new Map<ReturnType<typeof dimension>, { chunks: Float32Array[]; length: number; used: number }>();
        for (const node of rows) {
          const key = dimension(node.__data__);
          const number = finite(measure(node.__data__));
          const input = precision === "f32" ? finite(Math.fround(number)) : number;
          if (!capture) {
            const sum = (totals.get(key) ?? 0) + input;
            totals.set(key, finite(precision === "f32" ? Math.fround(sum) : sum));
          } else {
            let groupStorage = storage.get(key);
            if (!groupStorage) storage.set(key, groupStorage = { chunks: [], length: 0, used: 0 });
            const chunks = groupStorage.chunks;
            let chunk = chunks[chunks.length - 1];
            if (!chunk || groupStorage.used === (geometric ? chunk.length : 256)) {
              // Preserve the first 512 inputs' allocation contract, then double
              // to one WASM page. No prior block is copied; capacity stays < 2N.
              chunk = geometric
                ? new Float32Array(chunk ? Math.min(groupStorage.length === 511 ? 256 : 16384, chunk.length * 2) : 1)
                : new Float32Array(new ArrayBuffer(0, { maxByteLength: 256 * 4 }));
              chunks.push(chunk);
              groupStorage.used = 0;
            }
            if (!geometric) (chunk.buffer as ArrayBuffer).resize(chunk.byteLength + 4);
            chunk[groupStorage.used++] = input;
            groupStorage.length++;
          }
        }
        return { totals, storage, requested, threshold, gpuThreshold, timingOption };
      });
      // Input callbacks and capture finish before the first suspension.
      await Promise.resolve();
      live();
      const { totals, storage, requested, threshold, gpuThreshold, timingOption } = captured;
      const used = new Set<"js" | "wasm" | "webgpu">();
      const reasons = new Set<string>();
      const timing: GpuTiming | undefined = timingOption ? { writeMs: 0, encodeMs: 0, submitMs: 0, mapMs: 0, mergeMs: 0,
        submissions: 0, uploads: 0, maps: 0, uploadBytes: 0, readbackBytes: 0, gpuMs: null } : undefined;
      const session = createGpuSession(live, timing, timingOption === "timestamp");
      let gpuFailure: AcceleratorError | undefined;
      let wasmFailure: AcceleratorError | undefined;
      const entries = storage.entries();
      type Entry = NonNullable<ReturnType<typeof entries.next>["value"]>;
      let lookahead: Entry | undefined;
      const retry: Entry[] = [];
      const gpuEligible = (entry: Entry) => requested === "webgpu" ||
        (requested === "auto" && gpuThreshold !== undefined && entry[1].length >= gpuThreshold);
      try {
        for (;;) {
          const retried = retry.shift();
          const entry = retried ?? lookahead ?? entries.next().value;
          if (!retried) lookahead = undefined;
          if (!entry) break;
          const [key, groupStorage] = entry;
          const routes: ("js" | "wasm" | "webgpu")[] = requested !== "auto" ? [requested] : [
            ...(gpuThreshold !== undefined && groupStorage.length >= gpuThreshold ? ["webgpu" as const] : []),
            ...(threshold !== undefined && groupStorage.length >= threshold ? ["wasm" as const] : []), "js",
          ];
          for (const route of routes) {
            live();
            try {
              if (route === "webgpu" && gpuFailure) throw gpuFailure;
              if (route === "wasm" && wasmFailure) throw wasmFailure;
              let total = 0;
              for (let index = 0; index < groupStorage.chunks.length; index++) {
                const block = groupStorage.chunks[index];
                const chunk = block === groupStorage.chunks[groupStorage.chunks.length - 1] && groupStorage.used < block.length
                  ? block.subarray(0, groupStorage.used) : block;
                live();
                if (route === "webgpu") {
                  const batch = groupStorage.chunks.slice(index, index + 256);
                  const last = batch.length - 1;
                  if (index + batch.length === groupStorage.chunks.length && groupStorage.used < batch[last].length) {
                    batch[last] = batch[last].subarray(0, groupStorage.used);
                  }
                  const ownCount = batch.length;
                  // Bounded lookahead reuses captured blocks, never reads input again.
                  const neighbors: Entry[] = [];
                  if (index + ownCount === groupStorage.chunks.length) {
                    while (batch.length < 256 && !retry.length) {
                      const next = lookahead ?? entries.next().value;
                      if (!next) break;
                      lookahead = next;
                      if (!gpuEligible(next) || next[1].chunks.length > 256 - batch.length) break;
                      lookahead = undefined;
                      neighbors.push(next);
                      for (let i = 0; i < next[1].chunks.length; i++) {
                        const block = next[1].chunks[i];
                        batch.push(i === next[1].chunks.length - 1 && next[1].used < block.length
                          ? block.subarray(0, next[1].used) : block);
                      }
                    }
                  }
                  try {
                    const partials = await session.sumChunks(batch);
                    const start = timing ? performance.now() : 0;
                    for (let i = 0; i < ownCount; i++) total = finite(Math.fround(total + partials[i]));
                    let offset = ownCount;
                    // Insert the current group first to retain Map iteration order.
                    totals.set(key, total);
                    for (const [nextKey, nextStorage] of neighbors) {
                      let sum = 0;
                      for (let i = 0; i < nextStorage.chunks.length; i++) sum = finite(Math.fround(sum + partials[offset++]));
                      totals.set(nextKey, sum);
                    }
                    if (timing) timing.mergeMs += performance.now() - start;
                  } catch (error) {
                    retry.push(...neighbors);
                    throw error;
                  }
                  index += ownCount - 1;
                } else if (route === "js") {
                  for (const input of chunk) total = finite(Math.fround(total + input));
                } else {
                  const partial = wasmSum(chunk);
                  total = finite(Math.fround(total + partial));
                }
              }
              totals.set(key, total);
              used.add(route);
              if (requested === "auto") reasons.add(route === "webgpu" ? "WebGPU selected: caller-calibrated minRowsForWebGPU"
                : route === "wasm" ? "SIMD selected: caller-calibrated minRowsForWasm"
                  : "JS selected: groups below calibrated thresholds or accelerator fallback");
              break;
            } catch (error) {
              live();
              if (requested !== "auto" || !(error instanceof AcceleratorError)) throw error;
              if (route === "webgpu") { gpuFailure = error; session.close(); }
              if (route === "wasm") wasmFailure = error;
              reasons.add((route === "webgpu" ? "WebGPU" : "SIMD") + " fallback: " + error.message);
            }
          }
        }
      } finally { session.close(); }
      live();
      if (!used.size) {
        used.add("js");
        if (requested !== "js") reasons.add(storage.size === 0 && totals.size === 0
          ? "JS selected: empty input; no accelerated execution" : "JS selected: default single pass");
      }
      const backend = used.size > 1 ? "mixed" : used.values().next().value!;
      const reason = [...reasons].join("; ");
      return Object.freeze({ groups: totals, backend, ...(reason ? { reason } : {}), ...(timing ? { timing: Object.freeze(timing) } : {}) });
    },
  };
}
