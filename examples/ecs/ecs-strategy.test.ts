import Behavon from "behavon";
import { describe, expect, it } from "vitest";
import {
  EcsWorldModel,
  HAS_ACTIVE,
  defaultSystemRegistry,
  initEcsColumns,
  type EcsColumnSnapshot,
  type EcsModelInput,
  type EcsSystemFn,
  type EcsTickPort,
  type RawColumnDirtyEntries,
} from "./ecs-world";
import { makeFrame } from "./locality";
import {
  createWorld,
  hasMaterializedRows,
  readFrameColumns,
  readFrameDirty,
  strategies,
  type Frame,
  type Strategy,
} from "./world";

function diffChangedSlots(previous: Frame, next: Frame): number[] {
  const changed: number[] = [];
  for (let slot = 0; slot < next.rows.length; slot++) {
    if (previous.rows[slot] !== next.rows[slot]) {
      changed.push(slot);
    }
  }
  return changed;
}

describe("FEAT-027 E/C/S columnar strategy contracts", () => {
  it("rejects unknown strategy names instead of falling back to batch", () => {
    expect(() => createWorld("state", 3, "unknown" as Strategy)).toThrow(RangeError);
  });

  it("matches StateChange active, angle, immutable past frames, and dirty lists without reconstructing rows", async () => {
    const size = 16;
    const count = 4;
    const seeded = makeFrame(size, count, "stride");
    const worlds = Object.fromEntries(
      strategies.map((strategy) => [strategy, createWorld("state", size, strategy, seeded)]),
    ) as Record<Strategy, ReturnType<typeof createWorld>>;

    const ecsWorld = createWorld("state", size, "ecs");
    const inputs = [
      { center: 3, radius: 2 },
      undefined,
      { center: 3, radius: 2 },
      { center: 10, radius: 1, stateMode: "attachment" as const },
      { stateMode: "value" as const },
    ];

    const ecsSnapshots: Array<{
      frame: Frame;
      activeSnapshot: number[];
      angleSnapshot: number[];
      xRef: EcsColumnSnapshot["x"];
      yRef: EcsColumnSnapshot["y"];
    }> = [];

    try {
      expect(hasMaterializedRows(ecsWorld.read())).toBe(false);
      let prevPlain = worlds.plain.read();

      for (const input of inputs) {
        const plainFrame = await worlds.plain.tick(input);
        const arrayFrame = await worlds.array.tick(input);
        const batchFrame = await worlds.batch.tick(input);
        const ecsFrame = await worlds.ecs.tick(input);
        const unseededEcsFrame = await ecsWorld.tick(input);

        // Unseeded ECS world never materializes Entity[] rows during ticks, queries, or column reads
        expect(hasMaterializedRows(unseededEcsFrame)).toBe(false);
        const unseededCols = readFrameColumns(unseededEcsFrame)!;
        expect(unseededCols).toBeDefined();
        const liveIds = Array.from(ecsWorld.query({ all: ["active"] }), (row) => row.id);
        expect(liveIds.every((id) => unseededCols.active[id] === 1)).toBe(true);
        expect(hasMaterializedRows(unseededEcsFrame)).toBe(false);

        // Compare column values directly against plain without touching ecsFrame.rows first
        expect(hasMaterializedRows(ecsFrame)).toBe(false);
        const cols = readFrameColumns(ecsFrame)!;
        const expectedActive = plainFrame.rows.map((row) => Number(Boolean(row.active)));
        const expectedAngle = plainFrame.rows.map((row) => row.angle ?? 0);
        expect(Array.from(cols.active)).toEqual(expectedActive);
        expect(Array.from(cols.angle)).toEqual(expectedAngle);

        // Dirty slot lists match ground-truth changed slots across array, batch, and ecs
        const expectedDirtySlots = diffChangedSlots(prevPlain, plainFrame);
        expect(readFrameDirty(arrayFrame)?.slots).toEqual(expectedDirtySlots);
        expect(readFrameDirty(batchFrame)?.slots).toEqual(expectedDirtySlots);
        const ecsDirty = readFrameDirty(ecsFrame)!;
        expect(ecsDirty.slots).toEqual(expectedDirtySlots);

        // Untouched coordinate columns keep identical TypedArray references and report zero dirty entries
        const prevCols = ecsSnapshots.at(-1);
        if (prevCols) {
          expect(cols.x).toBe(prevCols.xRef);
          expect(cols.y).toBe(prevCols.yRef);
        }
        expect(ecsDirty.columns?.x).toBeUndefined();
        expect(ecsDirty.columns?.y).toBeUndefined();

        // Expected column-specific dirty tracking for active vs angle
        const expectedActiveDirty = plainFrame.rows
          .map((row, idx) => (row.active !== prevPlain.rows[idx]!.active ? idx : -1))
          .filter((idx) => idx >= 0);
        const expectedAngleDirty = plainFrame.rows
          .map((row, idx) => ((row.angle ?? 0) !== (prevPlain.rows[idx]!.angle ?? 0) ? idx : -1))
          .filter((idx) => idx >= 0);
        expect(ecsDirty.columns?.active ?? []).toEqual(expectedActiveDirty);
        expect(ecsDirty.columns?.angle ?? []).toEqual(expectedAngleDirty);
        expect(hasMaterializedRows(ecsFrame)).toBe(false);

        ecsSnapshots.push({
          frame: ecsFrame,
          activeSnapshot: [...cols.active],
          angleSnapshot: [...cols.angle],
          xRef: cols.x,
          yRef: cols.y,
        });
        prevPlain = plainFrame;
      }

      // Past frame immutability: earlier frames' columns were never mutated in place by later ticks
      for (const entry of ecsSnapshots) {
        const cols = readFrameColumns(entry.frame)!;
        expect(Array.from(cols.active)).toEqual(entry.activeSnapshot);
        expect(Array.from(cols.angle)).toEqual(entry.angleSnapshot);
      }
    } finally {
      ecsWorld.dispose();
      for (const world of Object.values(worlds)) world.dispose();
    }
  });

  it("reuses the lowest retired slot first, increments generation across JSON restore, and rejects stale or foreign refs", async () => {
    const worldA = createWorld("particles", 4, "ecs");
    const worldB = createWorld("particles", 4, "ecs");
    try {
      await worldA.tick({ action: "burst", burstCount: 2 });
      const ref0Gen1 = worldA.ref(0)!;
      const ref1Gen1 = worldA.ref(1)!;
      expect(ref0Gen1.generation).toBe(1);
      expect(ref1Gen1.generation).toBe(1);
      expect(worldA.ref(2)).toBeUndefined();
      expect(worldB.resolve(ref0Gen1)).toBeUndefined();

      // Expire both burst particles
      await worldA.tick();
      await worldA.tick();
      await worldA.tick();
      expect(worldA.ref(0)).toBeUndefined();
      expect(worldA.resolve(ref0Gen1)).toBeUndefined();

      // Save & restore JSON checkpoint, then spawn 1 particle -> must reuse slot 0 with generation 2
      const checkpoint: Frame = JSON.parse(JSON.stringify(worldA.read()));
      const restored = createWorld("particles", 4, "ecs", checkpoint);
      try {
        await restored.tick({ action: "burst", burstCount: 1 });
        const ref0Gen2 = restored.ref(0)!;
        expect(ref0Gen2.generation).toBe(2);
        expect(restored.resolve(ref0Gen2)).toMatchObject({ id: 0, active: true, generation: 2 });
        expect(restored.resolve(ref0Gen1)).toBeUndefined();
        expect(restored.ref(1)).toBeUndefined();
      } finally {
        restored.dispose();
      }
    } finally {
      worldA.dispose();
      worldB.dispose();
    }
  });

  it("executes S-module systems in useArrayState order, delays mid-tick system replacement, blocks re-entry, and discards partial writes on error", async () => {
    const initialColumns = initEcsColumns("state", 4);
    const trace: string[] = [];
    const committed: Array<{ tick: number; columns: EcsColumnSnapshot; dirty: RawColumnDirtyEntries; systems: readonly string[] }> = [];
    let shouldFail = false;
    let attemptReentry = false;
    let replacedOnce = false;
    let resolveTick: (() => void) | undefined;
    let waitingTick = -1;

    let model!: ReturnType<typeof Behavon.createModel<EcsModelInput, undefined, EcsTickPort>>;

    const customRegistry: Record<string, EcsSystemFn> = {
      ...defaultSystemRegistry,
      "test:first"(work) {
        trace.push(`first:${work.tick}`);
        work.setActive(0, true);
        work.setAngle(0, (work.base.angle[0] ?? 0) + 10);
        if (!replacedOnce) {
          replacedOnce = true;
          model.replaceSystems(["test:first", "test:third"]);
        }
        if (attemptReentry) {
          model.advance(work.tick + 100, undefined);
        }
      },
      "test:second"(work) {
        // Reads same-tick staged value written by test:first via work
        trace.push(`second:${work.tick}:active=${work.active[0]}:angle=${work.angle[0]}`);
        work.setAngle(1, (work.angle[0] ?? 0) + 5);
        if (shouldFail) {
          throw new Error("Simulated mid-tick system failure");
        }
      },
      "test:third"(work) {
        trace.push(`third:${work.tick}:active=${work.active[0]}:angle=${work.angle[0]}`);
        if (shouldFail) {
          throw new Error("Simulated mid-tick system failure");
        }
        work.setX(2, 99);
      },
    };

    model = Behavon.createModel(EcsWorldModel, {
      scene: "state",
      initialTick: 0,
      initialColumns,
      initialSystemIds: ["test:first", "test:second"],
      registry: customRegistry,
      commit(tick, columns, dirty, systems) {
        committed.push({ tick, columns, dirty, systems });
        if (tick === waitingTick) resolveTick?.();
      },
      stopped() {},
    });

    const waitForTick = (target: number) =>
      new Promise<void>((resolve) => {
        waitingTick = target;
        resolveTick = resolve;
      });

    try {
      expect(committed).toHaveLength(1);
      expect(committed[0]!.tick).toBe(0);

      // Tick 1: test:first requests replacing test:second with test:third,
      // but current tick continues with committed [test:first, test:second] without double firing
      const t1 = waitForTick(1);
      model.advance(1, undefined);
      await t1;
      expect(trace).toEqual(["first:1", "second:1:active=1:angle=10"]);
      expect(committed).toHaveLength(2);
      // Both columns active/angle committed together in one atomic frame (no partial-column intermediate commit)
      expect(committed[1]!.columns.active[0]).toBe(1);
      expect(committed[1]!.columns.angle[0]).toBe(10);
      expect(committed[1]!.columns.angle[1]).toBe(15);
      expect(committed[1]!.systems).toEqual(["test:first", "test:third"]);

      // Tick 2: after evaluation, replaced system list [test:first, test:third] runs with fresh columns (angle=10 -> 20)
      const t2 = waitForTick(2);
      model.advance(2, undefined);
      await t2;
      expect(trace).toEqual([
        "first:1",
        "second:1:active=1:angle=10",
        "first:2",
        "third:2:active=1:angle=20",
      ]);
      expect(committed[2]!.columns.angle[0]).toBe(20);
      expect(committed[2]!.columns.x[2]).toBe(99);

      // Synchronous re-entrancy inside a system is rejected and cleans up running flag in finally
      attemptReentry = true;
      expect(() => model.advance(3, undefined)).toThrow(/re-entry/i);
      attemptReentry = false;

      // Mid-tick failure after test:first staged angle=30 discards all staged writes (zero residual writes)
      const beforeFailure = committed.at(-1)!;
      shouldFail = true;
      expect(() => model.advance(3, undefined)).toThrow(/Simulated mid-tick system failure/);
      shouldFail = false;

      // Next valid tick still sees pre-failure committed angle=20 (not leaked 30!)
      const t3 = waitForTick(3);
      model.advance(3, undefined);
      await t3;
      const afterRecovery = committed.at(-1)!;
      expect(beforeFailure.columns.angle[0]).toBe(20);
      expect(afterRecovery.columns.angle[0]).toBe(30);
      expect((afterRecovery.columns.mask[0]! & HAS_ACTIVE) !== 0).toBe(true);
    } finally {
      model.dispose();
    }
  });
});
