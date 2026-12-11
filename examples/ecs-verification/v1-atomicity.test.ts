// V1: index-level atomicity across several arrays of one Model, with the public API only.
//   C1 — a consumer never reads a state in which only one store has advanced
//   C2 — a failure inside a Tick leaves every store at its previous value
//        (failure while the Systems calculate, and failure between two store writes)
//   C3 — dirty.indices() of each store holds exactly the indices that changed
// Each expectation below is what the implementation does today; a "false" is a reproduced failure.
import { setImmediate as nextTurn } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { digest, violations } from "./checks";
import { createR0 } from "./r0";
import { createR1, type Frame, type R1Options } from "./r1";
import { smallParams } from "./scales";
import {
  C_PROVCOUNT, D_ALIVE, FREE, HELD, P_GHEAD, STOCK, STORE_COUNT, SYS_COMBAT, SYS_FORM,
  SYS_OCCUPY, buildMap, storeNames, type Column,
} from "./world";

interface Case {
  readonly name: string;
  readonly options: R1Options;
  /** Stores stay at their previous values after a failure between two store writes. */
  readonly survivesWriteFailure: boolean;
  /** Where the per-index change record comes from. */
  readonly dirtySource: "dirty.indices()" | "the handler's own record";
  readonly dirtyUnit: "cell" | "division";
}

const cases: readonly Case[] = [
  { name: "held writes, array columns", options: { strategy: "array" }, survivesWriteFailure: false, dirtySource: "dirty.indices()", dirtyUnit: "cell" },
  { name: "held writes, array columns, index writes", options: { strategy: "array", flush: "index" }, survivesWriteFailure: false, dirtySource: "dirty.indices()", dirtyUnit: "cell" },
  { name: "held writes, array columns, equipment boxes", options: { strategy: "array", held: "boxes" }, survivesWriteFailure: false, dirtySource: "dirty.indices()", dirtyUnit: "cell" },
  { name: "one row per division", options: { strategy: "row" }, survivesWriteFailure: false, dirtySource: "dirty.indices()", dirtyUnit: "division" },
  { name: "label states in a transaction", options: { strategy: "label" }, survivesWriteFailure: true, dirtySource: "the handler's own record", dirtyUnit: "cell" },
  // Not one of the three workarounds in the plan: the handler writes the confirmed values back after a failed write.
  { name: "held writes with write-back, array columns", options: { strategy: "array", compensate: true }, survivesWriteFailure: true, dirtySource: "dirty.indices()", dirtyUnit: "cell" },
  { name: "held writes with write-back, equipment boxes", options: { strategy: "array", held: "boxes", compensate: true }, survivesWriteFailure: true, dirtySource: "dirty.indices()", dirtyUnit: "cell" },
  { name: "one row per division with write-back", options: { strategy: "row", compensate: true }, survivesWriteFailure: true, dirtySource: "dirty.indices()", dirtyUnit: "division" },
];

const map = buildMap(smallParams);
const slots = smallParams.battalions + smallParams.support;

function stateOf(frame: Frame): string {
  return digest(frame.stores, frame.stockRow);
}

// The four places of the workload where one change spans two stores. The failure is thrown
// before the second store is written, after the first one was.
const writeFailures: readonly (readonly [place: string, second: number])[] = [
  ["reinforcement: division equipment, then country stock", STOCK],
  ["arrival: division position, then garrison list head", P_GHEAD],
  ["occupation: province owner, then country province count", C_PROVCOUNT],
  ["destruction: division slot, then free stack", FREE],
];

describe.each(cases)("V1 $name", ({ options, survivesWriteFailure, dirtySource, dirtyUnit }) => {
  it("C1: every state a consumer can read is whole", async () => {
    const r1 = createR1(smallParams, options);
    try {
      for (let t = 1; t <= 24 * 20; t += 1) {
        const sent = r1.tick();
        // Between the call and the confirmation a consumer reads the previous Tick or the new one, never a mix.
        const between = r1.read();
        expect(between.tick === t - 1 || between.tick === t).toBe(true);
        expect(violations(smallParams, map, between.stores, between.stockRow)).toEqual([]);
        const frame = await sent;
        expect(frame?.tick).toBe(t);
        expect(r1.published).toBe(t);
        expect(violations(smallParams, map, frame!.stores, frame!.stockRow)).toEqual([]);
      }
    } finally {
      r1.dispose();
    }
  });

  it.each([
    ["combat, after movement changed positions", SYS_COMBAT, 7],
    ["occupation, after combat destroyed divisions", SYS_OCCUPY, 24 * 6 + 5],
    ["formation, after production and reinforcement", SYS_FORM, 24 * 3],
  ] as const)("C2: a failure before %s leaves every store unchanged", async (_place, system, failAt) => {
    const r0 = createR0(smallParams);
    const r1 = createR1(smallParams, options);
    const sentinel = new Error("System failed");
    try {
      for (let t = 1; t < failAt; t += 1) {
        r0.tick();
        await r1.tick();
      }
      const before = stateOf(r1.read());
      const published = r1.published;
      await expect(r1.tick({
        beforeSystem(id) {
          if (id === system) throw sentinel;
        },
      })).rejects.toBe(sentinel);
      await nextTurn();
      expect(r1.published).toBe(published);
      expect(stateOf(r1.read())).toBe(before);
      // The failed Tick left nothing behind: the next attempt gives the baseline's state for this Tick.
      for (let t = 0; t < 30; t += 1) {
        r0.tick();
        expect(stateOf((await r1.tick())!)).toBe(digest(r0.stores, r0.stockRow));
      }
    } finally {
      r1.dispose();
    }
  });

  it.each(writeFailures)("C2: a failure between store writes — %s", async (place, second) => {
    const r0 = createR0(smallParams);
    const r1 = createR1(smallParams, options);
    const sentinel = new Error("Write failed");
    try {
      let failed = false;
      let before = "";
      let published = 0;
      for (let t = 1; t <= 24 * 60 && !failed; t += 1) {
        before = stateOf(r1.read());
        published = r1.published;
        try {
          await r1.tick({
            beforeWrite(store) {
              if (store === second) throw sentinel;
            },
          });
          r0.tick();
        } catch (error) {
          expect(error).toBe(sentinel);
          failed = true;
        }
      }
      expect(failed).toBe(true);
      await nextTurn();
      const after = r1.read();
      const unchanged = r1.published === published && stateOf(after) === before;
      const broken = violations(smallParams, map, after.stores, after.stockRow);
      console.log("ECS_VERIFY_V1", JSON.stringify({
        options, place, unchanged, publishedAfterFailure: r1.published - published, firstViolation: broken[0] ?? null,
      }));
      expect(unchanged).toBe(survivesWriteFailure);
      if (!survivesWriteFailure) {
        // The first store was published without the second: a consumer reads a state that breaks a correctness condition.
        expect(r1.published).toBe(published + 1);
        expect(broken.length).toBeGreaterThan(0);
        return;
      }
      for (let t = 0; t < 30; t += 1) {
        r0.tick();
        expect(stateOf((await r1.tick())!)).toBe(digest(r0.stores, r0.stockRow));
      }
    } finally {
      r1.dispose();
    }
  });

  it(`C3: ${dirtySource} names exactly the changed ${dirtyUnit === "cell" ? "indices" : "divisions"} of each store`, async () => {
    const reported = new Map<number, Set<number>>();
    const r1 = createR1(smallParams, {
      ...options,
      onDirty(store, indices) {
        const set = reported.get(store) ?? new Set<number>();
        for (let i = 0; i < indices.length; i += 1) set.add(indices[i]);
        reported.set(store, set);
      },
    });
    const boxes = options.held === "boxes";
    const rows = options.strategy === "row";
    try {
      let previous = r1.read();
      let previousState = stateOf(previous);
      let changedStores = 0;
      for (let t = 1; t <= 24 * 12; t += 1) {
        reported.clear();
        const frame = (await r1.tick())!;
        // The earlier snapshot is not touched by the new Tick.
        expect(stateOf(previous)).toBe(previousState);
        const expected = new Map<number, Set<number>>();
        const note = (store: number, index: number): void => {
          const set = expected.get(store) ?? new Set<number>();
          set.add(index);
          expected.set(store, set);
        };
        for (let store = 0; store < STORE_COUNT; store += 1) {
          const a: Column = previous.stores[store];
          const b: Column = frame.stores[store];
          for (let i = 0; i < b.length; i += 1) {
            if (a[i] === b[i]) continue;
            if (rows && store <= HELD) {
              // One row per division: the unit of change is the division.
              note(D_ALIVE, store === HELD ? Math.floor(i / slots) : i);
            } else if (boxes && store === HELD) {
              // One box per division: every cell of a changed division is reported.
              const d = Math.floor(i / slots);
              for (let j = 0; j < slots; j += 1) note(HELD, d * slots + j);
            } else {
              note(store, i);
            }
          }
        }
        for (let store = 0; store < STORE_COUNT; store += 1) {
          const want = [...(expected.get(store) ?? [])].sort((x, y) => x - y);
          const got = [...(reported.get(store) ?? [])].sort((x, y) => x - y);
          if (want.length !== got.length || want.some((value, k) => value !== got[k])) {
            throw new Error(`Tick ${t}, store ${storeNames[store]}: ${got.length} indices reported, ${want.length} changed`);
          }
          if (want.length > 0) changedStores += 1;
        }
        previous = frame;
        previousState = stateOf(frame);
      }
      expect(changedStores).toBeGreaterThan(24 * 12 * 5);
      expect(reported.size).toBeGreaterThan(0);
    } finally {
      r1.dispose();
    }
  });
});
