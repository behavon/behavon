import type { ArrayStateDirty } from "behavon";
import { describe, expect, it } from "vitest";
import { createStorageWorld, readStorageRow, storageFormats, storagePayloadBytes, type StorageFrame, type StoragePolicy } from "./storage";

const policies: readonly StoragePolicy[] = ["array", "batch", "adaptive"];
const ids = (start: number, end: number) => Array.from({ length: end - start }, (_, slot) => start + slot);

function expectDirty(frame: StorageFrame, rows: readonly number[], active: readonly number[], angle: readonly number[]) {
  const dirty = frame.dirty;
  if (dirty === undefined) throw new Error("Expected committed dirty metadata");
  const check = (value: ArrayStateDirty, expected: readonly number[]) => {
    expect(value.isInitial).toBe(false);
    expect(value.lengthChanged()).toBe(false);
    expect(value.indices()).toEqual(expected);
  };
  if ("active" in dirty) {
    check(dirty.active, active);
    check(dirty.angle, angle);
  } else {
    check(dirty, rows);
  }
}

describe.each(storageFormats)("%s StateChange storage", (format) => {
  it.each(policies)("preserves frames and exact dirty paths through %s growth, hold, shrink, and no-op", async (policy) => {
    const world = createStorageWorld(format, policy, 128, 0, "prefix");
    const angles = Array<number>(128).fill(0);
    try {
      let previous = world.read();
      let before = 0;
      for (const target of [0, 3, 105, 105, 1, 0, 0]) {
        const next = await world.tick(target);
        const changed = Math.max(before, target);
        const activeChanged = ids(Math.min(before, target), changed);
        expect(next.tick).toBe(previous.tick + 1);
        expect(world.read()).toBe(next);
        expect(next.activeCount).toBe(target);
        expect(next.route).toBe(policy === "adaptive" ? (changed <= 100 ? "array" : "batch") : policy);
        expectDirty(next, ids(0, changed), activeChanged, ids(0, target));
        for (let slot = 0; slot < 128; slot++) {
          const prior = readStorageRow(previous, slot);
          const row = readStorageRow(next, slot);
          expect(prior.angle).toBe(angles[slot]);
          expect(prior.active).toBe(slot < before);
          angles[slot] += Number(slot < target);
          expect(row).toEqual({
            id: slot, x: slot, y: 0, active: slot < target,
            kind: slot < target ? "rotating" : "stationary", angle: angles[slot],
          });
          if (next.data.kind === "aos") expect(row === prior).toBe(slot >= changed);
        }
        if (next.data.kind === "soa" && previous.data.kind === "soa") {
          expect(next.data.coordinates).toBe(previous.data.coordinates);
          expect(next.data.active === previous.data.active).toBe(activeChanged.length === 0);
          expect(next.data.angle === previous.data.angle).toBe(target === 0);
        }
        previous = next;
        before = target;
      }
    } finally {
      world.dispose();
    }
    await expect(world.tick()).rejects.toThrow(/disposed/);
  });

  it("rotates only the independent stride oracle and reports typed backing bytes", async () => {
    const world = createStorageWorld(format, "batch", 12, 3, "stride");
    try {
      const initial = world.read();
      const selected = [0, 4, 8];
      const next = await world.tick();
      expectDirty(next, selected, [], selected);
      for (let slot = 0; slot < 12; slot++) {
        expect(readStorageRow(next, slot).angle).toBe(Number(selected.includes(slot)));
        expect(readStorageRow(initial, slot).angle).toBe(0);
      }
      const bytes = { aos: undefined, number: undefined, float64: 480, float32: 240, mixed: 252 };
      expect(storagePayloadBytes(next)).toBe(bytes[format]);
    } finally {
      world.dispose();
    }
  });
});
