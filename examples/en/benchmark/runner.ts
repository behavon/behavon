import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";
import { distribution, repeatOptions } from "./statistics";
import { createBehavon } from "./behavon-impl";
import { mountCards } from "./react-e2e";
import { createRedux } from "./rtk-impl";
import { createZustand } from "./zustand-impl";
import {
  flushMicrotasks, scenarios, sensorReading, variants, yieldToPaint,
  type BenchmarkProgress, type CaseId, type Factory, type LibraryName, type LoadPreset,
  type Measurement, type ScenarioId, type ScenarioResult, type Variant,
} from "./types";

export interface BenchmarkConfig {
  readonly pureOperations: number;
  readonly highFreqOperations: number;
  readonly isolatedPanels: number;
  readonly isolatedOperations: number;
  readonly fanoutPanels: number;
  readonly fanoutOperations: number;
  readonly arrayRows: number;
  readonly arrayOperations: number;
  readonly txOperations: number;
  readonly reactCards: number;
  readonly reactOperations: number;
  readonly yieldEvery: number;
}

export const LOAD_PRESETS: Readonly<Record<LoadPreset, BenchmarkConfig>> = {
  normal: {
    pureOperations: 2_000,
    highFreqOperations: 2_000,
    isolatedPanels: 50,
    isolatedOperations: 1_000,
    fanoutPanels: 500,
    fanoutOperations: 500,
    arrayRows: 1_000,
    arrayOperations: 300,
    txOperations: 500,
    reactCards: 100,
    reactOperations: 50,
    yieldEvery: 100,
  },
  heavy: {
    pureOperations: 10_000,
    highFreqOperations: 10_000,
    isolatedPanels: 100,
    isolatedOperations: 5_000,
    fanoutPanels: 2_000,
    fanoutOperations: 1_000,
    arrayRows: 2_000,
    arrayOperations: 500,
    txOperations: 1_000,
    reactCards: 200,
    reactOperations: 100,
    yieldEvery: 250,
  },
  extreme: {
    pureOperations: 30_000,
    highFreqOperations: 30_000,
    isolatedPanels: 200,
    isolatedOperations: 15_000,
    fanoutPanels: 4_000,
    fanoutOperations: 2_000,
    arrayRows: 4_000,
    arrayOperations: 1_000,
    txOperations: 3_000,
    reactCards: 400,
    reactOperations: 200,
    yieldEvery: 500,
  },
};

export const DEFAULT_CONFIG: BenchmarkConfig = LOAD_PRESETS.heavy;


const competitors: readonly [LibraryName, Factory][] = [
  ["Behavon", createBehavon], ["Zustand", createZustand], ["Redux Toolkit", createRedux],
];

export function dimensions(config: BenchmarkConfig, id: ScenarioId): [number, number] {
  switch (id) {
    case "pure-updates": return [config.pureOperations, 1];
    case "high-freq-boundary": return [config.highFreqOperations, 10];
    case "isolated-concerns": return [config.isolatedOperations, config.isolatedPanels];
    case "subscriber-fanout": return [config.fanoutOperations, config.fanoutPanels];
    case "incremental-array": return [config.arrayOperations, config.arrayRows];
    case "atomic-transaction": return [config.txOperations, 2];
    case "react-e2e": return [config.reactOperations, config.reactCards];
  }
}

// Independent reference calculations, once per case and outside the timed region.
function reference(id: ScenarioId, v: Variant, n: number, size: number) {
  let checksum = n;
  let notifications = n;
  if (id === "pure-updates") {
    let sum = 0;
    for (let i = 1; i <= n; i++) {
      sum += 1 + i % 17;
    }
    checksum = sum + Math.round(sum / n * 100) + (v === "C" ? Math.min(n + 1, 17) : 0);
    notifications = 0;
  } else if (id === "high-freq-boundary") {
    const scale = 1;
    checksum = 20;
    notifications = 0;
    const window: number[] = [];
    for (let i = 1; i <= n; i++) {
      window.push(sensorReading(i));
      if (window.length > 10) window.shift();
      const display = Math.round(window.reduce((a, b) => a + b, 0) / window.length * scale) / scale;
      if (v !== "B" && display !== checksum) notifications++;
      if (v === "C" && (display >= 23) !== (checksum >= 23)) notifications++;
      checksum = display;
    }
  } else if (id === "isolated-concerns" && v === "B") {
    notifications = 0;
  } else if (id === "subscriber-fanout" && v === "A") {
    const width = Math.min(size, 8);
    notifications = Math.floor(n / width) * size;
    for (let k = 0; k < n % width; k++) notifications += Math.ceil((size - k) / width);
  } else if (id === "incremental-array") {
    // The (row, col) pair repeats after lcm(rows, 10) edits.
    let a = size, b = 10;
    while (b) [a, b] = [b, a % b];
    const period = size * 10 / a;
    if (v === "A") {
      // Reconstruct the last write to each cell of each touched row without copying the grid.
      let peaks = size;
      for (let row = 0; row < Math.min(n, size); row++) {
        let peak = 1;
        for (let j = row + Math.floor((n - 1 - row) / size) * size; j >= Math.max(0, n - period); j -= size) {
          peak = Math.max(peak, j % 19 + 2);
        }
        peaks += peak - 1;
      }
      return { checksum: peaks, notifications: 0 };
    }
    checksum = size * 10;
    for (let i = Math.max(0, n - period); i < n; i++) checksum += i % 19 + 1;
    notifications = v === "C" ? (period % 19 === 0 ? Math.min(n, period) : n) : 0;
  } else if (id === "atomic-transaction") {
    let balance = 10_000;
    notifications = 0;
    for (let i = 1; i <= n; i++) {
      if (i % 5 === 0) continue;
      balance += i % 2 ? -1 : 1;
      notifications += 2;
    }
    checksum = balance * 100_000 + 20_000 - balance;
  } else if (id === "react-e2e") notifications = 0;
  return { checksum, notifications };
}

type Progress = (progress: BenchmarkProgress) => void;
export async function runBenchmarkScenario(
  scenario: ScenarioId, variant: Variant, config: Partial<BenchmarkConfig> = {}, progress?: Progress,
  round = 0,
): Promise<ScenarioResult> {
  const settings = { ...DEFAULT_CONFIG, ...config };
  const [operations, size] = dimensions(settings, scenario);
  const id: CaseId = `${scenario}/${variant}`;
  const expected = reference(scenario, variant, operations, size);
  const measurements: Measurement[] = [];
  const react = scenario === "react-e2e";
  const every = react ? Math.min(25, settings.yieldEvery) : settings.yieldEvery;

  for (let index = 0; index < competitors.length; index++) {
    const [library, factory] = competitors[(index + variants.indexOf(variant) + round) % competitors.length];
    async function measure(count: number, warm: boolean) {
      const metrics: Measurement = { library, totalMs: 0, perOpUs: 0, checksum: NaN,
        notifications: 0, checks: 0, unrelated: 0, glitches: 0, renders: 0, rows: 0,
        accepted: 0, rejected: 0, rawSuccess: 0, rawFailure: 0, audit: 0, wrong: 0, setupMs: 0, valid: false };
      const chunks: number[] = [];
      const setup = performance.now();
      const driver = (react ? mountCards : factory)({ scenario, variant, size, operations: count, metrics });
      try {
        await flushMicrotasks();
        let start = performance.now();
        metrics.setupMs = start - setup;
        for (let i = 1; i <= count; i++) {
          driver.step(i);
          if (driver.deferred && scenario !== "pure-updates" && scenario !== "incremental-array") {
            await flushMicrotasks();
          }
          if (!warm && every > 0 && i % every === 0 && i < count) {
            if (driver.deferred && (scenario === "pure-updates" || scenario === "incremental-array")) {
              await flushMicrotasks();
            }
            const elapsed = performance.now() - start;
            metrics.totalMs += elapsed;
            chunks.push(elapsed);
            progress?.({ id, library, completed: i, total: count });
            await yieldToPaint();
            start = performance.now();
          }
        }
        if (driver.deferred) await flushMicrotasks();
        driver.finish?.();
        const elapsed = performance.now() - start;
        metrics.totalMs += elapsed;
        if (!warm) {
          // A short tail contributes to throughput only.
          if (every <= 0 || count <= every || count % every === 0) chunks.push(elapsed);
          metrics.chunkMs = chunks;
        }
        metrics.perOpUs = metrics.totalMs * 1000 / count;
        metrics.checksum = driver.read();
        if (id === "atomic-transaction/A") {
          metrics.rawConsistent = metrics.rawSuccess === 0 && metrics.rawFailure === 0;
        }
        metrics.valid = metrics.checksum === expected.checksum && metrics.notifications === expected.notifications
          && metrics.wrong === 0 && metrics.unrelated === 0 && metrics.glitches === 0
          && (!react || metrics.renders === count)
          && (scenario !== "atomic-transaction" || (metrics.rejected === Math.floor(count / 5)
            && metrics.accepted === count - metrics.rejected && (variant !== "C" || metrics.audit === metrics.accepted)));
        return metrics;
      } finally {
        driver.dispose?.();
      }
    }
    await measure(Math.min(20, operations), true);
    measurements.push(await measure(operations, false));
    progress?.({ id, library, completed: operations, total: operations });
    if (every > 0) await yieldToPaint();
  }
  measurements.sort((a,b) => competitors.findIndex(([name]) => name === a.library)
    - competitors.findIndex(([name]) => name === b.library));
  return { id, size, operations, measurements, repeats: 1 };
}

export async function runAllBenchmarks(
  config: Partial<BenchmarkConfig> = {}, progress?: Progress,
  only?: ScenarioId, variant?: Variant, repeats = 1,
  report?: (result: ScenarioResult) => void,
) {
  if (!repeatOptions.includes(repeats)) throw new RangeError("Unsupported repeat count");
  const results: ScenarioResult[] = [];
  for (const scenario of only ? [only] : scenarios) {
    if (scenario === "react-e2e" && typeof document === "undefined") continue;
    for (const v of variant ? [variant] : variants) {
      const samples: ScenarioResult[] = [];
      for (let round = 0; round < repeats; round++) {
        samples.push(await runBenchmarkScenario(scenario, v, config,
          p => progress?.({ ...p, round: round + 1 }), round));
      }
      const result: ScenarioResult = { ...samples[0], samples: samples.map(sample => sample.measurements) };
      result.repeats = repeats;
      result.measurements = result.measurements.map((_, i) => {
        const runs = samples.map(sample => sample.measurements[i]).sort((a,b) => a.totalMs - b.totalMs);
        return runs.find(run => !run.valid) ?? runs[Math.floor(repeats / 2)];
      });
      const interval = config.yieldEvery ?? DEFAULT_CONFIG.yieldEvery;
      const width = interval > 0 ? Math.min(interval, result.operations,
        scenario === "react-e2e" ? 25 : Infinity) : result.operations;
      result.distributions = Object.fromEntries(result.measurements.map((m,i) => [
        m.library, m.valid ? distribution(samples.flatMap(s => s.measurements[i].chunkMs ?? []), width) : undefined,
      ]));
      results.push(result);
      report?.(result);
    }
  }
  return results;
}

export interface BenchmarkViewState {
  running: boolean;
  complete: boolean;
  preset: LoadPreset;
  config: BenchmarkConfig;
  progress?: BenchmarkProgress;
  results: Partial<Record<CaseId, ScenarioResult>>;
  error?: string;
}

export interface BenchmarkControllerPort {
  view: SnapshotRootId<BenchmarkViewState>;
  setPreset: Signal<[preset: LoadPreset]>;
  run: Signal<[scenario?: ScenarioId, variant?: Variant, repeats?: number]>;
}

const controllerPort = Behavon.createPort<BenchmarkControllerPort>({
  view: Behavon.SnapshotType(),
  setPreset: Behavon.SignalType(),
  run: Behavon.SignalType(),
});

export const BenchmarkController: Model<Partial<BenchmarkConfig> | undefined, undefined, BenchmarkControllerPort> = (
  overrideConfig,
) => {
  const viewId = Behavon.useExport(controllerPort, "view");
  const [running, setRunning] = Behavon.useState(false);
  const [complete, setComplete] = Behavon.useState(false);
  const [error, setError] = Behavon.useState<string | undefined>(undefined);
  const [preset, setPresetState] = Behavon.useState<LoadPreset>("heavy");
  const [progress, setProgress] = Behavon.useState<BenchmarkProgress | undefined>(undefined);
  const [results, setResults] = Behavon.useState<BenchmarkViewState["results"]>({});
  const config = Behavon.useMemo<BenchmarkConfig>(
    () => ({ ...LOAD_PRESETS[preset], ...overrideConfig }),
    [overrideConfig, preset],
  );
  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(
    () => publish({ running, complete, preset, config, progress, results, error }),
    [complete, config, preset, progress, publish, results, running, error],
  );
  const setPreset = Behavon.useCallback((next: LoadPreset) => {
    setPresetState(next);
    setResults({});
  }, [setPresetState, setResults]);
  Behavon.useSignal(controllerPort, "setPreset", setPreset);
  Behavon.useExport(controllerPort, "setPreset");

  const run = Behavon.useCallback(async (scenario?: ScenarioId, variant?: Variant, repeats?: number) => {
    setRunning(true);
    setComplete(false);
    setResults(previous => {
      const next = { ...previous };
      for (const s of scenario ? [scenario] : scenarios)
        for (const v of variant ? [variant] : variants) delete next[`${s}/${v}`];
      return next;
    });
    setError(undefined);
    try {
      await runAllBenchmarks(config, p => setProgress(p), scenario, variant, repeats,
        result => setResults(previous => ({ ...previous, [result.id]: result })));
      setComplete(!scenario && !variant);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setProgress(undefined);
      setRunning(false);
    }
  }, [config, setProgress, setResults, setRunning, setError, setComplete]);
  Behavon.useSignal(controllerPort, "run", run);
  Behavon.useExport(controllerPort, "run");
  return undefined;
};
