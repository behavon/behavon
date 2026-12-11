import { describe, expect, it } from "vitest";
import { makeFrame, summarizeGc } from "./locality";
import { createWorld, readFrameDirty, strategies } from "./world";

const slots = {
  prefix: [0, 1, 2],
  stride: [0, 4, 8],
} as const;
const size = 12;
const count = 3;
const layouts = ["prefix", "stride"] as const;

describe("locality workload", () => {
  it("starts with equal active cardinality at distinct physical slots", () => {
    const initial = layouts.map((layout) => makeFrame(size, count, layout));
    for (const [index, layout] of layouts.entries()) {
      expect(initial[index].tick).toBe(0);
      expect(initial[index].rows).toHaveLength(size);
      expect(initial[index].rows.filter((row) => row.active).map((row) => row.id)).toEqual(slots[layout]);
      expect(initial[index].rows.every((row) => row.angle === 0)).toBe(true);
    }
    for (const id of [0, 3, 5, 6, 7, 9, 10, 11]) {
      expect(initial[0].rows[id]).toEqual(initial[1].rows[id]);
    }
  });

  it.each(strategies)("%s changes exactly the selected slots on consecutive empty inputs", async (strategy) => {
    for (const layout of layouts) {
      const initial = makeFrame(size, count, layout);
      const world = createWorld("state", size, strategy, initial);
      try {
        let previous = initial;
        for (const tick of [1, 2]) {
          const frame = await world.tick();
          expect(frame.tick).toBe(tick);
          expect(frame.rows.filter((row, id) => row !== previous.rows[id]).map((row) => row.id)).toEqual(slots[layout]);
          if (strategy !== "plain") {
            expect(readFrameDirty(frame)?.slots).toEqual(slots[layout]);
          }
          expect(frame.rows.map((row) => row.angle)).toEqual(
            Array.from({ length: size }, (_, slot) => slots[layout].some((id) => id === slot) ? tick : 0),
          );
          previous = frame;
        }
        expect(initial.rows.every((row) => row.angle === 0)).toBe(true);
      } finally {
        world.dispose();
      }
    }
  });
});

describe("GC attribution", () => {
  it("unions overlapping pauses, clips by phase, and picks the first equal-latency sample for a one-slot tail", () => {
    const result = summarizeGc([
      { start: 0, sent: 4, end: 10 },
      { start: 10, sent: 13, end: 20 },
      { start: 20, sent: 22, end: 25 },
      { start: 25, sent: 25, end: 25 },
    ], [
      { startTime: 9, duration: 3 },
      { startTime: 2, duration: 4 },
      { startTime: 5, duration: 4 },
      { startTime: 13, duration: 2 },
      { startTime: 25, duration: 2 },
      { startTime: 22, duration: 0 },
      { startTime: -3, duration: 3 },
    ]);
    expect(result.top).toMatchObject({
      samples: 1, durationMs: 10, overlappingSamples: 1, overlapRate: 1,
      overlapDurationMs: 8, overlapDurationShare: 0.8,
      invocation: { durationMs: 4, overlapDurationMs: 2, overlapDurationShare: 0.5 },
      await: { durationMs: 6, overlapDurationMs: 6, overlapDurationShare: 1 },
    });
    expect(result.others).toMatchObject({
      samples: 3, durationMs: 15, overlappingSamples: 1, overlapRate: 1 / 3,
      overlapDurationMs: 4, overlapDurationShare: 4 / 15,
      invocation: { durationMs: 5, overlapDurationMs: 2, overlappingSamples: 1 },
      await: { durationMs: 10, overlapDurationMs: 2, overlappingSamples: 1 },
    });
  });

  it("takes exactly one sample at 100 and two at 101 and reports zero for an empty phase", () => {
    const samples = Array.from({ length: 101 }, (_, index) => ({
      start: index, sent: index, end: index + 1,
    }));
    const events = [{ startTime: 1, duration: 1 }];
    expect(summarizeGc(samples.slice(0, 100), events).top).toMatchObject({
      samples: 1, overlapDurationMs: 0,
    });
    expect(summarizeGc(samples, events).top).toMatchObject({
      samples: 2, overlapDurationMs: 1,
      invocation: { durationMs: 0, overlapRate: 0, overlapDurationShare: 0 },
      await: { durationMs: 2, overlapDurationMs: 1, overlapRate: 0.5 },
    });
    const empty = summarizeGc([], []);
    for (const cohort of [empty.top, empty.others]) {
      expect(cohort).toMatchObject({ samples: 0, overlapRate: 0, overlapDurationShare: 0 });
    }
  });
});
