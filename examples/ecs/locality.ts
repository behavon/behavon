import type { Frame } from "./world";

export type Layout = "prefix" | "stride";

/** Allocate the initial frame once. Strided layouts start at slot zero and select exactly k slots. */
export function makeFrame(n: number, k: number, layout: Layout): Frame {
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(k) || n < 1 || k < 0 || k > n) {
    throw new RangeError("Expected a positive frame size and a selection between zero and that size");
  }
  return {
    tick: 0,
    rows: Array.from({ length: n }, (_, id) => {
      const active = layout === "prefix" ? id < k
        : Math.ceil((id + 1) * k / n) > Math.ceil(id * k / n);
      return { id, x: id, y: 0, active, kind: active ? "rotating" : "stationary", angle: 0 };
    }),
  };
}

export interface TickWindow {
  readonly start: number;
  readonly sent: number;
  readonly end: number;
}

export interface GcWindow {
  readonly startTime: number;
  readonly duration: number;
}

export interface Overlap {
  samples: number;
  overlappingSamples: number;
  overlapRate: number;
  overlapDurationMs: number;
  durationMs: number;
  overlapDurationShare: number;
}

export interface GcGroup extends Overlap {
  invocation: Overlap;
  await: Overlap;
}

export interface GcSummary {
  /** The slowest ceil(1%) of ticks, with tied durations kept in input order. */
  top: GcGroup;
  others: GcGroup;
}

type Interval = readonly [start: number, end: number];

function mergedGcEvents(events: readonly GcWindow[]): Interval[] {
  const sorted = [...events].sort((left, right) => left.startTime - right.startTime);
  const merged: Interval[] = [];
  for (const { startTime, duration } of sorted) {
    if (duration <= 0) continue;
    const end = startTime + duration;
    const previous = merged.at(-1);
    if (previous && startTime <= previous[1]) merged[merged.length - 1] = [previous[0], Math.max(previous[1], end)];
    else merged.push([startTime, end]);
  }
  return merged;
}

function overlapSummary(windows: readonly Interval[], gc: readonly Interval[]): Overlap {
  let overlappingSamples = 0;
  let durationMs = 0;
  let overlapDurationMs = 0;
  for (const [start, end] of windows) {
    durationMs += end - start;
    let overlap = 0;
    for (const [gcStart, gcEnd] of gc) {
      if (gcStart >= end) break;
      overlap += Math.max(0, Math.min(end, gcEnd) - Math.max(start, gcStart));
    }
    overlapDurationMs += overlap;
    if (overlap > 0) overlappingSamples++;
  }
  return {
    samples: windows.length,
    overlappingSamples,
    overlapRate: windows.length === 0 ? 0 : overlappingSamples / windows.length,
    overlapDurationMs,
    durationMs,
    overlapDurationShare: durationMs === 0 ? 0 : overlapDurationMs / durationMs,
  };
}

/** Use timestamp intersection, independent of when the observer delivered the entries. */
export function summarizeGc(samples: readonly TickWindow[], events: readonly GcWindow[]): GcSummary {
  const sorted = [...samples].sort((left, right) => (right.end - right.start) - (left.end - left.start));
  const limit = Math.ceil(sorted.length * 0.01);
  const gc = mergedGcEvents(events);
  function summarize(group: readonly TickWindow[]): GcGroup {
    return {
      ...overlapSummary(group.map(({ start, end }) => [start, end]), gc),
      invocation: overlapSummary(group.map(({ start, sent }) => [start, sent]), gc),
      await: overlapSummary(group.map(({ sent, end }) => [sent, end]), gc),
    };
  }
  return { top: summarize(sorted.slice(0, limit)), others: summarize(sorted.slice(limit)) };
}
