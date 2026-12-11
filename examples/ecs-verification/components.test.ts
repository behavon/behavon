// Component measurements of the verification workload. Each runs only when ECS_VERIFY selects it.
//   profile   — what each Tick changes in each store (counts only, nothing is timed)
//   storecost — the cost of the two existing ways to write a store, on the changes the workload makes
//   queries   — the lookups of the workload with and without an index kept by user code
//   pages     — a flat province column against a paged one
import Behavon, { type ArrayStateDirty, type Model, type Signal } from "behavon";
import { it } from "vitest";
import { artifact } from "./artifact";
import { createR0 } from "./r0";
import { createR1 } from "./r1";
import {
  D_ALIVE, D_COUNTRY, D_ETA, D_GNEXT, D_PROV, DAY, META, MOV_DENSE, M_MOV, P_GHEAD, P_OWNER, STORE_COUNT,
  atWar, baseParams, storeNames, type Column, type Params,
} from "./world";

const mode = process.env.ECS_VERIFY;

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} must be a nonnegative integer`);
  return value;
}

function readParams(): Params {
  return {
    ...baseParams,
    divisions: int("ECS_VERIFY_DIVISIONS", baseParams.divisions),
    activeTwentieths: int("ECS_VERIFY_ACTIVE", baseParams.activeTwentieths),
  };
}


const round = (value: number): number => Math.round(value * 10_000) / 10_000;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = Float64Array.from(values).sort();
  return round(sorted[Math.floor((sorted.length - 1) / 2)]);
}

function mean(values: readonly number[]): number {
  let sum = 0;
  for (const value of values) sum += value;
  return values.length === 0 ? 0 : round(sum / values.length);
}

/** Number of runs of consecutive indices in an ascending list. */
function runsOf(indices: ArrayLike<number>): number {
  let runs = 0;
  for (let i = 0; i < indices.length; i += 1) if (i === 0 || indices[i] !== indices[i - 1] + 1) runs += 1;
  return runs;
}

// V2 step 1: the change profile. Light Ticks and the heavy Tick of each day are reported apart.
it.runIf(mode === "profile")("records what each Tick changes in each store", async () => {
  const params = readParams();
  const warmup = int("ECS_VERIFY_WARMUP", 240);
  const measured = int("ECS_VERIFY_TICKS", 240);
  const changed = new Map<number, number>();
  const runs = new Map<number, number>();
  const r1 = createR1(params, {
    countWrites: true,
    onDirty(store, indices) {
      changed.set(store, indices.length);
      runs.set(store, runsOf(indices));
    },
  });
  try {
    for (let t = 1; t <= warmup; t += 1) await r1.tick();
    const kinds = ["light", "heavy"] as const;
    const sums = kinds.map(() => ({
      ticks: 0,
      changed: new Float64Array(STORE_COUNT),
      runs: new Float64Array(STORE_COUNT),
      writes: new Float64Array(STORE_COUNT),
      repeated: new Float64Array(STORE_COUNT),
      cancelled: new Float64Array(STORE_COUNT),
    }));
    for (let t = warmup + 1; t <= warmup + measured; t += 1) {
      changed.clear();
      runs.clear();
      await r1.tick();
      const { writes, distinct } = r1.writeCounts();
      const sum = sums[t % DAY === 0 ? 1 : 0];
      sum.ticks += 1;
      for (let store = 0; store < STORE_COUNT; store += 1) {
        const count = changed.get(store) ?? 0;
        sum.changed[store] += count;
        sum.runs[store] += runs.get(store) ?? 0;
        sum.writes[store] += writes[store];
        // Writes beyond the first to one index, and indices written back to their previous value.
        sum.repeated[store] += writes[store] - distinct[store];
        sum.cancelled[store] += distinct[store] - count;
      }
    }
    const lengths = r1.read().stores.map((column) => column.length);
    const table = (kind: number): unknown[] => {
      const sum = sums[kind];
      const rows: unknown[] = [];
      for (let store = 0; store < STORE_COUNT; store += 1) {
        if (sum.writes[store] === 0) continue;
        rows.push({
          store: storeNames[store],
          length: lengths[store],
          changed: round(sum.changed[store] / sum.ticks),
          runs: round(sum.runs[store] / sum.ticks),
          writes: round(sum.writes[store] / sum.ticks),
          repeated: round(sum.repeated[store] / sum.ticks),
          cancelled: round(sum.cancelled[store] / sum.ticks),
        });
      }
      return rows;
    };
    console.log("ECS_VERIFY_RESULT", JSON.stringify({
      kind: "profile", params, warmupTicks: warmup, measuredTicks: measured,
      lightTicks: sums[0].ticks, heavyTicks: sums[1].ticks, light: table(0), heavy: table(1),
    }));
  } finally {
    r1.dispose();
  }
}, 3_600_000);

interface StorePort {
  writeIndices: Signal<[indices: ArrayLike<number>, values: Column]>;
  writeRoot: Signal<[column: Column]>;
}

const storePort = Behavon.createPort<StorePort>({ writeIndices: Behavon.SignalType(), writeRoot: Behavon.SignalType() });

interface StoreInput {
  readonly initial: Column;
  confirmed(dirty: ArrayStateDirty): void;
}

/** One store alone: a typed column in a useArrayState. */
const StoreModel: Model<StoreInput, undefined, StorePort> = ({ initial, confirmed }) => {
  const [column, setAt, dirty] = Behavon.useArrayState<Int32Array | Float64Array>(() => initial.slice());
  Behavon.useEffect(() => confirmed(dirty), [column, confirmed, dirty]);
  const writeIndices = Behavon.useCallback((indices: ArrayLike<number>, values: Column) => {
    for (let k = 0; k < indices.length; k += 1) setAt([indices[k]], values[indices[k]]);
  }, [setAt]);
  const writeRoot = Behavon.useCallback((next: Column) => setAt([], next), [setAt]);
  Behavon.useSignal(storePort, "writeIndices", writeIndices);
  Behavon.useSignal(storePort, "writeRoot", writeRoot);
  Behavon.useExport(storePort, "writeIndices");
  Behavon.useExport(storePort, "writeRoot");
  return undefined;
};

// V2 step 2: individual setAt and root replacement on the same input, split into the call,
// the copy made by the caller, the confirmation (Behavon's own copy and comparison), and the dirty query.
it.runIf(mode === "storecost")("measures the two existing ways to write each store", async () => {
  const params = readParams();
  const warmup = int("ECS_VERIFY_WARMUP", 240);
  const measured = int("ECS_VERIFY_TICKS", 48);
  const perTick: Map<number, Int32Array>[] = [];
  let current = new Map<number, Int32Array>();
  const r1 = createR1(params, { onDirty: (store, indices) => { current.set(store, Int32Array.from(indices)); } });
  const frames = [];
  try {
    for (let t = 1; t <= warmup; t += 1) await r1.tick();
    frames.push(r1.read());
    for (let t = 0; t < measured; t += 1) {
      current = new Map();
      frames.push((await r1.tick())!);
      perTick.push(current);
    }
  } finally {
    r1.dispose();
  }

  const rows: unknown[] = [];
  for (let store = 0; store < STORE_COUNT; store += 1) {
    if (!perTick.some((tick) => (tick.get(store)?.length ?? 0) > 0)) continue;
    const result: Record<string, unknown> = { store: storeNames[store], length: frames[0].stores[store].length };
    const counts: number[] = [];
    // Two passes in opposite order, so neither way always runs on a colder process.
    const samples: Record<string, number[]> = {
      "index.call": [], "index.confirm": [], "index.query": [],
      "root.copy": [], "root.call": [], "root.confirm": [], "root.query": [],
    };
    for (const order of [["index", "root"], ["root", "index"]] as const) {
      for (const way of order) {
        let confirmedAt = 0;
        let lastDirty: ArrayStateDirty | undefined;
        const model = Behavon.createModel(StoreModel, {
          initial: frames[0].stores[store],
          confirmed(dirty) {
            confirmedAt = performance.now();
            lastDirty = dirty;
          },
        });
        try {
          for (let t = 0; t < measured; t += 1) {
            const indices = perTick[t].get(store);
            if (indices === undefined || indices.length === 0) continue;
            const column = frames[t + 1].stores[store];
            if (way === "index" && order[0] === "index") counts.push(indices.length);
            const started = performance.now();
            let copied = started;
            if (way === "index") {
              model.writeIndices(indices, column);
            } else {
              const next = column.slice();
              copied = performance.now();
              model.writeRoot(next);
            }
            const called = performance.now();
            await Promise.resolve();
            if (confirmedAt < called) await new Promise<void>((resolve) => { setImmediate(resolve); });
            if (confirmedAt < called || lastDirty === undefined) throw new Error("The store was not confirmed");
            const beforeQuery = performance.now();
            const reported = lastDirty.indices().length;
            const afterQuery = performance.now();
            if (reported !== indices.length) throw new Error(`${storeNames[store]}: ${reported} dirty, expected ${indices.length}`);
            if (way === "root") samples["root.copy"].push(copied - started);
            samples[`${way}.call`].push(called - copied);
            samples[`${way}.confirm`].push(confirmedAt - called);
            samples[`${way}.query`].push(afterQuery - beforeQuery);
          }
        } finally {
          model.dispose();
        }
      }
    }
    result.meanChanged = mean(counts);
    for (const [name, values] of Object.entries(samples)) result[name] = median(values);
    result.indexTotal = round((result["index.call"] as number) + (result["index.confirm"] as number));
    result.rootTotal = round((result["root.copy"] as number) + (result["root.call"] as number) + (result["root.confirm"] as number));
    rows.push(result);
  }
  console.log("ECS_VERIFY_RESULT", JSON.stringify({
    kind: "storecost", params, artifact: artifact(), warmupTicks: warmup, replayedTicks: measured, unit: "ms, median per write", rows,
  }));
}, 3_600_000);

// V3: the same answers with and without an index kept by user code.
it.runIf(mode === "queries")("measures lookups with and without an index", () => {
  const params = readParams();
  const r0 = createR0(params);
  for (let t = 0; t < int("ECS_VERIFY_WARMUP", 240); t += 1) r0.tick();
  const s = r0.stores;
  const w = r0.world;
  const cap = params.divisions;
  const repeats = int("ECS_VERIFY_REPEATS", 20);
  const time = (body: () => number): { ms: number; answer: number } => {
    let answer = 0;
    const samples: number[] = [];
    for (let i = 0; i < repeats; i += 1) {
      const started = performance.now();
      answer = body();
      samples.push(performance.now() - started);
    }
    return { ms: median(samples), answer };
  };
  const rows: unknown[] = [];
  const compare = (query: string, variants: Record<string, () => number>): void => {
    const row: Record<string, unknown> = { query };
    let expected: number | undefined;
    for (const [name, body] of Object.entries(variants)) {
      const { ms, answer } = time(body);
      if (expected === undefined) expected = answer;
      else if (answer !== expected) throw new Error(`${query}: ${name} answered ${answer}, expected ${expected}`);
      row[name] = ms;
    }
    row.answer = expected;
    rows.push(row);
  };

  // Province -> garrison: how many hostile divisions stand in each land province.
  const hostileInProvince = (province: number, d: number): number =>
    atWar(w, s[P_OWNER][province], s[D_COUNTRY][d]) ? 1 : 0;
  compare("province -> garrison (all land provinces once)", {
    reverseIndex() {
      let total = 0;
      for (let q = params.sea; q < params.provinces; q += 1) {
        for (let d = s[P_GHEAD][q]; d >= 0; d = s[D_GNEXT][d]) total += hostileInProvince(q, d);
      }
      return total;
    },
    // No stored index: one pass over the divisions per Tick groups them by province.
    regroupEachTick() {
      const head = new Int32Array(params.provinces).fill(-1);
      const next = new Int32Array(cap);
      for (let d = 0; d < cap; d += 1) {
        if (s[D_ALIVE][d] === 1) {
          next[d] = head[s[D_PROV][d]];
          head[s[D_PROV][d]] = d;
        }
      }
      let total = 0;
      for (let q = params.sea; q < params.provinces; q += 1) {
        for (let d = head[q]; d >= 0; d = next[d]) total += hostileInProvince(q, d);
      }
      return total;
    },
  });
  // The same lookup for a few provinces only, as a consumer or one System asks it.
  const few = Array.from({ length: 64 }, (_, i) => params.sea + Math.floor(i * (params.provinces - params.sea) / 64));
  compare("province -> garrison (64 provinces)", {
    reverseIndex() {
      let total = 0;
      for (const q of few) for (let d = s[P_GHEAD][q]; d >= 0; d = s[D_GNEXT][d]) total += 1;
      return total;
    },
    scanAllDivisions() {
      let total = 0;
      for (const q of few) for (let d = 0; d < cap; d += 1) if (s[D_ALIVE][d] === 1 && s[D_PROV][d] === q) total += 1;
      return total;
    },
  });
  compare("divisions with a move order", {
    sparseSetDense() {
      let total = 0;
      for (let i = 0, n = s[META][M_MOV]; i < n; i += 1) total += s[D_ETA][s[MOV_DENSE][i]];
      return total;
    },
    scanAllSlots() {
      let total = 0;
      for (let d = 0; d < cap; d += 1) if (s[D_ALIVE][d] === 1 && s[D_ETA][d] > 0) total += s[D_ETA][d];
      return total;
    },
  });
  const denseRow = new Int32Array(params.countries).fill(-1);
  for (const [country, row] of r0.stockRow) denseRow[country] = row;
  compare("division -> stock row of its country (all divisions)", {
    map() {
      let total = 0;
      for (let d = 0; d < cap; d += 1) if (s[D_ALIVE][d] === 1) total += r0.stockRow.get(s[D_COUNTRY][d]) ?? 0;
      return total;
    },
    denseColumn() {
      let total = 0;
      for (let d = 0; d < cap; d += 1) if (s[D_ALIVE][d] === 1) total += denseRow[s[D_COUNTRY][d]];
      return total;
    },
  });
  const C = params.countries;
  const warSet = new Set<number>();
  for (let a = 0; a < C; a += 1) for (let b = 0; b < C; b += 1) if (atWar(w, a, b)) warSet.add(a * C + b);
  compare("is country A at war with country B (all pairs)", {
    bitSet() {
      let total = 0;
      for (let a = 0; a < C; a += 1) for (let b = 0; b < C; b += 1) if (atWar(w, a, b)) total += 1;
      return total;
    },
    keySet() {
      let total = 0;
      for (let a = 0; a < C; a += 1) for (let b = 0; b < C; b += 1) if (warSet.has(a * C + b)) total += 1;
      return total;
    },
  });
  console.log("ECS_VERIFY_RESULT", JSON.stringify({ kind: "queries", params, repeats, unit: "ms, median", rows }));
}, 3_600_000);

interface PagePort {
  write: Signal<[indices: ArrayLike<number>, value: number]>;
}

const pagePort = Behavon.createPort<PagePort>({ write: Behavon.SignalType() });
const PAGE = 256;

interface PageInput {
  readonly length: number;
  readonly paged: boolean;
  confirmed(dirtyUnits: number): void;
}

/** A province column as one flat typed array, or as pages of 256 inside an ordinary array. */
const PageModel: Model<PageInput, undefined, PagePort> = ({ length, paged, confirmed }) => {
  const [flat, setFlat, flatDirty] = Behavon.useArrayState<Int32Array>(() => new Int32Array(paged ? 0 : length));
  const [pages, setPage, pagesDirty] = Behavon.useArrayState<Int32Array[]>(() =>
    Array.from({ length: paged ? Math.ceil(length / PAGE) : 0 }, () => new Int32Array(PAGE)));
  Behavon.useEffect(() => {
    // The unit a consumer or an incremental save works on: changed cells, or changed pages.
    confirmed(paged ? pagesDirty.indices().length : flatDirty.indices().length);
  }, [confirmed, flat, flatDirty, paged, pages, pagesDirty]);
  const write = Behavon.useCallback((indices: ArrayLike<number>, value: number) => {
    for (let k = 0; k < indices.length; k += 1) {
      const index = indices[k];
      if (paged) setPage([Math.floor(index / PAGE), index % PAGE], value);
      else setFlat([index], value);
    }
  }, [paged, setFlat, setPage]);
  Behavon.useSignal(pagePort, "write", write);
  Behavon.useExport(pagePort, "write");
  return undefined;
};

// V3 page store: the province owner column, with the number of ownership changes one Tick makes.
it.runIf(mode === "pages")("measures a flat province column against a paged one", async () => {
  const length = baseParams.provinces;
  const ticks = int("ECS_VERIFY_TICKS", 400);
  const rows: unknown[] = [];
  for (const changes of [1, 16, 360, 4000]) {
    const row: Record<string, unknown> = { changesPerTick: changes };
    for (const paged of [false, true]) {
      let confirmedAt = 0;
      let units = 0;
      const model = Behavon.createModel(PageModel, {
        length,
        paged,
        confirmed(dirtyUnits) {
          confirmedAt = performance.now();
          units = dirtyUnits;
        },
      });
      try {
        let seed = 12345;
        const samples: number[] = [];
        const indices = new Int32Array(changes);
        for (let t = 1; t <= ticks; t += 1) {
          for (let k = 0; k < changes; k += 1) {
            seed = (Math.imul(seed, 1103515245) + 12345) | 0;
            indices[k] = (seed >>> 0) % length;
          }
          const started = performance.now();
          model.write(indices, t);
          await Promise.resolve();
          if (confirmedAt < started) await new Promise<void>((resolve) => { setImmediate(resolve); });
          if (confirmedAt < started) throw new Error("The column was not confirmed");
          if (t > 40) samples.push(confirmedAt - started);
        }
        row[paged ? "pagedMs" : "flatMs"] = median(samples);
        row[paged ? "dirtyPages" : "dirtyCells"] = units;
      } finally {
        model.dispose();
      }
    }
    rows.push(row);
  }
  console.log("ECS_VERIFY_RESULT", JSON.stringify({
    kind: "pages", artifact: artifact(), length, pageSize: PAGE, measuredTicks: ticks - 40, unit: "ms, median, call to confirmation", rows,
  }));
}, 3_600_000);
