// Measurement runner of the verification workload. It runs only when ECS_VERIFY is set, one
// configuration per process, and prints one ECS_VERIFY_RESULT line. Correctness is judged by the
// other tests in this folder, not here.
import { Session } from "node:inspector/promises";
import os from "node:os";
import v8 from "node:v8";
import vm from "node:vm";
import { it } from "vitest";
import { artifact } from "./artifact";
import { createR0 } from "./r0";
import { createR1, type FlushMode, type HeldLayout, type R1, type Strategy } from "./r1";
import { saveFull } from "./save";
import { baseParams, DAY, META, M_LIVE, type Params } from "./world";

const mode = process.env.ECS_VERIFY;

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} must be a nonnegative integer`);
  return value;
}

function readParams(): Params {
  const divisor = int("ECS_VERIFY_PROVINCE_DIVISOR", 1);
  return {
    provinces: Math.floor(baseParams.provinces / divisor),
    sea: Math.floor(baseParams.sea / divisor),
    states: Math.floor(baseParams.states / divisor),
    countries: int("ECS_VERIFY_COUNTRIES", baseParams.countries),
    equipment: int("ECS_VERIFY_EQUIPMENT", baseParams.equipment),
    battalions: int("ECS_VERIFY_BATTALIONS", baseParams.battalions),
    support: int("ECS_VERIFY_SUPPORT", baseParams.support),
    divisions: int("ECS_VERIFY_DIVISIONS", baseParams.divisions),
    activeTwentieths: int("ECS_VERIFY_ACTIVE", baseParams.activeTwentieths),
    seed: int("ECS_VERIFY_SEED", baseParams.seed),
  };
}

interface Summary {
  readonly samples: number;
  readonly median: number;
  readonly p90: number;
  readonly p99: number;
  readonly max: number;
  readonly mean: number;
}

function summarize(values: readonly number[]): Summary {
  const sorted = Float64Array.from(values).sort();
  const n = sorted.length;
  if (n === 0) return { samples: 0, median: 0, p90: 0, p99: 0, max: 0, mean: 0 };
  // Nearest rank: the smallest value with at least q of the samples at or below it.
  const at = (q: number): number => sorted[Math.min(n - 1, Math.ceil(q * n) - 1)];
  let sum = 0;
  for (const value of sorted) sum += value;
  const round = (value: number): number => Math.round(value * 10_000) / 10_000;
  return { samples: n, median: round(at(0.5)), p90: round(at(0.9)), p99: round(at(0.99)), max: round(sorted[n - 1]), mean: round(sum / n) };
}

v8.setFlagsFromString("--expose-gc");
const collect = vm.runInNewContext("gc") as () => void;

function settledHeap(): number {
  collect();
  collect();
  return process.memoryUsage().heapUsed;
}


interface Runner {
  /** Advances one Tick and returns the milliseconds until its state is readable. */
  step(): Promise<number>;
  live(): number;
  save(): Uint8Array;
  dispose(): void;
}

function makeRunner(impl: string, params: Params): Runner {
  if (impl === "r0") {
    const r0 = createR0(params);
    return {
      step() {
        const before = performance.now();
        r0.tick();
        return Promise.resolve(performance.now() - before);
      },
      live: () => r0.stores[META][M_LIVE],
      save: () => r0.save(),
      dispose() {},
    };
  }
  if (impl !== "r1") throw new Error("ECS_VERIFY_IMPL must be r0 or r1");
  const r1: R1 = createR1(params, {
    strategy: (process.env.ECS_VERIFY_STRATEGY ?? "array") as Strategy,
    flush: (process.env.ECS_VERIFY_FLUSH ?? "auto") as FlushMode,
    autoDivisor: int("ECS_VERIFY_AUTO_DIVISOR", 8),
    journal: process.env.ECS_VERIFY_JOURNAL === "1",
    held: (process.env.ECS_VERIFY_HELD ?? "flat") as HeldLayout,
  });
  return {
    async step() {
      if (await r1.tick() === undefined) throw new Error("The Tick was refused");
      return r1.lastLatency;
    },
    live: () => r1.read().stores[META][M_LIVE],
    save() {
      const frame = r1.read();
      return saveFull(params, frame.stores, frame.stockRow);
    },
    dispose: () => r1.dispose(),
  };
}

function describeRun(impl: string, params: Params): Record<string, unknown> {
  return {
    impl,
    strategy: impl === "r1" ? process.env.ECS_VERIFY_STRATEGY ?? "array" : undefined,
    flush: impl === "r1" ? process.env.ECS_VERIFY_FLUSH ?? "auto" : undefined,
    autoDivisor: impl === "r1" ? int("ECS_VERIFY_AUTO_DIVISOR", 8) : undefined,
    journal: impl === "r1" ? process.env.ECS_VERIFY_JOURNAL === "1" : undefined,
    held: impl === "r1" ? process.env.ECS_VERIFY_HELD ?? "flat" : undefined,
    params,
    artifact: artifact(),
    environment: {
      node: process.version,
      nodeEnv: process.env.NODE_ENV,
      cpu: os.cpus()[0]?.model,
      logicalCpus: os.cpus().length,
      memoryMiB: Math.round(os.totalmem() / 1_048_576),
      os: `${os.type()} ${os.release()}`,
    },
  };
}

// B1: Tick latency over a short run. The heavy Tick of each day is also reported apart.
it.runIf(mode === "latency")("measures Tick latency", async () => {
  if (process.env.NODE_ENV !== "production") throw new Error("Run with NODE_ENV=production");
  const impl = process.env.ECS_VERIFY_IMPL ?? "r0";
  const params = readParams();
  const warmup = int("ECS_VERIFY_WARMUP", 240);
  const measured = int("ECS_VERIFY_TICKS", 1200);
  const withSave = process.env.ECS_VERIFY_SAVE === "1";
  const runner = makeRunner(impl, params);
  try {
    for (let t = 1; t <= warmup; t += 1) await runner.step();
    const all: number[] = [];
    const light: number[] = [];
    const heavy: number[] = [];
    const saves: number[] = [];
    let saveBytes = 0;
    let liveSum = 0;
    collect();
    for (let t = warmup + 1; t <= warmup + measured; t += 1) {
      const elapsed = await runner.step();
      all.push(elapsed);
      (t % DAY === 0 ? heavy : light).push(elapsed);
      liveSum += runner.live();
      // The automatic save runs after every other System of the day. Its time is reported apart (B4).
      if (withSave && t % DAY === 0) {
        const before = performance.now();
        saveBytes = runner.save().length;
        saves.push(performance.now() - before);
      }
    }
    console.log("ECS_VERIFY_RESULT", JSON.stringify({
      kind: "latency",
      ...describeRun(impl, params),
      warmupTicks: warmup,
      measuredTicks: measured,
      all: summarize(all),
      light: summarize(light),
      heavy: summarize(heavy),
      save: withSave ? { ...summarize(saves), bytes: saveBytes } : undefined,
      liveMean: Math.round(liveSum / measured),
      heapAfterMiB: Math.round(settledHeap() / 1_048_576 * 10) / 10,
    }));
  } finally {
    runner.dispose();
  }
}, 3_600_000);

// B2: a long run. Each window reports its latency and the heap that remains after a collection.
it.runIf(mode === "long")("measures a long run in windows", async () => {
  if (process.env.NODE_ENV !== "production") throw new Error("Run with NODE_ENV=production");
  const impl = process.env.ECS_VERIFY_IMPL ?? "r0";
  const params = readParams();
  const total = int("ECS_VERIFY_TICKS", 113_965);
  const windowSize = int("ECS_VERIFY_WINDOW", 5000);
  const runner = makeRunner(impl, params);
  const started = performance.now();
  try {
    console.log("ECS_VERIFY_LONG", JSON.stringify({ kind: "long", ...describeRun(impl, params), totalTicks: total, windowSize }));
    let samples: number[] = [];
    let liveSum = 0;
    for (let t = 1; t <= total; t += 1) {
      samples.push(await runner.step());
      liveSum += runner.live();
      if (t % windowSize === 0 || t === total) {
        // The collection runs between windows, outside any measured Tick.
        const heap = settledHeap();
        console.log("ECS_VERIFY_WINDOW", JSON.stringify({
          endTick: t,
          ...summarize(samples),
          liveMean: Math.round(liveSum / samples.length),
          heapMiB: Math.round(heap / 1_048_576 * 100) / 100,
          rssMiB: Math.round(process.memoryUsage().rss / 1_048_576),
          elapsedSeconds: Math.round((performance.now() - started) / 1000),
        }));
        samples = [];
        liveSum = 0;
      }
    }
  } finally {
    runner.dispose();
  }
}, 86_400_000);

// Allocation per Tick, sampled. Not timed.
it.runIf(mode === "allocation")("samples allocation", async () => {
  if (process.env.NODE_ENV !== "production") throw new Error("Run with NODE_ENV=production");
  const impl = process.env.ECS_VERIFY_IMPL ?? "r0";
  const params = readParams();
  const warmup = int("ECS_VERIFY_WARMUP", 240);
  const measured = int("ECS_VERIFY_TICKS", 240);
  const runner = makeRunner(impl, params);
  const session = new Session();
  try {
    for (let t = 0; t < warmup; t += 1) await runner.step();
    session.connect();
    await session.post("HeapProfiler.startSampling", {
      samplingInterval: 32_768,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    for (let t = 0; t < measured; t += 1) await runner.step();
    const { profile } = await session.post("HeapProfiler.stopSampling");
    let bytes = 0;
    const stack = [profile.head];
    for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
      bytes += node.selfSize;
      stack.push(...node.children);
    }
    console.log("ECS_VERIFY_RESULT", JSON.stringify({
      kind: "allocation",
      ...describeRun(impl, params),
      warmupTicks: warmup,
      measuredTicks: measured,
      sampledBytesPerTick: Math.round(bytes / measured),
    }));
  } finally {
    session.disconnect();
    runner.dispose();
  }
}, 3_600_000);

// Where the time goes: a sampled CPU profile, summed by function. Not a latency measurement.
it.runIf(mode === "cpu")("profiles CPU time by function", async () => {
  if (process.env.NODE_ENV !== "production") throw new Error("Run with NODE_ENV=production");
  const impl = process.env.ECS_VERIFY_IMPL ?? "r0";
  const params = readParams();
  const warmup = int("ECS_VERIFY_WARMUP", 240);
  const measured = int("ECS_VERIFY_TICKS", 240);
  const runner = makeRunner(impl, params);
  const session = new Session();
  try {
    for (let t = 0; t < warmup; t += 1) await runner.step();
    session.connect();
    await session.post("Profiler.enable");
    await session.post("Profiler.setSamplingInterval", { interval: 200 });
    await session.post("Profiler.start");
    for (let t = 0; t < measured; t += 1) await runner.step();
    const { profile } = await session.post("Profiler.stop");
    const self = new Map<number, number>();
    const deltas = profile.timeDeltas ?? [];
    (profile.samples ?? []).forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (deltas[i] ?? 0)));
    const byFunction = new Map<string, number>();
    let total = 0;
    for (const node of profile.nodes) {
      const micros = self.get(node.id) ?? 0;
      total += micros;
      const { functionName, url, lineNumber } = node.callFrame;
      const key = `${functionName || "(anonymous)"} ${url.replace(/^.*\//, "")}:${lineNumber + 1}`;
      byFunction.set(key, (byFunction.get(key) ?? 0) + micros);
    }
    const top = [...byFunction].sort((a, b) => b[1] - a[1]).slice(0, 25)
      .map(([name, micros]) => ({ name, msPerTick: Math.round(micros / measured) / 1000 }));
    console.log("ECS_VERIFY_RESULT", JSON.stringify({
      kind: "cpu", ...describeRun(impl, params), warmupTicks: warmup, measuredTicks: measured,
      totalMsPerTick: Math.round(total / measured) / 1000, top,
    }));
  } finally {
    session.disconnect();
    runner.dispose();
  }
}, 3_600_000);
